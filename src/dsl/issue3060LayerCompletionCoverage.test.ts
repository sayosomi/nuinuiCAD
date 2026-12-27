import {expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "@nuinuicad/nui-language";
const state=(raw:string)=>{const source={normalizedSource:raw,sourceRevision:1},preparsed=parseDslSnapshot(source,true,true);const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3060:${i}`]))});return {source,compiled,semantic:{sourceRevision:1,compiled}};};
const root=["nui 1","layer Seam","layer Guide","style Seam {"," width:2px,","}","point Base=coordinate(x:0,y:0)","line L=segment(start:Base,end:(10,0))","module Shape() {","point P=coordinate(x:1,y:2)","}","group Set=[L]","layout Layout {","place Set(at:(0,0))","}"].join("\n");
const fixtures={named:"point Mark in Se|am=coordinate(x:2,y:3)",anonymous:"point in Se|am=coordinate(x:2,y:3)",anonymousStyle:"point [Seam] in Se|am=coordinate(x:2,y:3)",namedIn:"const in:point in Se|am=coordinate(x:2,y:3)",image:'image Pic in Se|am=image(source:"fixture.png",origin:(0,0),naturalWidthPx:10,naturalHeightPx:20,sourceDpi:72,targetPixelsPerMm:10,scale:1)',constGeometry:"const Mark:point in Se|am=coordinate(x:2,y:3)",instance:"instance I in Se|am=Shape()",extractHead:"extract E in Se|am(source:L,parts:[Part:start..end])",extractPart:"extract E(source:L,parts:[Part in Se|am:start..end])",copyHead:"transformCopy C in Se|am(startPoint:Base,parts:[Part:L])",copyPart:"transformCopy C(startPoint:Base,parts:[Part in Se|am:L])",apply:"apply Set(style:Seam,layer:Se|am)",svg:"svg S(layout:Layout,layers:[Se|am,Guide],margin:0)",print:"print P(layout:Layout,layers:[Guide,Se|am],paper:a4,overlap:10)"} as const;
for(const [role,fixture] of Object.entries(fixtures))it(`#3060 ${role} exact Layer candidate and insertion`,()=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);expect(current.compiled.diagnostics.filter(d=>d.severity==="error"),role).toEqual([]);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});const candidates=result?.candidates.filter(c=>c.kind==="layer")??[];
 expect(candidates.map(c=>c.label),JSON.stringify(result)).toEqual(["Seam"]);const from=position-2,expected=raw.indexOf("layer Seam")+6;expect(result?.replacementRange).toEqual({from,to:from+4});expect(candidates[0]?.identity).toBe("3060:1");
 const inserted=raw.slice(0,from)+dslCompletionInsertionTextFor(candidates[0]!,result!.category,result!.replacementRange,raw)+raw.slice(from+4);expect(inserted).toBe(raw);const after=state(inserted);expect(queryDslDefinition({...after,position:from+1})?.declarationRange).toEqual({from:expected,to:expected+4});
});

it.each([
 "module M() {\n layer Local\n export {\n const Mark:point in\n   | =coordinate(x:1,y:1),\n }\n}",
 "module M() {\n layer Local\n export {\n const Mark:point in // keep\n   | =coordinate(x:1,y:1),\n }\n}"
])("#3060 direct exported const empty Layer on a continuation: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const res=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect(res?.category,JSON.stringify(res)).toBe("layerReference");
 const candidate=res?.candidates.find(c=>c.kind==="layer"&&c.label==="Local");expect(candidate).toBeDefined();
 expect(res?.replacementRange).toEqual({from:position,to:position});
 const edited=raw.slice(0,position)+dslCompletionInsertionTextFor(candidate!,res!.category,res!.replacementRange,raw)+raw.slice(position),after=state(edited);
 expect(after.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const from=edited.indexOf("layer Local")+6;
 expect(queryDslDefinition({...after,position:position+1})?.declarationRange).toEqual({from,to:from+5});
});

it.each([
 "instance in in Se|am=Shape()",
 "const instance in in Se|am=Shape()",
 "extract in in Se|am(source:L,parts:[Part:start..end])",
 "transformCopy in in Se|am(startPoint:Base,parts:[Part:L])",
 "point wrong words in Se|am=coordinate(x:1,y:1)"
])("#3060 malformed or ambiguous authored header cannot offer Layer: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})?.candidates.filter(row=>row.kind==="layer")??[]).toEqual([]);
});

it("#3060 part at list opening honors actual parser ownership even when named in",()=>{
 const marked=root+"\nextract E(source:L,parts:[in in Se|am:start..end])",raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 expect(result?.candidates.filter(row=>row.kind==="layer").map(row=>row.label)).toEqual(["Seam"]);
 expect(queryDslDefinition({...current,position})?.declarationRange).toEqual({from:root.indexOf("layer Seam")+6,to:root.indexOf("layer Seam")+10});
});

it.each(["extract E(source:L,parts:[P in |","transformCopy C(startPoint:Base,parts:[P in |"])("#3060 trailing blank part Layer slot before EOF: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect(result?.category,JSON.stringify(result)).toBe("layerReference");
 expect(result?.candidates.some(row=>row.kind==="layer"&&row.label==="Seam")).toBe(true);
 expect(result?.replacementRange).toEqual({from:position,to:position});
});

it.each([
 "point P in Seam\n |\n=coordinate(x:1,y:2)",
 "point P in\n |\n Seam=coordinate(x:1,y:2)",
 "extract E(source:L,parts:[P in Seam\n |\n:start..end])",
 "transformCopy C(startPoint:Base,parts:[P in\n |\n Seam:L])",
 "print P(layout:Layout,layers:[Seam\n |\n],paper:a4,overlap:10)",
 "svg S(layout:Layout,layers:[Guide,\n |\n Seam],margin:0)",
 "module M() {\n layer Local\n export { const P:point in Local\n |\n=coordinate(x:1,y:2) }\n}"
])("#3060 physical gap next to an occupied Layer slot never duplicates the token: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})?.candidates.filter(row=>row.kind==="layer")??[]).toEqual([]);
});

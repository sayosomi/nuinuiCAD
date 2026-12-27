import { expect,it } from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "@nuinuicad/nui-language";
const state=(raw:string)=>{const source={normalizedSource:raw,sourceRevision:1};const preparsed=parseDslSnapshot(source,true,true);const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3059:${i}`]))});return {source,compiled,semantic:{sourceRevision:1,compiled}};};
const root=["nui 1","style Ink {"," width: 1px,","}","style Guide {"," width: 2px,","}","layer Ink","line Base=segment(start:(0,0),end:(10,0))","point P=coordinate(x:0,y:0)","module Pattern() {","point End=coordinate(x:1,y:1)","}","group Set=[Base]"].join("\n");
const fixtures={
  named:"point Mark[I|nk]=coordinate(x:2,y:3)",
  image:'image Picture[I|nk]=image(source:"fixture.png",origin:(0,0),naturalWidthPx:10,naturalHeightPx:20,sourceDpi:72,targetPixelsPerMm:10,scale:1)',
  anonymous:"point [I|nk]=coordinate(x:2,y:3)",
  instance:"instance Use[I|nk]=Pattern()",
  constGeometry:"const Mark:point[I|nk]=coordinate(x:2,y:3)",
  extractHeader:"extract E[I|nk](source:Base,parts:[Part:start..end])",
  extractPart:"extract E(source:Base,parts:[Part[I|nk]:start..end])",
  copyHeader:"transformCopy Copy[I|nk](startPoint:P,parts:[Part:Base])",
  copyPart:"transformCopy Copy(startPoint:P,parts:[Part[I|nk]:Base])",
  apply:"apply Set(style:I|nk)",
  example:"example [I|nk] {\npoint Mark=coordinate(x:1,y:2)\n}"
} as const;
for(const [role,fixture] of Object.entries(fixtures))it(`#3059 ${role} inserts exact Style definition`,()=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(current.compiled.diagnostics.filter(d=>d.severity==="error"),role).toEqual([]);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 const candidates=result?.candidates.filter(c=>c.kind==="style")??[];
 expect(candidates.map(c=>c.label),JSON.stringify(result)).toEqual(["Ink","Guide"]);
 const from=raw.lastIndexOf("Ink"),expected=raw.indexOf("style Ink")+6;
 expect(result?.replacementRange).toEqual({from,to:from+3});
 expect(candidates[0]?.identity).toBe(current.compiled.sourceLexicalNamespace?.styleDeclarations.find(row=>row.statement.line===2)?.statementId);
 const insertion=dslCompletionInsertionTextFor(candidates[0]!,result!.category,result!.replacementRange,raw),edited=raw.slice(0,from)+insertion+raw.slice(from+3);
 expect(edited).toBe(raw);const after=state(edited);expect(queryDslDefinition({...after,position:from+1})?.declarationRange).toEqual({from:expected,to:expected+3});
});

it("#3059 forward-declared nearest Style wins even when the caller has an ordinary namesake",()=>{
 const marked=root+"\nnamespace Child {\npoint Ink=coordinate(x:1,y:2)\ninstance Use[I|nk]=Pattern()\nstyle Ink {\n width:4px,\n}\n}";
 const raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw),from=raw.indexOf("Use[Ink")+4,expected=raw.lastIndexOf("style Ink")+6;
 expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});const rows=result?.candidates.filter(c=>c.label==="Ink")??[];
 expect(rows).toHaveLength(1);expect(rows[0]?.identity).toBe(current.compiled.sourceLexicalNamespace?.styleDeclarations.at(-1)?.statementId);
 expect(queryDslDefinition({...current,position:from+1})?.declarationRange).toEqual({from:expected,to:expected+3});
});

it.each(["extract E(source:Base,parts:[Part[Guide, I|nk]:start..end])", "transformCopy C(startPoint:P,parts:[Part[Guide,\n I|nk\n]:Base])", "extract E(source:Base,parts:[Part[Guide, |]:start..end])", "transformCopy C(startPoint:P,parts:[Part[I|"]) ("#3059 part selector partial and multiline: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect(result?.candidates.filter(c=>c.kind==="style").map(c=>c.label),JSON.stringify(result)).toEqual(["Ink","Guide"]);
 const range=result!.replacementRange,token=raw.slice(range.from,range.to);expect(["Ink","I",""]).toContain(token);
 const candidate=result!.candidates.find(c=>c.label==="Ink")!,insertion=dslCompletionInsertionTextFor(candidate,result!.category,range,raw);
 expect(raw.slice(0,range.from)+insertion+raw.slice(range.to)).toBe(raw.slice(0,range.from)+"Ink"+raw.slice(range.to));
});

it.each(["group Set2=[I|nk]",'text T=label(text:"Part[I|nk]",anchor:(0,0),size:1)',"extract E(source:Base,parts:[Part:start..I|nk])","transformCopy C(startPoint:P,parts:[Part:Base[I|nk]])","point Test=coordinate(x:0,y:0) // [I|nk]","apply Set(layer:I|nk)"])("#3059 non-Style operand must not leak Style candidates: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const result=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});expect(result?.candidates.filter(c=>c.kind==="style")??[]).toEqual([]);
});

it.each([
 "extract E(source:Base,parts:[Part[Guide, // current\n |\n]:start..end])",
 "extract E(source:Base,parts:[Part[Guide,\n |",
 "transformCopy C(startPoint:P,parts:[Part[Guide, // current\n |\n]:Base])",
 "transformCopy C(startPoint:P,parts:[Part[Guide,\n |"
])("#3059 blank continuation in a real part selector: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const res=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect(res?.category,JSON.stringify(res)).toBe("modifierReference");
 expect(res?.candidates.filter(c=>c.kind==="style").map(c=>c.label)).toEqual(["Ink","Guide"]);
 expect(res?.replacementRange).toEqual({from:position,to:position});
});
it.each([
 "extract E(source:Base,parts:[Part[In|:start..end])",
 "transformCopy C(startPoint:P,parts:[Part[In|:Base])"
])("#3059 an unclosed selector cannot consume following part operand: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const res=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 const candidate=res?.candidates.find(c=>c.kind==="style"&&c.label==="Ink");
 expect(candidate).toBeDefined();
 if(candidate){
  const range=res!.replacementRange;expect(raw.slice(range.from,range.to)).toBe("In");
  expect(raw.slice(range.to)).toMatch(/^:/);
  expect(raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate,res!.category,range,raw)+raw.slice(range.to)).toBe(raw.slice(0,range.from)+"Ink"+raw.slice(range.to));
 }
});
it.each(["group G[I|nk]=[Base]","point wrong words[I|nk]=coordinate(x:0,y:0)","extract E(source:Base,parts:[wrong words[I|nk]:start..end])","transformCopy C(startPoint:P,parts:[wrong words[I|nk]:Base])"])("#3059 invalid heading cannot own a Style selector: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})?.candidates.filter(row=>row.kind==="style")??[]).toEqual([]);
});

it.each([
 "point A[In| k]=coordinate(x:1,y:1)",
 "extract E(source:Base,parts:[Part[In| / bad]:start..end])",
 "transformCopy C(startPoint:P,parts:[Part[In| k]:Base])",
 "point A[In| / bad, Guide]=coordinate(x:1,y:1)"
])("#3059 malformed suffix in current Style slot is not offered: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})?.candidates.filter(row=>row.kind==="style")??[]).toEqual([]);
});
it.each([
 "point A[In|  , Guide]=coordinate(x:1,y:1)",
 "extract E(source:Base,parts:[Part[In|  , Guide]:start..end])",
 "transformCopy C(startPoint:P,parts:[Part[In|  , Guide]:Base])"
])("#3059 valid subsequent Style slot is retained: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const res=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 const candidate=res?.candidates.find(c=>c.kind==="style"&&c.label==="Ink");
 expect(candidate).toBeDefined();const range=res!.replacementRange;
 expect(raw.slice(range.from,range.to)).toBe("In");
 const edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(candidate!,res!.category,range,raw)+raw.slice(range.to);
 expect(edited).toBe(raw.replace("[In  ,","[Ink  ,"));const after=state(edited);
 expect(after.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 expect(queryDslDefinition({...after,position:range.from+1})?.declarationRange).toEqual({from:root.indexOf("style Ink")+6,to:root.indexOf("style Ink")+9});
});

it.each([
 "extract E(source:Base,parts:[Part[Ink\n |\n]:start..end])",
 "transformCopy C(startPoint:P,parts:[Part[Ink\n |\n]:Base])",
 "point A[Ink\n |\n]=coordinate(x:1,y:1)",
 "point A[\n |\n Ink]=coordinate(x:1,y:1)",
 "extract E(source:Base,parts:[Part[Guide,\n |\n Ink]:start..end])",
 "transformCopy C(startPoint:P,parts:[Part[Guide,\n |\n Ink]:Base])",
 "point A[Ink\n |"
])("#3059 physical gaps cannot insert a second name into an occupied slot: %s",fixture=>{
 const marked=root+"\n"+fixture,raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 expect(queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})?.candidates.filter(row=>row.kind==="style")??[]).toEqual([]);
});

it.each([
 ["Ink\n |\n",false],
 ["\n |\n Ink",false],
 ["Guide,\n |\n Ink",false],
 ["Guide,\n |\n",true],
])("#3059 direct export physical gap %s (available: %s)",(selector,available)=>{
 const marked=root+"\nmodule Exported() {\n style Ink {\n width:1px,\n }\n style Guide {\n width:2px,\n }\n export { const Mark:point["+selector+"]=coordinate(x:1,y:1) }\n}";
 const raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);
 const res=queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true});
 expect((res?.candidates.filter(row=>row.kind==="style")??[]).length>0).toBe(available);
 if(available){
  expect(res?.replacementRange).toEqual({from:position,to:position});
  const candidate=res!.candidates.find(row=>row.kind==="style"&&row.label==="Ink")!;
  const inserted=raw.slice(0,position)+dslCompletionInsertionTextFor(candidate,res!.category,res!.replacementRange,raw)+raw.slice(position);
  expect(state(inserted).compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
 }
});

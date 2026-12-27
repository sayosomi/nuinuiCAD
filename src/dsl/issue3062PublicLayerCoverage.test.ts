import {expect,it} from "vitest";
import {compileDslDocument,parseDslSnapshot,queryDslCompletion,queryDslDefinition,dslCompletionInsertionTextFor} from "@nuinuicad/nui-language";
const state=(raw:string)=>{const source={normalizedSource:raw,sourceRevision:1},preparsed=parseDslSnapshot(source,true,true);const compiled=compileDslDocument(raw,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,`3062:${i}`]))});return {source,compiled,semantic:{sourceRevision:1,compiled}};};
const query=(marked:string)=>{const raw=marked.replace("|",""),position=marked.indexOf("|"),current=state(raw);return {raw,position,current,result:queryDslCompletion({...current,position,stagedAuthoredReferenceRoles:true})};};
const root=["nui 1","layer Outline","namespace Detail {","layer Outline","}","module Piece() {","layer Outline","layer Hidden","namespace Deep {","namespace Inner {","layer Outline","style Outline {"," width:1px,","}","point Outline in Outline=coordinate(x:1,y:1)","}","}","export {layer seam:layer Deep::Inner::Outline, Mark:Deep::Inner::Outline}","}","namespace Placed {","instance A=Piece()","instance B=Piece()","}","group Parts=Placed::*","layout L {","place Parts(at:(0,0))","}"].join("\n");
it("#3062 deep Layer export RHS selects the exact terminal despite root, style and geometry namesakes",()=>{
 const marked=root.replace("layer Deep::Inner::Outline,","layer Deep::Inner::Ou|tline,"),{raw,position,current,result}=query(marked);
 expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);expect(result?.category).toBe("exportLayerTarget");
 const layer=current.compiled.sourceLexicalNamespace?.layerDeclarations.find(row=>row.statement.line===11);expect(layer).toBeDefined();expect(result?.candidates).toEqual([expect.objectContaining({kind:"layer",label:"Outline",identity:layer!.statementId})]);
 const range=result!.replacementRange;expect(raw.slice(range.from,range.to)).toBe("Outline");const edited=raw.slice(0,range.from)+dslCompletionInsertionTextFor(result!.candidates[0]!,result!.category,range,raw)+raw.slice(range.to);expect(edited).toBe(raw);
 const expected=raw.indexOf("layer Outline",raw.indexOf("namespace Inner"))+6;expect(queryDslDefinition({...current,position})?.declarationRange).toEqual({from:expected,to:expected+7});
});
it.each(["svg S(layout:L,layers:[::Outline,Detail::Outline,Placed::A.se|am,Placed::B.seam],margin:0)","print S(layout:L,layers:[::Outline,Detail::Outline,Placed::A.seam,Placed::B.se|am],paper:a4,overlap:10)"])("#3062 public output selector retains actual runtime receiver (%s)",site=>{
 const {raw,current,result}=query(root+"\n"+site);expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);expect(result?.category).toBe("publicLayerMember");expect(result?.candidates.map(c=>[c.kind,c.label])).toEqual([["layer","seam"]]);
 const range=result!.replacementRange;expect(raw.slice(range.from,range.to)).toBe("seam");const after=state(raw);const out=site.startsWith("svg")?after.compiled.document?.svgOutputs[0]:after.compiled.document?.printOutputs[0];
 const layers=out?.layers??[];expect(layers).toHaveLength(4);expect(layers[0]?.identity).not.toBe(layers[1]?.identity);expect(layers[2]?.publicLayer?.slotName).toBe("seam");expect(layers[3]?.publicLayer?.slotName).toBe("seam");expect(layers[2]?.publicLayer?.receiverStatementId).not.toBe(layers[3]?.publicLayer?.receiverStatementId);expect(layers[2]?.identity).not.toBe(layers[3]?.identity);expect(layers[2]?.publicLayer?.layerStatementId).toBe(layers[3]?.publicLayer?.layerStatementId);
});
it.each(["::Ou|tline","Detail::Ou|tline","Placed::Missing.se|am","Placed::A.Mark|","all Ou|tline"])("#3062 direct-qualified, invalid and name-wide selectors never fall back to unrelated Layer candidates (%s)",selector=>{
 const {result}=query(root+`\nsvg S(layout:L,layers:[${selector}],margin:0)`);expect(result?.candidates.filter(c=>c.kind==="layer")??[]).toEqual([]);
});

it("#3062 valid all-by-name output selector is distinct from a declaration and public receiver",()=>{
 const raw=root+"\nsvg S(layout:L,layers:[all Outline,Placed::A.seam],margin:0)",current=state(raw);expect(current.compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);const selections=current.compiled.document?.svgOutputs[0]?.layers;expect(selections?.[0]).toMatchObject({kind:"allByName",name:"Outline"});expect(selections?.[0]?.identity).toBeUndefined();expect(selections?.[1]?.publicLayer?.slotName).toBe("seam");
});

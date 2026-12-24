import { expect,it,inject } from "vitest";
import { buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,
  SavedDocumentArtifactCache,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { compileDslDocument,createModuleRuntimeContext,authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,
  queryDslCanvasRevealSourceTarget,projectDslRevealRuntimeStatementOwner,projectDslRevealRuntimeTarget } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { runtimeGeometryStagePublication } from "../geometry/runtimeGeometryStagePublication";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";

const rootId=documentIdFromHost("file:///authored-runtime/root.nui"),libraryId=documentIdFromHost("file:///authored-runtime/lib.nui");
const library=["nui 1","export module Foreign(base:point) {","point Other=offset(from:base,dx:1,dy:0)",
  "point Wrong=offset(from:Other,dx:2,dy:0)","export { Wrong }","}"].join("\n");
const text=["nui 1",'import "./lib.nui" as lib',"module Local(base:point) {",
  "point Read=offset(from:base,dx:5,dy:0)","export { Read }","}",
  "point A=coordinate(x:10,y:20)","point B=coordinate(x:50,y:60)","example {",
  "instance One=Local(base:A)","instance Two=Local(base:B)","instance Other=lib::Foreign(base:A)","}"].join("\n");
const fixture=async(sourceText=text)=>{
  const cache=new SavedDocumentArtifactCache();
  const source={kind:"root-current" as const,documentId:rootId,normalizedSource:sourceText,sourceRevision:7};
  const loader={loadSavedDependency:async()=>({status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId:libraryId,
    normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost(library)}})};
  const first=await buildMultiDocumentImportGraph({root:source,loader,cache,declarationContributors:[moduleDeclarationContributor],stagedAuthoredEndpoint:true});
  const root=first.nodes.get(rootId)!.artifact,foreign=first.nodes.get(libraryId)!.artifact;
  const localIndex=root.parsed.statements.findIndex(row=>row.name==="Read"),foreignIndex=foreign.parsed.statements.findIndex(row=>row.name==="Wrong");
  expect(localIndex).toBe(foreignIndex);
  // Deliberate collision: identical local stable ID in distinct documents.
  // Qualification applies to *all* runtime paths in this saved graph.
  const ids=new Map(root.statementIdByStatementIndex);
  ids.set(localIndex,foreign.statementIdByStatementIndex.get(foreignIndex)!);
  const graph=await buildMultiDocumentImportGraph({root:source,loader,cache,declarationContributors:[moduleDeclarationContributor],stagedAuthoredEndpoint:true,rootStatementIdByStatementIndex:ids});
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const compiled=compileDslDocument(sourceText,{preparsed:graph.nodes.get(rootId)!.artifact.parsed,assignedStatementIds:ids,sourceRevision:7,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
  expect(compiled.diagnostics).toEqual([]);
  expect(context.qualifiesRuntimePaths).toBe(true);
  return{compiled,context,source,localIndex,foreignIndex};
};
it("projects exact same-index saved and root owners, with reversible qualified occurrence paths",async()=>{
 const {compiled,localIndex,foreignIndex}=await fixture();
 const ownership={...compiled,statementMap:compiled.statementMap!};
 const local=authoredRuntimeSourceOccurrences(ownership,localIndex,rootId);
 const foreign=authoredRuntimeSourceOccurrences(ownership,foreignIndex,libraryId);
 expect(local).toHaveLength(2);expect(foreign).toHaveLength(1);
 expect(local?.map(row=>compiled.document!.elements.find(e=>e.id===row.owner.runtimeElementId)?.name)).toEqual(["Read","Read"]);
 expect(foreign?.map(row=>compiled.document!.elements.find(e=>e.id===row.owner.runtimeElementId)?.name)).toEqual(["Wrong"]);
 for(const row of [...local!,...foreign!]){
   expect(row.runtimeInstancePath).not.toEqual(row.sourceInstancePath);
   expect(sourceOwnerForRuntimeElementId(ownership,row.owner.runtimeElementId)).toEqual(row.owner);
 }
 expect(projectDslRevealRuntimeStatementOwner(compiled,localIndex).candidates).toEqual(local!.map(row=>row.owner.runtimeElementId));
 expect(projectDslRevealRuntimeStatementOwner(compiled,foreignIndex,libraryId).candidates).toEqual(foreign!.map(row=>row.owner.runtimeElementId));
 if(!isLastGoodDslDocument(compiled))throw Error("Missing completed runtime fixture");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Expected real Rust stdio");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
   const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
   expect(evaluation.errors).toEqual([]);
   expect(local!.map(row=>evaluation.computedGeometry.get(row.owner.runtimeElementId))).toEqual([
     expect.objectContaining({name:"Read",x:15,y:20}),expect.objectContaining({name:"Read",x:55,y:60})]);
   expect(evaluation.computedGeometry.get(foreign![0]!.owner.runtimeElementId)).toMatchObject({name:"Wrong",x:13,y:20});
 }finally{rust.dispose();}

});
it("uses qualified runtime occurrence paths to reveal both actual Module input values",async()=>{
 const {compiled,source}=await fixture();
 const at=text.indexOf("from:base")+"from:".length;
 const result=queryDslCanvasRevealSourceTarget({source,compiled,position:at});
 expect(result.status).toBe("resolved");
 if(result.status!=="resolved")throw Error("Missing source target");
 const projection=projectDslRevealRuntimeTarget({target:result.target,compiled,moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements:compiled.document!.elements});
 expect(projection.candidates.map(id=>compiled.document!.elements.find(row=>row.id===id)?.name)).toEqual(["A","B"]);
});


it("does not fall back to a different owner when exact origin provenance is stale or missing",async()=>{
 const {compiled,localIndex}=await fixture();
 const ownership={...compiled,statementMap:compiled.statementMap!};
 const rows=authoredRuntimeSourceOccurrences(ownership,localIndex,rootId)!;
 const materialization=compiled.moduleMaterialization!,id=rows[0]!.owner.runtimeElementId;
 const origin=materialization.originByRuntimeElementId.get(id)!;
 const forged={...origin,sourceIdentity:{documentId:libraryId,localIdentity:origin.sourceStatementId}};
 const corrupted={...materialization,originByRuntimeElementId:new Map(materialization.originByRuntimeElementId).set(id,forged)};
 expect(authoredRuntimeSourceOccurrences({...ownership,moduleMaterialization:corrupted},localIndex,rootId)).toBeNull();
 expect(projectDslRevealRuntimeStatementOwner({...compiled,moduleMaterialization:corrupted},localIndex).candidates).toEqual([]);
});


it.each([0,1,2])("distinguishes %s actual local Module occurrences from saved lookalikes",async count=>{
 const sourceText=text.split("\n").filter(line=>count===2||(!line.startsWith("instance Two=")&&
   (count===1||!line.startsWith("instance One=")))).join("\n");
 const {compiled,localIndex}=await fixture(sourceText);
 const owners=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap!},localIndex,rootId);
 expect(owners).toHaveLength(count);
 expect(projectDslRevealRuntimeStatementOwner(compiled,localIndex).candidates).toHaveLength(count);
});
it("keeps generated part ownership distinct from the generator and original geometry",async()=>{
 const sourceText=text.replace("export { Read }","line Rail=segment(start:base,end:Read)\ntransformCopy Copy(startPoint:base,endPoint:Read,parts:[Part:Rail])\nreverse Copy.Part()\nexport { Read }");
 const {compiled}=await fixture(sourceText);
 const railIndex=compiled.statements.findIndex(row=>row.name==="Rail");
 const partIndex=compiled.statements.findIndex(row=>row.kind==="element"&&!!row.extractPart&&row.name==="Part");
 const copyIndex=compiled.statements.findIndex(row=>row.kind==="extract"&&row.name==="Copy");
 const ownership={...compiled,statementMap:compiled.statementMap!};
 expect(railIndex).toBeGreaterThan(0);expect(partIndex).toBeGreaterThan(railIndex);expect(copyIndex).toBeGreaterThan(railIndex);
 const rails=authoredRuntimeSourceOccurrences(ownership,railIndex,rootId);
 const parts=authoredRuntimeSourceOccurrences(ownership,partIndex,rootId);
 expect(rails).toHaveLength(2);expect(parts).toHaveLength(2);
 const ids=[...rails!,...parts!].map(row=>row.owner.runtimeElementId);
 expect(new Set(ids).size).toBe(4);
 expect(parts?.every(row=>row.owner.sourceStatementIndex===partIndex)).toBe(true);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing completed runtime fixture");
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Expected real Rust stdio");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try {
   const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
   expect(evaluation.errors).toEqual([]);
   for(const [i,part] of parts!.entries()){
     const ownerId=part.owner.runtimeElementId;
     const railId=rails![i]!.owner.runtimeElementId;
     const x=i===0?10:50,y=i===0?20:60;
     expect(evaluation.computedGeometry.get(railId)).toMatchObject({kind:"line",start:{x,y},end:{x:x+5,y}});
     expect(runtimeGeometryStagePublication(evaluation,ownerId,["base"])).toMatchObject({kind:"offsetLine",start:{x:x+5,y},end:{x:x+10,y}});
     expect(runtimeGeometryStagePublication(evaluation,ownerId,["final"])).toMatchObject({kind:"offsetLine",start:{x:x+10,y},end:{x:x+5,y}});
     expect(sourceOwnerForRuntimeElementId(ownership,ownerId)).toEqual(part.owner);
   }
 } finally {rust.dispose();}

});

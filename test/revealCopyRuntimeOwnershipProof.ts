import { expect,inject } from "vitest";
import { buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,
  SavedDocumentArtifactCache,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { compileDslDocument,createModuleRuntimeContext,authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,
  projectDslRevealRuntimeStatementOwner } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { runtimeGeometryStagePublication } from "../src/geometry/runtimeGeometryStagePublication";
import { createRustStdioParityClient } from "./evaluationParitySupport";

export const rootId=documentIdFromHost("file:///authored-runtime/root.nui"),libraryId=documentIdFromHost("file:///authored-runtime/lib.nui");
const library=["nui 1","export module Foreign(base:point) {","point Other=offset(from:base,dx:1,dy:0)",
  "point Wrong=offset(from:Other,dx:2,dy:0)","export { Wrong }","}"].join("\n");
export const text=["nui 1",'import "./lib.nui" as lib',"module Local(base:point) {",
  "point Read=offset(from:base,dx:5,dy:0)","export { Read }","}",
  "point A=coordinate(x:10,y:20)","point B=coordinate(x:50,y:60)","example {",
  "instance One=Local(base:A)","instance Two=Local(base:B)","instance Other=lib::Foreign(base:A)","}"].join("\n");
export const fixture=async(sourceText=text)=>{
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
export const proveGeneratedRuntimeStageOwnership=async()=>{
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
 expect(authoredRuntimeSourceOccurrences(ownership,copyIndex,rootId)).toEqual([]);
 expect(projectDslRevealRuntimeStatementOwner(compiled,copyIndex,rootId).candidates).toEqual([]);
 expect(projectDslRevealRuntimeStatementOwner(compiled,partIndex,rootId).candidates).toEqual(parts!.map(row=>row.owner.runtimeElementId));
 expect(parts!.map(row=>compiled.document!.elements.find(element=>element.id===row.owner.runtimeElementId)?.type)).toEqual(["materializedPath","materializedPath"]);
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

};

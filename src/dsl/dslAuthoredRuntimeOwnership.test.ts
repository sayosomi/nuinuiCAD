import { expect,it,inject } from "vitest";
import { authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,
  queryDslCanvasRevealSourceTarget,projectDslRevealRuntimeStatementOwner,projectDslRevealRuntimeTarget,
  queryDslOutputPreviewRevealSourceTarget,projectDslOutputPreviewRevealRuntimeTarget,isDslOutputPreviewRevealSourceTargetStructurallyAvailable } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";

import { fixture,rootId,libraryId,text,proveGeneratedRuntimeStageOwnership } from "../../test/revealCopyRuntimeOwnershipProof";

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


it("never interprets a missing forward runtime row or reverse origin as an absent occurrence",async()=>{
  const {compiled,source,localIndex}=await fixture();
  const ownership={...compiled,statementMap:compiled.statementMap!};
  const rows=authoredRuntimeSourceOccurrences(ownership,localIndex,rootId)!;
  const materialization=compiled.moduleMaterialization!,id=rows[0]!.owner.runtimeElementId;
  const instance=materialization.executionStatements.find(entry=>entry.origin?.kind==="moduleInstance"&&entry.origin.instancePath[0]===rows[0]!.sourceInstancePath[0])!;
  expect(instance).toBeDefined();
  const withoutEntry=(id:string)=>({...materialization,executionStatements:materialization.executionStatements.filter(entry=>entry.runtimeElementId!==id)});
  const withoutOrigin=(id:string)=>{const origins=new Map(materialization.originByRuntimeElementId);origins.delete(id);return {...materialization,originByRuntimeElementId:origins};};
  const duplicate=(id:string)=>({...materialization,executionStatements:[...materialization.executionStatements,
    materialization.executionStatements.find(entry=>entry.runtimeElementId===id)!]});
  for(const corrupt of [withoutEntry(id),withoutOrigin(id),duplicate(id)]){
    expect(authoredRuntimeSourceOccurrences({...ownership,moduleMaterialization:corrupt},localIndex,rootId)).toBeNull();
    expect(projectDslRevealRuntimeStatementOwner({...compiled,moduleMaterialization:corrupt},localIndex).candidates).toEqual([]);
  }
  const at=text.indexOf("from:base")+"from:".length;
  const result=queryDslCanvasRevealSourceTarget({source,compiled,position:at});
  if(result.status!=="resolved")throw Error("Missing source target");
  for(const corrupt of [withoutEntry(instance.runtimeElementId),withoutOrigin(instance.runtimeElementId),duplicate(instance.runtimeElementId)]){
    const projection=projectDslRevealRuntimeTarget({target:result.target,compiled:{...compiled,moduleMaterialization:corrupt},
      moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements:compiled.document!.elements});
    expect(projection.candidates).toEqual([null]);
    expect(projection.ownerCandidates).toEqual([]);
  }
});

it("does not reveal a healthy reader as fallback for a corrupt referenced owner roster",async()=>{
  const sourceText=text.replace("export { Read }","line Rail=segment(start:base,end:Read)\nexport { Read }");
  const {compiled,source,localIndex}=await fixture(sourceText);
  const ownership={...compiled,statementMap:compiled.statementMap!};
  const rows=authoredRuntimeSourceOccurrences(ownership,localIndex,rootId)!;
  const materialization=compiled.moduleMaterialization!,id=rows[0]!.owner.runtimeElementId;
  const at=sourceText.indexOf("end:Read")+"end:".length;
  const target=queryDslCanvasRevealSourceTarget({source,compiled,position:at});
  if(target.status!=="resolved")throw Error("Missing source target");
  const project=(current:typeof compiled)=>projectDslRevealRuntimeTarget({target:target.target,compiled:current,
    moduleGeometryRuntime:compiled.moduleGeometryRuntime,elements:compiled.document!.elements});
  const baseline=project(compiled);
  expect(baseline.candidates).toEqual(rows.map(row=>row.owner.runtimeElementId));
  expect(baseline.ownerCandidates).toHaveLength(2);
  const corrupt={...materialization,executionStatements:materialization.executionStatements.filter(entry=>entry.runtimeElementId!==id)};
  expect(project({...compiled,moduleMaterialization:corrupt})).toEqual({candidates:[null],ownerCandidates:[]});
});

it.each([0,1,2])("distinguishes %s actual local Module occurrences from saved lookalikes",async count=>{
 const sourceText=text.split("\n").filter(line=>count===2||(!line.startsWith("instance Two=")&&
   (count===1||!line.startsWith("instance One=")))).join("\n");
 const {compiled,localIndex}=await fixture(sourceText);
 const owners=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap!},localIndex,rootId);
 expect(owners).toHaveLength(count);
 expect(projectDslRevealRuntimeStatementOwner(compiled,localIndex).candidates).toHaveLength(count);
 if(!isLastGoodDslDocument(compiled))throw Error("Missing completed runtime fixture");
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Expected real Rust stdio");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
   const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
   expect(prepared.rustEligible).toBe(true);
   const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
   expect(evaluation.errors).toEqual([]);
   expect([...evaluation.computedGeometry.values()].filter(row=>row.name==="Read").map(row=>row.kind==="point"?[row.x,row.y]:null))
     .toEqual([[15,20],[55,60]].slice(0,count));
   expect(owners?.map(row=>row.owner.runtimeElementId)).toEqual([...evaluation.computedGeometry.values()].filter(row=>row.name==="Read").map(row=>row.elementId));
 }finally{rust.dispose();}
});
it("keeps generated part ownership distinct from the generator and original geometry",proveGeneratedRuntimeStageOwnership);

it("keeps two placements of one exact root instance distinct from its unplaced peer",async()=>{
 const sourceText=text.replace("export { Read }","line Outline=segment(start:base,end:Read)\nexport { Read, Outline }")+"\n"+
   ["instance Printable=Local(base:A)","instance NotPlaced=Local(base:B)","layout Sheet {",
    "place Printable(at:(0,0))","place Printable(at:(80,0))","}","svg Print(layout:Sheet,layers:[default])"].join("\n");
 const {compiled,source}=await fixture(sourceText);
 const query=(offset:number)=>{
   const found=queryDslOutputPreviewRevealSourceTarget({source,compiled,position:offset});
   if(found.status!=="resolved")throw Error("Missing exact Output target");
   return found.target;
 };
 const printable=query(sourceText.indexOf("instance Printable")+"instance ".length);
 const peer=query(sourceText.indexOf("instance NotPlaced")+"instance ".length);
 expect(printable.kind).toBe("group");expect(peer.kind).toBe("group");
 if(printable.kind!=="group"||peer.kind!=="group")throw Error("Missing concrete root instance");
 const available=(target:typeof printable|typeof peer)=>isDslOutputPreviewRevealSourceTargetStructurallyAvailable({target,compiled});
 expect(available(printable)).toBe(true);expect(available(peer)).toBe(false);
 const projection=(target:typeof printable)=>projectDslOutputPreviewRevealRuntimeTarget({target,compiled,elements:compiled.document!.elements});
 expect(projection(printable)).toMatchObject({status:"resolved",target:{runtimeElementIds:[printable.elementId]}});
 expect(projection({...printable,elementId:peer.elementId})).toEqual({status:"failed",reason:"no-runtime-target"});
 const placements=[sourceText.indexOf("place Printable"),sourceText.lastIndexOf("place Printable")].map(offset=>query(offset+2));
 expect(placements).toEqual([expect.objectContaining({kind:"place",placementIndex:0}),expect.objectContaining({kind:"place",placementIndex:1})]);
 if(placements[0]?.kind!=="place"||placements[1]?.kind!=="place")throw Error("Missing placement targets");
 expect(placements[0].placementId).not.toBe(placements[1].placementId);
 expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({compiled,target:placements[1]})).toBe(true);
 expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({compiled,target:{...placements[0],placementIndex:1}})).toBe(false);
});

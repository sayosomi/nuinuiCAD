import { expect,it,inject } from "vitest";
import { authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,
  queryDslCanvasRevealSourceTarget,projectDslRevealRuntimeStatementOwner,projectDslRevealRuntimeTarget } from "@nuinuicad/nui-language";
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


it.each([0,1,2])("distinguishes %s actual local Module occurrences from saved lookalikes",async count=>{
 const sourceText=text.split("\n").filter(line=>count===2||(!line.startsWith("instance Two=")&&
   (count===1||!line.startsWith("instance One=")))).join("\n");
 const {compiled,localIndex}=await fixture(sourceText);
 const owners=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap!},localIndex,rootId);
 expect(owners).toHaveLength(count);
 expect(projectDslRevealRuntimeStatementOwner(compiled,localIndex).candidates).toHaveLength(count);
});
it("keeps generated part ownership distinct from the generator and original geometry",proveGeneratedRuntimeStageOwnership);

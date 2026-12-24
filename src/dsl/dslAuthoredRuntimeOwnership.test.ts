import { expect,it,inject } from "vitest";
import { authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,createExactAuthoredRuntimeSourceOccurrenceLookup,exactAuthoredRuntimeSourceOccurrenceFor,
  queryDslCanvasRevealSourceTarget,projectDslRevealRuntimeStatementOwner,projectDslRevealRuntimeTarget,
  queryDslOutputPreviewRevealSourceTarget,projectDslOutputPreviewRevealRuntimeTarget,isDslOutputPreviewRevealSourceTargetStructurallyAvailable } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { referencePickIdentityForSelectedElement, scopedExampleBodyCopyFor, generatedCanvasReferenceRoots } from "../model/referencePickCandidates";
import { canvasModuleDefinitionReferenceCopyLeaf, canvasExampleCopyOccurrenceFor } from "../vscode/canvasReferenceCopy";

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



it("rejects a corrupted ordinary forward map at both Output name and owner caret",async()=>{
 const {compiled,source}=await fixture();
 const a=compiled.document?.elements.find(element=>element.name==="A");
 const b=compiled.document?.elements.find(element=>element.name==="B");
 if(!a||!b||!compiled.statementMap)throw Error("Missing ordinary fixture");
 const index=compiled.statementMap.byElementId.get(a.id)?.statementIndex;
 if(index===undefined)throw Error("Missing authored point");
 const healthy=compiled.statementMap;
 const bad={...compiled,statementMap:{...healthy,elementIdByStatementIndex:new Map(healthy.elementIdByStatementIndex).set(index,b.id)}};
 for(const offset of [1,"point ".length]){
   const position=source.normalizedSource.indexOf("point A")+offset;
   const good=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   expect(good).toMatchObject({status:"resolved",target:{kind:"geometry",elementId:a.id,sourceStatementIndex:index}});
   if(good.status!=="resolved"||good.target.kind!=="geometry")throw Error("Missing exact current target");
   const materialization=compiled.moduleMaterialization!;
   const missing={...compiled,moduleMaterialization:{...materialization,executionStatements:materialization.executionStatements.filter(row=>row.runtimeElementId!==a.id)}};
   for(const corrupted of [bad,missing]){
     expect(queryDslOutputPreviewRevealSourceTarget({source,compiled:corrupted,position})).toEqual({status:"failed",reason:"no-target"});
     expect(isDslOutputPreviewRevealSourceTargetStructurallyAvailable({compiled:corrupted,target:good.target})).toBe(false);
     expect(projectDslOutputPreviewRevealRuntimeTarget({compiled:corrupted,target:good.target,elements:compiled.document!.elements})).toEqual({status:"failed",reason:"no-runtime-target"});
   }
 }
});


it("copying a selected private Module drawable requires the same exact reverse source owner",async()=>{
 const sourceText=text.replace("export { Read }","point Private=offset(from:Read,dx:1,dy:0)\nexport { Read }");
 const {compiled}=await fixture(sourceText);
 const index=compiled.statements.findIndex(row=>row.name==="Private");
 const rows=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap!},index,rootId)!;
 expect(rows).toHaveLength(2);
 const id=rows[0]!.owner.runtimeElementId;
 const leaf=canvasModuleDefinitionReferenceCopyLeaf(compiled,id,rootId);
 expect(leaf?.sourceText).toContain("Private");
 expect(leaf?.moduleDefinitionScope).toBeDefined();
 const materialization=compiled.moduleMaterialization!,origin=materialization.originByRuntimeElementId.get(id)!;
 const forged={...origin,sourceIdentity:{documentId:libraryId,localIdentity:origin.sourceStatementId}};
 const corrupted={...materialization,originByRuntimeElementId:new Map(materialization.originByRuntimeElementId).set(id,forged)};
 expect(canvasModuleDefinitionReferenceCopyLeaf({...compiled,moduleMaterialization:corrupted},id,rootId)).toBeNull();
 expect(canvasModuleDefinitionReferenceCopyLeaf(compiled,id,libraryId)).toBeNull();
});

it("selected Copy requires the exact forward roster as well as its reverse source owner",async()=>{
 const {compiled}=await fixture(text.replace("export { Read }","point Private=offset(from:Read,dx:1,dy:0)\nexport { Read }"));
 const materialization=compiled.moduleMaterialization!;
 const index=compiled.statements.findIndex(row=>row.name==="Private");
 const privateId=authoredRuntimeSourceOccurrences({...compiled,statementMap:compiled.statementMap!},index,rootId)![0]!.owner.runtimeElementId;
 const ordinaryId=compiled.document!.elements.find(row=>row.name==="A")!.id;
 expect(canvasModuleDefinitionReferenceCopyLeaf(compiled,privateId,rootId)).not.toBeNull();
 expect(canvasExampleCopyOccurrenceFor(compiled,privateId)).not.toBeNull();
 expect(referencePickIdentityForSelectedElement(compiled,ordinaryId,true)).not.toBeNull();
 for(const id of [privateId,ordinaryId]){
  const row=materialization.executionStatements.find(entry=>entry.runtimeElementId===id)!;
  const corruptions=[
   materialization.executionStatements.filter(entry=>entry.runtimeElementId!==id),
   [...materialization.executionStatements,row],
   materialization.executionStatements.map(entry=>entry.runtimeElementId===id?{...entry,runtimeInstancePath:["wrong-instance"]}:entry)
  ];
  for(const executionStatements of corruptions){
   const corrupt={...compiled,moduleMaterialization:{...materialization,executionStatements}};
   if(id===privateId){
    expect(canvasModuleDefinitionReferenceCopyLeaf(corrupt,id,rootId)).toBeNull();
    expect(canvasExampleCopyOccurrenceFor(corrupt,id)).toBeNull();
   }else expect(referencePickIdentityForSelectedElement(corrupt,id,true)).toBeNull();
  }
 }
 const {compiled:example}=await fixture(text.replace("instance One=Local(base:A)","namespace TailScope {\npoint Tail=coordinate(x:71,y:72)\n}\ninstance One=Local(base:A)"));
 const tail=example.document!.elements.find(row=>row.name==="Tail")!.id;
 expect(scopedExampleBodyCopyFor(example,tail)).not.toBeNull();
 const current=example.moduleMaterialization!;
 expect(scopedExampleBodyCopyFor({...example,moduleMaterialization:{...current,executionStatements:current.executionStatements.filter(row=>row.runtimeElementId!==tail)}},tail)).toBeNull();
});

it.each([50,100])("keeps passive Example and generated name publication linear in %i authored rows",async count=>{
 const {compileIntegratedReveal}=await import("../../test/revealCopyIntegratedFixture");
 const {projectVscodeLocalExampleCopyOccurrences}=await import("../vscode/multiDocumentRuntimeTransport");
 const common=["nui 1","module Local() {","point M=coordinate(x:1,y:2)","}","instance One=Local()"];
 const ordinary=Array.from({length:count},(_,i)=>"point P"+i+"=coordinate(x:"+i+",y:0)");
 const templates=Array.from({length:count},(_,i)=>"point X"+i+"=coordinate(x:"+i+",y:i)");
 const scenarios=[
   {lines:[...common,...ordinary,"example {","namespace Tail {",...ordinary.map((_,i)=>"point E"+i+"=coordinate(x:"+i+",y:10)"),"}","}"],kind:"tail"},
   {lines:[...common,"for i in range(min:0,max:1,step:1) {",...templates,"}"],kind:"generated"},
   {lines:["nui 1","module Draft() {","point A=coordinate(x:0,y:0)","line L=segment(start:A,end:(10,0))",
     "transformCopy Work(startPoint:A,parts:["+Array.from({length:count},(_,i)=>"Part"+i+":L").join(",")+"])","}","example {","instance View=Draft()","}"],kind:"module-parts"}
 ];
 for(const {lines,kind} of scenarios){
   const {compiled}=await compileIntegratedReveal(lines.join("\n"));
   const materialization=compiled.moduleMaterialization!;
   const rows=materialization.executionStatements;
   let reads=0;
   const counted=new Proxy(rows,{get(target,property,receiver){
     if(property===Symbol.iterator)return function*(){for(const row of target){reads++;yield row;}};
     return Reflect.get(target,property,receiver);
   }});
   const current={...compiled,moduleMaterialization:{...materialization,executionStatements:counted}};
   if(kind==="generated"){
     expect(generatedCanvasReferenceRoots(current).size).toBe(count);
   }else{
     const actual=projectVscodeLocalExampleCopyOccurrences(compiled.moduleRuntimeContext!.graph,current);
     if(kind==="tail")expect(actual.filter(row=>"exampleTail" in row)).toHaveLength(count);
     else expect(actual.filter(row=>compiled.document.elements.some(element=>element.id===row.runtimeElementId&&element.type==="materializedPath"))).toHaveLength(count);
   }
   // An operation-count gate, not a machine-dependent wall time. The
   // former per-drawable full roster scan exceeded this by a wide margin.
   expect(reads).toBeLessThanOrEqual(rows.length*5);
 }
});
it("fresh indexed and single exact occurrence proofs reject the same damaged roster",async()=>{
 const {compiled,localIndex}=await fixture();
 const document={...compiled,statementMap:compiled.statementMap!};
 const ids=authoredRuntimeSourceOccurrences(document,localIndex,rootId)!.map(row=>row.owner.runtimeElementId);
 const materialization=compiled.moduleMaterialization!;
 const id=ids[0]!,row=materialization.executionStatements.find(entry=>entry.runtimeElementId===id)!;
 const candidates=[
  materialization.executionStatements,
  materialization.executionStatements.filter(entry=>entry.runtimeElementId!==id),
  [...materialization.executionStatements,row],
  materialization.executionStatements.map(entry=>entry.runtimeElementId===id?{...entry,sourceStatementIndex:localIndex+1}:entry),
  materialization.executionStatements.map(entry=>entry.runtimeElementId===id?{...entry,runtimeInstancePath:["other"]}:entry),
  materialization.executionStatements.map(entry=>entry.runtimeElementId===id?{...entry,origin:undefined}:entry)
 ];
 for(const [i,executionStatements] of candidates.entries()){
  const current={...document,moduleMaterialization:{...materialization,executionStatements}};
  const indexed=createExactAuthoredRuntimeSourceOccurrenceLookup(current);
  for(const runtimeElementId of ids){
    const direct=exactAuthoredRuntimeSourceOccurrenceFor(current,runtimeElementId);
    expect(indexed(runtimeElementId)).toEqual(direct);
    if(i===0)expect(direct).not.toBeNull();else expect(direct).toBeNull();
  }
 }
});

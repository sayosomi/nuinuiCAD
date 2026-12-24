import { queryDslCanvasRevealRuntimeSemantic } from "../src/dsl/dslCanvasRevealRuntime";
import { expect,inject } from "vitest";
import { buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,
  SavedDocumentArtifactCache,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { compileDslDocument,parseDslSnapshot,createModuleRuntimeContext,authoredRuntimeSourceOccurrences,sourceOwnerForRuntimeElementId,
  projectDslRevealRuntimeStatementOwner,queryDslCanvasRevealSourceTarget,projectDslRevealRuntimeTarget,queryDslSourceGeometryReferenceCopy,queryDslOutputPreviewRevealSourceTarget,projectDslOutputPreviewRevealRuntimeTarget,isDslOutputPreviewRevealSourceTargetStructurallyAvailable } from "@nuinuicad/nui-language";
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

export const proveRootInstancePlacement=async()=>{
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
};


export const proveProjectedCanvasPresentation=async()=>{
  const {compiled,source}=await fixture();
  const elements=compiled.document!.elements;
  const position=text.indexOf("from:base")+"from:".length;
  const result=queryDslCanvasRevealSourceTarget({source,compiled,position});
  if(result.status!=="resolved"||result.target.kind!=="semantic")throw Error("Expected exact semantic reference");
  const a=elements.find(row=>row.name==="A")!,b=elements.find(row=>row.name==="B")!;
  const owners=elements.filter(row=>row.name==="Read").map(row=>row.id);
  expect(owners).toHaveLength(2);
  const projection=projectDslRevealRuntimeTarget({target:result.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
  expect(projection.candidates).toEqual([a.id,b.id]);expect(projection.ownerCandidates).toEqual(owners);
  const all=new Set(elements.map(row=>row.id));
  const present=(visible:ReadonlySet<string>,enabled:ReadonlySet<string>=all,eligible:ReadonlySet<string>=all)=>
    queryDslCanvasRevealRuntimeSemantic(result.target as Extract<typeof result.target,{kind:"semantic"}>,{...projection,unresolvedCause:"unresolved"},
      {elements,effectiveVisibleElementIds:visible,effectiveEnabledElementIds:enabled,selectionEligibleElementIds:eligible});
  expect(present(all)).toMatchObject({status:"resolved",runtimeElementIds:[a.id,b.id],degradations:[]});
  const without=(...ids:string[])=>new Set([...all].filter(id=>!ids.includes(id)));
  for(const [cause,visible,enabled,eligible] of [
    ["hidden",without(b.id),all,all],["disabled",all,without(b.id),all],["runtime-target-unavailable",all,all,without(b.id)]
  ] as const)expect(present(visible,enabled,eligible)).toMatchObject({status:"resolved",runtimeElementIds:[a.id],degradations:[{kind:"partial-targets",omittedCount:1,causes:[cause]}]});
  expect(present(without(a.id,b.id))).toMatchObject({status:"resolved",runtimeElementIds:owners,degradations:[{kind:"owner-fallback",cause:"hidden",referenceText:"base"}]});
  expect(queryDslCanvasRevealRuntimeSemantic(result.target,{candidates:[null],ownerCandidates:[],unresolvedCause:"unresolved"},
    {elements,effectiveVisibleElementIds:all,effectiveEnabledElementIds:all,selectionEligibleElementIds:all}))
    .toEqual({status:"failed",reason:"no-revealable-runtime-target"});
};

export const provePublicCopyIdentity=async()=>{
 const sourceText=text.replace("instance Other=lib::Foreign(base:A)","namespace Nested {\ninstance Other=lib::Foreign(base:A)\npoint Use=offset(from:Other.Wrong,dx:0,dy:0)\n}");
 const {compiled,source}=await fixture(sourceText);
 const at=sourceText.indexOf("Other.Wrong")+2;
 const choices=queryDslSourceGeometryReferenceCopy(source,compiled,at);
 expect(choices.map(choice=>choice.text)).toEqual(["Nested::Other.Wrong","Other.Wrong"]);
 for(const choice of choices){
   const rewritten=sourceText.replace("Other.Wrong",choice.text);
   const rerun=await fixture(rewritten);
   const result=queryDslCanvasRevealSourceTarget({source:rerun.source,compiled:rerun.compiled,position:rewritten.indexOf(choice.text)+1});
   if(result.status!=="resolved")throw Error("Expected same authored reference");
   const projected=projectDslRevealRuntimeTarget({target:result.target,compiled:rerun.compiled,moduleGeometryRuntime:rerun.compiled.moduleGeometryRuntime,elements:rerun.compiled.document!.elements});
   expect(projected.candidates).toHaveLength(1);
   const owner=sourceOwnerForRuntimeElementId({...rerun.compiled,statementMap:rerun.compiled.statementMap!},projected.candidates[0]!);
   expect(owner).toMatchObject({kind:"moduleBody",sourceDocumentId:libraryId,sourceStatementIndex:rerun.foreignIndex});
   const instanceIndex=rerun.compiled.statements.findIndex(row=>row.kind==="moduleInstance"&&row.name==="Other");
   expect(owner?.origin?.instancePath).toEqual([rerun.compiled.statementMap!.statementIdByStatementIndex?.get(instanceIndex)]);
   expect(rerun.compiled.document!.elements.find(row=>row.id===projected.candidates[0])?.name).toBe("Wrong");
 }
};

export const proveRetainedRootPublicCopy=async()=>{
 const savedLibrary=["nui 1","export module Foreign(base:point) {","point Mark=offset(from:base,dx:10,dy:0)","export { Mark }","}"].join("\n");
 const compile=async(draft:boolean)=>{
  const normalizedSource=["nui 1",'import "./lib.nui" as lib',"point A=coordinate(x:1,y:2)","module Local(base:point) {",
   "point Mark=offset(from:base,dx:5,dy:0)","export { Mark }","}",
   "instance Draft=lib::Foreign(base:"+(draft?"<?>":"A")+")","instance Good=Local(base:A)","instance Saved=lib::Foreign(base:A)",
   "point Reader=offset(from:Good.Mark,dx:1,dy:0)","point SavedReader=offset(from:Saved.Mark,dx:1,dy:0)"].join("\n");
  const source={kind:"root-current" as const,documentId:rootId,normalizedSource,sourceRevision:8};
  const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
   loader:{loadSavedDependency:async()=>({status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId:libraryId,normalizedSource:savedLibrary,savedSourceFingerprint:savedSourceFingerprintFromHost(savedLibrary)}})}});
  const artifact=graph.nodes.get(rootId)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:8,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
  return{source,compiled,context,graph};
 };
 for(const draft of [false,true]){
  const {source,compiled,context,graph}=await compile(draft);
  expect(graph.valid).toBe(true);expect(context.valid).toBe(!draft);
  const pos=source.normalizedSource.indexOf("Good.Mark")+1;
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,pos)).toEqual([{text:"::Good.Mark",kind:"full"},{text:"Good.Mark",kind:"equivalent"}]);
  const savedPos=source.normalizedSource.indexOf("Saved.Mark")+1;
  expect(queryDslSourceGeometryReferenceCopy(source,compiled,savedPos)).toEqual(draft?[]:[{text:"::Saved.Mark",kind:"full"},{text:"Saved.Mark",kind:"equivalent"}]);
  expect(queryDslSourceGeometryReferenceCopy({...source,sourceRevision:9},compiled,pos)).toEqual([]);
 }
};

export const proveBuiltinEndpointCopy=()=>{
 const normalizedSource=["nui 1","namespace G {","line L=segment(start:(0,0),end:(10,0))","line M=segment(start:(10,0),end:(10,10))","const Turn:number=lineAngle(L#end,M#start)","}"].join("\n");
 const source={normalizedSource,sourceRevision:1};const preparsed=parseDslSnapshot(source,true);
 const compiled=compileDslDocument(normalizedSource,{preparsed,stagedRootScalarReferenceRoles:true,assignedStatementIds:new Map(preparsed.statements.map((_,i)=>[i,"endpoint-copy:"+i]))});
 expect(compiled.diagnostics).toEqual([]);
 for(const [token,base,endpoint] of [["L#end","L","end"],["M#start","M","start"]] as const)
   for(const offset of [0,token.length-1])expect(queryDslSourceGeometryReferenceCopy(source,compiled,normalizedSource.indexOf(token)+offset)).toEqual([
     {text:"::G::"+base+"#"+endpoint,kind:"full"},{text:"G::"+base+"#"+endpoint,kind:"equivalent"},
     {text:base+"#"+endpoint,kind:"equivalent"},{text:"::G::"+base,kind:"whole"}]);
};

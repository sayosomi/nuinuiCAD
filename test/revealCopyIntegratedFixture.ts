import { expect,inject } from "vitest";
import { compileDslDocument,createModuleRuntimeContext,queryDslCanvasRevealSourceTarget,
  queryDslOutputPreviewRevealSourceTarget,queryDslSourceGeometryReferenceCopy,projectDslRevealRuntimeTarget,
  projectDslOutputPreviewRevealRuntimeTarget,sourceOwnerForRuntimeElementId } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildMultiDocumentImportGraph,analyzeMultiDocumentModuleSemantics,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { createRustStdioParityClient } from "./evaluationParitySupport";
import { referencePickCandidateForSelectedElement } from "../src/model/referencePickCandidates";
import { canvasReferenceCopyLeavesForCandidate } from "../src/vscode/canvasReferenceCopy";
import { runtimeGeometryStagePublication } from "../src/geometry/runtimeGeometryStagePublication";
import { buildOutputPlan } from "../src/output/outputCore";
import { resolveOutputPreviewReveal } from "../src/output/outputPreviewReveal";

export const integratedRevealLibrary=[
 "nui 1","export module Panel(base:point) {","point End=offset(from:base,dx:10,dy:0)",
 "line Rail=segment(start:base,end:End)",
 "transformCopy Copy(startPoint:base,endPoint:End,parts:[Edge:Rail])",
 "export { Edge: Copy.Edge, Rail }","}"
].join("\n");
export const integratedRevealSource=[
 "nui 1",'import "./lib.nui" as lib',"point First=coordinate(x:0,y:0)","point Second=coordinate(x:40,y:0)",
 "namespace Face {","point Tip=coordinate(x:1,y:2)","}",
 "instance A=lib::Panel(base:First)","instance B=lib::Panel(base:Second)",
 "path Whole=from(source:A.Edge)","point Start=offset(from:A.Edge#start,dx:0,dy:1)",
 "point End=offset(from:A.Edge#end,dx:0,dy:1)","point Peer=offset(from:B.Edge#start,dx:0,dy:1)",
 "path Ordinary=from(source:A.Rail)","point Other=offset(from:B.Rail#end,dx:0,dy:1)",
 "line LocalRail=segment(start:First,end:Second)",
 "transformCopy Generated(startPoint:First,endPoint:Second,parts:[LocalEdge:LocalRail])",
 "reverse Generated.LocalEdge()",
 "path LocalWhole=from(source:Generated.LocalEdge)","point LocalStart=offset(from:Generated.LocalEdge#start,dx:0,dy:1)",
 "point LocalEnd=offset(from:Generated.LocalEdge#end,dx:0,dy:1)","group LocalParts=[Generated.LocalEdge]",
 "layout Sheet {","place A(at:(0,0))","place A(at:(80,0))","place B(at:(160,0))","place LocalParts(at:(240,0))","}",
 "svg Print(layout:Sheet,layers:[default])",
 "example {","namespace Face {","point Tip=coordinate(x:90,y:80)","point Use=offset(from:Tip,dx:0,dy:1)","}","}"
].join("\n");
const rootId=documentIdFromHost("file:///integrated-reveal/root.nui"),libraryId=documentIdFromHost("file:///integrated-reveal/lib.nui");
const integratedGraph=async(text:string,library:string)=>{
 const source={kind:"root-current" as const,documentId:rootId,normalizedSource:text,sourceRevision:8};
 const graph=await buildMultiDocumentImportGraph({root:source,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
  loader:{loadSavedDependency:async()=>({status:"loaded" as const,snapshot:{kind:"dependency-saved" as const,documentId:libraryId,
   normalizedSource:library,savedSourceFingerprint:savedSourceFingerprintFromHost(library)}})}});
 return {source,graph,semantics:analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true})};
};
export const compileIntegratedReveal=async(text=integratedRevealSource,library=integratedRevealLibrary)=>{
 const {source,graph,semantics}=await integratedGraph(text,library);
 const artifact=graph.nodes.get(rootId)!.artifact;
 const compiled=compileDslDocument(text,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:8,
   stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,semantics)});
 expect(compiled.diagnostics).toEqual([]);
 if(!isLastGoodDslDocument(compiled))throw Error("Expected complete integrated source");
 return{source,compiled};
};
const provePastedReference=async(choice:string,expectedId:string,compiled:Awaited<ReturnType<typeof compileIntegratedReveal>>["compiled"],example=false,
 fixture?:{text:string;library:string;rust:ReturnType<typeof createRustStdioParityClient>;expected:import("../src/types/geometry").ComputedGeometry})=>{
 const endpoint=choice.endsWith("#start")?"start":choice.endsWith("#end")?"end":undefined;
 const line=example||endpoint?"point PasteProof=offset(from: "+choice+",dx:0,dy:0)":"path PasteProof=from(source: "+choice+")";
 const text=fixture?.text??integratedRevealSource;
 const anchor=example?text.indexOf("\n}\n}",text.indexOf("point Use=offset(from:Tip")):text.indexOf("\nexample {");
 expect(anchor).toBeGreaterThan(0);
 const modified=text.slice(0,anchor)+"\n"+line+text.slice(anchor);
 const rerun=await compileIntegratedReveal(modified,fixture?.library);
 const position=modified.indexOf(choice,anchor+line.indexOf(choice));
 expect(position).toBeGreaterThan(anchor);
 const query=queryDslCanvasRevealSourceTarget({source:rerun.source,compiled:rerun.compiled,position:position+choice.length-1});
 if(query.status!=="resolved"||query.target.kind!=="semantic"||query.target.semantic.kind!=="geometry-reference")throw Error("Pasted choice did not resolve "+choice);
 const target=query.target.semantic.reference.target;
 const actualPointKey=target&&"pointKey" in target?target.pointKey:undefined;
 expect(actualPointKey??undefined).toBe(endpoint);
 const projection=projectDslRevealRuntimeTarget({target:query.target,compiled:rerun.compiled,elements:rerun.compiled.document.elements,moduleGeometryRuntime:rerun.compiled.moduleGeometryRuntime});
 expect(projection.candidates).toHaveLength(1);
 expect(projection.candidates[0]).not.toBeNull();
 const expected=sourceOwnerForRuntimeElementId(compiled,expectedId)!;
 const actual=sourceOwnerForRuntimeElementId(rerun.compiled,projection.candidates[0]!)!;
 // These are independent fresh graph builds, so generated IDs are not
 // reused as an oracle. Compare the exact unchanged document/physical
 // declaration and the authored instance declaration path in each graph.
 expect(actual).toMatchObject({kind:expected.kind,sourceStatementIndex:expected.sourceStatementIndex});
 expect(actual.sourceDocumentId).toBe(expected.sourceDocumentId);
 expect(actual.sourceLocation?.range??actual.statement.range).toEqual(expected.sourceLocation?.range??expected.statement.range);
 const instanceSites=(document:typeof compiled,owner:typeof expected)=>{
  let sourceDocumentId=document.moduleRuntimeContext?.rootDocumentId;
  return (owner.origin?.instancePath??[]).map(id=>{
   const instance=sourceDocumentId&&document.moduleRuntimeContext?.instanceFor({documentId:sourceDocumentId,localIdentity:id});
   if(!instance?.callee?.definitionIdentity)throw Error("Missing independently resolved caller statement");
   sourceDocumentId=instance.callee.definitionIdentity.documentId;
   return {statementIndex:instance.statementIndex,name:instance.name};
  });
 };
 expect(instanceSites(rerun.compiled,actual)).toEqual(instanceSites(compiled,expected));
 if(fixture){
  const prepared=prepareRustEvaluation(rerun.compiled.document.elements,buildEvaluationOptions({compiledDocument:rerun.compiled,evaluationLimitIndex:undefined}));
  expect(prepared.rustEligible).toBe(true);
  const evaluation=evaluationPayloadToResult(await fixture.rust.evaluateInput(prepared.input));
  expect(evaluation.errors).toEqual([]);
  const original=fixture.expected;
  if(original.kind!=="offsetLine"||!original.start||!original.end)throw Error("Expected generated path");
  const pasted=[...evaluation.computedGeometry.values()].find(row=>row.name==="PasteProof");
  const coords=({x,y}:{x:number;y:number})=>({x,y});
  if(endpoint)expect(pasted).toMatchObject({kind:"point",...coords(endpoint==="start"?original.start:original.end)});
  else expect(pasted).toMatchObject({start:coords(original.start),end:coords(original.end)});
 }
};
export const proveIntegratedRevealCopy=async()=>{
 const {source,compiled}=await compileIntegratedReveal();
 const elements=compiled.document.elements;
 const input=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(input.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Expected real Rust stdio");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
  const evaluation=evaluationPayloadToResult(await rust.evaluateInput(input.input));
  expect(evaluation.errors).toEqual([]);
  const edge=(start:number)=>{
   const geometry=[...evaluation.computedGeometry.values()].find(row=>row.name==="Edge"&&row.kind==="offsetLine"&&row.start?.x===start);
   expect(geometry).toMatchObject({kind:"offsetLine",start:{x:start,y:0},end:{x:start+10,y:0}});
   return geometry!.elementId;
  };
  const a=edge(10),b=edge(50);
  expect(a).not.toBe(b);
  for(const id of [a,b])expect(sourceOwnerForRuntimeElementId(compiled,id)).toMatchObject({sourceDocumentId:libraryId});
  const plan=buildOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluation});
  expect(plan.placements).toHaveLength(4);
  expect(plan.placements.map(placement=>placement.drawables.map(row=>row.elementId).filter(id=>id===a||id===b))).toEqual([[a],[a],[b],[]]);
  for(const [token,id] of [["A.Edge",a],["A.Edge#start",a],["A.Edge#end",a],["B.Edge#start",b]] as const){
   const position=source.normalizedSource.indexOf(token,token.startsWith("Generated.")?source.normalizedSource.indexOf("path LocalWhole"):0)+token.length-1;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing scoped operand "+token);
   expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([id]);
   const projected=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   expect(projected).toMatchObject({status:"resolved",target:{runtimeElementIds:[id]}});
   if(projected.status!=="resolved")throw Error("Missing output projection");
   const revealed=resolveOutputPreviewReveal({target:projected.target,elements,plans:[plan],selectedOutputKey:null});
   expect(revealed.status).toBe("resolved");
   if(revealed.status!=="resolved")throw Error("Missing placement");
   expect(revealed.highlightedDrawables).toEqual((id===a?[0,1]:[2]).flatMap(index=>plan.placements[index]!.drawables.filter(row=>row.elementId===id)));
   const choices=queryDslSourceGeometryReferenceCopy(source,compiled,position);
   expect(choices).toContainEqual({text:"::"+token,kind:"full"});
   for(const choice of choices)await provePastedReference(choice.text,id,compiled);
   const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:id,canvasEligibleElementIds:new Set([id]),stagedAuthoredMembers:true,singleCanvasCopy:true});
   const leaves=canvasReferenceCopyLeavesForCandidate(candidate,true);
   const alias=id===a?"A.Edge":"B.Edge";
   expect(leaves.map(leaf=>leaf.sourceText)).toEqual([alias,alias+"#start",alias+"#end"]);
   for(const leaf of leaves)await provePastedReference(leaf.sourceText,id,compiled,false,{text:integratedRevealSource,library:integratedRevealLibrary,rust,expected:evaluation.computedGeometry.get(id)!});
  }
  const rail=(x:number)=>[...evaluation.computedGeometry.values()].find(row=>row.kind==="line"&&row.name==="Rail"&&row.start.x===x)!.elementId;
  const rootGenerated=[...evaluation.computedGeometry.values()].find(row=>row.kind==="offsetLine"&&row.name==="LocalEdge")!;
  expect(rootGenerated).toMatchObject({kind:"offsetLine",start:{x:80,y:0},end:{x:40,y:0}});
  expect(runtimeGeometryStagePublication(evaluation,rootGenerated.elementId,["base"])).toMatchObject({kind:"offsetLine",start:{x:40,y:0},end:{x:80,y:0}});
  expect(runtimeGeometryStagePublication(evaluation,rootGenerated.elementId,["final"])).toMatchObject({kind:"offsetLine",start:{x:80,y:0},end:{x:40,y:0}});
  for(const [token,id] of [["A.Rail",rail(0)],["B.Rail#end",rail(40)],["Generated.LocalEdge",rootGenerated.elementId],["Generated.LocalEdge#start",rootGenerated.elementId],["Generated.LocalEdge#end",rootGenerated.elementId]] as const){
   const position=source.normalizedSource.indexOf(token,token.startsWith("Generated.")?source.normalizedSource.indexOf("path LocalWhole"):0)+token.length-1;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing supported operand "+token);
   expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([id]);
   const projected=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   expect(projected).toMatchObject({status:"resolved",target:{runtimeElementIds:[id]}});
   if(projected.status!=="resolved")throw Error("Missing placement target");
   const revealed=resolveOutputPreviewReveal({target:projected.target,elements,plans:[plan],selectedOutputKey:null});
   if(revealed.status!=="resolved")throw Error("Missing supported placement");
   const positions=token.startsWith("A.")?[0,1]:token.startsWith("B.")?[2]:[3];
   expect(revealed.highlightedDrawables).toEqual(positions.flatMap(index=>plan.placements[index]!.drawables.filter(row=>row.elementId===id)));
   expect(revealed.highlightedDrawables.length).toBe(positions.length);
   const choices=queryDslSourceGeometryReferenceCopy(source,compiled,position);
   expect(choices).toContainEqual({text:"::"+token,kind:"full"});
   for(const choice of choices)await provePastedReference(choice.text,id,compiled);
   const candidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:id,canvasEligibleElementIds:new Set([id]),stagedAuthoredMembers:true,singleCanvasCopy:true});
   const leaves=canvasReferenceCopyLeavesForCandidate(candidate,true);
   expect(leaves.some(leaf=>leaf.sourceText===token),JSON.stringify({token,leaves:leaves.map(leaf=>leaf.sourceText)})).toBe(true);
  }
  const tip=[...evaluation.computedGeometry.values()].find(row=>row.kind==="point"&&row.name==="Tip"&&row.x===90);
  const rootTip=[...evaluation.computedGeometry.values()].find(row=>row.kind==="point"&&row.name==="Tip"&&row.x===1);
  expect(tip?.elementId).toBeDefined();expect(rootTip?.elementId).toBeDefined();
  expect(tip?.elementId).not.toBe(rootTip?.elementId);
  const position=source.normalizedSource.lastIndexOf("from:Tip")+5;
  const resolved=queryDslCanvasRevealSourceTarget({source,compiled,position});
  if(resolved.status!=="resolved")throw Error("Missing Example reference");
  expect(projectDslRevealRuntimeTarget({target:resolved.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual([tip!.elementId]);
  const exampleChoices=queryDslSourceGeometryReferenceCopy(source,compiled,position);
  expect(exampleChoices).toEqual([{text:"Face::Tip",kind:"full"},{text:"Tip",kind:"equivalent"}]);
  for(const choice of exampleChoices)await provePastedReference(choice.text,tip!.elementId,compiled,true);
  const output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
  if(output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing Example output identity");
  const projected=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
  expect(projected).toMatchObject({status:"resolved",target:{runtimeElementIds:[tip!.elementId]}});
  if(projected.status!=="resolved")throw Error("Missing Example output projection");
  expect(resolveOutputPreviewReveal({target:projected.target,elements,plans:[plan],selectedOutputKey:null})).toEqual({status:"failed",reason:"no-containing-output"});
  const exampleCandidate=referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:tip!.elementId,canvasEligibleElementIds:new Set([tip!.elementId]),stagedAuthoredMembers:true,singleCanvasCopy:true});
  expect(canvasReferenceCopyLeavesForCandidate(exampleCandidate,true)).toEqual([expect.objectContaining({sourceText:"Face::Tip",exampleTailScope:true})]);
 }finally{rust.dispose();}
};

export const provePrivateAndLayerPlacement=async()=>{
 const text=["nui 1","layer Draft","module M(base:point) {","line Private=polar(start:base,angle:0,length:10)","line Reader=from(source:Private)","export { Reader }","}","point A=coordinate(x:1,y:2)","point B=coordinate(x:30,y:5)","instance One=M(base:A)","instance Two=M(base:B)","namespace G {","line Hidden in Draft=segment(start:(0,30),end:(10,30))","line Reader=from(source:Hidden)","}","group Parts=G::*","layout Sheet {","place One(at:(0,0))","place Two(at:(80,0))","place Parts(at:(160,0))","}","svg Default(layout:Sheet,layers:[default])","svg Include(layout:Sheet,layers:[default,Draft])"].join("\n");
 const {source,compiled}=await compileIntegratedReveal(text),elements=compiled.document.elements;
 const prepared=prepareRustEvaluation(elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
 if(typeof binary!=="string")throw Error("Missing actual Rust output proof");
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
  const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
  expect(evaluation.errors).toEqual([]);
  const privates=[...evaluation.computedGeometry.values()].filter(row=>row.kind==="line"&&row.name==="Private");
  expect(privates.map(row=>row.kind==="line"?row.start.x:null)).toEqual([1,30]);
  const hidden=elements.find(row=>row.name==="Hidden")!.id;
  const plans=compiled.document.svgOutputs.map(output=>buildOutputPlan({compiledDocument:compiled,output,evaluation}));
  expect(plans).toHaveLength(2);
  const privateIds=privates.map(row=>row.elementId);
  for(const [token,ids,choices] of [["source:Private",privateIds,["::Private","Private"]],["source:Hidden",[hidden],["::G::Hidden","G::Hidden","Hidden"]]] as const){
   const position=text.indexOf(token)+7;
   const canvas=queryDslCanvasRevealSourceTarget({source,compiled,position}),output=queryDslOutputPreviewRevealSourceTarget({source,compiled,position});
   if(canvas.status!=="resolved"||output.status!=="resolved"||output.target.kind!=="semantic")throw Error("Missing exact source target");
   expect(projectDslRevealRuntimeTarget({target:canvas.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime}).candidates).toEqual(ids);
   const projected=projectDslOutputPreviewRevealRuntimeTarget({target:output.target,compiled,elements,moduleGeometryRuntime:compiled.moduleGeometryRuntime});
   if(projected.status!=="resolved")throw Error("Missing exact output target");
   expect(projected.target.runtimeElementIds).toEqual(ids);
   expect(queryDslSourceGeometryReferenceCopy(source,compiled,position).map(choice=>choice.text)).toEqual(choices);
   for(const [index,plan] of plans.entries()){
    const result=resolveOutputPreviewReveal({target:projected.target,elements,plans:[plan],selectedOutputKey:null});
    if(token==="source:Hidden"&&index===0)expect(result).toEqual({status:"failed",reason:"no-containing-output"});
    else{
     if(result.status!=="resolved")throw Error("Missing permitted output");
     expect(result.highlightedDrawables.map(row=>row.elementId)).toEqual(ids);
    }
   }
  }
 }finally{rust.dispose();}
};

/** Independent saved graph of the same source with an aliased, reversed
 * public path and a geometrically overlapping, unexported generated sibling. */
export const reversedGeneratedPublicLibrary=integratedRevealLibrary.replace("parts:[Edge:Rail]","parts:[Edge:Rail, Hidden:Rail]")
 .replace("export { Edge: Copy.Edge, Rail }","reverse Copy.Edge()\nreverse Copy.Hidden()\nexport { Hem: Copy.Edge, Rail }");
export const proveSavedGeneratedPublicCopy=async()=>{
 const library=reversedGeneratedPublicLibrary;
 const text=integratedRevealSource.replaceAll('.Edge','.Hem');
 const {compiled}=await compileIntegratedReveal(text,library);
 const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
 expect(prepared.rustEligible).toBe(true);
 const binary=inject('rustStdioParityBinaryPath' as never) as unknown;
 if(typeof binary!=='string')throw Error('Missing Rust');
 const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
 try{
  const evaluation=evaluationPayloadToResult(await rust.evaluateInput(prepared.input));
  expect(evaluation.errors).toEqual([]);
  for(const [alias,start,end] of [['A.Hem',20,10],['B.Hem',60,50]] as const){
   const rows=[...evaluation.computedGeometry.values()].filter(row=>row.kind==='offsetLine'&&row.start?.x===start&&row.end?.x===end);
   const edge=rows.find(row=>row.name==='Edge')!,hidden=rows.find(row=>row.name==='Hidden')!;
   expect(edge).toBeDefined();expect(hidden).toBeDefined();expect(edge.elementId).not.toBe(hidden.elementId);
   const leaves=(id:string,singleCanvasCopy=true)=>canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({compiled,evaluation,selectedElementId:id,canvasEligibleElementIds:new Set([id]),stagedAuthoredMembers:true,singleCanvasCopy}),true);
   expect(leaves(hidden.elementId)).toEqual([]);
   expect(leaves(edge.elementId,false)).toEqual([]); // no batch scope expansion
   expect(leaves(edge.elementId).map(leaf=>leaf.sourceText)).toEqual([alias,alias+'#start',alias+'#end']);
   for(const leaf of leaves(edge.elementId))await provePastedReference(leaf.sourceText,edge.elementId,compiled,false,{text,library,rust,expected:edge});
  }
  // An earlier exported Base has the same coordinates after two reversals,
  // but is a different stage: equality of shape must not authorize copying.
  const earlier=integratedRevealLibrary.replace('export { Edge: Copy.Edge, Rail }',
    'export { Hem: Copy.Edge, Rail }\nreverse Copy.Edge()\nreverse Copy.Edge()');
  const prior=await compileIntegratedReveal(text,earlier);
  const priorPrepared=prepareRustEvaluation(prior.compiled.document.elements,buildEvaluationOptions({compiledDocument:prior.compiled,evaluationLimitIndex:undefined}));
  expect(priorPrepared.rustEligible).toBe(true);
  const priorEval=evaluationPayloadToResult(await rust.evaluateInput(priorPrepared.input));
  expect(priorEval.errors).toEqual([]);
  const priorEdges=[...priorEval.computedGeometry.values()].filter(row=>row.kind==='offsetLine'&&row.name==='Edge');
  expect(priorEdges).toHaveLength(2);
  for(const row of priorEdges){
   if(row.kind!=='offsetLine'||!row.start||!row.end)throw Error('Expected path');
   expect(runtimeGeometryStagePublication(priorEval,row.elementId,['base'])).toMatchObject({start:{x:row.start.x,y:row.start.y},end:{x:row.end.x,y:row.end.y}});
   const candidate=referencePickCandidateForSelectedElement({compiled:prior.compiled,evaluation:priorEval,selectedElementId:row.elementId,
    canvasEligibleElementIds:new Set([row.elementId]),stagedAuthoredMembers:true,singleCanvasCopy:true});
   expect(canvasReferenceCopyLeavesForCandidate(candidate,true)).toEqual([]);
   // Negative authority control: even byte-for-byte equal published rows do
   // not authorize copying a different compiler stage of this same owner.
   const equalRows={...priorEval,preMutationGeometry:new Map(priorEval.preMutationGeometry).set(row.elementId,row)};
   expect(canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({compiled:prior.compiled,evaluation:equalRows,selectedElementId:row.elementId,
     canvasEligibleElementIds:new Set([row.elementId]),stagedAuthoredMembers:true,singleCanvasCopy:true}),true)).toEqual([]);
  }
  const pointOnly=await compileIntegratedReveal(text,library.replace('export { Hem: Copy.Edge, Rail }','export { Hem: Copy.Edge, Tip: Copy.Hidden#start, Rail }'));
  const pointPrepared=prepareRustEvaluation(pointOnly.compiled.document.elements,buildEvaluationOptions({compiledDocument:pointOnly.compiled,evaluationLimitIndex:undefined}));
  expect(pointPrepared.rustEligible).toBe(true);
  const pointEval=evaluationPayloadToResult(await rust.evaluateInput(pointPrepared.input));
  expect(pointEval.errors).toEqual([]);
  const pointHidden=[...pointEval.computedGeometry.values()].filter(row=>row.name==='Hidden'&&row.kind==='offsetLine');
  expect(pointHidden).toHaveLength(2);
  for(const row of pointHidden)expect(canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({compiled:pointOnly.compiled,evaluation:pointEval,selectedElementId:row.elementId,
    canvasEligibleElementIds:new Set([row.elementId]),stagedAuthoredMembers:true,singleCanvasCopy:true}),true)).toEqual([]);
  // Forward through a saved Module call and a multi-level caller namespace.
  // Neither the internal generated name nor the inner receiver is public.
  const forwardedLibrary=integratedRevealLibrary.replace('export module Panel','module Leaf')+
    '\nexport module Panel(base:point) {\ninstance Nested=Leaf(base:base)\nexport { Hem: Nested.Edge }\n}';
  const forwardedSource=['nui 1','import "./lib.nui" as lib','namespace G {','namespace H {','namespace J {',
    'instance A=lib::Panel(base:(0,0))','}','}','}','instance B=lib::Panel(base:(40,0))','example {','}'].join('\n');
  const forwarded=await compileIntegratedReveal(forwardedSource,forwardedLibrary);
  const forwardedPrepared=prepareRustEvaluation(forwarded.compiled.document.elements,buildEvaluationOptions({compiledDocument:forwarded.compiled,evaluationLimitIndex:undefined}));
  expect(forwardedPrepared.rustEligible).toBe(true);
  const forwardedEval=evaluationPayloadToResult(await rust.evaluateInput(forwardedPrepared.input));
  expect(forwardedEval.errors).toEqual([]);
  for(const [alias,x] of [['G::H::J::A.Hem',10],['B.Hem',50]] as const){
   const row=[...forwardedEval.computedGeometry.values()].find(row=>row.kind==='offsetLine'&&row.name==='Edge'&&row.start?.x===x)!;
   expect(row).toBeDefined();
   const candidate=referencePickCandidateForSelectedElement({compiled:forwarded.compiled,evaluation:forwardedEval,selectedElementId:row.elementId,
    canvasEligibleElementIds:new Set([row.elementId]),stagedAuthoredMembers:true,singleCanvasCopy:true});
   const leaves=canvasReferenceCopyLeavesForCandidate(candidate,true);
   expect(leaves.map(leaf=>leaf.sourceText)).toEqual([alias,alias+'#start',alias+'#end']);
   for(const leaf of leaves)await provePastedReference(leaf.sourceText,row.elementId,forwarded.compiled,false,{text:forwardedSource,library:forwardedLibrary,rust,expected:row});
  }
  const duplicate=await integratedGraph(text,library.replace('Hem: Copy.Edge, Rail','Hem: Copy.Edge, OtherAlias: Copy.Edge, Rail'));
  const duplicateDiagnostics=[...duplicate.graph.nodes.get(libraryId)!.artifact.parsed.diagnostics.map(row=>row.code),
    ...duplicate.semantics.diagnostics.map(row=>row.authoredDiagnostic?.code??row.code)];
  expect(duplicateDiagnostics).toContain('module-export-target-duplicate');
  expect(createModuleRuntimeContext(duplicate.graph,duplicate.semantics).valid).toBe(false);
 }finally{rust.dispose();}
};

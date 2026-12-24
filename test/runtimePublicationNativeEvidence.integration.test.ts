import { expect, inject, it, vi } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { compareObservedRuntimeReplay, compareRuntimeReplay, inspectRuntimePublication, observeRuntimePublication } from "../src/geometry/runtimePublicationEvidence";
import { staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";
import { verifyRuntimeScheduleCensus } from "../src/geometry/runtimeScheduleCensus";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { observeCurrentNativeRuntimeRequest } from "../src/node/nativeRuntimePublication";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";

it("#3013 native evidence is tied to the actual process response and exact prepared input", async()=>{
  const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
    "point C=coordinate(x:0,y:10)","line Rail=segment(start:A,end:B)",
    "line Mirrored=mirrorCopy(axis1:A,axis2:C,baseLines:[Rail])",
    "const Guide:point=offset(from:A,dx:1,dy:2)",
    "const Straight:line=segment(start:(0,0),end:(1,1))",
    "const Arc:path=arc(center:(0,0),radius:2,start:0,end:90,direction:@counterclockwise)",
    "const Bend:path=bezier(start:(0,0),startAngle:30,startLength:2,end:(5,5),endAngle:180,endLength:2)",
    "const Poly:path=polyline(points:[(0,0),(3,0),(3,4)],closed:false)",
    "const Offset:path=offset(sources:[Rail],distance:2,side:@left)",
    "const Joined:path=join(paths:[Rail],closed:false)",
    'text Caption=label(text:"label",anchor:B+(1,2),size:3)'].join("\n");
  const compiledResult=compileFreshCanonicalText(source,true);
  if(!compiledResult.doc||!isLastGoodDslDocument(compiledResult.doc))throw Error("Fixture not compiled "+JSON.stringify(compiledResult.diagnostics));
  const compiled=compiledResult.doc;
  const prepare=()=>prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  try{
    const prepared=prepare(), rebuilt=prepare(),request={};
    const current=()=>true;
    const a=await observeCurrentNativeRuntimeRequest({process,request,compiled,prepared,current});
    const b=await observeCurrentNativeRuntimeRequest({process,request,compiled,prepared:rebuilt,current});
    if(a.status!=="native-observed"||b.status!=="native-observed")throw Error("Native publication malformed: "+JSON.stringify([a,b]));
    const first=a.wire,second=b.wire;
    expect(first.requestId).not.toBe(second.requestId);
    expect(process.verifyWireReceipt(first,prepared.input,a.invocation)).toEqual({status:"correlated-native-response"});
    expect(process.verifyWireReceipt(second,rebuilt.input,b.invocation)).toEqual({status:"correlated-native-response"});
    expect(a.census).toEqual({status:"static-census-matches"});
    expect(b.census).toEqual({status:"static-census-matches"});
    expect(compareObservedRuntimeReplay(a.observation,b.observation)).toEqual({status:"repeatable"});
    expect(a.observation.result.errors).toEqual([]);
    const census=staticRuntimePublicationCensus(compiled,prepared);
    if(census.status!=="static-census")throw Error("Expected static compiler census "+census.status);
    expect(verifyStaticRuntimePublicationCensus(census.census,a.observation.result)).toEqual({status:"static-census-matches"});
    const raw=first.payload as EvaluationPayload;
    const previews=raw.mirrorCopyPreviews!;
    expect(previews).toHaveLength(1);
    const missingPreview=structuredClone(raw);
    delete (missingPreview.mirrorCopyPreviews![0] as Partial<typeof previews[number]>).preview;
    expect(inspectRuntimePublication(missingPreview)).toEqual({status:"malformed-publication",field:"mirrorCopyPreviews"});
    const forgedPreview=structuredClone(raw);
    Object.assign(forgedPreview.mirrorCopyPreviews![0]!.preview,{forgedOwnerId:"other"});
    const decodedForged=inspectRuntimePublication(forgedPreview);
    expect(decodedForged.status).toBe("decoded");
    if(decodedForged.status!=="decoded")throw Error("Expected projector negative");
    expect(verifyRuntimeScheduleCensus(compiled,prepared,decodedForged.result))
      .toEqual({status:"schedule-mismatch",fields:["mirrorCopyPreviews"]});
    const forgedWrapper=structuredClone(raw);
    Object.assign(forgedWrapper.mirrorCopyPreviews![0]!,{forgedOwnerId:"other"});
    expect(inspectRuntimePublication(forgedWrapper)).toEqual({status:"malformed-publication",field:"mirrorCopyPreviews"});
    expect(observeRuntimePublication(request,prepared,forgedWrapper,current)).toEqual({status:"malformed-publication",field:"mirrorCopyPreviews"});
    const hiddenRaw=structuredClone(raw);
    Object.defineProperty(hiddenRaw.mirrorCopyPreviews![0]!.preview,"forgedOwnerId",{value:"other"});
    expect(inspectRuntimePublication(hiddenRaw)).toEqual({status:"malformed-publication",field:"mirrorCopyPreviews"});
    const hiddenPreview=new Map(a.observation.result.mirrorCopyPreviews);
    const hiddenRow=structuredClone(hiddenPreview.get(previews[0]!.elementId)!);
    Object.defineProperty(hiddenRow,"forgedOwnerId",{value:"other"});
    hiddenPreview.set(previews[0]!.elementId,hiddenRow);
    expect(verifyRuntimeScheduleCensus(compiled,prepared,{...a.observation.result,mirrorCopyPreviews:hiddenPreview}))
      .toEqual({status:"malformed-schedule-publication",field:"mirrorCopyPreviews"});
    const previewId=previews[0]!.elementId;
    expect(verifyStaticRuntimePublicationCensus(census.census,{...a.observation.result,mirrorCopyPreviews:new Map([[previewId,undefined]]) as never}))
      .toEqual({status:"publication-type-mismatch",field:"mirrorCopyPreviews",key:previewId});
    expect(new Set(raw.computedGeometryValues?.map(row=>row.value.kind))).toEqual(new Set(["point","line","arcLine","bezierCurve","polyline","offsetLine","joinedPath"]));
    for(const kind of ["point","line","arcLine","bezierCurve","polyline","offsetLine","joinedPath"]){
      const corrupt=structuredClone(raw);
      const value=corrupt.computedGeometryValues!.find(row=>row.value.kind===kind)!;
      value.value={kind} as typeof value.value;
      expect(inspectRuntimePublication(corrupt)).toEqual({status:"malformed-publication",field:"computedGeometryValues"});
    }
    const firstPoint=[...a.observation.result.computedGeometryValues!].find(([,row])=>row.value.kind==="point")!;
    const corruptValues=new Map(a.observation.result.computedGeometryValues);
    corruptValues.set(firstPoint[0],{...firstPoint[1],value:{kind:"point"} as never});
    expect(verifyStaticRuntimePublicationCensus(census.census,{...a.observation.result,computedGeometryValues:corruptValues}))
      .toEqual({status:"publication-type-mismatch",field:"computedGeometryValues",key:firstPoint[0]});
    const pointId=[...census.census.drawn].find(([,kinds])=>kinds.length===1&&kinds[0]==="point")![0];
    const kinds=census.census.drawn.get(pointId)!;
    expect(Reflect.set(kinds,1,"image")).toBe(false);
    const fresh=staticRuntimePublicationCensus(compiled,prepared);
    expect(fresh.status==="static-census"&&fresh.census.drawn.get(pointId)).toEqual(["point"]);

    const missingDrawable=new Map(a.observation.result.computedGeometry);
    const railId=[...missingDrawable].find(([,row])=>row.name==="Rail")![0];
    missingDrawable.delete(railId);
    const consistentlyOmitted={...a.observation.result,computedGeometry:missingDrawable};
    expect(compareRuntimeReplay(consistentlyOmitted,structuredClone(consistentlyOmitted))).toEqual({status:"repeatable"});

    expect(verifyStaticRuntimePublicationCensus(census.census,{...a.observation.result,computedGeometry:missingDrawable}))
      .toEqual({status:"missing-publication",field:"computedGeometry",key:railId});
    const values=new Map(a.observation.result.computedGeometryValues),key=[...values.keys()][0]!;
    values.delete(key);
    expect(verifyStaticRuntimePublicationCensus(census.census,{...a.observation.result,computedGeometryValues:values}))
      .toEqual({status:"missing-publication",field:"computedGeometryValues",key});
    expect(verifyStaticRuntimePublicationCensus({...census.census,drawn:missingDrawable as never},consistentlyOmitted))
      .toEqual({status:"unissued-or-modified-census"});
    // A mutable JS map is not an immutable compiler proof merely because its
    // TypeScript type is ReadonlyMap.
    (census.census.drawn as Map<string,unknown>).delete(railId);
    expect(verifyStaticRuntimePublicationCensus(census.census,consistentlyOmitted))
      .toEqual({status:"unissued-or-modified-census"});

    // The independent schedule is not an arithmetic comparison. Changing
    // an endpoint calculation does not authorize the edit: exact native
    // replay/retention still sees the change. Identity and kind do not pass.
    expect(verifyRuntimeScheduleCensus(compiled,prepared,a.observation.result)).toEqual({status:"independent-schedule-matches"});
    const arc=[...a.observation.result.computedGeometryValues!].find(([,row])=>row.value.kind==="arcLine")!;
    if(arc[1].value.kind!=="arcLine")throw Error("arc value fixture missing");
    const updateArc=(sweep:number)=>{
      const altered=new Map(a.observation.result.computedGeometryValues);
      altered.set(arc[0],{...arc[1],value:{...arc[1].value,sweepAngleDeg:sweep}} as typeof arc[1]);
      return {...a.observation.result,computedGeometryValues:altered};
    };
    for(const sweep of [Infinity,-Infinity,NaN])expect(verifyRuntimeScheduleCensus(compiled,prepared,updateArc(sweep)))
      .toEqual({status:"malformed-schedule-publication",field:"computedGeometryValues"});
    expect(verifyRuntimeScheduleCensus(compiled,prepared,updateArc(-arc[1].value.sweepAngleDeg)))
      .toEqual({status:"schedule-mismatch",fields:["computedGeometryValues"]});
    expect(verifyRuntimeScheduleCensus(compiled,prepared,updateArc(arc[1].value.sweepAngleDeg+1e-12)))
      .toEqual({status:"independent-schedule-matches"});
    const duplicate=[...[...a.observation.result.computedGeometryValues!], [arc[0],{...arc[1],value:{kind:"wrong"}}],arc];
    expect(verifyRuntimeScheduleCensus(compiled,prepared,{...a.observation.result,computedGeometryValues:duplicate as never}))
      .toEqual({status:"malformed-schedule-publication",field:"computedGeometryValues"});

    const alteredGeometry=new Map(a.observation.result.computedGeometry);
    const railBefore=alteredGeometry.get(railId)!;
    if(railBefore.kind!=="line")throw Error("wrong fixture kind");
    alteredGeometry.set(railId,{...railBefore,length:railBefore.length+1e-11});
    const changedArithmetic={...a.observation.result,computedGeometry:alteredGeometry};
    expect(verifyRuntimeScheduleCensus(compiled,prepared,changedArithmetic)).toEqual({status:"independent-schedule-matches"});
    expect(compareRuntimeReplay(a.observation.result,changedArithmetic)).toEqual({status:"replay-mismatch",fields:["computedGeometry"]});
    alteredGeometry.set(railId,{...railBefore,endPointId:"wrong-point"});
    expect(verifyRuntimeScheduleCensus(compiled,prepared,{...a.observation.result,computedGeometry:alteredGeometry}))
      .toEqual({status:"schedule-mismatch",fields:["computedGeometry"]});
    const pointRow=[...a.observation.result.computedGeometry].find(([,row])=>row.kind==="point")!;
    const malformedPoint=new Map(a.observation.result.computedGeometry);
    malformedPoint.set(pointRow[0],{...pointRow[1],x:"finite-calculation"} as never);
    expect(verifyRuntimeScheduleCensus(compiled,prepared,{...a.observation.result,computedGeometry:malformedPoint}))
      .toEqual({status:"malformed-schedule-publication",field:"computedGeometry"});
    const rail=[...a.observation.result.computedGeometry.values()].find(row=>row.name==="Rail");
    expect(rail?.kind==="line"&&rail.length).toBe(10);
    const altered=structuredClone(first.payload) as EvaluationPayload;
    altered.computedGeometry=[];
    expect(process.verifyWireReceipt({...first,payload:altered},prepared.input,a.invocation)).toEqual({status:"unknown-receipt"});
    (first.payload as EvaluationPayload).computedGeometry=[];
    expect(process.verifyWireReceipt(first,prepared.input,a.invocation)).toEqual({status:"response-modified"});
  }finally{process.dispose();}
});


it("#3013 unsupported dynamic publication census does not claim a static roster",()=>{
  const {doc}=compileFreshCanonicalText(["nui 1","for i in range(min:0,max:2,step:1) {",
    "point P=coordinate(x:i,y:0)","}"].join("\n"),true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Dynamic control fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  expect(staticRuntimePublicationCensus(doc,prepared)).toEqual({status:"unsupported-runtime-control"});
});


it("#3013 actual Rust publishes canonical reached lazy guard selections without inventing unexecuted branches",async()=>{
  const source=["nui 1","const chooseLater: boolean = false",
    "if (if (chooseLater) { Later#length > 0 } else { false }) {",
    "point Inside=coordinate(x:1,y:1)","}","line Later=segment(start:(0,0),end:(10,0))"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Conditional fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const {checkRuntimeDependencyActivationSelections}=await import("@nuinuicad/nui-language");
  try{
    const native=await observeCurrentNativeRuntimeRequest({process,request:{},compiled:doc,prepared,current:()=>true});
    if(native.status!=="native-observed")throw Error("Missing trusted native observation: "+native.status);
    expect(native.census).toEqual({status:"unsupported-runtime-control"});
    expect(verifyRuntimeScheduleCensus(doc,prepared,native.observation.result)).toEqual({status:"independent-schedule-matches"});
    const selections=native.observation.result.dependencyActivationSelections;
    expect(selections?.size).toBeGreaterThan(0);
    expect([...selections!.values()]).toContain("else");
    const graph=doc.typedDependencyGraph!;
    const alteredBranch=new Map(selections);
    alteredBranch.set([...alteredBranch.keys()][0]!,"then");
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native.observation.result,dependencyActivationSelections:alteredBranch}))
      .toEqual({status:"schedule-mismatch",fields:["dependencyActivationSelections"]});
    expect(checkRuntimeDependencyActivationSelections(graph,selections!).status).toBe("activation-census");
    expect(checkRuntimeDependencyActivationSelections(graph,new Map([["unknown-controller","else"]])))
      .toEqual({status:"invalid-controller-selection",controllerId:"unknown-controller"});
    const id=[...selections!.keys()][0]!;
    expect(checkRuntimeDependencyActivationSelections(graph,new Map([[id,"not-a-branch"]])))
      .toEqual({status:"invalid-controller-selection",controllerId:id});
  }finally{process.dispose();}
});

it("#3013 independent compiler schedule checks generated occurrence, stage and scalar history rosters",async()=>{
  const source=["nui 1","const count:number=2","const delta:number=3","line Rail=segment(start:(0,0),end:(10,0))",
    "move Rail(from:(0,0),to:(delta,0))","point After=offset(from:Rail#end,dx:0,dy:0)",
    "for i in range(min:0,max:count,step:1) {","point P=coordinate(x:i,y:delta)","}"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Stage/loop fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  try{
    const result=await observeCurrentNativeRuntimeRequest({process,request:{},compiled:doc,prepared,current:()=>true});
    if(result.status!=="native-observed")throw Error("Missing native observation: "+result.status);
    const native=result.observation.result;
    expect(verifyRuntimeScheduleCensus(doc,prepared,native)).toEqual({status:"independent-schedule-matches"});
    const rows=native.forGroupGeneratedRows!;
    expect(rows.length).toBeGreaterThan(1);
    // Malformed wire row and direct schedule evidence must fail with typed
    // diagnostics, never dereference a missing occurrencePath.
    const badRaw=structuredClone(result.wire.payload as EvaluationPayload);
    delete (badRaw.forGroupGeneratedRows![0] as Partial<typeof rows[number]>).occurrencePath;
    expect(inspectRuntimePublication(badRaw)).toEqual({status:"malformed-publication",field:"forGroupGeneratedRows"});
    const badRow={...rows[0]} as Partial<typeof rows[number]>;
    delete badRow.occurrencePath;
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,forGroupGeneratedRows:[badRow as typeof rows[number],...rows.slice(1)]}))
      .toEqual({status:"malformed-schedule-publication",field:"forGroupGeneratedRows"});
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,forGroupGeneratedRows:rows.slice(1)}))
      .toEqual({status:"schedule-mismatch",fields:["forGroupGeneratedRows"]});
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,forGroupGeneratedRows:[{...rows[0]!,iterationIndex:999},...rows.slice(1)]}))
      .toEqual({status:"schedule-mismatch",fields:["forGroupGeneratedRows"]});
    const stages=native.transformationStageGeometry!;
    expect(stages.size).toBeGreaterThan(0);
    const removed=new Map(stages);removed.delete([...removed.keys()][0]!);
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,transformationStageGeometry:removed}))
      .toEqual({status:"schedule-mismatch",fields:["transformationStageGeometry"]});
    const bindings=native.computedScalarBindings!;
    expect(bindings.size).toBeGreaterThan(0);
    const numberRow=[...bindings].find(([,value])=>value.status==="ok"&&value.value.kind==="number")!;
    if(numberRow[1].status!=="ok")throw Error("numeric binding fixture missing");
    const forgedBinding=new Map(bindings);
    forgedBinding.set(numberRow[0],{...numberRow[1],value:{...numberRow[1].value,forgedOwnerId:"other"}} as typeof numberRow[1]);
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,computedScalarBindings:forgedBinding}))
      .toEqual({status:"schedule-mismatch",fields:["computedScalarBindings"]});
    const malformedBinding=new Map(bindings);
    malformedBinding.set(numberRow[0],{...numberRow[1],value:{...numberRow[1].value,value:"finite-calculation"}} as never);
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,computedScalarBindings:malformedBinding}))
      .toEqual({status:"schedule-mismatch",fields:["computedScalarBindings"]});
    const missingBinding=new Map(bindings);missingBinding.delete([...bindings.keys()][0]!);
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,computedScalarBindings:missingBinding}))
      .toEqual({status:"schedule-mismatch",fields:["computedScalarBindings"]});
    const history=native.computedScalarBindingVersions;
    expect(history?.size).toBeGreaterThan(0);
    const missingHistory=new Map(history);missingHistory.delete([...history!.keys()][0]!);
    expect(verifyRuntimeScheduleCensus(doc,prepared,{...native,computedScalarBindingVersions:missingHistory}))
      .toEqual({status:"schedule-mismatch",fields:["computedScalarBindingVersions"]});
  }finally{process.dispose();}
});


it.each(["some","large"] as const)("#3013 typed choice guard domain does not confuse option names with optional match branches %s",async mode=>{
  const source=["nui 1",`const mode:choice(some,large)=@${mode}`,
    "if (match mode { @some => Later#length > 0 @large => false }) {","point Inside=coordinate(x:1,y:1)","}",
    "line Later=segment(start:(0,0),end:(10,0))"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Choice fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const {typedRuntimeImpactClosure,checkRuntimeDependencyActivationSelections}=await import("@nuinuicad/nui-language");
  try{
    const receipt=await observeCurrentNativeRuntimeRequest({process,request:{},compiled:doc,prepared,current:()=>true});
    if(receipt.status!=="native-observed")throw Error(receipt.status);
    const actual=receipt.observation.result;
    expect(verifyRuntimeScheduleCensus(doc,prepared,actual)).toEqual({status:"independent-schedule-matches"});
    const selections=actual.dependencyActivationSelections!;
    expect([...selections.values()]).toContain(`match:${mode}`);
    const id=[...selections.keys()][0]!;
    const graph=doc.typedDependencyGraph!,seed=doc.document.elements.find(row=>row.name==="Later")!.id;
    const inside=doc.document.elements.find(row=>row.name==="Inside")!.id;
    const legal=typedRuntimeImpactClosure(graph,{elements:[seed]},selections);
    if(legal.status!=="impact")throw Error(JSON.stringify(legal));
    expect(legal.closure.elements.has(inside)).toBe(mode==="some");
    const forged=new Map(selections);forged.set(id,"match:none");
    expect(checkRuntimeDependencyActivationSelections(graph,forged)).toEqual({status:"invalid-controller-selection",controllerId:id});
    expect(typedRuntimeImpactClosure(graph,{elements:[seed]},forged)).toEqual({status:"unproved-controller",endpointId:id});
  }finally{process.dispose();}
});

it.each(["true","false","none"] as const)("#3013 optional boolean controller chooses match presence, never truthiness %s",async mode=>{
  const source=["nui 1",`const mode:boolean?=${mode}`,
    "if (match mode { none => false some present => Later#length > 0 }) {",
    "point Inside=coordinate(x:1,y:1)","}","line Later=segment(start:(0,0),end:(10,0))"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Optional fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const {typedRuntimeImpactClosure}=await import("@nuinuicad/nui-language");
  try{
    const receipt=await observeCurrentNativeRuntimeRequest({process,request:{},compiled:doc,prepared,current:()=>true});
    if(receipt.status!=="native-observed")throw Error(receipt.status);
    expect(verifyRuntimeScheduleCensus(doc,prepared,receipt.observation.result)).toEqual({status:"independent-schedule-matches"});
    const selections=receipt.observation.result.dependencyActivationSelections!;
    expect([...selections.values()]).toContain(mode!=="none"?"match:some":"match:none");
    const seed=doc.document.elements.find(row=>row.name==="Later")!.id,inside=doc.document.elements.find(row=>row.name==="Inside")!.id;
    const impact=typedRuntimeImpactClosure(doc.typedDependencyGraph!,{elements:[seed]},selections);
    if(impact.status!=="impact")throw Error(JSON.stringify(impact));
    expect(impact.closure.elements.has(inside)).toBe(mode!=="none");
  }finally{process.dispose();}
});

it("#3013 the same exact native retention proof supports a representation-preserving point conversion",async()=>{
  const {compileDslDocument,planCoordinateOffsetConversion}=await import("@nuinuicad/nui-language");
  const {observeVerifiedNativeRuntimeFrame,currentVerifiedNativeRuntimeFrame}=await import("../src/node/nativeRuntimeFrame");
  const {proveNativeRepresentationRetention}=await import("../src/node/nativeRuntimeTransition");
  const {proveCoordinateOffsetConversion}=await import("../src/geometry/coordinateOffsetConversionProof");
  const source=["nui 1","point Base=coordinate(x:10,y:20)","point Target=coordinate(x:Base#x+3,y:Base#y+4)",
    "point Reader=offset(from:Target,dx:2,dy:1)","point Keep=coordinate(x:7,y:9)"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("fixture not compiled");
  const caret=source.indexOf("Target");
  const proposal=planCoordinateOffsetConversion({normalizedSource:source,sourceRevision:doc.spans.sourceMap.sourceRevision},doc,caret,caret,"to-offset");
  if(proposal.status!=="planned")throw Error("point source contract not proved "+proposal.status);
  const plan=proposal.plan;
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  let active=true;
  const request={},current=()=>active;
  const prepare=(compiled:typeof doc)=>prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const frameFor=async(compiled:typeof doc)=>{
    const prepared=prepare(compiled),sourceMap=compiled.spans.sourceMap;
    const rebuilt=compileDslDocument(sourceMap.source,{sourceRevision:sourceMap.sourceRevision,stagedRootScalarReferenceRoles:true,
      assignedStatementIds:compiled.statementMap.statementIdByStatementIndex});
    if(!isLastGoodDslDocument(rebuilt))throw Error("independent source rebuild failed");
    const observed=await observeVerifiedNativeRuntimeFrame({process,request,compiled:rebuilt,first:prepared,recompiled:prepare(rebuilt),current});
    if(observed.status!=="verified-native-frame")throw Error(JSON.stringify(observed));
    return {compiled,prepared,frame:observed.frame};
  };
  try{
    // The feature still has to prove its own source and geometry contract.
    expect(await proveCoordinateOffsetConversion(plan,input=>process.request(input) as Promise<EvaluationPayload>,current)).toBe("proven");
    const before=await frameFor(plan.before),after=await frameFor(plan.candidate);
    expect(before.frame.result.computedScalarBindings?.size??0).toBe(0);
    expect(after.frame.result.computedScalarBindings?.size??0).toBe(0);
    expect(proveNativeRepresentationRetention(request,before,after)).toEqual({status:"native-transition-proved"});
    expect(currentVerifiedNativeRuntimeFrame({...before.frame},request,before.prepared)).toBe(false);
    expect(currentVerifiedNativeRuntimeFrame(before.frame,{},before.prepared)).toBe(false);
    const wrongSource=plan.candidate.spans.sourceMap.source.replace("x:7,y:9","x:8,y:9");
    expect(wrongSource).not.toBe(plan.candidate.spans.sourceMap.source);
    const wrong=compileDslDocument(wrongSource,{sourceRevision:plan.candidate.spans.sourceMap.sourceRevision,stagedRootScalarReferenceRoles:true,
      assignedStatementIds:plan.candidate.statementMap.statementIdByStatementIndex});
    if(!isLastGoodDslDocument(wrong))throw Error("negative fixture not compiled");
    const changed=await frameFor(wrong);
    expect(proveNativeRepresentationRetention(request,before,changed)).toEqual({status:"retention-mismatch",field:"computedGeometry"});
    const row=after.frame.result.computedGeometry.values().next().value!;
    if(row.kind!=="point")throw Error("fixture point missing");
    const oldX=row.x;
    row.x+=1e-12;
    expect(currentVerifiedNativeRuntimeFrame(after.frame,request,after.prepared)).toBe(false);
    row.x=oldX;
    const injected=Symbol("not-wire");Object.assign(row,{[injected]:true});
    expect(currentVerifiedNativeRuntimeFrame(after.frame,request,after.prepared)).toBe(false);
    Reflect.deleteProperty(row,injected);
    active=false;
    expect(currentVerifiedNativeRuntimeFrame(before.frame,request,before.prepared)).toBe(false);
  }finally{process.dispose();}
});

it("#3013 explicit roster release derives new runtime identities from compiler input and retains every old row",async()=>{
  const {compileDslDocument,typedRuntimeImpactClosure}=await import("@nuinuicad/nui-language");
  const {observeVerifiedNativeRuntimeFrame}=await import("../src/node/nativeRuntimeFrame");
  const {verifyRuntimeRetention}=await import("../src/geometry/runtimeTransition");
  const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:20)"].join("\n");
  const {doc}=compileFreshCanonicalText(source,true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("fixture not compiled");
  const addedSource=source+"\nline New=segment(start:A,end:B)";
  const ids=new Map(doc.statementMap.statementIdByStatementIndex);ids.set(doc.statements.length,"released-segment");
  // Source planner provides the precise new authored declaration; both
  // runtime frames must be independently compiled, not inferred from their rows.
  const candidate=compileDslDocument(addedSource,{sourceRevision:doc.spans.sourceMap.sourceRevision+1,stagedRootScalarReferenceRoles:true,assignedStatementIds:ids});
  if(!isLastGoodDslDocument(candidate))throw Error("candidate not compiled");
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const request={},current=()=>true;
  const frame=async(compiled:typeof doc)=>{
    const prepare=(c:typeof doc)=>prepareRustEvaluation(c.document.elements,buildEvaluationOptions({compiledDocument:c,evaluationLimitIndex:undefined}));
    const prepared=prepare(compiled);
    const rebuilt=compileDslDocument(compiled.spans.sourceMap.source,{sourceRevision:compiled.spans.sourceMap.sourceRevision,
      stagedRootScalarReferenceRoles:true,assignedStatementIds:compiled.statementMap.statementIdByStatementIndex});
    if(!isLastGoodDslDocument(rebuilt))throw Error("independent rebuild failed");
    const result=await observeVerifiedNativeRuntimeFrame({process,request,compiled:rebuilt,first:prepared,recompiled:prepare(rebuilt),current});
    if(result.status!=="verified-native-frame")throw Error(JSON.stringify(result));
    const impact=typedRuntimeImpactClosure(compiled.typedDependencyGraph!,{});
    if(impact.status!=="impact")throw Error(impact.status);
    return {compiled,prepared,result:result.frame.result,closure:impact.closure};
  };
  try{
    const a=await frame(doc),b=await frame(candidate);
    const oldIds=new Set(a.prepared.input.elements.map(row=>row.id));
    const released=b.prepared.input.elements.filter(row=>!oldIds.has(row.id));
    expect(released.map(row=>row.name)).toEqual(["New"]);
    const delta={added:new Set(released.map(row=>row.id)),removed:new Set<string>()};
    const limit={before:a.prepared.input.elements.length,after:b.prepared.input.elements.length};
    const geometryFields={computedGeometry:delta,preMutationGeometry:delta,evaluatedElementIds:delta,effectiveEnabledElementIds:delta,effectiveVisibleElementIds:delta};
    expect(verifyRuntimeRetention(a,b,new Set(),{fields:geometryFields,evaluationLimitIndex:limit}))
      .toEqual({status:"retention-mismatch",field:"effectiveDrawingModifierResolutions"});
    const fields={...geometryFields,effectiveDrawingModifierResolutions:delta};
    expect(verifyRuntimeRetention(a,b,new Set(),{fields,evaluationLimitIndex:limit})).toEqual({status:"unrelated-publications-retained"});
    expect(verifyRuntimeRetention(a,b)).toEqual({status:"retention-mismatch",field:"computedGeometry"});
    const changed=new Map(b.result.computedGeometry);
    const key=[...oldIds][0]!,row=changed.get(key)!;
    if(row.kind!=="point")throw Error("expected point");
    changed.set(key,{...row,x:row.x+1e-12});
    expect(verifyRuntimeRetention(a,{...b,result:{...b.result,computedGeometry:changed}},new Set(),{fields,evaluationLimitIndex:limit}))
      .toEqual({status:"retention-mismatch",field:"computedGeometry"});
  }finally{process.dispose();}
});

it("#3013 a genuine earlier identical-input native response cannot mint a current frame",async()=>{
  const {observeVerifiedNativeRuntimeFrame,currentVerifiedNativeRuntimeFrame}=await import("../src/node/nativeRuntimeFrame");
  const source="nui 1\npoint A=coordinate(x:0,y:0)";
  const result=compileFreshCanonicalText(source,true);
  if(!result.doc||!isLastGoodDslDocument(result.doc))throw Error("Fixture not compiled");
  const compiled=result.doc;
  const prepare=()=>prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const current=()=>true;
  try{
    const old=await observeCurrentNativeRuntimeRequest({process,request:{},compiled,prepared:prepare(),current});
    if(old.status!=="native-observed")throw Error(JSON.stringify(old));
    const actualDispatch=process.requestWithWireReceipt.bind(process);
    const spy=vi.spyOn(process,"requestWithWireReceipt").mockImplementation(async(input,invocation)=>{
      const fresh=await actualDispatch(input,invocation);
      expect(fresh.requestId).not.toBe(old.wire.requestId);
      // Same process, same input, genuine response, different invocation.
      return old.wire;
    });
    const request={},first=prepare(),recompiled=prepare();
    expect(await observeVerifiedNativeRuntimeFrame({process,request,compiled,first,recompiled,current}))
      .toEqual({status:"wire-refused",reason:"request-mismatch"});
    spy.mockRestore();
    // Both sides of one Host operation have independent invocation identity.
    const [a,b]=await Promise.all([first,recompiled].map(prepared=>observeVerifiedNativeRuntimeFrame({
      process,request,compiled,first:prepared,recompiled:prepare(),current
    })));
    expect(a.status).toBe("verified-native-frame");expect(b.status).toBe("verified-native-frame");
    if(a.status!=="verified-native-frame"||b.status!=="verified-native-frame")throw Error("Concurrent frames not proved");
    expect(currentVerifiedNativeRuntimeFrame(a.frame,request,first)).toBe(true);
    expect(currentVerifiedNativeRuntimeFrame(b.frame,request,recompiled)).toBe(true);
    expect(currentVerifiedNativeRuntimeFrame(a.frame,request,recompiled)).toBe(false);
  }finally{process.dispose();}
});

it("#3012 withheld recipe release protects earlier stages, construction captures and their readers",async()=>{
  const {compileDslDocument}=await import("@nuinuicad/nui-language");
  const {observeVerifiedNativeRuntimeFrame}=await import("../src/node/nativeRuntimeFrame");
  const {proveNativeRecipeRelease}=await import("../src/node/nativeRuntimeTransition");
  const lines=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
    "point C=coordinate(x:3,y:2)","point D=coordinate(x:7,y:4)","line Rail=segment(start:A,end:B)",
    "move Rail(from:A,to:C)","const oldLen:number=Rail#length","point Prior=from(source:Rail#end)",
    "move Rail(from:A,to:D)","const laterLen:number=Rail#length","point After=from(source:Rail#end)"];
  const source=lines.join("\n");
  const initial=compileFreshCanonicalText(source,true).doc;
  if(!initial||!isLastGoodDslDocument(initial))throw Error("complete fixture invalid");
  const late=initial.runtimeTransformationRecipes?.at(-1)??initial.transformationRecipes?.at(-1);
  if(!late)throw Error("missing recipe");
  const ids=initial.statementMap.statementIdByStatementIndex!;
  const beforeLines=lines.filter((_,i)=>i!==9);
  const beforeRaw=compileDslDocument(beforeLines.join("\n"),{stagedRootScalarReferenceRoles:true});
  const lateIndex=late.sourceStatementIndex;
  const beforeIds=new Map(beforeRaw.statements.map((_,index)=>[index,ids.get(index>=lateIndex?index+1:index)!]));
  const before=compileDslDocument(beforeLines.join("\n"),{stagedRootScalarReferenceRoles:true,assignedStatementIds:beforeIds});
  if(!isLastGoodDslDocument(before))throw Error("before fixture invalid");
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const request={},current=()=>true;
  const prepare=(doc:typeof initial)=>prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const frame=async(compiled:typeof initial)=>{
    const rebuilt=compileDslDocument(compiled.spans.sourceMap.source,{sourceRevision:compiled.spans.sourceMap.sourceRevision,
      stagedRootScalarReferenceRoles:true,assignedStatementIds:compiled.statementMap.statementIdByStatementIndex});
    if(!isLastGoodDslDocument(rebuilt))throw Error("independent compile failed");
    const prepared=prepare(compiled);
    const observed=await observeVerifiedNativeRuntimeFrame({process,request,compiled:rebuilt,first:prepared,recompiled:prepare(rebuilt),current});
    if(observed.status!=="verified-native-frame")throw Error(JSON.stringify(observed));
    return {compiled,prepared,frame:observed.frame};
  };
  try{
    const a=await frame(before),b=await frame(initial);
    expect(proveNativeRecipeRelease(request,a,b,late.id,late.id)).toEqual({status:"native-transition-proved"});
    for(const variant of [source.replace("move Rail(from:A,to:C)","move Rail(from:A,to:D)"),
      source.replace("const oldLen:number=Rail#length","const oldLen:number=Rail#length+1"),
      source.replace("segment(start:A,end:B)","segment(start:B,end:A)")]){
      const changed=compileDslDocument(variant,{stagedRootScalarReferenceRoles:true,assignedStatementIds:ids});
      if(!isLastGoodDslDocument(changed))throw Error("changed fixture invalid");
      expect(proveNativeRecipeRelease(request,a,await frame(changed),late.id,late.id).status).toBe("retention-mismatch");
    }
    expect(proveNativeRecipeRelease(request,a,b,late.id,"not-the-recipe").status).toBe("unproved-dependency-graph");
    const shiftedLines=[...lines.slice(0,6),"line Independent=segment(start:(0,20),end:(10,20))",
      "move Rail(from:A,to:D)","move Independent(from:A,to:C)","point Spacer=coordinate(x:50,y:50)","move Independent(from:C,to:A)"];
    const shifted=compileFreshCanonicalText(shiftedLines.join("\n"),true).doc;
    if(!shifted||!isLastGoodDslDocument(shifted))throw Error("shifted fixture invalid");
    const added=(shifted.runtimeTransformationRecipes??shifted.transformationRecipes)?.[0];
    if(!added)throw Error("missing released recipe");
    const shiftedIds=shifted.statementMap.statementIdByStatementIndex!;
    const oldText=shiftedLines.filter((_,i)=>i!==7).join("\n");
    const oldParsed=compileDslDocument(oldText,{stagedRootScalarReferenceRoles:true});
    const oldIds=new Map(oldParsed.statements.map((_,index)=>[index,shiftedIds.get(index>=added.sourceStatementIndex?index+1:index)!]));
    const oldDoc=compileDslDocument(oldText,{stagedRootScalarReferenceRoles:true,assignedStatementIds:oldIds});
    const badDoc=compileDslDocument(shiftedLines.join("\n").replace("move Independent(from:A,to:C)","move Independent(from:A,to:D)").replace("move Independent(from:C,to:A)","move Independent(from:D,to:A)"),
      {stagedRootScalarReferenceRoles:true,assignedStatementIds:shiftedIds});
    if(!isLastGoodDslDocument(oldDoc)||!isLastGoodDslDocument(badDoc))throw Error("reindexed fixture invalid");
    const oldFrame=await frame(oldDoc),goodFrame=await frame(shifted),badFrame=await frame(badDoc);
    // Final Independent output is identical; only the pre-existing intermediate
    // stage changed on the bad program. Raw positional roster removal/addition
    // must not hide that intermediate shape.
    const id=shifted.document.elements.find(row=>row.name==="Independent")!.id;
    expect(goodFrame.frame.result.computedGeometry.get(id)).toEqual(badFrame.frame.result.computedGeometry.get(id));
    expect(proveNativeRecipeRelease(request,oldFrame,goodFrame,added.id,added.id)).toEqual({status:"native-transition-proved"});
    expect(proveNativeRecipeRelease(request,oldFrame,badFrame,added.id,added.id)).toEqual({status:"retention-mismatch",field:"transformationStageGeometry"});
  }finally{process.dispose();}
});

it("#3012 exact attribute-only roster changes cannot license geometry or unrelated modifier changes",async()=>{
  const {compileDslDocument}=await import("@nuinuicad/nui-language");
  const {observeVerifiedNativeRuntimeFrame}=await import("../src/node/nativeRuntimeFrame");
  const {proveNativeSeededTransition}=await import("../src/node/nativeRuntimeTransition");
  const source=["nui 1","style Ink {","color:#ff0000,","}","point Old=coordinate(x:0,y:0)","point New=coordinate(x:20,y:10)",
    "point Internal=offset(from:Old,dx:1,dy:2)","group G=[Old]","apply G(style:Ink)"].join("\n");
  const before=compileFreshCanonicalText(source,true,true).doc;
  if(!before||!isLastGoodDslDocument(before)||before.spans.sourceMap.source!==source||before.diagnostics.some(row=>row.severity==="error"))throw Error("attribute fixture invalid");
  const ids=before.statementMap.statementIdByStatementIndex!,changedText=source.replace("group G=[Old]","group G=[New]");
  const compile=(text:string)=>{
    const c=compileDslDocument(text,{stagedRootScalarReferenceRoles:true,namespaceTransition:true,assignedStatementIds:ids});
    if(!isLastGoodDslDocument(c))throw Error("attribute candidate invalid "+JSON.stringify(c.diagnostics));return c;
  };
  const after=compile(changedText),bad=compile(changedText.replace("dx:1","dx:9"));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const request={},current=()=>true;
  const prepare=(doc:typeof before)=>prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  const frame=async(compiled:typeof before)=>{
    const rebuilt=compile(compiled.spans.sourceMap.source),prepared=prepare(compiled);
    const observed=await observeVerifiedNativeRuntimeFrame({process,request,compiled:rebuilt,first:prepared,recompiled:prepare(rebuilt),current});
    if(observed.status!=="verified-native-frame")throw Error(JSON.stringify(observed));
    return {compiled,prepared,frame:observed.frame};
  };
  try{
    const a=await frame(before),b=await frame(after),c=await frame(bad);
    const owners=before.document.elements.filter(row=>["Old","New"].includes(row.name??"")).map(row=>row.id);
    expect(owners).toHaveLength(2);
    expect(proveNativeSeededTransition(request,a,b,{}, {},false,owners)).toEqual({status:"native-transition-proved"});
    expect(proveNativeSeededTransition(request,a,c,{}, {},false,owners)).toEqual({status:"retention-mismatch",field:"computedGeometry"});
    expect(proveNativeSeededTransition(request,a,b,{}, {},false,[]).status).not.toBe("native-transition-proved");
  }finally{process.dispose();}
});

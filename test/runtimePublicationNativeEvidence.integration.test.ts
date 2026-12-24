import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { compareObservedRuntimeReplay, compareRuntimeReplay } from "../src/geometry/runtimePublicationEvidence";
import { staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { observeCurrentNativeRuntimeRequest } from "../src/node/nativeRuntimePublication";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";

it("#3013 native evidence is tied to the actual process response and exact prepared input", async()=>{
  const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
    "line Rail=segment(start:A,end:B)","const Guide:point=offset(from:A,dx:1,dy:2)",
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
    expect(process.verifyWireReceipt(first,prepared.input)).toEqual({status:"correlated-native-response"});
    expect(process.verifyWireReceipt(second,rebuilt.input)).toEqual({status:"correlated-native-response"});
    expect(a.census).toEqual({status:"static-census-matches"});
    expect(b.census).toEqual({status:"static-census-matches"});
    expect(compareObservedRuntimeReplay(a.observation,b.observation)).toEqual({status:"repeatable"});
    expect(a.observation.result.errors).toEqual([]);
    const census=staticRuntimePublicationCensus(compiled,prepared);
    if(census.status!=="static-census")throw Error("Expected static compiler census "+census.status);
    expect(verifyStaticRuntimePublicationCensus(census.census,a.observation.result)).toEqual({status:"static-census-matches"});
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

    const rail=[...a.observation.result.computedGeometry.values()].find(row=>row.name==="Rail");
    expect(rail?.kind==="line"&&rail.length).toBe(10);
    const altered=structuredClone(first.payload) as EvaluationPayload;
    altered.computedGeometry=[];
    expect(process.verifyWireReceipt({...first,payload:altered},prepared.input)).toEqual({status:"unknown-receipt"});
    (first.payload as EvaluationPayload).computedGeometry=[];
    expect(process.verifyWireReceipt(first,prepared.input)).toEqual({status:"response-modified"});
  }finally{process.dispose();}
});


it("#3013 unsupported dynamic publication census does not claim a static roster",()=>{
  const {doc}=compileFreshCanonicalText(["nui 1","for i in range(min:0,max:2,step:1) {",
    "point P=coordinate(x:i,y:0)","}"].join("\n"),true);
  if(!doc||!isLastGoodDslDocument(doc))throw Error("Dynamic control fixture not compiled");
  const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
  expect(staticRuntimePublicationCensus(doc,prepared)).toEqual({status:"unsupported-runtime-control"});
});

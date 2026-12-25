import { expect, inject, it } from "vitest";
import { planCoordinateOffsetConversion, verifyGeometryConstConversionSemantics } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { proveCoordinateOffsetConversion } from "../src/geometry/coordinateOffsetConversionProof";
import { proveGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { verifyNativeEvaluationPayload, verifiedNativeScheduleForPayload, needsNativeScheduleReceipt } from "../src/node/nativeRuntimePublication";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation, type RustEvaluationTransport } from "../src/geometry/rustEvaluationRunner";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";

const loop = `for i in range(min:1,max:2,step:1) {
 point L=coordinate(x:i,y:i)
}`;
const moduleText = (body = "") => `module M(){
 const Size:number=5
 const Bad:number=1/0
 point P=coordinate(x:5,y:2)
 point Spare=coordinate(x:1,y:0)
 ${body}
 export {P,Spare,Size}
}
const instance I=M()`;
const compile = (normalizedSource:string) => {
  const result=compileFreshCanonicalText(normalizedSource,true);
  expect(result.diagnostics).toEqual([]);
  if(result.status==="fatal")throw Error(JSON.stringify(result.diagnostics));
  return {doc:result.doc,source:{normalizedSource,sourceRevision:result.doc.spans.sourceMap.sourceRevision},at:normalizedSource.indexOf("Subject")};
};

const valueModule = (exports:string) => `module M(){
 const Size:number=5
 const V:point=coordinate(x:Size,y:2)
 export {${exports}}
}
const instance I=M()`;
const carry = `for i in range(min:1,max:3,step:1) carry sum:number=0 {
 point K=coordinate(x:sum,y:i)
 next sum=sum+i
}
point End=coordinate(x:sum,y:0)`;

// Registered by the coordinate conversion suite to reuse its isolated stdio prebuild.
it.each([
  ["control", "", ""],
  ["unused", moduleText(), ""],
  ["read", moduleText(), "point Reader=offset(from:I.P,dx:I.Size,dy:0)"],
  ["unused loop", moduleText(loop), ""],
  ["ordinary loop", moduleText()+"\n"+loop, ""],
  ["line", moduleText(), ""],
  ["value", valueModule("V"), "point Reader=offset(from:I.V,dx:1,dy:0)"],
  ["mixed exports", valueModule("V,Size"), ""],
  ["ordinary mixed exports", valueModule("V,Size").replace("const instance", "instance"), ""],
  ["carry", moduleText()+"\n"+carry, ""]
])("#2941 sparse conversions %s",async (mode,definitions,reader)=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!binary)throw Error("Expected the production Rust stdio prebuild");
  const process=new RustEvaluationProcess(binary,{scheduleReceipt:needsNativeScheduleReceipt});
  let requests=0;
  const transport:RustEvaluationTransport=input=>{
    requests++;
    return process.request(input) as Promise<EvaluationPayload>;
  };
  try{
    const raw=["nui 1",definitions,"point Base=coordinate(x:10,y:20)",
      mode==="line"?"line Subject=segment(start:Base,end:(13,24))":"point Subject=coordinate(x:Base#x+3,y:Base#y+4)",
      reader].join("\n");
    const {doc,source,at}=compile(raw);
    if(mode==="read"){
      const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
      const census=staticRuntimePublicationCensus(doc,prepared);
      if(census.status!=="static-census")throw Error(census.status);
      const result=evaluationPayloadToResult(await transport(prepared.input));
      expect(verifyStaticRuntimePublicationCensus(census.census,result)).toEqual({status:"static-census-matches"});
      expect([...result.computedGeometry.values()].find(row=>row.name==="Reader")).toMatchObject({x:10,y:2});
      const members=[...result.computedGeometry.keys()].filter(id=>result.calculationOnlyElementIds?.has(id));
      expect(members).toHaveLength(1);
      expect(verifyStaticRuntimePublicationCensus(census.census,{...result,calculationOnlyElementIds:new Set()}))
        .toMatchObject({status:"missing-publication",field:"calculationOnlyElementIds"});
      const missing=new Map(result.computedGeometry);
      missing.delete(members[0]!);
      expect(verifyStaticRuntimePublicationCensus(census.census,{...result,computedGeometry:missing}))
        .toMatchObject({status:"missing-publication",field:"computedGeometry"});
      expect(verifyStaticRuntimePublicationCensus(census.census,{...result,computedScalarBindings:new Map()}))
        .toMatchObject({status:"missing-publication",field:"computedScalarBindings"});
    }
    if(["control","unused","read","unused loop","ordinary loop","value","mixed exports","ordinary mixed exports"].includes(mode)){
      const start=requests;
      const point=planCoordinateOffsetConversion(source,doc,at,at,"to-offset");
      if(point.status!=="planned")throw Error(JSON.stringify(point));
      expect(await proveCoordinateOffsetConversion(point.plan,transport,()=>true)).toBe("proven");
      expect(requests-start).toBe(2);
      const reverse=compile(point.plan.candidate.spans.sourceMap.source);
      const back=planCoordinateOffsetConversion(reverse.source,reverse.doc,reverse.at,reverse.at,"to-coordinate");
      if(back.status!=="planned")throw Error(JSON.stringify(back));
      expect(await proveCoordinateOffsetConversion(back.plan,transport,()=>true)).toBe("proven");
      expect(requests-start).toBe(4);
    }
    let text=raw;
    for(const direction of ["to-const","to-drawable"] as const){
      const {source,doc,at}=compile(text);
      const plan=verifyGeometryConstConversionSemantics(source,doc,at,direction);
      if(plan.status!=="candidate")throw Error(JSON.stringify(plan));
      const start=requests;
      expect(await proveGeometryConstConversion(plan.change,transport,()=>true,
        (input,payload)=>verifyNativeEvaluationPayload(process,input,payload),
        (input,payload)=>verifiedNativeScheduleForPayload(process,input,payload))).toMatchObject({status:"proven"});
      expect(requests-start).toBe(2);
      text=plan.change.proposedSource;
    }
  }finally{process.dispose();}
});

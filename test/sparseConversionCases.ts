import * as evaluation from "../src/geometry/evaluate";
import { expect, inject, it, vi } from "vitest";
import { planCoordinateOffsetConversion, verifyGeometryConstConversionSemantics } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { proveCoordinateOffsetConversion } from "../src/geometry/coordinateOffsetConversionProof";
import { proveGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { verifyNativeEvaluationPayload, verifiedNativeScheduleForPayload, needsNativeScheduleReceipt } from "../src/node/nativeRuntimePublication";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation, type RustEvaluationTransport } from "../src/geometry/rustEvaluationRunner";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { nativeRuntimePublicationCensus, staticRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";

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

const localScalar = `module M(x:number){
 const P:number=x
 export {P}
}
for i in range(min:0,max:1,step:1){
 const instance I=M(x:i)
 const A:number=I.P
 point Reader=coordinate(x:A,y:0)
}`;
const localGeometry = `module M(x:number){
 point P=coordinate(x:x,y:1)
 export {P}
}
for i in range(min:0,max:1,step:1){
 const instance I=M(x:i)
 point Reader=offset(from:I.P,dx:0,dy:1)
}`;
const nestedCaller = (body:string) => body.replace("for i", "for j in range(min:0,max:1,step:1){\nfor i")
  .replace("M(x:i)", "M(x:i+j*10)")+"\n}";

// Registered by the coordinate conversion suite to reuse its isolated stdio prebuild.
const cases:string[][]=[
  ["dynamic local scalar", localScalar, ""],
  ["dynamic local ordinary", localScalar.replace("const instance","instance"), ""],
  ["dynamic local geometry", localGeometry, ""],
  ["dynamic local unused", localGeometry.replace("x:number","x:number,bad:number").replace("x:i)","x:i,bad:1/0)"), ""],
  ["dynamic local selected", localGeometry.replace("offset(from:I.P,dx:0,dy:1)","coordinate(x:if(i==1){I.P#x}else{4},y:1)"), ""],
  ["dynamic local full", localGeometry.replace("const instance","instance"), ""],
  ["dynamic local nested", nestedCaller(localGeometry), ""],
  ["dynamic local carry", nestedCaller(localScalar.replace("step:1){","step:1) carry sum:number=0 {")
    .replace("x:A","x:A+sum").replace("y:0)","y:0)\n next sum=sum+A")), ""],
  ["dynamic A", `module M(){
  point P=coordinate(x:1,y:2)
  export {P}
}
const instance I=M()
point Control=coordinate(x:1,y:0)
if (Control#x>0){
  point Ordinary=coordinate(x:4,y:5)
}`, ""],
  ["dynamic unused condition", `module M(used:number,unused:number){
  point Tip=coordinate(x:used,y:0)
  if(unused>0){
    point Other=coordinate(x:1,y:0)
  }
  export {Tip}
}
const instance I=M(used:4,unused:1/0)
point Read=offset(from:I.Tip,dx:1,dy:2)`, ""],
  ["dynamic forwarding", `module M(used:number,unused:number){
  point Tip=coordinate(x:used,y:0)
  point Spare=coordinate(x:unused,y:0)
  export {Tip,Spare}
}
module View(Via:instance M){
  point P=offset(from:Via.Tip,dx:1,dy:1)
  export {P}
}
const instance I=M(used:4,unused:1/0)
instance V=View(Via:I)
if(false){
  point Other=offset(from:I.Spare,dx:0,dy:1)
}`, ""],
  ["dynamic root branch", `point Control=coordinate(x:1,y:0)
module M(flag:boolean,good:number,bad:number){
  point Tip=coordinate(x:if(flag){good}else{bad},y:0)
  export {Tip}
}
const instance I=M(flag:Control#x>0,good:3,bad:1/0)
point Read=offset(from:I.Tip,dx:0,dy:0)`, ""],
  ["dynamic generated index", `module M(index:number){
  for i in range(min:0,max:2,step:1){
    point P=coordinate(x:i,y:0)
  }
  const Len:number=P[index]#x
  export {Len}
}
const instance I=M(index:1)
point Read=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic B", `point Control=coordinate(x:1,y:0)
const Choose:boolean=Control#x>0
module M(flag:boolean,good:number,bad:number){
  line A=segment(start:(0,0),end:(good,0))
  line B=segment(start:(0,0),end:(bad,0))
  const Selected:path[]=[A,B]
  const idx:number=if(flag){0}else{1}
  const Len:number=Selected[idx]#length
  export {Len}
}
const instance I=M(flag:Choose,good:3,bad:1/0)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic reverse", `point Control=coordinate(x:1,y:0)
const Choose:boolean=Control#x<0
module M(flag:boolean,good:number,bad:number){
  line A=segment(start:(0,0),end:(good,0))
  line B=segment(start:(0,0),end:(bad,0))
  const Selected:path[]=[A,B]
  const idx:number=if(flag){0}else{1}
  const Len:number=Selected[idx]#length
  export {Len}
}
const instance I=M(flag:Choose,good:1/0,bad:3)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic ordinaryFrame", `module Source(){
  point P=coordinate(x:2,y:3)
  point Bad=coordinate(x:1/0,y:0)
  export {P,Bad}
}
for i in range(min:0,max:1,step:1){
  const instance I=Source()
  point Reader=offset(from:I.P,dx:i,dy:1)
}`, ""],
  ["dynamic multiple", `module Producer(good:number,bad:number){
  for i in range(min:0,max:2,step:1){
    point P=coordinate(x:if(i==1){good}else{bad},y:0)
  }
  const Len:number=P[0]#x+P[1]#x
  export {Len}
}
const instance I=Producer(good:3,bad:4)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic C", `module M(good:number,bad:number){
  for i in range(min:0,max:good,step:1){
    point P=coordinate(x:i,y:0)
    point Unused=coordinate(x:bad,y:i)
  }
  const Len:number=P[1]#x
  export {Len}
}
const instance I=M(good:3,bad:1/0)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic D", `module M(good:number,bad:number){
  for i in range(min:0,max:2,step:1){
  point P=coordinate(x:if(i==1){good}else{bad},y:0)
}
const Len:number=P[1]#x
  export {Len}
}
const instance I=M(good:3,bad:1/0)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic inactive", `point Control=coordinate(x:1,y:0)
const Choose:boolean=Control#x>0
module Producer(good:number,bad:number){
  point A=coordinate(x:good,y:0)
  point B=coordinate(x:bad,y:0)
  export { A,B }
}
const instance I=Producer(good:3,bad:1/0)
if (Choose){
  point Reader=offset(from:I.A,dx:1,dy:0)
} else {
  const Bad:number=I.B#x
  point Unused=coordinate(x:Bad,y:0)
}`, ""],
  ["dynamic chained", `module Producer(bad:number){
  for i in range(min:0,max:2,step:1){
    point P=coordinate(x:i,y:0)
    point Unused=coordinate(x:bad,y:i)
  }
  const idx:number=P[0]#x+1
  point Selected=offset(from:P[idx],dx:2,dy:3)
  export { Selected }
}
const instance I=Producer(bad:1/0)
point Reader=offset(from:I.Selected,dx:1,dy:1)`, ""],
  ["dynamic nested", `module Producer(bad:number){
  for i in range(min:0,max:1,step:1){
    for j in range(min:0,max:1,step:1){
      point P=coordinate(x:i*10+j,y:0)
      point Unused=coordinate(x:bad,y:j)
    }
  }
  const Len:number=P[2]#x
  export { Len }
}
const instance I=Producer(bad:1/0)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic nestedControl", `module Producer(good:number,bad:number){
  for i in range(min:0,max:1,step:1){
    for j in range(min:0,max:1,step:1){
      point P=coordinate(x:if(i==1&&j==0){good}else{bad},y:0)
    }
  }
  const Len:number=P[2]#x
  export { Len }
}
const instance I=Producer(good:10,bad:1/0)
point Reader=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic carry", `module M(good:number,bad:number){
 for i in range(min:0,max:2,step:1) carry total:number=0 carry unused:number=bad {
   next total=if(total>=0){total+good}else{total+bad}
   next unused=unused+1
 }
 const Len:number=total
 export {Len}
}
const instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic siblings", `module M(good:number){
  for i in range(min:0,max:1,step:1) carry a:number=good {
    point P=coordinate(x:a,y:0)
    next a=7
  }
  for j in range(min:0,max:0,step:1) carry b:number=0 {
    next b=P[1]#x+2
  }
  const Len:number=b
  export {Len}
}
const instance I=M(good:3)
point Read=coordinate(x:I.Len,y:0)`, ""],
  ["dynamic root carry", `module Producer(I:number){
  for i in range(min:0,max:2,step:1){
    line L=segment(start:(i*10,0),end:(i*10,10+i))
  }
  export { Dynamic:L[I] }
}
const instance I=Producer(I:1)
for j in range(min:0,max:1,step:1) carry Total:number=I.Dynamic#length {
  next Total=Total+I.Dynamic#length
}
point Reader=coordinate(x:Total,y:0)`, ""],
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
]
it.each(cases)("#2941 sparse conversions %s",async (mode,definitions,reader)=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!binary)throw Error("Expected the production Rust stdio prebuild");
  const process=new RustEvaluationProcess(binary,{scheduleReceipt:needsNativeScheduleReceipt});
  const reference=vi.spyOn(evaluation,"evaluateElements");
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
    if(mode.startsWith("dynamic local")){
      const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
      const payload=await transport(prepared.input);
      const result=evaluationPayloadToResult(payload);
      const receipt=verifiedNativeScheduleForPayload(process,prepared.input,payload);
      const proof=nativeRuntimePublicationCensus(doc,prepared,result,undefined,true,receipt);
      if(proof.status!=="static-census"||!receipt)throw Error(proof.status);
      const check=(frame:typeof result)=>verifyStaticRuntimePublicationCensus(proof.census,frame);
      expect(check(result)).toEqual({status:"static-census-matches"});
      const readers=[...result.computedGeometry.values()].filter(row=>row.name.endsWith(" Reader"));
      const xs=mode.endsWith("carry")?[0,1,10,21]:mode.endsWith("nested")?[0,1,10,11]:mode.endsWith("selected")?[4,1]:[0,1];
      expect(readers).toMatchObject(xs.map(x=>({x})));
      const instance=prepared.input.moduleMaterialization!.instances[0]!.instanceId;
      const ordinary=mode.endsWith("ordinary")||mode.endsWith("full");
      expect(result.instanceBaseGeometry?.has(instance)??false).toBe(ordinary);
      expect(check({...result,instanceBaseGeometry:ordinary?new Map():new Map([[instance,[]]])}))
        .toMatchObject({status:ordinary?"missing-publication":"unexpected-publication",field:"instanceBaseGeometry"});
      if(mode.endsWith("nested")){
        // Leave the latest public version intact. Each earlier invocation
        // still needs its own slot, even at the same inner ordinal.
        const first=receipt.events.find(event=>event.kind==="bindingVersion")!;
        expect(first.ordinal).toBe(0);
        const events=receipt.events.filter(event=>event!==first);
        expect(nativeRuntimePublicationCensus(doc,prepared,result,undefined,true,{...receipt,events}).status)
          .toBe("ambiguous-compiler-publication");
      }
      if(mode.endsWith("selected")){
        const points=result.forGroupGeneratedRows!.filter(row=>row.elementName.endsWith(" P"));
        expect(points).toHaveLength(2);
        const [unused,selected]=points.map(row=>row.generatedElementId);
        expect(result.computedGeometry.get(selected!)).toMatchObject({x:1,y:1});
        expect(result.computedGeometry.has(unused!)).toBe(false);
        for(const field of ["computedGeometry","preMutationGeometry"] as const){
          const table=new Map(result[field]);
          const point=table.get(selected!)!;
          table.delete(selected!);
          expect(check({...result,[field]:table})).toMatchObject({status:"missing-publication",field});
          table.set(selected!,point);
          table.set(unused!,{...point,elementId:unused!});
          expect(check({...result,[field]:table})).toMatchObject({status:"unexpected-publication",field});
        }
        const version=receipt.events.find(event=>event.kind==="bindingVersion")!;
        expect(version.ordinal).toBe(1);
        const without=receipt.events.filter(event=>event!==version);
        for(const events of [without,[...without,{...version,ordinal:0}],[...receipt.events,{...version,ordinal:0}]]){
          const frame=events===without?{...result,computedScalarBindingVersions:new Map()}:result;
          expect(nativeRuntimePublicationCensus(doc,prepared,frame,undefined,true,{...receipt,events}).status)
            .toBe("ambiguous-compiler-publication");
        }
        const fresh=await transport(prepared.input);
        expect(verifiedNativeScheduleForPayload(process,prepared.input,fresh)).toBeDefined();
        expect(verifiedNativeScheduleForPayload(process,prepared.input,payload)).toBeUndefined();
        expect(verifiedNativeScheduleForPayload(process,prepared.input,structuredClone(payload))).toBeUndefined();
      }
    }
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
    if(mode.startsWith("dynamic")||["control","unused","read","unused loop","ordinary loop","value","mixed exports","ordinary mixed exports"].includes(mode)){
      const start=requests;
      const point=planCoordinateOffsetConversion(source,doc,at,at,"to-offset");
      if(point.status!=="planned")throw Error(JSON.stringify(point));
      expect(await proveCoordinateOffsetConversion(point.plan,transport,()=>true,(input,payload)=>verifiedNativeScheduleForPayload(process,input,payload))).toBe("proven");
      expect(requests-start).toBe(2);
      const reverse=compile(point.plan.candidate.spans.sourceMap.source);
      const back=planCoordinateOffsetConversion(reverse.source,reverse.doc,reverse.at,reverse.at,"to-coordinate");
      if(back.status!=="planned")throw Error(JSON.stringify(back));
      expect(await proveCoordinateOffsetConversion(back.plan,transport,()=>true,(input,payload)=>verifiedNativeScheduleForPayload(process,input,payload))).toBe("proven");
      expect(requests-start).toBe(4);
      expect(reference).toHaveBeenCalledTimes(4);
    }
    reference.mockClear();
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
      expect(reference).not.toHaveBeenCalled();
      text=plan.change.proposedSource;
    }
  }finally{reference.mockRestore();process.dispose();}
});

it.each(["dynamic B","dynamic multiple","dynamic nestedControl","dynamic carry"])(
  "#2941 rejects forged native demand evidence for %s",async mode=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!binary)throw Error("Missing production stdio prebuild");
    const process=new RustEvaluationProcess(binary,{scheduleReceipt:needsNativeScheduleReceipt});
    try{
      const definition=cases.find(([name])=>mode===name)![1];
      const {doc}=compile(`nui 1\n${definition}\npoint Subject=coordinate(x:1,y:2)`);
      const prepared=prepareRustEvaluation(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:undefined}));
      const {input}=prepared;
      const payload=await process.request(input) as EvaluationPayload;
      const journal=verifiedNativeScheduleForPayload(process,input,payload)!;
      const result=evaluationPayloadToResult(payload);
      const accepts=(frame=result,receipt=journal)=>{
        const proof=nativeRuntimePublicationCensus(doc,prepared,frame,undefined,true,receipt);
        return proof.status==="static-census"&&proof.census.nativeScheduleCoverage===true&&
          verifyStaticRuntimePublicationCensus(proof.census,frame).status==="static-census-matches";
      };
      expect(accepts()).toBe(true);
      const controls=journal.events.filter(event=>event.kind==="moduleDemand");
      expect(controls.length).toBeGreaterThan(0);
      const first=controls[0]!;
      const replace=(change:Partial<typeof first>)=>({...journal,events:journal.events.map(e=>e===first?{...first,...change}:e)});
      expect(accepts(result,{...journal,events:journal.events.filter(e=>e!==first)})).toBe(false);
      expect(accepts(result,{...journal,events:[...journal.events,first]})).toBe(false);
      expect(accepts(result,{...journal,events:[...journal.events,{...first,key:"unreachable"}]})).toBe(false);
      expect(accepts(result,replace({selection:first.selection==="then"?"else":"9999"}))).toBe(false);
      expect(accepts(result,replace({ordinal:9999}))).toBe(false);
      expect(accepts(result,replace({owner:"wrong-invocation"}))).toBe(false);
      for(const status of ["incomplete","overflow"] as const)expect(accepts(result,{...journal,status})).toBe(false);
      if(mode==="dynamic multiple"){
        const local=controls.filter(e=>e.owner!==null);
        expect(new Set(local.map(e=>e.selection)).size).toBe(2);
        expect(accepts(result,{...journal,events:journal.events.map(event=>
          event.kind==="moduleDemand"&&event.owner!==null?{...event,ordinal:1-event.ordinal!}:event)})).toBe(false);
      }
      if(mode==="dynamic nestedControl"){
        const children=journal.events.filter(e=>e.kind==="loopEnter"&&e.ancestorOccurrencePath.length);
        expect(children).toHaveLength(2);
        expect(accepts(result,{...journal,events:journal.events.map(e=>e===children[0]?children[1]!:e===children[1]?children[0]!:e)})).toBe(false);
      }
      if(result.forGroupGeneratedRows?.length){
        expect(accepts({...result,forGroupGeneratedRows:[...result.forGroupGeneratedRows].reverse()})).toBe(false);
        expect(accepts({...result,forGroupGeneratedRows:result.forGroupGeneratedRows.slice(1)})).toBe(false);
      }
      if(mode!=="dynamic carry"){
        const selected=[...result.computedGeometry.keys()].find(id=>result.calculationOnlyElementIds?.has(id))!;
        expect(selected).toBeTruthy();
        const missing=new Map(result.computedGeometry);
        missing.delete(selected);
        expect(accepts({...result,computedGeometry:missing})).toBe(false);
        expect(accepts({...result,effectiveVisibleElementIds:new Set([...result.effectiveVisibleElementIds??[],selected])})).toBe(false);
        const extra=new Map(result.computedGeometry);
        const sibling=[...result.calculationOnlyElementIds!].find(id=>!extra.has(id)&&
          (result.forGroupGeneratedRows?.some(r=>r.generatedElementId===id)||doc.document.elements.some(e=>e.id===id&&e.name==="B")))!;
        expect(sibling).toBeTruthy();
        extra.set(sibling,{...extra.get(selected)!,elementId:sibling});
        expect(accepts({...result,computedGeometry:extra})).toBe(false);
        expect(accepts({...result,instanceBaseGeometry:new Map()})).toBe(false);
      }
      expect(accepts({...result,computedScalarBindings:new Map()})).toBe(false);
      if(result.computedScalarBindingVersions?.size)
        expect(accepts({...result,computedScalarBindingVersions:new Map()})).toBe(false);
      expect(verifiedNativeScheduleForPayload(process,structuredClone(input),payload)).toBeUndefined();
      const next=await process.request(input) as EvaluationPayload;
      expect(verifiedNativeScheduleForPayload(process,input,payload)).toBeUndefined();
      expect(verifiedNativeScheduleForPayload(process,input,next)).toBeDefined();
      const live=process.reusableEvaluationWireReceipt(input,next)!;
      live.receipt.scheduleReceipt!.events.pop();
      expect(verifiedNativeScheduleForPayload(process,input,next)).toBeUndefined();
      const changed=await process.request(input) as EvaluationPayload;
      changed.computedGeometry.pop();
      expect(verifiedNativeScheduleForPayload(process,input,changed)).toBeUndefined();
      const retired=await process.request(input) as EvaluationPayload;
      process.dispose();
      expect(verifiedNativeScheduleForPayload(process,input,retired)).toBeUndefined();
    }finally{process.dispose();}
  });

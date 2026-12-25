// @vitest-environment node
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { verifyNativeLoopReceiptCensus } from "../src/geometry/nativeLoopReceiptCensus";
import { parseNativeScheduleReceipt } from "../src/node/nativeScheduleReceipt";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";

const inputFor=(source:string)=>{
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc))throw Error(JSON.stringify(compiled.diagnostics));
  return prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined})).input;
};
const nativePath=()=>inject("rustStdioParityBinaryPath" as never) as unknown as string;

it("#3046 emits exact invocation evidence only in the opted-in native envelope",async()=>{
  const input=inputFor(["nui 1","for i in range(min:0,max:2,step:1) {",
    " for j in range(min:0,max:i,step:1) {"," point P=coordinate(x:i,y:j)"," }","}"].join("\n"));
  const explicit=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  const ordinary=new RustEvaluationProcess(nativePath());
  try{
    const invocation={},receipt=await explicit.requestWithWireReceipt(input,invocation);
    expect(explicit.verifyWireReceipt(receipt,input,invocation)).toEqual({status:"correlated-native-response"});
    const journal=receipt.scheduleReceipt!;
    expect(journal.status).toBe("complete");
    expect(journal.coverage).toEqual(["loopInvocation","iterationFrame","scalarVersion","scalarCarry"]);
    const enters=journal.events.filter(event=>event.kind==="loopEnter");
    expect(enters.map(row=>row.members.map(member=>member.variableValue))).toEqual([[0,1,2],[0],[0,1],[0,1,2]]);
    expect(enters.map(row=>row.ancestorOccurrencePath.length)).toEqual([0,1,1,1]);
    expect(enters.slice(1).map(row=>row.ancestorOccurrencePath[0]?.iterationIndex)).toEqual([0,1,2]);
    expect(journal.events.filter(event=>event.kind==="loopExit")).toHaveLength(4);
    const payload=receipt.payload as EvaluationPayload;
    expect(payload.errors).toEqual([]);
    expect(payload.forGroupGeneratedRows).toHaveLength(6);
    const census=(value:typeof journal,rows=payload.forGroupGeneratedRows??[])=>verifyNativeLoopReceiptCensus({elements:input.elements,receipt:value,rows,
      sourceEnabled:new Set(input.elements.map(element=>element.id)),activeInvocation:()=>true});
    expect(census(journal).status).toBe("loop-roster-matches");
    const missing=structuredClone(journal),child=missing.events.find(event=>event.kind==="loopEnter"&&event.ancestorOccurrencePath.length===1)!;
    if(child.kind!=="loopEnter")throw Error("missing fixture child");
    missing.events=missing.events.filter(event=>event.invocationId!==child.invocationId);
    expect(census(missing,(payload.forGroupGeneratedRows??[]).filter(row=>row.forGroupId!==child.runtimeForGroupId)))
      .toEqual({status:"mismatch",reason:"invocation-roster"});
    expect(payload).not.toHaveProperty("scheduleReceipt");
    const plain=await ordinary.requestWithWireReceipt(input,{});
    expect(plain.scheduleReceipt).toBeUndefined();
    expect(plain.payload).toEqual(payload);
    expect(parseNativeScheduleReceipt(journal)).toEqual(journal);
    const dropped=structuredClone(journal);dropped.events.pop();
    expect(parseNativeScheduleReceipt(dropped)).toBeUndefined();
    const changed=structuredClone(journal);const first=changed.events[0];
    if(first?.kind!=="loopEnter")throw Error("expected loop entry");
    first.members.pop();expect(parseNativeScheduleReceipt(changed)).toBeUndefined();
    const own=journal.events[0];if(own?.kind!=="loopEnter")throw Error("expected loop entry");
    own.members[0]!.variableValue=99;
    expect(explicit.verifyWireReceipt(receipt,input,invocation)).toEqual({status:"response-modified"});
  }finally{explicit.dispose();ordinary.dispose();}
});

it("#3046 retains empty collection invocation and actual per-instance Module bounds",async()=>{
  const empty=inputFor(["nui 1","const Values:number[]=[]","for i in Values {","point P=coordinate(x:i,y:2)","}"].join("\n"));
  const module=inputFor(["nui 1","module M(N:number) {","for i in range(min:0,max:N,step:1) {",
    " point P=coordinate(x:i,y:9)","}","point A=coordinate(x:N,y:2)","export { A }","}","instance One=M(N:2)","instance Two=M(N:1)"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const zero=await process.requestWithWireReceipt(empty,{});
    expect((zero.payload as EvaluationPayload).errors).toEqual([]);
    expect((zero.payload as EvaluationPayload).forGroupGeneratedRows??[]).toEqual([]);
    expect(zero.scheduleReceipt?.events).toMatchObject([{kind:"loopEnter",source:{kind:"collection"},members:[]},{kind:"loopExit",completed:true}]);
    const zeroCensus=(receipt:NonNullable<typeof zero.scheduleReceipt>)=>verifyNativeLoopReceiptCensus({elements:empty.elements,receipt,rows:[],
      sourceEnabled:new Set(empty.elements.map(element=>element.id)),activeInvocation:()=>true});
    expect(zeroCensus(zero.scheduleReceipt!).status).toBe("loop-roster-matches");
    expect(zeroCensus({...zero.scheduleReceipt!,events:[]})).toEqual({status:"mismatch",reason:"invocation-roster"});
    const two=await process.requestWithWireReceipt(module,{});
    expect((two.payload as EvaluationPayload).errors).toEqual([]);
    const invokes=two.scheduleReceipt?.events.filter(event=>event.kind==="loopEnter")??[];
    expect(invokes.map(row=>row.members.length)).toEqual([3,2]);
    expect(new Set(invokes.map(row=>row.runtimeForGroupId)).size).toBe(2);
    expect(new Set(invokes.map(row=>row.iterationBindingId)).size).toBe(2);
  }finally{process.dispose();}
});

it("#3046 does not turn an unavailable geometry collection member into explicit none",async()=>{
  const input=inputFor(["nui 1","point A=coordinate(x:7,y:1)","point Fallback=coordinate(x:83,y:89)",
    "const unresolved:point?=none","const items:point?[]=[A,none,unresolved]","for item in items {",
    " const selected:point=item ?? Fallback"," point Mark=offset(from:selected,dx:0,dy:0)","}"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{});
    const entry=receipt.scheduleReceipt?.events.find(event=>event.kind==="loopEnter");
    if(entry?.kind!=="loopEnter")throw Error("missing native invocation");
    expect(entry.members.map(member=>member.value.kind)).toEqual(["drawable","explicitNone","unavailable"]);
    expect((receipt.payload as EvaluationPayload).errors.length).toBeGreaterThan(0);
  }finally{process.dispose();}
});

it("#3046 records each ordered frame, local binding version and simultaneous scalar carry commit",async()=>{
  const input=inputFor(["nui 1","for i in range(min:1,max:3,step:1) carry sum:number=0 {",
    " const K:number=sum+i"," point P=coordinate(x:K,y:i)"," next sum=K","}"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{}),events=receipt.scheduleReceipt!.events;
    expect((receipt.payload as EvaluationPayload).errors).toEqual([]);
    expect(events.filter(row=>row.kind==="frameEnter").map(row=>row.ordinal)).toEqual([0,1,2]);
    expect(events.filter(row=>row.kind==="frameExit").map(row=>[row.ordinal,row.completed])).toEqual([[0,true],[1,true],[2,true]]);
    const versions=events.filter(row=>row.kind==="bindingVersion");
    expect(versions.map(row=>row.ordinal)).toEqual([0,1,2]);
    expect(versions.map(row=>row.version.evaluation)).toEqual([1,3,6].map(value=>({status:"ok",type:{kind:"number"},value:{kind:"number",value}})));
    expect(events.find(row=>row.kind==="scalarCarrySeed")).toMatchObject({values:[{evaluation:{value:{value:0}}}]});
    const commits=events.filter(row=>row.kind==="scalarCarryCommit");
    expect(commits.map(row=>row.values.map(value=>value.evaluation))).toEqual([1,3,6].map(value=>[{status:"ok",type:{kind:"number"},value:{kind:"number",value}}]));
  }finally{process.dispose();}
});

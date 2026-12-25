// @vitest-environment node
import { effectiveEvaluationElementIds, effectiveDrawElementIds } from "@nuinuicad/nui-language";
import { expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { verifyNativeLoopReceiptCensus } from "../src/geometry/nativeLoopReceiptCensus";
import { nativeRuntimePublicationCensus, verifyStaticRuntimePublicationCensus } from "../src/geometry/runtimePublicationCensus";
import { runtimeRangePublicationCensus } from "../src/geometry/runtimeRangePublicationCensus";
import { inspectRuntimePublication } from "../src/geometry/runtimePublicationEvidence";
import { nativeFrameLedger } from "../src/geometry/nativeFrameLedger";
import { parseNativeScheduleReceipt } from "../src/node/nativeScheduleReceipt";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";

const inputFor=(source:string)=>{
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc)||!compiled.doc.document.elements.length||compiled.diagnostics.some(diagnostic=>diagnostic.severity==="error"))throw Error(JSON.stringify(compiled.diagnostics));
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
    expect(nativeFrameLedger(input,journal)).toBeDefined();
    expect(journal.coverage).toEqual(["loopInvocation","iterationFrame","scalarVersion","scalarCarry","geometryValue","geometryControl","transformation","localScalar","typedCarry","generatedRow","recordFields","moduleDemand"]);
    const enters=journal.events.filter(event=>event.kind==="loopEnter");
    expect(enters.map(row=>row.members.map(member=>member.variableValue))).toEqual([[0,1,2],[0],[0,1],[0,1,2]]);
    expect(enters.map(row=>row.ancestorOccurrencePath.length)).toEqual([0,1,1,1]);
    expect(enters.slice(1).map(row=>row.ancestorOccurrencePath[0]?.iterationIndex)).toEqual([0,1,2]);
    expect(journal.events.filter(event=>event.kind==="loopExit")).toHaveLength(4);
    const payload=receipt.payload as EvaluationPayload;
    expect(payload.errors).toEqual([]);
    expect(payload.forGroupGeneratedRows).toHaveLength(6);
    const census=(value:typeof journal,rows=payload.forGroupGeneratedRows??[])=>verifyNativeLoopReceiptCensus({elements:input.elements,receipt:value,rows,
      sourceEnabled:new Set(input.elements.map(element=>element.id)),activeInvocation:()=>true,
      expectedInvocation:(template,_id,path)=>{
        const max=path.length?path[0]!.iterationIndex:2;
        return {iterationBindingId:`binding:iteration:${template.id}`,source:{kind:"range",min:0,max,step:1},
          members:Array.from({length:max+1},(_,ordinal)=>({ordinal,variableValue:ordinal,value:{kind:"ordinal"}}))};
      }});
    expect(census(journal).status).toBe("loop-roster-matches");
    const forged=structuredClone(journal),forgedEntry=forged.events.find(event=>event.kind==="loopEnter");
    if(forgedEntry?.kind!=="loopEnter"||forgedEntry.source.kind!=="range")throw Error("missing range");
    forgedEntry.source.max=1;
    forgedEntry.members.pop();
    expect(census(forged).status).toBe("mismatch");
    const forgedBinder=structuredClone(journal),binder=forgedBinder.events.find(event=>event.kind==="loopEnter");
    if(binder?.kind!=="loopEnter")throw Error("missing range");
    binder.iterationBindingId="forged";
    expect(census(forgedBinder).status).toBe("mismatch");
    const missing=structuredClone(journal),child=missing.events.find(event=>event.kind==="loopEnter"&&event.ancestorOccurrencePath.length===1)!;
    if(child.kind!=="loopEnter")throw Error("missing fixture child");
    missing.events=missing.events.filter(event=>event.kind==="moduleDemand"||event.invocationId!==child.invocationId);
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
      sourceEnabled:new Set(empty.elements.map(element=>element.id)),activeInvocation:()=>true,
      expectedInvocation:(template)=>template.type==="forGroup"&&template.iterationSourceValueId&&template.iterationElementValueType?
        {iterationBindingId:`binding:iteration:${template.id}`,source:{kind:"collection",valueId:template.iterationSourceValueId,elementValueType:template.iterationElementValueType},members:[]}:undefined});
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
    const journal=receipt.scheduleReceipt!;
    expect(nativeFrameLedger(input,journal)).toBeDefined();
    const withoutVersion={...journal,events:journal.events.filter(event=>event!==versions[0])};
    expect(nativeFrameLedger(input,withoutVersion)).toBeUndefined();
    const withoutCommit={...journal,events:events.filter(event=>event!==commits[0])};
    expect(parseNativeScheduleReceipt(withoutCommit)).toBeUndefined();
    const wrongCarry=structuredClone(journal);
    const commit=wrongCarry.events.find(event=>event.kind==="scalarCarryCommit");
    if(commit?.kind!=="scalarCarryCommit")throw Error("missing commit");
    commit.values[0]!.bindingId="forged";
    expect(parseNativeScheduleReceipt(wrongCarry)).toBeUndefined();
    expect(parseNativeScheduleReceipt({...journal,status:["complete"]})).toBeUndefined();
    const invalidKind=structuredClone(journal);
    const enter=invalidKind.events.find(event=>event.kind==="loopEnter");
    if(enter?.kind!=="loopEnter")throw Error("missing loop");
    (enter.members[0]!.value as {kind:unknown}).kind=["ordinal"];
    expect(parseNativeScheduleReceipt(invalidKind)).toBeUndefined();
    expect(commits.map(row=>row.values.map(value=>value.evaluation))).toEqual([1,3,6].map(value=>[{status:"ok",type:{kind:"number"},value:{kind:"number",value}}]));
  }finally{process.dispose();}
});

it("#3046 records demanded local scalar values before the generic iteration cache retires",async()=>{
  const input=inputFor(["nui 1","for i in range(min:1,max:3,step:1) {",
    " const K:number=i*2"," point P=coordinate(x:K,y:i)","}"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{});
    expect((receipt.payload as EvaluationPayload).errors).toEqual([]);
    expect(nativeFrameLedger(input,receipt.scheduleReceipt!)).toBeDefined();
    const observations=receipt.scheduleReceipt!.events.filter(event=>event.kind==="localScalar");
    expect(observations.map(event=>[event.ordinal,event.observation.evaluation])).toEqual([2,4,6].map((value,index)=>[index,{status:"ok",type:{kind:"number"},value:{kind:"number",value}}]));
  }finally{process.dispose();}
});

it("#3046 records actual geometry value branch, lifetime and transformation checkpoint owner",async()=>{
  const input=inputFor(["nui 1","point A=coordinate(x:2,y:1)","point B=coordinate(x:5,y:1)",
    "const C:point=if (A#x>0) { A } else { B }","point D=from(source:C)",
    "line Rail=segment(start:(0,0),end:(10,0))","move Rail(from:(0,0),to:(2,0))"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{}),events=receipt.scheduleReceipt!.events;
    expect((receipt.payload as EvaluationPayload).errors).toEqual([]);
    expect(events.filter(event=>event.kind==="geometryControl")).toEqual(expect.arrayContaining([expect.objectContaining({selection:"then",path:[]})]));
    expect(events.filter(event=>event.kind==="geometryValue")).toEqual(expect.arrayContaining([expect.objectContaining({phase:"evaluated",status:"value"})]));
    expect(events.filter(event=>event.kind==="transformation")).toEqual(expect.arrayContaining([expect.objectContaining({status:"executed",targets:[expect.objectContaining({runtimeOwnerId:expect.any(String)})]})]));
  }finally{process.dispose();}
});

it("#3046 records simultaneous geometry and geometry collection carry captures",async()=>{
  const input=inputFor(["nui 1","point Seed=coordinate(x:99,y:0)","const seed:point[]=[Seed]",
    "for i in range(min:0,max:2,step:1) carry last:point=Seed carry a:point[]=seed carry b:point[]=seed {",
    " point P=coordinate(x:i,y:2)"," const mapped:point[]=for n in range(min:i*10,max:i*10,step:1) { coordinate(x:n,y:0) }",
    " next last=P"," next a=mapped"," next b=a","}",
    "line Selected=segment(start:a[0],end:b[0])","point Last=from(source:last)"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{}),journal=receipt.scheduleReceipt!;
    expect((receipt.payload as EvaluationPayload).errors).toEqual([]);
    expect(nativeFrameLedger(input,journal)).toBeDefined();
    const geometry=journal.events.filter(event=>event.kind==="typedCarry"&&event.carryType==="geometry");
    expect(geometry).toHaveLength(4);
    const captures=journal.events.filter(event=>event.kind==="typedCarry"&&event.carryType==="geometryCollection");
    expect(captures).toHaveLength(4);
    expect(captures.map(event=>event.ordinal)).toEqual([null,0,1,2]);
    expect(captures.at(-1)).toMatchObject({values:[{node:{kind:"geometryValueMap",source:{kind:"scalar",members:[20]}}},
      {node:{kind:"geometryValueMap",source:{kind:"scalar",members:[10]}}}]});
    const missing={...journal,events:journal.events.filter(event=>event!==captures[1])};
    expect(parseNativeScheduleReceipt(missing)).toBeUndefined();
    const wrongOwner=structuredClone(journal);
    const commit=wrongOwner.events.find(row=>row.kind==="typedCarry"&&row.phase==="commit");
    if(commit?.kind!=="typedCarry")throw Error("missing carry");
    commit.ownerStatementId="forged";
    expect(parseNativeScheduleReceipt(wrongOwner)).toBeUndefined();
  }finally{process.dispose();}
});


it("#3046 checks actual dynamic inner bounds through compiler-owned frame bindings",async()=>{
  const input=inputFor(["nui 1","for i in range(min:1,max:3,step:1) {",
    " const K:number=i*2"," for j in range(min:0,max:K,step:1) {",
    "  point P=coordinate(x:i,y:j)"," }","}"].join("\n"));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const receipt=await process.requestWithWireReceipt(input,{}),journal=receipt.scheduleReceipt!;
    const decoded=inspectRuntimePublication(receipt.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const ledger=nativeFrameLedger(input,journal);
    expect(ledger).toBeDefined();
    const environment={lookupBinding:(id:string)=>decoded.result.computedScalarBindings?.get(id)??{status:"error" as const,type:{kind:"number" as const},issueCode:"evaluation-binding-unavailable" as const}};
    const check=runtimeRangePublicationCensus(input,decoded.result,environment,effectiveEvaluationElementIds(input.elements,input.drawingModifiers),
      effectiveDrawElementIds(input.elements,input.drawingModifiers),input.scalarProgram,ledger);
    expect(check.status).toBe("matched");
  }finally{process.dispose();}
});

it.each([
  ["for i in range(min:1,max:3,step:1) carry sum:number=0 {"," const K:number=sum+i"," point P=coordinate(x:K,y:i)"," next sum=K","}"],
  ["for i in range(min:1,max:3,step:1) {"," const K:number=i*2"," for j in range(min:0,max:K,step:1) {"," point P=coordinate(x:i,y:j)"," }","}"],
  ["point A=coordinate(x:99,y:0)","for i in range(min:1,max:3,step:1) carry prev:point=A {"," const Snapshot:point=prev"," point P=coordinate(x:i,y:2)"," point Q=from(source:Snapshot)"," next prev=P","}"]
])("#3046 derives publication inventory without geometry evaluation for a scoped frame",async(...body)=>{
  const compiled=compileFreshCanonicalText(["nui 1","point Subject=coordinate(x:3,y:4)",...body].join("\n"),true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc)||compiled.diagnostics.some(row=>row.severity==="error"))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=nativeRuntimePublicationCensus(compiled.doc,prepared,decoded.result,undefined,true,wire.scheduleReceipt);
    expect(census.status).toBe("static-census");
    if(census.status==="static-census")expect(verifyStaticRuntimePublicationCensus(census.census,decoded.result).status).toBe("static-census-matches");
  }finally{process.dispose();}
});

it.each(["localScalar","geometryControl","generatedOrder","prefix"] as const)("#3046 refuses a jointly invalid %s receipt even before final write",async(kind)=>{
  const body=kind==="localScalar"||kind==="generatedOrder"?["for i in range(min:1,max:3,step:1) {"," const K:number=i*2"," point P=coordinate(x:K,y:i)","}"]:
    kind==="geometryControl"?["point A=coordinate(x:2,y:1)","point B=coordinate(x:5,y:1)","const C:point=if(A#x>0) { A } else { B }","point D=from(source:C)","const Yes:boolean=true","if(Yes){"," point Extra=coordinate(x:2,y:3)","}"]:
    ["const Choice:boolean=true","if(Choice){"," point Active=coordinate(x:20,y:30)","}","line Rail=segment(start:(0,0),end:(10,0))","move Rail(from:(0,0),to:(2,0))"];
  const compiled=compileFreshCanonicalText(["nui 1",...body].join("\n"),true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc)||compiled.diagnostics.some(row=>row.severity==="error"))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt!;
    const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=(receipt:typeof journal,result=decoded.result)=>nativeRuntimePublicationCensus(compiled.doc!,prepared,result,undefined,true,receipt);
    expect(census(journal).status).toBe("static-census");
    if(kind==="localScalar"||kind==="geometryControl"){
      const changed={...journal,events:journal.events.filter(event=>event.kind!==kind)};
      expect(journal.events.length).toBeGreaterThan(changed.events.length);
      expect(census(changed).status).not.toBe("static-census");
    }else if(kind==="generatedOrder"){
      const reversed={...decoded.result,forGroupGeneratedRows:[...decoded.result.forGroupGeneratedRows??[]].reverse()};
      expect(census(journal,reversed).status).not.toBe("static-census");
    }else{
      const executed=journal.events.find(event=>event.kind==="transformation");
      if(executed?.kind!=="transformation"||!executed.checkpoints.length)throw Error("missing recipe");
      const bad={...executed,status:"prefix" as const,targets:[{...executed.targets[0]!,ownerId:"wrong-owner",stagePath:["wrong-stage"]}],checkpoints:[executed.checkpoints[0]!]};
      expect(census({...journal,events:[...journal.events,bad]}).status).not.toBe("static-census");
    }
  }finally{process.dispose();}
});

it("#3046 rejects coincident geometry carry seed substitution and earlier-frame borrowing",async()=>{
  const source=["nui 1","point A=coordinate(x:99,y:0)","point B=coordinate(x:99,y:0)",
    "for i in range(min:1,max:3,step:1) carry prev:point=A {"," const Snapshot:point=prev",
    " point P=coordinate(x:0,y:2)"," point Q=from(source:Snapshot)"," next prev=P","}"].join("\n");
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt!;
    const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=(receipt:typeof journal)=>nativeRuntimePublicationCensus(compiled.doc!,prepared,decoded.result,undefined,true,receipt);
    expect(census(journal).status).toBe("static-census");
    const seed=structuredClone(journal);
    const seedEvent=seed.events.find(event=>event.kind==="typedCarry"&&event.carryType==="geometry"&&event.phase==="seed");
    if(seedEvent?.kind!=="typedCarry")throw Error("missing geometry carry seed");
    const b=prepared.input.elements.find(element=>element.name==="B")!;
    (seedEvent.values[0]!.target as {statementId:string}).statementId=b.id;
    expect(parseNativeScheduleReceipt(seed)).toBeDefined();
    expect(census(seed).status).not.toBe("static-census");
    const borrowed=structuredClone(journal);
    const commits=borrowed.events.flatMap(event=>event.kind==="typedCarry"&&event.carryType==="geometry"&&event.phase==="commit"?[event]:[]);
    (commits[1]!.values[0]!.target as {statementId:string}).statementId=(commits[0]!.values[0]!.target as {statementId:string}).statementId;
    expect(parseNativeScheduleReceipt(borrowed)).toBeDefined();
    expect(census(borrowed).status).not.toBe("static-census");
  }finally{process.dispose();}
});

it("#3046 independently requires every selected transient carry construction",async()=>{
  const source=["nui 1","const seed:point=coordinate(x:1,y:2)","const side:choice(left,right)=@right",
    "for i in range(min:0,max:1,step:1) carry prev:point=seed {",
    " next prev=match side { @left => coordinate(x:1/0,y:9) @right => coordinate(x:i,y:8) }","}",
    "point Q=from(source:prev)"].join("\n");
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt!;
    const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=(receipt:typeof journal)=>nativeRuntimePublicationCensus(compiled.doc!,prepared,decoded.result,undefined,true,receipt);
    expect(census(journal).status).toBe("static-census");
    const events=journal.events.filter(event=>event.kind==="geometryValue"&&event.invocationId!==null);
    expect(events).toHaveLength(2);
    const omission={...journal,events:journal.events.filter(event=>event!==events[1])};
    expect(parseNativeScheduleReceipt(omission)).toBeDefined();
    expect(census(omission).status).not.toBe("static-census");
  }finally{process.dispose();}
});

it("#3046 refuses scalar carry and ordered local value borrowing or inactive forgery",async()=>{
  const source=["nui 1","for i in range(min:1,max:3,step:1) carry sum:number=0 {",
    " const K:number=sum+i"," point P=coordinate(x:K,y:i)"," next sum=K","}"].join("\n");
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt!;
    const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=(receipt:typeof journal)=>nativeRuntimePublicationCensus(compiled.doc!,prepared,decoded.result,undefined,true,receipt);
    expect(census(journal).status).toBe("static-census");
    const carry=structuredClone(journal);
    const commits=carry.events.flatMap(event=>event.kind==="scalarCarryCommit"?[event]:[]);
    expect(commits.map(row=>row.values[0]?.evaluation)).toMatchObject([1,3,6].map(value=>({status:"ok",value:{kind:"number",value}})));
    commits[1]!.values[0]!.evaluation=commits[0]!.values[0]!.evaluation;
    expect(parseNativeScheduleReceipt(carry)).toBeDefined();
    expect(census(carry).status).not.toBe("static-census");
    for(const mode of ["borrow","inactive"]){
      const forged=structuredClone(journal),versions=forged.events.flatMap(row=>row.kind==="bindingVersion"?[row]:[]);
      expect(versions).toHaveLength(3);
      if(mode==="borrow")versions[1]!.version.evaluation=versions[0]!.version.evaluation;
      else{versions[1]!.version.status="inactive-control";delete versions[1]!.version.evaluation;}
      expect(parseNativeScheduleReceipt(forged)).toBeDefined();
      expect(census(forged).status).not.toBe("static-census");
    }
  }finally{process.dispose();}
});

it("#3046 joins a nested carry's actual completed invocation into its parent frame",async()=>{
  const source=["nui 1","for i in range(min:0,max:2,step:1) carry x:number=0 {"," const K:number=i*2",
    " for j in range(min:0,max:1,step:1) carry a:number=x {","  next a=K+a+j"," }"," next x=a","}",
    "point Q=coordinate(x:x,y:0)"].join("\n");
  const compiled=compileFreshCanonicalText(source,true);
  if(!compiled.doc||!isLastGoodDslDocument(compiled.doc))throw Error(JSON.stringify(compiled.diagnostics));
  const prepared=prepareRustEvaluation(compiled.doc.document.elements,buildEvaluationOptions({compiledDocument:compiled.doc,evaluationLimitIndex:undefined}));
  const process=new RustEvaluationProcess(nativePath(),{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt!;
    const decoded=inspectRuntimePublication(wire.payload as EvaluationPayload);
    if(decoded.status!=="decoded")throw Error(decoded.status);
    const census=(receipt:typeof journal)=>nativeRuntimePublicationCensus(compiled.doc!,prepared,decoded.result,undefined,true,receipt);
    expect(census(journal).status).toBe("static-census");
    expect([...decoded.result.computedScalarBindings?.values()??[]]).toMatchObject([{status:"ok",value:{kind:"number",value:15}},{status:"ok",value:{kind:"number",value:15}}]);
    const forged=structuredClone(journal);
    const child=forged.events.filter(event=>event.kind==="loopEnter"&&event.ancestorOccurrencePath.length===1);
    expect(child).toHaveLength(3);
    const commits=forged.events.flatMap(event=>event.kind==="scalarCarryCommit"&&event.ordinal===1&&child.some(row=>row.invocationId===event.invocationId)?[event]:[]);
    expect(commits).toHaveLength(3);
    commits[1]!.values[0]!.evaluation=commits[0]!.values[0]!.evaluation;
    expect(parseNativeScheduleReceipt(forged)).toBeDefined();
    expect(census(forged).status).not.toBe("static-census");
  }finally{process.dispose();}
});

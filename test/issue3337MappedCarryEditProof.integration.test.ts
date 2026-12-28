import {expect,inject,it,describe} from "vitest";
import {geometryValueOccurrenceKey,planCoordinateOffsetConversion,verifyGeometryConstConversionSemantics,type ScalarEvaluation} from "@nuinuicad/nui-language";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {RustEvaluationProcess} from "../src/node/rustEvaluationProcess";
import {needsNativeScheduleReceipt,verifiedNativeScheduleForPayload,verifyNativeEvaluationPayload} from "../src/node/nativeRuntimePublication";
import {inspectRuntimePublication} from "../src/geometry/runtimePublicationEvidence";
import {nativeFrameLedger} from "../src/geometry/nativeFrameLedger";
import {nativeGeometryCollectionCaptures} from "../src/geometry/nativeGeometryCollectionCaptures";
import {nativeGeometryValueCensus} from "../src/geometry/nativeGeometryValueCensus";
import {nativeRuntimePublicationCensus} from "../src/geometry/runtimePublicationCensus";
import {proveGeometryConstConversion} from "../src/geometry/geometryConstConversionProof";
import {proveCoordinateOffsetConversion} from "../src/geometry/coordinateOffsetConversionProof";
import {parseNativeScheduleReceipt,type NativeScheduleReceipt} from "../src/node/nativeScheduleReceipt";

type Direction="to-const"|"to-drawable";
type ShapeOptions={same?:boolean;selected?:0|1;poison?:boolean;badIndex?:boolean;instances?:boolean};
const dynamicModule=["module Probe(){","point P=coordinate(x:21,y:22)","export {P}","}","const instance I=Probe()","point Reader=from(source:I.P)"];
const body=(generations:number,options:ShapeOptions={})=>{
  const n=options.instances?"N+":"";
  const x=options.same?3:7,y=options.same?4:8;
  return [`line A=segment(start:(${n}3,4),end:(${n}5,4))`,`line B=segment(start:(${n}${x},${y}),end:(${n}${x+2},${y}))`,
    ...(options.poison?["const Bad:path=segment(start:(1/0,8),end:(9,8))"]:[]),
    `const Base:path[]=[A,B${options.poison?",Bad":""}]`,
    `for i in range(min:0,max:${Math.max(0,generations-1)},step:1) carry Q:path[]=Base {`,
    ...(generations?["const Mapped:path[]=for item in Q {item}","next Q=Mapped"]:["next Q=Base"]),"}",
    `const K:number=${options.badIndex?8:options.selected??1}`,
    `line Result=segment(start:Q[${options.selected===undefined?0:"K"}]#start,end:Q[K]#end)`];
};
const fixture=(generations:number,direction:Direction,dynamic=false,options:ShapeOptions={})=>[
  "nui 1",...(dynamic?dynamicModule:[]),
  ...(options.instances?["module T(N:number){",...body(generations,options),"export {Result}","}","instance One=T(N:0)","instance Two=T(N:100)"]:body(generations,options)),
  "point Anchor=coordinate(x:10,y:20)",
  direction==="to-const"?"point Subject=coordinate(x:Anchor#x+3,y:Anchor#y+4)":"const Subject:point=coordinate(x:Anchor#x+3,y:Anchor#y+4)",
  "point Check=offset(from:Subject,dx:1,dy:2)"
].join("\n");
const nativeProcess=()=>new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:needsNativeScheduleReceipt});
const compile=(source:string)=>{
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("missing canonical document");
  const snapshot={normalizedSource:source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex,purpose:"canvas-authoring"});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {compiled,snapshot,prepared,caret:source.indexOf("Subject")};
};
const observe=async(process:RustEvaluationProcess,source:string)=>{
  const {compiled,snapshot,prepared,caret}=compile(source);
  const payload=await process.request(prepared.input),journal=verifiedNativeScheduleForPayload(process,prepared.input,payload),decoded=inspectRuntimePublication(payload);
  if(!journal||decoded.status!=="decoded")throw Error("missing actual native custody");
  expect(journal.status).toBe("complete");
  const ledger=nativeFrameLedger(prepared.input,journal,compiled.bindingVersions,undefined,decoded.result);
  if(!ledger)throw Error("missing native frame ledger");
  const bindingIds=new Set(compiled.bindingAnalysis?.catalog.bindings.filter(binding=>binding.name==="K").map(binding=>binding.id));
  // Fixtures have a single known authored K (index 1 except explicit
  // selected controls), not a value inferred from the evaluated geometry.
  const expectedIndex=Number(source.match(/const K:number=(\d+)/)?.[1]??1);
  const env={lookupBinding:(id:string):ScalarEvaluation=>bindingIds.has(id)?{status:"ok",type:{kind:"number"},value:{kind:"number",value:expectedIndex}}:
    {status:"error",type:null,issueCode:"evaluation-binding-unavailable"}};
  return {compiled,snapshot,prepared,caret,payload,journal,decoded:decoded.result,ledger,env};
};
const expectGeometry=(observation:Awaited<ReturnType<typeof observe>>,direction:Direction,dynamic=false,options:ShapeOptions={})=>{
  const {decoded,compiled}=observation;
  expect(decoded.errors).toEqual([]);expect(decoded.geometryValueErrors??[]).toEqual([]);
  const rows=[...decoded.computedGeometry.values()];
  const subject=rows.find(g=>g.name==="Subject");
  if(direction==="to-const")expect(subject).toMatchObject({x:13,y:24});
  else{
    expect(subject).toBeUndefined();
    const statement=compiled.statements.findIndex(s=>s.kind==="typedDeclaration"&&s.name==="Subject");
    const id=compiled.statementMap.statementIdByStatementIndex?.get(statement);
    const value=[...decoded.computedGeometryValues?.values()??[]].find(entry=>entry.occurrence.sourceStatementId===id);
    expect(value?.value).toMatchObject({kind:"point",x:13,y:24});
  }
  expect(rows.find(g=>g.name==="Check")).toMatchObject({x:14,y:26});
  if(dynamic)expect(rows.find(g=>g.name==="Reader")).toMatchObject({x:21,y:22});
  const result=rows.filter(row=>row.name==="Result");
  const selected=options.selected,x=options.same?3:7,y=options.same?4:8;
  const start=selected===1?[x,y]:[3,4],end=selected===0?[5,4]:[x+2,y];
  const offsets=options.instances?[0,100]:[0];
  expect(result).toHaveLength(offsets.length);
  for(const [i,n] of offsets.entries())expect(result[i]).toMatchObject({start:{x:start[0]!+n,y:start[1]},end:{x:end[0]!+n,y:end[1]}});
};
const transports=(process:RustEvaluationProcess)=>({
  evaluate:(input:Parameters<RustEvaluationProcess["request"]>[0])=>process.request(input),
  schedule:(input:Parameters<typeof verifiedNativeScheduleForPayload>[1],payload:Parameters<typeof verifiedNativeScheduleForPayload>[2])=>verifiedNativeScheduleForPayload(process,input,payload),
  custody:(input:Parameters<typeof verifyNativeEvaluationPayload>[1],payload:Parameters<typeof verifyNativeEvaluationPayload>[2])=>verifyNativeEvaluationPayload(process,input,payload)
});
describe("#3337 exact selected mapped carry edit proof",()=>{
  for(const generations of [0,1,2,3])for(const direction of ["to-const","to-drawable"] as const)
    it(`actual const conversion generations=${generations} ${direction}`,async()=>{
      const process=nativeProcess();
      try{
        const source=fixture(generations,direction),before=await observe(process,source);
        expectGeometry(before,direction);
        const {prepared,compiled,decoded,journal,ledger,env}=before;
        expect(nativeRuntimePublicationCensus(compiled,prepared,decoded,"canvas-authoring",true,journal).status).toBe("static-census");
        const captures=nativeGeometryCollectionCaptures(prepared.input,journal,ledger,env);
        if(captures.status!=="matched")throw Error("captured source mismatch");
        expect(captures.demanded.size).toBe(generations*2);
        const mappedEvents=journal.events.filter(event=>event.kind==="geometryValue"&&event.occurrence.mappedMemberIndex!==undefined);
        expect(new Set(mappedEvents.map(event=>"occurrence" in event&&geometryValueOccurrenceKey(event.occurrence)))).toEqual(new Set(captures.demanded.keys()));
        for(const target of captures.demanded.values()){
          expect(target.occurrence.runtimeGeneration).toBeGreaterThanOrEqual(0);
          expect(target.occurrence.runtimeGeneration).toBeLessThan(generations);
          expect(target.occurrence.mappedMemberIndex).toBeLessThan(2);
          if((target.occurrence.runtimeGeneration??0)>0){
            expect(target.source).toMatchObject({kind:"geometryValue",occurrence:{mappedMemberIndex:target.occurrence.mappedMemberIndex,runtimeGeneration:target.occurrence.runtimeGeneration!-1}});
          }
        }
        const candidate=verifyGeometryConstConversionSemantics(before.snapshot,compiled,before.caret,direction);
        if(candidate.status!=="candidate")throw Error(JSON.stringify(candidate));
        const transport=transports(process);
        expect(await proveGeometryConstConversion(candidate.change,transport.evaluate,()=>true,transport.custody,transport.schedule)).toEqual({status:"proven"});
        expectGeometry(await observe(process,candidate.change.proposedSource),direction==="to-const"?"to-drawable":"to-const");
      }finally{process.dispose();}
    });
  for(const dynamic of [false,true])for(const generations of [1,2])
    it(`actual offset and inverse dynamic=${dynamic} generations=${generations}`,async()=>{
      const process=nativeProcess();
      try{
        const before=await observe(process,fixture(generations,"to-const",dynamic));
        const candidate=planCoordinateOffsetConversion(before.snapshot,before.compiled,before.caret,before.caret,"to-offset");
        if(candidate.status!=="planned")throw Error(JSON.stringify(candidate));
        const transport=transports(process);
        expect(await proveCoordinateOffsetConversion(candidate.plan,transport.evaluate,()=>true,transport.schedule)).toBe("proven");
        const after=await observe(process,candidate.plan.candidate.spans.sourceMap.source);
        expectGeometry(after,"to-const",dynamic);
        const inverse=planCoordinateOffsetConversion(after.snapshot,after.compiled,after.caret,after.caret,"to-coordinate");
        if(inverse.status!=="planned")throw Error(JSON.stringify(inverse));
        expect(await proveCoordinateOffsetConversion(inverse.plan,transport.evaluate,()=>true,transport.schedule)).toBe("proven");
        expectGeometry(await observe(process,inverse.plan.candidate.spans.sourceMap.source),"to-const",dynamic);
      }finally{process.dispose();}
    });
  for(const selected of [0,1] as const)for(const poison of [false,true])it(`only selected member of identical geometry, ordinal ${selected}, unused poison=${poison}`,async()=>{
    const process=nativeProcess();
    try{
      const observation=await observe(process,fixture(3,"to-const",false,{same:true,selected,poison}));
      expectGeometry(observation,"to-const",false,{same:true,selected});
      const {prepared,journal,ledger,env,decoded,compiled}=observation;
      const captures=nativeGeometryCollectionCaptures(prepared.input,journal,ledger,env);
      if(captures.status!=="matched")throw Error("missing independent map capture");
      expect(captures.demanded.size).toBe(3);
      const actualOrigin=compiled.document.elements.find(e=>e.name===(selected===0?"A":"B"))!.id;
      for(const target of captures.demanded.values()){
        expect(target.occurrence.mappedMemberIndex).toBe(selected);
        if(target.occurrence.runtimeGeneration===0)expect(target.source).toMatchObject({kind:"drawable",elementId:actualOrigin});
      }
      // The healthy control proves editing. An absent lazy poison member
      // remains unselected even when the pre-existing broader diagnostic
      // census cannot prove the edit; do not widen that unrelated contract.
      if(!poison)expect(nativeRuntimePublicationCensus(compiled,prepared,decoded,"canvas-authoring",true,journal).status).toBe("static-census");
      const mappedEvents=journal.events.filter(e=>e.kind==="geometryValue"&&e.occurrence.mappedMemberIndex!==undefined);
      expect(mappedEvents.every(e=>"occurrence" in e&&e.occurrence.mappedMemberIndex===selected)).toBe(true);
    }finally{process.dispose();}
  });
  it("invalid selected ordinal remains a diagnostic, not a selected member",async()=>{
    const process=nativeProcess();
    try{
      const source=fixture(2,"to-const",false,{badIndex:true}),before=await observe(process,source);
      expect(before.decoded.errors.length).toBeGreaterThan(0);
      expect([...before.decoded.computedGeometry.values()].some(g=>g.name==="Result")).toBe(false);
      const captures=nativeGeometryCollectionCaptures(before.prepared.input,before.journal,before.ledger,before.env);
      if(captures.status==="matched")expect([...captures.demanded.values()].some(member=>member.occurrence.mappedMemberIndex===8)).toBe(false);
      const candidate=verifyGeometryConstConversionSemantics(before.snapshot,before.compiled,before.caret,"to-const");
      if(candidate.status==="candidate"){
        // A separate healthy edit can preserve an unrelated error. The
        // invalid member must never become normal geometry in either source.
        const after=await observe(process,candidate.change.proposedSource);
        expect(after.decoded.errors.map(error=>error.elementName)).toEqual(before.decoded.errors.map(error=>error.elementName));
        expect([...after.decoded.computedGeometry.values()].some(g=>g.name==="Result")).toBe(false);
      }
    }finally{process.dispose();}
  });
});

it("#3337 native receipt rejects forged selected dependency and program evidence",async()=>{
  const process=nativeProcess();
  try{
    const before=await observe(process,fixture(2,"to-const",false,{same:true,selected:1}));
    const {prepared,journal,ledger,env,decoded,compiled}=before;
    const captures=nativeGeometryCollectionCaptures(prepared.input,journal,ledger,env);
    if(captures.status!=="matched")throw Error("missing canonical captured map proof");
    const proof=(receipt:NativeScheduleReceipt,input=prepared.input)=>nativeGeometryValueCensus(input,receipt,ledger,new Set(),[],env,new Set(),new Map());
    expect(proof(journal).status).toBe("matched");
    expect(nativeRuntimePublicationCensus(compiled,prepared,decoded,"canvas-authoring",true,journal).status).toBe("static-census");
    const prior=journal.events.findIndex(e=>e.kind==="geometryValue"&&e.occurrence.runtimeGeneration===0&&e.occurrence.mappedMemberIndex===1);
    const terminal=journal.events.findIndex(e=>e.kind==="geometryValue"&&e.occurrence.runtimeGeneration===1&&e.occurrence.mappedMemberIndex===1);
    expect(prior).toBeGreaterThanOrEqual(0);expect(terminal).toBeGreaterThan(prior);
    const reject=(forged:NativeScheduleReceipt)=>{
      expect(parseNativeScheduleReceipt(forged)).toBeDefined();
      expect(proof(forged).status).not.toBe("matched");
    };
    const missing=structuredClone(journal);
    missing.events.splice(prior,1);reject(missing);
    const reordered=structuredClone(journal);
    [reordered.events[prior],reordered.events[terminal]]=[reordered.events[terminal]!,reordered.events[prior]!];
    reject(reordered);
    for(const patch of [{runtimeGeneration:8},{mappedMemberIndex:0},{sourceStatementId:"foreign-source"},{instancePath:["unrelated-instance"]}]){
      const forged=structuredClone(journal);
      const event=forged.events[prior];
      if(event?.kind!=="geometryValue")throw Error("expected actual prior value");
      event.occurrence={...event.occurrence,...patch};reject(forged);
    }
    const extra=structuredClone(journal);
    const unexpected=structuredClone(extra.events[prior]);
    if(unexpected?.kind!=="geometryValue")throw Error("expected actual prior value");
    unexpected.occurrence={...unexpected.occurrence,mappedMemberIndex:0};
    extra.events.splice(prior,0,unexpected);reject(extra);

    for(const patch of ["same-size-source","generation"] as const){
      const forged=structuredClone(journal),capture=forged.events.find(e=>e.kind==="typedCarry"&&e.carryType==="geometryCollection"&&e.phase==="commit");
      if(capture?.kind!=="typedCarry")throw Error("missing captured generation");
      const node=capture.values[0]!.node as {kind:string;runtimeGeneration:number;source:{kind:string;members:unknown[]}};
      expect(node.kind).toBe("geometryValueMap");expect(node.source.kind).toBe("leaf");
      if(patch==="same-size-source")node.source.members[1]=structuredClone(node.source.members[0]);
      else node.runtimeGeneration=99;
      expect(parseNativeScheduleReceipt(forged)).toBeDefined();
      expect(nativeGeometryCollectionCaptures(prepared.input,forged,ledger,env).status).toBe("mismatch");
      expect(proof(forged).status).not.toBe("matched");
    }
    // The runtime occurrence key cannot silently adopt a different
    // independently supplied construction program.
    const target=[...captures.demanded.values()].find(m=>m.occurrence.runtimeGeneration===1)!;
    const forgedProgram=structuredClone(prepared.input);
    forgedProgram.geometryValueProgram=[...forgedProgram.geometryValueProgram??[],{
      sourceStatementId:target.occurrence.sourceStatementId,sourceStatementIndex:-1,declaredInterfaceType:target.declaredInterfaceType,
      occurrence:target.occurrence,executionPosition:target.executionPosition,lazy:true,
      construction:{kind:"none"}
    }];
    expect(proof(journal,forgedProgram).status).toBe("mismatch");
    const forgedTarget=structuredClone(prepared.input);
    const consumer=forgedTarget.geometryInputTargets?.find(row=>row.parameters.some(p=>!Array.isArray(p.target)&&"kind" in p.target&&p.target.kind==="collectionIndex"));
    if(!consumer)throw Error("missing compiler-selected consumer");
    const alternative={...target,program:{kind:"none" as const}};
    consumer.parameters.push({parameterKey:"foreign-duplicate",target:alternative});
    expect(nativeGeometryCollectionCaptures(forgedTarget,journal,ledger,env).status).toBe("mismatch");
  }finally{process.dispose();}
});

it("#3337 stale formal request cannot publish source conversion",async()=>{
  const process=nativeProcess();try{
    const before=await observe(process,fixture(2,"to-const"));
    const candidate=verifyGeometryConstConversionSemantics(before.snapshot,before.compiled,before.caret,"to-const");
    if(candidate.status!=="candidate")throw Error("missing candidate");
    let requests=0;
    const transport=transports(process);
    await expect(proveGeometryConstConversion(candidate.change,input=>{requests++;return transport.evaluate(input);},
      ()=>false,transport.custody,transport.schedule)).resolves.toMatchObject({status:"rejected",reason:"stale"});
    expect(requests).toBe(0);
  }finally{process.dispose();}
});

it("#3337 two actual Module instances retain distinct selected generations of one authored map",async()=>{
  const process=nativeProcess();
  try{
    const before=await observe(process,fixture(2,"to-const",false,{instances:true}));
    expectGeometry(before,"to-const",false,{instances:true});
    const {prepared,journal,ledger,env,decoded,compiled}=before;
    const captures=nativeGeometryCollectionCaptures(prepared.input,journal,ledger,env);
    if(captures.status!=="matched")throw Error("missing exact concrete instance selection");
    const targets=[...captures.demanded.values()];
    expect(targets).toHaveLength(8);
    expect(new Set(targets.map(target=>target.occurrence.sourceStatementId)).size).toBe(1);
    const paths=[...new Set(targets.map(target=>JSON.stringify(target.occurrence.instancePath)))];
    expect(paths).toHaveLength(2);
    for(const path of paths){
      const selected=targets.filter(target=>JSON.stringify(target.occurrence.instancePath)===path);
      expect(selected.map(target=>[target.occurrence.runtimeGeneration,target.occurrence.mappedMemberIndex]).sort()).toEqual([[0,0],[0,1],[1,0],[1,1]]);
      for(const member of selected.filter(target=>target.occurrence.runtimeGeneration===1))
        expect(member.source).toMatchObject({kind:"geometryValue",occurrence:{instancePath:member.occurrence.instancePath,runtimeGeneration:0,mappedMemberIndex:member.occurrence.mappedMemberIndex}});
    }
    expect(nativeRuntimePublicationCensus(compiled,prepared,decoded,"canvas-authoring",true,journal).status).toBe("static-census");
    const candidate=verifyGeometryConstConversionSemantics(before.snapshot,compiled,before.caret,"to-const");
    if(candidate.status!=="candidate")throw Error(JSON.stringify(candidate));
    const transport=transports(process);
    expect(await proveGeometryConstConversion(candidate.change,transport.evaluate,()=>true,transport.custody,transport.schedule)).toEqual({status:"proven"});
    expectGeometry(await observe(process,candidate.change.proposedSource),"to-drawable",false,{instances:true});
  }finally{process.dispose();}
});

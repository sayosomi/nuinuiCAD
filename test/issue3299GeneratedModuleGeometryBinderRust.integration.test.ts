import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {RustEvaluationProcess} from "../src/node/rustEvaluationProcess";
import {inspectRuntimePublication} from "../src/geometry/runtimePublicationEvidence";
import {nativeFrameLedger} from "../src/geometry/nativeFrameLedger";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,isRustEligibleFixture,optionsFor} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
let binary:string;
beforeAll(()=>{
  binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());

const base=["point Base=coordinate(x:X+3,y:0)","point Other=coordinate(x:X+1000,y:0)"];
const caller=["for i in range(min:1,max:2,step:1){","instance A=M(X:i)","}"];
const source=(body:readonly string[],calls=caller)=>["nui 1","module M(X:number){",...body,"}",...calls].join("\n");
const evaluate=async (text:string)=>{
  const fixture=fixtureFromSource(text,true,true);
  expect(fixture.compiled?.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const options=optionsFor(fixture);
  return [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)];
};
const rowsFor=(out:Awaited<ReturnType<typeof evaluate>>[number],name:string)=>{
  return out.computedGeometry.filter(p=>p.name?.endsWith(name)).map(point=>{
    const row=out.forGroupGeneratedRows?.find(r=>r.generatedElementId===point.elementId);
    return {point:point.kind==="point"?[point.x,point.y]:null,path:row?.occurrencePath.map(step=>step.iterationIndex),id:point.elementId};
  });
};
it.each([
  {name:"audited singleton drawable collection binder",body:[...base,"const Items:point[]=[Base]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"],expected:[[4,1],[5,2]],paths:[[0,0],[1,0]]},
  {name:"two drawable collection members",body:[...base,"const Items:point[]=[Base,Other]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"],expected:[[4,1],[1001,1],[5,2],[1002,2]],paths:[[0,0],[0,1],[1,0],[1,1]]},
  {name:"audited one-turn drawable carry",body:[...base,"for j in range(min:1,max:1,step:1) carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}"],expected:[[4,1],[5,2]],paths:[[0,0],[1,0]]},
  {name:"two-turn drawable carry and next",body:[...base,"for j in range(min:1,max:2,step:1) carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}","point Final=from(source:cur)"],expected:[[4,1],[1001,1],[5,2],[1002,2]],paths:[[0,0],[0,1],[1,0],[1,1]],final:[[1001,0],[1002,0]]},
  {name:"zero-turn carry preserves seed",body:[...base,"const Empty:number[]=[]","for j in Empty carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}","point Final=from(source:cur)"],expected:[],paths:[],final:[[4,0],[5,0]]},
  {name:"coordinate literal binder control",body:["const Items:point[]=[(X+3,0),(X+1000,0)]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"],expected:[[4,1],[1001,1],[5,2],[1002,2]],paths:[[0,0],[0,1],[1,0],[1,1]]},
])("$name captures actual frame geometry",async({body,expected,paths,final})=>{
  const [ts,native]=await evaluate(source(body));
  for(const out of [ts,native]){
    expect(out.errors).toEqual([]);
    const observed=rowsFor(out,"Follow");
    expect(observed.map(r=>r.point)).toEqual(expected);
    expect(observed.map(r=>r.path)).toEqual(paths);
    expect(new Set(observed.map(r=>r.id)).size).toBe(observed.length);
    if(final)expect(rowsFor(out,"Final").map(r=>r.point)).toEqual(final);
  }
  expect(rowsFor(native,"Follow")).toEqual(rowsFor(ts,"Follow"));
  if(final)expect(rowsFor(native,"Final")).toEqual(rowsFor(ts,"Final"));
});

const lineBase=["line Base=segment(start:(X+3,0),end:(X+3,10+X))","line Other=segment(start:(X+1000,0),end:(X+1000,20+X))"];
const constBase=["const Base:point=coordinate(x:X+3,y:0)","const Other:point=coordinate(x:X+1000,y:0)"];
it.each([
  {name:"line collection",body:[...lineBase,"const Items:line[]=[Base,Other]","for j in Items{","point Follow=coordinate(x:j#length,y:X)","}"],expected:[[11,1],[21,1],[12,2],[22,2]]},
  {name:"path collection",body:[...lineBase,"const Items:path[]=[Base,Other]","for j in Items{","point Follow=coordinate(x:j#length,y:X)","}"],expected:[[11,1],[21,1],[12,2],[22,2]]},
  {name:"line carry",body:[...lineBase,"for j in range(min:1,max:2,step:1) carry cur:line=Base{","point Follow=coordinate(x:cur#start#x,y:cur#length)","next cur=Other","}"],expected:[[4,11],[1001,21],[5,12],[1002,22]]},
  {name:"path carry",body:[...lineBase,"for j in range(min:1,max:2,step:1) carry cur:path=Base{","point Follow=coordinate(x:cur#start#x,y:cur#length)","next cur=Other","}"],expected:[[4,11],[1001,21],[5,12],[1002,22]]},
  {name:"drawable endpoint carry",body:[...lineBase,"for j in range(min:1,max:2,step:1) carry cur:point=Base#start{","point Follow=coordinate(x:cur#x,y:cur#y)","next cur=Other#end","}"],expected:[[4,0],[1001,21],[5,0],[1002,22]]},
  {name:"const geometry collection",body:[...constBase,"const Items:point[]=[Base,Other]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"],expected:[[4,1],[1001,1],[5,2],[1002,2]]},
  {name:"drawable collection carry snapshot selected in next",body:[...base,"const Seed:point[]=[Base]","const Next:point[]=[Other]","for j in range(min:1,max:2,step:1) carry cur:point[]=Seed{","point Follow=coordinate(x:cur[0]#x,y:X)","next cur=Next","}"],expected:[[4,1],[1001,1],[5,2],[1002,2]]},
  {name:"explicit indexed geometry carry keeps selected earlier ordinal",body:["for n in range(min:0,max:1,step:1){","point Anchor=coordinate(x:X*100+n,y:0)","}","for j in range(min:1,max:2,step:1) carry cur:point=Anchor[1]{","point Follow=coordinate(x:cur#x,y:X)","next cur=Anchor[0]","}"],expected:[[101,1],[100,1],[201,2],[200,2]]},
  {name:"next captures current local drawable, not future same template",body:[...base,"for j in range(min:1,max:2,step:1) carry cur:point=Base{","point Fresh=coordinate(x:X*100+j,y:0)","point Follow=coordinate(x:cur#x,y:X)","next cur=Fresh","}"],expected:[[4,1],[101,1],[5,2],[201,2]]},
])("$name preserves typed property and original identity",async({body,expected})=>{
  const [ts,native]=await evaluate(source(body));
  for(const out of [ts,native]){
    expect(out.errors).toEqual([]);
    const observed=rowsFor(out,"Follow");
    expect(observed.map(r=>r.point)).toEqual(expected);
    expect(observed.map(r=>r.path)).toEqual([[0,0],[0,1],[1,0],[1,1]]);
  }
  expect(rowsFor(native,"Follow")).toEqual(rowsFor(ts,"Follow"));
});

const binder=[...base,"const Items:point[]=[Base,Other]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"];
it("ordinary separate static Module declarations remain independent",async()=>{
  const [ts,native]=await evaluate(source(binder,["instance A=M(X:1)","instance B=M(X:2)"]));
  for(const out of [ts,native]){
    expect(out.errors).toEqual([]);
    expect(rowsFor(out,"Follow").map(r=>r.point)).toEqual([[4,1],[1001,1],[5,2],[1002,2]]);
    expect(rowsFor(out,"Follow").map(r=>r.path)).toEqual([[0],[1],[0],[1]]);
  }
  expect(rowsFor(native,"Follow")).toEqual(rowsFor(ts,"Follow"));
});

it("nested Module and two distinct ancestor ordinals retain their actual physical owners",async()=>{
  const text=["nui 1","module M(X:number){",...binder,"}","module Outer(X:number){","instance Inner=M(X:X)","}",
    "for i in range(min:0,max:1,step:1){","for k in range(min:0,max:1,step:1){","instance A=Outer(X:i*10+k+1)","}","}"].join("\n");
  const [ts,native]=await evaluate(text);
  const values=[1,2,11,12];
  for(const out of [ts,native]){
    expect(out.errors).toEqual([]);
    expect(rowsFor(out,"Follow").map(r=>r.point)).toEqual(values.flatMap(x=>[[x+3,x],[x+1000,x]]));
    expect(rowsFor(out,"Follow").map(r=>r.path)).toEqual([0,1].flatMap(i=>[0,1].flatMap(k=>[0,1].map(j=>[i,k,j]))));
  }
  expect(rowsFor(native,"Follow")).toEqual(rowsFor(ts,"Follow"));
});

it.each(["root","example","namespace","saved"] as const)("preserves $scope ownership of generated geometry inputs",async scope=>{
  const expected=scope==="root"?[[6,3],[1003,3]]:scope==="namespace"?[[4,1],[1001,1],[5,2],[1002,2],[24,21],[1021,21],[25,22],[1022,22]]:[[4,1],[1001,1],[5,2],[1002,2]];
  let outputs:Awaited<ReturnType<typeof evaluate>>;
  if(scope==="saved"){
    const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3299/root.nui"),sourceRevision:1,normalizedSource:["nui 1",'import "./provider.nui" as p',...caller.map(row=>row.replace("A=M(","A=p::M("))].join("\n")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3299/provider.nui"),
        savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1","export module M(X:number){",...binder,"}"].join("\n")}})}});
    const artifact=graph.nodes.get(root.documentId)!.artifact;
    const compiled=compileDslDocument(root.normalizedSource,{preparsed:artifact.parsed,sourceRevision:1,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const options=buildEvaluationOptions({compiledDocument:compiled});
    const prepared=prepareRustEvaluation(compiled.document.elements,options);
    expect(prepared.rustEligible).toBe(true);
    outputs=[evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
  } else {
    const text=scope==="root"?["nui 1","const X:number=3",...binder].join("\n"):source(binder,scope==="example"?["example {",...caller,"}"]:
      ["namespace First {",...caller,"}","namespace Second {",...caller.map(row=>row.replace("X:i)","X:i+20)")),"}"]);
    outputs=await evaluate(text);
  }
  for(const out of outputs){
    expect(out.errors).toEqual([]);
    expect(rowsFor(out,"Follow").map(r=>r.point)).toEqual(expected);
  }
  expect(rowsFor(outputs[0],"Follow")).toEqual(rowsFor(outputs[1],"Follow"));
});

it("declaration forward within dependencies resolves the actual already-computed owner",async()=>{
  const [ts,native]=await evaluate(source(["const Items:point[]=[Base,Other]",...base,...binder.slice(base.length+1)]));
  for(const out of [ts,native]){
    expect(out.errors).toEqual([]);
    expect(rowsFor(out,"Follow").map(r=>r.point)).toEqual([[4,1],[1001,1],[5,2],[1002,2]]);
  }
  expect(rowsFor(native,"Follow")).toEqual(rowsFor(ts,"Follow"));
});

it.each([
  {name:"unavailable forward collection",body:[...binder.slice(base.length),...base],errors:4,onlySecond:false},
  {name:"unavailable forward carry",body:["for j in range(min:1,max:2,step:1) carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}",...base],errors:8,onlySecond:false},
  {name:"invalid drawable in one instance",body:["point Base=coordinate(x:3/(2-X),y:0)","const Items:point[]=[Base]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"],errors:2,onlySecond:true},
  {name:"invalid carry seed in one instance",body:["point Base=coordinate(x:3/(2-X),y:0)","for j in range(min:1,max:1,step:1) carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=cur","}"],errors:3,onlySecond:true},
  {name:"indexed out-of-bounds in one concrete invocation",body:["for n in range(min:0,max:1,step:1){","point Anchor=coordinate(x:X*100+n,y:0)","}","for j in range(min:1,max:1,step:1) carry cur:point=Anchor[X]{","point Follow=coordinate(x:cur#x,y:X)","next cur=cur","}"],errors:2,onlySecond:true}
])("$name cannot borrow another occurrence",async({body,errors,onlySecond})=>{
  const [ts,native]=await evaluate(source(body));
  const failedPaths=(out:typeof ts)=>out.errors.map(error=>({
    missing:error.missingDependencyId,path:out.forGroupGeneratedRows?.find(row=>row.generatedElementId===error.elementId)?.occurrencePath.map(step=>step.iterationIndex)
  }));
  for(const out of [ts,native]){
    expect(out.errors).toHaveLength(errors);
    expect(rowsFor(out,"Follow")).toEqual([]);
    const paths=failedPaths(out);
    if(onlySecond)expect(paths.filter(row=>row.path).every(row=>row.path?.[0]===1)).toBe(true);
  }
  expect(failedPaths(native)).toEqual(failedPaths(ts));
});

it("source compiler preserves undefined cross-loop geometry rejection",()=>{
  const text=source(["point Base=coordinate(x:Follow#x,y:0)","const Items:point[]=[Base]","for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"]);
  expect(()=>fixtureFromSource(text,true,true)).toThrow(/module-geometry-property-reference/);
});
it.each([
  {name:"self",statements:["point Base=coordinate(x:Base#x,y:0)","const Items:point[]=[Base]"]},
  {name:"two drawables",statements:["point Base=coordinate(x:Other#x,y:0)","point Other=coordinate(x:Base#x,y:0)","const Items:point[]=[Base,Other]"]}
])("$name dependency cycle is still rejected",({statements})=>{
  expect(()=>fixtureFromSource(source([...statements,"for j in Items{","point Follow=coordinate(x:j#x,y:X)","}"]),true,true)).toThrow(/dependency-cycle/);
});

it.each(["binder","carry","zero"] as const)("native $name receipt captures the exact current frame owner",async role=>{
  const body=role==="binder"?binder:role==="carry"?[...base,"for j in range(min:1,max:2,step:1) carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}"]:
    [...base,"const Empty:number[]=[]","for j in Empty carry cur:point=Base{","point Follow=coordinate(x:cur#x,y:X)","next cur=Other","}","point Final=from(source:cur)"];
  const fixture=fixtureFromSource(source(body),true,true);
  const prepared=prepareRustEvaluation(fixture.elements,optionsFor(fixture));
  const native=new RustEvaluationProcess(binary,{scheduleReceipt:true});
  try{
    const wire=await native.requestWithWireReceipt(prepared.input,{});
    const receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    expect(wire.payload.errors).toEqual([]);
    if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(receipt.status).toBe("complete");
    expect(nativeFrameLedger(prepared.input,receipt,fixture.compiled!.doc.bindingVersions,undefined,decoded.result)).toBeDefined();
    const byName=(name:string)=>rowsFor(wire.payload,name).map(row=>row.id);
    const bases=byName("Base"),others=byName("Other");
    expect(bases).toHaveLength(2);
    expect(others).toHaveLength(2);
    if(role==="binder"){
      const entered=receipt.events.filter(event=>event.kind==="loopEnter"&&event.source.kind==="collection");
      expect(entered).toHaveLength(2);
      expect(entered.map(event=>event.kind==="loopEnter"?event.members.map(member=>member.value.kind==="drawable"?member.value.elementId:null):[])).toEqual([[bases[0],others[0]],[bases[1],others[1]]]);
    }else{
      const carried=receipt.events.filter(event=>event.kind==="typedCarry"&&event.carryType==="geometry");
      expect(carried.filter(event=>event.kind==="typedCarry"&&event.phase==="seed").map(event=>event.kind==="typedCarry"?event.values[0]?.target:null)).toEqual(bases.map(statementId=>expect.objectContaining({statementId})));
      const commits=carried.filter(event=>event.kind==="typedCarry"&&event.phase==="commit");
      expect(commits.map(event=>event.kind==="typedCarry"?event.values[0]?.target:null)).toEqual(role==="zero"?[]:others.flatMap(statementId=>[expect.objectContaining({statementId}),expect.objectContaining({statementId})]));
    }
  }finally{native.dispose();}
});

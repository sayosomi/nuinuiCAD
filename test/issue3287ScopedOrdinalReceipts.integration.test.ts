import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {RustEvaluationProcess} from "../src/node/rustEvaluationProcess";
import {nativeFrameLedger} from "../src/geometry/nativeFrameLedger";
import {inspectRuntimePublication} from "../src/geometry/runtimePublicationEvidence";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const compile=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3287/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3287/provider.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  return compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
};
const evaluate=async (body:readonly string[],provider?:readonly string[])=>{
  const compiled=await compile(body,provider);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
};


const caller=(name="M")=>["for i in range(min:1,max:2,step:1){",`instance A=${name}(X:i)`,"}"];
const cases=[
  {name:"singleton then empty", inner:["const Items:number[]=if(n==1){[1]}else{[]}","for j in Items{"],points:[[101,4],[201,4]],errorCount:0},
  {name:"two singletons",inner:["const Items:number[]=if(n==1){[1]}else{[2]}","for j in Items{"],points:[],errorCount:4},
  {name:"empty then singleton",inner:["const Items:number[]=if(n==1){[]}else{[1]}","for j in Items{"],points:[[101,4],[201,4]],errorCount:0},
  {name:"zero",inner:["const Items:number[]=[]","for j in Items{"],points:[],errorCount:0},
  {name:"settled invalid range",inner:["for j in range(min:1,max:2-n,step:1){"],points:[[101,4],[201,4]],errorCount:2},
  {name:"poison is not empty",inner:["const Items:number[]=if(n==1){[1]}else{[1/(2-n)]}","for j in Items{"],points:[],errorCount:6},
  {name:"inactive later invocation",inner:["if(n==1){","for j in range(min:1,max:1,step:1){"],points:[[101,4],[201,4]],errorCount:0,inactive:true},
] as const;
const moduleFor=(inner:readonly string[],role:"direct"|"alias"|"forward"|"property"="direct",inactive=false)=>{
  const anchor="point Anchor=coordinate(x:X*100+j,y:4)";
  const probe=role==="alias"?["const Alias:point=Anchor","point Probe=from(source:Alias)"]:
    [role==="property"?"point Probe=coordinate(x:Anchor#x,y:Anchor#y)":"point Probe=from(source:Anchor)"];
  return ["export module M(X:number){","for n in range(min:1,max:2,step:1){",...inner,
    ...(role==="forward"?[...probe,anchor]:[anchor,...probe]),"}",...(inactive?["}"]:[]),"}","}"];
};
const resultPoints=(out:Awaited<ReturnType<typeof evaluate>>[number])=>out.computedGeometry
  .filter(p=>p.name?.endsWith("Probe")).map(p=>p.kind==="point"?[p.x,p.y]:null);
it.each(cases)("$name settles actual scoped counts",async row=>{
  for(const out of await evaluate([...moduleFor(row.inner,"direct","inactive" in row),...caller()])){
    expect(resultPoints(out)).toEqual(row.points);
    expect(out.errors).toHaveLength(row.errorCount);
    if(row.name==="two singletons")expect(out.errors.every(e=>e.message.includes("evaluation-collection-index-unavailable"))).toBe(true);
  }
});
it.each(["alias","forward","property"] as const)("the original source order and scalar property control: %s",async role=>{
  for(const out of await evaluate([...moduleFor(cases[0].inner,role),...caller()])){
    expect(resultPoints(out)).toEqual(role==="forward"?[]:[[101,4],[201,4]]);
    expect(out.errors).toHaveLength(role==="forward"?2:0);
  }
});
it.each(["nested","saved"] as const)("keeps separate concrete Module owners: %s",async scope=>{
  const provider=moduleFor(cases[0].inner);
  const out=scope==="saved"?await evaluate(['import "./provider.nui" as p',...caller("p::M")],provider):
    await evaluate([...provider,"module Outer(X:number){","instance Inner=M(X:X)","}",...caller("Outer")]);
  for(const engine of out){expect(resultPoints(engine)).toEqual([[101,4],[201,4]]);expect(engine.errors).toEqual([]);}
});
it.each([
  {name:"direct dependent",statement:"point Follow=from(source:Probe)",points:[[101,4],[201,4]]},
  {name:"prepared offset in original frame",statement:"point Follow=offset(from:Probe,dx:j,dy:X)",points:[[102,5],[202,6]]},
  {name:"ordered scalar",statement:"const N:number=Probe#x+j\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[202,2]]},
  {name:"ordered scalar chain",statement:"const N:number=Probe#x+j\nconst K:number=N*2\npoint Follow=coordinate(x:K,y:X)",points:[[204,1],[404,2]]},
  {name:"retired conditional controller",statement:"if(Probe#x>150){\npoint Follow=coordinate(x:j,y:X)\n}",points:[[1,2]]},
  {name:"selected scalar guard",statement:"const N:number=if(j>0){Probe#x+j}else{0}\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[202,2]]},
  {name:"unselected scalar guard",statement:"const N:number=if(j<0){Probe#x+j}else{7}\npoint Follow=coordinate(x:N,y:X)",points:[[7,1],[7,2]]},
  {name:"guard uses exact Module parameter",statement:"const N:number=if(X==1){Probe#x+j}else{8}\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[8,2]]},
  {name:"guard depends on pending predecessor",statement:"const N:number=if(Probe#x>150){j+10}else{X*100}\npoint Follow=coordinate(x:N,y:X)",points:[[100,1],[11,2]]},
  {name:"independent ordinary geometry",statement:"point Follow=coordinate(x:j,y:X)",points:[[1,1],[1,2]]},
])("$name executes in its own actual invocation",async row=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,row.statement);
  for(const engine of await evaluate([...mod,...caller()])){
    expect(engine.errors).toEqual([]);
    expect(engine.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual(row.points);
    expect(resultPoints(engine)).toEqual([[101,4],[201,4]]);
  }
});

it("retirement uses the exact original frame, one actual release and no expansion replay",async ()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    "const N:number=if(X==1){Probe#x+j}else{8}","point Follow=coordinate(x:N,y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{});
    const journal=wire.scheduleReceipt;
    const decoded=inspectRuntimePublication(wire.payload);
    if(!journal||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(journal.status).toBe("complete");
    const ledger=(proof:typeof journal)=>nativeFrameLedger(prepared.input,proof,compiled.bindingVersions,undefined,decoded.result);
    expect(ledger(journal)).toBeDefined();
    const admissions=journal.events.filter(e=>e.kind==="retainedEventAdmit");
    expect(admissions).toHaveLength(4);
    expect(journal.events.filter(e=>e.kind==="retainedEventBegin")).toHaveLength(admissions.length);
    expect(journal.events.filter(e=>e.kind==="retainedEventEnd")).toHaveLength(admissions.length);
    expect(journal.events.filter(e=>e.kind==="loopEnter")).toHaveLength(7);
    const generated=journal.events.filter(e=>e.kind==="generatedRow");
    expect(new Set(generated.map(row=>row.generatedElementId)).size).toBe(generated.length);
    expect(admissions.filter(e=>e.guardSelections.length)).toHaveLength(1);
    const forged={...journal,events:journal.events.map(e=>e.kind==="retainedEventAdmit"&&e.guardSelections.length?{
      ...e,guardSelections:e.guardSelections.map(proof=>({...proof,branch:"else",evaluation:{status:"ok" as const,type:{kind:"boolean" as const},value:{kind:"boolean" as const,value:false}}}))
    }:e)};
    expect(ledger(forged)).toBeUndefined();
  }finally{process.dispose();}
});

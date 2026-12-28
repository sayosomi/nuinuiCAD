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
  {name:"multiple scoped prerequisite waits",statement:"point Anchor2=coordinate(x:X*1000+j,y:5)\npoint Probe2=from(source:Anchor2)\nconst N:number=Probe#x+Probe2#x+j\npoint Follow=coordinate(x:N,y:X)",points:[[1103,1],[2203,2]]},
  {name:"match-some nested guard and multiple reads",statement:"const Opt:number?=j\nconst N:number=match Opt {none=>0 some Item=>if(Item>0){Probe#x+j+Item}else{7}}\npoint Follow=coordinate(x:N,y:X)",points:[[103,1],[203,2]]},
  {name:"ordered scalar chain",statement:"const N:number=Probe#x+j\nconst K:number=N*2\npoint Follow=coordinate(x:K,y:X)",points:[[204,1],[404,2]]},
  {name:"retired conditional controller",statement:"if(Probe#x>150){\npoint Follow=coordinate(x:j,y:X)\n}",points:[[1,2]]},
  {name:"indexed selected pending scalar literal",statement:"const N:number=Probe[0]#x+j\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[202,2]]},
  {name:"indexed selected pending scalar dynamic",statement:"const N:number=Probe[j-1]#x+j\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[202,2]]},
  {name:"indexed selected pending drawable",statement:"point Follow=coordinate(x:Probe[j-1]#x+j,y:X)",points:[[102,1],[202,2]]},
  {name:"indexed selected pending conditional",statement:"if(Probe[0]#x>150){\npoint Follow=coordinate(x:j,y:X)\n}",points:[[1,2]]},
  {name:"indexed selected pending nested frames",statement:"for k in range(min:1,max:2,step:1){\nconst N:number=Probe[k-k]#x+j+k\npoint Follow=coordinate(x:N,y:X)\n}",points:[[103,1],[104,1],[203,2],[204,2]]},
  {name:"indexed selected pending guarded branch",statement:"const N:number=if(X==1){Probe[j-1]#x+j}else{8}\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[8,2]]},
  {name:"selected pending controller with another pending branch",statement:"point Anchor2=coordinate(x:X*1000+j,y:5)\npoint Probe2=from(source:Anchor2)\nconst N:number=if(Probe#x>150){Probe2#x+j}else{7}\npoint Follow=coordinate(x:N,y:X)",points:[[7,1],[2002,2]]},
  {name:"selected ready generated geometry guard",statement:"const N:number=if(Anchor#x>150){Probe#x+j}else{7}\npoint Follow=coordinate(x:N,y:X)",points:[[7,1],[202,2]]},
  {name:"selected prepared immutable collection guard",statement:"const N:number=if(Items.length==1){Probe#x+j}else{7}\npoint Follow=coordinate(x:N,y:X)",points:[[102,1],[202,2]]},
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
    // Every terminal receipt is still authentic if we swap two complete
    // blocks. The canonical dependent cannot execute before its prior
    // retained version, irrespective of the same final payload.
    const versionToken=admissions.find(e=>e.endpoint.kind==="bindingVersion");
    const dependentToken=versionToken&&admissions.find(e=>e.tokenId>versionToken.tokenId&&e.invocationId===versionToken.invocationId&&e.endpoint.kind==="element");
    if(!versionToken||!dependentToken)throw Error("Missing retained predecessor/dependent pair");
    const block=(id:number)=>{
      const start=journal.events.findIndex(e=>e.kind==="retainedEventBegin"&&e.tokenId===id);
      const end=journal.events.findIndex(e=>e.kind==="retainedEventEnd"&&e.tokenId===id);
      return {start,end,events:journal.events.slice(start,end+1)};
    };
    const earlier=block(versionToken.tokenId),later=block(dependentToken.tokenId);
    expect(earlier.end).toBeLessThan(later.start);
    const reordered={...journal,events:[...journal.events.slice(0,earlier.start),...later.events,
      ...journal.events.slice(earlier.end+1,later.start),...earlier.events,...journal.events.slice(later.end+1)]};
    expect(ledger(reordered)).toBeUndefined();
  }finally{process.dispose();}
});

it.each([false,true])("rejects dropping one actual pending producer from a multi-input retained event (nested=%s)",async nested=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    "point Anchor2=coordinate(x:X*1000+j,y:5)","point Probe2=from(source:Anchor2)",
    ...(nested?["for k in range(min:1,max:1,step:1){"]:[]),
    nested?"const N:number=Probe#x+Probe2#x+k":"const N:number=Probe#x+Probe2#x+j","point Follow=coordinate(x:N,y:X)",
    ...(nested?["}"]:[]));
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{});
    const journal=wire.scheduleReceipt;
    const decoded=inspectRuntimePublication(wire.payload);
    if(!journal||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    const ledger=(proof:typeof journal)=>nativeFrameLedger(prepared.input,proof,compiled.bindingVersions,undefined,decoded.result);
    expect(ledger(journal)).toBeDefined();
    const token=journal.events.find(e=>e.kind==="retainedEventAdmit"&&e.endpoint.kind==="bindingVersion"&&e.additionalWaits.length===1);
    if(!token||token.kind!=="retainedEventAdmit")throw Error("Missing two actual wait authorities");
    if(nested){
      const prior=journal.events.filter(e=>e.kind==="retainedEventAdmit"&&e.endpoint.kind==="element"&&e.tokenId<token.tokenId);
      expect(prior.some(e=>e.invocationId!==token.invocationId)).toBe(true);
    }
    const forged={...journal,events:journal.events.map(e=>e.kind==="retainedEventAdmit"&&e.tokenId===token.tokenId?{...e,additionalWaits:[]}:
      e.kind==="retainedEventBegin"&&e.tokenId===token.tokenId?{...e,additionalReceipts:[]}:e)};
    expect(ledger(forged)).toBeUndefined();
  }finally{process.dispose();}
});

it.each(["scalar","scalar collection","geometry binder","Record binder"] as const)("retains the actual %s frame",async kind=>{
  const header=kind==="Record binder"?["record Row(v:number)"]:[];
  const mod=["module M(X:number){",
    ...(kind==="geometry binder"?["const Base:point=coordinate(x:X+3,y:0)"]:[]),
    ...(kind==="scalar collection"?["const Nums:number[]=[X,9]"]:[]),
    ...(kind==="Record binder"?["const Rows:Row[]=[Row(v:1),Row(v:2)]","for n in Rows{"]:["for n in range(min:1,max:2,step:1){"]),
    kind==="geometry binder"?"const Items:point[]=if(n==1){[Base]}else{[]}":
      kind==="Record binder"?"const Items:number[]=if(n.v==1){[1]}else{[]}":"const Items:number[]=if(n==1){[1]}else{[]}",
    kind==="scalar"?"for j in Items carry total:number=10{":kind==="scalar collection"?"for j in Items carry xs:number[]=Nums{":"for j in Items{",
    kind==="geometry binder"?"point Anchor=coordinate(x:X*100+j#x,y:4)":"point Anchor=coordinate(x:X*100+j,y:4)",
    "point Probe=from(source:Anchor)",
    `const N:number=Probe#x+${kind==="scalar"?"total":kind==="scalar collection"?"xs[0]":kind==="geometry binder"?"j#x":"n.v"}`,
    "point Follow=coordinate(x:N,y:X)",
    ...(kind==="scalar"?["next total=total+1"]:kind==="scalar collection"?["next xs=xs"]:[]),"}","}","}"];
  const expected=kind==="scalar"?[[111,1],[211,2]]:kind==="scalar collection"?[[102,1],[203,2]]:
    kind==="geometry binder"?[[108,1],[210,2]]:[[102,1],[202,2]];
  for(const out of await evaluate([...header,...mod,...caller()])){
    expect(out.errors).toEqual([]);
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual(expected);
  }
});

it.each(["point","array"] as const)("geometry carry %s is read from the original frame and current committed carry is restored",async kind=>{
  const array=kind==="array";
  const root=["const Base:point=coordinate(x:3,y:0)","const Other:point=coordinate(x:1000,y:0)",
    ...(array?["const Seeds:point[]=[Base]","const New:point[]=[Other]"]:[]),
    array?"module M(X:number,Seeds:point[],New:point[]){":"module M(X:number,Base:point,Other:point){",
    "for n in range(min:1,max:2,step:1){","const Items:number[]=if(n==1){[1]}else{[]}",
    array?"for j in Items carry cur:point[]=Seeds{":"for j in Items carry cur:point=Base{",
    "point Anchor=coordinate(x:X*100+j,y:4)","point Probe=from(source:Anchor)",
    array?"const N:number=Probe#x+cur[0]#x":"const N:number=Probe#x+cur#x","point Follow=coordinate(x:N,y:X)",
    array?"next cur=New":"next cur=Other","}",
    array?"point Final=coordinate(x:cur[0]#x,y:X*100+n)":"point Final=coordinate(x:cur#x,y:X*100+n)",
    "}","}","for i in range(min:1,max:2,step:1){",
    array?"instance A=M(X:i,Seeds:Seeds,New:New)":"instance A=M(X:i,Base:Base,Other:Other)","}"];
  for(const out of await evaluate(root)){
    expect(out.errors).toEqual([]);
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow")||p.name?.endsWith("Final")).map(p=>p.kind==="point"?[p.x,p.y]:null))
      .toEqual([[1000,101],[104,1],[3,102],[1000,201],[204,2],[3,202]]);
  }
});

it("keeps the authored geometry cycle rejected rather than retaining a future read",async()=>{
  const mod=moduleFor(cases[0].inner).map(statement=>statement==="point Anchor=coordinate(x:X*100+j,y:4)"?"point Anchor=from(source:Probe)":statement);
  const compiled=await compile([...mod,...caller()]);
  expect(compiled.diagnostics.some(d=>d.severity==="error"&&d.code==="dependency-cycle")).toBe(true);
});

it.each([cases[1],cases[4],cases[5]])("dependent closure does not turn ambiguous or failed $name into a value",async row=>{
  const mod=moduleFor(row.inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:number=Probe#x+j","point Follow=coordinate(x:N,y:X)");
  for(const out of await evaluate([...mod,...caller()])){
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null))
      .toEqual(row.name==="settled invalid range"?[[102,1],[202,2]]:[]);
  }
});

it.each(["nested","saved"] as const)("compiler-selected indexed occurrence survives %s Module ownership",async kind=>{
  const provider=moduleFor(cases[0].inner);
  provider.splice(provider.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:number=Probe[j-1]#x+j","point Follow=coordinate(x:N,y:X)");
  const results=kind==="saved"?await evaluate(['import "./provider.nui" as p',...caller("p::M")],provider):
    await evaluate([...provider,"module Outer(X:number){","instance Inner=M(X:X)","}",...caller("Outer")]);
  for(const out of results){
    expect(out.errors).toEqual([]);
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual([[102,1],[202,2]]);
  }
});
it.each(["j","-1","0.5"] as const)("indexed invalid ordinal %s cannot acquire a retained producer",async index=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,`const N:number=Probe[${index}]#x+j`,"point Follow=coordinate(x:N,y:X)");
  for(const out of await evaluate([...mod,...caller()])){
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow"))).toEqual([]);
    expect(out.errors).toHaveLength(2);
  }
});
it("explicit indexed dependency uses only the authored earlier selected row; absent compiler receipt cannot authenticate it",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:number=Probe[j-1]#x+j","point Follow=coordinate(x:N,y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
  expect(graph.orderedGeneratedOccurrenceReads?.length).toBeGreaterThan(0);
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),journal=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!journal||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(nativeFrameLedger(prepared.input,journal,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
    const absent={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,orderedGeneratedOccurrenceReads:[]}}};
    expect(nativeFrameLedger(absent,journal,compiled.bindingVersions,undefined,decoded.result)).toBeUndefined();
    const altered={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      orderedGeneratedOccurrenceReads:graph.orderedGeneratedOccurrenceReads!.map(read=>({...read,index:{kind:"numberLiteral" as const,value:1,span:read.index.span,type:{kind:"number" as const}}}))}}};
    expect(nativeFrameLedger(altered,journal,compiled.bindingVersions,undefined,decoded.result)).toBeUndefined();
    await expect(process.requestWithWireReceipt(altered,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const foreign={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      orderedGeneratedOccurrenceReads:graph.orderedGeneratedOccurrenceReads!.map(read=>({...read,templateElementId:"foreign"}))}}};
    await expect(process.requestWithWireReceipt(foreign,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const unsupportedOwner={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      orderedGeneratedOccurrenceReads:graph.orderedGeneratedOccurrenceReads!.map(read=>({...read,sourceEndpointId:"geometry-value:unproved"}))}}};
    await expect(process.requestWithWireReceipt(unsupportedOwner,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const parameter=prepared.input.bindingVersions?.versions.find(version=>typeof version.bindingId==="string"&&version.bindingId.includes(":parameter"));
    if(!parameter||typeof parameter.bindingId!=="string")throw Error("Missing actual parameter authority");
    const unrelatedOwner={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      orderedGeneratedOccurrenceReads:graph.orderedGeneratedOccurrenceReads!.map(read=>({...read,sourceEndpointId:`binding:${parameter.bindingId}`}))}}};
    await expect(process.requestWithWireReceipt(unrelatedOwner,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
  }finally{process.dispose();}
});

it("decoder refuses a claimed unguarded indexed dependency from an authored guarded branch",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:number=if(X==1){Probe[j-1]#x+j}else{8}","point Follow=coordinate(x:N,y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
  expect(graph.orderedGeneratedOccurrenceReads?.some(read=>read.activation?.guards.length)).toBe(true);
  const forged={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
    orderedGeneratedOccurrenceReads:graph.orderedGeneratedOccurrenceReads!.map(read=>({...read,activation:undefined}))}}};
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const valid=await process.requestWithWireReceipt(prepared.input,{});
    expect(valid.payload.errors).toEqual([]);
    await expect(process.requestWithWireReceipt(forged,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
  }finally{process.dispose();}
});
it("explicit index cannot turn a forward authored generated property into a retained read",async()=>{
  const mod=moduleFor(cases[0].inner);
  const location=mod.indexOf("point Probe=from(source:Anchor)");
  mod.splice(location,0,"const N:number=Probe[0]#x+j","point Follow=coordinate(x:N,y:X)");
  for(const out of await evaluate([...mod,...caller()])){
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow"))).toEqual([]);
    expect(out.errors).toHaveLength(2);
  }
});

const logicalCases=[
  {name:"and dynamic unreachable",expression:"(j<0)&&(Probe#x>0)",expected:7,admissions:2},
  {name:"or dynamic unreachable indexed",expression:"(j>0)||(Probe[j-1]#x>0)",expected:1,admissions:2},
  {name:"and dynamic reached",expression:"(j>0)&&(Probe#x>0)",expected:1,admissions:6},
  {name:"or dynamic reached indexed",expression:"(j<0)||(Probe[j-1]#x>0)",expected:1,admissions:6},
  {name:"and literal unreachable indexed",expression:"false&&(Probe[j-1]#x>0)",expected:7,admissions:2},
  {name:"or literal unreachable",expression:"true||(Probe#x>0)",expected:1,admissions:2},
  {name:"and literal reached",expression:"true&&(Probe#x>0)",expected:1,admissions:6},
  {name:"or literal reached",expression:"false||(Probe[j-1]#x>0)",expected:1,admissions:6},
  {name:"and previous pending scalar unreachable",before:["const P:number=Probe#x"],expression:"(j<0)&&(P>0)",expected:7,admissions:4},
  {name:"or builtin unreachable",expression:"(j>0)||(distance(Probe,Anchor)>0)",expected:1,admissions:2},
  {name:"and indexed builtin reached",expression:"(j>0)&&(distance(Probe[j-1],Anchor)>=0)",expected:1,admissions:6},
  {name:"and distinct actual Module LHS",expression:"(X==1)&&(Probe#x>0)",expected:[1,7],admissions:4},
] as const;
it.each(logicalCases)("$name does not retain an unselected RHS",async row=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    ...("before" in row?row.before:[]),`const N:boolean=${row.expression}`,"point Follow=coordinate(x:if(N){1}else{7},y:X)");
  const expected=(typeof row.expected==="number"?[row.expected,row.expected]:row.expected).map((x,index)=>[x,index+1]);
  for(const result of await evaluate([...mod,...caller()])){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual(expected);
  }
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{});
    const receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(receipt.status).toBe("complete");
    expect(receipt.events.filter(e=>e.kind==="retainedEventAdmit")).toHaveLength(row.admissions);
    expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
  }finally{process.dispose();}
});

it.each([cases[1],cases[5]].flatMap(row=>[false,true].flatMap(reached=>["&&","||"].map(operator=>({row,reached,operator})))))(
  "logical ambiguity/poison $row.name $operator reached=$reached produces a complete failure receipt",async({row,reached,operator})=>{
    const mod=moduleFor(row.inner);
    mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
      `const N:boolean=(j${reached===(operator==="&&")?">":"<"}0)${operator}(${operator==="&&"?"Probe#x":"Probe[j-1]#x"}>0)`,"point Follow=coordinate(x:if(N){1}else{7},y:X)");
    const compiled=await compile([...mod,...caller()]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
    const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
    try{
      const wire=await process.requestWithWireReceipt(prepared.input,{});
      const receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
      if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
      expect(receipt.status).toBe("complete");
      expect(receipt.events.filter(e=>e.kind==="retainedEventAdmit")).toHaveLength(reached?6:2);
      expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
      expect(wire.payload.errors.length).toBeGreaterThan(0);
    }finally{process.dispose();}
  });

it("retained logical proof is not an ordinary SCC edge change and rejects swapped or stripped activation",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:boolean=(j>0)&&(Probe#x>0)","point Follow=coordinate(x:if(N){1}else{7},y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
  const logical=graph.retainedLogicalActivations!;
  expect(logical.length).toBeGreaterThan(0);
  expect(graph.edges.some(edge=>edge.from.kind==="binding"&&edge.from.name==="N"&&edge.kind==="geometry-property"&&edge.requiredness==="required"&&!edge.activation)).toBe(true);
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
    const stripped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,retainedLogicalActivations:[]}}};
    expect(nativeFrameLedger(stripped,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeUndefined();
    await expect(process.requestWithWireReceipt(stripped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const swapped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      retainedLogicalActivations:logical.map(read=>({...read,alternatives:read.alternatives.map(path=>({guards:path.guards.map(guard=>({...guard,branch:guard.branch==="then"?"else":"then"}))}))}))}}};
    await expect(process.requestWithWireReceipt(swapped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const removed={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      retainedLogicalActivations:logical.map(read=>({...read,alternatives:[]}))}}};
    await expect(process.requestWithWireReceipt(removed,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
  }finally{process.dispose();}
});

it("short-circuit selection is exact to the original child frame with a retained ancestor producer",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    "for k in range(min:1,max:2,step:1){","const N:boolean=(k>1)&&(Probe#x>0)",
    "point Follow=coordinate(x:if(N){1}else{7},y:X)","}");
  for(const out of await evaluate([...mod,...caller()])){
    expect(out.errors).toEqual([]);
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual([[7,1],[1,1],[7,2],[1,2]]);
  }
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(receipt.events.filter(e=>e.kind==="retainedEventAdmit")).toHaveLength(6);
    expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
  }finally{process.dispose();}
});
it("indexed logical RHS decoder binds the actual branch and forbids stripped or swapped guard",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,"const N:boolean=(j<0)||(Probe[j-1]#x>0)","point Follow=coordinate(x:if(N){1}else{7},y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!,reads=graph.orderedGeneratedOccurrenceReads!;
  expect(reads.some(read=>read.activation?.guards.some(guard=>guard.branch==="else"))).toBe(true);
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const valid=await process.requestWithWireReceipt(prepared.input,{});
    expect(valid.payload.errors).toEqual([]);
    for(const orderedGeneratedOccurrenceReads of [
      [],
      reads.map(read=>({...read,activation:undefined})),
      reads.map(read=>({...read,activation:read.activation?{guards:read.activation.guards.map(guard=>({...guard,branch:"then"}))}:undefined}))
    ]){
      const forged={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,orderedGeneratedOccurrenceReads}}};
      await expect(process.requestWithWireReceipt(forged,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    }
  }finally{process.dispose();}
});


it.each([false,true].flatMap(indexed=>[false,true].flatMap(reached=>["&&","||"].map(operator=>({indexed,reached,operator})))))(
  "native request rejects an entirely omitted required direct proof $indexed $reached $operator",async({indexed,reached,operator})=>{
    const mod=moduleFor(cases[0].inner);
    mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
      `const N:boolean=(j${reached===(operator==="&&")?">":"<"}0)${operator}(${indexed?"Probe[j-1]#x":"Probe#x"}>0)`,
      "point Follow=coordinate(x:if(N){1}else{7},y:X)");
    const compiled=await compile([...mod,...caller()]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
    const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
    const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
    try{
      const valid=await process.requestWithWireReceipt(prepared.input,{});
      expect(valid.payload.errors).toEqual([]);
      expect(valid.scheduleReceipt?.events.filter(e=>e.kind==="retainedEventAdmit")).toHaveLength(reached?6:2);
      const stripped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
        ...(indexed?{orderedGeneratedOccurrenceReads:[]}:{retainedLogicalActivations:[]})}}};
      await expect(process.requestWithWireReceipt(stripped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    }finally{process.dispose();}
  });
it("a coincident ordinary direct path remains authoritative without optional logical metadata",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    "const N:boolean=(Probe#x>0)&&(j<0 && (Probe#x>0))","point Follow=coordinate(x:if(N){1}else{7},y:X)");
  for(const result of await evaluate([...mod,...caller()])){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.filter(p=>p.name?.endsWith("Follow")).map(p=>p.kind==="point"?[p.x,p.y]:null)).toEqual([[7,1],[7,2]]);
  }
});

it("native request rejects missing ordinary indexed occurrence proof with no logical metadata",async()=>{
  const mod=moduleFor(cases[0].inner);
  mod.splice(mod.indexOf("point Probe=from(source:Anchor)")+1,0,
    "const N:number=Probe[j-1]#x+j","point Follow=coordinate(x:N,y:X)");
  const compiled=await compile([...mod,...caller()]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const prepared=prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled}));
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const valid=await process.requestWithWireReceipt(prepared.input,{});
    expect(valid.payload.errors).toEqual([]);
    expect(valid.scheduleReceipt?.events.filter(e=>e.kind==="retainedEventAdmit")).toHaveLength(6);
    const stripped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,orderedGeneratedOccurrenceReads:[]}}};
    await expect(process.requestWithWireReceipt(stripped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
  }finally{process.dispose();}
});

it.each(["&&","||"] as const)("direct builtin drawable arguments preserve mandatory retained logical proof (%s)",async operator=>{
  const guard=operator==="&&"?"I>0":"I==0";
  const body=["module M(I:number){","const Guide:point=coordinate(x:1/I,y:0)","point Base=coordinate(x:0,y:0)",
    `if(${guard} ${operator} distance(Guide,Base)>0){`,"point Force=coordinate(x:I,y:1)","}","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  const compiled=await compile(body);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  const payload=prepared.input.scalarExpressionPayload!,graph=payload.conditionalDependencyGraph!;
  const retained=graph.retainedLogicalActivations!;
  expect(retained).toHaveLength(1);
  expect(retained[0]!.alternatives[0]!.guards[0]!.branch).toBe(operator==="&&"?"then":"else");
  const exactRows=prepared.input.conditionExpressions!;
  expect(exactRows).toHaveLength(1);
  const expression=exactRows[0]!.expression;
  if(expression.kind!=="binary"||expression.right.kind!=="binary"||expression.right.left.kind!=="call")throw Error("Missing direct actual builtin");
  const target=expression.right.left.args[1];
  if(target?.kind!=="geometryReference"||!target.target||target.target.kind!==undefined)throw Error("Missing ordinary typed drawable argument");
  expect(retained[0]!.edgeIdentity).toContain(target.target.statementId);
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    const wire=await process.requestWithWireReceipt(prepared.input,{}),receipt=wire.scheduleReceipt,decoded=inspectRuntimePublication(wire.payload);
    if(!receipt||decoded.status!=="decoded")throw Error("Missing actual native receipt");
    expect(nativeFrameLedger(prepared.input,receipt,compiled.bindingVersions,undefined,decoded.result)).toBeDefined();
    for(const out of [evaluateElementsReferencePayload(compiled.document.elements,options),wire.payload]){
      expect(out.errors).toEqual([]);
      expect(out.geometryValueErrors??[]).toEqual([]);
      expect(out.computedGeometry.filter(p=>p.name?.endsWith("Force")).map(p=>p.kind==="point"?p.x:null)).toEqual(operator==="&&"?[1,2]:[0,1,2]);
      expect(out.conditionEvaluationTraces?.[0]?.trace.nodes.some(node=>node.kind==="call")).toBe(false);
      expect(out.conditionEvaluationTraces?.slice(1).every(row=>row.trace.nodes.some(node=>node.kind==="call"))).toBe(true);
    }
    const stripped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,retainedLogicalActivations:[]}}};
    await expect(process.requestWithWireReceipt(stripped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const swapped={...prepared.input,scalarExpressionPayload:{...payload,conditionalDependencyGraph:{...graph,
      retainedLogicalActivations:retained.map(read=>({...read,alternatives:read.alternatives.map(path=>({guards:path.guards.map(g=>({...g,branch:g.branch==="then"?"else":"then"}))}))}))}}};
    await expect(process.requestWithWireReceipt(swapped,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    // Keep the compiler's original retained stage proof while replacing the
    // actual authored argument identity/stage. It must never validate by name,
    // short-circuit result, or accepting an arbitrary statementId-shaped object.
    const wrongStage=structuredClone(prepared.input);
    const stageExpr=wrongStage.conditionExpressions![0]!.expression;
    if(stageExpr.kind!=="binary"||stageExpr.right.kind!=="binary"||stageExpr.right.left.kind!=="call")throw Error("Missing copied call");
    const stageArg=stageExpr.right.left.args[1];
    if(stageArg?.kind!=="geometryReference"||!stageArg.target||stageArg.target.kind!==undefined)throw Error("Missing copied argument");
    Object.assign(stageArg.target,{stagePath:["base"]});
    await expect(process.requestWithWireReceipt(wrongStage,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const wrongOwner=structuredClone(wrongStage);
    const ownerExpr=wrongOwner.conditionExpressions![0]!.expression;
    if(ownerExpr.kind!=="binary"||ownerExpr.right.kind!=="binary"||ownerExpr.right.left.kind!=="call")throw Error("Missing copied call");
    const ownerArg=ownerExpr.right.left.args[1];
    if(ownerArg?.kind!=="geometryReference"||!ownerArg.target||ownerArg.target.kind!==undefined)throw Error("Missing copied argument");
    Object.assign(ownerArg.target,{stagePath:["final"],statementId:exactRows[0]!.elementId});
    await expect(process.requestWithWireReceipt(wrongOwner,{})).rejects.toThrow(/conditional-dependency-graph-invalid/);
    const guide=expression.right.left.args[0];
    if(guide?.kind!=="geometryReference"||guide.target?.kind!=="geometryValue")throw Error("Missing actual Guide geometry value");
    // The original decoder historically allowed mixed fields on a drawable
    // target. The runtime then prioritizes the geometry-value occurrence,
    // silently changing the selected measurement while the stage proof still
    // claims Base. The exact original wire must reject this at validation.
    // Every discriminator/identity mismatch is rejected regardless of whether
    // the client also removed the guard. Both reach outcomes occur in this
    // same concrete Module array, for both && and ||.
    for(const fields of [{occurrence:guide.target.occurrence},{kind:"drawable",occurrence:guide.target.occurrence},
      {bindingId:"binding:wrong"},{binderId:"binding:wrong"},{index:null},{kind:null,occurrence:guide.target.occurrence},
      {kind:"geometryValue"},{kind:"geometryValue",occurrence:null},{kind:"geometryValueForBinder"},
      {kind:"geometryCarry"},{kind:"forGroupOccurrence"},{kind:"geometryCollectionIndex"}]){
      for(const input of [prepared.input,stripped]){
        const mixed=structuredClone(input);
        const mixedExpr=mixed.conditionExpressions![0]!.expression;
        if(mixedExpr.kind!=="binary"||mixedExpr.right.kind!=="binary"||mixedExpr.right.left.kind!=="call")throw Error("Missing copied call");
        const mixedArg=mixedExpr.right.left.args[1];
        if(mixedArg?.kind!=="geometryReference"||!mixedArg.target||mixedArg.target.kind!==undefined)throw Error("Missing copied argument");
        Object.assign(mixedArg.target,fields);
        await expect(process.requestWithWireReceipt(mixed,{})).rejects.toThrow(/conditional-dependency-graph-invalid|scalar-payload-(unexpected-field|invalid-field-type|unknown-kind|literal-type-mismatch|missing-field)/);
      }
    }
    // Explicit ordinary kind is the canonical equivalent of omitted kind.
    const explicit=structuredClone(prepared.input);
    const explicitExpr=explicit.conditionExpressions![0]!.expression;
    if(explicitExpr.kind!=="binary"||explicitExpr.right.kind!=="binary"||explicitExpr.right.left.kind!=="call")throw Error("Missing copied call");
    const explicitArg=explicitExpr.right.left.args[1];
    if(explicitArg?.kind!=="geometryReference"||!explicitArg.target||explicitArg.target.kind!==undefined)throw Error("Missing copied argument");
    Object.assign(explicitArg.target,{kind:"drawable"});
    const explicitWire=await process.requestWithWireReceipt(explicit,{});
    expect(explicitWire.payload).toEqual(wire.payload);
    const unknown=structuredClone(prepared.input);
    const unknownExpr=unknown.conditionExpressions![0]!.expression;
    if(unknownExpr.kind!=="binary"||unknownExpr.right.kind!=="binary"||unknownExpr.right.left.kind!=="call")throw Error("Missing copied call");
    Object.assign(unknownExpr.right.left.args[1]!,{kind:"unrecognisedGeometryArgument"});
    await expect(process.requestWithWireReceipt(unknown,{})).rejects.toThrow();
  }finally{process.dispose();}
});

it.each(["&&","||"] as const)("direct drawable endpoint argument guard is exact (%s)",async operator=>{
  const guard=operator==="&&"?"I>0":"I==0";
  const body=["module M(I:number){","line H=segment(start:(0,0),end:(1,0))","line L=polar(start:(0,0),angle:I*45,length:10)",
    `if(${guard} ${operator} lineAngle(H#start,L#end)>0){`,"point Force=coordinate(x:I,y:1)","}","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"];
  for(const out of await evaluate(body)){
    expect(out.errors).toEqual([]);
    expect(out.computedGeometry.filter(p=>p.name?.endsWith("Force")).map(p=>p.kind==="point"?p.x:null)).toEqual(operator==="&&"?[1,2]:[0,1,2]);
    expect(out.conditionEvaluationTraces?.[0]?.trace.nodes.some(node=>node.kind==="call")).toBe(false);
    expect(out.conditionEvaluationTraces?.slice(1).every(row=>row.trace.nodes.some(node=>node.kind==="call"))).toBe(true);
  }
});

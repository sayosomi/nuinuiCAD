import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
const source=(scope:"Root"|"Example"|"Module",lines:readonly string[])=>["nui 1",...(scope==="Root"?lines:[scope==="Example"?"example {":"module Scan(){",...lines,"}",...(scope==="Module"?["instance One=Scan()"]:[])])].join("\n");
describe("#3160 geometry collection lexical match frame",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{const bin=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof bin!=="string")throw Error("missing rust");rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});},120000);
 afterAll(()=>rust?.dispose());
 for(const K of ["12","none"])for(const kind of ["plain","map"] as const)it(`sparse Module match ${kind} length (${K}) selects the runtime scrutinee`,async()=>{
  const f=fixtureFromSource(["nui 1","module Scan(){",`const K:number?=${K}`,"const R:point[]=match K {none=>[(1,2),(2,3)] some V=>[(V+9,5)]}",
    ...(kind==="map"?["const M:point[]=for p in R {coordinate(x:p#x+40,y:p#y)}"]:[]),`point Marker=coordinate(x:${kind==="map"?"M":"R"}.length,y:1)`,"export {Marker}","}","const instance One=Scan()","point Read=coordinate(x:One.Marker#x,y:One.Marker#y)"].join("\n"),true,true),opts=optionsFor(f);
  for(const result of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect.soft(result.errors).toEqual([]);
    expect.soft(result.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:K==="none"?2:1,y:1});
  }
 });
 for(const marker of ["1","M.length","M[0]#x","R[0]#x"])it("prior collection read "+marker,async()=>{
  const f=fixtureFromSource(source("Module",["const K:number?=12","const R:point[]=match K {none=>[(1,2)] some V=>[(V+9,5)]}","const M:point[]=for p in R {coordinate(x:p#x+40,y:p#y)}",`point Marker=coordinate(x:${marker},y:1)`,"for i in range(min:0,max:0,step:1) carry a:point[]=R {","next a=M","}","line Final=segment(start:a[0],end:(99,0))"]),true,true),opts=optionsFor(f);
  const ts=evaluateElementsReferencePayload(f.elements,opts),rs=await rust.evaluate(f.elements,opts);
  for(const result of [ts,rs]){
   expect.soft(result.errors).toEqual([]);
   expect.soft(result.computedGeometry.find(g=>g.kind==="line"&&g.name==="Final")).toMatchObject({start:{x:61,y:5}});
  }
 });
 for(const scope of ["Root","Example","Module"] as const){
  for(const variant of ["direct","map","length","nested"] as const)it(scope+" "+variant,async()=>{
   const local=variant==="nested"
     ?"const local:point[]=match selector {none=>[(5,2),(8,3)] some N=>if(N>0){[(N+3,2)]}else{[(99,2),(100,2)]}}"
     :"const local:point[]=match selector {none=>[(5,2),(8,3)] some N=>[(N+3,2)]}";
   const f=fixtureFromSource(source(scope,["const N:number=90","for i in range(min:0,max:1,step:1){","const selector:number?=if(i==0){1}",local,
      ...(variant==="map"?["const mapped:point[]=for p in local {coordinate(x:p#x+1,y:p#y)}"]:[]),
      variant==="length"?"point Marker=coordinate(x:local.length,y:2)":`point Marker=coordinate(x:${variant==="map"?"mapped":"local"}[0]#x,y:2)`,"}"]),true,true),opts=optionsFor(f);
   const expected=variant==="map"?[[5,2],[6,2]]:variant==="length"?[[1,2],[2,2]]:[[4,2],[5,2]];
   for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual(expected);
   }
  });
 }
 for(const scope of ["Root","Example","Module"] as const) {
  for(const [label,lines,expected] of [
   ["independent same-offset declarations",["const A:number?=2","const B:number?=7","const L:point[]=match A {none=>[(0,0)] some N=>[(N,1)]}","const M:point[]=match B {none=>[(0,0)] some N=>[(N,1)]}","point Marker=coordinate(x:L[0]#x,y:M[0]#x)"],[[2,7]]],
   ["unused some binder with outer scalar",["const K:number?=7","const Z:number=90","const L:point[]=match K {none=>[(0,0)] some N=>[(Z,1)]}","point Marker=coordinate(x:L[0]#x,y:2)"],[[90,2]]],
   ["none with outer scalar",["const K:number?=none","const Z:number=90","const L:point[]=match K {none=>[(Z,0)] some N=>[(N,1)]}","point Marker=coordinate(x:L[0]#x,y:2)"],[[90,2]]],
   ["range maps in both branches across iterations",["for i in range(min:0,max:1,step:1){","const K:number?=if(i==0){2}","const L:point[]=match K {none=>for j in range(min:0,max:0,step:1){coordinate(x:j+9,y:1)} some N=>for j in range(min:0,max:N,step:1){coordinate(x:j+N,y:1)}}","point Marker=coordinate(x:L[0]#x,y:L.length)","}"],[[2,3],[9,1]]],
   ["range match map carry",["const seed:point[]=[(99,0)]","for i in range(min:0,max:1,step:1) carry a:point[]=seed carry b:point[]=seed {","const K:number?=i+1","const L:point[]=match K {none=>[(0,0)] some N=>for j in range(min:0,max:N,step:1){coordinate(x:j+N,y:1)}}","point Marker=coordinate(x:L[0]#x,y:L.length)","next a=L","next b=a","}","line Final=segment(start:a[0],end:b[0])"],[[1,2],[2,3]]],
   ["range map inside arm",["const K:number?=2","const L:point[]=match K {none=>[(0,0)] some N=>for j in range(min:0,max:N,step:1){coordinate(x:j+N,y:1)}}","point Marker=coordinate(x:L[0]#x,y:L.length)"],[[2,3]]],
   ["map inside selected arm",["const K:number?=7","const P:point[]=[(2,1)]","const L:point[]=match K {none=>[(0,0)] some N=>for p in P {coordinate(x:p#x+N,y:N)}}","point Marker=coordinate(x:L[0]#x,y:2)"],[[9,2]]],
   ["map inside arm with separately selected source",["const J:number?=2","const K:number?=7","const P:point[]=match J {none=>[(0,0)] some N=>[(N,1)]}","const L:point[]=match K {none=>[(0,0)] some N=>for p in P {coordinate(x:p#x+N,y:N)}}","point Marker=coordinate(x:L[0]#x,y:2)"],[[9,2]]],
   ["minimal",["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2)]}","point Marker=coordinate(x:L[0]#x,y:2)"],[[4,2]]],
   ["nested shadow",["const A:number?=2","const B:number?=7","const N:number=90","const L:point[]=match A {none=>[(0,2)] some N=>if(N>0){match B {none=>[(N,2)] some N=>[(N,2)]}}else{[(1/0,2)]}}","point Marker=coordinate(x:L[0]#x,y:2)"],[[7,2]]],
   ["two local names",["const A:number?=2","const B:number?=7","const L:point[]=match A {none=>[(0,2)] some N=>match B {none=>[(0,2)] some M=>[(N+M,2)]}}","point Marker=coordinate(x:L[0]#x,y:2)"],[[9,2]]],
   ["none excludes failed some",["const K:number?=none","const L:point[]=match K {none=>[(5,2)] some N=>[(N/0,2)]}","point Marker=coordinate(x:L[0]#x,y:2)"],[[5,2]]],
   ["two maps",["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2)]}","const M:point[]=for p in L {coordinate(x:p#x+1,y:p#y)}","const O:point[]=for p in M {coordinate(x:p#x+2,y:p#y)}","point Marker=coordinate(x:O[0]#x,y:2)"],[[7,2]]],
   ["statement for",["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2),(N+4,2)]}","for p in L {","point Marker=coordinate(x:p#x,y:2)","}"],[[4,2],[5,2]]],
   ["carry",["const seed:point[]=[(99,0)]","for i in range(min:0,max:1,step:1) carry a:point[]=seed carry b:point[]=seed {","const K:number?=i+1","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2)]}","point Marker=coordinate(x:L[0]#x,y:2)","next a=L","next b=a","}","line Final=segment(start:a[0],end:b[0])"],[[4,2],[5,2]]],
  ] as const)it(scope+" "+label,async()=>{
    const f=fixtureFromSource(source(scope,lines),true,true),opts=optionsFor(f);
    for(const [i,payload] of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)].entries()){
      expect.soft(payload.errors,i?"Rust":"TS").toEqual([]);
      expect.soft(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[]),i?"Rust":"TS").toEqual(expected);
      if(label==="carry")expect.soft(payload.computedGeometry.find(g=>g.kind==="line"&&g.name==="Final"),i?"Rust":"TS").toMatchObject({start:{x:5,y:2},end:{x:4,y:2}});
      if(label==="range match map carry")expect.soft(payload.computedGeometry.find(g=>g.kind==="line"&&g.name==="Final"),i?"Rust":"TS").toMatchObject({start:{x:2,y:1},end:{x:1,y:1}});
    }
  });
  it(scope+" lexical binder does not escape or accept wrong types",()=>{
    expect(()=>fixtureFromSource(source(scope,["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(N,2)]}","point Marker=coordinate(x:N,y:2)"]),true,true)).toThrow();
    expect(()=>fixtureFromSource(source(scope,["const K:string?=\"x\"","const L:point[]=match K {none=>[(5,2)] some N=>[(N,2)]}","point Marker=coordinate(x:L[0]#x,y:2)"]),true,true)).toThrow();
  });
 }
 it("saved Module optional parameter and distinct instance lexical scopes",async()=>{
  const library=["nui 1","export module Scan(K:number?){","const N:number=90","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2)]}","point Marker=coordinate(x:L[0]#x,y:2)","}"].join("\n");
  const rootText=["nui 1",'import "./provider.nui" as lib',"instance One=lib::Scan(K:1)","instance Two=lib::Scan(K:7)","instance Three=lib::Scan(K:none)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:rootText,documentId:documentIdFromHost("file:///3160/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3160/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3160-provider"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(rootText,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Marker")?[[g.x,g.y]]:[])).toEqual([[4,2],[10,2],[5,2]]);
  }
 });

 it("saved Module carry initializer and next preserve selected match after a prior nested map read",async()=>{
  const library=["nui 1","export module Scan(K:number?){",
   "const R:point[]=match K {none=>[(1,2)] some V=>[(V+9,5)]}",
   "const M:point[]=for p in R {coordinate(x:p#x+40,y:p#y)}",
   "const N:point[]=for p in M {coordinate(x:p#x+1,y:p#y)}",
   "point Marker=coordinate(x:N[0]#x,y:1)",
   "for i in range(min:0,max:0,step:1) carry a:point[]=R carry b:point[]=N {",
   "next a=N","next b=b","}",
   "line Final=segment(start:a[0],end:(b[0]#x+1,b[0]#y))","}"].join("\n");
  const rootText=["nui 1",'import "./provider.nui" as lib',"instance One=lib::Scan(K:1)","instance Two=lib::Scan(K:7)","instance Three=lib::Scan(K:none)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:rootText,documentId:documentIdFromHost("file:///3160/carry/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3160/carry/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3160-carry-provider"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);
  const compiled=compileDslDocument(rootText,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("expected valid source");
  const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="line"&&g.name==="Final"?[[g.start.x,g.start.y,g.end.x,g.end.y]]:[])).toEqual([[51,5,52,5],[57,5,58,5],[42,2,43,2]]);
  }
 });

 for(const sameLength of [false,true])it(`Rust rejects geometry and scalar arm substitution (same length=${sameLength})`,async()=>{
  const f=fixtureFromSource(source("Root",["const K:number?=1",`const L:point[]=match K {none=>${sameLength?"[(5,2)]":"[(5,2),(8,3)]"} some N=>[(N+3,2)]}`,"point Marker=coordinate(x:L[0]#x,y:L.length)"]),true,true),opts=optionsFor(f);
  const nodes=opts.geometryCollectionNodesByValueId!,entry=[...nodes].find(([,node])=>node.kind==="match");
  if(!entry||entry[1].kind!=="match")throw Error("missing match");
  const [id,match]=entry;
  const none=match.arms.find(arm=>arm.label==="none")!,some=match.arms.find(arm=>arm.label==="some")!;
  expect((await rust.evaluate(f.elements,opts)).computedGeometry.find(g=>g.kind==="point"&&g.name==="Marker")).toMatchObject({x:4,y:1});
  const changedNodes=new Map(nodes);
  changedNodes.set(id,{...match,arms:match.arms.map(arm=>arm===some?{...arm,value:none.value}:arm)});
  await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:changedNodes})).rejects.toThrow(/leaf members disagree/);
  const graph=opts.scalarProgram!,row=graph.collectionValues!.find(value=>value.valueId===id);
  if(row?.kind!=="match")throw Error("missing scalar authority");
  const swapped=graph.collectionValues!.map(value=>value===row?{...row,arms:row.arms.map(arm=>({...arm,valueId:row.arms.find(candidate=>candidate.label!==arm.label)!.valueId}))}:value);
  await expect(rust.evaluate(f.elements,{...opts,scalarProgram:{...graph,collectionValues:swapped}})).rejects.toThrow(/arm identity disagrees/);
  const removed=graph.collectionValues!.map(value=>{
    if(value.kind!=="literal"||!row.arms.some(arm=>arm.valueId===value.valueId))return value;
    const copy={...value};delete copy.geometryLeafTargets;return copy;
  });
  await expect(rust.evaluate(f.elements,{...opts,scalarProgram:{...graph,collectionValues:removed}})).rejects.toThrow(/lacks its compiled member authority/);
 });
 it("endpoint views preserve the exact ordered line owner across match arms",async()=>{
  const f=fixtureFromSource(source("Root",["line A=segment(start:(0,1),end:(2,1))","line B=segment(start:(3,1),end:(5,1))","const K:number?=1","const L:path[]=match K {none=>[A,B] some N=>[B,A]}","line Join=segment(start:L[0]#start,end:L[1]#end)"]),true,true),opts=optionsFor(f);
  const actual=await rust.evaluate(f.elements,opts);
  expect(actual.errors).toEqual([]);
  expect(actual.computedGeometry.find(g=>g.kind==="line"&&g.name==="Join")).toMatchObject({start:{x:3,y:1},end:{x:2,y:1}});
  const join=f.elements.find(e=>e.name==="Join")!,maps=new Map(opts.geometryInputTargetsByElementId!);
  const targets=new Map(maps.get(join.id)!);
  const start=targets.get("startPoint");
  if(!start||Array.isArray(start)||!("kind" in start)||start.kind!=="collectionIndex"||start.value?.kind!=="match")throw Error("missing projected match");
  const match=start.value,selected=match.arms.find(arm=>arm.label==="some")!;
  if(selected.value.kind!=="leaf")throw Error("missing endpoint leaf");
  const altered={...selected.value,targets:[...selected.value.targets].reverse()};
  targets.set("startPoint",{...start,value:{...match,arms:match.arms.map(arm=>arm===selected?{...arm,value:altered}:arm)}});
  maps.set(join.id,targets);
  await expect(rust.evaluate(f.elements,{...opts,geometryInputTargetsByElementId:maps})).rejects.toThrow(/leaf members disagree/);
 });
 it("Rust rejects malformed collection match binder metadata",async()=>{
  const f=fixtureFromSource(source("Root",["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(N+3,2)]}","point Marker=coordinate(x:L[0]#x,y:2)"]),true,true),opts=optionsFor(f);
  const nodes=opts.geometryCollectionNodesByValueId!;
  const row=[...nodes].find(([,node])=>node.kind==="match");
  expect(row).toBeDefined();
  const [id,node]=row!;
  if(node.kind!=="match")throw Error("expected match");
  const binder=node.arms.find(arm=>arm.label==="some")?.binderId;expect(binder).toBeTruthy();
  const invalid=[
    {...node,arms:node.arms.map(arm=>arm.label==="none"?{...arm,binderId:binder}:arm)},
    {...node,arms:node.arms.map(arm=>arm.label==="some"?{...arm,binderId:""}:arm)},
    {...node,scrutinee:{kind:"numberLiteral",value:1,type:{kind:"number"},span:{start:0,end:1}}},
    {...node,arms:node.arms.map(arm=>arm.label==="some"?{...arm,binderId:"bogus"}:arm)},
    {...node,arms:node.arms.map(arm=>arm.label==="some"?{...arm,binderId:"   "}:arm)},
    {...node,arms:node.arms.map(arm=>arm.label==="some"?{label:arm.label,value:arm.value}:arm)},
    {...node,matchValueId:"bogus"},
  ];
  for(const candidate of invalid){
    const mutated=new Map(nodes);mutated.set(id,candidate as typeof node);
    await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:mutated})).rejects.toThrow(/geometry.*(?:binderId|collection)|binderId|matchValueId/i);
  }
 });

 it("Rust rejects replacement with another valid match owner, even with unused binders",async()=>{
  const f=fixtureFromSource(source("Root",["const K:number?=1","const L:point[]=match K {none=>[(5,2)] some N=>[(4,2)]}","const M:point[]=match K {none=>[(8,2)] some N=>[(7,2)]}","point Marker=coordinate(x:L[0]#x,y:M[0]#x)"]),true,true),opts=optionsFor(f);
  const nodes=opts.geometryCollectionNodesByValueId!;
  const matches=[...nodes].filter(([,node])=>node.kind==="match");
  expect(matches).toHaveLength(2);
  const [id,node]=matches[0]!,[,other]=matches[1]!;
  if(node.kind!=="match"||other.kind!=="match")throw Error("expected match");
  const changed=new Map(nodes);
  changed.set(id,{...other});
  await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:changed})).rejects.toThrow(/matchValueId.*owner/i);
  for(const binderId of ["bogus",undefined]){
    const altered=new Map(nodes);
    altered.set(id,{...node,arms:node.arms.map(arm=>arm.label==="some"?{...arm,binderId}:arm)});
    await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:altered})).rejects.toThrow(/binderId/i);
  }
 });

 it("Rust rejects a valid match substituted for a different collection kind or an unknown owner",async()=>{
  const f=fixtureFromSource(source("Root",["const K:number?=7","const L:point[]=if(true){[(4,1)]}else{[(6,1)]}","const M:point[]=match K {none=>[(0,0)] some N=>[(8,1)]}","point Marker=coordinate(x:L[0]#x,y:M[0]#x)"]),true,true);
  const opts=optionsFor(f),nodes=opts.geometryCollectionNodesByValueId!;
  const conditional=[...nodes].find(([,node])=>node.kind==="if");
  const match=[...nodes].find(([,node])=>node.kind==="match");
  expect(conditional).toBeDefined();
  expect(match).toBeDefined();
  for(const ownerId of [conditional![0],"foreign-unregistered-collection"]){
    const mutated=new Map(nodes);
    mutated.set(ownerId,match![1]);
    await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:mutated})).rejects.toThrow(/matchValueId.*owner/i);
  }
 });

 it("Rust rejects wrapping a foreign match under a valid but unrelated control node",async()=>{
  const f=fixtureFromSource(source("Root",["const Key:number?=12","const Left:point[]=if(true){[(31,3)]}else{[(6,4)]}","const Right:point[]=match Key {none=>[(1,2)] some V=>[(V+9,5)]}","const Other:point[]=match Key {none=>[(1,2)] some V=>[(V+50,5)]}","point Marker=coordinate(x:Other[0]#x,y:Right[0]#x)"]),true,true);
  const opts=optionsFor(f),nodes=opts.geometryCollectionNodesByValueId!;
  const conditional=[...nodes].find(([,node])=>node.kind==="if");
  const matches=[...nodes].filter(([,node])=>node.kind==="match");
  expect(conditional).toBeDefined();expect(matches).toHaveLength(2);
  const [ifId,ifNode]=conditional!;
  if(ifNode.kind!=="if")throw Error("expected if");
  const [[,right],[otherId]]=matches;
  const wrapper={...ifNode,thenBranch:right!};
  for(const ownerId of [ifId,otherId,"foreign-unregistered-control"]){
    const mutated=new Map(nodes);
    mutated.set(ownerId,wrapper);
    await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:mutated})).rejects.toThrow(/matchValueId.*owner/i);
  }
  // Keep the correct owner and branch IDs, but alter its selector.
  const conditionChanged=new Map(nodes);
  conditionChanged.set(ifId,{...ifNode,condition:{kind:"booleanLiteral",value:false,type:{kind:"boolean"},span:{start:0,end:1}}});
  await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:conditionChanged})).rejects.toThrow(/if condition.*owner/i);

 });

 it("Rust validates map source ownership and rejects erasing the authored control edge",async()=>{
  const lines=["const K:number?=12","const R:point[]=match K {none=>[(1,2)] some V=>[(V+9,5)]}","const O:point[]=match K {none=>[(1,2)] some V=>[(V+50,5)]}","const A:point[]?=if(false){R}","const C:point[]=A ?? O","const I:point[]=if(true){C}else{R}","const M:point[]=for p in I {coordinate(x:p#x+1,y:2)}","point Marker=coordinate(x:I[0]#x,y:M[0]#x)"];
  const f=fixtureFromSource(source("Root",lines),true,true);
  const opts=optionsFor(f),nodes=opts.geometryCollectionNodesByValueId!;
  const mapEntry=[...nodes].find(([,node])=>node.kind==="geometryValueMap");
  expect(mapEntry).toBeDefined();
  const [mapId,map]=mapEntry!;
  if(map.kind!=="geometryValueMap"||map.source.kind!=="value")throw Error("expected map source");
  const mapSourceId=map.source.valueId,control=nodes.get(mapSourceId);
  if(control?.kind!=="if"||control.elseBranch.kind!=="match")throw Error("expected controlled map source");
  const inline=new Map(nodes);
  inline.set(mapId,{...map,source:{kind:"node",node:control}});
  const result=await rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:inline});
  expect(result.errors).toEqual([]);
  expect(result.computedGeometry.find(g=>g.kind==="point"&&g.name==="Marker")).toMatchObject({x:62,y:63});
  const foreign=[...nodes].map(([,node])=>node).find(node=>node.kind==="match"&&node.matchValueId!==control.elseBranch.matchValueId);
  expect(foreign).toBeDefined();
  const invalidControls=[
    {...control,condition:{kind:"booleanLiteral" as const,value:false,type:{kind:"boolean" as const},span:{start:0,end:1}}},
    {...control,elseBranch:foreign!},
    {...control,thenBranch:control.elseBranch},
    {...control,thenBranch:control.elseBranch.arms[0]!.value},
  ];
  for(const malformed of invalidControls){
    const forged=new Map(nodes);
    forged.set(mapId,{...map,source:{kind:"node",node:malformed}});
    await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:forged})).rejects.toThrow(/geometry collection.*owner/i);
  }
  const erased=new Map(nodes);
  erased.set(mapSourceId,{...control,thenBranch:control.elseBranch.arms[0]!.value});
  await expect(rust.evaluate(f.elements,{...opts,geometryCollectionNodesByValueId:erased})).rejects.toThrow(/geometry collection.*owner/i);
 });

 for(const scope of ["Root","Module"] as const)for(const phase of ["initializer","next"] as const)it(`Rust verifies ${scope} carry ${phase} source control against the actual owner`,async()=>{
  const lines=["const K:number?=12","const R:point[]=match K {none=>[(1,2)] some V=>[(V+9,5)]}","const O:point[]=match K {none=>[(1,2)] some V=>[(V+50,5)]}","const I:point[]=if(true){O}else{R}",
    `for i in range(min:0,max:0,step:1) carry a:point[]=${phase==="initializer"?"I":"R"} {`,
    `next a=${phase==="initializer"?"a":"I"}`,"}","line Final=segment(start:a[0],end:(99,0))"];
  const f=fixtureFromSource(source(scope,lines),true,true),opts=optionsFor(f),versions=opts.bindingVersions!;
  const plans=versions.immutableForGroups!;
  const found=[...plans].find(([,plan])=>plan.geometryCollectionCarries?.length);
  expect(found).toBeDefined();
  const [owner,plan]=found!,carry=plan.geometryCollectionCarries![0]!,original=carry[phase];
  if(original.kind!=="value")throw Error("expected authored carry source");
  const nodes=opts.geometryCollectionNodesByValueId!,control=nodes.get(original.valueId);
  if(control?.kind!=="if"||control.elseBranch.kind!=="match")throw Error("expected if carry");
  const replace=(replacement:typeof carry.initializer)=>{
    const changed=new Map(plans);
    changed.set(owner,{...plan,geometryCollectionCarries:[{...carry,[phase]:replacement}]});
    return {...opts,bindingVersions:{...versions,immutableForGroups:changed}};
  };
  const valid=await rust.evaluate(f.elements,replace({kind:"node",node:control}));
  expect(valid.errors).toEqual([]);
  expect(valid.computedGeometry.find(g=>g.kind==="line"&&g.name?.includes("Final"))).toMatchObject({kind:"line",start:{x:62,y:5}});
  const invalidNodes=[
    {...control,condition:{kind:"booleanLiteral" as const,value:false,type:{kind:"boolean" as const},span:{start:0,end:1}}},
    {...control,thenBranch:control.elseBranch},
    control.elseBranch.arms[0]!.value,
    {kind:"none" as const}
  ];
  for(const node of invalidNodes)await expect(rust.evaluate(f.elements,replace({kind:"node",node}))).rejects.toThrow(/geometry collection.*owner/i);
  await expect(rust.evaluate(f.elements,replace({kind:"value",valueId:control.elseBranch.matchValueId}))).rejects.toThrow(/geometry collection.*owner/i);
 });

 for(const scope of ["Root","Module"] as const)for(const phase of ["initializer","next"] as const)it(`Rust preserves the required map owner in ${scope} carry ${phase}`,async()=>{
  const lines=["const K:number?=12","const R:point[]=match K {none=>[(1,2)] some V=>[(V+9,5)]}","const M:point[]=for p in R {coordinate(x:p#x+40,y:p#y)}",
    `for i in range(min:0,max:0,step:1) carry a:point[]=${phase==="initializer"?"M":"R"} {`,
    `next a=${phase==="initializer"?"a":"M"}`,"}","line Final=segment(start:a[0],end:(99,0))"];
  const f=fixtureFromSource(source(scope,lines),true,true),opts=optionsFor(f),versions=opts.bindingVersions!,plans=versions.immutableForGroups!;
  const [owner,plan]=[...plans].find(([,plan])=>plan.geometryCollectionCarries?.length)!;
  const carry=plan.geometryCollectionCarries![0]!,original=carry[phase];
  if(original.kind!=="value")throw Error("expected carry value");
  const nodes=opts.geometryCollectionNodesByValueId!,map=nodes.get(original.valueId);
  if(map?.kind!=="geometryValueMap"||map.source.kind!=="value")throw Error("expected dynamic map");
  const input=nodes.get(map.source.valueId);
  if(input?.kind!=="match")throw Error("expected match source");
  const replace=(node:typeof map|typeof input)=>{
    const changed=new Map(plans);changed.set(owner,{...plan,geometryCollectionCarries:[{...carry,[phase]:{kind:"node",node}}]});
    return {...opts,bindingVersions:{...versions,immutableForGroups:changed}};
  };
  const valid=await rust.evaluate(f.elements,replace(map));expect(valid.errors).toEqual([]);
  expect(valid.computedGeometry.find(g=>g.kind==="line"&&g.name?.includes("Final"))).toMatchObject({start:{x:61,y:5}});
  await expect(rust.evaluate(f.elements,replace(input))).rejects.toThrow(/geometry collection.*owner/i);
 });

});

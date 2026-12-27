import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext,parseDslSnapshot} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

const fixture=async(scope:string,invalid=false,failed=false)=>{
  const mod=["export module M(N:number,I:number){","for i in range(min:0,max:2,step:1){",
    "point P=coordinate(x:N+10+i*10,y:0)",
    failed?"line L=segment(start:(N+i*10,0),end:(N+i*10,if (N > 0) { 10/(i-i) } else { 10+i*5 }))":"line L=segment(start:(N+i*10,0),end:(N+i*10,10+i*5))","}",
    "export {Dynamic:P[I],Path:L[I],Fixed:P[1]}","}"];
  const saved=scope.includes("saved"),nested=scope.includes("nested"),constant=scope.includes("const");
  const callee=saved?"Lib::M":"M",instance=constant?"const instance":"instance";
  const reads=[`${instance} A=${callee}(N:0,I:0)`,
    "const Len:number=B.Path#length","point ReadConst=coordinate(x:Len,y:0)",
    "point ReadInline=coordinate(x:B.Path#length,y:0)",
    "point ReadPoint=from(source:B.Dynamic)","line ReadLine=from(source:B.Path)",
    "const Dist:number=distance(A.Fixed,B.Fixed)","point ReadDist=coordinate(x:Dist,y:0)",
    "point ReadBuiltin=coordinate(x:distance(B.Fixed,A.Fixed),y:0)",
    `${instance} B=${callee}(N:100,I:${invalid?9:2})`];
  const source=["nui 1",...(saved?['import "./lib.nui" as Lib']:mod),
    ...(nested?["module Outer(){",...reads,"}","instance Wrap=Outer()"]:reads)].join("\n");
  const root={kind:"root-current" as const,sourceRevision:37,normalizedSource:source,documentId:documentIdFromHost("file:///3261/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3261/lib.nui"),
      normalizedSource:["nui 1",...mod].join("\n"),savedSourceFingerprint:savedSourceFingerprintFromHost("3261-provider")}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,semantic=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:37,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,semantic)});
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  return {elements:compiled.document.elements,options,wire:buildRustEvaluationInput(compiled.document.elements,options)};
};

describe("#3261 independent generated producer availability",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!binary)throw Error("Missing native evaluator");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  it.each(["local-root","saved-root","local-nested","saved-nested","local-root-const","saved-root-const","local-nested-const","saved-nested-const"])("reads an actually scheduled forward producer: %s",async(scope)=>{
    const {elements,options,wire}=await fixture(scope);
    expect(wire.moduleMaterialization?.generatedReadBindingOwnership).toBeDefined();
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
      expect(output.errors).toEqual([]);
      const read=(name:string)=>output.computedGeometry.find(row=>row.name.endsWith(name));
      expect(read("ReadConst")).toMatchObject({kind:"point",x:20});
      expect(read("ReadInline")).toMatchObject({kind:"point",x:20});
      expect(read("ReadPoint")).toMatchObject({kind:"point",x:130});
      expect(read("ReadLine")).toMatchObject({kind:"line",length:20});
      expect(read("ReadDist")).toMatchObject({kind:"point",x:100});
      expect(read("ReadBuiltin")).toMatchObject({kind:"point",x:100});
    }
  });
  it.each(["local-root","local-root-const"])("does not substitute an available sibling ordinal: %s",async scope=>{
    const {elements,options,wire}=await fixture(scope,true);
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
      expect(output.errors.length).toBeGreaterThan(0);
      expect(output.computedGeometry.some(row=>["ReadConst","ReadInline","ReadPoint","ReadLine"].includes(row.name))).toBe(false);
      expect(output.computedGeometry.find(row=>row.name==="ReadDist")).toMatchObject({kind:"point",x:100});
    }
  });
  it.each(["missing-stage","missing-loop","wrong-owner","missing-binding-census","wrong-stage-id","required-unselected"] as const)("native rejects missing independent producer proof: %s",async mode=>{
    const {wire}=await fixture("local-root");
    const candidate=structuredClone(wire),graph=candidate.scalarExpressionPayload?.conditionalDependencyGraph;
    if(!graph||!candidate.moduleMaterialization?.generatedReadBindingOwnership)throw Error("Missing graph authority");
    const reader=wire.elements.find(element=>element.name==="ReadPoint")!.id;
    const rawEdges=graph.edges;
    if(mode==="missing-stage"||mode==="missing-loop"){
      const removed=rawEdges.filter(edge=>edge.from.kind==="element"&&edge.from.id===reader&&
        edge.to.kind===(mode==="missing-stage"?"geometry-stage":"element")&&
        (mode==="missing-loop"||edge.to.name.endsWith("P.final")));
      expect(removed.length).toBeGreaterThan(0);
      candidate.scalarExpressionPayload={...candidate.scalarExpressionPayload!,conditionalDependencyGraph:{...graph,edges:rawEdges.filter(edge=>!removed.includes(edge))}};
    }else if(mode==="wrong-stage-id"||mode==="required-unselected"){
      const stage=rawEdges.find(edge=>edge.from.kind==="element"&&edge.from.id===reader&&edge.to.kind==="geometry-stage"&&edge.to.name.endsWith("P.final"));
      if(!stage||stage.to.kind!=="geometry-stage")throw Error("Missing exact stage");
      const forged=mode==="wrong-stage-id"?{...stage,to:{...stage.to,id:"bogus"}}:
        {...stage,activation:{guards:[{controllerId:"foreign",branch:"then",staticSelection:"unselected" as const}]}};
      candidate.scalarExpressionPayload={...candidate.scalarExpressionPayload!,conditionalDependencyGraph:{...graph,edges:rawEdges.map(edge=>edge===stage?forged:edge)}};
    }else if(mode==="missing-binding-census"){
      candidate.moduleMaterialization.generatedReadBindingOwnership.rootBindingIds=[];
    }else{
      const owners=candidate.moduleMaterialization.generatedReadBindingOwnership.bindingOwners;
      const first=owners[0]!;
      candidate.moduleMaterialization.generatedReadBindingOwnership.bindingOwners=[...owners,{...first,instanceId:"foreign"}];
    }
    const actual=await rust.evaluateInput(candidate);
    expect(actual.computedGeometry.find(row=>row.name==="ReadPoint")).toBeUndefined();
    expect(actual.errors.length).toBeGreaterThan(0);
  });
  it("rejects a forged but otherwise complete binding ownership partition",async()=>{
    const {wire}=await fixture("local-root");
    const candidate=structuredClone(wire),ownership=candidate.moduleMaterialization?.generatedReadBindingOwnership;
    const version=wire.bindingVersions?.versions.find(row=>row.initializer?.kind==="geometryProperty");
    if(!ownership||!version)throw Error("Missing exact binding consumer");
    const bindingId=String(version.bindingId),wrongInstance=ownership.bindingOwners[0]?.instanceId;
    if(!wrongInstance)throw Error("Missing independent instance");
    expect(ownership.rootBindingIds).toContain(bindingId);
    ownership.rootBindingIds=ownership.rootBindingIds.filter(id=>id!==bindingId);
    ownership.bindingOwners=[...ownership.bindingOwners,{bindingId,instanceId:wrongInstance}];
    const output=await rust.evaluateInput(candidate);
    expect(output.computedGeometry.find(row=>row.name==="ReadConst")).toBeUndefined();
    expect(output.computedGeometry.find(row=>row.name==="ReadPoint")).toMatchObject({kind:"point",x:130});
  });
  it("does not admit an independent producer excluded by the evaluation cutoff",async()=>{
    const {wire}=await fixture("local-root");
    const candidate=structuredClone(wire);
    const b=candidate.elements.findIndex(element=>element.type==="moduleInstance"&&element.name==="B");
    expect(b).toBeGreaterThan(0);
    candidate.evaluationLimitIndex=b-1;
    const output=await rust.evaluateInput(candidate);
    expect(output.computedGeometry.some(row=>["ReadConst","ReadInline","ReadPoint","ReadLine"].includes(row.name))).toBe(false);
    // An evaluation-prefix exclusion is intentional, not a geometry error.
    expect(output.errors).toEqual([]);
    expect(output.computedGeometry.some(row=>row.kind==="point"&&row.x>=100)).toBe(false);
  });

  it.each(["root","module"] as const)("preserves same-frame future rejection: %s",async scope=>{
    const body=["for j in range(min:0,max:1,step:1){",
      "point ReadFuture=coordinate(x:L[0]#length,y:j)",
      "line L=segment(start:(j*10,0),end:(j*10,j+10))","}"];
    const source=["nui 1",...(scope==="module"?["module M(){",...body,"}","instance One=M()"]:body)].join("\n");
    const snapshot={normalizedSource:source,sourceRevision:38},parsed=parseDslSnapshot(snapshot,true);
    const compiled=compileDslDocument(source,{preparsed:parsed,assignedStatementIds:new Map(parsed.statements.map((_,i)=>[i,`future:${i}`])),stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}),elements=compiled.document.elements;
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(buildRustEvaluationInput(elements,options))]){
      expect(output.errors.length).toBeGreaterThan(0);
      expect(output.computedGeometry.some(row=>row.name.endsWith("ReadFuture"))).toBe(false);
    }
  });

  it.each(["local-root","saved-root","local-nested","local-root-const","local-nested-const"])("does not admit a failed producer instance with an earlier successful generated point: %s",async scope=>{
    const {elements,options,wire}=await fixture(scope,false,true);
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
      expect(output.errors.length).toBeGreaterThan(0);
      expect(output.computedGeometry.find(row=>row.name.endsWith("ReadPoint"))).toBeUndefined();
      expect(output.computedGeometry.find(row=>row.name.endsWith("ReadBuiltin"))).toBeUndefined();
    }
  });

});

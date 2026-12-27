import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("No actual Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
});
afterAll(()=>rust?.dispose());

const provider=["export module M(N:number,I:number){","for i in range(min:0,max:1,step:1){",
  "for j in range(min:0,max:1,step:1){",
  "line L=segment(start:(N+i*10+j,0),end:(N+i*10+j,10))",
  "point P=coordinate(x:N+i*10+j,y:20)","}","}",
  "line UseInside=from(source:L[I])","line IndexInside=from(source:L[I+L[0]#length-10])",
  "line Poly=polyline(points:[P[0],P[I]],closed:false)",
  "export { Dynamic:L[I] }","}"];

async function fixture(source:string){
  const id=documentIdFromHost("file:///3268/root.nui");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
      kind:"dependency-saved",documentId:documentIdFromHost("file:///3268/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No canonical compiled document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {compiled,options,input:prepared.input};
}

it.each(["root","example","nested"].flatMap(scope=>["local","saved"].flatMap(kind=>[[0,0],[0,8],[2,16]].map(([lead,tail])=>({scope,kind,lead:lead!,tail:tail!})))))("#3268 $scope $kind with $lead preceding and $tail following independent statements",async ({scope,kind,lead,tail})=>{
  const callee=kind==="saved"?"p::M":"M";
  const body=[...Array.from({length:lead},(_,i)=>`point Before${i}=coordinate(x:${i},y:0)`),`instance A=${callee}(N:100,I:1)`,`instance B=${callee}(N:200,I:3)`,
    "line UseA=from(source:A.Dynamic)","line UseB=from(source:B.Dynamic)","point Read=coordinate(x:B.Dynamic#length,y:0)",
    ...Array.from({length:tail},(_,i)=>`point After${i}=coordinate(x:${i},y:0)`)];
  const source=["nui 1",...(kind==="saved"?['import "./provider.nui" as p']:provider),
    ...(scope==="root"?body:scope==="example"?["example {",...body,"}"]:["module Outer(){",...body,"}","instance O=Outer()"])].join("\n");
  const {compiled,options,input}=await fixture(source);
  const runtimeOrders=new Map(input.bindingVersions?.elementSourceOrders.map(row=>[row.elementId,row.sourceOrder]));
  const targets=(input.geometryInputTargets??[]).flatMap(entry=>entry.parameters.flatMap(p=>("targets" in p?p.targets:[p.target])));
  const direct=targets.filter(target=>target?.kind==="forGroupOccurrence");
  expect(direct.length).toBeGreaterThanOrEqual(10);
  for(const target of direct)if(target?.kind==="forGroupOccurrence")expect(target.targetSourceOrder).toBe(runtimeOrders.get(target.templateElementId));
  for(const result of [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(input)]){
    expect(result.errors).toEqual([]);
    const starts=(name:string)=>result.computedGeometry.flatMap(g=>g.name===name&&g.kind==="line"?[g.start.x]:[]).sort((a,b)=>a-b);
    expect(starts("UseInside")).toEqual([101,211]);
    expect(starts("IndexInside")).toEqual([101,211]);
    expect(starts("UseA")).toEqual([101]);expect(starts("UseB")).toEqual([211]);
    expect(result.computedGeometry.find(g=>g.name==="Read")).toMatchObject({kind:"point",x:10});
    const polys=result.computedGeometry.filter(g=>g.name==="Poly"&&g.kind==="polyline");
    expect(polys).toHaveLength(2);
    expect(polys.flatMap(g=>g.kind==="polyline"?[[g.start.x,g.end.x]]:[]).sort((a,b)=>a[0]!-b[0]!)).toEqual([[100,101],[200,211]]);
  }
});

it("#3268 authored root generated input and typed index in a mixed document retain their own clock",async()=>{
  const source=["nui 1",...provider,
    "for i in range(min:0,max:2,step:1){","line R=segment(start:(i*10,0),end:(i*10,10))","}",
    "instance A=M(N:100,I:1)","const N:number=1","line RootRead=from(source:R[N+R[0]#length-10])",
    "line PublicRead=from(source:A.Dynamic)"].join("\n");
  const {compiled,options,input}=await fixture(source);
  for(const result of [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(input)]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.find(g=>g.name==="RootRead")).toMatchObject({kind:"line",start:{x:10}});
    expect(result.computedGeometry.find(g=>g.name==="PublicRead")).toMatchObject({kind:"line",start:{x:101}});
  }
});

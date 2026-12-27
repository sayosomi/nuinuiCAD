import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});});
afterAll(()=>rust?.dispose());

const evaluate=async (body:readonly string[],provider?:readonly string[])=>{
  const source=["nui 1",...body].join("\n");
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3273/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3273/provider.nui"),
      savedSourceFingerprint:savedSourceFingerprintFromHost("provider:1"),normalizedSource:["nui 1",...provider].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
  const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)];
};
it.each(["generated","ordinary","literal","rootGenerated","savedGenerated"] as const)("#3273 inherited generated Module control: %s",async variant=>{
  const provider=["export module Inner(J:number){","point P=coordinate(x:J,y:1)","}",
    "export module Outer(I:number){",`instance In=Inner(J:${variant==="literal"?"42":"I"})`,"}"];
  const body=[...(variant==="savedGenerated"?['import "./provider.nui" as p']:provider),
    ...(variant==="ordinary"?[0,1,2].map(k=>`instance A${k}=Outer(I:${k})`):[
      "for k in range(min:0,max:2,step:1){",variant==="rootGenerated"?"instance A=Inner(J:k)":`instance A=${variant==="savedGenerated"?"p::":""}Outer(I:k)`,"}"])];
  for(const result of await evaluate(body,variant==="savedGenerated"?provider:undefined)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.filter(row=>row.kind==="point"&&row.name?.endsWith("P")).map(row=>row.kind==="point"?row.x:null))
      .toEqual(variant==="literal"?[42,42,42]:[0,1,2]);
  }
});
it.each([
  {mode:"threeLevels",body:["module Inner(J:number){","point P=coordinate(x:J,y:1)","}",
    "module Middle(K:number){","instance In=Inner(J:K+1)","}","module Outer(I:number){","instance Mid=Middle(K:I*10)","}",
    "for k in range(min:0,max:2,step:1){","instance A=Outer(I:k)","}"],expected:[1,11,21]},
  {mode:"localLoop",body:["module Inner(J:number){","point P=coordinate(x:J,y:1)","}",
    "module Outer(I:number){","for j in range(min:0,max:1,step:1){","instance In=Inner(J:I*10+j)","}","}",
    "for k in range(min:0,max:1,step:1){","instance A=Outer(I:k)","}"],expected:[0,1,10,11]},
  {mode:"conditional",body:["module Inner(J:number){","point P=coordinate(x:J,y:1)","}",
    "module Outer(I:number){","if(I>0){","instance In=Inner(J:I)","}","}",
    "for k in range(min:0,max:2,step:1){","instance A=Outer(I:k)","}"],expected:[1,2]},
  {mode:"localConst",body:["module Inner(J:number){","const Local:number=J*2","point P=coordinate(x:Local,y:1)","}",
    "module Outer(I:number){","const Next:number=I+1","instance In=Inner(J:Next)","}",
    "for k in range(min:0,max:2,step:1){","instance A=Outer(I:k)","}"],expected:[2,4,6]}
] as const)("#3273 preserves $mode execution context",async({body,expected})=>{
  for(const result of await evaluate(body)){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.filter(row=>row.kind==="point"&&row.name?.endsWith("P")).map(row=>row.kind==="point"?row.x:null)).toEqual(expected);
  }
});

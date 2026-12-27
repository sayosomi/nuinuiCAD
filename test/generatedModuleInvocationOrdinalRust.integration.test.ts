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
  const root={kind:"root-current" as const,documentId:documentIdFromHost("file:///3271/root.nui"),sourceRevision:9,normalizedSource:source};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>provider?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3271/provider.nui"),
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
const consumers=[
  {name:"UseP",statement:"line UseP=from(source:L[Guide#x])",expected:[0,110,220]},
  {name:"UseD",statement:"line UseD=from(source:L[distance(Base,Guide)-1])",expected:[0,110,220]},
  {name:"Use",statement:"line Use=from(source:L[I])",expected:[0,110,220]},
  {name:"Read",statement:"point Read=coordinate(x:L[I]#length,y:I)",expected:[10,111,212]},
  {name:"Measure",statement:"point Measure=coordinate(x:distance(L[I]#start,L[I]#end),y:I)",expected:[10,111,212]},
  {name:"Poly",statement:"line Poly=polyline(points:[Base,P[I]],closed:false)",expected:[0,110,220]},
  {name:"NestedIndex",statement:"line NestedIndex=from(source:L[L[I]#length-10-I*100])",expected:[0,110,220]}
] as const;
it.each(["generated","ordinary","saved-generated"].flatMap(scope=>consumers.map(c=>({scope,...c}))))(
  "#3271 $scope/$name resolves the exact invocation ordinal",async({scope,name,statement,expected})=>{
    const provider=["export module M(I:number){","point Base=coordinate(x:-1,y:0)","point Guide=coordinate(x:I,y:0)","for n in range(min:0,max:2,step:1){",
      "line L=segment(start:(I*100+n*10,0),end:(I*100+n*10,10+I*100+n))","point P=coordinate(x:I*100+n*10,y:20)","}",
      statement,"export { Dynamic:L[I] }","}"];
    const callee=scope==="saved-generated"?"p::M":"M";
    const source=[...(scope==="saved-generated"?['import "./provider.nui" as p']:provider),
      ...(scope==="ordinary"?[0,1,2].map(k=>`instance A${k}=${callee}(I:${k})`):["for k in range(min:0,max:2,step:1){",`instance A=${callee}(I:k)`,"}"])];
    for(const output of await evaluate(source,scope==="saved-generated"?provider:undefined)){
      expect(output.errors).toEqual([]);
      const shapes=output.computedGeometry.filter(row=>row.name?.endsWith(name));
      expect(shapes.map(row=>row.kind==="point"?row.x:
        name==="Poly"&&"end" in row?row.end.x:"start" in row?row.start.x:null)).toEqual(expected);
    }
  }
);
it.each([
  {mode:"moduleNested",body:["module M(I:number){","for n in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){",
    "line L=segment(start:(I*100+n*10+j,0),end:(I*100+n*10+j,10+n))","}","}","line Use=from(source:L[3])","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k)","}"],expected:[11,111,211]},
  {mode:"rootForward",body:["for k in range(min:0,max:2,step:1){","line L=segment(start:(k*10,0),end:(k*10,10+k))","}",
    "module M(source:line){","line Use=from(source:source)","}","for k in range(min:0,max:2,step:1){","instance A=M(source:L[k])","}"],expected:[0,10,20]},
  {mode:"rootNested",body:["for i in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){",
    "line L=segment(start:(i*100+j*10,0),end:(i*100+j*10,10+j))","}","}","line Use=from(source:L[3])"],expected:[110]},
  {mode:"nestedCallerLoops",body:["module M(I:number,N:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(N+n*10,0),end:(N+n*10,10+n))","}","line Use=from(source:L[I])","}",
    "for k in range(min:0,max:1,step:1){","for j in range(min:0,max:1,step:1){","instance A=M(I:k+j,N:k*1000+j*100)","}","}"],expected:[0,110,1010,1120]},
] as const)("#3271 preserves $mode ordinal scope",async({body,expected})=>{
  for(const output of await evaluate(body)){
    expect(output.errors).toEqual([]);
    expect(output.computedGeometry.filter(row=>row.kind==="line"&&row.name?.endsWith("Use")).map(row=>row.kind==="line"?row.start.x:null)).toEqual(expected);
  }
});
it("#3271 rejects ordinals outside the concrete provider even when a sibling row exists",async()=>{
  const body=["module M(I:number){","for n in range(min:0,max:2,step:1){",
    "line L=segment(start:(I*100+n*10,0),end:(I*100+n*10,10+n))","}","line Use=from(source:L[I])","}",
    "for k in range(min:0,max:2,step:1){","instance A=M(I:k*3)","}"];
  for(const output of await evaluate(body)){
    expect(output.errors).toHaveLength(2);
    expect(output.errors.every(error=>error.message.includes("evaluation-collection-index-invalid"))).toBe(true);
    expect(output.computedGeometry.filter(row=>row.name?.endsWith("Use")).every(row=>row.kind==="line"&&row.start.x===0)).toBe(true);
  }
});

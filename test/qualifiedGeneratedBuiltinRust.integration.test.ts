import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

describe("#3260 qualified generated measurement uses the definition's index and execution order",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!binary)throw Error("Missing native evaluator");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  const cases=[
    {mode:"parameter",index:"I",before:[],a:0,b:2,x:20},
    {mode:"expression",index:"I+1",before:[],a:-1,b:1,x:20},
    {mode:"local",index:"J",before:["const J:number=I+1"],a:-1,b:1,x:20},
    {mode:"fixed",index:"1",before:[],a:0,b:2,x:0},
    {mode:"invalid",index:"I",before:[],a:0,b:9,x:null},
  ] as const;
  it.each(["local-root","saved-root","local-nested","saved-nested","local-root-const","saved-root-const","local-root-forward","saved-root-forward","local-nested-forward","saved-nested-forward","local-root-const-forward","saved-root-const-forward"].flatMap(scope=>cases.map(row=>({scope,...row}))))("$scope/$mode",async({scope,index,before,a,b,x})=>{
    const body=["for i in range(min:0,max:2,step:1){","point P=coordinate(x:10+i*10,y:i*5)","line L=segment(start:(i*10,0),end:(i*10,10+i*5))","}",...before,
      `export {Dynamic:P[${index}], Path:L[${index}]}`];
    const mod=["export module M(I:number){",...body,"}"];
    const saved=scope.startsWith("saved"),nested=scope.includes("nested"),callee=saved?"Lib::M":"M",instanceKeyword=scope.includes("const")?"const instance":"instance";
    const consumer=[`${instanceKeyword} A=${callee}(I:${a})`,`${instanceKeyword} B=${callee}(I:${b})`,
      "const Dist:number=distance(A.Dynamic,B.Dynamic)",
      "point ReadConst=coordinate(x:Dist,y:0)",
      "point ReadInline=coordinate(x:distance(B.Dynamic,A.Dynamic),y:distance(A.Dynamic,A.Dynamic))",
      "point ReadProperty=coordinate(x:B.Path#length,y:0)"];
    if(scope.endsWith("forward"))consumer.push(consumer.splice(1,1)[0]!);
    const source=["nui 1",...(saved?['import "./lib.nui" as Lib']:mod),"const I:number=1","const J:number=1",
      ...(nested?["module Outer(){",...consumer,"}","instance Wrap=Outer()"]:consumer)].join("\n");
    const provider=["nui 1",...mod].join("\n");
    const root={kind:"root-current" as const,sourceRevision:33,normalizedSource:source,documentId:documentIdFromHost("file:///3260/root.nui")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3260/lib.nui"),
        normalizedSource:provider,savedSourceFingerprint:savedSourceFingerprintFromHost("3260-provider")}})}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,semantic=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:33,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,semantic)});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    const elements=compiled.document.elements,wire=buildRustEvaluationInput(elements,options);
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
      const read=(name:string)=>output.computedGeometry.find(row=>row.name.endsWith(name));
      if(x===null){expect(output.errors.length).toBeGreaterThan(0);expect(read("ReadConst")).toBeUndefined();expect(read("ReadInline")).toBeUndefined();continue;}
      const expectedDistance=x===0?0:Math.hypot(20,10);
      expect(output.errors).toEqual([]);
      expect(read("ReadConst")).toMatchObject({kind:"point",x:expectedDistance,y:0});
      expect(read("ReadInline")).toMatchObject({kind:"point",x:expectedDistance,y:0});
      expect(read("ReadProperty")).toMatchObject({kind:"point",x:x===0?15:20,y:0});
    }
  });
});

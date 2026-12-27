import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

describe("#3258 shared generated scalar carry initializer",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!binary)throw Error("Missing native evaluator");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  });
  afterAll(()=>rust?.dispose());
  const cases=[
    {label:"generated",seed:"L[1]#length",next:"Total+L[j]#length",pre:[],x:8},
    {label:"alias",seed:"Seed",next:"Total+L[j]#length",pre:["const Seed:number=L[1]#length"],x:8},
    {label:"literal",seed:"2",next:"Total+L[j]#length",pre:[],x:8},
    {label:"dynamic",seed:"L[Index-1]#length",next:"Total",pre:["const Index:number=2"],x:2},
    {label:"endpoint",seed:"L[1]#end#x",next:"Total",pre:[],x:2},
    {label:"empty",seed:"L[1]#length",next:"Total",pre:["const Empty:number[]=[]"],x:2},
    {label:"builtin",seed:"distance(L[1]#start,L[2]#end)",next:"Total",pre:[],x:3},
    {label:"ordinary",seed:"Plain#length",next:"Total",pre:["line Plain=segment(start:(0,0),end:(4,0))"],x:4},
    {label:"invalid",seed:"L[1]#unknown",next:"Total",pre:[],x:null},
    {label:"out-of-range",seed:"L[9]#length",next:"Total",pre:[],x:null},
    {label:"multiple",seed:"L[1]#length carry Other:number=L[2]#length",next:"Total",pre:[],x:2},
    {label:"outer-index",seed:"L[k]#length",next:"Total",pre:[],x:1},
    {label:"outer-binder",seed:"k",next:"Total",pre:[],x:0},
  ] as const;
  it.each(["root","example","module","saved"].flatMap(scope=>cases.map(c=>({scope,...c}))))("$scope/$label",async({scope,label,seed,next,pre,x})=>{
    const outer=label==="outer-index"||label==="outer-binder";
    const body=["for i in range(min:0,max:2,step:1){","line L=segment(start:(0,0),end:(i+1,0))","}",...pre,
      ...(outer?["for k in range(min:0,max:1,step:1){"]:[]),
      `for j in ${label==="empty"?"Empty":"range(min:0,max:2,step:1)"} carry Total:number=${seed} {`,
      `next Total=${next}`,...(label==="multiple"?["next Other=Other"]:[]),"}",
      `point Read=coordinate(x:Total,y:${label==="multiple"?"Other":"900"})`,...(outer?["}"]:[])];
    const provider=["nui 1","export module Pattern(){",...body,"}"].join("\n");
    const source=["nui 1",...(scope==="module"?["module Pattern(){",...body,"}","instance One=Pattern()"]:
      scope==="saved"?['import "./lib.nui" as Lib',"instance One=Lib::Pattern()"]:scope==="example"?["example {",...body,"}"]:body)].join("\n");
    const root={kind:"root-current" as const,sourceRevision:31,normalizedSource:source,documentId:documentIdFromHost("file:///3258/root.nui")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3258/lib.nui"),
        normalizedSource:provider,savedSourceFingerprint:savedSourceFingerprintFromHost("3258-provider")}})}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,semantic=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:31,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,semantic)});
    if(label==="invalid"){expect(compiled.diagnostics.some(d=>d.severity==="error")).toBe(true);return;}
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    const elements=compiled.document.elements,input=buildRustEvaluationInput(elements,options);
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(input)]){
      const point=output.computedGeometry.find(row=>row.name==="Read");
      if(outer){
        expect(output.errors).toEqual([]);
        expect(output.computedGeometry.filter(row=>row.kind==="point"&&row.name.endsWith("Read")).map(row=>row.kind==="point"?row.x:null)).toEqual([x,x!+1]);
      }else if(x===null){expect(output.errors.length).toBeGreaterThan(0);expect(point).toBeUndefined();}
      else{expect(output.errors).toEqual([]);expect(point).toMatchObject({kind:"point",x,y:label==="multiple"?3:900});}
    }
    if(label==="multiple"&&(scope==="root"||scope==="example")){
      const sites=[...(compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis)?.rootCarryInitializerScalarExpressionsByStatementIndex?.values()??[]].flat();
      expect(sites.map(site=>site.parameterKey)).toEqual(["carry:0","carry:1"]);
      expect(sites[0]!.span.end).toBeLessThan(sites[1]!.span.start);
    }
  });
  it.each([["7,23",23],["23,7",7],["23",23],["",1]] as const)("retains nested record carry values and canonical next order (%s)",async(input,expected)=>{
    const items=input?input.split(",").map(value=>`Pair(size:Inner(value:${value}))`).join(","):"";
    const source=["nui 1","record Inner(value:number)","record Pair(size:Inner)",`const Items:Pair[]=[${items}]`,
      "for item in Items carry last:Pair=Pair(size:Inner(value:1)){","next last=item","}",
      "const observed:number=last.size.value","point Read=coordinate(x:observed,y:0)"].join("\n");
    const root={kind:"root-current" as const,sourceRevision:32,normalizedSource:source,documentId:documentIdFromHost("file:///3258/record.nui")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>{throw Error("unexpected saved dependency");}}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,semantic=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:32,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,semantic)});
    expect(compiled.diagnostics).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing canonical document");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    const elements=compiled.document.elements,wire=buildRustEvaluationInput(elements,options);
    for(const output of [evaluateElementsReferencePayload(elements,options),await rust.evaluateInput(wire)]){
      expect(output.errors).toEqual([]);
      expect(output.computedGeometry.find(row=>row.name==="Read")).toMatchObject({kind:"point",x:expected,y:0});
    }
  });

});

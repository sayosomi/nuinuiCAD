import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {fixtureFromSource,optionsFor,createRustStdioParityClient} from "./evaluationParitySupport";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";

describe("#3166 record iteration source lexical identity",()=>{
  let rust:ReturnType<typeof createRustStdioParityClient>;
  beforeAll(()=>{
    const bin=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof bin!=="string")throw Error("missing Rust stdio");
    rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:bin});
  },120000);
  afterAll(()=>rust?.dispose());
  for(const shadow of [false,true])for(const values of ["[Pair(x:2),Pair(x:8)]","[Pair(x:8),Pair(x:2)]","[]"] as const)it(`same-file shadow=${shadow}, input=${values}`,async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)",...(shadow?["const items:Pair[]=[Pair(x:77)]"]:[]),
      "module Scan(items:Pair[]){","for item in items {","point Mark=coordinate(x:item.x,y:100)","}","}",
      `const Inputs:Pair[]=${values}`,"instance One=Scan(items:Inputs)"].join("\n"),true,true),opts=optionsFor(f);
    const expected=values==="[]"?[]:values.startsWith("[Pair(x:8)")?[8,2]:[2,8];
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual(expected);
    }
  });
  it("optional Record caller keeps explicit none and ordering despite outer name",async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)","const A:Pair=Pair(x:2)","const B:Pair=Pair(x:8)",
      "const items:Pair?[]=[Pair(x:77)]","module Scan(items:Pair?[]){","for item in items {",
      "point Mark=coordinate(x:item?.x ?? 99,y:100)","}","}","const Inputs:Pair?[]=[B,none,A]","instance One=Scan(items:Inputs)"].join("\n"),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([8,99,2]);
    }
  });
  it("nearer local namespace declaration wins over parameter, not vice versa",async()=>{
    const f=fixtureFromSource(["nui 1","record Pair(x:number)","const items:Pair[]=[Pair(x:77),Pair(x:78),Pair(x:79)]",
      "module Scan(items:Pair[]){","namespace Local{","const items:Pair[]=[Pair(x:91)]","for item in items {",
      "point Mark=coordinate(x:1,y:100)","}","}","}","const Inputs:Pair[]=[Pair(x:2),Pair(x:8)]","instance One=Scan(items:Inputs)"].join("\n"),true,true),opts=optionsFor(f);
    for(const payload of [evaluateElementsReferencePayload(f.elements,opts),await rust.evaluate(f.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([1]);
    }
  });
  it("saved provider and multiple concrete instances preserve caller ownership",async()=>{
    const library=["nui 1","export record Pair(x:number)","const items:Pair[]=[Pair(x:77)]",
      "export module Scan(items:Pair[]){","for item in items {","point Mark=coordinate(x:item.x,y:100)","}","}"].join("\n");
    const rootText=["nui 1",'import "./provider.nui" as lib',"const OneInputs:lib::Pair[]=[lib::Pair(x:2),lib::Pair(x:8)]","const TwoInputs:lib::Pair[]=[lib::Pair(x:12)]","instance One=lib::Scan(items:OneInputs)","instance Two=lib::Scan(items:TwoInputs)"].join("\n");
    const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:rootText,documentId:documentIdFromHost("file:///3166/root.nui")};
    const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3166/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3166-provider"),normalizedSource:library}}:{status:"failed",reason:"missing"}}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
    expect(context.valid).toBe(true);
    const compiled=compileDslDocument(rootText,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:1,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("expected valid document");
    const elements=compiled.document.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.includes("Mark")?[g.x]:[])).toEqual([2,8,12]);
    }
  });
});

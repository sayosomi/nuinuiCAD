import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
const points=(payload:EvaluationPayload)=>payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]);
const originalBody=[
 "namespace Origin {",
 " const Empty:number[]=[]",
 " for i in Empty carry Items:number[]=[8] {",
 "  next Items=Items",
 " }",
 " for j in Items {",
 "  point Probe=coordinate(x:5,y:0)",
 " }",
 "}"
];
const parameterizedBody=[
 "namespace Origin {",
 " for i in Seeds carry Items:number[]=[8] {",
 "  next Items=[i,i+10]",
 " }",
 " for j in Items {",
 "  point Probe=coordinate(x:j,y:Base)",
 " }",
 "}",
 "namespace Other {",
 " const Empty:number[]=[]",
 " for i in Empty carry Items:number[]=[99] {",
 "  next Items=Items",
 " }",
 " for j in Items {",
 "  point OtherProbe=coordinate(x:j,y:Base)",
 " }",
 "}"
];
describe("#3131 final scalar carry collection used by a later statement-for",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const prebuiltBinaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || !prebuiltBinaryPath) throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath});
 },120000);
 afterAll(()=>rust?.dispose());
 const assertBoth=async(elements:Parameters<typeof evaluateElementsReferencePayload>[0],options:Parameters<typeof evaluateElementsReferencePayload>[1],expected:number[][])=>{
  const ts=evaluateElementsReferencePayload(elements,options),rs=await rust.evaluate(elements,options);
  for(const payload of [ts,rs]){
   expect(payload.errors).toEqual([]);
   expect(points(payload)).toEqual(expected);
  }
 };
 it.each([false,true])("empty first loop preserves carry initialization (Module=%s)",async(module)=>{
  const source=["nui 1",...(module?["module Pattern() {",...originalBody,"}","instance One=Pattern()"]:originalBody)].join("\n");
  const fixture=fixtureFromSource(source,true,true),options=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  await assertBoth(fixture.elements,options,[[5,0]]);
 },60000);
 it.each([false,true])("final array preserves ordered binders, same carry spelling, distinct instances (saved=%s)",async(saved)=>{
  const definition=["export module Pattern(Seeds:number[],Base:number) {",...parameterizedBody,"}"];
  const callers=["instance One="+(saved?"lib::":"")+"Pattern(Seeds:[2,3],Base:11)",
    "instance Two="+(saved?"lib::":"")+"Pattern(Seeds:[],Base:22)"];
  const expected=[[3,11],[13,11],[99,11],[8,22],[99,22]];
  if(!saved){
   const fixture=fixtureFromSource(["nui 1",...definition,...callers].join("\n"),true,true);
   expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
   await assertBoth(fixture.elements,optionsFor(fixture),expected);
   return;
  }
  const source=["nui 1",'import "./provider.nui" as lib',...callers].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///fixture-3131/main.nui")};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///fixture-3131/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("fixture-3131-provider"),normalizedSource:["nui 1",...definition].join("\n")}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);expect(compiled.document).toBeTruthy();
  await assertBoth(compiled.document!.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex}),expected);
 },60000);
 it.each([false,true])("empty final scalar carry produces no iterations (Module=%s)",async(module)=>{
  const body=["const Seeds:number[]=[1]","for i in Seeds carry Items:number[]=[8] {"," next Items=[]","}","for j in Items {"," point Probe=coordinate(x:j,y:0)","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()"]:body)].join("\n"),true,true);
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  await assertBoth(fixture.elements,optionsFor(fixture),[]);
 },60000);
 it.each([false,true])("boolean array carry keeps actual binder values (Module=%s)",async(module)=>{
  const body=["const Empty:number[]=[]","for i in Empty carry Items:boolean[]=[true,false,true] {"," next Items=Items","}","for j in Items {"," const X:number=if (j) { 1 } else { 2 }"," point Probe=coordinate(x:X,y:0)","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()"]:body)].join("\n"),true,true);
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  await assertBoth(fixture.elements,optionsFor(fixture),[[1,0],[2,0],[1,0]]);
 },60000);
 it.each([false,true].flatMap(module=>[
  {module,initial:'["unused"]',next:'["","z","z","a"]',expected:["","z","z","a"]},
  {module,initial:'["a","","a"]',next:'Items',expected:["a","","a"]},
  {module,initial:'["unused"]',next:'[]',expected:[]},
 ]))("final string collection feeds the direct label ($module,$next)",async({module,initial,next,expected})=>{
  const body=["const Steps:number[]=[1]",`for i in Steps carry Items:string[]=${initial} {`,` next Items=${next}`,"}","for j in Items {"," text Label=label(text:j,anchor:(0,0))","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()","instance Two=Pattern()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture), input=buildRustEvaluationInput(fixture.elements,options);
  expect(input.propertyBindings?.[0]?.expectedType).toEqual({kind:"string"});
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="text"?[row.text]:[])).toEqual(module?[...expected,...expected]:expected);
  }
  // Both property channels must retain the actual carry type proof.
  const versions=input.bindingVersions!;
  const [carry]=versions.immutableForGroups!.flatMap(plan=>plan.collectionCarries??[]);
  expect(carry).toBeTruthy();
  for(const channel of ["propertyBindings","textPropertyBindings"] as const){
   const only={...input,propertyBindings:undefined,textPropertyBindings:undefined,[channel]:input[channel]};
   for(const id of [carry.initializerValueId,carry.nextValueId]){
    const invalid={...only,bindingVersions:{...versions,collectionValues:versions.collectionValues!.map(node=>node.valueId===id?{
     valueId:id,kind:"literal" as const,members:[{kind:"literal" as const,type:{kind:"number" as const},value:{kind:"number" as const,value:42}}]
    }:node)}};
    await expect(rust.evaluateInput(invalid)).rejects.toThrow(/scalar-payload-invalid-binding-id/);
   }
   if(module){
    const [first,second]=input[channel]!;
    const wrong={...only,[channel]:[{...first,bindingId:second.bindingId},second]};
    await expect(rust.evaluateInput(wrong)).rejects.toThrow(/scalar-payload-invalid-binding-id/);
   }
  }
 },60000);
 it.each([false,true])("simultaneous string carry swap preserves direct binder (Module=%s)",async(module)=>{
  const body=["const Steps:number[]=[1]",'for i in Steps carry A:string[]=["left"] carry B:string[]=["right","right"] {'," next A=B"," next B=A","}","for j in A {"," text First=label(text:j,anchor:(0,0))","}","for j in B {"," text Second=label(text:j,anchor:(0,0))","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="text"?[row.text]:[])).toEqual(["right","right","left"]);
  }
 },60000);
 it.each([false,true])("ordinary string collection keeps the same direct binder rule (Module=%s)",async(module)=>{
  const body=['const Items:string[]=["a","","a"]',"for j in Items {"," text Label=label(text:j,anchor:(0,0))","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="text"?[row.text]:[])).toEqual(["a","","a"]);
  }
 },60000);
 it.each([false,true])("non-collection source cannot produce a loop (Module=%s)",async(module)=>{
  const body=["const NotArray:number=3","for j in NotArray {"," point Probe=coordinate(x:0,y:0)","}"];
  const source=["nui 1",...(module?["module Pattern() {",...body,"}","instance One=Pattern()"]:body)].join("\n");
  let fixture:ReturnType<typeof fixtureFromSource>;
  try{fixture=fixtureFromSource(source,true,true)}catch(error){expect(String(error)).toContain("failed to compile");return;}
  const options=optionsFor(fixture),ts=evaluateElementsReferencePayload(fixture.elements,options),rs=await rust.evaluate(fixture.elements,options);
  for(const payload of [ts,rs]){expect(payload.errors.length).toBeGreaterThan(0);expect(points(payload)).toEqual([]);}
 },60000);
});

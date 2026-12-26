import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { createRustStdioParityClient,fixtureFromSource,optionsFor } from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
describe("#3125 typed own/other construction input used in generated geometry index",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const prebuiltBinaryPath=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof prebuiltBinaryPath!=="string"||!prebuiltBinaryPath)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath});
 },120000);afterAll(()=>rust?.dispose());
 for(const scope of ["root","module","example"] as const)for(const [x,index,y] of [
  ["0","Result#input#x+1",11],
  ["1","Result#input#x",11],
  ["0","Other#input#x",12],
  ["0","match Optional {none=>0 some Bound=>Result#input#x+Bound}",12],
  ["0","1",11]
 ] as const)it(`${scope}: ${index}`,async()=>{
  const body=["const Optional:number?=2","point Other=coordinate(x:2,y:1)","for i in range(min:0,max:3,step:1){"," point Mark=coordinate(x:0,y:i+10)","}",`point Result=coordinate(x:${x},y:Mark[${index}]#y)`];
  const source=["nui 1",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance A=M()"]:[])])].join("\n");
  const fixture=fixtureFromSource(source,true,true),opts=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors).toEqual([]);
   const result=payload.computedGeometry.find(row=>row.kind==="point"&&row.name==="Result");
   expect(result).toMatchObject({kind:"point",x:Number(x),y});
  }
 },60000);
 it("saved Module own input selects the right frame in two instances",async()=>{
  const definition=["nui 1","export module M(X:number) {","for i in range(min:0,max:3,step:1){","point Mark=coordinate(x:0,y:i+10)","}","point Result=coordinate(x:X,y:Mark[Result#input#x+1]#y)","export {Result}","}"].join("\n");
  const source=["nui 1",'import "./lib.nui" as lib',"instance A=lib::M(X:0)","instance B=lib::M(X:1)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///3125/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async(_importer,request)=>request==="./lib.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///3125/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("3125-lib"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  expect(context.valid).toBe(true);const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);expect(compiled.document).toBeTruthy();
  const elements=compiled.document!.elements,opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,opts),await rust.evaluate(elements,opts)]){
   expect(payload.errors).toEqual([]);expect(payload.computedGeometry.flatMap(row=>row.kind==="point"&&row.name==="Result"?[[row.x,row.y]]:[])).toEqual([[0,11],[1,12]]);
  }
 },60000);
 for(const scope of ["root","module","example"] as const)for(const declaration of [
  "point Result=coordinate(x:Result#input#y,y:Mark[Result#input#x]#y)",
  "point Result=coordinate(y:Mark[Result#input#x]#y)",
  "point Result=coordinate(x:99,y:Mark[Result#input#x]#y)",
  "point Result=coordinate(x:1.5,y:Mark[Result#input#x]#y)",
  "point Result=coordinate(x:-1,y:Mark[Result#input#x]#y)"
 ])it(`reject invalid input/index (${scope}): ${declaration}`,async()=>{
  const body=["for i in range(min:0,max:3,step:1){","point Mark=coordinate(x:0,y:i+10)","}",declaration];
  const source=["nui 1",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance A=M()"]:[])])].join("\n");
  let fixture:ReturnType<typeof fixtureFromSource>;
  try{fixture=fixtureFromSource(source,true,true)}catch(error){expect(String(error)).toContain("failed to compile");return;}
  const opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.filter(row=>row.kind==="point"&&row.name==="Result")).toEqual([]);
  }
 },60000);

 it("nonpublic Module input cannot be selected through an instance",async()=>{
  const source=["nui 1","module Secret() {","point Hidden=coordinate(x:1,y:0)","}","instance A=Secret()","for i in range(min:0,max:3,step:1){","point Mark=coordinate(x:0,y:i+10)","}","point Result=coordinate(x:0,y:Mark[A.Hidden#input#x]#y)"].join("\n");
  let fixture:ReturnType<typeof fixtureFromSource>;
  try{fixture=fixtureFromSource(source,true,true)}catch(error){expect(String(error)).toContain("failed to compile");return;}
  const opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors.length).toBeGreaterThan(0);expect(payload.computedGeometry.filter(row=>row.kind==="point"&&row.name==="Result")).toEqual([]);
  }
 },60000);

 for(const scope of ["root","module","example"] as const)for(const [expression,expected] of [
  ["distance(Base,Mark[Result#input#x])",11],
  ["distance(Base,Mark[Other#input#x])",12],
  ["distance(Mark[Result#input#x],Base)",11],
  ["distance(Base,Mark[match Optional {none=>0 some Bound=>Result#input#x+Bound-1}])",12],
  ["distance(Base,Mark[distance(Base,Marker)+Other#input#x])",12],
  ["distance(Base,Mark[distance(Base,Mark[Result#input#x])-10])",11],
  ["pathDistance(point2:AxisMarks[Other#input#x],path:Axis,point1:Base)",2],
  ["lineAngle(Lines[Result#input#x]#start,Axis#end)",90]
 ] as const)it(`${scope}: measurement retains checked consumer ordinal ${expression}`,async()=>{
  const body=["const Optional:number?=2","point Base=coordinate(x:0,y:0)","point Other=coordinate(x:2,y:1)","point Marker=coordinate(x:0,y:0)","line Axis=segment(start:(0,0),end:(4,0))",
    "for i in range(min:0,max:3,step:1){"," point Mark=coordinate(x:0,y:i+10)"," point AxisMarks=coordinate(x:i,y:0)"," line Lines=segment(start:(i,0),end:(i,4))","}",`point Result=coordinate(x:1,y:${expression})`];
  const source=["nui 1",...(scope==="root"?body:[scope==="module"?"module M() {":"example {",...body,"}",...(scope==="module"?["instance A=M()"]:[])])].join("\n");
  const f=fixtureFromSource(source,true,true), options=optionsFor(f);
  expect(f.compiled!.doc.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  for(const p of [evaluateElementsReferencePayload(f.elements,options),await rust.evaluate(f.elements,options)]){
   expect(p.errors).toEqual([]);
   expect(p.computedGeometry.find(row=>row.kind==="point"&&row.name==="Result")).toMatchObject({kind:"point",x:1,y:expected});
  }
 },60000);
});

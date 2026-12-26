import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
const sourceBody=(index:string,ownX:number,otherX=2)=>[
 "const Optional:number?=2",`point Other=coordinate(x:${otherX},y:1)`,
 "for i in range(min:0,max:3,step:1){"," point Mark=coordinate(x:0,y:i+10)","}",
 `point Result=coordinate(x:${ownX},y:${index})`
];
const wrap=(scope:string,body:string[])=>["nui 1",...(scope==="Root"?body:[scope==="Example"?"example {":"module M(){",...body,"}",...(scope==="Module"?["instance One=M()"]:[])])].join("\n");
describe("#3143 nested generated construction input as an occurrence index",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const prebuiltBinaryPath=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof prebuiltBinaryPath!=="string"||!prebuiltBinaryPath)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const scope of ["Root","Example","Module"])for(const [inner,x,expected] of [
  ["1",0,11],["Result#input#x",1,11],["Other#input#x",0,12],
  ["match Optional {none=>0 some Bound=>Bound}",0,12],
  ["if (true) {1} else {3}",0,11]
 ] as const)it(`${scope}: nested ${inner}`,async()=>{
  const body=sourceBody(`Mark[Mark[${inner}]#input#y-10]#y`,x);
  const fixture=fixtureFromSource(wrap(scope,body),true,true),options=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]).at(-1)).toEqual([x,expected]);
  }
 },60000);
 it.each(["Root","Example","Module"])("direct generated input control %s",async(scope)=>{
  const fixture=fixtureFromSource(wrap(scope,sourceBody("Mark[Other#input#x]#input#y",0)),true,true),opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]).at(-1)).toEqual([0,12]);
  }
 },60000);
 for(const scope of ["Root","Example","Module"])for(const invalid of ["-1","4","1.5"])it(`${scope}: invalid inner index ${invalid}`,async()=>{
  const fixture=fixtureFromSource(wrap(scope,sourceBody(`Mark[Mark[${invalid}]#input#y-10]#y`,0)),true,true),opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors.length).toBeGreaterThan(0);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual(scope==="Module"?[]:[[2,1],[0,10],[0,11],[0,12],[0,13]]);
  }
 },60000);
 it("saved Module with different inner indices uses the right concrete generated slot",async()=>{
  const definition=["nui 1","export module M(N:number){",...sourceBody("Mark[Mark[Other#input#x]#input#y-10]#y",0).map(row=>row.replace("x:2,y:1","x:N,y:1")),"}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"instance One=lib::M(N:1)","instance Two=lib::M(N:3)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///fixture-3143/main.nui")};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///fixture-3143/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("fixture-3143-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);expect(compiled.document).toBeTruthy();
  const elements=compiled.document!.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual([[1,1],[0,10],[0,11],[0,12],[0,13],[0,11],[3,1],[0,10],[0,11],[0,12],[0,13],[0,13]]);
  }
 },60000);
 it.each(["Root","Example","Module"])("nested typed const and inactive branch retain input slot %s",async(scope)=>{
  const body=sourceBody("Read",0);
  body.splice(body.length-1,0,"const Read:number=if (true) {Mark[Mark[1]#input#y-10]#y} else {Mark[Mark[99]#input#y-10]#y}");
  const fixture=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]).at(-1)).toEqual([0,11]);
  }
 },60000);
 it.each(["Root","Example","Module"])("unknown input is rejected in nested ordinal %s",async(scope)=>{
  const source=wrap(scope,sourceBody("Mark[Mark[1]#input#unknown-10]#y",0));
  expect(()=>fixtureFromSource(source,true,true)).toThrow(/construction-input-unknown|numeric-binding-unresolved|module-unknown-geometry-property/);
 });
 it.each(["Root","Example","Module"])("qualified independent namespaces with same template names %s",async(scope)=>{
  const body=["namespace A {"," for i in range(min:0,max:3,step:1) {","  point Mark=coordinate(x:0,y:i+10)"," }","}","namespace B {"," for i in range(min:0,max:3,step:1) {","  point Mark=coordinate(x:0,y:i+20)"," }","}","point First=coordinate(x:0,y:A::Mark[A::Mark[1]#input#y-10]#y)","point Second=coordinate(x:0,y:B::Mark[B::Mark[2]#input#y-20]#y)"];
  const fixture=fixtureFromSource(wrap(scope,body),true,true),opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[]).slice(-2)).toEqual([[0,11],[0,22]]);
  }
 },60000);
 it("a caller cannot read a private input through a Module export in an ordinal",()=>{
  const source=["nui 1","module M(){"," point Secret=coordinate(x:1,y:2)"," export { Public:Secret }","}","instance One=M()","for i in range(min:0,max:2,step:1){"," point Mark=coordinate(x:0,y:i+10)","}","point Result=coordinate(x:0,y:Mark[One.Public#input#x]#y)"].join("\n");
  expect(()=>fixtureFromSource(source,true,true)).toThrow(/construction-input-|numeric-binding-unresolved|module-unknown-geometry-property|module-invalid/);
 });
 for(const scope of ["Root","Example","Module"])for(const [arg,code] of [["distance","construction-input-omitted"],["enabled","construction-input-unsupported"]] as const)it(`${scope}: ${code} in nested ordinal`,()=>{
  const body=["line Guide=segment(start:(0,0),end:(100,0))","for i in range(min:0,max:2,step:1) {"," point Mark=onLine(from:Guide#end,ratio:0.5)","}",`point Result=coordinate(x:0,y:Mark[Mark[1]#input#${arg}]#y)`];
  expect(()=>fixtureFromSource(wrap(scope,body),true,true)).toThrow(new RegExp(code+"|numeric-binding-unresolved|module-unknown-geometry-property"));
 });
 it.each(["Root","Example","Module"])("wrong type for inner ordinal %s",scope=>{
  expect(()=>fixtureFromSource(wrap(scope,sourceBody("Mark[Mark[true]#input#y-10]#y",0)),true,true)).toThrow(/index-type|type-mismatch|numeric-binding-unresolved/);
 });
 it.each(["Root","Example","Module"])("cyclic own input cannot be evaluated %s",async(scope)=>{
  const source=wrap(scope,sourceBody("Mark[Mark[Result#input#y]#input#y-10]#y",0));
  let fixture:ReturnType<typeof fixtureFromSource>;
  try{fixture=fixtureFromSource(source,true,true)}catch(error){expect(String(error)).toMatch(/parity source failed to compile/);return;}
  const opts=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,opts),await rust.evaluate(fixture.elements,opts)])expect(payload.errors.length).toBeGreaterThan(0);
 },60000);
});

import {dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {afterAll,beforeAll,describe,expect,inject,it} from "vitest";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {buildRustEvaluationInput} from "../src/geometry/rustEvaluationInput";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient,fixtureFromSource,optionsFor} from "./evaluationParitySupport";
const repoRoot=join(dirname(fileURLToPath(import.meta.url)),"..");
describe("#3117 final geometry carry property in authored numeric arguments",()=>{
 let rust:ReturnType<typeof createRustStdioParityClient>;
 beforeAll(()=>{
  const prebuiltBinaryPath=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof prebuiltBinaryPath!=="string"||!prebuiltBinaryPath)throw new Error("missing immutable Rust stdio");
  rust=createRustStdioParityClient(repoRoot,{prebuiltBinaryPath});
 },120000);
 afterAll(()=>rust?.dispose());
 for(const module of [false,true])for(const steps of ["[]","[1,2]"])for(const alias of [false,true])it(`Point Module=${module} Steps=${steps} alias=${alias}`,async()=>{
  const body=["const Seed:point=coordinate(x:3,y:4)","const New:point=coordinate(x:12,y:22)",`const Steps:number[]=${steps}`,"for i in Steps carry Pos:point=Seed {"," next Pos=New","}",...(alias?["const Read:number=Pos#x+Pos#y"]:[]),`point Result=coordinate(x:${alias?"Read":"Pos#x+Pos#y"},y:0)`];
  const fixture=fixtureFromSource(["nui 1",...(module?["module M(){",...body,"}","instance One=M()","instance Two=M()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture),input=buildRustEvaluationInput(fixture.elements,options);

  expect(fixture.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const expected=steps==="[]"?7:34;
  const verify=(payload:ReturnType<typeof evaluateElementsReferencePayload>)=>{
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual(module?[[expected,0],[expected,0]]:[[expected,0]]);
  };
  verify(evaluateElementsReferencePayload(fixture.elements,options));
  verify(await rust.evaluate(fixture.elements,options));
  if(!alias){
   const entries=input.scalarExpressionPayload!.numericBindings!;
   const entry=entries[0]!;
   const expr=entry.typedExpression!;
   if(expr.kind!=="binary"||expr.left.kind!=="geometryProperty")throw new Error("missing carry property");
   const left=expr.left, id=left.geometryCarryBindingId!;
   expect(id).toBeTruthy();
   const second=entries[1]?.typedExpression;
   const otherId=second?.kind==="binary"&&second.left.kind==="geometryProperty"?second.left.geometryCarryBindingId:undefined;
   for(const mutation of [
    {...left,geometryCarryBindingId:"unowned"},
    {...left,geometryCarryBindingId:undefined,geometryValueBinderId:id},
    {...left,geometryValueBinderId:id},
    {...left,property:"length"},
    {...left,geometryCarryPointKey:"start"},
    ...(module?[{...left,geometryCarryBindingId:otherId}]:[])
   ]){
    const invalid={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,numericBindings:[{...entry,typedExpression:{...expr,left:mutation}},...entries.slice(1)]}};
    await expect(rust.evaluateInput(invalid)).rejects.toThrow(/numeric-binding-payload-invalid/);
   }
  }
 },60000);
 it.each([false,true])("active and final carry references inside a nested loop (Module=%s)",async(module)=>{
  const body=["const Seed:point=coordinate(x:3,y:4)","const New:point=coordinate(x:12,y:22)","for outer in range(min:0,max:1,step:1) {"," for i in range(min:0,max:1,step:1) carry Pos:point=Seed {","  point Active=coordinate(x:Pos#x,y:outer)","  next Pos=New"," }"," point Final=coordinate(x:Pos#x,y:outer+10)","}"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module M(){",...body,"}","instance One=M()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture);
  expect(fixture.compiled!.doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual([[3,0],[12,0],[12,10],[3,1],[12,1],[12,11]]);
  }
 },60000);
 it.each([false,true].flatMap(module=>["line","path"].map(kind=>({module,kind}))))("line/path carry length and endpoint angles $module $kind",async({module,kind})=>{
  const body=[`const Seed:${kind}=segment(start:(1,2),end:(4,2))`,`const New:${kind}=segment(start:(4,5),end:(10,5))`,`for i in range(min:0,max:0,step:1) carry Shape:${kind}=Seed {`," next Shape=New","}","point Result=coordinate(x:Shape#length+Shape#start#x,y:Shape#endAngleDeg)"];
  const fixture=fixtureFromSource(["nui 1",...(module?["module M(){",...body,"}","instance One=M()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual([[10,180]]);
  }
  const input=buildRustEvaluationInput(fixture.elements,options),entries=input.scalarExpressionPayload!.numericBindings!;
  const target=entries.find(row=>row.parameterKey==="x")!;
  const expr=target.typedExpression!;
  if(expr.kind!=="binary"||expr.right.kind!=="geometryProperty")throw new Error("missing line endpoint");
  const bad={...expr.right,geometryCarryPointKey:"center"},span=expr.right.span;
  const invalid={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,
   numericBindings:entries.map(row=>row===target?{...target,typedExpression:{...expr,right:bad}}:row),
   geometryCarryPropertyReads:input.scalarExpressionPayload!.geometryCarryPropertyReads!.map(row=>row.elementId===target.elementId&&row.parameterKey===target.parameterKey&&row.start===span.start?{...row,pointKey:"center"}:row)
  }};
  await expect(rust.evaluateInput(invalid)).rejects.toThrow(/numeric-binding-payload-invalid/);
 },60000);
 it("saved Module keeps separate final geometry carry values for each concrete instance",async()=>{
  const definition=["nui 1","export module M(N:number){"," const Seed:point=coordinate(x:N,y:4)"," const New:point=coordinate(x:N+10,y:22)"," for i in range(min:0,max:0,step:1) carry Pos:point=Seed {","  next Pos=New"," }"," point Result=coordinate(x:Pos#x,y:Pos#y)","}"].join("\n");
  const source=["nui 1",'import "./provider.nui" as lib',"instance One=lib::M(N:3)","instance Two=lib::M(N:30)"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:1,normalizedSource:source,documentId:documentIdFromHost("file:///fixture-3117/main.nui")};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
   loader:{loadSavedDependency:async(_importer,request)=>request==="./provider.nui"?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///fixture-3117/provider.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("fixture-3117-provider"),normalizedSource:definition}}:{status:"failed",reason:"missing"}}});
  const artifact=graph.nodes.get(root.documentId)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));expect(context.valid).toBe(true);
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context,namespaceTransition:true,stagedRootScalarReferenceRoles:true});
  expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);expect(compiled.document).toBeTruthy();
  const elements=compiled.document!.elements,options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document!.evaluationLimitIndex});
  for(const payload of [evaluateElementsReferencePayload(elements,options),await rust.evaluate(elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[[row.x,row.y]]:[])).toEqual([[13,22],[40,22]]);
  }
 },60000);
 it("a nested carry cannot escape the owning loop scope or become an iteration reference",async()=>{
  const body=["const Seed:point=coordinate(x:3,y:4)","for outer in range(min:0,max:0,step:1) {"," for i in range(min:0,max:0,step:1) carry Inner:point=Seed {","  next Inner=Inner"," }"," point Local=coordinate(x:Inner#x,y:0)","}","for j in range(min:0,max:0,step:1) carry Outer:point=Seed {"," next Outer=Outer","}","point Outside=coordinate(x:Outer#x,y:0)"];
  const fixture=fixtureFromSource(["nui 1",...body].join("\n"),true,true);
  const options=optionsFor(fixture),input=buildRustEvaluationInput(fixture.elements,options);
  expect((await rust.evaluateInput(input)).errors).toEqual([]);
  const entries=input.scalarExpressionPayload!.numericBindings!;
  const [inner,outer]=entries.filter(row=>row.typedExpression?.kind==="geometryProperty");
  if(inner.typedExpression?.kind!=="geometryProperty"||outer.typedExpression?.kind!=="geometryProperty")throw new Error("missing carry references");
  const innerId=inner.typedExpression.geometryCarryBindingId,outerExpression=outer.typedExpression;
  const invalid={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,numericBindings:entries.map(row=>row===outer?{...outer,typedExpression:{...outerExpression,geometryCarryBindingId:innerId}}:row)}};
  await expect(rust.evaluateInput(invalid)).rejects.toThrow(/numeric-binding-payload-invalid/);
 },60000);
 const scopedCarryBody=(firstName:string,secondName:string,conditional:boolean,qualified:boolean)=>[
  "const Seed:point=coordinate(x:10,y:1)","const Other:point=coordinate(x:80,y:2)",
  conditional?"if (true) {":"namespace A {",
  ` for i in range(min:0,max:0,step:1) carry ${firstName}:point=Seed {`,`  next ${firstName}=${firstName}`," }",
  ` point First=coordinate(x:${firstName}#x,y:0)`,conditional?"} else {":"}\nnamespace B {",
  ` for j in range(min:0,max:0,step:1) carry ${secondName}:point=Other {`,`  next ${secondName}=${secondName}`," }",
  ` point Second=coordinate(x: ${qualified?`::A::${firstName}`:secondName}#x,y:0)`,"}"
 ];
 it.each([false,true].flatMap(module=>[false,true].map(sameName=>({module,sameName}))))("pure namespace receipts distinguish peer carries ($module,$sameName)",async({module,sameName})=>{
  const body=scopedCarryBody("Start",sameName?"Start":"End",false,false);
  const fixture=fixtureFromSource(["nui 1",...(module?["module M(){",...body,"}","instance One=M()"]:body)].join("\n"),true,true);
  const options=optionsFor(fixture),input=buildRustEvaluationInput(fixture.elements,options);
  const real=await rust.evaluateInput(input);
  expect(real.errors).toEqual([]);
  expect(real.computedGeometry.flatMap(row=>row.kind==="point"?[row.x]:[])).toEqual([10,80]);
  const entries=input.scalarExpressionPayload!.numericBindings!,receipts=input.scalarExpressionPayload!.geometryCarryPropertyReads!;
  expect(receipts).toHaveLength(2);
  const [first,second]=entries.filter(row=>row.typedExpression?.kind==="geometryProperty");
  if(first.typedExpression?.kind!=="geometryProperty"||second.typedExpression?.kind!=="geometryProperty")throw new Error("missing namespace carries");
  const mutated={...second.typedExpression,geometryCarryBindingId:first.typedExpression.geometryCarryBindingId};
  const invalid={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,numericBindings:entries.map(row=>row===second?{...second,typedExpression:mutated}:row)}};
  await expect(rust.evaluateInput(invalid)).rejects.toThrow(/numeric-binding-payload-invalid/);
  await expect(rust.evaluateInput({...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,geometryCarryPropertyReads:undefined}})).rejects.toThrow(/numeric-binding-payload-invalid/);
  await expect(rust.evaluateInput({...invalid,scalarExpressionPayload:{...invalid.scalarExpressionPayload,geometryCarryPropertyReads:[...receipts,{...receipts[1]!,bindingId:first.typedExpression.geometryCarryBindingId!}]}})).rejects.toThrow(/numeric-binding-payload-invalid/);
 },60000);
 it("an explicitly qualified carry across pure namespaces remains legal",async()=>{
  const fixture=fixtureFromSource(["nui 1",...scopedCarryBody("Start","End",false,true)].join("\n"),true,true);
  const options=optionsFor(fixture);
  for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)]){
   expect(payload.errors).toEqual([]);
   expect(payload.computedGeometry.flatMap(row=>row.kind==="point"?[row.x]:[])).toEqual([10,10]);
  }
 },60000);
 it.each([false,true])("inactive sibling conditional branch is never a legal carry owner (Module=%s)",async(module)=>{
  const body=scopedCarryBody("Start","End",true,false);
  const fixture=fixtureFromSource(["nui 1",...(module?["module M(){",...body,"}","instance One=M()"]:body)].join("\n"),true,true);
  const input=buildRustEvaluationInput(fixture.elements,optionsFor(fixture));
  const real=await rust.evaluateInput(input);expect(real.errors).toEqual([]);
  const [first,second]=input.scalarExpressionPayload!.numericBindings!.filter(row=>row.typedExpression?.kind==="geometryProperty");
  if(first.typedExpression?.kind!=="geometryProperty"||second.typedExpression?.kind!=="geometryProperty")throw new Error("missing branch carries");
  const id=first.typedExpression.geometryCarryBindingId!, mutated={...second.typedExpression,geometryCarryBindingId:id};
  const invalid={...input,scalarExpressionPayload:{...input.scalarExpressionPayload!,
    numericBindings:input.scalarExpressionPayload!.numericBindings.map(row=>row===second?{...second,typedExpression:mutated}:row),
    // Even if a bad compiler asserts a different binding, native must
    // reject a value from a different branch of the concrete parent.
    geometryCarryPropertyReads:input.scalarExpressionPayload!.geometryCarryPropertyReads!.map(row=>row.elementId===second.elementId?{...row,bindingId:id}:row)
  }};
  await expect(rust.evaluateInput(invalid)).rejects.toThrow(/numeric-binding-payload-invalid/);
 },60000);
});

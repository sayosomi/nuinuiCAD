import {afterAll,beforeAll,expect,inject,it} from "vitest";
import {compileFreshCanonicalText,isLastGoodDslDocument} from "@nuinuicad/nui-language/document";
import {compileDslDocument,createModuleRuntimeContext} from "@nuinuicad/nui-language";
import {analyzeMultiDocumentModuleSemantics,buildMultiDocumentImportGraph,documentIdFromHost,moduleDeclarationContributor,savedSourceFingerprintFromHost} from "@nuinuicad/nui-language/workspace";
import {buildEvaluationOptions} from "../src/geometry/productionEvaluationContext";
import {prepareRustEvaluation} from "../src/geometry/rustEvaluationRunner";
import {evaluateElementsReferencePayload} from "../src/geometry/evaluationEngine";
import {createRustStdioParityClient} from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("missing prebuilt Rust evaluator");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
},120000);
afterAll(()=>rust?.dispose());

const fixture=(scope:"root"|"example",mode:"seed"|"next"|"zero-next"|"zero-seed"|"inactive"|"active")=>{
  const operand="A.Dynamic#length";
  const empty=mode.startsWith("zero"),seed=mode==="seed"||mode==="zero-seed";
  const body=["const instance A=M(I:1)","const instance Decoy=M(I:2)","const Empty:number[]=[]",
    `for j in ${empty?"Empty":"range(min:0,max:1,step:1)"} carry Total:number=${seed?operand:"0"} {`,
    `next Total=${seed?"Total":mode==="inactive"?`if(false){Decoy.Dynamic#length}else{7}`:mode==="active"?`if(true){${operand}}else{Decoy.Dynamic#length}`:operand}`,
    "}","point Read=coordinate(x:Total,y:900)"];
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    ...(scope==="root"?body:["example {",...body,"}"])].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const options=buildEvaluationOptions({compiledDocument:compiled});
  const prepared=prepareRustEvaluation(compiled.document.elements,options);
  expect(prepared.rustEligible).toBe(true);
  return {compiled,options,prepared};
};
for(const scope of ["root","example"] as const)for(const mode of ["seed","next","zero-next","zero-seed","inactive","active"] as const)it(`#3265 actual ordinary carry phase ${scope} ${mode}`,async()=>{
  const {compiled,options,prepared}=fixture(scope,mode);
  const wire=prepared.input.scalarExpressionPayload?.conditionalDependencyGraph?.moduleDemand;
  const phase=wire?.carryPhases.find(row=>row.instanceId===null);
  expect(phase).toBeDefined();
  const selected=mode!=="zero-next"&&mode!=="inactive";
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluateInput(prepared.input)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:mode==="zero-next"?0:mode==="inactive"?7:11,y:900});
    const rows=payload.forGroupGeneratedRows?.filter(row=>compiled.document.elements.find(e=>e.id===row.templateElementId)?.name==="L"&&
      payload.computedGeometry.some(g=>g.elementId===row.generatedElementId))??[];
    expect(rows.map(row=>row.iterationIndex)).toEqual(selected?[1]:[]);
  }
});
it("#3265 rejects forged ordinary phase identities without treating a root loop as sparse",async()=>{
  const {prepared}=fixture("root","seed");
  const corrupt=(mutate:(wire:NonNullable<NonNullable<NonNullable<typeof prepared.input.scalarExpressionPayload>["conditionalDependencyGraph"]>["moduleDemand"]>)=>void)=>{
    const input=structuredClone(prepared.input);
    const wire=input.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
    mutate(wire);
    return rust.evaluateInput(input);
  };
  await expect(corrupt(wire=>{wire.carryPhases=wire.carryPhases.filter(phase=>phase.instanceId!==null);})).rejects.toThrow(/carry phase/);
  await expect(corrupt(wire=>{wire.carryPhases=wire.carryPhases.map(phase=>phase.instanceId===null?{...phase,instanceId:wire.sparseInstanceIds[0]!}:phase);})).rejects.toThrow(/carry phase/);
  await expect(corrupt(wire=>{wire.carryPhases=wire.carryPhases.map(phase=>phase.instanceId===null?{...phase,nextEndpointId:"binding:forged"}:phase);})).rejects.toThrow(/carry phase/);
});

it("#3265 saved sparse provider, nested next and distinct carry slots",async()=>{
    const source=["nui 1",'import "./lib.nui" as lib',"const instance A=lib::M(I:0)","const instance B=lib::M(I:2)",
      "for j in range(min:0,max:1,step:1) carry Left:number=A.Dynamic#length carry Right:number=B.Dynamic#length {",
      "for k in range(min:0,max:0,step:1) carry Inner:number=B.Fixed#end#y {",
      "next Inner=Inner+A.Plain#length","}","next Left=Left+Inner","next Right=Right+A.Dynamic#length",
      "}","point Read=coordinate(x:Left,y:Right)"].join("\n");
    const id=documentIdFromHost("file:///carry/root.nui");
    const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:9,normalizedSource:source},
      stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
        kind:"dependency-saved",documentId:documentIdFromHost("file:///carry/lib.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("lib:1"),
        normalizedSource:["nui 1","export module M(I:number){","line Plain=segment(start:(0,0),end:(7,0))","for i in range(min:0,max:2,step:1){","line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I],Fixed:L[2],Plain }","}"].join("\n")}})}});
    const artifact=graph.nodes.get(id)!.artifact;
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:9,assignedStatementIds:artifact.statementIdByStatementIndex,
      stagedRootScalarReferenceRoles:true,moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}))});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("Missing saved graph");
    const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined});
    for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
      expect(payload.errors).toEqual([]);
      expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:48,y:32});
    }
  });

it("ordinary root scalar carry can demand a published scalar without its unused sibling",async()=>{
  const source=["nui 1","module M(good:number,bad:number){","const N:number=good","const Bad:number=bad","export { N,Bad }","}",
    "const instance I=M(good:4,bad:1/0)","for i in range(min:0,max:1,step:1) carry Total:number=I.N {",
    "next Total=Total+I.N","}","point Read=coordinate(x:Total,y:0)"].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const options=buildEvaluationOptions({compiledDocument:compiled});
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluate(compiled.document.elements,options)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:12,y:0});
  }
});

it.each(["iteration","incoming"] as const)("ordinary carry activates the exact sparse provider per actual %s guard",async guard=>{
  const source=["nui 1","module M(I:number,bad:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i+bad))","}","export { Dynamic:L[I] }","}",
    "const instance A=M(I:1,bad:0)","const instance Decoy=M(I:2,bad:1/0)",
    "for j in range(min:0,max:1,step:1) carry Total:number=0 {",
    `next Total=if(${guard==="iteration"?"j==0":"Total==0"}){1}else{A.Dynamic#length}`,
    "}","point Read=coordinate(x:Total,y:0)"].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const options=buildEvaluationOptions({compiledDocument:compiled});
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,options),await rust.evaluate(compiled.document.elements,options)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:11,y:0});
    expect(payload.computedGeometry.filter(g=>g.kind==="line").map(g=>g.length)).toEqual([11]);
  }
});

it.each((["root","example","module"] as const).flatMap(scope=>(["dependent","seed","next"] as const).map(mode=>({scope,mode}))))("ordinary nested carry owns $scope parent occurrence with $mode",async ({scope,mode})=>{
  const body=["const instance A=M(I:1)","for k in range(min:0,max:1,step:1){",
    `for j in range(min:0,max:1,step:1) carry Total:number=${mode==="dependent"?"k+A.Dynamic#length":mode==="seed"?"A.Dynamic#length":"0"} {`,`next Total=Total${mode==="next"?"+A.Dynamic#length":""}`,"}",
    "point Read=coordinate(x:Total,y:900)","}"];
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    ...(scope==="root"?body:[scope==="module"?"module Caller(){":"example {",...body,"}",...(scope==="module"?["instance Use=Caller()"]:[])])].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const opts=buildEvaluationOptions({compiledDocument:compiled});
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.flatMap(g=>g.kind==="point"&&g.name?.endsWith("Read")?[g.x]:[])).toEqual(mode==="dependent"?[11,12]:mode==="seed"?[11,11]:[22,22]);
  }
});
it("ordinary Module caller carries a sparse inner instance value",async()=>{
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    "module Caller(){","const instance A=M(I:1)","for k in range(min:0,max:1,step:1) carry Total:number=A.Dynamic#length {",
    "next Total=Total+A.Dynamic#length","}","point Read=coordinate(x:Total,y:900)","}","instance Use=Caller()"].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const opts=buildEvaluationOptions({compiledDocument:compiled});
  const prepared=prepareRustEvaluation(compiled.document.elements,opts);
  const phase=prepared.input.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!.carryPhases.find(row=>row.scalarCarry)!;
  expect(phase.instanceId).not.toBeNull();
  for(const change of [{instanceId:null},{instanceId:"wrong"},{scalarCarry:undefined}]){
    const forged=structuredClone(prepared.input);
    const wire=forged.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
    wire.carryPhases=wire.carryPhases.map(row=>row.bindingId===phase.bindingId?{...row,...change}:row);
    await expect(rust.evaluateInput(forged)).rejects.toThrow(/carry phase/);
  }
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:33,y:900});
  }
});

it.each(["root","example","module"] as const)("ordinary %s carry follows a lazy geometry alias to the selected sparse provider",async scope=>{
  const body=["const instance A=M(I:1)","const Local:line=A.Dynamic","for j in range(min:0,max:1,step:1) carry Total:number=Local#length {",
    "next Total=Total+Local#length","}","point Read=coordinate(x:Total,y:900)"];
  const source=["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    ...(scope==="root"?body:[scope==="module"?"module Caller(){":"example {",...body,"}",...(scope==="module"?["instance Use=Caller()"]:[])])].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const opts=buildEvaluationOptions({compiledDocument:compiled});
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
    expect(payload.errors).toEqual([]);
    expect(payload.computedGeometry.find(g=>g.kind==="point"&&g.name==="Read")).toMatchObject({x:33,y:900});
    expect(payload.computedGeometry.filter(g=>g.kind==="line").map(g=>g.length)).toEqual([11]);
  }
});

it("unproved alias selector cannot spin an ordinary carry scheduler or admit an unselected provider",async()=>{
  const compiled=compileFreshCanonicalText(["nui 1","module M(I:number){","for i in range(min:0,max:2,step:1){",
    "line L=segment(start:(i*10,0),end:(i*10,10+i))","}","export { Dynamic:L[I] }","}",
    "const instance A=M(I:5)","const Local:line=A.Dynamic","for j in range(min:0,max:1,step:1) carry Total:number=Local#length {",
    "next Total=Total+Local#length","}","point Read=coordinate(x:Total,y:900)"].join("\n"),true,true).doc;
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("No compiled document");
  const opts=buildEvaluationOptions({compiledDocument:compiled});
  for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluate(compiled.document.elements,opts)]){
    expect(payload.errors.length).toBeGreaterThan(0);
    expect(payload.computedGeometry.filter(g=>g.kind==="line"||g.name==="Read")).toEqual([]);
  }
});

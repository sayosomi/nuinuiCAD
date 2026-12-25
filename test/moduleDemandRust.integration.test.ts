import {canvasAuthoredPaintOrder} from "../src/components/canvasDrawOrder";
import {buildOutputPlan} from "../src/output/outputCore";
import {projectCanvasLayerPresentation} from "../src/model/canvasLayerPresentation";
import {referencePickCandidateForSelectedElement} from "../src/model/referencePickCandidates";
import {indexGeneratedCanvasSelection} from "../src/model/generatedCanvasSelection";
import {evaluateElements} from "../src/geometry/evaluate";
// @vitest-environment node
import { afterAll,beforeAll,expect,inject,it } from "vitest";
import { compileFreshCanonicalText,isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust,prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust:ReturnType<typeof createRustStdioParityClient>;
beforeAll(()=>{
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string")throw Error("expected actual Rust binary");
  rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
},125_000);
afterAll(()=>rust?.dispose());

it("#2941 native demand controls execution, not just geometry publication",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(used: number, unused: number) {",
    "  point Tip = coordinate(x: used, y: 0)",
    "  point Other = coordinate(x: unused, y: 1)",
    "  export { Tip }",
    "}",
    "instance A = Producer(used: 4, unused: 1 / 0)",
    "instance B = Producer(used: 10, unused: 11)",
    "point Reader = offset(from: A.Tip, dx: 1, dy: 2)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements;
  const instance=(name:string)=>elements.find(element=>element.name===name)!.id;
  const a=instance("A"),b=instance("B");
  const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
  const member=(call:string,name:string)=>elements.find(element=>element.name===name&&
    snapshots.find(snapshot=>snapshot.instanceId===call)!.descendantIds.includes(element.id))!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),
    // Internal test seam until the approved DSL is exposed in stage 6.
    calculationOnlyModuleIds:new Set([a])};
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const wire=prepared.input.scalarExpressionPayload?.conditionalDependencyGraph?.moduleDemand;
  expect(wire?.sparseInstanceIds).toEqual([a]);
  const bindings=compiled.bindingAnalysis!.catalog.bindings;
  const used=wire!.bindingOwners.find(row=>bindings.find(binding=>binding.id===row.bindingId)?.name==="used")!.bindingId;
  const unused=wire!.bindingOwners.find(row=>bindings.find(binding=>binding.id===row.bindingId)?.name==="unused")!.bindingId;
  const omitted=structuredClone(prepared.input);
  const omittedWire=omitted.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
  omittedWire.bindingOwners=omittedWire.bindingOwners.filter(row=>row.bindingId!==unused);
  await expect(rust.evaluateInput(omitted)).rejects.toThrow(/incomplete calculation-only runtime binding partition/);
  const duplicated=structuredClone(prepared.input);
  const duplicateWire=duplicated.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
  duplicateWire.ordinaryBindingIds=[...duplicateWire.ordinaryBindingIds,unused];
  await expect(rust.evaluateInput(duplicated)).rejects.toThrow(/invalid ordinary module-demand binding partition/);
  const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  expect(reference.errors).toEqual([]);
  expect(reference.computedGeometry.get(instance("Reader"))).toMatchObject({kind:"point",x:5,y:2});
  expect(reference.computedGeometry.has(member(a,"Other"))).toBe(false);
  expect([...reference.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
  expect(result.errors).toEqual([]);
  expect(result.computedGeometry.get(instance("Reader"))).toMatchObject({kind:"point",x:5,y:2});
  expect(result.computedGeometry.has(member(a,"Other"))).toBe(false);
  expect(result.computedGeometry.get(member(b,"Other"))).toMatchObject({kind:"point",x:11,y:1});
  expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===used)).toBe(true);
  expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
});

it.each([true,false])("#2941 actual native branch demand only executes the selected argument (%s)",async choose=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    `point Control = coordinate(x: ${choose?1:-1}, y: 0)`,
    "const choose: boolean = Control#x > 0",
    "module Producer(flag: boolean, first: number, second: number) {",
    "  const Selected: line = if (flag) { segment(start: (0, 0), end: (first, 0)) } else { segment(start: (0, 0), end: (second, 0)) }",
    "  export { Selected }",
    "}",
    `instance A = Producer(flag: choose, first: ${choose?"5":"1 / 0"}, second: ${choose?"1 / 0":"7"})`,
    "point Reader = offset(from: A.Selected#end, dx: 1, dy: 0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements;
  const id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("A")])};
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
  expect(result.errors).toEqual([]);
  expect(result.geometryValueErrors??[]).toEqual([]);
  expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:choose?6:8,y:0});
  const reference=evaluateElements(elements,options);
  expect(reference.errors).toEqual([]);
  expect(reference.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:choose?6:8,y:0});
  const owned=compiled.typedDependencyGraph!.moduleBindingOwnerById!;
  const binding=(name:string)=>compiled.bindingAnalysis!.catalog.bindings.find(binding=>
    owned.get(binding.id)===id("A")&&binding.name===name)!.id;
  const history=[...result.computedScalarBindingVersions!.values()];
  expect(history.some(version=>version.bindingId===binding(choose?"first":"second"))).toBe(true);
  expect(history.some(version=>version.bindingId===binding(choose?"second":"first"))).toBe(false);
});

it.each([0,1])("#2941 actual Rust selects the indexed member before computing its prerequisites (%s)",async ordinal=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "point Control=coordinate(x:1,y:0)",
    "const Choose:boolean=Control#x>0",
    "module Producer(flag:boolean,good:number,bad:number){",
    "  line A=segment(start:(0,0),end:(good,0))",
    "  line B=segment(start:(0,0),end:(bad,0))",
    "  const Selected:path[]=[A,B]",
    "  const idx:number=if(flag){0}else{1}",
    "  const Len:number=Selected[idx]#length",
    "  export { Len }",
    "}",
    `instance I=Producer(flag:${ordinal===0?"Choose":"!Choose"},good:${ordinal===0?"3":"1/0"},bad:${ordinal===1?"7":"1/0"})`,
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
  expect(result.errors).toEqual([]);
  expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:ordinal===0?3:7,y:0});
  expect(result.computedGeometry.has(id(ordinal===0?"B":"A"))).toBe(false);
  const reference=evaluateElements(elements,options);
  expect(reference.errors).toEqual([]);
  expect(reference.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:ordinal===0?3:7,y:0});
  expect(reference.computedGeometry.has(id(ordinal===0?"B":"A"))).toBe(false);
  const binding=compiled.bindingAnalysis!.catalog.bindings.find(binding=>
    compiled.typedDependencyGraph!.moduleBindingOwnerById?.get(binding.id)===id("I")&&binding.name===(ordinal===0?"bad":"good"))!.id;
  expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===binding)).toBe(false);
});

it("#2941 actual Rust computes a selected generated occurrence rather than every template or frame",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(good:number,bad:number){",
    "  for i in range(min:0,max:good,step:1){",
    "    point P=coordinate(x:i,y:0)",
    "    point Unused=coordinate(x:bad,y:i)",
    "  }",
    "  const Len:number=P[1]#x",
    "  export { Len }",
    "}",
    "instance I=Producer(good:3,bad:1/0)",
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const prepared=prepareRustEvaluation(elements,options);
  expect(prepared.rustEligible).toBe(true);
  const result=await evaluatePreparedRust(prepared,rust.evaluateInput);
  expect(result.errors).toEqual([]);
  expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:1,y:0});
  const rows=result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P"));
  expect(rows.filter(row=>result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([1]);
  expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("Unused")&&result.computedGeometry.has(row.generatedElementId))).toEqual([]);
  const reference=evaluateElements(elements,options);
  expect(reference.errors).toEqual([]);
  expect(reference.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:1,y:0});
  expect(reference.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P")&&reference.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([1]);
  expect(reference.forGroupGeneratedRows.filter(row=>row.templateElementId===id("Unused")&&reference.computedGeometry.has(row.generatedElementId))).toEqual([]);
});

it.each([false,true])("#2941 selected value-for ordinal uses its own mapped binder (%s)",async dynamic=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(good:number,bad:number){",
    "  const Points:point[]=for i in range(min:0,max:1,step:1){coordinate(x:if(i==0){good}else{bad},y:0)}",
    "  const idx:number=0",
    `  const Len:number=${dynamic?"Points[idx]#x":"Points[0]#x+Points[1]#x"}`,
    "  export { Len }",
    "}",
    `instance I=Producer(good:3,bad:${dynamic?"1/0":"7"})`,
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const result=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const actual of [result,reference]){
    expect(actual.errors).toEqual([]);
    expect(actual.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:dynamic?3:10,y:0});
    if(dynamic){
      const bad=compiled.bindingAnalysis!.catalog.bindings.find(binding=>
        compiled.typedDependencyGraph!.moduleBindingOwnerById?.get(binding.id)===id("I")&&binding.name==="bad")!.id;
      expect([...actual.computedScalarBindingVersions!.values()].some(version=>version.bindingId===bad)).toBe(false);
    }
  }
});

it.each([false,true])("#2941 never computes inactive optional collection fallback or nested controller (%s)",async left=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    `point Control=coordinate(x:${left?1:-1},y:0)`,
    "const Choose:boolean=Control#x>0",
    "module Producer(flag:boolean,nested:boolean,good:number,bad:number){",
    "  line A=segment(start:(0,0),end:(good,0))",
    "  line B=segment(start:(0,0),end:(bad,0))",
    "  line C=segment(start:(0,0),end:(9,0))",
    "  const Maybe:path[]?=if(flag){[A]}",
    "  const Selected:path[]=Maybe??if(nested){[B]}else{[C]}",
    "  const idx:number=0",
    "  const Len:number=Selected[idx]#length",
    "  export { Len }",
    "}",
    `instance I=Producer(flag:Choose,nested:${left?"1/0>0":"false"},good:${left?"3":"1/0"},bad:1/0)`,
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:left?3:9,y:0});
    expect(result.computedGeometry.has(id("B"))).toBe(false);
    expect(result.computedGeometry.has(id(left?"C":"A"))).toBe(false);
  }
});

it("#2941 an ordinary inactive statement branch does not demand a calculation-only member",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "point Control=coordinate(x:1,y:0)",
    "const Choose:boolean=Control#x>0",
    "module Producer(good:number,bad:number){",
    "  point A=coordinate(x:good,y:0)",
    "  point B=coordinate(x:bad,y:0)",
    "  export { A,B }",
    "}",
    "instance I=Producer(good:3,bad:1/0)",
    "if (Choose){",
    "  point Reader=offset(from:I.A,dx:1,dy:0)",
    "} else {",
    "  const Bad:number=I.B#x",
    "  point Unused=coordinate(x:Bad,y:0)",
    "}"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:4,y:0});
    expect(result.computedGeometry.has(id("B"))).toBe(false);
    expect(result.computedGeometry.has(id("Unused"))).toBe(false);
  }
});

it("#2941 direct generated drawable input waits for its actual indexed frame",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(idx:number,good:number,bad:number){",
    "  for i in range(min:0,max:1,step:1){",
    "    point P=coordinate(x:i*good,y:0)",
    "    point Unused=coordinate(x:bad,y:i)",
    "  }",
    "  point Selected=offset(from:P[idx],dx:2,dy:3)",
    "  export { Selected }",
    "}",
    "instance I=Producer(idx:1,good:10,bad:1/0)",
    "point Reader=offset(from:I.Selected,dx:1,dy:1)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:13,y:4});
    expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P")&&result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([1]);
  }
});

it.each([false,true])("#2941 only evaluates the transformation stage actually observed (%s)",async finalStage=>{
  const source=[
    "nui 1",
    "module Producer(good:number,shift:number){",
    "  line L=segment(start:(0,0),end:(good,0))",
    ...(finalStage?[]:["  const Len:number=L#length"]),
    "  move L(from:(0,0),to:(shift,0))",
    finalStage?"  export { L }":"  export { Len }",
    "}",
    `instance I=Producer(good:3,shift:${finalStage?"7":"1/0"})`,
    finalStage?"point Reader=offset(from:I.L#end,dx:1,dy:0)":"point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:finalStage?11:3,y:0});
    if(!finalStage){
      const shift=compiled.bindingAnalysis!.catalog.bindings.find(binding=>
        compiled.typedDependencyGraph!.moduleBindingOwnerById?.get(binding.id)===id("I")&&binding.name==="shift")!.id;
      expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===shift)).toBe(false);
    }
  }
});

it("#2941 ordinary parent completes a sparse child without requiring its unused members",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(x:number,bad:number){",
    "  point Tip=coordinate(x:x,y:0)",
    "  point Unused=coordinate(x:bad,y:99)",
    "  export { Tip,Unused }",
    "}",
    "module Wrapper(x:number){",
    "  instance Nested=Producer(x:x,bad:1/0)",
    "  point NestedRead=offset(from:Nested.Tip,dx:1,dy:0)",
    "  export { NestedRead }",
    "}",
    "instance W=Wrapper(x:3)",
    "point Reader=offset(from:W.NestedRead,dx:3,dy:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("Nested")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:7,y:0});
    expect(result.computedGeometry.has(id("Unused"))).toBe(false);
  }
});

it("#2941 a selected generated member can determine the next generated index",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(bad:number){",
    "  for i in range(min:0,max:2,step:1){",
    "    point P=coordinate(x:i,y:0)",
    "    point Unused=coordinate(x:bad,y:i)",
    "  }",
    "  const idx:number=P[0]#x+1",
    "  point Selected=offset(from:P[idx],dx:2,dy:3)",
    "  export { Selected }",
    "}",
    "instance I=Producer(bad:1/0)",
    "point Reader=offset(from:I.Selected,dx:1,dy:1)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:4,y:4});
    const rows=result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P"));
    expect(rows.map(row=>row.iterationIndex)).toEqual([0,1,2]);
    expect(rows.filter(row=>result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([0,1]);
  }
});

it("#2941 selected statement-for frame resolves its own scalar controller without the other branch",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(good:number,bad:number){",
    "  for i in range(min:0,max:2,step:1){",
    "    point P=coordinate(x:if(i==1){good}else{bad},y:0)",
    "  }",
    "  const Len:number=P[1]#x",
    "  export { Len }",
    "}",
    "instance I=Producer(good:3,bad:1/0)",
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:3,y:0});
    expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P")&&result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([1]);
  }
});

it("#2941 nested generated ordinal retains the exact flattened occurrence",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(bad:number){",
    "  for i in range(min:0,max:1,step:1){",
    "    for j in range(min:0,max:1,step:1){",
    "      point P=coordinate(x:i*10+j,y:0)",
    "      point Unused=coordinate(x:bad,y:j)",
    "    }",
    "  }",
    "  const Len:number=P[2]#x",
    "  export { Len }",
    "}",
    "instance I=Producer(bad:1/0)",
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:10,y:0});
    const rows=result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P"));
    expect(rows).toHaveLength(4);
    expect(rows.map((row,ordinal)=>result.computedGeometry.has(row.generatedElementId)?ordinal:-1).filter(i=>i>=0)).toEqual([2]);
  }
});

it("#2941 an explicit public style read evaluates the inherited paint but not a different member",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(ink:string,span:number,bad:number){",
    "  style Guide {","    color: ink,","  }",
    "  point Tip=coordinate(x:span,y:0)",
    "  line Edge[Guide]=segment(start:Tip,end:(10,0))",
    "  point Other=coordinate(x:bad,y:4)",
    "  export { Public:Edge }",
    "}",
    'instance A=Producer(ink:"#112233",span:9,bad:1/0)',
    "style Read {","  color:A.Public#style#color,","}",
    "line Reader[Read]=segment(start:(0,0),end:(4,0))"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("A")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.effectiveDrawingModifierResolutions?.get(id("Reader"))?.color.value).toEqual({kind:"fixed",hex:"#112233"});
    expect(result.computedGeometry.has(id("Other"))).toBe(false);
  }
});

it("#2941 nested selected frame uses actual binders for its late controller",async()=>{
  const compiled=compileFreshCanonicalText([
    "nui 1",
    "module Producer(good:number,bad:number){",
    "  for i in range(min:0,max:1,step:1){",
    "    for j in range(min:0,max:1,step:1){",
    "      point P=coordinate(x:if(i==1&&j==0){good}else{bad},y:0)",
    "    }",
    "  }",
    "  const Len:number=P[2]#x",
    "  export { Len }",
    "}",
    "instance I=Producer(good:10,bad:1/0)",
    "point Reader=coordinate(x:I.Len,y:0)"
  ].join("\n"),true,true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(element=>element.name===name)!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const native=await evaluatePreparedRust(prepareRustEvaluation(elements,options),rust.evaluateInput);
  const reference=evaluateElements(elements,options);
  for(const result of [native,reference]){
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(id("Reader"))).toMatchObject({kind:"point",x:10,y:0});
    const rows=result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P"));
    expect(rows).toHaveLength(4);
    expect(rows.map((row,ordinal)=>result.computedGeometry.has(row.generatedElementId)?ordinal:-1).filter(i=>i>=0)).toEqual([2]);
  }
});


it.each(["unused-loop","unused-condition","unused-conditional-loop"])("#2941 unused internal control owner is not an ordinary execution root (%s)",async kind=>{
  const body=kind==="unused-loop"?`for i in range(min:0,max:unused,step:1){
point Other=coordinate(x:i,y:0)
}`:kind==="unused-condition"?`if(unused>0){
point Other=coordinate(x:1,y:0)
}`:`if(false){
for i in range(min:0,max:unused,step:1){
point Other=coordinate(x:i,y:0)
}
}`;
  const compiled=compileFreshCanonicalText(`nui 1
module M(used:number,unused:number){
point Tip=coordinate(x:used,y:0)
${body}
export {Tip}
}
instance I=M(used:4,unused:1/0)
point Read=offset(from:I.Tip,dx:1,dy:2)`,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
  const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="unused")!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
  for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
    expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:5,y:2});
    expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
  }
});


it.each(["plain","iteration","previous"])("#2941 temporal scalar carry demands only its selected recurrence (%s)",async controlled=>{
  const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:2,step:1) carry total:number=0 carry unused:number=bad {
   next total=${controlled==="iteration"?"if(i>=0){total+good}else{total+bad}":controlled==="previous"?"if(total>=0){total+good}else{total+bad}":"total+good"}
   next unused=unused+1
 }
 const Len:number=total
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
  const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
  for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
    expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:9,y:0});
    expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
  }
});

it.each(["empty","mutual","changes"])("#2941 temporal carry preserves zero, mutual and changing prior snapshots (%s)",async kind=>{
  const loop=kind==="empty"?`const Items:number[]=[]
for i in Items carry total:number=2 {\nnext total=total+bad\n}`:kind==="mutual"?`for i in range(min:0,max:2,step:1) carry total:number=0 carry pair:number=1 carry unused:number=bad {\nnext total=pair+good\nnext pair=total+1\nnext unused=unused+1\n}`:`for i in range(min:0,max:2,step:1) carry total:number=0 carry unused:number=bad {\nnext total=if(total<3){total+good}else{total+2}\nnext unused=unused+1\n}`;
  const source=`nui 1
module M(good:number,bad:number){
${loop}
const Len:number=total
export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
  const compiled=compileFreshCanonicalText(source,true,true).doc;
  expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
  const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
  const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
  const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
  const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
  for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
    expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:kind==="empty"?2:kind==="mutual"?8:7,y:0});
    expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
  }
});


it("#2941 geometry carry seed and next use exact selected binding",async()=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 point Seed=coordinate(x:0,y:0)
 point BadSeed=coordinate(x:bad,y:0)
 for i in range(min:0,max:2,step:1) carry total:point=Seed carry unused:point=BadSeed {
   point P=offset(from:total,dx:good,dy:0)
   point Unused=offset(from:unused,dx:1,dy:0)
   next total=P
   next unused=Unused
 }
 const Len:number=total#x
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:9,y:0});
expect(result.computedGeometry.has(id("BadSeed"))).toBe(false);
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});


it("#2941 carry next selects exactly one geometry target in each actual frame",async()=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 point Seed=coordinate(x:0,y:0)
 for i in range(min:0,max:2,step:1) carry total:point=Seed {
   point P=offset(from:total,dx:if(i==0){good}else{bad},dy:0)
   point Q=offset(from:total,dx:if(i>0){2}else{bad},dy:0)
   next total=if(total#x<3){P}else{Q}
 }
 const Len:number=total#x
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:7,y:0});
expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P")&&result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([0]);
expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("Q")&&result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([1,2]);
}
});

it("#2941 selected scalar collection carry follows its recurrence without unused collection",async()=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 const Seed:number[]=[0]
 const BadSeed:number[]=[bad]
 for i in range(min:0,max:2,step:1) carry total:number[]=Seed carry unused:number[]=BadSeed {
   const Next:number[]=[total[0]+good]
   const Unused:number[]=[unused[0]+1]
   next total=Next
   next unused=Unused
 }
 const Len:number=total[0]
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:9,y:0});
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each(["number","point"])("#2941 temporal carry phase omits a final slot's overwritten seed (%s)",async type=>{
const body=type==="number"?`for i in range(min:0,max:0,step:1) carry a:number=bad carry b:number=good {\nnext a=b\nnext b=a\n}\nconst Out:number=a`:`point P=coordinate(x:bad,y:0)\npoint Q=coordinate(x:good,y:0)\nfor i in range(min:0,max:0,step:1) carry a:point=P carry b:point=Q {\nnext a=b\nnext b=a\n}\nconst Out:number=a#x`;
const compiled=compileFreshCanonicalText(`nui 1\nmodule M(good:number,bad:number){\n${body}\nexport {Out}\n}\ninstance I=M(good:3,bad:1/0)\npoint Read=coordinate(x:I.Out,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
const forged=structuredClone(prepared.input),wire=forged.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
expect(wire.carryPhases).toHaveLength(2);
const [first,second]=wire.carryPhases;
wire.carryPhases=[{...first!,nextEndpointId:second!.nextEndpointId},{...second!,nextEndpointId:first!.nextEndpointId}];
await expect(rust.evaluateInput(forged)).rejects.toThrow(/carry phase receipt identity/);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:3,y:0});
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each([0,1,2])("#2941 collection carry selects the exact member and seed across %s iterations",async count=>{
const source=`nui 1
module M(good:number,bad:number){
 const first:number[]=[${count%2===0?"good":"bad"},bad]
 const second:number[]=[${count%2===1?"good":"bad"},bad]
 ${count===0?"const Iter:number[]=[]":""}
 for i in ${count===0?"Iter":`range(min:0,max:${count-1},step:1)`} carry a:number[]=first carry b:number[]=second {
 next a=b
 next b=a
 }
 const Out:number=a[0]
 export {Out}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Out,y:0)`;
const compiled=compileFreshCanonicalText(source,true,true).doc;expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
const omitted=structuredClone(prepared.input),wire=omitted.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!;
expect(wire.carryPhases.length).toBeGreaterThanOrEqual(2);
wire.carryPhases=wire.carryPhases.slice(1);
await expect(rust.evaluateInput(omitted)).rejects.toThrow(/carry phase receipt/);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:3,y:0});
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each([0,1,2])("#2941 geometry collection carry selects actual member seed after %s iterations",async count=>{
const source=`nui 1
module M(good:number,bad:number){
 point P=coordinate(x:bad,y:1)
 point Q=coordinate(x:good,y:2)
 point R=coordinate(x:9,y:9)
 const first:point[]=[${count%2===0?"Q":"P"},R]
 const second:point[]=[${count%2===1?"Q":"P"},R]
 ${count===0?"const Iter:number[]=[]":""}
 for i in ${count===0?"Iter":`range(min:0,max:${count-1},step:1)`} carry a:point[]=first carry b:point[]=second {
 next a=b
 next b=a
 }
 line Out=segment(start:a[0],end:a[1])
 export {Out}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Out#length,y:0)`;
const compiled=compileFreshCanonicalText(source,true,true).doc;expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:Math.sqrt(85),y:0});
expect(result.computedGeometry.has(id("P"))).toBe(false);
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each(["scalar","geometry"])("#2941 dynamic collection carry member selects its actual seed (%s)",async family=>{
const body=family==="scalar"?`const First:number[]=[bad,good]\nfor i in range(min:0,max:0,step:1) carry a:number[]=First {\nnext a=a\n}\nconst Out:number=a[idx]`:`point P=coordinate(x:bad,y:0)\npoint Q=coordinate(x:good,y:0)\nconst First:point[]=[P,Q]\nfor i in range(min:0,max:0,step:1) carry a:point[]=First {\nnext a=a\n}\nconst Out:number=a[idx]#x`;
const source=`nui 1\nmodule M(idx:number,good:number,bad:number){\n${body}\nexport {Out}\n}\ninstance I=M(idx:1,good:3,bad:1/0)\npoint Read=coordinate(x:I.Out,y:0)`;
const compiled=compileFreshCanonicalText(source,true,true).doc;expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};
const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:3,y:0});
expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each(["body-read","sequential","next-geometry"])("#2941 carry temporal root includes exact incoming reads and external prerequisites (%s)",async kind=>{
const body=kind==="body-read"?`for i in range(min:0,max:1,step:1) carry a:number=good {\npoint P=coordinate(x:a,y:0)\nnext a=7\n}\nconst Len:number=P[0]#x`:kind==="sequential"?`for i in range(min:0,max:0,step:1) carry a:number=good {\nnext a=a+1\n}\nfor j in range(min:0,max:0,step:1) carry b:number=a {\nnext b=b+2\n}\nconst Len:number=b`:`point P=coordinate(x:bad,y:0)\npoint Q=coordinate(x:good,y:0)\nfor i in range(min:0,max:0,step:1) carry a:point=P {\nnext a=Q\n}\nconst Len:number=a#x`;
const compiled=compileFreshCanonicalText(`nui 1\nmodule M(good:number,bad:number){\n${body}\nexport {Len}\n}\ninstance I=M(good:3,bad:1/0)\npoint Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:kind==="sequential"?6:3,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each([0,1])("#2941 sibling recurrence propagates a generated occurrence demand (%s)",async ordinal=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number){
  for i in range(min:0,max:1,step:1) carry a:number=good {
    point P=coordinate(x:a,y:0)
    next a=7
  }
  for j in range(min:0,max:0,step:1) carry b:number=0 {
    next b=P[${ordinal}]#x+2
  }
  const Len:number=b
  export {Len}
}
instance I=M(good:3)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:ordinal===0?5:9,y:0});
expect(result.forGroupGeneratedRows.filter(row=>row.templateElementId===id("P")&&result.computedGeometry.has(row.generatedElementId)).map(row=>row.iterationIndex)).toEqual([ordinal]);
}
});

it("#2941 nested recurrence keeps each concrete inner frame's independent demand",async()=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
   for j in range(min:0,max:i,step:1) carry inner:number=outer carry unused:number=bad {
      next inner=inner+good
      next unused=unused+1
   }
   next outer=inner
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:9,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);

}
});

it("#2941 inner carry seed controllers use each actual outer frame",async()=>{
const compiled=compileFreshCanonicalText(`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
   const Init:number=if(i==0){good}else{if(i==1){2}else{bad}}
   for j in range(min:0,max:i,step:1) carry inner:number=Init {
      next inner=inner+1
   }
   next outer=outer+inner
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`,true,true).doc;
expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const result of [evaluateElements(elements,options),await evaluatePreparedRust(prepared,rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:8,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
}
});

it.each([false,true])("#2941 typed scalar guard demand preserves coincident unconditional reads (%s)",async mixed=>{
const compile=compileFreshCanonicalText(`nui 1
module M(flag:boolean,good:number,bad:number){
 const Value:number=if(flag){good}else{bad}${mixed?"+bad":""}
 export {Value}
}
instance I=M(flag:true,good:3,bad:${mixed?"4":"1/0"})
point Read=coordinate(x:I.Value,y:0)`,true,true);
expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const bad=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read"))).toMatchObject({kind:"point",x:mixed?7:3,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===bad)).toBe(mixed);
}
});

it.each(["point","number[]","point[]"])("#2941 nested recurrence retains independent selective %s seeds",async family=>{
const initial=family==="point"?"point Init=coordinate(x:outer,y:0)":family==="number[]"?"const A:number=outer\n const Init:number[]=[bad,A]":"point P=coordinate(x:bad,y:0)\n point Q=coordinate(x:outer,y:0)\n const Init:point[]=[P,Q]";
const next=family==="point"?"point Step=offset(from:inner,dx:good,dy:0)\n next inner=Step":family==="number[]"?"const Step:number[]= [bad,inner[1]+good]\n next inner=Step":"point Step=offset(from:inner[1],dx:good,dy:0)\n const Next:point[]=[P,Step]\n next inner=Next";
const value=family==="point"?"inner#x":family==="number[]"?"inner[1]":"inner[1]#x";
const source=`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
  ${initial}
  for j in range(min:0,max:i,step:1) carry inner:${family}=Init {
   ${next}
  }
  next outer=${value}
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);
expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;expect(compiled.diagnostics).toEqual([]);if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:9,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
if(family!=="number[]"){
 const values=(name:string)=>result.forGroupGeneratedRows.filter(row=>row.templateElementId===id(name)).map(row=>(result.computedGeometry.get(row.generatedElementId) as {x?:number}|undefined)?.x);
 expect(values(family==="point"?"Init":"Q"),engine).toEqual([0,3]);expect(values("Step"),engine).toEqual([3,6,9]);
}
}
const ordinaryCompile=compileFreshCanonicalText(source.replace("bad:1/0","bad:4"),true,true);
expect(ordinaryCompile.diagnostics).toEqual([]);const ordinary=ordinaryCompile.doc;if(!isLastGoodDslDocument(ordinary))throw Error("invalid ordinary fixture");
const ordinaryElements=ordinary.document.elements,ordinaryOptions=buildEvaluationOptions({compiledDocument:ordinary});
for(const result of [evaluateElements(ordinaryElements,ordinaryOptions),await evaluatePreparedRust(prepareRustEvaluation(ordinaryElements,ordinaryOptions),rust.evaluateInput)]){
expect(result.errors).toEqual([]);expect(result.computedGeometry.get(ordinaryElements.find(e=>e.name==="Read")!.id)).toMatchObject({kind:"point",x:9,y:0});
}
});

it("#2941 nested scalar seed and next resolve geometry by concrete invocation",async()=>{
const source=`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
  point Init=coordinate(x:outer,y:0)
  for j in range(min:0,max:i,step:1) carry inner:number=Init#x {
   point Step=coordinate(x:inner+good,y:0)
   next inner=Step#x
  }
  next outer=inner
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:9,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused)).toBe(false);
const values=(name:string)=>result.forGroupGeneratedRows.filter(row=>row.templateElementId===id(name)).map(row=>(result.computedGeometry.get(row.generatedElementId) as {x?:number}|undefined)?.x);
expect(values("Init"),engine).toEqual([0,3]);expect(values("Step"),engine).toEqual([3,6,9]);
}
});

it.each(["number","number[]"])("#2941 nested reentry skips an overwritten seed without evaluating its poisoned argument (%s)",async family=>{
const scalar=family==="number";
const source=`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
  const Init:number=if(i==0){good}else{bad}
  ${scalar?"":"const Seeds:number[]=[Init]"}
  for j in range(min:0,max:0,step:1) carry inner:${family}=${scalar?"Init":"Seeds"} {
   ${scalar?"next inner=if(i==0){inner+1}else{7}":"const Value:number=if(i==0){inner[0]+1}else{7}\n    const Next:number[]=[Value]\n    next inner=Next"}
  }
  next outer=outer+${scalar?"inner":"inner[0]"}
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:11,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused),engine).toBe(false);
}
});

it.each([false,true])("#2941 parent controller waits for this nested invocation's completed carry (%s)",async direct=>{
const source=`nui 1
module M(good:number,bad:number){
 for i in range(min:0,max:1,step:1) carry outer:number=0 {
  for j in range(min:0,max:0,step:1) carry inner:number=0 {
   next inner=i
  }
  ${direct?"next outer=outer+if(inner==i){good}else{bad}":"const Value:number=if(inner==i){good}else{bad}\n  next outer=outer+Value"}
 }
 const Len:number=outer
 export {Len}
}
instance I=M(good:3,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:6,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused),engine).toBe(false);
}
});

it.each([0,1,2,3])("#2941 dynamic recursive collection accesses dispatch using actual prior-frame indices (%s)",async count=>{
const source=`nui 1
module M(bad:number){
 const Seed:number[]=[1,2,0,bad]
 const Iter:number[]=[]
 for i in ${count===0?"Iter":`range(min:0,max:${count-1},step:1)`} carry a:number[]=Seed {
  const Next:number[]=for k in a { a[k] }
  next a=Next
 }
 const Len:number=a[0]
 export {Len}
}
instance I=M(bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:[1,2,1,2][count],y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused),engine).toBe(false);
}
expect(compiled.typedDependencyGraph!.moduleCarryPhases!.filter(phase=>phase.collectionAccess?.kind==="member")).toHaveLength(4);
const malformed=structuredClone(prepared.input);
const phase=malformed.scalarExpressionPayload!.conditionalDependencyGraph!.moduleDemand!.carryPhases.find(phase=>phase.collectionAccess?.ordinal===1)!;
phase.collectionAccess!.ordinal=0;
await expect(rust.evaluateInput(malformed)).rejects.toThrow(/invalid collection carry member phase identity/);
const wrongDispatch=structuredClone(prepared.input);
const dispatch=wrongDispatch.scalarExpressionPayload!.conditionalDependencyGraph!.edges.find(edge=>edge.moduleCarryAccessDispatch)!;
dispatch.moduleCarryAccessDispatch!.bindingId="unknown-carry";
await expect(rust.evaluateInput(wrongDispatch)).rejects.toThrow(/invalid collection carry dispatch binding identity/);
const ordinary=compileFreshCanonicalText(source.replace("bad:1/0","bad:0"),true,true).doc;if(!isLastGoodDslDocument(ordinary))throw Error("invalid ordinary fixture");
const ordinaryElements=ordinary.document.elements,ordinaryOptions=buildEvaluationOptions({compiledDocument:ordinary});
for(const result of [evaluateElements(ordinaryElements,ordinaryOptions),await evaluatePreparedRust(prepareRustEvaluation(ordinaryElements,ordinaryOptions),rust.evaluateInput)]){
 expect(result.errors).toEqual([]);expect(result.computedGeometry.get(ordinaryElements.find(e=>e.name==="Read")!.id)).toMatchObject({kind:"point",x:[1,2,1,2][count],y:0});
}
});

it.each([1,2])("#2941 geometry collection recursion selects actual prior member (%s)",async count=>{
const source=`nui 1
module M(bad:number){
 point P=coordinate(x:1,y:0)
 point Q=coordinate(x:2,y:0)
 point R=coordinate(x:0,y:0)
 point Bad=coordinate(x:bad,y:0)
 const Seed:point[]=[P,Q,R,Bad]
 for i in range(min:0,max:${count-1},step:1) carry a:point[]=Seed {
  const idx:number=if(i==0){1}else{0}
  point Step=offset(from:a[idx],dx:1,dy:0)
  const Next:point[]=[Step,Q,R,Bad]
  next a=Next
 }
 const Len:number=a[0]#x
 export {Len}
}
instance I=M(bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:count===1?3:4,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused),engine).toBe(false);expect(result.computedGeometry.has(id("Bad"))).toBe(false);
}
});

it("#2941 dynamic range cardinality uses a bounded dispatch census, not an evaluation probe",async()=>{
const source=`nui 1
module M(idx:number,limit:number,bad:number){
 const Seed:number[]=for k in range(min:0,max:limit,step:1){if(k==idx){7}else{bad}}
 for i in range(min:0,max:0,step:1) carry a:number[]=Seed {
  next a=a
 }
 const Len:number=a[idx]
 export {Len}
}
instance I=M(idx:1,limit:2,bad:1/0)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;const unused=compiled.bindingAnalysis!.catalog.bindings.find(b=>b.name==="bad")!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
const graph=compiled.typedDependencyGraph!;
expect(graph.moduleCarryPhases!.filter(phase=>phase.collectionAccess?.kind==="member")).toHaveLength(1000);
expect(graph.temporalCarryDemandEdges!.filter(edge=>edge.moduleCarryAccessDispatch)).toHaveLength(1);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:7,y:0});expect([...result.computedScalarBindingVersions!.values()].some(version=>version.bindingId===unused),engine).toBe(false);
}
});

it("#2941 one failed demanded scalar export prevents any other export from being published",async()=>{
const source=`nui 1
module M(good:number,bad:number){
 point P=coordinate(x:good,y:0)
 const Good:number=good
 const Wrong:number=bad
 export {P,Good,Wrong}
}
instance I=M(good:3,bad:1/0)
instance J=M(good:5,bad:6)
point Read=offset(from:I.P,dx:1,dy:0)
point ScalarRead=coordinate(x:I.Good,y:0)
point Fails=coordinate(x:I.Wrong,y:0)
point Unrelated=offset(from:J.P,dx:1,dy:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I"),id("J")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors.some(error=>error.elementId===id("I")),engine).toBe(true);for(const name of ["Read","ScalarRead","Fails"])expect(result.computedGeometry.has(id(name)),`${engine} ${name}`).toBe(false);expect(result.computedGeometry.get(id("Unrelated")),engine).toMatchObject({kind:"point",x:6,y:0});
}
});

it.each(["number","geometry"])("#2941 atomic calculation-only failure propagates through aliases and other calls (%s)",async family=>{
const source=`nui 1
module M(good:number,bad:number){
 point P=coordinate(x:${family==="geometry"?"bad":"good"},y:0)
 const Good:number=good
 const Wrong:number=${family==="number"?"bad":"good"}
 export {P,Good,Wrong}
}
module Receiver(value:number){
 point Tip=coordinate(x:value,y:0)
 const V:number=value
 export {Tip,V}
}
instance I=M(good:3,bad:1/0)
const Alias:number=I.Good
instance R=Receiver(value:Alias)
instance J=Receiver(value:7)
point A=offset(from:R.Tip,dx:1,dy:0)
point B=coordinate(x:R.V,y:0)
point Fails=${family==="number"?"coordinate(x:I.Wrong,y:0)":"offset(from:I.P,dx:1,dy:0)"}
point Unrelated=offset(from:J.Tip,dx:1,dy:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I"),id("R"),id("J")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
const alias=compiled.bindingAnalysis!.catalog.bindings.find(binding=>binding.name==="Alias")!.id;
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
expect(result.errors.length,engine).toBeGreaterThan(0);for(const name of ["A","B","Fails"])expect(result.computedGeometry.has(id(name)),`${engine} ${name}`).toBe(false);expect(result.computedGeometry.get(id("Unrelated")),engine).toMatchObject({kind:"point",x:8,y:0});expect(result.computedScalarBindings?.get(alias)?.status,engine).not.toBe("ok");
}
});

it("#2941 calculation-only geometry remains a value but never a drawable, layer or output member",async()=>{
const source=`nui 1
module M(x:number){
 layer HiddenLayer
 line P=segment(start:(x,0),end:(x,4))
 point End in HiddenLayer=coordinate(x:x+1,y:4)
 export {P,End}
}
instance I=M(x:3)
instance J=M(x:7)
line Reader=segment(start:I.P#start,end:I.End)
group All=[I.P,J.P,Reader]
layout L {
 place All(at:(0,0))
}
svg S(layout:L,layers:[default])`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const snapshot=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
const member=(owner:string,name:string)=>elements.find(e=>e.name===name&&snapshot.find(row=>row.instanceId===id(owner))!.descendantIds.includes(e.id))!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
 const internal=member("I","P"),ordinary=member("J","P"),end=member("I","End");
 expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(internal),engine).toMatchObject({kind:"line",start:{x:3,y:0}});
 expect(result.computedGeometry.get(id("Reader")),engine).toMatchObject({kind:"line",start:{x:3,y:0},end:{x:4,y:4}});
 for(const key of [id("I"),internal,end]){expect(result.calculationOnlyElementIds?.has(key),engine).toBe(true);expect(result.effectiveVisibleElementIds?.has(key),engine).toBe(false);}
 expect(result.effectiveVisibleElementIds?.has(ordinary),engine).toBe(true);
 const paint=canvasAuthoredPaintOrder(elements,result);expect(paint.ids,engine).not.toContain(internal);expect(paint.ids,engine).toContain(ordinary);
 const layers=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation:result,sourceVisibility:true});
 expect(layers.layerIdByElementId.has(internal),engine).toBe(false);expect(layers.layerIdByElementId.has(end),engine).toBe(false);expect(layers.layerIdByElementId.has(ordinary),engine).toBe(true);
 expect(referencePickCandidateForSelectedElement({compiled,evaluation:result,selectedElementId:internal,canvasEligibleElementIds:new Set([internal])}),engine).toBeNull();
 const plan=buildOutputPlan({compiledDocument:compiled,output:compiled.document.svgOutputs[0]!,evaluation:result});
 expect(plan.drawables.map(row=>row.elementId),engine).toEqual([ordinary,id("Reader")]);
}
});

it("#2941 generated calculation-only occurrences are not selectable even with actual geometry",async()=>{
const source=`nui 1
module M(good:number){
 for i in range(min:0,max:1,step:1){
  point P=coordinate(x:i+good,y:0)
 }
 const Len:number=P[1]#x
 export {Len}
}
instance I=M(good:3)
point Read=coordinate(x:I.Len,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
 expect(result.errors,engine).toEqual([]);expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:4,y:0});
 const ids=result.forGroupGeneratedRows!.map(row=>row.generatedElementId);
 expect(ids).toHaveLength(2);expect(result.computedGeometry.has(ids[1]!),engine).toBe(true);
 expect(ids.every(key=>result.calculationOnlyElementIds?.has(key)&&!result.effectiveVisibleElementIds?.has(key)),engine).toBe(true);
 expect(indexGeneratedCanvasSelection({elements,evaluation:result,frame:{}}).size,engine).toBe(0);
}
});

it.each([[true,false],[false,false],[true,true],[false,true]])("#2941 a late selected error withdraws earlier successful exports, without affecting unselected branches (%s, self-controller %s)",async (flag,selfController)=>{
const source=`nui 1
module M(good:number,bad:number){
 point P=coordinate(x:good,y:0)
 const Good:number=good
 const Wrong:number=bad
 export {P,Good,Wrong}
}
instance I=M(good:3,bad:1/0)
point Read=offset(from:I.P,dx:1,dy:0)
point ScalarRead=coordinate(x:I.Good,y:0)
point Control=coordinate(x:${selfController?`I.Good ${flag?"+":"-"} 4`:flag?1:-1},y:0)
const Choose:boolean=Control#x>0
if (Choose){
 point Fails=coordinate(x:I.Wrong,y:0)
} else {
 point Fine=coordinate(x:8,y:0)
}
point Indirect=offset(from:Read,dx:2,dy:0)
point Unrelated=coordinate(x:99,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
 expect(result.computedGeometry.has(id("Read")),engine).toBe(!flag);
 expect(result.computedGeometry.has(id("ScalarRead")),engine).toBe(!flag);
 expect(result.computedGeometry.has(id("Indirect")),engine).toBe(!flag);
 if(selfController)expect(result.computedGeometry.has(id("Control")),engine).toBe(!flag);
 expect(result.computedGeometry.get(id("Unrelated")),engine).toMatchObject({kind:"point",x:99,y:0});
 expect(result.errors.length>0,engine).toBe(flag);
}
});

it("#2941 caller Style is inherited by calculation-only values without registering their caller Layer",async()=>{
const source=`nui 1
layer Draft
style Outer {
 color: #334455,
}
module M(){
 style Inner {
  color: #112233,
 }
 line A=segment(start:(0,0),end:(4,0))
 line B[Inner]=segment(start:(0,1),end:(4,1))
 export {A,B}
}
instance I[Outer] in Draft=M()
instance J[Outer] in Draft=M()
style ReadA {
 color:I.A#style#color,
}
style ReadB {
 color:I.B#style#color,
}
style CompareA {
 color:J.A#style#color,
}
style CompareB {
 color:J.B#style#color,
}
line RA[ReadA]=segment(start:(0,4),end:(4,4))
line RB[ReadB]=segment(start:(0,5),end:(4,5))
line CA[CompareA]=segment(start:(0,6),end:(4,6))
line CB[CompareB]=segment(start:(0,7),end:(4,7))`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
const snapshots=compiled.moduleMaterialization!.instanceBaseGeometrySnapshots;
const sparse=snapshots.find(row=>row.instanceId===id("I"))!.descendantIds;
const ordinary=snapshots.find(row=>row.instanceId===id("J"))!.descendantIds;
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
 expect(result.errors,engine).toEqual([]);
 const color=(name:string)=>result.effectiveDrawingModifierResolutions?.get(id(name))?.color.value;
 expect(color("RA"),engine).toEqual({kind:"fixed",hex:"#334455"});
 expect(color("RB"),engine).toEqual({kind:"fixed",hex:"#112233"});
 expect(color("RA"),engine).toEqual(color("CA"));expect(color("RB"),engine).toEqual(color("CB"));
 const layers=projectCanvasLayerPresentation({compiledDocument:compiled,moduleMaterialization:compiled.moduleMaterialization,elements,evaluation:result,sourceVisibility:true});
 expect(sparse.every(key=>!layers.layerIdByElementId.has(key)),engine).toBe(true);
 expect(ordinary.every(key=>layers.layerIdByElementId.has(key)),engine).toBe(true);
}
});


it("#2941 failure withdrawal cannot traverse an unused argument of another sparse call",async()=>{
const source=`nui 1
module M(good:number,bad:number){
 point P=coordinate(x:good,y:0)
 const Good:number=good
 const Wrong:number=bad
 export {P,Good,Wrong}
}
instance I=M(good:3,bad:1/0)
instance J=M(good:I.Good,bad:9)
point Read=coordinate(x:J.Wrong,y:0)
point Fails=coordinate(x:I.Wrong,y:0)`;
const compile=compileFreshCanonicalText(source,true,true);expect(compile.diagnostics).toEqual([]);const compiled=compile.doc;if(!isLastGoodDslDocument(compiled))throw Error("invalid fixture");
const elements=compiled.document.elements,id=(name:string)=>elements.find(e=>e.name===name)!.id;
const options={...buildEvaluationOptions({compiledDocument:compiled}),calculationOnlyModuleIds:new Set([id("I"),id("J")])};const prepared=prepareRustEvaluation(elements,options);expect(prepared.rustEligible).toBe(true);
for(const [engine,result] of [["TS",evaluateElements(elements,options)],["Rust",await evaluatePreparedRust(prepared,rust.evaluateInput)]] as const){
 expect(result.errors.some(error=>error.elementId===id("I")),engine).toBe(true);
 expect(result.computedGeometry.has(id("Fails")),engine).toBe(false);
 expect(result.computedGeometry.get(id("Read")),engine).toMatchObject({kind:"point",x:9,y:0});
}
});

const withdrawalCases = [
  ["if (i>5) { I.Good } else { 9 }", [9, 9]],
  ["if (i>0) { I.P#x } else { 9 }", [9, null]],
  ["if (i>0) { I.Good } else { 9 }", [9, null]],
  ["if (i>0) { 9 } else { I.Good }", [null, 9]],
  ["I.Good", [null, null]],
  ["3", [3, 3]],
] as const;

const withdrawalModes = ["direct", "local", "indexed", "chain", "nested", "forward"] as const;
it.each(withdrawalModes.flatMap(mode => withdrawalCases.map(([expression, expected]) =>
  ({ mode, expression, expected })
)))("#2941 exact withdrawal $mode for $expression", async ({ mode, expression, expected }) => {
  // Demand the geometry export before the loop only for the geometry case.
  const geometry = expression.includes("I.P");
  const local = {
    local: `const Local:number=${expression}`,
    chain: `const Local:number=${expression}\n const Alias:number=Local`,
    forward: `const Local:number=Later\n const Later:number=${expression}`,
    direct: "", indexed: "", nested: ""
  }[mode];
  const read = mode === "chain" ? "Alias" : local ? "Local" : expression;
  const source = `nui 1
module M(good:number,bad:number){
 point P=coordinate(x:good,y:0)
 const Good:number=good
 const Wrong:number=bad
 export {P,Good,Wrong}
}
instance I=M(good:3,bad:1/0)
instance J=M(good:11,bad:0)
${geometry ? "point Early=offset(from:I.P,dx:2,dy:0)" : ""}
for i in range(min:0,max:1,step:1){
 ${mode === "nested" ? `for j in range(min:0,max:1,step:1){
   const Inner:number=if (j>0) { ${expression} } else { 13 }
   point Nested=coordinate(x:Inner,y:0)
 }` : ""}
 ${local}
 point Read=coordinate(x:${read},y:0)
 ${mode === "chain" ? `point After=coordinate(x:Read#x+1,y:i)` : ""}
 ${mode === "direct" ? `point Next=coordinate(x:Read#x+1,y:i)
 point Select=coordinate(x:if (i>0) { 21 } else { Next#x },y:i)
 point Peer=coordinate(x:J.Good,y:i)
 ${geometry ? "point Direct=offset(from:I.P,dx:1,dy:i)" : ""}` : ""}
}
${mode === "chain" ? `const Copy:number=Selected
const Selected:number=After[1]#x
point Down=coordinate(x:Copy,y:0)
point Ignore=coordinate(x:if (J.Good>0) { 17 } else { After[1]#x },y:0)
point Moved=offset(from:After[0],dx:2,dy:0)
const Saved:point=After[1]
point Via=coordinate(x:Saved#x,y:0)` : ""}
${mode === "indexed" ? `point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)` : ""}
point Other=coordinate(x:J.Good,y:0)
point Control=coordinate(x:I.Good+4,y:0)
const Choose:boolean=Control#x>0
if (Choose){
 point Fails=coordinate(x:I.Wrong,y:0)
}`;
  const compiled = compileFreshCanonicalText(source, true, true).doc;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  const elements = compiled.document.elements;
  const id = (name: string) => elements.find(e => e.name === name)!.id;
  const options = { ...buildEvaluationOptions({ compiledDocument: compiled }),
    calculationOnlyModuleIds: new Set([id("I"), id("J")]) };
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  for (const [engine, result] of [
    ["TS", evaluateElements(elements, options)],
    ["Rust", await evaluatePreparedRust(prepared, rust.evaluateInput)]
  ] as const) {
    const errors = new Set(result.errors.map(error => error.elementId));
    expect(errors.has(id("I")), engine).toBe(true);
    expect(result.computedGeometry.has(id("Control")), engine).toBe(false);
    expect(result.computedGeometry.has(id("Fails")), engine).toBe(false);
    expect(result.computedGeometry.get(id("Other")), engine).toMatchObject({ kind: "point", x: 11, y: 0 });
    if (mode === "chain" || mode === "local" || mode === "forward") {
      for (const name of mode === "chain" ? ["Local", "Alias", "Selected", "Copy"] : ["Local"]) {
        const binding = compiled.bindingAnalysis!.catalog.bindings.find(candidate => candidate.name === name)!.id;
        const published = [...result.computedScalarBindingVersions!.values()]
          .some(version => version.bindingId === binding && version.evaluation?.status === "ok");
        expect.soft(published, engine + name).toBe(expected[1] !== null);
      }
    }
    if (mode === "indexed") {
      for (const [index, name] of ["Zero", "One"].entries()) {
        const point = result.computedGeometry.get(id(name));
        if (expected[index] === null) expect.soft(point, engine + name).toBeUndefined();
        else expect.soft(point, engine + name).toMatchObject({ x: expected[index] });
      }
    }
    const next = expected.map(x => x === null ? null : x + 1);
    if (mode === "chain" || mode === "nested") {
      const xs = mode === "chain" ? next : [13, expected[0], 13, expected[1]];
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === id(mode === "chain" ? "After" : "Nested"));
      expect.soft(rows.map(row => {
        const point = result.computedGeometry.get(row.generatedElementId);
        return point?.kind === "point" ? point.x : null;
      }), engine).toEqual(xs);
      if (mode === "chain") {
        for (const [name, x] of [["Down", next[1]], ["Via", next[1]], ["Ignore", 17], ["Moved", next[0] === null ? null : next[0]! + 2]] as const) {
          const point = result.computedGeometry.get(id(name));
          if (x === null) expect.soft(point, engine + name).toBeUndefined();
          else expect.soft(point, engine + name).toMatchObject({ x });
        }
      }
    }
    const coordinates = mode !== "direct" ? { Read: expected } : {
      Read: expected, Next: next, Select: [next[0], 21], Peer: [11, 11],
      ...(geometry ? { Direct: [null, null] } : {})
    };
    for (const [name, xs] of Object.entries(coordinates)) {
      const rows = result.forGroupGeneratedRows.filter(row => row.templateElementId === id(name));
      expect(rows.map(row => row.iterationIndex), engine).toEqual([0, 1]);
      for (const { iterationIndex, generatedElementId } of rows) {
        const x = xs[iterationIndex];
        const point = result.computedGeometry.get(generatedElementId);
        const label = `${engine} ${name}[${iterationIndex}]`;
        expect.soft(errors.has(generatedElementId), label).toBe(x === null);
        if (x === null) {
          expect.soft(point, label).toBeUndefined();
          expect.soft(result.errors.find(e => e.elementId === generatedElementId)?.message, label)
            .toContain("参照先の計算専用Module");
        } else expect.soft(point, label).toMatchObject({
          kind: "point", x, y: name === "Read" ? 0 : iterationIndex
        });
      }
    }
  }
});

async function evaluateCarryFailure(body: string, failModule = true, ordinary = false) {
  const source = `nui 1
module M(good:number,bad:number){
 const Good:number=good
 const Wrong:number=bad
 export {Good,Wrong}
}
instance I=M(good:3,bad:${failModule ? "1/0" : "0"})
instance J=M(good:11,bad:0)
const Available:number=I.Good
const idx:number=0
${body}
point Other=coordinate(x:J.Good,y:0)
point Control=coordinate(x:I.Good+4,y:0)
const Choose:boolean=Control#x>0
if (Choose){
 point Fails=coordinate(x:I.Wrong,y:0)
}`;
  const compilation = compileFreshCanonicalText(source, true, true);
  expect(compilation.currentCompiled.diagnostics).toEqual([]);
  const compiled = compilation.doc;
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw Error("invalid fixture");
  const elements = compiled.document.elements;
  const id = (name: string) => elements.find(e => e.name === name)!.id;
  const options = { ...buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined }),
    calculationOnlyModuleIds: ordinary ? undefined : new Set([id("I"), id("J")]) };
  const prepared = prepareRustEvaluation(elements, options);
  expect(prepared.rustEligible).toBe(true);
  const results = [
    ["TS", evaluateElements(elements, options)],
    ["Rust", await evaluatePreparedRust(prepared, rust.evaluateInput)]
  ] as const;
  return results.map(([engine, result]) => {
    if (failModule) expect(result.errors.some(e => e.elementId === id("I")), engine).toBe(true);
    else expect(result.errors, engine).toEqual([]);
    const rows = (name: string) => {
      const ids = result.forGroupGeneratedRows!
        .filter(row => row.templateElementId === id(name))
        .map(row => row.generatedElementId);
      return ids.map(generatedId => {
        const point = result.computedGeometry.get(generatedId);
        return point?.kind === "point" ? point.x : null;
      });
    };
    return { engine, result, rows, id, compiled };
  });
}

const carryCases = [
  ["7", "if (i>0) { Available } else { 9 }", [7,9,null]],
  ["7", "if (i>0) { 9 } else { Available }", [7,null,9]],
  ["7", "if (Available>0) { 9 } else { 7 }", [7,null,null]],
  ["7", "Available", [7,null,null]],
  ["Available", "9", [null,9,9]],
  ["if (1>0) { Available } else { 9 }", "9", [null,9,9]],
  ["Available", "acc", [null,null,null]],
  ["7", "peer", [7,null,9]],
  ["7", "9", [7,9,9]],
] as const;

const typedCarryCases = ["point","number[]","point[]"].flatMap(type => [
  { type, seed:"Bad", next:"Clean", expected:[null,9,9] },
  { type, seed:"Clean", next:"Bad", expected:[9,null,null] },
  { type, seed:"Bad", next:"acc", expected:[null,null,null] },
  { type, seed:"Clean", next:"peer", expected:[9,null,9] },
]);
it.each([
  ...carryCases.flatMap(([seed,next,expected]) => (next === "peer" || seed.startsWith("if") ? ["aliases"] : ["direct","aliases"]).map(mode => ({
    type: "number", mode, seed, next, expected
  }))),
  { type:"number", seed:"7", next:"inner", expected:[7,null,9] },
  { type:"point", seed:"Clean", next:"if (i>0) { Bad } else { Clean }", expected:[9,9,null] },
  { type:"number[]", seed:"Clean", next:"Cells", expected:[9,null,9] },
  { type:"point", seed:"Clean", next:"coordinate(x:if (i>0) { 9 } else { Available },y:0)", expected:[9,null,9] },
  { type:"point", seed:"Clean", next:"coordinate(x:if (i>0) { Available } else { 9 },y:0)", expected:[9,9,null] },
  ...typedCarryCases
].map(row => ({ mode: "aliases", ...row })))("#2941 temporal carry $mode $type $seed → $next", async ({type,seed,next,expected,mode}) => {
  const direct = mode === "direct";
  const access = (name: string) => name + (type.endsWith("[]") ? "[idx]" : "") + (type.startsWith("point") ? "#x" : "");
  const setup = direct ? "" : type === "number" ? `const Seed:number=${seed}` :
    type === "number[]" ? "const Bad:number[]=[Available]\nconst Clean:number[]=[9]" :
    type === "point" ? "point Bad=coordinate(x:Available,y:0)\npoint Clean=coordinate(x:9,y:0)" :
    `point P=coordinate(x:Available,y:0)
point Q=coordinate(x:9,y:0)
const Bad:point[]=[P,Q]
const Clean:point[]=[Q,P]`;
  const consumer = (name: string, binding: string, alias: string) => {
    if (direct) return `point ${name}=coordinate(x:${binding},y:0)`;
    if (type === "point[]") return `point ${name}=offset(from:${binding}[0],dx:0,dy:0)`;
    return `const ${alias}:number=${access(binding)}\npoint ${name}=coordinate(x:${alias},y:0)`;
  };
  const body = `${setup}
for i in range(min:0,max:1,step:1) carry acc:${type}=${!direct && type === "number" ? "Seed" : seed} ${direct ? "" : `carry peer:${type}=${type === "number" ? "Available" : "Bad"}`} {
 ${direct ? "" : `next peer=${type === "number" ? "9" : "Clean"}`}
 ${next === "inner" ? `for j in range(min:0,max:1,step:1) carry inner:number=acc {
   point InnerRead=coordinate(x:inner,y:0)
   next inner=if (j>0) { peer } else { 13 }
 }` : ""}
 ${next === "Cells" ? `const Cell:number=if (i>0) { 9 } else { Available }
 const Cells:number[]=[Cell,Available]` : ""}
 next acc=${next}
 ${consumer("Read", "acc", "Now")}
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
${consumer("Escape", "acc", "Final")}
point Copy=coordinate(x:Escape#x,y:0)
${direct ? "point Independent=coordinate(x:9,y:0)" : consumer("Independent", "peer", "Second")}`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual(expected.slice(0, 2));
    if (next === "inner") expect.soft(rows("InnerRead"), engine).toEqual([7, 13, null, 13]);
    expect.soft(["Zero","One","Escape","Copy","Independent","Other","Control","Fails"].map(name => {
      const point = result.computedGeometry.get(id(name));
      return point?.kind === "point" ? point.x : null;
    }), engine).toEqual([...expected, expected[2], 9, 11, null, null]);
  }
});

const geometrySnapshots = [
  ["if (i>0) { Bad } else { Clean }", [7,7,null]],
  ["if (i>0) { Clean } else { Bad }", [7,null,7]],
  ["if (Available>0) { Clean } else { Bad }", [7,null,null]],
  ["if (i>0) { Clean } else { if (Available>0) { Clean } else { Bad } }", [7,null,7]],
] as const;

it.each([
  { type: "literal", next: "if (Available>0) { Clean } else { Bad }", expected: [7,null,null] },
  { type: "point[]", next: "Bad", expected: [7,null,null] },
  { type: "point[]", next: "Clean", expected: [7,7,7] },
  ...["point", "path"].flatMap(type =>
    geometrySnapshots.map(([next, expected]) => ({ type, next, expected }))),
  { type: "point", next: "coordinate(x:if (i>0) { Available } else { 9 },y:0)", expected: [7,9,null] },
])("#2941 snapshot geometry $type $next", async ({type, next, expected}) => {
  const collection = type === "point[]";
  const path = type === "path";
  const value = collection ? "acc[0]" : "acc";
  const property = path ? "#length" : "#x";
  const setup = path ? `line Clean=segment(start:(0,0),end:(7,0))
line Bad=segment(start:(0,0),end:(Available,0))` : collection ? `point P=coordinate(x:7,y:0)
point Q=coordinate(x:Available,y:0)
const Clean:point[]=[P,Q]
const Bad:point[]=[Q,P]` : `point Clean=coordinate(x:7,y:0)
point Bad=coordinate(x:${type === "literal" ? 8 : "Available"},y:0)`;
  const body = `${setup}
for i in range(min:0,max:1,step:1) carry acc:${type === "literal" ? "point" : type}=Clean {
 ${collection ? "point Read=offset(from:acc[0],dx:0,dy:0)" : `const Now:number=${value}${property}
 point Read=coordinate(x:Now,y:0)`}
 next acc=${next}
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
${collection ? "point Escape=offset(from:acc[0],dx:0,dy:0)" : `const Final:number=${value}${property}
point Escape=coordinate(x:Final,y:0)`}
const Saved:${path ? "path" : "point"}=${value}
point A=${path ? "coordinate(x:Saved#length,y:0)" : "offset(from:Saved,dx:0,dy:0)"}`;
  for (const {engine, result, rows, id, compiled} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual(expected.slice(0, 2));
    expect.soft(["Zero","One","Escape","A","Other","Control","Fails"].map(name => {
      const point = result.computedGeometry.get(id(name));
      return point?.kind === "point" ? point.x : null;
    }), engine).toEqual([...expected, expected[2], 11, null, null]);
    const saved = compiled.moduleSemanticAnalysis?.geometryValues.find(v => v.name === "Saved");
    expect(saved).toBeDefined();
    const entry = [...result.computedGeometryValues!.values()].find(v =>
      v.occurrence.sourceStatementId === saved!.statementId);
    expect.soft(entry !== undefined, engine).toBe(expected[2] !== null);
  }
});

it.each(["scalar", "point", "peer"])("#2941 nested %s carry snapshots retain flattened reader ordinals", async mode => {
  const point = mode !== "scalar";
  const peer = mode === "peer";
  const type = point ? "point" : "number";
  const property = point ? "#x" : "";
  const next = point ? "if (i>0) { Clean } else { Bad }" : "if (i>0) { 7 } else { Available }";
  const body = `${point ? "point Clean=coordinate(x:7,y:0)\npoint Bad=coordinate(x:Available,y:0)" : ""}
for i in range(min:0,max:1,step:1) carry outer:${type}=${point ? "Clean" : "7"} ${peer ? "carry peer:point=Bad" : ""} {
 for j in range(min:0,max:1,step:1) carry inner:${type}=outer {
  const Now:number=inner${property}
  point Read=coordinate(x:Now,y:0)
  next inner=${peer ? "peer" : next}
 }
 const Then:number=inner${property}
 point End=coordinate(x:Then,y:0)
 next outer=inner
 ${peer ? "next peer=Clean" : ""}
}
point Two=coordinate(x:Read[2]#x,y:0)
point Three=coordinate(x:Read[3]#x,y:0)
const Saved:${type}=outer
point A=coordinate(x:Saved${property},y:0)`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual([7,null,null,7]);
    expect.soft(rows("End"), engine).toEqual([null,7]);
    expect.soft(["Two","Three","A","Other","Control","Fails"].map(name => {
      const point = result.computedGeometry.get(id(name));
      return point?.kind === "point" ? point.x : null;
    }), engine).toEqual([null,7,7,11,null,null]);
  }
});

it.each([
  { mode: "selected", condition: "idx>0" },
  { mode: "unselected", condition: "idx==0" },
  { mode: "forward", condition: "idx>0" },
  { mode: "nested", condition: "idx>0" },
  { mode: "ordinary", condition: "idx>0" },
  { mode: "success", condition: "idx>0" },
  { mode: "collection", condition: "idx>0" },
  { mode: "collection bypass", condition: "idx==0" },
])("#2941 conditional final geometry alias $mode", async ({mode, condition}) => {
  const collection = mode.startsWith("collection");
  const nested = mode === "nested";
  const value = collection ? "acc[idx]" : "acc";
  const alias = `const Saved:point=if (${condition}) { Clean } else { ${value} }`;
  const body = `point Clean=coordinate(x:7,y:0)
point Bad=coordinate(x:${mode === "success" ? 8 : "Available"},y:0)
${collection ? "const Start:point[]=[Clean,Bad]\nconst Finish:point[]=[Bad,Clean]" : ""}
for i in range(min:0,max:1,step:1) carry acc:${collection ? "point[]=Start" : "point=Clean"} {
 ${nested ? "for j in range(min:0,max:0,step:1) carry inner:point=acc {" : ""}
 const Local:point=${nested ? "inner" : value}
 point Read=offset(from:Local,dx:0,dy:0)
 ${nested ? "next inner=Clean\n }" : ""}
 next acc=${collection ? "Finish" : "if (i>0) { Bad } else { Clean }"}
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
${mode === "forward" ? "" : alias}
point A=offset(from:Saved,dx:0,dy:0)
point B=offset(from:${value},dx:0,dy:0)
${mode === "forward" ? alias : ""}`.split("\n").filter(line => line.trim()).join("\n");
  const final = mode === "ordinary" ? 3 : mode === "success" ? 8 : null;
  const saved = condition === "idx==0" ? 7 : final;
  const expectedRows = [7, collection ? null : 7];
  for (const {engine, result, rows, id, compiled} of await evaluateCarryFailure(body, mode !== "ordinary", mode === "ordinary")) {
    const statement = compiled.moduleSemanticAnalysis!.geometryValues.find(v => v.name === "Saved")!;
    const published = [...result.computedGeometryValues!.values()].some(v =>
      v.occurrence.sourceStatementId === statement.statementId);
    expect.soft(published, engine).toBe(saved !== null);
    expect.soft(result.errors.filter(e => e.message.includes("carry next geometry")), engine).toEqual([]);
    expect.soft(rows("Read"), engine).toEqual(expectedRows);
    expect.soft(["Zero","One","A","B","Other"].map(name => {
      const point = result.computedGeometry.get(id(name));
      return point?.kind === "point" ? point.x : null;
    }), engine).toEqual([...expectedRows, saved, final, 11]);
  }
});
// Equal numeric values force publication to distinguish occurrences by their reads.
for (const family of ["scalar", "generic", "nested", "geometry", "constGeometry",
  "record", "recordGeneric", "unselected", "ordinary"]) {
  it.each([
    ["Available,3", [null, 3]],
    ["3,Available", [3, null]],
    ["3,3", [3, 3]]
  ] as const)("#2941 memberIteration " + family + " [%s]", async (items, mixed) => {
    const values = items.split(",");
    const geometry = family === "geometry" || family === "constGeometry";
    const record = family === "record" || family === "recordGeneric";
    const point = (name: string) => family === "constGeometry" ? `const ${name}:point` : `point ${name}`;
    const source = geometry ? `${point("P")}=coordinate(x:${values[0]}+idx,y:0)
${point("Q")}=coordinate(x:${values[1]}+idx,y:0)
const Items:point[]=[P,Q]` : record ? `record R(v:number,w:number)
const Items:R[]=[${values.map(v => `R(v:${v},w:Available)`).join(",")}]` : `const Items:number[]=[${items}]`;
    const value = geometry ? "item#x" : record ? "item.v" :
      family === "unselected" ? "if(1>2){item}else{3}" : "item";
    const carry = family !== "generic" && family !== "recordGeneric";
    const nested = family === "nested" ? `for j in Items {
  point Inside=coordinate(x:item,y:0)
  point Inner=coordinate(x:j,y:0)
 }` : "";
    const results = await evaluateCarryFailure(`${source}
for item in Items ${carry ? "carry acc:number=7" : ""} {
 point Read=coordinate(x:${value},y:0)
 ${nested}
 ${carry ? "next acc=" + value : ""}
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
${carry ? "point Escape=coordinate(x:acc,y:0)" : ""}`, family !== "ordinary", family === "ordinary");
    const expected = family === "unselected" || family === "ordinary" ? [3, 3] : mixed;
    const [first, last] = expected;
    for (const { engine, result, rows, id } of results) {
      expect(rows("Read"), engine).toEqual(expected);
      if (nested) {
        expect(rows("Inside"), engine).toEqual([first, first, last, last]);
        expect(rows("Inner"), engine).toEqual([first, last, first, last]);
      }
      for (const [name, x] of Object.entries({ Zero: first, One: last, Other: 11, ...(carry ? { Escape: last } : {}) })) {
        const point = result.computedGeometry.get(id(name));
        if (x === null) expect(point, engine + name).toBeUndefined();
        else expect(point, engine + name).toMatchObject({ kind: "point", x });
        expect(result.errors.some(e => e.elementId === id(name)), engine + name).toBe(x === null);
      }
    }
  });
}

it.each([
  ["min", "Available", "4", "1", [null, null]],
  ["max", "2", "Available", "1", [null, null]],
  ["step", "1", "5", "Available", [null, null]],
  ["generic", "Available", "4", "1", [null, null]],
  ["literal", "3", "4", "1", [3, 4]],
  ["unselected", "if(1>2){Available}else{3}", "4", "1", [3, 4]],
  ["success", "Available", "4", "1", [3, 4]],
  ["ordinary", "Available", "4", "1", [3, 4]]
] as const)("#2941 rangeIteration %s", async (mode, min, max, step, expected) => {
  const carry = mode !== "generic";
  const body = `for i in range(min:${min},max:${max},step:${step}) ${carry ? "carry acc:number=0" : ""} {
 point Read=coordinate(x:i,y:0)
 ${carry ? "next acc=i" : ""}
}
point Zero=coordinate(x:Read[0]#x,y:0)
point One=coordinate(x:Read[1]#x,y:0)
${carry ? "point Escape=coordinate(x:acc,y:0)" : ""}
for k in range(min:3,max:4,step:1) {
 point Independent=coordinate(x:k,y:0)
}`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body, mode !== "success" && mode !== "ordinary", mode === "ordinary")) {
    expect(rows("Read"), engine).toEqual(expected);
    expect(rows("Independent"), engine).toEqual([3, 4]);
    for (const [name, x] of Object.entries({ Zero: expected[0], One: expected[1], Other: 11, ...(carry ? { Escape: expected[1] } : {}) })) {
      const point = result.computedGeometry.get(id(name));
      if (x === null) expect(point, engine + name).toBeUndefined();
      else expect(point, engine + name).toMatchObject({ kind: "point", x });
    }
  }
});

it("#2941 rangeIteration nested controls are occurrence specific", async () => {
  const body = `const Starts:number[]=[Available,3]
for j in Starts {
 for i in range(min:j,max:4,step:1) {
  point Read=coordinate(x:i,y:0)
 }
}`;
  for (const {engine, rows} of await evaluateCarryFailure(body)) {
    expect(rows("Read"), engine).toEqual([null, null, 3, 4]);
  }
});

it.each(["Available", "3"])("#2941 rangeIteration escaped values from %s", async min => {
  const body = `point Seed=coordinate(x:7,y:0)
const Initial:number[]=[7]
for i in range(min:${min},max:4,step:1) carry pos:point=Seed carry vals:number[]=Initial {
 const Item:number=i
 const Cells:number[]=[Item]
 const Now:number=vals[idx]
 point Read=coordinate(x:Now,y:0)
 next pos=coordinate(x:i,y:0)
 next vals=Cells
}
const Last:number=vals[idx]
point Value=offset(from:pos,dx:0,dy:0)
point Cell=coordinate(x:Last,y:0)`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual([7, min === "3" ? 3 : null]);
    for (const name of ["Value", "Cell"]) {
      const point = result.computedGeometry.get(id(name));
      if (min === "3") expect.soft(point, engine + name).toMatchObject({ kind: "point", x: 4 });
      else expect.soft(point, engine + name).toBeUndefined();
    }
  }
});

it.each(["Available", "3"])("#2941 rangeIteration nested range from %s", async min => {
  const body = `for j in range(min:${min},max:4,step:1) {
 for i in range(min:j,max:4,step:1) {
  point Read=coordinate(x:i,y:0)
 }
}`;
  for (const {engine, rows} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual(min === "3" ? [3, 4, 4] : [null, null, null]);
  }
});

it("#2941 rangeIteration geometry control", async () => {
  const body = `point Bound=coordinate(x:Available,y:0)
for i in range(min:Bound#x,max:4,step:1) {
 point Read=coordinate(x:i,y:0)
}`;
  for (const {engine, rows} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual([null, null]);
  }
});

it("#2941 rangeIteration nested carry uses the final invocation", async () => {
  const body = `const Starts:number[]=[Available,3]
for j in Starts carry acc:number=7 {
 for i in range(min:j,max:4,step:1) carry inner:number=acc {
  point Read=coordinate(x:i,y:0)
  next inner=i
 }
 next acc=inner
}
point Escape=coordinate(x:acc,y:0)`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body)) {
    expect.soft(rows("Read"), engine).toEqual([null, null, 3, 4]);
    expect.soft(result.computedGeometry.get(id("Escape")), engine).toMatchObject({ kind: "point", x: 4 });
  }
});

it("#2941 rangeIteration selected conditional control fails before frame entry", async () => {
  const body = `for i in range(min:if(1>0){Available}else{3},max:4,step:1) carry acc:number=0 {
 point Read=coordinate(x:i,y:0)
 next acc=i
}
point Escape=coordinate(x:acc,y:0)`;
  for (const {engine, result, rows, id} of await evaluateCarryFailure(body)) {
    expect(rows("Read"), engine).toEqual([]);
    expect(result.computedGeometry.has(id("Escape")), engine).toBe(false);
    expect(result.computedGeometry.get(id("Other")), engine).toMatchObject({ kind: "point", x: 11 });
  }
});

it.each([
  ["failed", "Available", true],
  ["same coordinates", "Available-3", true],
  ["selected", "if(1>0){Available}else{3}", true],
  ["unselected", "if(1<0){Available}else{3}", false],
  ["literal", "3", false],
  ["healthy", "Available", false],
  ["ordinary", "Available", false]
] as const)("#2941 transformation prefix withdrawal %s", async (mode, dx, withdrawn) => {
  const body = `point Forward=coordinate(x:P#end#x,y:0)
line P=segment(start:(0,0),end:(7,0))
point Before=coordinate(x:P#end#x,y:0)
move P(from:(0,0),to:(2,0))
point Middle=coordinate(x:P#end#x,y:0)
const saved:line=P
move P(from:(0,0),to:(${dx},0))
point After=coordinate(x:P#end#x,y:0)
reverse P()
point Last=coordinate(x:P#start#x,y:0)
line Preview=from(source:saved)
group All=[P,Preview]
layout L {
 place All(at:(0,0))
}
svg S(layout:L,layers:[default])`;
  for (const { engine, result, id, compiled } of await evaluateCarryFailure(
    body,
    mode !== "healthy" && mode !== "ordinary",
    mode === "ordinary"
  )) {
    for (const [name, x] of [
      ["Forward", 7],
      ["Before", 7],
      ["Middle", 9],
      ["Other", 11]
    ] as const) {
      expect.soft(result.computedGeometry.get(id(name)), engine + name).toMatchObject({ x });
      expect.soft(result.preMutationGeometry?.get(id(name)), engine + name).toMatchObject({ x });
      expect
        .soft(
          result.errors.some((e) => e.elementId === id(name)),
          engine + name
        )
        .toBe(false);
    }
    expect.soft(result.computedGeometry.get(id("Preview")), engine).toMatchObject({ end: { x: 9 } });
    for (const name of ["P", "After", "Last"]) {
      expect.soft(result.computedGeometry.has(id(name)), engine + name).toBe(!withdrawn);
      expect.soft(result.preMutationGeometry?.has(id(name)), engine + name).toBe(!withdrawn);
      expect
        .soft(
          result.errors.some((e) => e.elementId === id(name)),
          engine + name
        )
        .toBe(withdrawn);
    }
    const stages = [...result.transformationStageGeometry!.values()];
    expect.soft(stages, engine).toHaveLength(withdrawn ? 2 : 6);
    if (withdrawn) for (const stage of stages) expect.soft(stage, engine).toMatchObject({ end: { x: 9 } });
    else {
      expect.soft(result.computedGeometry.get(id("P")), engine).toMatchObject({ start: { x: 12 }, end: { x: 5 } });
      for (const name of ["After", "Last"])
        expect.soft(result.computedGeometry.get(id(name)), engine).toMatchObject({ x: 12 });
    }
    const output = () =>
      buildOutputPlan({ compiledDocument: compiled, output: compiled.document.svgOutputs[0]!, evaluation: result });
    if (withdrawn) expect.soft(output, engine).toThrow(/Output evaluation failed/);
    else
      expect
        .soft(
          output().drawables.map((row) => row.elementId),
          engine
        )
        .toEqual([id("P"), id("Preview")]);
  }
});

it("#2941 transformation prefix withdrawal indexed", async () => {
  const body = `for i in range(min:0,max:1,step:1){
 line Rail=segment(start:(0,0),end:(7,0))
 point Before=coordinate(x:Rail#end#x,y:0)
 move Rail[0](from:(0,0),to:(Available,0))
 point Inside=coordinate(x:Rail#end#x,y:0)
}
point Later=coordinate(x:Rail[0]#end#x,y:0)
point Clean=coordinate(x:Rail[1]#end#x,y:0)`;
  for (const { engine, result, rows, id } of await evaluateCarryFailure(body)) {
    expect.soft(rows("Before"), engine).toEqual([7, 7]);
    expect.soft(rows("Inside"), engine).toEqual([null, 7]);
    expect.soft(result.computedGeometry.get(id("Clean")), engine).toMatchObject({ x: 7 });
    expect.soft(result.computedGeometry.has(id("Later")), engine).toBe(false);
    const ids = result
      .forGroupGeneratedRows!.filter((r) => r.templateElementId === id("Rail"))
      .map((r) => r.generatedElementId);
    expect
      .soft(
        ids.map((key) => result.computedGeometry.has(key)),
        engine
      )
      .toEqual([false, true]);
  }
});

it.each([
  ["extend P#end(to:(Available,0))", false],
  ["mirrorMove P(axis1:(Available,0),axis2:(3,1))", false],
  ["move [P,Q](from:(0,0),to:(Available,0))", true],
  ["edge [P#end,Q#start](index:Available-3)", true],
  ["if (Available>0){\n reverse P()\n}", false]
] as const)("#2941 transformation prefix withdrawal %s", async (recipe, coupled) => {
  const body = `line P=segment(start:(0,0),end:(7,0))
line Q=segment(start:(5,-5),end:(5,5))
point Before=coordinate(x:P#end#x,y:0)
point Peer=coordinate(x:Q#start#y,y:0)
${recipe}
point After=coordinate(x:P#end#x,y:0)
point Later=coordinate(x:Q#start#y,y:0)`;
  for (const fail of [true, false])
    for (const { engine, result, id } of await evaluateCarryFailure(body, fail)) {
      expect.soft(result.computedGeometry.get(id("Before")), engine).toMatchObject({ x: 7 });
      expect.soft(result.computedGeometry.get(id("Peer")), engine).toMatchObject({ x: -5 });
      for (const name of ["P", "After", "Q", "Later"]) {
        const valid = !fail || (!coupled && (name === "Q" || name === "Later"));
        expect.soft(result.computedGeometry.has(id(name)), engine + name).toBe(valid);
        expect.soft(result.preMutationGeometry?.has(id(name)), engine + name).toBe(valid);
      }
    }
});

it("#2941 transformation prefix withdrawal per generated invocation", async () => {
  const body = `const Offsets:number[]=[3,Available]
for i in Offsets{
 line Rail=segment(start:(0,0),end:(7,0))
 point Before=coordinate(x:Rail#end#x,y:0)
 move Rail(from:(0,0),to:(i,0))
 point Inside=coordinate(x:Rail#end#x,y:0)
 reverse Rail()
}
point Later=coordinate(x:Rail[1]#start#x,y:0)
point Clean=coordinate(x:Rail[0]#start#x,y:0)`;
  for (const { engine, result, rows, id } of await evaluateCarryFailure(body)) {
    expect.soft(rows("Before"), engine).toEqual([7, 7]);
    expect.soft(rows("Inside"), engine).toEqual([10, null]);
    expect.soft(result.computedGeometry.get(id("Clean")), engine).toMatchObject({ x: 10 });
    expect.soft(result.computedGeometry.has(id("Later")), engine).toBe(false);
  }
});

it("#2941 transformation prefix withdrawal preserves independent array members", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
point Before=coordinate(x:P#end#x,y:0)
const earlier:line[]=[P]
move P(from:(0,0),to:(Available,0))
point After=coordinate(x:P#end#x,y:0)
const later:line[]=[P]
line CopyBefore=from(source:earlier[idx])
line CopyAfter=from(source:later[idx])`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("Before")), engine).toMatchObject({ x: 7 });
    expect.soft(result.computedGeometry.get(id("CopyBefore")), engine).toMatchObject({ end: { x: 7 } });
    for (const name of ["P", "After", "CopyAfter"])
      expect.soft(result.computedGeometry.has(id(name)), engine + name).toBe(false);
    expect.soft(result.transformationStageGeometry?.size, engine).toBe(0);
  }
});

it("#2941 transformation prefix withdrawal skips unexecuted recipe arguments", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
if (1<0){
 move P(from:(0,0),to:(Available,0))
}
reverse P()
point After=coordinate(x:P#start#x,y:0)`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("P")), engine).toMatchObject({ start: { x: 7 } });
    expect.soft(result.computedGeometry.get(id("After")), engine).toMatchObject({ x: 7 });
  }
});

it("#2941 transformation prefix withdrawal preserves a bare base reader", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
point Before=coordinate(x:P#end#x,y:0)
move P(from:(0,0),to:(Available,0))
point After=coordinate(x:P#end#x,y:0)`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("Before")), engine).toMatchObject({ x: 7 });
    expect.soft(result.computedGeometry.get(id("Other")), engine).toMatchObject({ x: 11 });
    for (const name of ["P", "After"]) {
      expect.soft(result.computedGeometry.has(id(name)), engine).toBe(false);
      expect.soft(result.preMutationGeometry?.has(id(name)), engine).toBe(false);
      expect
        .soft(result.geometryMutationExecutions?.some((e) => e.targetElementIds.includes(id(name))) ?? false, engine)
        .toBe(false);
    }
    expect.soft(result.transformationStageGeometry?.size, engine).toBe(0);
  }
});

it("#2941 transformation prefix withdrawal ignores a skipped geometry operand", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
point Bad=coordinate(x:Available,y:0)
if (1<0){
 move P(from:(0,0),to:Bad)
}
point After=coordinate(x:P#end#x,y:0)`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("P")), engine).toMatchObject({ end: { x: 7 } });
    expect.soft(result.computedGeometry.get(id("After")), engine).toMatchObject({ x: 7 });
  }
});

it("#2941 transformation prefix withdrawal follows an active geometry operand", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
point Bad=coordinate(x:Available,y:0)
point Before=coordinate(x:P#end#x,y:0)
move P(from:(0,0),to:Bad)
point After=coordinate(x:P#end#x,y:0)`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("Before")), engine).toMatchObject({ x: 7 });
    expect.soft(result.computedGeometry.has(id("P")), engine).toBe(false);
    expect.soft(result.computedGeometry.has(id("After")), engine).toBe(false);
  }
});

it("#2941 transformation prefix withdrawal leaves skipped targets independent", async () => {
  const body = `line P=segment(start:(0,0),end:(7,0))
line Q=segment(start:(0,0),end:(7,0))
move P(from:(0,0),to:(Available,0))
if (1<0){
 move [P,Q](from:(0,0),to:(3,0))
}
point After=coordinate(x:Q#end#x,y:0)`;
  for (const { engine, result, id } of await evaluateCarryFailure(body)) {
    expect.soft(result.computedGeometry.get(id("Q")), engine).toMatchObject({ end: { x: 7 } });
    expect.soft(result.computedGeometry.get(id("After")), engine).toMatchObject({ x: 7 });
    expect.soft(result.computedGeometry.has(id("P")), engine).toBe(false);
  }
});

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

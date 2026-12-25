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

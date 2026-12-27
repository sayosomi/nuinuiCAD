import { describe, expect, inject, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { elementDragParameterChoicesFor } from "../model/elementDragTransforms";
import { projectMixedPolarDrag } from "../model/mixedPolarDrag";
import { mixedPolarDragConstraintFor } from "./canvasMixedPolarDrag";
import { evaluationPayloadToResult } from "../geometry/evaluationPayload";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";

describe("Canvas mixed polar drag angle authority", () => {
  it("uses the evaluator's normalized downward direction, not its negative equivalent", () => {
    const source = [
      "nui 1",
      "point O = coordinate(x: 0, y: 0)",
      "point Heading = coordinate(x: 0, y: -40)",
      "point P = polar(from: O, angle: angle(O, Heading), distance: 10)"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    if (!isLastGoodDslDocument(compiled)) throw new Error("Expected the ordinary polar fixture to compile");
    const elements = compiled.document.elements;
    const point = elements.find(element => element.name === "P");
    if (point?.type !== "polarOffsetPoint") throw new Error("Expected the ordinary authored polar point");
    const evaluation = evaluateElementsReference(elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluation.errors).toEqual([]);
    const constraint = mixedPolarDragConstraintFor(compiled, evaluation, point);
    expect(constraint).toMatchObject({ fixed: "angle", angleDeg: 270 });
    if (!constraint) throw new Error("Expected the current point to be draggable");
    // The SVG coordinates can't distinguish opposite signs at this scale.
    // Check the geometry before projection to screen so -90 cannot pass.
    expect(projectMixedPolarDrag(constraint, 0, -6)?.point.x).toBeLessThan(0);
  });
  it.each([
    {expr:"angle: K+330, distance: 10",constant:120,angleDeg:450,distance:10,admitted:true},
    {expr:"angle: (K +\n  330), distance: 10",constant:120,angleDeg:450,distance:10,admitted:true},
    {expr:"angle: 0, distance: K+5",constant:5,angleDeg:0,distance:10,admitted:true},
    {expr:"angle: K+330, distance: 0",constant:120,angleDeg:450,distance:0,admitted:true},
    {expr:"angle: 90, distance: K-15",constant:5,angleDeg:90,distance:-10,admitted:true},
    {expr:"angle: K+330, distance: -10",constant:120,angleDeg:450,distance:-10,admitted:true},
    {expr:"angle: 90, distance: K-5",constant:5,angleDeg:90,distance:0,admitted:false}
  ])("publishes actual fixed input even when final geometry alone loses it: $expr",async({expr,constant,angleDeg,distance,admitted})=>{
    const source=["nui 1","point O = coordinate(x: 3, y: 4)",`const K: number = ${constant}`,
      `point P = polar(from: O, ${expr})`].join("\n");
    const compiled=compileFreshCanonicalText(source,true).currentCompiled;
    if(!isLastGoodDslDocument(compiled))throw Error("expected compiled source");
    const elements=compiled.document.elements;
    const point=elements.find(element=>element.name==="P");
    const origin=elements.find(element=>element.name==="O");
    if(point?.type!=="polarOffsetPoint"||!origin)throw Error("expected polar and anchor");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const reference=evaluateElementsReference(elements,options);
      const rust=evaluationPayloadToResult(await client.evaluate(elements,options));
      const expected={elementId:point.id,kind:"polar",angleDeg,distance,origin:{x:3,y:4},originElementId:origin.id};
      for(const evaluation of [reference,rust]){
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.consumedGeometryInputs?.get(point.id)).toEqual(expected);
        const constraint=mixedPolarDragConstraintFor(compiled,evaluation,point);
        expect(Boolean(constraint)).toBe(admitted);
        if(admitted){
          expect(constraint).toMatchObject(typeof point.angleDeg==="number"?{fixed:"distance",distance}:{fixed:"angle",angleDeg});
          expect(mixedPolarDragConstraintFor(compiled,{...evaluation,consumedGeometryInputs:new Map()},point)).toBeNull();
          expect(mixedPolarDragConstraintFor(compiled,{...evaluation,geometryMutationExecutions:[{mutationElementId:"mutation",targetElementIds:[point.id]}]},point)).toBeNull();
        }
      }
    }finally{client.dispose();}
  });
  it.each([
    {body:["point O=coordinate(x:0,y:0)","point P=polar(from:O,angle:P#input#distance*3,distance:10)"],admitted:false},
    {body:["point O=coordinate(x:0,y:0)","point P=polar(from:O,angle:K,distance:10)","const K:number=P#input#distance*3"],admitted:false},
    {body:["point O=coordinate(x:0,y:0)","const K:number=P#input#distance*3","point P=polar(from:O,angle:K,distance:10)"],admitted:false},
    {body:["point O=coordinate(x:0,y:0)","point P=polar(from:O,angle:30,distance:P#input#angle+10)"],admitted:false},
    {body:["point O=coordinate(x:P#input#distance,y:0)","point P=polar(from:O,angle:15+15,distance:10)"],admitted:false},
    {body:["point O=coordinate(x:0,y:0)","point P=polar(from:O,angle:15+15,distance:10)","point Q=coordinate(x:P#input#distance,y:0)"],admitted:true}
  ])("proves fixed operand and origin invariant before drag: $body", async({body,admitted})=>{
    const compiled=compileFreshCanonicalText(["nui 1",...body].join("\n"),true).currentCompiled;
    if(!isLastGoodDslDocument(compiled))throw Error("expected compiled invariant fixture");
    const elements=compiled.document.elements,point=elements.find(element=>element.name==="P");
    if(point?.type!=="polarOffsetPoint")throw Error("expected polar");
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      for(const evaluation of [evaluateElementsReference(elements,options),evaluationPayloadToResult(await client.evaluate(elements,options))]){
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.consumedGeometryInputs?.get(point.id)).toBeDefined();
        expect(Boolean(mixedPolarDragConstraintFor(compiled,evaluation,point))).toBe(admitted);
      }
    }finally{client.dispose();}
  });
  it.each([
    {args:"angle:K+30,distance:10",calls:1,admitted:true},
    {args:"angle:K+30,distance:10",calls:2,admitted:false},
    {args:"angle:P#input#distance*3,distance:10",calls:1,admitted:false},
    {args:"angle:30,distance:K+10",calls:1,admitted:true}
  ].flatMap(row=>[false,true].map(immutable=>({...row,immutable}))))("uses exact singleton Module owner and parameter origin: $args $calls immutable=$immutable",async({args,calls,admitted,immutable})=>{
    const source=["nui 1",`${immutable?"const A:point":"point A"}=coordinate(x:3,y:4)`,`${immutable?"const B:point":"point B"}=coordinate(x:30,y:40)`,"module M(anchor:point) {",
      "const K:number=0","namespace Deep {","namespace Nested {",`point P=polar(from:anchor,${args})`,"point Q=coordinate(x:P#input#distance,y:50)","}","}","}","example {","instance One=M(anchor:A)",...(calls===2?["instance Two=M(anchor:B)"]:[]),"}"].join("\n");
    const compiled=compileFreshCanonicalText(source,true).currentCompiled;
    if(!isLastGoodDslDocument(compiled))throw Error(JSON.stringify(compiled.diagnostics));
    const elements=compiled.document.elements,points=elements.filter(element=>element.name==="P");
    expect(points).toHaveLength(calls);
    const options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      for(const evaluation of [evaluateElementsReference(elements,options),evaluationPayloadToResult(await client.evaluate(elements,options))]){
        expect(evaluation.errors).toEqual([]);
        for(const point of points){
          if(point.type!=="polarOffsetPoint")throw Error("expected polar");
          expect(evaluation.consumedGeometryInputs?.get(point.id)).toBeDefined();
          expect(Boolean(mixedPolarDragConstraintFor(compiled,evaluation,point))).toBe(admitted);
          if(admitted)expect(elementDragParameterChoicesFor(elements,evaluation,compiled)({kind:"point",elementId:point.id})).toEqual([["distance","angleDeg"]]);
        }
      }
    }finally{client.dispose();}
  });
  it.each([
    { body:["point P = polar(from: O, angle: 10/O#x, distance: 10)"], angles:[] },
    { body:["for i in range(min:0,max:2,step:1) {","  point P = polar(from: O, angle: i*90, distance: 10)","}"], angles:[0,90,180] }
  ])("publishes only actual successful occurrences: $body",async({body,angles})=>{
    const source=["nui 1","point O = coordinate(x:0,y:0)",...body].join("\n");
    const compiled=compileFreshCanonicalText(source,true).currentCompiled;
    if(!isLastGoodDslDocument(compiled))throw Error("expected compiled input fixture");
    const elements=compiled.document.elements, options=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
    const client=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:inject("rustStdioParityBinaryPath" as never) as unknown as string});
    try{
      const reference=evaluateElementsReference(elements,options),rust=evaluationPayloadToResult(await client.evaluate(elements,options));
      const rows=[...rust.consumedGeometryInputs?.values()??[]];
      expect(rows.map(row=>row.angleDeg).sort((a,b)=>a-b)).toEqual(angles);
      expect(new Map(reference.consumedGeometryInputs??[])).toEqual(new Map(rust.consumedGeometryInputs??[]));
      expect(new Set(rows.map(row=>row.elementId)).size).toBe(rows.length);
      for(const row of rows)expect(rust.computedGeometry.get(row.elementId)?.kind).toBe("point");
    }finally{client.dispose();}
  });
});

describe("#3228 immutable polar origin", () => {
  it.each([
    { origin: "const O:point=coordinate(x:3,y:4)", from: "O", args: "angle:K+40,distance:0", admitted: true },
    { origin: "const O:point=coordinate(x:3,y:4)\npoint Heading=coordinate(x:40,y:4)", from: "O", args: "angle:angle(O,Heading),distance:0", admitted: true },
    { origin: "const O:point=coordinate(x:3,y:4)", from: "O", args: "angle:K+40,distance:-35", admitted: true },
    { origin: "const O:point=coordinate(x:3,y:4)", from: "O", args: "angle:90,distance:K-40", admitted: true },
    { origin: "const O:line=segment(start:(3,4),end:(10,12))", from: "O#start", args: "angle:K+40,distance:0", admitted: true },
    { origin: "const O:point=coordinate(x:P#input#distance,y:4)", from: "O", args: "angle:K+40,distance:5", admitted: false },
    { origin: "const O:point=coordinate(x:3,y:4)", from: "O", args: "angle:90,distance:K-5", admitted: false }
  ])("proves exact immutable origin $from / $args", async ({ origin, from, args, admitted }) => {
    const source = ["nui 1", "const K:number=5", origin, `point P=polar(from:${from},${args})`].join("\n");
    const compiled = compileFreshCanonicalText(source, true).currentCompiled;
    if (!isLastGoodDslDocument(compiled)) throw Error(JSON.stringify(compiled.diagnostics));
    const elements = compiled.document.elements;
    const point = elements.find(element => element.name === "P");
    if (point?.type !== "polarOffsetPoint" || point.fromPoint?.mode !== "geometryValue") throw Error("Expected immutable point anchor");
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
    try {
      for (const evaluation of [evaluateElementsReference(elements, options), evaluationPayloadToResult(await client.evaluate(elements, options))]) {
        expect(evaluation.errors).toEqual([]);
        const constraint = mixedPolarDragConstraintFor(compiled, evaluation, point);
        expect(Boolean(constraint)).toBe(admitted);
        if (admitted) {
          expect(constraint?.origin).toEqual({ x: 3, y: 4 });
          expect(elementDragParameterChoicesFor(elements, evaluation, compiled)({ kind: "point", elementId: point.id })).toEqual([["distance", "angleDeg"]]);
          expect(mixedPolarDragConstraintFor(compiled, { ...evaluation, computedGeometryValues: new Map() }, point)).toBeNull();
          expect(mixedPolarDragConstraintFor(compiled, { ...evaluation, consumedGeometryInputs: new Map() }, point)).toBeNull();
        }
      }
    } finally { client.dispose(); }
  });
});

it.each([
  ["module-local", "module M(){\nconst O:point=coordinate(x:3,y:4)\nconst K:number=5\npoint P=polar(from:O,angle:K+30,distance:0)\n}\ninstance A=M()"],
  ["parameter-endpoint", "const O:line=segment(start:(3,4),end:(8,9))\nmodule M(Base:point){\nconst K:number=5\npoint P=polar(from:Base,angle:K+30,distance:0)\n}\ninstance A=M(Base:O#start)"]
])("#3228 resolves exact concrete immutable origin: %s", async (_kind, body) => {
  const compiled = compileFreshCanonicalText("nui 1\n"+body, true).currentCompiled;
  if (!isLastGoodDslDocument(compiled)) throw Error(JSON.stringify(compiled.diagnostics));
  const elements = compiled.document.elements;
  const point = elements.find(element => element.name === "P");
  if (point?.type !== "polarOffsetPoint") throw Error("Missing polar");
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  const client = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string });
  try {
    for (const evaluation of [evaluateElementsReference(elements,options), evaluationPayloadToResult(await client.evaluate(elements,options))]) {
      expect(evaluation.errors).toEqual([]);
      expect(mixedPolarDragConstraintFor(compiled,evaluation,point)?.origin).toEqual({x:3,y:4});
      expect(elementDragParameterChoicesFor(elements,evaluation,compiled)({kind:"point",elementId:point.id})).toEqual([["distance","angleDeg"]]);
    }
  } finally { client.dispose(); }
});

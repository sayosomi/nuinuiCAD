import { describe, expect, it } from "vitest";
import { planAbsolutePointConversion,planCoordinateOffsetConversion,sourcePointConversionAvailabilityAt,type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { coordinatePointConversionTargetEligibility } from "../commands/coordinatePointConversion";

const fixture = [
  "nui 1",
  "const height: number = 8",
  "point Base = coordinate(x: 10, y: 20)",
  "point Target = coordinate(",
  "  x: Base#x - 10.109516952144695, // x preserved",
  "  y: Base#y + height / 2,",
  ")",
  "point Use = offset(from: Target, dx: 1, dy: 0)",
  ""
].join("\n");

const at = (raw: string, direction: CoordinateOffsetDirection) => {
  const result = compileFreshCanonicalText(raw, true);
  if (result.status === "fatal") throw Error(JSON.stringify(result.diagnostics));
  const compiled = result.doc;
  const source = { normalizedSource: raw, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  const caret = raw.indexOf("point Target") + "point ".length;
  return planCoordinateOffsetConversion(source, compiled, caret, caret, direction);
};

describe("symbolic coordinate / offset conversion", () => {
  it("characterizes the existing absolute-only path at the exact authored relative point", () => {
    const result = compileFreshCanonicalText(fixture, true);
    if (result.status === "fatal") throw Error(JSON.stringify(result.diagnostics));
    const target = result.doc.document.elements.find(e => e.name === "Target")!;
    const evaluation = evaluateElements(result.doc.document.elements, buildEvaluationOptions({ compiledDocument: result.doc, evaluationLimitIndex: undefined }));
    expect(evaluation.computedGeometry.get(target.id)).toMatchObject({ x: -0.10951695214469481, y: 24 });
    expect(coordinatePointConversionTargetEligibility({ document: result, evaluation }, target.id).eligible).toBe(false);
    expect(at(fixture.replace("Base#x - 10.109516952144695", "3").replace("Base#y + height / 2", "4"), "to-offset").status)
      .toBe("not-relative-coordinate");
  });

  it("preserves precision, authored comments, and live scalar and point references in both directions", () => {
    const one = at(fixture, "to-offset");
    expect(one.status).toBe("planned");
    if (one.status !== "planned") return;
    const next = one.plan.candidate.spans.sourceMap.source;
    expect(next).toContain("  from: Base,\n  dx: -10.109516952144695, // x preserved\n  dy: height / 2,");
    expect(next).toContain("point Use = offset(from: Target, dx: 1, dy: 0)");
    const two = at(next, "to-coordinate");
    expect(two.status).toBe("planned");
    if (two.status !== "planned") return;
    expect(two.plan.candidate.spans.sourceMap.source).toContain("x: Base#x - 10.109516952144695, // x preserved");
    expect(two.plan.candidate.spans.sourceMap.source).toContain("y: Base#y + height / 2,");
  });

  it("resolves differently spelled axes and preserves a dependent expression's parentheses", () => {
    const raw = fixture.replace("Base#x - 10.109516952144695", "::Base#x - (height + 2)");
    const result = at(raw, "to-offset");
    expect(result.status).toBe("planned");
    if (result.status === "planned") {
      expect(result.plan.candidate.spans.sourceMap.source).toContain("from: ::Base,");
      expect(result.plan.candidate.spans.sourceMap.source).toContain("dx: -(height + 2)");
    }
  });

  it("rejects a construction-input consumer rather than changing its meaning", () => {
    expect(at(fixture + "const Inspect: number = Target#input#x\n", "to-offset").status).toBe("rejected");
  });

  it("does not delegate a mismatched relative expression to the numeric fallback", () => {
    const others = fixture.replace("point Target", "point Other = coordinate(x: 10, y: 20)\npoint Target")
      .replace("Base#y +", "Other#y +");
    expect(at(others, "to-offset").status).toBe("rejected");
  });
});

it.each([
  [
    "const Origin: point = coordinate(x: 10, y: 20)\nconst Alias: point = Origin",
    "Origin#x", "Alias#y"
  ],
  ["line Edge = segment(start: (10, 20), end: (30, 40))", "Edge#start#x", "Edge#end#y"]
])("does not unite distinct canonical point references", (setup, x, y) => {
  const source = ["nui 1", setup, `point Target = coordinate(x: ${x} + 3, y: ${y} + 4)`].join("\n");
  expect(at(source, "to-offset").status).toBe("rejected");
});

it("proves the unused Module definition in both directions without creating an instance", () => {
  const source = [
    "nui 1", "export module Marker(Base: point, height: number) {",
    "  point Target = coordinate(x: Base#x - 10, y: Base#y + height / 2)", "  export { Target: Target }", "}"
  ].join("\n");
  const forward = at(source, "to-offset");
  expect(forward.status).toBe("planned");
  if (forward.status !== "planned") return;
  const candidate = forward.plan.candidate;
  expect(candidate.spans.sourceMap.source).toContain("offset(from: Base, dx: -10, dy: height / 2)");
  expect(candidate.moduleMaterialization?.executionStatements ?? []).toHaveLength(0);
  expect(at(candidate.spans.sourceMap.source, "to-coordinate").status).toBe("planned");
});

it.each([
  ["separate Module instances", [
    "module M() {", "  point Base = coordinate(x: 10, y: 20)", "  export { Base: Base }", "}",
    "instance First = M()", "instance Second = M()"
  ], "First.Base#x", "Second.Base#y"],
  ["equal index values from different bindings", [
    "point P = coordinate(x: 10, y: 20)", "const Points: point[] = [P]",
    "const i: number = 0", "const j: number = 0"
  ], "Points[i]#x", "Points[j]#y"],
  ["different occurrences at equal coordinates", [
    "for each in range(min: 0, max: 1, step: 1) {", "  point Mark = coordinate(x: 10, y: 20)", "}"
  ], "Mark[0]#x", "Mark[1]#y"]
] as const)("rejects %s despite equal evaluated numbers", (_kind, earlier, x, y) => {
  const source = ["nui 1", ...earlier, `point Target = coordinate(x: ${x} + 3, y: ${y} + 4)`].join("\n");
  expect(at(source, "to-offset").status).toBe("rejected");
});

it("moves authored decimal step metadata without rounding or changing adjacent trivia", () => {
  const source = fixture.replace("Base#x - 10.109516952144695", "Base#x - 10.25(step: 0.125)");
  const forward = at(source, "to-offset");
  expect(forward.status).toBe("planned");
  if (forward.status !== "planned") return;
  const next = forward.plan.candidate.spans.sourceMap.source;
  expect(next).toContain("dx: -10.25(step: 0.125), // x preserved");
  const reverse = at(next, "to-coordinate");
  expect(reverse.status).toBe("planned");
  if (reverse.status === "planned") {
    expect(reverse.plan.candidate.spans.sourceMap.source).toContain("x: Base#x - 10.25(step: 0.125), // x preserved");
  }
});

it("retains an authored unary subtree instead of cancelling subtraction", () => {
  const source = fixture.replace("10.109516952144695", "( -height + -2.5(step: 0.125) )")
    .replace("height / 2", "(-height)");
  const f = at(source, "to-offset");
  expect(f.status).toBe("planned");
  if (f.status !== "planned") return;
  const offset = f.plan.candidate.spans.sourceMap.source;
  expect(offset).toContain("dx: -( -height + -2.5(step: 0.125) ), // x preserved");
  expect(offset).toContain("dy: (-height)");
  const r = at(offset, "to-coordinate");
  expect(r.status).toBe("planned");
  if (r.status !== "planned") return;
  const coordinate = r.plan.candidate.spans.sourceMap.source;
  expect(coordinate).toContain("x: Base#x - ( -height + -2.5(step: 0.125) ), // x preserved");
  expect(coordinate).toContain("y: Base#y + (-height)");
});

it("preserves nested minus as an exact operand and never simplifies it", () => {
  const source = fixture.replace("10.109516952144695", "(-height)");
  const f = at(source, "to-offset");
  expect(f.status).toBe("planned");
  if (f.status !== "planned") return;
  const offset = f.plan.candidate.spans.sourceMap.source;
  expect(offset).toContain("dx: -(-height)");
  const r = at(offset, "to-coordinate");
  expect(r.status).toBe("planned");
  if (r.status === "planned") expect(r.plan.candidate.spans.sourceMap.source).toContain("x: Base#x - (-height)");
});

it("admits a bare axis for a plain finite literal point but not an independently changing point", () => {
  const literal = fixture.replace("Base#x - 10.109516952144695", "Base#x");
  const f = at(literal, "to-offset");
  expect(f.status).toBe("planned");
  if (f.status === "planned") expect(f.plan.candidate.spans.sourceMap.source).toContain("dx: 0, // x preserved");
  expect(at(literal.replace("x: 10, y: 20", "x: -1 * height, y: 20"), "to-offset"))
    .toEqual({ status: "rejected", reason: "base" });
  const derived = ["nui 1", "line Edge = segment(start: (10, 20), end: (30, 40))",
    "reverse Edge()", "point Target = coordinate(x: Edge#start#x, y: Edge#start#y + 4)"].join("\n");
  expect(at(derived, "to-offset")).toEqual({ status: "rejected", reason: "base" });
});

it.each([
  ["Points", ["point P = coordinate(x: 10, y: 20)", "const Points: point[] = [P]"]],
  ["Mark", ["for each in range(min: 0, max: 1, step: 1) {", "  point Mark = coordinate(x: 10, y: 20)", "}"]]
] as const)("compares exact compiled %s binding identity, not grouped spelling or equal values", (name, lines) => {
  const source = ["nui 1", ...lines, "const i: number = 0", "const j: number = 0",
    `point Target = coordinate(x: ${name}[i]#x + 3, y: ${name}[(i)]#y + 4)`].join("\n");
  const f = at(source, "to-offset");
  expect(f.status).toBe("planned");
  if (f.status !== "planned") return;
  expect(f.plan.candidate.spans.sourceMap.source).toContain(`from: ${name}[i]`);
  expect(at(f.plan.candidate.spans.sourceMap.source, "to-coordinate").status).toBe("planned");
  expect(at(source.replace("[(i)]#y", "[(j)]#y"), "to-offset")).toEqual({ status: "rejected", reason: "base" });
});


it("does not treat unrelated definitions or recipe owners as changes to the literal anchor", () => {
  const source = ["nui 1", "module Other() {", "  point Base = coordinate(x: 80,y: 90)", "}",
    "point Base = coordinate(x: 10, y: 20)", "line Edge = segment(start: (0, 0), end: (20, 5))",
    "reverse Edge()", "point Target = coordinate(x: Base#x, y: Base#y + 4)"].join("\n");
  const f = at(source, "to-offset");
  expect(f.status).toBe("planned");
  if (f.status === "planned") expect(f.plan.candidate.spans.sourceMap.source).toContain("offset(from: Base, dx: 0, dy: 4)");
});


it("#2918 shared authority distinguishes same-name drawings, value-only points, wrong selection and stale text without compiling a candidate",()=>{
  const raw=["nui 1","point Base=coordinate(x:2,y:3)","namespace A {","  point P=coordinate(x:Base#x+3,y:Base#y+4)","}",
    "namespace B {","  point P=offset(from:Base,dx:3,dy:4)","}","const Value:point=coordinate(x:1,y:2)",
    "point Absolute=coordinate(x:3+4,y:8)","point Dynamic=coordinate(x:Base#x,y:2)",""].join("\n");
  const result=compileFreshCanonicalText(raw,true);if(result.status==="fatal")throw Error(JSON.stringify(result.diagnostics));
  const compiled=result.doc,source={normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const find=(text:string)=>raw.indexOf(text);
  const first=find("point P=coordinate"),second=find("point P=offset"),abs=find("point Absolute");
  const coordinate=sourcePointConversionAvailabilityAt(source,compiled,first);
  const offset=sourcePointConversionAvailabilityAt(source,compiled,second);
  expect(coordinate).toMatchObject({construction:"coordinate",absolute:false,toOffset:true,toCoordinate:false});
  expect(offset).toMatchObject({construction:"offset",absolute:false,toOffset:false,toCoordinate:true,toPolar:true});
  expect(coordinate?.statementId).not.toBe(offset?.statementId);
  expect(sourcePointConversionAvailabilityAt(source,compiled,first+"point P=coordinate(x:Base#x+3,y:Base#y+4)".length)).toEqual(coordinate);
  expect(sourcePointConversionAvailabilityAt(source,compiled,abs)).toMatchObject({absolute:true,toOffset:true,toPolar:true});
  expect(sourcePointConversionAvailabilityAt(source,compiled,find("point Dynamic"))).toMatchObject({absolute:false,toOffset:false,toPolar:false});
  expect(sourcePointConversionAvailabilityAt(source,compiled,find("const Value"))).toBeNull();
  expect(sourcePointConversionAvailabilityAt(source,compiled,first,second)).toBeNull();
  expect(sourcePointConversionAvailabilityAt({...source,normalizedSource:raw.replace("Base#y+4","Base#y+5")},compiled,first)).toBeNull();
  expect(sourcePointConversionAvailabilityAt({...source,sourceRevision:source.sourceRevision+1},compiled,first)).toBeNull();
  expect(planCoordinateOffsetConversion(source,compiled,first,second,"to-offset")).toMatchObject({status:"rejected",reason:"selection"});
});

const directForms={
  coordinate:"coordinate(x: Base#x + 3, y: Base#y + 0)",
  offset:"offset(from: Base, dx: 3, dy: 0)",
  polar:"polar(from: Base, angle: 0, distance: 3)"
} as const;
const directDirections=[
  ["coordinate","offset","offset(from: Base, dx: 3, dy: 0)"],
  ["coordinate","polar","polar(from: Base, angle: 0, distance: 3)"],
  ["offset","coordinate","coordinate( x: Base#x + 3, y: Base#y + 0)"],
  ["offset","polar","polar(from: Base, angle: 0, distance: 3)"],
  ["polar","coordinate","coordinate( x: Base#x + 3, y: Base#y + 0)"],
  ["polar","offset","offset(from: Base, dx: 3, dy: 0)"]
] as const;
it.each(directDirections.flatMap(([from,to,expected])=>["root","namespace","module","example"].map(scope=>({from,to,expected,scope}))))(
  "#2918 direct relative $from -> $to ($scope)",({from,to,expected,scope})=>{
  const start=scope==="root"?["nui 1"]:scope==="namespace"?["nui 1","namespace Shape {"]:
    scope==="module"?["nui 1","module Pattern(){","namespace Shape {"]:["nui 1","example {"];
  const end=scope==="root"?[]:scope==="module"?["}","}","instance One=Pattern()","instance Two=Pattern()"]:["}"];
  const raw=[...start,"point Base=coordinate(x: 2, y: 7)",`point Target=${directForms[from]}`,"point Reader=offset(from: Target, dx:2, dy:3)",...end,""].join("\n");
  const result=compileFreshCanonicalText(raw,true);
  if(result.status==="fatal")throw Error(JSON.stringify(result.diagnostics));
  const compiled=result.doc,source={normalizedSource:raw,sourceRevision:compiled.spans.sourceMap.sourceRevision},caret=raw.indexOf("point Target")+6;
  const offer=sourcePointConversionAvailabilityAt(source,compiled,caret);
  expect(offer?.[to==="offset"?"toOffset":to==="coordinate"?"toCoordinate":"toPolar"]).toBe(true);
  const plan=planCoordinateOffsetConversion(source,compiled,caret,caret,`to-${to}`);
  expect(plan.status).toBe("planned");
  if(plan.status==="planned"){
    expect(plan.plan.candidate.spans.sourceMap.source).toBe(raw.replace(directForms[from],expected));
    expect(plan.plan.pointPolar!==undefined).toBe(from==="polar"||to==="polar");
    expect(plan.plan.statementId).toBe(offer?.statementId);
  }
});

it("#2918 polar inverse keeps a tiny nonzero component and does not invent zero",()=>{
  const raw="nui 1\npoint Base=coordinate(x:0,y:0)\npoint Target=polar(from:Base,angle:90,distance:5)\n";
  const plan=at(raw,"to-offset");
  expect(plan.status).toBe("planned");
  if(plan.status==="planned"){
    expect(plan.plan.pointPolar?.x).toBeGreaterThan(0);
    expect(plan.plan.pointPolar?.x).toBeLessThan(1e-8);
    expect(plan.plan.candidate.spans.sourceMap.source).toContain("dx:0.0000000000000003061616997868383");
    expect(plan.plan.candidate.spans.sourceMap.source).toContain("dy:5");
  }
});

it("#2918 hides and refuses directions which retire a precisely referenced authored input",()=>{
  for(const [form,property,expected] of [
    ["coordinate(x: 3, y: 4)","x",["toOffset","toPolar"]],
    ["offset(from: Base, dx: 3, dy: 4)","dx",["toCoordinate","toPolar"]],
    ["polar(from: Base, angle: 0, distance: 3)","angle",["toOffset","toCoordinate"]],
    ["polar(from: Base, angle: 0, distance: 3)","distance",["toOffset","toCoordinate"]]
  ] as const){
    const raw=["nui 1","point Base=coordinate(x:0,y:0)",`point Target=${form}`,`const Read:number=Target#input#${property}`].join("\n");
    const result=compileFreshCanonicalText(raw,true);
    if(result.status==="fatal")throw Error("Expected valid input reference");
    const source={normalizedSource:raw,sourceRevision:result.doc.spans.sourceMap.sourceRevision},caret=raw.indexOf("Target");
    const offer=sourcePointConversionAvailabilityAt(source,result.doc,caret);
    for(const direction of expected){
      expect(offer?.[direction]).toBe(false);
      const command=direction==="toOffset"?"to-offset":direction==="toPolar"?"to-polar":"to-coordinate";
      expect(planCoordinateOffsetConversion(source,result.doc,caret,caret,command).status).toBe("rejected");
    }
  }
});

it.each([
  ["offset(from: Base, dy: 4)","to-polar","angle: 90","distance: 4"],
  ["offset(from: Base, dx: 3)","to-polar","angle: 0","distance: 3"],
  ["offset(from: Base)","to-polar","angle: 0","distance: 0"],
  ["polar(from: Base, distance: 3)","to-offset","dx: 3","dy: 0"],
  ["polar(from: Base, angle: 0)","to-offset","dx: 0","dy: 0"],
  ["polar(from: Base)","to-offset","dx: 0","dy: 0"],
  ["polar(from: Base, distance: 3)","to-coordinate","Base#x + 3","Base#y + 0"]
] as const)("#2918 retains omitted defaults: %s -> %s",(form,direction,first,second)=>{
  const raw=["nui 1","point Base=coordinate(x:10,y:20)",`point Target=${form}`,"// adjacent"].join("\n");
  const compiled=compileFreshCanonicalText(raw,true);if(compiled.status==="fatal")throw Error("Expected valid authored form");
  const source={normalizedSource:raw,sourceRevision:compiled.doc.spans.sourceMap.sourceRevision},caret=raw.indexOf("Target");
  const offer=sourcePointConversionAvailabilityAt(source,compiled.doc,caret);
  expect(offer?.[direction==="to-polar"?"toPolar":direction==="to-offset"?"toOffset":"toCoordinate"]).toBe(true);
  const result=planCoordinateOffsetConversion(source,compiled.doc,caret,caret,direction);
  expect(result.status).toBe("planned");
  if(result.status!=="planned")throw Error(JSON.stringify(result));
  for(const part of [first,second,"// adjacent"])expect(result.plan.candidate.spans.sourceMap.source).toContain(part);
});

it.each([
  ["coordinate(x: 3)","offset","offset(from: Base, dx: 3, dy: 0)"],
  ["coordinate(y: 4)","offset","offset(from: Base, dy: 4, dx: 0)"],
  ["coordinate()","offset","offset(from: Base, dx: 0, dy: 0)"],
  ["coordinate(x: 3)","polar","polar(from: Base, angle: 0, distance: 3)"],
  ["coordinate(y: 4)","polar","polar(from: Base, distance: 4, angle: 90)"],
  ["coordinate()","polar","polar(from: Base, angle: 0, distance: 0)"]
] as const)("#2918 absolute omitted coordinates %s -> %s",(form,to,expected)=>{
  const raw=["nui 1","point Base=coordinate(x:0,y:0)",`point Target=${form}`,"// adjacent"].join("\n");
  const result=compileFreshCanonicalText(raw,true);if(result.status==="fatal")throw Error("Expected valid form");
  const source={normalizedSource:raw,sourceRevision:result.doc.spans.sourceMap.sourceRevision},caret=raw.indexOf("Target");
  expect(sourcePointConversionAvailabilityAt(source,result.doc,caret)).toMatchObject({absolute:true,toOffset:true,toPolar:true});
  const plan=planAbsolutePointConversion(source,result.doc,caret,caret,to,"Base",form.includes("x:")?3:0,form.includes("y:")?4:0);
  expect(plan.status).toBe("planned");
  if(plan.status==="planned")expect(plan.plan.candidate.spans.sourceMap.source).toBe(raw.replace(form,expected));
});

it("#2918 inserts missing inputs without moving the original multiline argument comment",()=>{
  const raw=["nui 1","point Base=coordinate(x:0,y:0)","point Target=offset(",
    "  from: Base, // base comment","  dy: 4, // Y comment",")","// adjacent"].join("\n");
  const change=at(raw,"to-polar");
  expect(change.status).toBe("planned");
  if(change.status==="planned")expect(change.plan.candidate.spans.sourceMap.source).toContain(
    "  angle: 90,\n  from: Base, // base comment\n  distance: 4, // Y comment");
  const absolute=raw.replace("offset(\n  from: Base, // base comment\n  dy: 4, // Y comment","coordinate(\n  x: 3, // X comment");
  const result=compileFreshCanonicalText(absolute,true);if(result.status==="fatal")throw Error("Expected valid coordinate");
  const source={normalizedSource:absolute,sourceRevision:result.doc.spans.sourceMap.sourceRevision},caret=absolute.indexOf("Target");
  const planned=planAbsolutePointConversion(source,result.doc,caret,caret,"offset","Base",3,0);
  expect(planned.status).toBe("planned");
  if(planned.status==="planned")expect(planned.plan.candidate.spans.sourceMap.source).toContain(
    "  from: Base,\n  dy: 0,\n  dx: 3, // X comment");
});

it("#2918 uses the compiler's omitted positive-zero base component for a proven bare axis",()=>{
  const raw=["nui 1","point Base=coordinate()","point Target=coordinate(x: Base#x,y: Base#y + 3)"].join("\n");
  const result=at(raw,"to-offset");
  expect(result.status).toBe("planned");
  if(result.status==="planned")expect(result.plan.candidate.spans.sourceMap.source).toContain("offset(from: Base, dx: 0,dy: 3)");
});

import { describe, expect, it } from "vitest";
import { collectScalarExpressionReferences, parseScalarExpression } from "@nuinuicad/nui-language";

const parse = (text: string, admitted = true) =>
  parseScalarExpression(text, { start: 0, end: text.length }, { allowLocalArgumentReference: admitted });

describe("#1661 local argument syntax boundary", () => {
  it("marks a primary reference and exact authored spans without sampling a value or inventing a binding", () => {
    const expression = parse("(.startLength * 0.8) + L").ast!;
    expect(expression).toMatchObject({
      kind: "binary", left: { kind: "group", expression: { kind: "binary", left: {
        kind: "reference", name: "startLength", span: { start: 1, end: 13 },
        nameSpan: { start: 2, end: 13 }, localArgumentDotSpan: { start: 1, end: 2 }
      } } }
    });
    expect(collectScalarExpressionReferences(expression).map(ref => ref.name)).toEqual(["L"]);
  });

  it("does not capture from inside another call, and leaves decimals and normal member syntax alone", () => {
    expect(parse("abs(.startLength)").diagnostics[0]).toMatchObject({
      code: "local-argument-nested-call", span: { start: 4, end: 16 }
    });
    expect(parse(".startLength", false).ast).toBeNull();
    expect(parse(".5").ast).toMatchObject({ kind: "numberLiteral", value: 0.5 });
    expect(parse("Curve.length").ast).toMatchObject({ kind: "geometryProperty", property: "length" });
    expect(parse("Value?.key").ast).toMatchObject({ kind: "optionalMember", member: "key" });
  });
});

import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const compile = (text: string) => compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), `nui 1\n${text}`);
const endpoints = "start: (0, 0), end: (100, 0)";
const receiver = (args: string) => `curve Probe = bezier(${endpoints}, ${args})`;

describe("#1661 authored-order Bezier lowering", () => {
  it.each([
    ["startLength: 0, endLength: .startLength", 0, 100],
    ["endLength: 10, startLength: (.endLength * 0.6)", 6, 90],
    ["startLength: L, endLength: (.startLength * 0.8)", 6, 95.2],
    ["startAngle: 0, endAngle: .startAngle, startLength: L, endLength: (.startLength + .endAngle)", 6, 94],
    ["startLength: Measure.length / 2, endLength: .startLength * 0.8", 6, 95.2]
  ] as const)("evaluates drawable %s with no raw fallback", (args, x1, x2) => {
    const prefix = args.includes("L,") ? "const L: number = 6\n" :
      args.includes("Measure") ? "line Measure = segment(start: (0, 0), end: (12, 0))\n" : "";
    const compiled = compile(prefix + receiver(args));
    expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
    if (compiled.status === "fatal") return;
    const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
      compiledDocument: compiled.doc, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    const curve = [...result.computedGeometry.values()].find(value => value.kind === "bezierCurve")!;
    expect(curve.segments[0]?.control1.x).toBeCloseTo(x1);
    expect(curve.segments[0]?.control2.x).toBeCloseTo(x2);
  });

  it.each([
    ["endLength: .endLength", "local-argument-unavailable"],
    ["endLength: .startLength, startLength: 6", "local-argument-unavailable"],
    ["endLength: .doesNotExist", "local-argument-unavailable"],
    ["endLength: .startLength", "local-argument-unavailable"],
    ["endLength: .start", "local-argument-unavailable"],
    ["endLength: .intermediates", "local-argument-unavailable"],
    ["startLength: 6, endLength: abs(.startLength)", "local-argument-nested-call"]
  ])("rejects %s at the authored local reference", (args, code) => {
    const compiled = compile(receiver(args));
    expect(compiled.status).toBe("fatal");
    if (compiled.status !== "fatal") return;
    const issue = compiled.diagnostics.find(d => d.code === code);
    expect(issue?.column).toBe(receiver(args).lastIndexOf(".") + 1);
  });

  it("rejects a duplicate local source argument and preserves ordinary decimal syntax", () => {
    expect(compile(receiver("startLength: 6, startLength: 8, endLength: .startLength")).status).toBe("fatal");
    expect(compile(receiver("startLength: .5, endLength: .8")).status).toBe("valid");
    expect(compile("const X: number = .startLength").status).toBe("fatal");
    expect(compile("point X = coordinate(x: 1, y: .x)").status).toBe("fatal");
  });
});

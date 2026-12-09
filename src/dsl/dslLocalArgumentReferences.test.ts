import { describe, expect, it } from "vitest";
import {
  collectScalarExpressionReferences, compileDslDocument, createNuiLanguageSession, emptyDocument, parseScalarExpression,
  queryDslDefinition, queryDslFormatting, queryDslLocalArgumentHoverTarget
} from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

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


describe("#1661 Source tooling through the production language session", () => {
  it.each([
    (args: string) => receiver(args),
    (args: string) => receiver(args).replace("curve Probe", "const Probe: path"),
    (args: string) => `module M() {\n  ${receiver(args)}\n}\n`,
    (args: string) => `module M(L: number) {\n  export const Probe: path = if (L > 0) { ${receiver(args).split(" = ")[1]} } else { bezier(${endpoints}) }\n}\n`
  ])("offers authored earlier numeric labels and navigates within the owning call", makeDeclaration => {
    const source = `nui 1\n${makeDeclaration("endAngle: 45, startLength: 6, endLength: (.startLength * 0.8), startAngle: 0")}`;
    const session = createNuiLanguageSession(source);
    const dot = source.indexOf(".startLength");
    expect(session.completion(dot + 1)).toMatchObject({
      replacementRange: { from: dot + 1, to: dot + 12 },
      candidates: [{ label: "endAngle" }, { label: "startLength" }]
    });
    expect(session.completion(dot + 4)?.candidates.map(candidate => candidate.label)).toEqual(["startLength"]);
    const declaration = source.indexOf("startLength:");
    expect(session.definition(dot + 4)).toEqual({
      referenceRange: { from: dot + 1, to: dot + 12 },
      declarationRange: { from: declaration, to: declaration + 11 }
    });
    expect(session.localArgumentHover(dot + 4)?.markdown).toContain("number");
    expect(session.prepareRename(dot + 4)).toBeNull();
  });

  it("uses the physical label span for Definition and Hover at start, inside and terminal only", () => {
    const source = `nui 1\n${receiver("startLength: 6, endAngle: 45, endLength: .startLength + .endAngle")}`;
    const session = createNuiLanguageSession(source);
    for (const label of ["startLength", "endAngle"]) {
      const from = source.lastIndexOf("." + label) + 1;
      const to = from + label.length;
      const target = source.indexOf(label + ":");
      for (const caret of [from, from + 2, to]) {
        expect(session.definition(caret)).toEqual({
          referenceRange: { from, to }, declarationRange: { from: target, to: target + label.length }
        });
        expect(session.localArgumentHover(caret)?.range).toEqual({ from, to });
      }
      for (const outside of [from - 1, to + 1]) {
        expect(session.definition(outside)).toBeNull();
        expect(session.localArgumentHover(outside)).toBeNull();
      }
    }
  });

  it("does not navigate from stale, unavailable, self, or duplicated argument targets", () => {
    const original = `nui 1\n${receiver("startLength: 6, endLength: .startLength")}`;
    const compiled = compileDslDocument(original);
    const changed = original.replace("startLength: 6", "startLength: 8");
    const sourceRevision = compiled.spans.sourceMap.sourceRevision;
    const input = {
      source: { normalizedSource: changed, sourceRevision },
      position: changed.lastIndexOf(".") + 3,
      semantic: { sourceRevision, compiled }
    };
    expect(queryDslDefinition(input)).toBeNull();
    expect(queryDslLocalArgumentHoverTarget(input)).toBeNull();
    for (const args of [
      "endLength: .startLength, startLength: 6",
      "endLength: .endLength",
      "startLength: 6, startLength: 8, endLength: .startLength"
    ]) {
      const source = `nui 1\n${receiver(args)}`;
      const session = createNuiLanguageSession(source);
      expect(session.definition(source.lastIndexOf(".") + 3)).toBeNull();
      expect(session.localArgumentHover(source.lastIndexOf(".") + 3)).toBeNull();
    }
  });

  it("supports a bare period on a separate row without treating a numeric literal or normal member as local", () => {
    const source = [
      "nui 1", "curve C = bezier(", "  start: (0, 0), end: (100, 0),",
      "  startLength: 6, // keep the authored argument first",
      "  endLength: .", ")"
    ].join("\n");
    const session = createNuiLanguageSession(source);
    const dot = source.lastIndexOf(".");
    expect(session.completion(dot + 1)).toMatchObject({
      replacementRange: { from: dot + 1, to: dot + 1 }, candidates: [{ label: "startLength" }]
    });
    for (const rhs of [".8", "Curve.length", "abs(.startLength)", "Value?.startLength"]) {
      const body = `nui 1\n${receiver(`startLength: 6, endLength: ${rhs}`)}`;
      const other = createNuiLanguageSession(body);
      const position = body.lastIndexOf(".") + 1;
      expect(other.completion(position)?.candidates.some(candidate => candidate.kind === "literal" && candidate.label === "startLength")).not.toBe(true);
      expect(other.localArgumentHover(position)).toBeNull();
    }
  });
});


it("#1661 preserves authored argument order and neighboring comments on format", () => {
  const source = "nui 1\ncurve C = bezier(\n start: (0, 0), end: (20, 0),\n endLength: 6, // keep this note\n startLength: (.endLength * 0.5)\n)\n";
  const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
  const formatted = [...edits].sort((a, b) => b.range.from - a.range.from)
    .reduce((text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), source);
  expect(formatted).toMatch(/endLength: 6,\s*\/\/ keep this note\n\s*startLength: \(\.endLength \* 0\.5\)/);
  expect(createNuiLanguageSession(formatted).definition(formatted.lastIndexOf(".endLength") + 4)).not.toBeNull();
});

it("#1661 inherits geometry dependencies without inventing Source occurrences in the receiving argument", () => {
  const source = [
    "nui 1",
    "line startLength = segment(start: (0, 0), end: (12, 0))",
    receiver("startLength: (startLength.length), endLength: .startLength")
  ].join("\n");
  const session = createNuiLanguageSession(source);
  const authored = source.indexOf("startLength.length");
  const local = source.lastIndexOf(".startLength") + 1;
  const argumentKey = source.indexOf("startLength:");
  const geometryKey = source.indexOf("startLength");
  expect(session.prepareRename(local + 3)).toBeNull();
  expect(session.hover(local + 3)).toBeNull();
  expect(session.definition(local + 3)).toEqual({
    referenceRange: { from: local, to: local + 11 },
    declarationRange: { from: argumentKey, to: argumentKey + 11 }
  });
  expect(session.localArgumentHover(local + 3)?.range).toEqual({ from: local, to: local + 11 });
  expect(session.definition(authored + 3)?.declarationRange).toEqual({ from: geometryKey, to: geometryKey + 11 });
  const result = session.rename(authored + 3, "Measure");
  expect(result).toMatchObject({ status: "ok" });
  if (result.status === "ok") {
    expect(result.plan.edits.map(edit => edit.from).sort((a, b) => a - b)).toEqual([geometryKey, authored]);
  }
});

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


const compile = (text: string, authored?: true) => compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, authored), `nui 1\n${text}`);
const endpoints = "start: (0, 0), end: (100, 0)";
const receiver = (args: string) => `curve Probe = bezier(${endpoints}, ${args})`;

describe("#1661 authored-order Bezier lowering", () => {
  it.each([
    ["startLength: 0, endLength: .startLength", 0, 100],
    ["endLength: 10, startLength: (.endLength * 0.6)", 6, 90],
    ["startLength: L, endLength: (.startLength * 0.8)", 6, 95.2],
    ["startAngle: 0, endAngle: .startAngle, startLength: L, endLength: (.startLength + .endAngle)", 6, 94],
    ["startLength: Measure#length / 2, endLength: .startLength * 0.8", 6, 95.2]
  ] as const)("evaluates drawable %s with no raw fallback", (args, x1, x2) => {
    const prefix = args.includes("L,") ? "const L: number = 6\n" :
      args.includes("Measure") ? "line Measure = segment(start: (0, 0), end: (12, 0))\n" : "";
    const compiled = compile(prefix + receiver(args), true);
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
    expect(compile("point X = coordinate(y: .x, x: 1)").status).toBe("fatal");
  });
});


describe("#1661 Source tooling through the production language session", () => {
  it.each([
    (args: string) => receiver(args),
    (args: string) => receiver(args).replace("curve Probe", "const Probe: path"),
    (args: string) => `module M() {\n  ${receiver(args)}\n}\n`,
    (args: string) => `module M(L: number) {\n  const Probe: path = if (L > 0) { ${receiver(args).split(" = ")[1]} } else { bezier(${endpoints}) }\n  export { Probe: Probe }\n}\n`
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
    receiver("startLength: (startLength#length), endLength: .startLength")
  ].join("\n");
  const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
  const authored = source.indexOf("startLength#length");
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

describe("#1677 authored-order construction lowering", () => {
  it.each([
    ["point Probe = coordinate(x: 30, y: .x * 2)", 30, 60],
    ["point Base = coordinate(x: 5, y: 7)\npoint Probe = offset(from: Base, dx: 10, dy: .dx * 2)", 15, 27]
  ] as const)("evaluates the authored local input in %s", (source, x, y) => {
    const compiled = compile(source);
    expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
    if (compiled.status === "fatal") return;
    const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
      compiledDocument: compiled.doc, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].at(-1)).toMatchObject({ kind: "point", x, y });
  });
});

describe("#1677 typed construction scopes", () => {
  it.each([
    ["const P: point = coordinate(x: 30, y: .x * 2)\nline Probe = segment(start: P, end: (100, 100))", "line", { start: { x: 30, y: 60 } }],
    ["module M() {\n  point P = coordinate(x: 30, y: .x * 2)\n  export { P: P }\n}\ninstance I = M()", "point", { x: 30, y: 60 }]
  ] as const)("evaluates %s", (source, kind, expected) => {
    const compiled = compile(source);
    expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
    if (compiled.status === "fatal") return;
    const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
      compiledDocument: compiled.doc, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    expect([...result.computedGeometry.values()].filter(geometry => geometry.kind === kind))
      .toMatchObject([expected]);
  });
});


describe("#2268 authored parent Bezier slots", () => {
  const make = (kind: string, length: number, reference: string) => {
    const call = `bezier(start: (0, 0), end: (0, 0), startAngle: 90, startLength: ${length}, ` +
      `endAngle: 90, endLength: ${length}, intermediates: [` +
      `knot(point: (10, 0), angle: 270, incoming: ${reference}, outgoing: .incoming)])`;
    if (kind === "module") return `module M() {\n  curve Probe = ${call}\n  export { Probe: Probe }\n}\ninstance I = M()`;
    if (kind === "value") return `const Probe: path = ${call}`;
    if (kind === "module value branch") return `module M() {\n  const Probe: path = if (true) { ${call} } else { ` +
      "bezier(start: (0, 0), end: (1, 0)) }\n  export { Probe: Probe }\n}\ninstance I = M()";
    return `curve Probe = ${call}`;
  };

  it.each(["root", "module", "value", "module value branch"].flatMap(kind => [2.7, 3.5].map(length => [kind, length] as const)))(
    "preserves all four independently expected controls in %s at %s",
    (kind, length) => {
      const expected = [[[0, 0], [0, length], [10, length], [10, 0]],
        [[10, 0], [10, -length], [0, -length], [0, 0]]];
      for (const value of [String(length), ".startLength"]) {
        const compiled = compile(make(kind, length, value));
        expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
        if (compiled.status === "fatal") throw new Error("not compiled");
        const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
          compiledDocument: compiled.doc, evaluationLimitIndex: undefined
        }));
        expect(result.errors).toEqual([]);
        const curve = [...result.computedGeometry.values(),
          ...[...(result.computedGeometryValues?.values() ?? [])].map(entry => entry.value)]
          .find(geometry => geometry.kind === "bezierCurve");
        expect(curve?.segments).toHaveLength(2);
        curve?.segments.forEach((segment, i) => {
          [segment.start, segment.control1, segment.control2, segment.end].forEach((point, j) => {
            expect(point.x).toBeCloseTo(expected[i]![j]![0]!, 10);
            expect(point.y).toBeCloseTo(expected[i]![j]![1]!, 10);
          });
        });
      }
    }
  );
  const knot = (incoming: string) => `knot(point: (10, 0), angle: 270, incoming: ${incoming}, outgoing: .incoming)`;

  it.each([
    ["later parent", `intermediates: [${knot(".startLength")}], startLength: 2`, "startLength"],
    ["default-only parent", `intermediates: [${knot(".startLength")}]`, "startLength"],
    ["duplicate parent", `startLength: 2, startLength: 3, intermediates: [${knot(".startLength")}]`, null],
    ["nonnumeric parent", `intermediates: [${knot(".start")}]`, "start"],
    ["nested call", `startLength: 2, intermediates: [${knot("abs(.startLength)")}]`, "startLength"],
    ["self or sibling", `intermediates: [${knot("4")},${knot(".incoming")}]`, "incoming"]
  ] as const)("rejects %s without fallback", (_name, args, key) => {
    const source = receiver(args);
    const compiled = compile(source);
    expect(compiled.status).toBe("fatal");
    if (!key) {
      expect(compiled.diagnostics.some(diagnostic => diagnostic.code === "construction-argument-duplicate")).toBe(true);
      return;
    }
    const token = (_name === "self or sibling" ? source.indexOf("incoming: .incoming") + "incoming: ".length :
      source.indexOf("." + key, source.indexOf("intermediates"))) + "nui 1\n".length;
    expect(compiled.diagnostics.some(diagnostic => diagnostic.code?.startsWith("local-argument-") &&
      diagnostic.physicalSpan?.segments.some(span => span.from === token && span.to === token + key.length + 1))).toBe(true);
  });

  it("keeps earlier-label completion and definition beside an authored geometry selector", () => {
    const source = [
      "nui 1",
      "line G = segment(start: (0, 0), end: (12, 0))",
      receiver(`startLength: 6, intermediates: [${knot(".startLength / 2 + G#length / 4")}]`)
    ].join("\n");
    const key = source.indexOf("startLength:");
    const from = source.lastIndexOf(".startLength") + 1;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    expect(session.completion(from + 3)?.candidates.map(candidate => candidate.label)).toEqual(["startLength"]);
    expect(session.definition(from + 3)).toEqual({
      referenceRange: { from, to: from + 11 },
      declarationRange: { from: key, to: key + 11 }
    });
    expect(session.localArgumentHover(from + 3)?.range).toEqual({ from, to: from + 11 });
    expect(session.prepareRename(from + 3)).toBeNull();
    expect(compile(source.replace(/^nui 1\n/, "").replace("G#length", "G.length"), true).status).toBe("fatal");
  });

  it("offers exactly the authored prior candidates and maps the parent label in multiline Source", () => {
    const source = "nui 1\n" + receiver(
      `startLength: 2, // authored parent\n  intermediates: [\n    ${knot("(.startLength * 2)")}\n  ], endLength: .startLength`
    );
    const from = source.indexOf(".startLength") + 1;
    const key = source.indexOf("startLength:");
    const session = createNuiLanguageSession(source);
    expect(session.completion(from)?.candidates.map(candidate => candidate.label)).toEqual(["startLength", "angle"]);
    expect(session.definition(from + 3)).toEqual({
      referenceRange: { from, to: from + 11 },
      declarationRange: { from: key, to: key + 11 }
    });
    expect(session.localArgumentHover(from + 3)?.markdown).toContain("startLength");
    expect(session.prepareRename(from + 3)).toBeNull();
    for (const args of [
      `intermediates: [${knot(".startLength")}], startLength: 2`,
      `intermediates: [${knot(".startLength")}]`,
      `startLength: 2, intermediates: [${knot("abs(.startLength)")}]`
    ]) {
      const invalid = "nui 1\n" + receiver(args);
      const state = createNuiLanguageSession(invalid);
      const caret = invalid.indexOf(".startLength") + 6;
      expect(state.completion(caret)?.candidates.map(candidate => candidate.label) ?? []).not.toContain("startLength");
      expect(state.definition(caret)).toBeNull();
      expect(state.localArgumentHover(caret)).toBeNull();
    }
  });

});

describe("#1677 knot scopes", () => {
  const knots = "intermediates: [knot(point: (25, 10), angle: 12, incoming: .angle / 3, outgoing: .incoming), " +
    "knot(point: (75, 10), angle: 0, incoming: 8, outgoing: .incoming)]";
  it.each([
    (args: string) => receiver(args),
    (args: string) => "module M() {\n  " + receiver(args) + "\n  export { Probe: Probe }\n}\ninstance I = M()",
    (args: string) => receiver(args).replace("curve Probe", "const Probe: path")
  ] as const)("uses each knot's own earlier input", make => {
    // Compare independently authored literal handles, never other local-scope results.
    const project = (source: string) => {
      const compiled = compile(source);
      expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
      if (compiled.status === "fatal") throw new Error("not compiled");
      const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
        compiledDocument: compiled.doc, evaluationLimitIndex: undefined
      }));
      expect(result.errors).toEqual([]);
      const curve = [...result.computedGeometry.values(),
        ...[...(result.computedGeometryValues?.values() ?? [])].map(entry => entry.value)]
        .find(geometry => geometry.kind === "bezierCurve");
      expect(curve).toBeDefined();
      return curve?.segments.map(segment => [segment.control1.x, segment.control1.y, segment.control2.x, segment.control2.y]);
    };
    const control = make("intermediates: [knot(point: (25, 10), angle: 12, incoming: 4, outgoing: 4), " +
      "knot(point: (75, 10), angle: 0, incoming: 8, outgoing: 8)]");
    expect(project(make(knots))).toEqual(project(control));
  });
  it("allows an earlier parent Bezier argument but rejects a later knot argument", () => {
    expect(compile(receiver("startLength: 4, " + knots.replace(".incoming", ".startLength"))).status).toBe("valid");
    expect(compile(receiver(knots.replace("incoming: .angle / 3, outgoing: .incoming", "outgoing: .incoming, incoming: .angle / 3"))).status).toBe("fatal");
  });
});

it.each([
  ["point Probe = coordinate(x: 30, y: .x)", ".x", "x", ["x"]],
  ["point Origin = coordinate(x: 0, y: 0)\nconst Probe: point = polar(from: Origin, angle: 45, distance: .angle)", ".angle", "angle", ["angle"]],
  ["line Probe = polar(start: (0, 0), angle: 45, length: .angle)", ".angle", "angle", ["angle"]],
  ["curve C = bezier(start: (0, 0), end: (20, 0), startLength: 3, intermediates: " +
    "[knot(point: (10, 0), angle: 0, incoming: 4, outgoing: .incoming)])",
    ".incoming", "incoming", ["startLength", "angle", "incoming"]]
] as const)("#1677 provides hover, definition and completion for %s", (line, token, key, candidates) => {
  const source = "nui 1\n" + line;
  const from = source.indexOf(token) + 1;
  const target = source.indexOf(key + ":");
  const session = createNuiLanguageSession(source);
  expect(session.completion(from)?.candidates.map(candidate => candidate.label)).toEqual(candidates);
  expect(session.definition(from + 1)).toEqual({
    referenceRange: { from, to: from + key.length },
    declarationRange: { from: target, to: target + key.length }
  });
  expect(session.localArgumentHover(from + 1)?.markdown).toContain("number");
  expect(session.prepareRename(from + 1)).toBeNull();
});

it.each([
  ["point P = polar(from: (0, 0), distance: 12, angle: .distance * 0)", "angle: .distance * 0", "angle: 0"],
  ["line L = polar(start: (0, 0), length: 45, angle: .length)", "angle: .length", "angle: 45"],
  ["arc A = arc(center: (0, 0), radius: 30, start: .radius, end: .start * 3)", "start: .radius, end: .start * 3", "start: 30, end: 90"],
  ['text T = label(text: "Ref", anchor: (0, 0), size: 10, angleDeg: .size)', "angleDeg: .size", "angleDeg: 10"],
  ['image I = image(source: "guide.png", origin: (0, 0), scale: 2, angleDeg: .scale)', "angleDeg: .scale", "angleDeg: 2"],
  ["point P = coordinate(x: 5, y: (.x * 2))", "y: (.x * 2)", "y: 10"],
  ["arc A = through(point1: (0, 0), point2: (5, 5), point3: (10, 0), start: 15, end: .start * 4)", "end: .start * 4", "end: 60"],
  ["line Base = segment(start: (0, 0), end: (100, 0))\npoint T = tangentOffset(line: Base, base: (0, 0), angle: 15, distance: .angle)", "distance: .angle", "distance: 15"],
  ["curve Base = bezier(start: (0, 0), end: (100, 0))\npoint Tip = bezierExtremePoint(source: Base, segmentIndex: 0, direction: .segmentIndex)", "direction: .segmentIndex", "direction: 0"],
  ["line A = segment(start: (0, 0), end: (90, 0))\nline B = segment(start: (90, 0), end: (90, 70))\narc C = corner(end1: A#end, end2: B#start, radius: 12, index: .radius * 0)", "index: .radius * 0", "index: 0"],
] as const)("#1677 matches a manually computed literal control for %s", (source, localValue, literalValue) => {
  const control = source.replace(localValue, literalValue);
  expect(control).not.toBe(source);
  const geometry = (text: string) => {
    const compiled = compile(text, true);
    expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid");
    if (compiled.status === "fatal") throw new Error("invalid fixture");
    const result = evaluateElements(compiled.doc.document.elements, buildEvaluationOptions({
      compiledDocument: compiled.doc, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    const targetId = compiled.doc.document.elements.at(-1)?.id ?? "";
    const evaluated = result.computedGeometry.get(targetId);
    expect(evaluated).toBeDefined();
    return JSON.parse(JSON.stringify(evaluated, (key, value) =>
      key === "elementId" || key.endsWith("Id") || key.endsWith("Ids") ? undefined : value));
  };
  expect(geometry(source)).toEqual(geometry(control));
});

it.each([
  "point P = coordinate(x: .x, y: 3)",
  "point P = coordinate(x: 10, y: .missing)",
  "point P = coordinate(y: .x)",
  "point P = coordinate(x: 2, x: 3, y: .x)",
  "point P = coordinate(x: 2, y: abs(.x))",
  "point P = polar(from: (0, 0), angle: 30, distance: .from)",
  "point P = between(start: (0, 0), end: (10, 0), distance: 2, ratio: .distance)",
  "const N: number = .x",
])("#1677 rejects ineligible local reference in %s", source => {
  expect(compile(source).status).toBe("fatal");
});

it.each([
  "point Probe = between(start: A, end: B, distance: 2, ratio: .d)",
  "point Probe = onLine(from: Edge.start, distance: 2, ratio: .d)"
])("#1677 does not offer an exclusive earlier slot: %s", line => {
  const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint B = coordinate(x: 10, y: 0)\n" +
    "line Edge = segment(start: A, end: B)\n" + line;
  const incoming = source.lastIndexOf(".d") + 1;
  expect(createNuiLanguageSession(source).completion(incoming + 1)).toMatchObject({
    context: { kind: "keyword", candidateKind: "literal", options: [] },
    replacementRange: { from: incoming, to: incoming + 1 },
    candidates: []
  });
});

it("#1677 resolves same-spelled point and line offset against different signatures", () => {
  const source = "nui 1\npoint A = coordinate(x: 0, y: 0)\nline Base = segment(start: A, end: (10, 0))\n" +
    "point P = offset(from: A, dx: 10, dy: .dx)\nline Q = offset(sources: [Base], distance: .dx)";
  const [first, last] = [source.indexOf(".dx"), source.lastIndexOf(".dx")];
  const session = createNuiLanguageSession(source);
  const key = source.indexOf("dx:");
  expect(session.completion(first + 2)?.candidates.map(c => c.label)).toEqual(["dx"]);
  expect(session.definition(first + 2)).toEqual({
    referenceRange: { from: first + 1, to: first + 3 }, declarationRange: { from: key, to: key + 2 }
  });
  expect(session.completion(last + 2)).toMatchObject({
    context: { kind: "keyword", candidateKind: "literal", options: [] },
    replacementRange: { from: last + 1, to: last + 3 },
    candidates: []
  });
  expect(session.definition(last + 2)).toBeNull();
});

it("#1677 does not create a local completion context in an out-of-scope scalar call", () => {
  const source = "nui 1\nconst d: number = 12\nconst Value: number = abs(.d)";
  const from = source.lastIndexOf(".d") + 1;
  const session = createNuiLanguageSession(source);
  expect(session.completion(from + 1)).not.toMatchObject({
    context: { kind: "keyword", candidateKind: "literal" },
    replacementRange: { from, to: from + 1 }
  });
  expect(session.definition(from + 1)).toBeNull();
});

it("#1677 keeps two knot definition targets and their exact Source spans separate", () => {
  const source = "nui 1\n" + receiver("intermediates: [" +
    "knot(point: (20, 5), angle: 0, incoming: 4, outgoing: .incoming), " +
    "knot(point: (70, 5), angle: 0, incoming: 8, outgoing: .incoming)]");
  const session = createNuiLanguageSession(source);
  const starts = [source.indexOf(".incoming"), source.lastIndexOf(".incoming")];
  const keys = [source.indexOf("incoming:"), source.lastIndexOf("incoming:")];
  for (const [i, dot] of starts.entries()) {
    const key = keys[i]!;
    expect(session.definition(dot + 1)).toEqual({
      referenceRange: { from: dot + 1, to: dot + 9 }, declarationRange: { from: key, to: key + 8 }
    });
    expect(session.localArgumentHover(dot + 9)?.range).toEqual({ from: dot + 1, to: dot + 9 });
  }
});

it("#1677 binds a Pure Value branch to its own argument labels", () => {
  const source = "nui 1\nconst Flag: boolean = true\n" +
    "const P: point = if (Flag) { coordinate(x: 3, y: .x) } else { coordinate(x: 7, y: .x) }";
  const session = createNuiLanguageSession(source);
  for (const dot of [source.indexOf(".x"), source.lastIndexOf(".x")]) {
    const key = source.lastIndexOf("x:", dot);
    expect(session.definition(dot + 1)).toEqual({
      referenceRange: { from: dot + 1, to: dot + 2 }, declarationRange: { from: key, to: key + 1 }
    });
  }
});

it("#1677 retains the original geometry dependency occurrence without inventing a reference at the local use", () => {
  const source = "nui 1\nline x = segment(start: (0, 0), end: (12, 0))\n" +
    "point P = coordinate(x: (x#length), y: .x)";
  const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
  const origin = source.indexOf("x#length"), definition = source.indexOf("x =");
  const ref = source.lastIndexOf(".x") + 1, key = source.indexOf("x:");
  expect(session.prepareRename(ref)).toBeNull();
  expect(session.definition(ref)).toEqual({
    referenceRange: { from: ref, to: ref + 1 }, declarationRange: { from: key, to: key + 1 }
  });
  const renamed = session.rename(origin, "Measure");
  expect(renamed).toMatchObject({ status: "ok" });
  if (renamed.status === "ok") {
    expect(renamed.plan.edits.map(edit => edit.from).sort((a, b) => a - b)).toEqual([definition, origin]);
  }
});

it.each([
  "knot(point: (70, 10), outgoing: .incoming, angle: 0, incoming: 8)",
  "knot(point: (70, 10), angle: 0, outgoing: .incoming)",
  "knot(point: (70, 10), angle: 0, incoming: 8, outgoing: .point)",
  "knot(point: (70, 10), angle: 0, incoming: 8, incoming: 9, outgoing: .incoming)"
])("#1677 knot rejects missing, later, nonnumeric or duplicate sources: %s", laterKnot => {
  const first = "knot(point: (25, 10), angle: 0, incoming: 4, outgoing: .incoming)";
  expect(compile(receiver("intermediates: [" + first + ", " + laterKnot + "]")).status).toBe("fatal");
});

it("#1677 follows earlier argument edits in the same live Source session", () => {
  const source = "nui 1\npoint P = coordinate(x: 6, y: .x * 2)";
  const session = createNuiLanguageSession(source);
  const evaluated = () => {
    const snapshot = session.runtimeEvaluationSnapshot();
    expect(snapshot).not.toBeNull();
    const compiled = snapshot!.compiled;
    const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled, evaluationLimitIndex: undefined
    }));
    expect(result.errors).toEqual([]);
    return [...result.computedGeometry.values()][0];
  };
  expect(evaluated()).toMatchObject({ kind: "point", x: 6, y: 12 });
  session.replaceSource(source.replace("x: 6", "x: 11"));
  expect(evaluated()).toMatchObject({ kind: "point", x: 11, y: 22 });
});

describe("#1678 named-only builtin argument scope", () => {
  it.each([
    "spreadAngle(length: 100, spread: .length * 0.1)",
    "spreadAngle(spread: 10, length: .spread * 10)",
    "abs(spreadAngle(length: 100, spread: (.length * 0.1)))",
    "spreadAngle(length: spreadAngle(length: 100, spread: .length * 0.1), spread: .length * 0.1)"
  ])("admits only the innermost call's numeric slots in %s", expression => {
    const result = compile(`const Angle: number = ${expression}`);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
  });

  it.each([
    "spreadAngle(length: .length, spread: 10)",
    "spreadAngle(spread: .length, length: 100)",
    "spreadAngle(length: 100, spread: abs(.length))",
    "spreadAngle(length: 100, spread: spreadAngle(length: .length, spread: 10))",
    "spreadAngle(length: 100, spread: .length, length: 200)",
    "spreadAngle(length: 100, spread: .other)",
    "pathDistance(path: .path, point1: .point1, point2: .point2)"
  ])("rejects invalid or cross-call local reference in %s", expression => {
    expect(compile(`const Angle: number = ${expression}`).status).toBe("fatal");
  });
});

describe("#1678 Module instance argument scope", () => {
  const declaration = (expression: string) => `module Sample(width: number, height: number) {
  point P = coordinate(x: width, y: height)
  export { P: P }
}
instance sample = Sample(${expression})`;
  it.each(["width: 100, height: .width * 0.5", "height: 50, width: .height * 2"])("accepts authored order: %s", expression => {
    const result = compile(declaration(expression));
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
  });
  it.each(["width: .width, height: 50", "height: .width, width: 100", "width: 100, height: abs(.width)", "width: 100, height: .width, width: 200"])("rejects earlier-argument misuse: %s", expression => {
    expect(compile(declaration(expression)).status).toBe("fatal");
  });
});

describe("#1678 builtin-local inputs are not outer geometry references", () => {
  const call = "spreadAngle(length: 100, spread: .length * 0.1)";
  it.each([
    [`point Probe = coordinate(x: ${call}, y: 0)`],
    [`const Probe: point = coordinate(x: ${call}, y: 0)`],
    [`module M() {\n  point Probe = coordinate(x: ${call}, y: 0)\n  export { Probe: Probe }\n}\ninstance I = M()`],
    [`module M() {\n  const Probe: point = coordinate(x: ${call}, y: 0)\n  export { Probe: Probe }\n}\ninstance I = M()`]
  ])("compiles the admitted numeric input in %s", source => {
    const result = compile(source);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
    if (result.status === "fatal") return;
    const evaluated = evaluateElements(result.doc.document.elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluated.errors).toEqual([]);
    const points = [...evaluated.computedGeometry.values(),
      ...[...(evaluated.computedGeometryValues?.values() ?? [])].map(entry => entry.value)]
      .filter(entry => entry.kind === "point");
    expect(points.at(-1)?.x).toBeCloseTo(2 * Math.asin(0.05) * 180 / Math.PI, 9);
  });
});

describe("#1678 Module-local record constructor", () => {
  it.each([
    ["width: 120, height: .width * 0.5", 120, 60],
    ["height: 40, width: .height * 2", 80, 40]
  ])("evaluates the constructor in authored order: %s", (args, x, y) => {
    const result = compile(`record Dimensions(width: number, height: number)
module M() {
  const Size: Dimensions = Dimensions(${args})
  point Probe = coordinate(x: Size.width, y: Size.height)
  export { Probe: Probe }
}
instance Use = M()`);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
    if (result.status === "fatal") return;
    const evaluation = evaluateElements(result.doc.document.elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject({ x, y });
  });
});

describe("#1678 root record fields preserve constructor branch scope", () => {
  it.each([
    ["Dimensions(width: L, height: .width * 0.5)", 120, 60],
    ["Dimensions(height: 40, width: .height * 2)", 80, 40],
    ["if (true) { Dimensions(width: L, height: .width * 0.5) } else { Dimensions(width: 40, height: .width * 0.5) }", 120, 60],
    ["if (false) { Dimensions(width: L, height: .width * 0.5) } else { Dimensions(width: 40, height: .width * 0.5) }", 40, 20]
  ])("preserves value in %s", (value, x, y) => {
    const result = compile(`record Dimensions(width: number, height: number)
const L: number = 120
const Size: Dimensions = ${value}
point Probe = coordinate(x: Size.width, y: Size.height)`);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
    if (result.status === "fatal") return;
    const evaluation = evaluateElements(result.doc.document.elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject({ x, y });
  });
});

describe("#1678 record-local argument rejection", () => {
  it.each([
    "Dimensions(width: .width, height: 30)",
    "Dimensions(height: .width, width: 100)",
    "Dimensions(height: .width)",
    "Dimensions(width: 50, height: abs(.width))",
    "if (true) { Dimensions(width: 100, height: .width) } else { Dimensions(height: .width) }"
  ])("rejects unavailable numeric sources in %s", value => {
    expect(compile(`record Dimensions(width: number = 20, height: number)
const Size: Dimensions = ${value}`).status).toBe("fatal");
  });
});

describe("#1678 Source query for named call-local arguments", () => {
  it.each([
    ["const Angle: number = spreadAngle(length: 100, spread: .length * 0.1)", "length"],
    ["module Sample(width: number, height: number) {\n}\ninstance use = Sample(width: 100, height: .width * 0.5)", "width"],
    ["record Dimensions(width: number, height: number)\nconst Size: Dimensions = Dimensions(width: 100, height: .width * 0.5)", "width"]
  ])("navigates to the physical label in %s", (body, label) => {
    const source = "nui 1\n" + body;
    const session = createNuiLanguageSession(source);
    const from = source.lastIndexOf("." + label) + 1;
    const to = from + label.length;
    const target = source.lastIndexOf(label + ":");
    expect(session.definition(from + 1)).toEqual({
      referenceRange: { from, to }, declarationRange: { from: target, to: target + label.length }
    });
    expect(session.localArgumentHover(from + 1)?.markdown).toContain("number");
    expect(session.completion(from + 1)?.candidates.map(candidate => candidate.label)).toEqual([label]);
  });
});

describe("#1678 incomplete local operands and fixed builtin labels", () => {
  it.each([
    ["const Angle: number = spreadAngle(length: 100, spread: .)", "length"],
    ["module Sample(width: number, height: number) {\n}\ninstance use = Sample(width: 100, height: .)", "width"],
    ["record Dimensions(width: number, height: number)\nconst Size: Dimensions = Dimensions(width: 100, height: .)", "width"]
  ])("completes the earlier label at a bare dot in %s", (body, label) => {
    const source = "nui 1\n" + body;
    const offset = source.lastIndexOf(".") + 1;
    expect(createNuiLanguageSession(source).completion(offset)).toMatchObject({
      replacementRange: { from: offset, to: offset }, candidates: [{ label }]
    });
  });
  it("does not turn a builtin-local name into a Rename target", () => {
    const source = "nui 1\nconst Angle: number = spreadAngle(length: 100, spread: .length * 0.1)";
    expect(createNuiLanguageSession(source).prepareRename(source.indexOf(".length") + 2)).toBeNull();
  });
});

describe("#1678 review blockers", () => {
  it.each([[100, 20], [100, 45], [140, 20]])("keeps the earlier lexical value %s regardless of a shadowing match binder %s", (x, shadow) => {
    const result = compile(`record Dimensions(width: number, height: number)
const Input: number = ${x}
const Optional: number? = ${shadow}
const Size: Dimensions = Dimensions(width: Input, height: match Optional { none => 0 some Input => .width })
point Probe = coordinate(x: Size.width, y: Size.height)`);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
    if (result.status === "fatal") return;
    const evaluation = evaluateElements(result.doc.document.elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    expect([...evaluation.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject({ x, y: x });
  });

  it.each([
    ["const Angle: number = spreadAngle(length: 100, spread: if (.length > 0) { 10 } else { 0 })", "length"],
    ["module Sample(width: number, height: number) {\n}\ninstance use = Sample(width: 100, height: if (.width > 0) { 10 } else { 0 })", "width"],
    ["record Dimensions(width: number, height: number)\nconst Size: Dimensions = Dimensions(width: 100, height: if (.width > 0) { 10 } else { 0 })", "width"]
  ])("navigates and completes inside a value-if condition: %s", (body, label) => {
    const source = "nui 1\n" + body;
    const session = createNuiLanguageSession(source);
    const from = source.lastIndexOf("." + label) + 1;
    const key = source.lastIndexOf(label + ":");
    expect(session.definition(from + 1)).toEqual({
      referenceRange: { from, to: from + label.length },
      declarationRange: { from: key, to: key + label.length }
    });
    expect(session.localArgumentHover(from + 1)?.markdown).toContain("number");
    expect(session.completion(from + 1)?.candidates.map(candidate => candidate.label)).toEqual([label]);
    const partial = source.replace("." + label, ".");
    expect(createNuiLanguageSession(partial).completion(from)?.candidates.map(candidate => candidate.label)).toEqual([label]);
  });
});

describe("#1678 enclosing record match binder", () => {
  it.each([["20", 20], ["45", 45], ["none", 0]])("preserves the earlier operand's actual enclosing binder for %s", (optional, expected) => {
    const result = compile(`record Dimensions(width: number, height: number)
const Optional: number? = ${optional}
const Size: Dimensions = match Optional { none => Dimensions(width: 0, height: 0) some Input => Dimensions(width: Input, height: .width) }
point Probe = coordinate(x: Size.width, y: Size.height)`);
    expect(result.status, JSON.stringify(result.diagnostics)).toBe("valid");
    if (result.status === "fatal") return;
    const evaluated = evaluateElements(result.doc.document.elements, buildEvaluationOptions({
      compiledDocument: result.doc, evaluationLimitIndex: undefined
    }));
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].filter(value => value.kind === "point").at(-1)).toMatchObject({ x: expected, y: expected });
  });
});

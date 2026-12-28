import { describe, expect, it } from "vitest";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { compileDslDocument, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  queryDslReferencePickTarget,
  queryDslReferencePickTargetResolution
} from "@nuinuicad/nui-language";
import generatedInputFixture from "../../test/fixtures/issue-1760/generated-input.nui?raw";

const compileWithIds = (source: string, sourceRevision = 17, authored?: true): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `pick-test:${index}`]))
  });
};

const queryAt = (
  source: string,
  compiled: CompiledDslDocument,
  position: number,
  sourceRevision = 17,
  semanticRevision = sourceRevision
) => queryDslReferencePickTarget({
  source: { normalizedSource: source, sourceRevision },
  position,
  semantic: { sourceRevision: semanticRevision, compiled }
});

const sliceRange = (source: string, result: ReturnType<typeof queryDslReferencePickTarget>) =>
  result ? source.slice(result.range.from, result.range.to) : null;

const expectNoCompilerErrors = (compiled: CompiledDslDocument) => {
  expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
};

describe("exported geometry construction target contrast", () => {
  const ordinarySource = generatedInputFixture.replace("    Use: Use,\n", "");

  const resolutionAtInput = (source: string, sourceRevision = 17) => {
    const compiled = compileWithIds(source, sourceRevision);
    const position = source.indexOf("input", source.indexOf("sources: ["));
    const resolution = queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision },
      position,
      semantic: { sourceRevision, compiled }
    });
    return { compiled, position, resolution, sourceRevision };
  };

  const expectExactModuleInputTarget = (source: string) => {
    const { compiled, resolution } = resolutionAtInput(source);
    expectNoCompilerErrors(compiled);
    expect(resolution).toMatchObject({
      kind: "target",
      target: {
        expectedGeometryInterface: "path",
        role: "geometry",
        multiplicity: "multiple",
        range: {
          from: source.indexOf("[input]"),
          to: source.indexOf("[input]") + "[input]".length
        }
      }
    });
    if (resolution.kind !== "target") return;
    expect(source.slice(resolution.target.range.from, resolution.target.range.to)).toBe("[input]");
    expect(resolution.target.sourceAnchor).toMatchObject({
      sourceRevision: 17,
      statementIndex: expect.any(Number),
      sourceOrderIndex: expect.any(Number),
      scopeId: expect.any(String)
    });
    expect(resolution.target.sourceAnchor.statementId).toBeTruthy();
    expect(resolution.target.sourceAnchor.sourceOrderIndex).toBe(resolution.target.sourceAnchor.statementIndex);
    expect(source.slice(
      resolution.target.sourceAnchor.statementRange.from,
      resolution.target.sourceAnchor.statementRange.to
    )).toContain("Use = offset(");
    const namespace = compiled.sourceLexicalNamespace;
    const ownerScope = namespace?.scopeIndex.scopes.get(resolution.target.sourceAnchor.scopeId);
    expect(ownerScope).toMatchObject({ kind: "module", openingStatementIndex: expect.any(Number) });
    expect(namespace?.scopeIndex.scopeOfStatement.get(resolution.target.sourceAnchor.statementIndex))
      .toBe(resolution.target.sourceAnchor.scopeId);
  };

  it("resolves the non-exported declaration as a positive control", () => {
    expect(generatedInputFixture).toContain("for i in range(min: 0, max: 2, step: 1)");
    expect(ordinarySource).not.toBe(generatedInputFixture);
    expect(ordinarySource.replace("  export {\n", "  export {\n    Use: Use,\n")).toBe(generatedInputFixture);
    expectExactModuleInputTarget(ordinarySource);
  });

  it("resolves the exported declaration at the same exact target", () => {
    expectExactModuleInputTarget(generatedInputFixture);
  });

  it("keeps the exported target behind the exact Source revision guard", () => {
    const { compiled, position, sourceRevision } = resolutionAtInput(generatedInputFixture);
    const stale = queryDslReferencePickTargetResolution({
      source: { normalizedSource: generatedInputFixture, sourceRevision: sourceRevision + 1 },
      position,
      semantic: { sourceRevision, compiled }
    });

    expect(stale).toEqual({ kind: "none" });
  });
});

describe("queryDslReferencePickTarget", () => {
  it("classifies canonical construction point, endpoint, broad path, and reference-list targets", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point Offset = offset(from: A, dx: 4, dy: 0)",
      "point On = onLine(from: Base#start, distance: 5)",
      "line Poly = polyline(points: [A, B], closed: false)",
      "line Seam = offset(sources: [Base], distance: 10, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);

    const pointFrom = source.indexOf("A", source.indexOf("point Offset"));
    const point = queryAt(source, compiled, pointFrom);
    expect(point).toMatchObject({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "single",
      range: { from: pointFrom, to: pointFrom + 1 },
      sourceAnchor: { sourceRevision: 17 }
    });
    expect(point?.sourceAnchor.statementId).toMatch(/^pick-test:/);
    expect(point?.sourceAnchor.scopeId).toBeTruthy();

    const endpointFrom = source.indexOf("Base#start");
    const endpoint = queryAt(source, compiled, endpointFrom + 2);
    expect(endpoint).toMatchObject({
      expectedGeometryInterface: "point",
      role: "endpoint",
      multiplicity: "single"
    });
    expect(sliceRange(source, endpoint)).toBe("Base#start");

    const listFrom = source.indexOf("[Base]");
    const list = queryAt(source, compiled, listFrom + 2);
    expect(list).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "multiple"
    });
    expect(sliceRange(source, list)).toBe("[Base]");

    const pointsFrom = source.indexOf("[A, B]");
    expect(queryAt(source, compiled, pointsFrom + 2)).toMatchObject({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "multiple"
    });
  });

  it("identifies the same join array across physical lines without claiming adjacent arguments", () => {
    const prefix = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "line R = segment(start: (10, 0), end: (20, 0))"
    ].join("\n") + "\n";
    const single = prefix + "line J = join(paths: [L, R], closed: false)";
    expectNoCompilerErrors(compileWithIds(single));
    expect(sliceRange(single, queryAt(single, compileWithIds(single), single.indexOf("[L, R]") + 1)))
      .toBe("[L, R]");

    const array = "[\n  L, // closed: true, paths: [Fake]\n\n  R,\n]";
    const source = prefix + "line J = join(\n  paths: " + array + ", closed: false)";
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const from = source.indexOf(array);
    const to = from + array.length;
    const expected = queryAt(source, compiled, from);
    expect(expected).toMatchObject({
      expectedGeometryInterface: "path",
      multiplicity: "multiple",
      range: { from, to },
      activationRange: { from: source.indexOf("paths:"), to }
    });
    for (const at of [source.indexOf("paths:"), source.indexOf("paths:") + 5, from,
      source.indexOf("L,") + 1, source.indexOf("\n\n", from) + 1,
      source.indexOf("R,", from), to - 1]) {
      expect(queryAt(source, compiled, at), `cursor at ${at}`).toEqual(expected);
    }
    expect(queryAt(source, compiled, source.lastIndexOf("closed:"))).toBeNull();
    // The fake reference in a line-end comment is never interpreted; the
    // whole, proven ordered array is now the activation target (#3136).
    expect(queryAt(source, compiled, source.indexOf("Fake"))).toEqual(expected);
  });

  it.each([
    { construction: "join", argument: "paths", first: "LA", second: "LB", rest: ", closed: false", kind: "path" },
    { construction: "offset", argument: "sources", first: "LA", second: "LB", rest: ", distance: 2, side: @left, closed: false", kind: "path" },
    { construction: "polyline", argument: "points", first: "PA", second: "PB", rest: ", closed: false", kind: "point" }
  ])("projects exact $construction.$argument ranges for empty, one, and multiple entries", ({ construction, argument, first, second, rest, kind }) => {
    const header = [
      "nui 1",
      "point PA = coordinate(x: 0, y: 0)",
      "point PB = coordinate(x: 10, y: 0)",
      "line LA = segment(start: PA, end: PB)",
      "line LB = segment(start: PB, end: (20, 0))"
    ].join("\n");
    for (const array of ["[\n  ]", `[\n    ${first}\n  ]`, `[\n    ${first},\n    ${second}\n  ]`,
      `[\n    ${first},\n    ${second},\n  ]`]) {
      const source = `${header}\nline Result = ${construction}(\n  ${argument}: ${array}${rest})`;
      const compiled = compileWithIds(source);
      const from = source.indexOf(array);
      const to = from + array.length;
      const atKey = queryAt(source, compiled, source.indexOf(argument + ":"));
      expect(atKey, array).toMatchObject({
        expectedGeometryInterface: kind, multiplicity: "multiple", range: { from, to }
      });
      expect(queryAt(source, compiled, from)).toEqual(atKey);
      expect(queryAt(source, compiled, to - 1)).toEqual(atKey);
    }
  });

  it("recovers a zero-width insertion range for a known empty geometry value in an incomplete source", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(from: , dx: 0, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const position = source.indexOf("from: ") + "from: ".length;
    const result = queryAt(source, compiled, position);

    expect(result).toMatchObject({
      expectedGeometryInterface: "point",
      role: "geometry",
      multiplicity: "single",
      range: { from: position, to: position }
    });
  });

  it("uses exact Module point, line, and path parameter interfaces", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "module M(anchor: point, straight: line, broad: path) {",
      "}",
      "instance X = M(anchor: A, straight: Base, broad: Curve)"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const expectations = [
      ["anchor: A", "point", "A"],
      ["straight: Base", "line", "Base"],
      ["broad: Curve", "path", "Curve"]
    ] as const;

    for (const [fragment, expectedGeometryInterface, value] of expectations) {
      const at = source.indexOf(fragment) + fragment.indexOf(": ") + 2;
      expect(queryAt(source, compiled, at)).toMatchObject({
        expectedGeometryInterface,
        role: "geometry",
        multiplicity: "single",
        range: { from: at, to: at + value.length }
      });
    }
  });

  it("recovers final empty labeled Module geometry arguments with or without a trailing comma", () => {
    const source = [
      "nui 1",
      "module M(broad: path) {",
      "}",
      "instance X = M(broad: )"
    ].join("\n");
    const compiled = compileWithIds(source);
    const noCommaPosition = source.lastIndexOf("broad:") + "broad:".length;

    expect(queryAt(source, compiled, noCommaPosition)).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "single",
      range: { from: noCommaPosition, to: noCommaPosition }
    });

    const commaSource = source.replace("broad: )", "broad: ,)");
    const commaCompiled = compileWithIds(commaSource);
    const commaPosition = commaSource.lastIndexOf("broad:") + "broad:".length;
    expect(queryAt(commaSource, commaCompiled, commaPosition)).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "single",
      range: { from: commaPosition, to: commaPosition }
    });

    const ambiguousSource = source.replace("broad: )", ")");
    const ambiguousCompiled = compileWithIds(ambiguousSource);
    const ambiguousPosition = ambiguousSource.lastIndexOf("M(") + 2;
    expect(queryAt(ambiguousSource, ambiguousCompiled, ambiguousPosition)).toBeNull();
  });

  it("recovers multiline final empty labeled Module geometry arguments with or without a trailing comma", () => {
    const source = [
      "nui 1",
      "module M(broad: path) {",
      "}",
      "instance X = M(",
      "broad: ",
      ")"
    ].join("\n");
    const noCommaPosition = source.lastIndexOf("broad:") + "broad:".length;
    const compiled = compileWithIds(source);

    expect(queryAt(source, compiled, noCommaPosition)).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "single",
      range: { from: noCommaPosition, to: noCommaPosition }
    });

    const commaSource = source.replace("instance X = M(\nbroad: ", "instance X = M(\nbroad: ,");
    const commaCompiled = compileWithIds(commaSource);
    const commaPosition = commaSource.lastIndexOf("broad:") + "broad:".length;
    expect(queryAt(commaSource, commaCompiled, commaPosition)).toMatchObject({
      expectedGeometryInterface: "path",
      role: "geometry",
      multiplicity: "single",
      range: { from: commaPosition, to: commaPosition }
    });
  });

  it("fails closed for an incomplete unlabeled multiline final Module slot", () => {
    const source = [
      "nui 1",
      "module M(broad: path) {",
      "}",
      "instance X = M(",
      "",
      ")"
    ].join("\n");
    const compiled = compileWithIds(source);
    const position = source.indexOf("\n\n", source.indexOf("instance X")) + 1;

    expect(queryAt(source, compiled, position)).toBeNull();
  });

  it("uses geometry builtin registry metadata for active arguments", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const d1: number = distance(A, B)",
      "const d2: number = lineDistance(A, Base)",
      "const a: number = lineAngle(Base#start, Base#end)"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);

    const distanceA = source.indexOf("A", source.indexOf("distance("));
    expect(queryAt(source, compiled, distanceA)).toMatchObject({ expectedGeometryInterface: "point" });
    expect(queryAt(source, compiled, distanceA + 1)).toMatchObject({
      expectedGeometryInterface: "point", role: "geometry", range: { from: distanceA, to: distanceA + 1 }
    });

    const lineDistanceBase = source.indexOf("Base", source.indexOf("lineDistance("));
    expect(queryAt(source, compiled, lineDistanceBase + 2)).toMatchObject({ expectedGeometryInterface: "line" });

    const lineAngleBase = source.indexOf("Base", source.indexOf("lineAngle("));
    expect(queryAt(source, compiled, lineAngleBase + 2)).toMatchObject({ expectedGeometryInterface: "point", role:"endpoint", range:{from:lineAngleBase,to:lineAngleBase+"Base#start".length} });
  });

  it("replaces a numeric operand with a broad geometry base", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(from: A, dx: 20, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const numberFrom = source.indexOf("20", source.indexOf("dx:"));
    const result = queryAt(source, compiled, numberFrom + 1);

    expect(result).toMatchObject({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      multiplicity: "single",
      activationRange: { from: source.indexOf("dx:") - 1, to: source.indexOf(", dy") },
      numericProperty: { kind: "propertySelectionRequired" }
    });
    expect(sliceRange(source, result)).toBe("20");
  });

  it("targets the complete existing numeric property operand at every reference token", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);
    const baseFrom = source.indexOf("Base#length");
    const result = queryAt(source, compiled, baseFrom + 3);

    expect(result).toMatchObject({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      multiplicity: "single"
    });
    expect(sliceRange(source, result)).toBe("Base#length");
    expect(source.slice(result!.activationRange!.from, result!.activationRange!.to)).toBe(" dx: Base#length");
    expect(result?.numericProperty).toEqual({ kind: "propertySelectionRequired" });

    for (const offset of [baseFrom + 2, baseFrom + "Base".length, baseFrom + "Base#".length + 2]) {
      const equivalent = queryAt(source, compiled, offset);
      expect(equivalent?.range).toEqual(result?.range);
      expect(equivalent?.activationRange).toEqual(result?.activationRange);
      expect(equivalent?.numericProperty).toEqual({ kind: "propertySelectionRequired" });
    }
  });

  it("accepts canonical Arc and indexed Bezier numeric properties", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "point C = coordinate(x: 10, y: 10)",
      "arc Arc = arc(center: A, radius: 10, start: 0, end: 90)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5, intermediates: [knot(point: C, angle: 45, incoming: 5, outgoing: 5)])",
      "point P = offset(from: A, dx: Arc#radius, dy: Arc#sweepAngleDeg)",
      "point Q = offset(from: A, dx: Curve#intermediatePoints[1]#x, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);
    const cases = ["Arc#radius", "Arc#sweepAngleDeg", "Curve#intermediatePoints[1]#x"] as const;

    for (const reference of cases) {
      const from = source.indexOf(reference);
      const result = queryAt(source, compiled, from + reference.indexOf("#") + 2);
      expect(result).toMatchObject({
        role: "numericPropertyBase",
        numericProperty: { kind: "propertySelectionRequired" },
        range: { from, to: from + reference.length }
      });
      expect(source.slice(result!.activationRange!.from, result!.activationRange!.to)).toBe(
        reference === "Arc#radius" ? " dx: Arc#radius" : reference === "Arc#sweepAngleDeg" ? " dy: Arc#sweepAngleDeg" : " dx: Curve#intermediatePoints[1]#x"
      );
      if (reference === "Arc#radius") {
        for (const offset of [from + 2, from + "Arc".length, from + "Arc#".length + 2]) {
          const equivalent = queryAt(source, compiled, offset);
          expect(equivalent?.range).toEqual({ from, to: from + reference.length });
          expect(equivalent?.numericProperty).toEqual({ kind: "propertySelectionRequired" });
        }
      }
    }
  });

  it("recovers empty numeric operands in incomplete calls, declarations, and coordinate parameters", () => {
    const emptySource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point P = offset(from: A, dx: , dy: 0)"
    ].join("\n");
    const emptyCompiled = compileWithIds(emptySource);
    const emptyPosition = emptySource.indexOf("dx: ") + "dx: ".length;
    expect(queryAt(emptySource, emptyCompiled, emptyPosition)).toMatchObject({
      role: "numericPropertyBase",
      range: { from: emptyPosition, to: emptyPosition },
      numericProperty: { kind: "propertySelectionRequired" }
    });

    const declarationSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const X: number = ",
      "point P = coordinate(x: 0, y: )"
    ].join("\n");
    const declarationCompiled = compileWithIds(declarationSource);
    const declarationPosition = declarationSource.indexOf("const X: number =") + "const X: number =".length;
    const declaration = queryAt(declarationSource, declarationCompiled, declarationPosition);
    expect(declaration).toMatchObject({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      range: { from: declarationPosition, to: declarationPosition },
      numericProperty: { kind: "propertySelectionRequired" }
    });

    const coordinatePosition = declarationSource.indexOf("y: )") + "y: ".length;
    expect(queryAt(declarationSource, declarationCompiled, coordinatePosition)).toMatchObject({
      expectedGeometryInterface: "path",
      role: "numericPropertyBase",
      range: { from: coordinatePosition, to: coordinatePosition },
      numericProperty: { kind: "propertySelectionRequired" }
    });
  });

  it("broadly activates a uniquely pickable parameter line while preserving its value range", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module M(anchor: point) {",
      "}",
      "instance X = M(",
      "  anchor: A,",
      ")"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const lineFrom = source.lastIndexOf("  anchor");
    const lineTo = source.indexOf("\n", lineFrom);
    const valueFrom = source.indexOf("A", lineFrom);

    for (const position of [lineFrom, lineFrom + 2, lineFrom + 7, valueFrom, lineTo]) {
      const result = queryAt(source, compiled, position);
      expect(result).toMatchObject({
        expectedGeometryInterface: "point",
        role: "geometry",
        range: { from: valueFrom, to: valueFrom + 1 },
        activationRange: { from: lineFrom, to: lineTo }
      });
    }
  });

  it("keeps canonical parameter activation stable and recovers an incomplete numeric parameter", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "module M(anchor: point, distance: number) {",
      "}",
      "instance X = M(",
      "  anchor: A,",
      "  distance: 20,",
      ")"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const cases = [
      { line: "anchor", value: "A", role: "geometry" },
      { line: "distance", value: "20", role: "numericPropertyBase" }
    ] as const;

    for (const entry of cases) {
      const lineFrom = source.lastIndexOf(`  ${entry.line}`);
      const lineTo = source.indexOf("\n", lineFrom);
      const valueFrom = source.indexOf(entry.value, lineFrom);
      const positions = [lineFrom, source.indexOf(":", lineFrom), valueFrom, lineTo];
      const targets = positions.map((position) => queryAt(source, compiled, position));
      expect(targets.every((target) => target?.role === entry.role)).toBe(true);
      for (const target of targets) {
        expect(target?.range).toEqual({ from: valueFrom, to: valueFrom + entry.value.length });
        expect(target?.activationRange).toEqual({ from: lineFrom, to: lineTo });
      }
      const exact = queryAt(source, compiled, valueFrom);
      expect(exact?.activationRange).toEqual({ from: lineFrom, to: lineTo });
    }

    const emptySource = source.replace("distance: 20,", "distance: 10 +");
    const emptyCompiled = compileWithIds(emptySource);
    const emptyLineFrom = emptySource.lastIndexOf("  distance");
    const emptyLineTo = emptySource.indexOf("\n", emptyLineFrom);
    const plus = emptySource.indexOf("+", emptyLineFrom);
    for (const position of [emptyLineFrom, emptySource.indexOf(":", emptyLineFrom), plus, emptyLineTo]) {
      const target = queryAt(emptySource, emptyCompiled, position);
      expect(target).toMatchObject({
        role: "numericPropertyBase",
        range: { from: plus + 1, to: plus + 1 },
        activationRange: { from: emptyLineFrom, to: emptyLineTo }
      });
    }
  });

  it.each(["0", "Rail#startAngleDeg"])("#2849 binds the complete tangentOffset angle operand %s", angle => {
    const source = [
      "nui 1",
      "line Rail = segment(start: (0, 0), end: (10, 0))",
      "point At = coordinate(x: 4, y: 0)",
      "point Out = tangentOffset(",
      "  line: Rail,",
      "  base: At,",
      `  angle: ${angle},`,
      "  distance: 10,",
      ")"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);
    const key = source.indexOf("angle:");
    const from = key + "angle: ".length;
    const to = from + angle.length;
    for (const position of [key + 1, from, to - 1, to, to + 1]) {
      expect(queryAt(source, compiled, position)).toMatchObject({
        role: "numericPropertyBase",
        range: { from, to },
        numericProperty: { kind: "propertySelectionRequired" }
      });
    }
    expect(sliceRange(source, queryAt(source, compiled, source.indexOf("  distance:")))).toBe("10");
    for (const [parameter, value] of [["line:", "Rail"], ["base:", "At"]]) {
      const target = queryAt(source, compiled, source.indexOf(parameter));
      expect(target?.role).toBe("geometry");
      expect(sliceRange(source, target)).toBe(value);
    }
  });

  it("disambiguates canonical same-line parameters and exposes unclear boundaries", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "point P = offset(from: A, dx: 0, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const lineFrom = source.lastIndexOf("point P");
    const fromLabel = source.indexOf("from", lineFrom);
    const dxLabel = source.indexOf("dx", lineFrom);
    const comma = source.indexOf(",", dxLabel);
    const fromTarget = queryAt(source, compiled, fromLabel);
    const dxTarget = queryAt(source, compiled, dxLabel);

    expect(fromTarget?.range).toEqual({
      from: source.indexOf("A", lineFrom),
      to: source.indexOf("A", lineFrom) + 1
    });
    expect(source.slice(fromTarget!.activationRange!.from, fromTarget!.activationRange!.to)).toBe("from: A");
    expect(dxTarget?.range).toEqual({
      from: source.indexOf("0", dxLabel),
      to: source.indexOf("0", dxLabel) + 1
    });
    expect(source.slice(dxTarget!.activationRange!.from, dxTarget!.activationRange!.to)).toBe(" dx: 0");

    const ambiguous = queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision: 17 },
      position: lineFrom,
      semantic: { sourceRevision: 17, compiled }
    });
    expect(ambiguous.kind).toBe("ambiguous");
    if (ambiguous.kind === "ambiguous") expect(ambiguous.targets).toHaveLength(3);
    expect(queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision: 17 },
      position: comma,
      semantic: { sourceRevision: 17, compiled }
    })).toMatchObject({ kind: "target", target: { range: dxTarget?.range } });
  });

  it("broadly activates a typed empty number and inserts immediately after equals", () => {
    const source = [
      "nui 1",
      "const v: number =   "
    ].join("\n");
    const compiled = compileWithIds(source);
    const lineFrom = source.indexOf("const v");
    const equalsAfter = source.indexOf("=", lineFrom) + 1;
    const lineTo = source.length;

    for (const position of [lineFrom, source.indexOf("number", lineFrom), equalsAfter, lineTo]) {
      expect(queryAt(source, compiled, position)).toMatchObject({
        role: "numericPropertyBase",
        range: { from: equalsAfter, to: equalsAfter },
        activationRange: { from: lineFrom, to: lineTo }
      });
    }
  });

  it("targets canonical numeric operands and incomplete insertion independently", () => {
    const source = [
      "nui 1",
      "const sum: number = 10 + 5"
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const first = source.indexOf("10");
    const second = source.indexOf("5", first);
    const plus = source.indexOf("+");

    expect(queryAt(source, compiled, first + 1)?.range).toEqual({ from: first, to: first + 2 });
    expect(queryAt(source, compiled, second)?.range).toEqual({ from: second, to: second + 1 });
    expect(queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision: 17 },
      position: source.indexOf("const sum"),
      semantic: { sourceRevision: 17, compiled }
    }).kind).toBe("ambiguous");
    expect(queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision: 17 },
      position: plus,
      semantic: { sourceRevision: 17, compiled }
    }).kind).toBe("ambiguous");

    const incomplete = [
      "nui 1",
      "const sum: number = 10 +"
    ].join("\n");
    const incompleteCompiled = compileWithIds(incomplete);
    const insertion = incomplete.indexOf("+") + 1;
    const result = queryAt(incomplete, incompleteCompiled, incomplete.indexOf("const sum"));
    expect(result).toMatchObject({
      range: { from: insertion, to: insertion },
      activationRange: { from: incomplete.indexOf("const sum"), to: incomplete.length }
    });
  });

  it("fails closed for an unsupported numeric property occurrence", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base.notNumeric, dy: 0)"
    ].join("\n");
    const compiled = compileWithIds(source);
    const occurrence = source.indexOf("Base.notNumeric");
    expect(queryAt(source, compiled, occurrence + "Base.".length + 2)).toBeNull();
  });

  it("fails closed for an unlabeled call slot, non-geometry value, and operator position", () => {
    const ambiguousSource = [
      "nui 1",
      "point P = offset(, dx: 10, dy: 0)"
    ].join("\n");
    const ambiguousCompiled = compileWithIds(ambiguousSource);
    const ambiguousPosition = ambiguousSource.indexOf("offset(") + "offset(".length;
    expect(queryAt(ambiguousSource, ambiguousCompiled, ambiguousPosition)).toBeNull();

    const textSource = "nui 1\ntext Label = label(text: \"hello\", anchor: (0, 0), size: 12)";
    const textCompiled = compileWithIds(textSource);
    expect(queryAt(textSource, textCompiled, textSource.indexOf("hello") + 2)).toBeNull();

    const operatorSource = "nui 1\nconst width: number = 20 + 30";
    const operatorCompiled = compileWithIds(operatorSource);
    expect(queryAt(operatorSource, operatorCompiled, operatorSource.indexOf("+"))).toBeNull();
  });

  it("fails closed when semantic revision or semantic source is stale", () => {
    const source = "nui 1\nconst width: number = 20";
    const compiled = compileWithIds(source, 17);
    expectNoCompilerErrors(compiled);
    const position = source.lastIndexOf("20") + 1;

    expect(queryAt(source, compiled, position, 18, 17)).toBeNull();
    expect(queryDslReferencePickTarget({
      source: { normalizedSource: `${source} `, sourceRevision: 17 },
      position,
      semantic: { sourceRevision: 17, compiled }
    })).toBeNull();
  });

  it("freezes same-line candidate semantics and measures query map construction", () => {
    const longValueGap = " ".repeat(128);
    const targetLine = `point P = offset(from: A, dx: ${longValueGap}10 + 5, dy: 0)`;
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      targetLine,
      ...Array.from({ length: 1000 }, (_, index) => `// filler ${index}`)
    ].join("\n");
    const shortTargetLine = targetLine.replace(longValueGap, "");
    const shortSource = source.replace(targetLine, shortTargetLine);
    const compiled = compileWithIds(source);
    const shortCompiled = compileWithIds(shortSource);
    expectNoCompilerErrors(compiled);
    expectNoCompilerErrors(shortCompiled);
    const lineFrom = source.indexOf(targetLine);
    const fromRange = {
      from: lineFrom + targetLine.indexOf("A"),
      to: lineFrom + targetLine.indexOf("A") + 1
    };
    const firstNumber = lineFrom + targetLine.indexOf("10");
    const secondNumber = lineFrom + targetLine.indexOf("5", targetLine.indexOf("10") + 2);
    const dyNumber = lineFrom + targetLine.lastIndexOf("0");
    const statementAnchor = {
      sourceRevision: 17,
      statementId: "pick-test:4",
      statementIndex: 4,
      sourceOrderIndex: 4,
      scopeId: "root",
      statementRange: {
        from: lineFrom,
        to: lineFrom + targetLine.length,
        startLine: 5,
        endLine: 5
      }
    };
    const sourceSnapshot = { normalizedSource: source, sourceRevision: 17 };
    const semantic = { sourceRevision: 17, compiled };
    const ambiguous = queryDslReferencePickTargetResolution({
      source: sourceSnapshot,
      position: lineFrom,
      semantic
    });
    expect(ambiguous.kind).toBe("ambiguous");
    if (ambiguous.kind === "ambiguous") {
      expect(ambiguous.targets).toEqual([
        {
          sourceAnchor: statementAnchor,
          expectedGeometryInterface: "point",
          role: "geometry",
          multiplicity: "single",
          range: fromRange,
          activationRange: {
            from: lineFrom + targetLine.indexOf("(") + 1,
            to: lineFrom + targetLine.indexOf(", dx")
          }
        },
        {
          sourceAnchor: statementAnchor,
          expectedGeometryInterface: "path",
          role: "numericPropertyBase",
          multiplicity: "single",
          range: { from: firstNumber, to: firstNumber + 2 },
          activationRange: { from: firstNumber, to: firstNumber + 2 },
          numericProperty: { kind: "propertySelectionRequired" }
        },
        {
          sourceAnchor: statementAnchor,
          expectedGeometryInterface: "path",
          role: "numericPropertyBase",
          multiplicity: "single",
          range: { from: secondNumber, to: secondNumber + 1 },
          activationRange: { from: secondNumber, to: secondNumber + 1 },
          numericProperty: { kind: "propertySelectionRequired" }
        },
        {
          sourceAnchor: statementAnchor,
          expectedGeometryInterface: "path",
          role: "numericPropertyBase",
          multiplicity: "single",
          range: { from: dyNumber, to: dyNumber + 1 },
          activationRange: {
            from: lineFrom + targetLine.indexOf(", dy") + 1,
            to: lineFrom + targetLine.length - 1
          },
          numericProperty: { kind: "propertySelectionRequired" }
        }
      ]);
    }
    const shortLineFrom = shortSource.indexOf(shortTargetLine);
    expect(queryDslReferencePickTargetResolution({
      source: { normalizedSource: shortSource, sourceRevision: 17 },
      position: shortLineFrom,
      semantic: { sourceRevision: 17, compiled: shortCompiled }
    }).kind).toBe("ambiguous");

    expect(queryDslReferencePickTargetResolution({
      source: sourceSnapshot,
      position: firstNumber + 1,
      semantic
    })).toMatchObject({
      kind: "target",
      target: {
        sourceAnchor: statementAnchor,
        role: "numericPropertyBase",
        range: { from: firstNumber, to: firstNumber + 2 },
        activationRange: { from: firstNumber, to: firstNumber + 2 },
        numericProperty: { kind: "propertySelectionRequired" }
      }
    });

    const incomplete = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint P = offset(from: A, dx: 10 +, dy: 0)";
    const incompleteCompiled = compileWithIds(incomplete);
    const incompleteLineFrom = incomplete.indexOf("point P");
    const insertion = incomplete.indexOf("+", incompleteLineFrom) + 1;
    const incompleteLineResolution = queryDslReferencePickTargetResolution({
      source: { normalizedSource: incomplete, sourceRevision: 17 },
      position: incompleteLineFrom,
      semantic: { sourceRevision: 17, compiled: incompleteCompiled }
    });
    expect(incompleteLineResolution.kind).toBe("ambiguous");
    if (incompleteLineResolution.kind === "ambiguous") {
      expect(incompleteLineResolution.targets.map((target) => ({
        role: target.role,
        range: target.range,
        activationRange: target.activationRange,
        numericProperty: target.numericProperty
      }))).toEqual([
        {
          role: "geometry",
          range: { from: incomplete.indexOf("A", incompleteLineFrom), to: incomplete.indexOf("A", incompleteLineFrom) + 1 },
          activationRange: {
            from: incomplete.indexOf("(", incompleteLineFrom) + 1,
            to: incomplete.indexOf(", dx", incompleteLineFrom)
          },
          numericProperty: undefined
        },
        {
          role: "numericPropertyBase",
          range: {
            from: incomplete.indexOf("10", incompleteLineFrom),
            to: incomplete.indexOf("10", incompleteLineFrom) + 2
          },
          activationRange: {
            from: incomplete.indexOf(", dx", incompleteLineFrom) + 1,
            to: insertion
          },
          numericProperty: { kind: "propertySelectionRequired" }
        },
        {
          role: "numericPropertyBase",
          range: { from: incomplete.lastIndexOf("0"), to: incomplete.lastIndexOf("0") + 1 },
          activationRange: {
            from: incomplete.indexOf(", dy", incompleteLineFrom) + 1,
            to: incomplete.length - 1
          },
          numericProperty: { kind: "propertySelectionRequired" }
        }
      ]);
    }
    expect(queryDslReferencePickTargetResolution({
      source: { normalizedSource: incomplete, sourceRevision: 17 },
      position: incomplete.indexOf("10", incompleteLineFrom) + 1,
      semantic: { sourceRevision: 17, compiled: incompleteCompiled }
    })).toMatchObject({
      kind: "target",
      target: {
        role: "numericPropertyBase",
        range: {
          from: incomplete.indexOf("10", incompleteLineFrom),
          to: incomplete.indexOf("10", incompleteLineFrom) + 2
        },
        numericProperty: { kind: "propertySelectionRequired" }
      }
    });
  });
});

it.each([
  ["Guide#length", "path"],
  ["Guide#end#x", "path"],
  ["paths[0]#end#x", "path"],
  ["Use.Edge#length", "path"],
  ["P#x", "point"],
  ["Guide.length", null],
  ["Guide#startPoint#x", null],
  ["R.width", null]
] as const)("#2320 targets the entire authored numeric operand %s", (operand, expected) => {
  const source = [
    "nui 1",
    "line Guide = segment(start: (0, 0), end: (5, 0))",
    "point P = coordinate(x: 2, y: 3)",
    "const paths: path[] = [Guide]",
    "module Make() {",
    "  line Edge = segment(start: (0, 0), end: (6, 0))",
    "  export { Edge: Edge }",
    "}",
    "instance Use = Make()",
    `const selected: number = 1 + ${operand} + 2`,
    `point Result = coordinate(x: ${operand}, y: 0)`
  ].join("\n");
  const sourceRevision = 31;
  const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision });
  const compiled = compileDslDocument(source, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `authored-pick:${index}`])) });
  if (expected) expectNoCompilerErrors(compiled);
  for (const from of [source.indexOf(operand, source.indexOf("const selected")), source.lastIndexOf(operand)]) {
    for (const caret of [from, from + operand.search(/[.#]/) + 1, from + operand.length]) {
      const result = queryAt(source, compiled, caret, sourceRevision);
      if (!expected) expect(result, `caret ${caret - from}, operand at ${from}, authored=${compiled.sourceSemanticAnalysis?.stagedRootScalarReferenceRoles}`).toBeNull();
      else {
        expect(result).toMatchObject({
          role: "numericPropertyBase", expectedGeometryInterface: expected,
          range: { from, to: from + operand.length }
        });
        expect(result?.activationRange?.from).toBeLessThanOrEqual(from);
        expect(result?.activationRange?.to).toBeGreaterThanOrEqual(from + operand.length);
      }
    }
    expect(queryAt(source, compiled, from, sourceRevision, sourceRevision - 1)).toBeNull();
  }
});

it.each([["values[0]", 7], ["Use.paths[0]#length", 6]] as const)(
  "#2320 keeps the exact whole indexed numeric Pick operand at every caret: %s",
  (operand, expected) => {
    const source = [
      "nui 1", "const values: number[] = [7, 9]",
      "module Make() {", "  line Edge = segment(start: (0, 0), end: (6, 0))",
      "  const paths: path[] = [Edge]", "  export { paths: paths }", "}", "instance Use = Make()",
      `const selected: number = ${operand}`, `point Result = coordinate(x: selected, y: 0)`
    ].join("\n");
    const compiled = compileWithIds(source);
    expectNoCompilerErrors(compiled);
    const from = source.indexOf(operand);
    for (const position of [from, from + 1, from + operand.indexOf("[") + 1, from + operand.length]) {
      expect(queryAt(source, compiled, position)).toMatchObject({
        role: "numericPropertyBase", range: { from, to: from + operand.length },
        numericProperty: { kind: "propertySelectionRequired" }
      });
    }
    expect(compiled.document).not.toBeNull();
    const elements = compiled.document!.elements;
    const result = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document!.evaluationLimitIndex
    }));
    expect(result.errors).toEqual([]);
    const point = elements.find(element => element.name === "Result")!;
    expect(result.computedGeometry.get(point.id)).toMatchObject({ kind: "point", x: expected, y: 0 });
  }
);

it.each(["root", "module"] as const)("#2609 targets exactly one existing endpoint in a multiline %s edge", mode => {
  const first = "Outer::Seam::A#end";
  const second = "Seam::B#start";
  const source = [
    "nui 1", ...(mode === "module" ? ["module Draft() {"] : []),
    "namespace Outer {", "namespace Seam {",
    "line A = segment(start: (0, 0), end: (10, 0))",
    "line B = segment(start: (8, -2), end: (8, 6))",
    "edge [", "  " + first + ", // preserve", "  " + second, "](index: 0)",
    "}", "}", ...(mode === "module" ? ["}", "instance Demo = Draft()"] : [])
  ].join("\n");
  const compiled = compileWithIds(source, 17, true);
  expectNoCompilerErrors(compiled);
  for (const operand of [first, second]) {
    const from = source.indexOf(operand);
    for (const offset of [0, 2, operand.indexOf("#") + 1]) {
      const target = queryAt(source, compiled, from + offset);
      expect(target).toMatchObject({
        range: { from, to: from + operand.length }, role: "endpoint", expectedGeometryInterface: "point",
        syntax: "transformationTarget", multiplicity: "single", selectionCount: { min: 1, max: 1 }
      });
      expect(target?.sourceAnchor.statementIndex).toBe(compiled.statements.findIndex(x => x.kind === "transformation"));
    }
  }
  expect(queryAt(source, compiled, source.indexOf("preserve"))?.role).not.toBe("endpoint");
  expect(queryAt(source, compiled, source.indexOf("index:") + 7)?.role).not.toBe("endpoint");
});

describe("#2651 explicit Module geometry export targets", () => {
  it("targets the internal name alone, including when public and internal names agree", () => {
    const source = generatedInputFixture;
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);
    const from = source.indexOf("Use: Use") + 5;
    expect(queryAt(source, compiled, from)).toMatchObject({
      range: { from, to: from + 3 }, expectedGeometryInterface: "path", multiplicity: "single", role: "geometry"
    });
    expect(queryAt(source, compiled, from - 5)).toBeNull();
    const shorthand = source.replace("Use: Use", "Use");
    expect(queryAt(shorthand, compileWithIds(shorthand, 17, true), from - 5)).toBeNull();
  });

  it("keeps each qualified operand separate from adjacent names, constants and Layers", () => {
    const source = [
      "nui 1", "module Ear(x: number) {", "  layer draft", "  namespace ear {",
      "    line L = segment(start: (0, 0), end: (5, 0))",
      "    transformCopy moved(startPoint: (0, 0), endPoint: (x, 5), parts: [base_line: L])",
      "  }", "  export {", "    base: ear::moved.base_line, other: ear::L,",
      "    layer Draft: layer draft,", "    const Size: number = 2", "  }", "}",
      "example {", "  instance sample = Ear(x: 10)", "}"
    ].join("\n");
    const compiled = compileWithIds(source, 17, true);
    expectNoCompilerErrors(compiled);
    const at = (fragment: string) => queryDslReferencePickTargetResolution({
      source: { normalizedSource: source, sourceRevision: 17 }, position: source.indexOf(fragment, source.indexOf("export")),
      semantic: { sourceRevision: 17, compiled }
    });
    for (const rhs of ["ear::moved.base_line", "ear::L"]) {
      const from = source.indexOf(rhs);
      for (const token of rhs.split(/::|\./)) {
        expect(at(rhs.slice(rhs.indexOf(token)) + ",")).toMatchObject({
          kind: "target", target: { range: { from, to: from + rhs.length } }
        });
      }
    }
    for (const text of ["base:", "other:", "Draft:", "draft,", "Size:"]) expect(at(text)).toEqual({ kind: "none" });
  });
});

describe("#1897 neutral caret versus unproved authored operand", () => {
  it.each(["base: Old", "base"] as const)("preserves exact refusal for unavailable Module field %s", field => {
    const text = [
      "nui 1", 'import "./unavailable.nui" as lib',
      "point Old=coordinate(x:0,y:0)",
      "instance Demo=lib::Shape(",
      `  ${field}, // comment within the unfinished call`,
      "", "  // a standalone comment", ")", "", "// trailing comment"
    ].join("\n");
    const compiled=compileWithIds(text,17,true);
    const start=text.indexOf("  "+field)+2;
    const at=(position:number)=>queryDslReferencePickTargetResolution({
      source:{normalizedSource:text,sourceRevision:17}, position, semantic:{sourceRevision:17,compiled}
    });
    for(const position of [start,start+1,start+field.length]){
      expect(at(position)).toEqual({kind:"none",reason:"unproved-field"});
      expect(queryAt(text,compiled,position)).toBeNull();
    }
    for(const position of [0,text.indexOf("instance Demo"),text.indexOf("lib::Shape"),
      text.indexOf("// comment within")+4,text.indexOf("\n\n  //")+1,
      text.indexOf("// a standalone")+4,text.indexOf("// trailing")+4,text.length]){
      expect(at(position),`neutral caret at ${position}`).toEqual({kind:"none"});
    }
  });

  it("retains the existing unsupported-operand proof without publishing a target", () => {
    const text = [
      "nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
      "line L=segment(start:A,end:B)", "const V:number=L#missing"
    ].join("\n");
    const compiled=compileWithIds(text,17,true),position=text.indexOf("#missing")+2;
    expect(queryDslReferencePickTargetResolution({
      source:{normalizedSource:text,sourceRevision:17},position,semantic:{sourceRevision:17,compiled}
    })).toEqual({kind:"none",reason:"unproved-field"});
  });
});

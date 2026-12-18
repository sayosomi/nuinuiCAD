import { describe, expect, it } from "vitest";
import { emptyDocument } from "./dslDocumentTestUtils";
import { compileCanonicalText, regenerateCanonicalFromModel } from "../document/canonicalDocument";
import { traceSelectedNumericMeasurementNames } from "../geometry/numericExpressions";
import { proveSelectedLegacyPointCoordinate } from "./dslSelectedLegacyNumericProvenance";
import {
  isCurrentSelectedLegacyNumericInspectionSelector, queryDslSelectedLegacyNumericEvaluationResult, readDslSelectedLegacyNumericInspectionRow,
  type SelectedLegacyNumericInspectionResult
} from "./dslEvaluationResultQuery";

const compile = (source: string) => {
  const result = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, {
    stagedRootScalarReferenceRoles: true
  });
  expect(result.status).not.toBe("fatal");
  const doc = result.doc;
  const point = doc.document!.elements.find(element => element.name === "P")!;
  const snapshot = {
    normalizedSource: doc.spans.sourceMap.source,
    sourceRevision: doc.spans.sourceMap.sourceRevision
  };
  return { doc, point, snapshot };
};

describe("#2152 selected legacy normalization proof", () => {
  it("projects a real generated legacy measurement and keeps distinct repeated operators", () => {
    const { doc, point, snapshot } = compile([
      "nui 1",
      "// 縫い代🧵",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 0, y: 3)",
      "const offset: number = -12",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: distance(A, B) + offset + i, /* 縫🧵 */ y: i - offset)",
      "}"
    ].join("\r\n"));
    const x = proveSelectedLegacyPointCoordinate(doc, snapshot, point.id, "x")!;
    const y = proveSelectedLegacyPointCoordinate(doc, snapshot, point.id, "y")!;
    expect(x.authored).toBe("distance(A, B) + offset + i");
    expect(snapshot.normalizedSource.slice(x.sourceSpan.from, x.sourceSpan.to)).toBe(x.authored);
    expect(y.authored).toBe("i - offset");
    expect(y.sourceSpan.from).toBeGreaterThan(x.sourceSpan.to);
    const a = doc.document!.elements.find(element => element.name === "A")!.id;
    const b = doc.document!.elements.find(element => element.name === "B")!.id;
    const measurement = `distance(${a}, ${b})`;
    expect(x.normalized).toBe(`${measurement} + offset + i`);
    expect(x.project({ start: 15, end: 16 })).toEqual({ start: measurement.length + 1, end: measurement.length + 2 });
    expect(x.project({ start: 24, end: 25 })).toEqual({ start: measurement.length + 10, end: measurement.length + 11 });
    expect(x.project({ start: 0, end: 23 })).toEqual({ start: 0, end: measurement.length + 9 });
    expect(y.project({ start: 2, end: 3 })).toEqual({ start: 2, end: 3 });

    expect(proveSelectedLegacyPointCoordinate(doc, { ...snapshot, sourceRevision: snapshot.sourceRevision + 1 }, point.id, "x")).toBeNull();
    expect(proveSelectedLegacyPointCoordinate(doc, { ...snapshot, normalizedSource: snapshot.normalizedSource + "\n" }, point.id, "x")).toBeNull();
    expect(proveSelectedLegacyPointCoordinate(doc, snapshot, "different-owner", "x")).toBeNull();
  });

  it("keeps identical ordinary axes distinct and refuses a typed carrier", () => {
    const plain = compile("nui 1\npoint P = coordinate(x: 2 + 3, y: 2 + 3)");
    const x = proveSelectedLegacyPointCoordinate(plain.doc, plain.snapshot, plain.point.id, "x")!;
    const y = proveSelectedLegacyPointCoordinate(plain.doc, plain.snapshot, plain.point.id, "y")!;
    expect(x.normalized).toBe(y.normalized);
    expect(x.sourceSpan.from).not.toBe(y.sourceSpan.from);
    const typed = compile("nui 1\nconst n: number = 2\npoint P = coordinate(x: n + 3, y: n + 3)");
    expect(proveSelectedLegacyPointCoordinate(typed.doc, typed.snapshot, typed.point.id, "x")).toBeNull();
  });

  it("rejects intersecting, reordered, wrong matched occurrence and unproven output", () => {
    const a = { start: 9, end: 11, token: "AA", elementId: "p1" };
    const b = { start: 13, end: 14, token: "B", elementId: "p2" };
    const source = "distance(AA, B) + 3";
    const output = "distance(p1, p2) + 3";
    expect(traceSelectedNumericMeasurementNames(source, output, [a, b])?.project({ start: 10, end: 11 })).toBeNull();
    expect(traceSelectedNumericMeasurementNames(source, output, [b, a])).toBeNull();
    expect(traceSelectedNumericMeasurementNames(source, output, [a, { ...b, start: 10, end: 11, token: "A" }])).toBeNull();
    expect(traceSelectedNumericMeasurementNames(source, output, [a])).toBeNull();
    expect(traceSelectedNumericMeasurementNames("distance(B, B)", "distance(B, p2)", [{ ...b, start: 12, end: 13 }])).toBeNull();
  });
});

it("addresses a single authored legacy operator and reads only the exact consumed child", () => {
  const row = "point P = coordinate(x: 2 + 3 + 4, y: 2 + 3 + 4)";
  const { doc, point } = compile("nui 1\r\n// 縫い代🧵\r\n" + row);
  const x = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: row.indexOf("+") })!;
  const y = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: row.lastIndexOf("+") })!;
  expect(x.selector).toEqual({
    ownerKind: "drawableLegacyNumeric", mode: "ordinary", elementId: point.id, parameterKey: "x",
    rootSpan: { start: 0, end: 9 }, targetSpan: { start: 2, end: 3 }, targetPath: []
  });
  expect(y.selector).toMatchObject({ parameterKey: "y", targetSpan: { start: 6, end: 7 } });
  const observed = {
    selector: x.selector, status: "ok", ownerRoot: { kind: "number", value: 9 },
    nodes: [{ path: [], span: { start: 0, end: 5 }, value: { kind: "number", value: 5 } }]
  } satisfies SelectedLegacyNumericInspectionResult;
  const result = readDslSelectedLegacyNumericInspectionRow(doc, x, observed);
  expect(result).toMatchObject({ expression: "2 + 3", value: { kind: "number", value: 5 } });
  expect(readDslSelectedLegacyNumericInspectionRow(doc, y, observed)).toBeNull();
  expect(readDslSelectedLegacyNumericInspectionRow(doc, x, { ...observed, selector: { ...x.selector, mode: "ordered" } })).toBeNull();
  expect(readDslSelectedLegacyNumericInspectionRow(doc, x, { ...observed, nodes: [
    { ...observed.nodes[0]!, span: { start: 2, end: 3 } }
  ] })).toBeNull();
  expect(readDslSelectedLegacyNumericInspectionRow(doc, x, { ...observed, nodes: [
    { ...observed.nodes[0]!, span: { start: 0, end: 10 } }
  ] })).toBeNull();
  expect(readDslSelectedLegacyNumericInspectionRow(doc, x, { ...observed, ownerRoot: { kind: "number", value: NaN } })).toBeNull();
  expect(readDslSelectedLegacyNumericInspectionRow(doc, {
    ...x, source: { ...x.source, sourceRevision: x.source.sourceRevision + 1 }
  }, observed)).toBeNull();
});

it("does not authorize an existing typed or literal operand through the legacy query", () => {
  const row = "point P = coordinate(x: n + 3, y: 2)";
  const { doc } = compile("nui 1\nconst n: number = 2\n" + row);
  expect(queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: row.indexOf("+") })).toBeNull();
  expect(queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: row.lastIndexOf("2") })).toBeNull();
});

it("#2152 leaves the lower source proof intact but refuses to dispatch for an unselected runtime occurrence", () => {
  const row = "  point P = coordinate(x: offset + i, y: 0)";
  const { doc, snapshot, point } = compile([
    "nui 1", "const offset: number = 8", "for i in range(min: 0, max: 1, step: 1) {", row, "}"
  ].join("\n"));
  const proof = proveSelectedLegacyPointCoordinate(doc, snapshot, point.id, "x");
  expect(proof?.normalized).toBe("offset + i");
  expect(queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 3, character: row.indexOf("+") })).toBeNull();
  expect(isCurrentSelectedLegacyNumericInspectionSelector(doc, {
    ownerKind: "drawableLegacyNumeric", mode: "ordinary", elementId: point.id, parameterKey: "x",
    rootSpan: { start: 0, end: 10 }, targetSpan: { start: 7, end: 8 }, targetPath: []
  })).toBe(false);
});

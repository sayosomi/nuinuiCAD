import { expect, it } from "vitest";
import {
  emptyDocument, readSelectedLegacyCoordinateArithmeticExcerpt, selectLegacyCoordinateArithmeticTarget, type ScalarEvaluation
} from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { buildNumericBindingRuntimeEntries, materializeNumericBindingElement, materializeSelectedLegacyNumericBindingElement } from "./numericBindingRuntime";
import { evaluateNumericValue } from "./numericExpressionsRuntime";
import { forGroupGeneratedElementId } from "./forGroupExpansion";
import type { ComputedGeometry } from "../types/geometry";

it("#2152 projects each actual generated sidecar splice into the same runtime parser", () => {
  const source = [
    "nui 1",
    "// 縫い代🧵",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 0, y: 3)",
    "const offset: number = -12",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  point P = coordinate(x: distance(A, B) + offset + i, /* 縫🧵 */ y: i - offset)",
    "}"
  ].join("\r\n");
  const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, {
    stagedRootScalarReferenceRoles: true
  });
  if (compiled.status === "fatal") throw Error("fixture must compile");
  const doc = compiled.doc;
  const elements = doc.document.elements;
  const point = elements.find(element => element.name === "P")!;
  if (point.type !== "freePoint") throw Error("fixture point must be a coordinate");
  const group = elements.find(element => element.type === "forGroup")!;
  const snapshot = { normalizedSource: doc.spans.sourceMap.source, sourceRevision: doc.spans.sourceMap.sourceRevision };
  const a = elements.find(element => element.name === "A")!.id;
  const b = elements.find(element => element.name === "B")!.id;
  const computedGeometry = new Map<string, ComputedGeometry>([
    [a, { kind: "point", elementId: a, name: "A", x: 0, y: 0 }],
    [b, { kind: "point", elementId: b, name: "B", x: 0, y: 3 }]
  ]);
  const normalizedMeasurement = `distance(${a}, ${b})`;
  const entries = buildNumericBindingRuntimeEntries({
    numericBindings: doc.numericBindings!,
    elementIdByStatementIndex: doc.statementMap.elementIdByStatementIndex
  }, elements).filter(entry => entry.elementId === point.id);
  const xEntry = entries.find(entry => entry.parameterKey === "x")!;
  expect(xEntry.typedExpression).toBeUndefined();
  const first = snapshot.normalizedSource.indexOf("+ offset");
  const second = snapshot.normalizedSource.indexOf("+ i");
  const y = snapshot.normalizedSource.indexOf("- offset");
  expect(selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "y", first)).toBeNull();
  expect(selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "x", first + 1)).toBeNull();
  expect(selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "x", snapshot.normalizedSource.indexOf("-12"))).toBeNull();
  const firstTarget = selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "x", first)!;
  const secondTarget = selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "x", second)!;
  const yTarget = selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "y", y)!;

  for (const iteration of [0, 1]) {
    const clone = { ...point, id: forGroupGeneratedElementId({
      forGroupId: group.id, templateElementId: point.id, iterationIndex: iteration
    }) };
    const resolve = (bindingId: string): ScalarEvaluation => {
      const ref = xEntry.references.find(reference => reference.bindingId === bindingId);
      if (!ref) throw Error("only the two actual wire binding IDs are allowed");
      return { status: "ok", type: { kind: "number" }, value: { kind: "number", value: ref.name === "offset" ? -12 : iteration } };
    };
    const materialize = (target: typeof firstTarget, overrides: { runtimeElementId?: string; sourceRevision?: number } = {}) =>
      materializeSelectedLegacyNumericBindingElement(
        { target, sourceRevision: snapshot.sourceRevision, runtimeElementId: clone.id, ...overrides },
        clone, entries, resolve, undefined, undefined, undefined, undefined, undefined, point
      );

    for (const [target, expectedOffset, expected, expectedExcerpt] of [
      [firstTarget, normalizedMeasurement.length + 1, -9, "distance(A, B) + offset"],
      [secondTarget, normalizedMeasurement.length + 7, -9 + iteration, "distance(A, B) + offset + i"],
      [yTarget, 2, iteration + 12, "i - offset"]
    ] as const) {
      const result = materialize(target);
      if (!result.ok || result.element.type !== "freePoint") throw Error("materialization failed");
      const projected = result.legacyArithmeticOperator!;
      expect(projected.runtimeElementId).toBe(clone.id);
      expect(projected.key).toBe(target.key);
      expect(projected.operatorSpan).toEqual({ start: expectedOffset, end: expectedOffset + 1 });
      if (target.key !== "x" && target.key !== "y") throw Error("not a free point axis");
      const parsed = evaluateNumericValue({
        value: result.element[target.key], computedGeometry, elementsById: new Map(),
        selectedArithmeticOperator: projected.operatorSpan
      });
      expect(parsed.arithmeticReduction?.value).toBe(expected);
      expect(parsed.value).toBe(target.key === "x" ? -9 + iteration : iteration + 12);
      const consumed = parsed.arithmeticReduction!.span;
      const normalized = projected.projectConsumedToNormalized(consumed)!;
      const excerpt = readSelectedLegacyCoordinateArithmeticExcerpt(doc, snapshot, target, normalized)!;
      expect(excerpt.expression).toBe(expectedExcerpt);
      expect(snapshot.normalizedSource.slice(excerpt.sourceSpan.from, excerpt.sourceSpan.to)).toBe(expectedExcerpt);
      expect(readSelectedLegacyCoordinateArithmeticExcerpt(doc, snapshot, { ...target, key: target.key === "x" ? "y" : "x" }, normalized)).toBeNull();
      expect(readSelectedLegacyCoordinateArithmeticExcerpt(doc, {
        ...snapshot, sourceRevision: snapshot.sourceRevision + 1
      }, target, normalized)).toBeNull();
      if (target.key === "x") {
        // The first normalized geometry ID begins at 9; its interior cannot
        // map back to even a partial authored A operand.
        expect(readSelectedLegacyCoordinateArithmeticExcerpt(doc, snapshot, target, { ...normalized, start: 10 })).toBeNull();
      } else {
        // End in the middle of the inserted -12, after the real authored minus.
        expect(projected.projectConsumedToNormalized({ ...consumed, end: consumed.end - 1 })).toBeNull();
      }
    }

    for (const rejected of [
      materialize(firstTarget, { runtimeElementId: "wrong-frame" }),
      materialize(firstTarget, { sourceRevision: snapshot.sourceRevision + 1 }),
      materialize({ ...firstTarget, expression: firstTarget.expression + " " }),
      materialize({ ...firstTarget, elementId: a }),
      materialize({ ...firstTarget, operatorSpan: { start: normalizedMeasurement.length + 3, end: normalizedMeasurement.length + 4 } })
    ]) {
      expect(rejected.ok && rejected.legacyArithmeticOperator).toBeUndefined();
    }
    const untouched = materializeNumericBindingElement(clone, entries, resolve);
    expect(untouched).not.toHaveProperty("legacyArithmeticOperator");
  }
});

it("#2152 declines an inspection if a later sidecar on the same element fails", () => {
  const compiled = compileCanonicalText(
    regenerateCanonicalFromModel(emptyDocument(), 1),
    "nui 1\nconst offset: number = -12\nfor i in range(min: 0, max: 1, step: 1) {\n  point P = coordinate(x: offset + i, y: i - offset)\n}",
    { stagedRootScalarReferenceRoles: true }
  );
  if (compiled.status === "fatal") throw Error("fixture must compile");
  const doc = compiled.doc;
  const point = doc.document.elements.find(element => element.name === "P")!;
  const snapshot = { normalizedSource: doc.spans.sourceMap.source, sourceRevision: doc.spans.sourceMap.sourceRevision };
  const target = selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "x", snapshot.normalizedSource.indexOf("+ i"))!;
  const entries = buildNumericBindingRuntimeEntries({
    numericBindings: doc.numericBindings!,
    elementIdByStatementIndex: doc.statementMap.elementIdByStatementIndex
  }, doc.document.elements).filter(entry => entry.elementId === point.id);
  const x = entries.find(entry => entry.parameterKey === "x")!;
  const y = entries.find(entry => entry.parameterKey === "y")!;
  const malformedY = { ...y, references: [{ ...y.references[0]!, expressionEnd: 0 }, ...y.references.slice(1)] };
  let lookups = 0;
  const rejected = materializeSelectedLegacyNumericBindingElement(
    { target, sourceRevision: snapshot.sourceRevision, runtimeElementId: point.id },
    point, [x, malformedY],
    () => { lookups++; return { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } }; },
    undefined, undefined, undefined, undefined, undefined, point
  );
  expect(lookups).toBeGreaterThan(x.references.length);
  expect(rejected.ok).toBe(false);
  expect(rejected).not.toHaveProperty("legacyArithmeticOperator");

  const yTarget = selectLegacyCoordinateArithmeticTarget(doc, snapshot, point.id, "y", snapshot.normalizedSource.indexOf("- offset"))!;
  const success = (id: string): ScalarEvaluation => ({ status: "ok", type: { kind: "number" },
    value: { kind: "number", value: id === y.references[0]!.bindingId ? 2 : -12 } });
  for (const { input, selection, recoverable, expectedCalls, errorCount } of [
    { input: [x, y], selection: yTarget, recoverable: true,
      expectedCalls: [x.references[1]!.bindingId, y.references[1]!.bindingId, y.references[0]!.bindingId], errorCount: 1 },
    { input: [x, y], selection: target, recoverable: true,
      expectedCalls: [x.references[1]!.bindingId, y.references[1]!.bindingId, y.references[0]!.bindingId], errorCount: 1 },
    { input: [{ ...x, references: [{ ...x.references[1]!, expressionEnd: 0 }] }, y], selection: yTarget,
      recoverable: false, expectedCalls: [x.references[1]!.bindingId], errorCount: 1 },
    { input: [x, malformedY], selection: yTarget, recoverable: true,
      expectedCalls: [x.references[1]!.bindingId, y.references[1]!.bindingId, y.references[0]!.bindingId], errorCount: 2 },
    { input: [x, x, y], selection: target, recoverable: false,
      expectedCalls: [...x.references].reverse().map(ref => ref.bindingId), errorCount: 1 }
  ]) {
    const control = (selected: boolean) => {
      const calls: string[] = [];
      const resolver = (id: string): ScalarEvaluation => {
        calls.push(id);
        return recoverable && calls.length === 1
          ? { status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value: true } }
          : success(id);
      };
      const result = selected ? materializeSelectedLegacyNumericBindingElement(
        { target: selection, sourceRevision: snapshot.sourceRevision, runtimeElementId: point.id }, point, input, resolver
      ) : materializeNumericBindingElement(point, input, resolver);
      return { calls, result };
    };
    const ordinary = control(false);
    expect(ordinary.calls).toEqual(expectedCalls);
    expect(ordinary.result.ok).toBe(false);
    if (!ordinary.result.ok) expect(ordinary.result.errors).toHaveLength(errorCount);
    expect(control(true)).toEqual(ordinary);
  }
});

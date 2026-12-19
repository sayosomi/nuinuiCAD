import { describe, expect, it } from "vitest";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { currentImmutableRevealLine, immutableRevealLineBounds } from "./canvasImmutableLineReveal";

describe("immutable line Reveal", () => {
  const occurrence = { sourceStatementId: "source-statement", instancePath: ["own"] };
  const other = { ...occurrence, instancePath: ["other"] };
  const key = geometryValueOccurrenceKey(occurrence);
  const value = { kind: "line", start: { x: 4, y: -5 }, end: { x: -8, y: 6 }, length: 16.28,
    startAngleDeg: null, endAngleDeg: null, startTangentAngleDeg: null, endTangentAngleDeg: null } as const;
  const base = emptyEvaluationResult([]);

  it("uses only the current finite line and normalizes its endpoint bounds", () => {
    const evaluation = { ...base, computedGeometryValues: new Map([[key, { occurrence, value }]]) };
    expect(currentImmutableRevealLine(evaluation, occurrence)).toBe(value);
    expect(immutableRevealLineBounds(value)).toEqual({ minX: -8, minY: -5, maxX: 4, maxY: 6 });
  });

  it("rejects missing values, mismatched occurrences, errors and non-finite geometry", () => {
    expect(currentImmutableRevealLine(base, occurrence)).toBeNull();
    expect(currentImmutableRevealLine({ ...base,
      computedGeometryValues: new Map([[geometryValueOccurrenceKey(other), { occurrence: other, value }]])
    }, occurrence)).toBeNull();
    expect(currentImmutableRevealLine({ ...base,
      computedGeometryValues: new Map([[key, { occurrence: other, value }]])
    }, occurrence)).toBeNull();
    expect(currentImmutableRevealLine({ ...base,
      computedGeometryValues: new Map([[key, { occurrence, value }]]),
      geometryValueErrors: [{ occurrence, message: "invalid line" }]
    }, occurrence)).toBeNull();
    expect(currentImmutableRevealLine({ ...base,
      computedGeometryValues: new Map([[key, { occurrence, value: { ...value, end: { x: Infinity, y: 4 } } }]])
    }, occurrence)).toBeNull();
  });
});

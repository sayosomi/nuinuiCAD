import { describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { forGroupGeneratedElementId } from "../src/geometry/forGroupExpansion";
import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import {
  evaluateWithRustFixture,
  fixtureFromSource,
  normalizeParityPayload,
  optionsFor
} from "./evaluationParitySupport";

const evaluateWithProvidedRust = (repoRoot: string, fixture: Parameters<typeof evaluateWithRustFixture>[1]) => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath" as never) as unknown;
  if (typeof prebuiltBinaryPath !== "string" || prebuiltBinaryPath.trim().length === 0) {
    throw new Error("rustFixtureParityBinaryPath was not provided as a non-empty path");
  }
  return evaluateWithRustFixture(repoRoot, fixture, { prebuiltBinaryPath });
};

describe("SAY-128 record scalar mixed numeric fallback parity", () => {
  it.each([true, undefined] as const)("materializes record fields before statement-for iteration in TS and Rust (authored: %s)", (authored) => {
    const fixture = fixtureFromSource([
      "nui 1",
      "record Config(amount: number)",
      "const config: Config = Config(amount: 12)",
      "const offset: number = 2",
      "for i in range(min: 0, max: 1, step: 1) {",
      "  point P = coordinate(x: config.amount + offset + i, y: 0)",
      "}"
    ].join("\n"), authored);
    const compiled = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

    const pointStatementIndex = compiled.statements.findIndex((statement) => statement.name === "P");
    const numeric = compiled.numericBindings?.get(propertyBindingOccurrenceKey(pointStatementIndex, "x"));
    const amount = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === "config.amount")!;
    const offset = compiled.bindingAnalysis!.catalog.bindings.find((binding) => binding.name === "offset")!;
    const iteration = compiled.bindingAnalysis!.catalog.bindings.find((binding) =>
      binding.kind === "iteration" && binding.name === "i"
    )!;

    const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
    if (authored) {
      const pointId = compiled.statementMap.elementIdByStatementIndex.get(pointStatementIndex);
      expect(pointId).toBeDefined();
      const materialized = compiled.materializedNumericBindings?.find((entry) =>
        entry.elementId === pointId && entry.binding.parameterKey === "x"
      );
      const reference = (name: string, bindingId: string) => ({ kind: "reference", name, bindingId, type: { kind: "number" } });
      expect(materialized?.binding).toMatchObject({
        expression: "config.amount + offset + i",
        typedExpression: {
          kind: "binary", operator: "+",
          left: {
            kind: "binary", operator: "+",
            left: reference("config.amount", amount.id),
            right: reference("offset", offset.id)
          },
          right: reference("i", iteration.id)
        }
      });
      const wire = input.scalarExpressionPayload?.numericBindings.filter((entry) =>
        entry.elementId === pointId && entry.parameterKey === "x"
      );
      expect(wire).toHaveLength(1);
      expect(wire?.[0]?.typedExpression).toEqual(materialized!.binding.typedExpression);
      expect(wire?.[0]?.references.map((reference) => [reference.name, reference.bindingId])).toEqual([
        ["offset", offset.id], ["i", iteration.id]
      ]);
    } else {
      expect(numeric?.typedExpression).toBeUndefined();
      expect(numeric?.references.map((reference) => [reference.name, reference.bindingId])).toEqual([
        ["config.amount", amount.id],
        ["offset", offset.id],
        ["i", iteration.id]
      ]);
      expect(numeric?.references[0].physicalNameSpan).toBeNull();
      expect(numeric?.references[1].physicalNameSpan).not.toBeNull();

      const payloadBinding = input.scalarExpressionPayload?.numericBindings.find((entry) =>
        entry.parameterKey === "x" && entry.references.some((reference) => reference.name === "config.amount")
      );
      expect(payloadBinding?.typedExpression).toBeUndefined();
      expect(payloadBinding?.references.map((reference) => reference.name)).toEqual(["config.amount", "offset", "i"]);

    }

    const tsPayload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
    const rustPayload = evaluateWithProvidedRust(process.cwd(), fixture);
    expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));

    const loop = fixture.elements.find((element) => element.type === "forGroup")!;
    const point = fixture.elements.find((element) => element.name === "P")!;
    const first = forGroupGeneratedElementId({
      forGroupId: loop.id,
      templateElementId: point.id,
      iterationIndex: 0
    });
    const second = forGroupGeneratedElementId({
      forGroupId: loop.id,
      templateElementId: point.id,
      iterationIndex: 1
    });
    for (const payload of [tsPayload, rustPayload]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(first)).toMatchObject({ kind: "point", x: 14, y: 0 });
      expect(result.computedGeometry.get(second)).toMatchObject({ kind: "point", x: 15, y: 0 });
    }
  }, 30_000);
});

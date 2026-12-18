import { expect, inject, it } from "vitest";
import { queryDslSelectedLegacyNumericEvaluationResult, readDslSelectedLegacyNumericInspectionRow } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

it("#2152 consumes actual legacy numeric leaves and groups with one evaluation", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const line = "point P = coordinate(x: (2 + 3) * 4, y: 20)";
    const fixture = fixtureFromSource("nui 1\n" + line, true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    expect(options.numericBindingEntries ?? []).toEqual([]);
    const baseline = evaluateElementsReferencePayload(fixture.elements, options);
    for (const [marker, excerpt, value] of [["2", "2", 2], ["3", "3", 3], ["4", "4", 4], ["(2", "(2 + 3)", 5]] as const) {
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character: line.indexOf(marker) })!;
      expect.soft(target, marker).not.toBeNull();
      if (!target) continue;
      const selected = { ...options, inspectionSelector: target.selector };
      const ts = evaluateElementsReferencePayload(fixture.elements, selected);
      const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, selected));
      const { inspectionResult, ...unchanged } = ts;
      expect(unchanged).toEqual(baseline);
      expect(native.inspectionResult).toEqual(inspectionResult);
      expect(native.inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 20 } });
      expect(readDslSelectedLegacyNumericInspectionRow(doc, target, native.inspectionResult))
        .toMatchObject({ expression: excerpt, value: { kind: "number", value } });
    }
    const failingLine = "point P = coordinate(x: (2 + 3) * 4, y: 1 / 0)";
    const failing = fixtureFromSource("nui 1\n" + failingLine, true);
    const target = queryDslSelectedLegacyNumericEvaluationResult(failing.compiled!.doc, {
      line: 1, character: failingLine.indexOf("(2")
    })!;
    const failedOpts = { ...optionsFor(failing), inspectionSelector: target.selector };
    expect(evaluateElementsReferencePayload(failing.elements, failedOpts).inspectionResult)
      .toMatchObject({ status: "unavailable" });
    expect((await rust.evaluateInput(buildRustEvaluationInput(failing.elements, failedOpts))).inspectionResult)
      .toMatchObject({ status: "unavailable" });
  } finally { await rust.dispose(); }
});

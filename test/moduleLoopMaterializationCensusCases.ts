import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { queryDslLocalModuleRangeConstInstances } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { localLoopInspectionSelectorFor } from "../src/scalars/localLoopInspectionCapture";
import { parseModuleLoopInspectionBatchSelector } from "../src/scalars/localLoopInspectionPayload";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

// Imported by the immutable Rust stdio integration suite.
it("#2468 C-01 admits the complete authored Module loop census, not independently canonical substitutions or omissions", async () => {
  const module = (name: string, min: number) => [
    `module ${name}(tag: number) {`,
    `  for i in range(min: ${min}, max: ${min + 1}, step: 1) {`,
    "    const selected: number = i + tag",
    "    point P = coordinate(x: selected, y: tag)",
    "  }",
    "}"
  ];
  const fixture = fixtureFromSource([
    "nui 1", ...module("First", 5), ...module("Other", 8),
    "instance A = First(tag: 10)", "instance B = First(tag: 20)",
    "instance C = Other(tag: 30)", "instance D = Other(tag: 40)"
  ].join("\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const select = (line: number) => {
    const owners = queryDslLocalModuleRangeConstInstances(doc, {line, character: 12});
    expect(owners).toHaveLength(2);
    const selector = parseModuleLoopInspectionBatchSelector({
      kind: "module-instances", instances: owners?.map(localLoopInspectionSelectorFor)
    });
    if (!selector) throw new Error("Missing canonical Module selection");
    return selector;
  };
  const first = select(3);
  const other = select(9);
  const options = optionsFor(fixture);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    const ordinaryWire = buildRustEvaluationInput(fixture.elements, options);
    expect(ordinaryWire.moduleMaterialization).toBeDefined();
    expect(ordinaryWire.moduleMaterialization).not.toHaveProperty("loopInspectionCensus");
    const ordinary = await rust.evaluateInput(ordinaryWire);
    expect(ordinary.errors).toEqual([]);
    const ordinaryTs = evaluateElementsReferencePayload(fixture.elements, options);
    const makeOptions = (selector: typeof first) => ({...options, moduleLoopInspectionBatchSelector: selector});
    const wire = buildRustEvaluationInput(fixture.elements, makeOptions(first));
    expect(wire.inspectionSelector).toEqual({mode: "moduleLoopBatch", selector: first});
    expect(wire.moduleMaterialization?.loopInspectionCensus?.instances).toHaveLength(4);
    for (const [selector, expected] of [[first, [[15, 16], [25, 26]]], [other, [[38, 39], [48, 49]]]] as const) {
      const selectedOptions = makeOptions(selector);
      const {moduleLoopInspectionBatchResult: captured, ...geometry} = await rust.evaluate(fixture.elements, selectedOptions);
      expect(geometry).toEqual(ordinary);
      expect(captured?.results.map(result => result.rows.map(row => row.value.value))).toEqual(expected);
      expect(captured).toEqual(evaluateElementsReferencePayload(fixture.elements, selectedOptions).moduleLoopInspectionBatchResult);
    }
    for (const instances of [[first.instances[0]!, other.instances[0]!], [first.instances[0]!], other.instances]) {
      const selector = {...first, instances};
      expect(parseModuleLoopInspectionBatchSelector(selector)).not.toBeNull();
      if (instances !== other.instances) {
        expect(evaluateElementsReferencePayload(fixture.elements, makeOptions(selector))).toEqual(ordinaryTs);
      }
      // Hold the authentic transport census fixed and bypass the TS builder.
      const result = await rust.evaluateInput({...wire, inspectionSelector: {mode: "moduleLoopBatch", selector}});
      expect(result).not.toHaveProperty("moduleLoopInspectionBatchResult");
      expect(result).toEqual(ordinary);
    }
  } finally {
    await rust.dispose();
  }
});

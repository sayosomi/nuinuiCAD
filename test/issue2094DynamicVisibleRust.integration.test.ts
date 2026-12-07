import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { effectiveVisibleElementIds } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { canvasPresentationEligibleElementIds, effectiveCanvasVisibleElementIds } from "../src/geometry/canvasDrawingBounds";
import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

it.each([
  ["literal true", "true", true, false],
  ["literal false", "false", false, false],
  ["constant true", "TestVisible", true, true],
  ["constant false", "TestHidden", false, true],
  ["comparison", "1 == 1", true, true],
] as const)("traces %s across production Rust and Canvas", async (_key, value, visible, dynamic) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "layer guide",
    "const TestVisible: boolean = true",
    "const TestHidden: boolean = false",
    `line TestMark in guide = segment(start: (0, -40), end: (20, -40), visible: ${value})`,
    "line Use = segment(start: TestMark.start, end: (5, 5))",
  ].join("\n"));
  const compiled = fixture.compiled!;
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const elements = fixture.elements;
  const id = elements.find(element => element.name === "TestMark")!.id;
  const options = optionsFor(fixture);
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) {
    throw new Error("The selected suite requires its immutable prebuilt evaluation_stdio");
  }
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const wire = await rust.evaluate(elements, options);
    const ts = evaluateElementsReferencePayload(elements, options);
    const evaluation = evaluationPayloadToResult(wire);
    const layer = projectCanvasLayerPresentation({ compiledDocument: compiled.doc, elements, evaluation });
    const layerOff = projectCanvasLayerPresentation({
      compiledDocument: compiled.doc, elements, evaluation,
      hiddenLayerIds: new Set([layer.layers.find(layer => layer.name === "guide")!.id])
    });
    const arg = { elements, evaluation, showCanvasPoints: true, canvasLayerPresentation: layer };
    const measured = {
      id, authored: effectiveVisibleElementIds(elements).has(id),
      bindings: options.propertyBindingEntries ?? options.controlBooleanEntries, geometry: evaluation.computedGeometry.get(id)?.kind,
      enabled: wire.effectiveEnabledElementIds.includes(id), rust: wire.effectiveVisibleElementIds.includes(id),
      ts: ts.effectiveVisibleElementIds.includes(id), decoded: evaluation.effectiveVisibleElementIds!.has(id),
      canvas: effectiveCanvasVisibleElementIds(arg).has(id), drawable: canvasPresentationEligibleElementIds(arg).has(id),
      layerOff: effectiveCanvasVisibleElementIds({ ...arg, canvasLayerPresentation: layerOff }).has(id)
    };
    expect(evaluation.errors).toEqual([]);
    const dependent = elements.find(element => element.name === "Use")!;
    expect(evaluation.computedGeometry.get(dependent.id)).toMatchObject({ kind: "line", start: { x: 0, y: -40 } });
    expect(Boolean(measured.bindings?.some(binding => binding.elementId === id))).toBe(dynamic);
    expect(measured).toMatchObject({ authored: !dynamic && visible, geometry: "line", enabled: true, rust: visible, ts: visible, decoded: visible, layerOff: false });
    expect(measured.canvas, "first Canvas projection").toBe(visible);
    expect(measured.drawable, "current drawable eligibility").toBe(visible);
  } finally {
    rust.dispose();
  }
}, 30_000);

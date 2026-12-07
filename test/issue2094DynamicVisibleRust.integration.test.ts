import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, effectiveVisibleElementIds } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { canvasPresentationEligibleElementIds, currentCanvasFitDrawingBounds, effectiveCanvasVisibleElementIds } from "../src/geometry/canvasDrawingBounds";
import { buildOutputPlan } from "../src/output/outputCore";
import { projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { createRustStdioParityClient, fixtureFromSource, isRustEligibleFixture, optionsFor } from "./evaluationParitySupport";

const exactRust = () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) {
    throw new Error("The selected suite requires its immutable prebuilt evaluation_stdio");
  }
  return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
};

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
  const rust = exactRust();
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

it.each(["local", "imported"] as const)("keeps ordered %s Module gates, ancestors, and Style independent", async (kind) => {
  const moduleLines = [
    "module Pattern(flag: boolean, height: number) {",
    "  const Local: boolean = flag",
    "  style Hidden {", "    visible: false,", "  }",
    "  line Mark = segment(start: (0, height), end: (20, height), visible: Local and (height == 10))",
    "  line Styled[Hidden] = segment(start: (0, height), end: (20, height), visible: flag)",
    "  line Constant = segment(start: (2, height), end: (18, height), visible: 1 == 1)",
    "}",
  ];
  const callee = kind === "local" ? "Pattern" : "lib::Pattern";
  const instances = [
    `instance On = ${callee}(flag: true, height: 10)`,
    `instance Off = ${callee}(flag: false, height: 20)`,
    `instance AncestorHidden(visible: false) = ${callee}(flag: true, height: 30)`,
    "line Disabled = segment(start: (0, 40), end: (20, 40), enabled: false, visible: true)",
  ];
  let compiled;
  if (kind === "local") {
    compiled = fixtureFromSource(["nui 1", ...moduleLines, ...instances].join("\n")).compiled!.doc;
  } else {
    const root = {
      kind: "root-current" as const,
      documentId: documentIdFromHost("2094-root"),
      normalizedSource: ["nui 1", 'import "./pattern.nui" as lib', ...instances].join("\n"),
      sourceRevision: 1
    };
    const snapshot = {
      kind: "dependency-saved" as const,
      documentId: documentIdFromHost("2094-library"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:2094-pattern-v1"),
      normalizedSource: ["nui 1", `export ${moduleLines[0]}`, ...moduleLines.slice(1)].join("\n")
    };
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: {
        async loadSavedDependency(importer, path) {
          return importer === root.documentId && path === "./pattern.nui"
            ? { status: "loaded", snapshot }
            : { status: "failed", reason: "missing" };
        }
      },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const rootNode = graph.nodes.get(root.documentId)!;
    compiled = compileDslDocument(root.normalizedSource, {
      preparsed: rootNode.artifact.parsed,
      sourceRevision: root.sourceRevision,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
  }
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("missing current compiled document");
  const { elements, evaluationLimitIndex } = compiled.document;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex });
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(options.propertyBindingEntries?.filter(entry => entry.parameterKey === "visible")).toHaveLength(9);
  expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  const rust = exactRust();
  try {
    const wire = await rust.evaluate(elements, options);
    const reference = evaluateElementsReferencePayload(elements, options);
    for (const payload of [wire, reference]) {
      const evaluation = evaluationPayloadToResult(payload);
      expect(evaluation.errors).toEqual([]);
      const arg = { elements, evaluation, showCanvasPoints: true };
      const geometryAt = (ids: Iterable<string>) => Array.from(ids, id => evaluation.computedGeometry.get(id))
        .filter(value => value?.kind === "line")
        .map(value => `${value.name}:${value.start.y}`)
        .sort();
      expect(geometryAt(evaluation.computedGeometry.keys())).toEqual([
        "Constant:10", "Constant:20", "Constant:30", "Mark:10", "Mark:20", "Mark:30",
        "Styled:10", "Styled:20", "Styled:30"
      ]);
      expect(geometryAt(payload.effectiveVisibleElementIds)).toEqual(["Constant:10", "Constant:20", "Mark:10"]);
      expect(geometryAt(canvasPresentationEligibleElementIds(arg))).toEqual(["Constant:10", "Constant:20", "Mark:10"]);
      expect(currentCanvasFitDrawingBounds(arg)).toEqual({ minX: 0, minY: 10, maxX: 20, maxY: 20 });
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it.each(["true", "Show"] as const)("projects generated %s visibility without selecting the template", async (selector) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const Show: boolean = true",
    "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
    `  line Mark = segment(start: (0, i), end: (20, i), visible: ${selector})`,
    "}",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const rust = exactRust();
  try {
    const evaluation = evaluationPayloadToResult(await rust.evaluate(elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    const rows = evaluation.forGroupGeneratedRows;
    expect(rows).toHaveLength(2);
    const input = { elements, evaluation, showCanvasPoints: true };
    const visible = effectiveCanvasVisibleElementIds(input);
    const actual = rows.map(row => {
      const geometry = evaluation.computedGeometry.get(row.generatedElementId);
      if (geometry?.kind !== "line") throw new Error("expected generated line geometry");
      return [geometry.start.y, visible.has(row.generatedElementId)];
    });
    expect(actual).toEqual([[0, true], [1, true]]);
    expect(canvasPresentationEligibleElementIds(input)).toEqual(new Set());
    expect(currentCanvasFitDrawingBounds(input)).toEqual({ minX: 0, minY: 0, maxX: 20, maxY: 1 });
  } finally {
    rust.dispose();
  }
}, 30_000);

it("keeps evaluated SVG visibility independent of the transient Canvas Layer selection", async () => {
  const fixture = fixtureFromSource([
    "nui 1", "const Show: boolean = true", "layer guide",
    "group G {",
    "  line Shown in guide = segment(start: (0, 0), end: (20, 0), visible: Show)",
    "  line Hidden in guide = segment(start: (0, 10), end: (20, 10), visible: not Show)",
    "}",
    "layout L {", "  place G(at: (0, 0))", "}",
    "svg S(layout: L, layers: [guide], margin: 3)",
  ].join("\n"));
  const compiledDocument = fixture.compiled!.doc;
  expect(compiledDocument.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const rust = exactRust();
  try {
    const evaluation = evaluationPayloadToResult(await rust.evaluate(elements, optionsFor(fixture)));
    expect(evaluation.errors).toEqual([]);
    const active = projectCanvasLayerPresentation({ compiledDocument, elements, evaluation });
    const canvasLayerPresentation = projectCanvasLayerPresentation({
      compiledDocument, elements, evaluation,
      hiddenLayerIds: new Set([active.layers.find(layer => layer.name === "guide")!.id])
    });
    expect(canvasPresentationEligibleElementIds({
      elements, evaluation, canvasLayerPresentation, showCanvasPoints: true
    })).toEqual(new Set());
    const plan = buildOutputPlan({
      compiledDocument, output: compiledDocument.document.svgOutputs[0]!, evaluation
    });
    expect(plan.drawables.map(drawable => drawable.name)).toEqual(["Shown"]);
  } finally {
    rust.dispose();
  }
}, 30_000);

it.each([
  ["dynamic true", "flag", "true", true, true, false],
  ["dynamic false", "flag", "true", false, false, false],
  ["showGenerated false", "flag", "false", true, false, false],
  ["literal hidden", "false", "true", true, false, false],
  ["nested loops", "flag", "true", true, true, true],
] as const)("uses the resolved ordered ancestor gate for generated draws: %s", async (_label, gate, show, flag, expectedVisible, nested) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "module Pattern(flag: boolean) {",
    "  style Hidden {", "    visible: false,", "  }",
    `  group Outer (visible: ${gate}) {`,
    ...(nested ? ["    for outer in range(min: 0, max: 0, step: 1, showGenerated: true) {"] : []),
    `    for i in range(min: 0, max: 1, step: 1, showGenerated: ${show}) {`,
    "    line Mark = segment(start: (0, i), end: (20, i))",
    "    line Styled[Hidden] = segment(start: (0, i + 10), end: (20, i + 10))",
    "    line Literal = segment(start: (0, i + 20), end: (20, i + 20), visible: false)",
    "    }",
    ...(nested ? ["    }"] : []),
    "  }",
    "}",
    `instance Draw = Pattern(flag: ${flag})`,
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  const rust = exactRust();
  try {
    const rustPayload = await rust.evaluate(elements, options);
    const referencePayload = evaluateElementsReferencePayload(elements, options);
    for (const [engine, payload] of [["Rust", rustPayload], ["TypeScript", referencePayload]] as const) {
      const evaluation = evaluationPayloadToResult(payload);
      expect(evaluation.errors, engine).toEqual([]);
      expect(evaluation.forGroupGeneratedRows, engine).toHaveLength(6);
      const rows = evaluation.forGroupGeneratedRows.map(row => {
        const geometry = evaluation.computedGeometry.get(row.generatedElementId);
        if (geometry?.kind !== "line") throw new Error(`${engine} missing geometry for ${row.elementName}`);
        return { id: row.generatedElementId, y: geometry.start.y };
      }).sort((a, b) => a.y - b.y);
      expect(rows.map(row => row.y), engine).toEqual([0, 1, 10, 11, 20, 21]);
      const expected = expectedVisible ? rows.slice(0, 2).map(row => row.id) : [];
      const input = { elements, evaluation, showCanvasPoints: true };
      expect.soft(rows.filter(row => payload.effectiveVisibleElementIds.includes(row.id)).map(row => row.id), engine).toEqual(expected);
      const canvas = effectiveCanvasVisibleElementIds(input);
      expect.soft(rows.filter(row => canvas.has(row.id)).map(row => row.id), engine).toEqual(expected);
      expect(canvasPresentationEligibleElementIds(input), engine).toEqual(new Set());
      expect.soft(currentCanvasFitDrawingBounds(input), engine).toEqual(expectedVisible
        ? { minX: 0, minY: 0, maxX: 20, maxY: 1 }
        : null);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

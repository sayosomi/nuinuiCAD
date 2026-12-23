import { isAbsolute } from "node:path";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, effectiveVisibleElementIds } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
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
    "line Use = segment(start: TestMark#start, end: (5, 5))",
  ].join("\n"), true);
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
      bindings: options.propertyBindingEntries, geometry: evaluation.computedGeometry.get(id)?.kind,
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
    "for i in range(min: 0, max: 1, step: 1) {",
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
  ["literal drawable false", "flag", "false", true, false, false],
  ["literal hidden", "false", "true", true, false, false],
  ["nested loops", "flag", "true", true, true, true],
] as const)("uses the resolved ordered ancestor gate for generated draws: %s", async (_label, gate, show, flag, expectedVisible, nested) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "module Pattern(flag: boolean) {",
    "  style Hidden {", "    visible: false,", "  }",
    `  group Outer (visible: ${gate}) {`,
    ...(nested ? ["    for outer in range(min: 0, max: 0, step: 1) {"] : []),
    `    for i in range(min: 0, max: 1, step: 1) {`,
    `    line Mark = segment(start: (0, i), end: (20, i), visible: ${show})`,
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


const catalogId2177 = (fixture: ReturnType<typeof fixtureFromSource>, name: string) => {
  const rows = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.filter(binding => binding.name === name);
  expect(rows).toHaveLength(1);
  return rows[0]!.id;
};
const reference2177 = (bindingId: string) => ({ kind: "reference", bindingId, type: { kind: "boolean" } });

it("#2177 admits an ordered authored point with a true bound enabled gate before visibility", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1",
    "}",
    "const on: boolean = true",
    "const off: boolean = false",
    "point P = coordinate(x: 5, y: 7, enabled: on, visible: off)",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const { elements } = fixture;
  const p = elements.find(element => element.name === "P")!;
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  const input = buildRustEvaluationInput(elements, options);
  expect(input.bindingVersions?.versions.length).toBeGreaterThan(0);
  expect(input.inspectionSelector).toBeUndefined();
  for (const entries of [options.propertyBindingEntries, input.propertyBindings]) {
    const own = entries?.filter(entry => entry.elementId === p.id);
    expect(own).toHaveLength(2);
    expect(own).toEqual(expect.arrayContaining([
      expect.objectContaining({ parameterKey: "enabled", bindingId: catalogId2177(fixture, "on"), expectedType: { kind: "boolean" } }),
      expect.objectContaining({ parameterKey: "visible", bindingId: catalogId2177(fixture, "off"), expectedType: { kind: "boolean" } })
    ]));
  }
  const rust = exactRust();
  try {
    const ts = evaluateElementsReferencePayload(elements, options);
    const wire = await rust.evaluateInput(input);
    for (const [name, payload] of [["TS", ts], ["Rust", wire]] as const) {
      for (const [binding, kind, value] of [["total", "number", 1], ["on", "boolean", true], ["off", "boolean", false]] as const) {
        expect(payload.computedScalarBindings?.find(item => item.bindingId === catalogId2177(fixture, binding))?.evaluation, name)
          .toMatchObject({ status: "ok", value: { kind, value } });
      }
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, name).toEqual([]);
      expect(result.computedGeometry.get(p.id), name).toMatchObject({ kind: "point", x: 5, y: 7 });
      expect(payload.effectiveEnabledElementIds.includes(p.id), name).toBe(true);
      expect(payload.effectiveVisibleElementIds.includes(p.id), name).toBe(false);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

const orderedEnabledPrefix = [
  "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
  "  next total = total + 1",
  "}",
];
const enabledDeclarations = ["const on: boolean = true", "const off: boolean = false"];

it.each([
  ["enabled only", true, "enabled: on", true, true, "direct"],
  ["disabled with visible true", true, "enabled: off, visible: on", false, false, "direct"],
  ["ordered literal true", true, "enabled: true", true, true, null],
  ["ordered literal false", true, "enabled: false", false, false, null],
  ["visible-only bound", true, "visible: off", true, false, null],
  ["visible-only comparison", true, "visible: 1 == 1", true, true, null],
  ["ordinary true hidden", false, "enabled: on, visible: off", true, false, "direct"],
  ["ordinary false visible", false, "enabled: off, visible: on", false, false, "direct"],
  ["typed true", true, "enabled: on == true", true, true, "expression"],
  ["typed false", true, "enabled: on == false", false, false, "expression"],
  ["logical true", true, "enabled: (on and not off)", true, true, "expression"],
  ["logical false", true, "enabled: (off and not on)", false, false, "expression"],
] as const)("#2177 %s has independent geometry and activity oracles", async (_label, ordered, gates, enabled, visible, carrier) => {
  const fixture = fixtureFromSource([
    "nui 1", ...(ordered ? orderedEnabledPrefix : []), ...enabledDeclarations,
    `point P = coordinate(x: 5, y: 7, ${gates})`,
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const id = elements.find(element => element.name === "P")!.id;
  const options = optionsFor(fixture);
  const wire = buildRustEvaluationInput(elements, options);
  expect(Boolean(wire.bindingVersions)).toBe(ordered);
  if (!ordered) expect(wire.scalarProgram).toBeDefined();
  expect(wire.inspectionSelector).toBeUndefined();
  for (const entries of [options.propertyBindingEntries, wire.propertyBindings]) {
    const enabledEntries = entries?.filter(entry => entry.elementId === id && entry.parameterKey === "enabled") ?? [];
    expect(enabledEntries).toHaveLength(carrier === null ? 0 : 1);
    const entry = enabledEntries[0];
    if (carrier === "direct") {
      const name = gates.startsWith("enabled: on") ? "on" : "off";
      expect(entry).toMatchObject({ bindingId: catalogId2177(fixture, name), expectedType: { kind: "boolean" } });
      expect(entry?.expression).toBeUndefined();
    } else if (carrier === "expression") {
      const logical = _label.startsWith("logical");
      const left = reference2177(catalogId2177(fixture, _label === "logical false" ? "off" : "on"));
      const expression = entry?.expression;
      const core = expression?.kind === "group" ? expression.expression : expression;
      const right = logical
        ? { kind: "unary", operator: "!", operand: reference2177(catalogId2177(fixture, _label === "logical false" ? "on" : "off")) }
        : { kind: "booleanLiteral", value: _label === "typed true" };
      expect(core).toMatchObject({ kind: "binary", operator: logical ? "&&" : "==", left, right, type: { kind: "boolean" } });
    }
  }
  const rust = exactRust();
  try {
    const results = [["TS", evaluateElementsReferencePayload(elements, options)], ["Rust", await rust.evaluateInput(wire)]] as const;
    for (const [engine, payload] of results) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, engine).toEqual([]);
      if (enabled) expect(result.computedGeometry.get(id), engine).toMatchObject({ kind: "point", x: 5, y: 7 });
      else expect(result.computedGeometry.has(id)).toBe(false);
      expect(payload.effectiveEnabledElementIds.includes(id)).toBe(enabled);
      expect(payload.effectiveVisibleElementIds.includes(id)).toBe(visible);
      expect(payload.effectiveDrawingModifierResolutions?.find(entry => entry.elementId === id)?.resolution.visible.value, engine).toBe(visible);
      if (ordered) {
        const total = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === "total")!;
        expect(payload.computedScalarBindings?.find(binding => binding.bindingId === total.id)?.evaluation, engine)
          .toMatchObject({ status: "ok", value: { kind: "number", value: 1 } });
      }
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it("#2177 does not make an enabled hidden point unavailable to a dependent", async () => {
  const fixture = fixtureFromSource([
    "nui 1", ...orderedEnabledPrefix, ...enabledDeclarations,
    "point P = coordinate(x: 5, y: 7, enabled: on, visible: off)",
    "line Use = segment(start: P, end: (10, 7))",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  const p = fixture.elements.find(element => element.name === "P")!.id;
  const use = fixture.elements.find(element => element.name === "Use")!.id;
  const rust = exactRust();
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)]) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(use)).toMatchObject({ kind: "line", start: { x: 5, y: 7 }, end: { x: 10, y: 7 } });
      expect(payload.effectiveEnabledElementIds).toContain(p);
      expect(payload.effectiveVisibleElementIds).not.toContain(p);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it.each([[false, true], [true, false]] as const)("#2177 ordered carry uses its current version (%s → %s)", async (initial, next) => {
  const fixture = fixtureFromSource([
    "nui 1",
    `for i in range(min: 0, max: 0, step: 1) carry gate: boolean = ${initial} {`,
    `  next gate = ${next}`,
    "}",
    ...enabledDeclarations,
    "point P = coordinate(x: 5, y: 7, enabled: gate)",
    "point OrdinaryOn = coordinate(x: 8, y: 9, enabled: on)",
    "point OrdinaryOff = coordinate(x: 10, y: 11, enabled: off)",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const { elements } = fixture;
  const idFor = (name: string) => elements.find(element => element.name === name)!.id;
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  const wire = buildRustEvaluationInput(elements, options);
  expect(wire.bindingVersions?.versions.length).toBeGreaterThan(0);
  expect(wire.inspectionSelector).toBeUndefined();
  for (const entries of [options.propertyBindingEntries, wire.propertyBindings]) {
    for (const [point, binding] of [["P", "gate"], ["OrdinaryOn", "on"], ["OrdinaryOff", "off"]] as const) {
      expect(entries?.filter(entry => entry.elementId === idFor(point) && entry.parameterKey === "enabled")).toEqual([
        expect.objectContaining({ bindingId: catalogId2177(fixture, binding), expectedType: { kind: "boolean" } })
      ]);
    }
  }
  const rust = exactRust();
  try {
    for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, options)], ["Rust", await rust.evaluateInput(wire)]] as const) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, engine).toEqual([]);
      for (const [binding, expected] of [["gate", next], ["on", true], ["off", false]] as const) {
        expect(payload.computedScalarBindings?.find(entry => entry.bindingId === catalogId2177(fixture, binding))?.evaluation, engine)
          .toMatchObject({ status: "ok", value: { kind: "boolean", value: expected } });
      }
      for (const [name, enabled, x, y] of [["P", next, 5, 7], ["OrdinaryOn", true, 8, 9], ["OrdinaryOff", false, 10, 11]] as const) {
        const id = idFor(name);
        if (enabled) expect(result.computedGeometry.get(id), engine).toMatchObject({ kind: "point", x, y });
        else expect(result.computedGeometry.has(id), engine).toBe(false);
        expect(payload.effectiveEnabledElementIds.includes(id), engine).toBe(enabled);
        expect(payload.effectiveVisibleElementIds.includes(id), engine).toBe(enabled);
      }
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it("#2177 preserves inherited gates, Style, and evaluation limits", async () => {
  const fixture = fixtureFromSource([
    "nui 1", ...orderedEnabledPrefix, ...enabledDeclarations,
    "style Hidden {", "  visible: false,", "}",
    "group Shown (enabled: true) {",
    "  point P = coordinate(x: 5, y: 7, enabled: on)",
    "}",
    "group HiddenParent (enabled: true, visible: false) {",
    "  point Q = coordinate(x: 5, y: 8, enabled: on)",
    "}",
    "group DisabledParent (enabled: false) {",
    "  point R = coordinate(x: 5, y: 9, enabled: on)",
    "}",
    "line Styled[Hidden] = segment(start: (0, 0), end: (10, 0), enabled: on)",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const { elements } = fixture;
  const opts = optionsFor(fixture);
  const idFor = (name: string) => elements.find(element => element.name === name)!.id;
  const rust = exactRust();
  try {
    for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, opts)], ["Rust", await rust.evaluate(elements, opts)]] as const) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, engine).toEqual([]);
      for (const [name, enabled, visible] of [["P", true, true], ["Q", true, false], ["R", false, false], ["Styled", true, false]] as const) {
        const id = idFor(name);
        expect(result.computedGeometry.has(id), engine).toBe(enabled);
        expect(payload.effectiveEnabledElementIds.includes(id), engine).toBe(enabled);
        expect(payload.effectiveVisibleElementIds.includes(id), engine).toBe(visible);
      }
    }
    const limited = { ...opts, evaluationLimitIndex: elements.findIndex(element => element.name === "P") };
    for (const payload of [evaluateElementsReferencePayload(elements, limited), await rust.evaluate(elements, limited)]) {
      const id = idFor("P");
      expect(evaluationPayloadToResult(payload).computedGeometry.has(id)).toBe(false);
      expect(payload.effectiveEnabledElementIds).not.toContain(id);
      expect(payload.effectiveVisibleElementIds).not.toContain(id);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it("#2177 a false gate skips the broken remaining input, and an unavailable gate stays fail-closed", async () => {
  const fixture = fixtureFromSource([
    "nui 1", ...orderedEnabledPrefix, ...enabledDeclarations,
    "const zero: number = 0",
    "const bad: boolean = (1 / zero) > 0",
    "point Skipped = coordinate(x: 1 / zero, y: 7, enabled: off)",
    "point Broken = coordinate(x: 5, y: 7, enabled: bad)",
    "line Dependent = segment(start: Skipped, end: (10, 7))",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const { elements } = fixture;
  const opts = optionsFor(fixture);
  const idFor = (name: string) => elements.find(element => element.name === name)!.id;
  const rust = exactRust();
  try {
    for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, opts)], ["Rust", await rust.evaluate(elements, opts)]] as const) {
      const result = evaluationPayloadToResult(payload);
      for (const name of ["Skipped", "Broken"] as const) {
        const id = idFor(name);
        expect(result.computedGeometry.has(id), engine).toBe(false);
        expect(payload.effectiveEnabledElementIds.includes(id), engine).toBe(false);
        expect(payload.effectiveVisibleElementIds.includes(id), engine).toBe(false);
      }
      expect(result.computedGeometry.has(idFor("Dependent")), engine).toBe(false);
      expect(result.errors.some(error => error.elementId === idFor("Skipped")), engine).toBe(false);
      expect(result.errors.some(error => error.elementId === idFor("Dependent")), engine).toBe(true);
      const entry = opts.propertyBindingEntries!.find(item => item.elementId === idFor("Broken") && item.parameterKey === "enabled")!;
      expect(payload.computedScalarBindings?.find(value => value.bindingId === entry.bindingId)?.evaluation.status, engine).toBe("error");
      expect(result.errors.some(error => error.elementId === idFor("Broken")), engine).toBe(true);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it.each([true, false] as const)("#2177 applies ordered enabled=%s to an ordinary line", async enabled => {
  const fixture = fixtureFromSource([
    "nui 1", ...orderedEnabledPrefix, ...enabledDeclarations,
    `line L = segment(start: (5, 7), end: (10, 7), enabled: ${enabled ? "on" : "off"})`,
  ].join("\n"));
  const compiled = fixture.compiled!;
  expect(compiled.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const id = elements.find(element => element.name === "L")!.id;
  const options = optionsFor(fixture);
  const wire = buildRustEvaluationInput(elements, options);
  expect(wire.bindingVersions?.versions.length).toBeGreaterThan(0);
  expect(wire.inspectionSelector).toBeUndefined();
  const gate = compiled.doc.bindingAnalysis!.catalog.bindings.find(binding => binding.name === (enabled ? "on" : "off"))!;
  expect(options.propertyBindingEntries?.filter(entry => entry.elementId === id)).toEqual([
    expect.objectContaining({ parameterKey: "enabled", bindingId: gate.id })
  ]);
  const rust = exactRust();
  try {
    for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, options)], ["Rust", await rust.evaluateInput(wire)]] as const) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors, engine).toEqual([]);
      if (enabled) expect(result.computedGeometry.get(id), engine).toMatchObject({
        kind: "line", start: { x: 5, y: 7 }, end: { x: 10, y: 7 }
      });
      else expect(result.computedGeometry.has(id), engine).toBe(false);
      expect(payload.effectiveEnabledElementIds.includes(id), engine).toBe(enabled);
      expect(payload.effectiveVisibleElementIds.includes(id), engine).toBe(enabled);
      expect(payload.effectiveDrawingModifierResolutions?.find(entry => entry.elementId === id)?.resolution.visible.value, engine).toBe(enabled);
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

it("#2177 applies a gate only once its consumer is within the evaluation limit", async () => {
  const fixture = fixtureFromSource([
    "nui 1", ...orderedEnabledPrefix, ...enabledDeclarations,
    "const zero: number = 0",
    "const bad: boolean = (1 / zero) > 0",
    "point P = coordinate(x: 5, y: 7, enabled: on)",
    "point Broken = coordinate(x: 8, y: 9, enabled: bad)",
    "point Tail = coordinate(x: 10, y: 11)",
  ].join("\n"));
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  expect(isRustEligibleFixture(fixture)).toBe(true);
  const { elements } = fixture;
  const pointIndex = elements.findIndex(element => element.name === "P");
  const brokenIndex = elements.findIndex(element => element.name === "Broken");
  const pointId = elements[pointIndex]!.id;
  const brokenId = elements[brokenIndex]!.id;
  expect(brokenIndex).toBe(pointIndex + 1);
  const rust = exactRust();
  try {
    for (const [limit, includesPoint, reachesFailure] of [
      [pointIndex, false, false],
      [brokenIndex, true, false],
      [brokenIndex + 1, true, true]
    ] as const) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
      const wire = buildRustEvaluationInput(elements, options);
      expect(wire.inspectionSelector).toBeUndefined();
      expect(wire.propertyBindings?.find(entry => entry.elementId === brokenId && entry.parameterKey === "enabled"))
        .toMatchObject({ bindingId: catalogId2177(fixture, "bad"), expectedType: { kind: "boolean" } });
      for (const [engine, payload] of [["TS", evaluateElementsReferencePayload(elements, options)], ["Rust", await rust.evaluateInput(wire)]] as const) {
        const result = evaluationPayloadToResult(payload);
        if (includesPoint) expect(result.computedGeometry.get(pointId), engine).toMatchObject({ kind: "point", x: 5, y: 7 });
        else expect(result.computedGeometry.has(pointId), engine).toBe(false);
        expect(payload.effectiveEnabledElementIds.includes(pointId), engine).toBe(includesPoint);
        expect(payload.effectiveVisibleElementIds.includes(pointId), engine).toBe(includesPoint);
        expect(result.computedGeometry.has(brokenId), engine).toBe(false);
        expect(payload.effectiveEnabledElementIds.includes(brokenId), engine).toBe(false);
        expect(payload.effectiveVisibleElementIds.includes(brokenId), engine).toBe(false);
        expect(result.errors.filter(error => error.elementId === brokenId), engine).toHaveLength(reachesFailure ? 1 : 0);
        if (reachesFailure) {
          expect(payload.computedScalarBindings?.find(item => item.bindingId === catalogId2177(fixture, "bad"))?.evaluation.status, engine).toBe("error");
        }
      }
    }
  } finally {
    rust.dispose();
  }
}, 30_000);

// Each pair differs only by the designated DSL gate. These are current
// behavior observations, not a proposed automatic migration.
it.each([
  {name:"direct visible",before:"line Mark in ink = segment(start:(1,2), end:(4,2), visible:false)",after:"line Mark in ink = segment(start:(1,2), end:(4,2))",enabled:true,visible:false,canvas:false,printed:false,x:1},
  {name:"direct enabled",before:"line Mark in ink = segment(start:(1,2), end:(4,2), enabled:false)",after:"line Mark in ink = segment(start:(1,2), end:(4,2))",enabled:false,visible:false,canvas:false,printed:false,x:1},
  {name:"literal true",before:"line Mark in ink = segment(start:(1,2), end:(4,2), visible:true)",after:"line Mark in ink = segment(start:(1,2), end:(4,2))",enabled:true,visible:true,canvas:true,printed:true,x:1},
  {name:"expression uses ordinary identifier",before:"const visible: boolean = false\nline Mark in ink = segment(start:(1,2), end:(4,2), visible:visible)",after:"const visible: boolean = false\nline Mark in ink = segment(start:(1,2), end:(4,2))",enabled:true,visible:false,canvas:false,printed:false,x:1},
  {name:"ancestor visible despite child true",before:"group G(visible:false) {\nline Mark in ink = segment(start:(1,2), end:(4,2), visible:true)\n}",after:"group G {\nline Mark in ink = segment(start:(1,2), end:(4,2), visible:true)\n}",enabled:true,visible:false,canvas:false,printed:false,x:1},
  {name:"ancestor enabled despite child true",before:"group G(enabled:false) {\nline Mark in ink = segment(start:(1,2), end:(4,2), enabled:true)\n}",after:"group G {\nline Mark in ink = segment(start:(1,2), end:(4,2), enabled:true)\n}",enabled:false,visible:false,canvas:false,printed:false,x:1},
  {name:"Style visible",before:"style Hidden {\nwidth:1px,\nvisible:false,\n}\nline Mark[Hidden] in ink = segment(start:(1,2), end:(4,2))",after:"style Hidden {\nwidth:1px,\n}\nline Mark[Hidden] in ink = segment(start:(1,2), end:(4,2))",enabled:true,visible:false,canvas:false,printed:false,x:1},
  {name:"movement recipe enabled",before:"line Mark in ink = segment(start:(1,2), end:(4,2))\nmove Mark(from:(0,0),to:(10,0),enabled:false)",after:"line Mark in ink = segment(start:(1,2), end:(4,2))\nmove Mark(from:(0,0),to:(10,0))",enabled:true,visible:true,canvas:true,printed:true,x:1,afterX:11},
] as const)("#2969 removing $name gate changes only the measured current behavior", async row => {
  const rust=exactRust();
  try {
    for (const [position,body] of [row.before,row.after].entries()) {
      const old=position===0;
      const source=["nui 1","layer ink","group Pattern {",body,"}","layout L {","place Pattern(at:(0,0))","}","svg S(layout:L,layers:[ink],margin:0)","print Page(layout:L,layers:[ink],paper:a4,overlap:10)"].join("\n");
      const fixture=fixtureFromSource(source,true);
      const compiled=fixture.compiled!.doc;
      expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const id=fixture.elements.find(e=>e.name==="Mark")!.id;
      for (const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]) {
        const result=evaluationPayloadToResult(wire);
        expect(result.errors).toEqual([]);
        expect(result.effectiveEnabledElementIds?.has(id)).toBe(old?row.enabled:true);
        expect(result.effectiveVisibleElementIds?.has(id)).toBe(old?row.visible:true);
        if (old&&!row.enabled) expect(result.computedGeometry.has(id)).toBe(false);
        else expect(result.computedGeometry.get(id)).toMatchObject({kind:"line",start:{x:old?row.x:("afterX" in row?row.afterX:row.x),y:2}});
        const presentation=projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation:result});
        const eligible=canvasPresentationEligibleElementIds({elements:fixture.elements,evaluation:result,canvasLayerPresentation:presentation,showCanvasPoints:true});
        expect(eligible.has(id)).toBe(old?row.canvas:true);
        for (const output of [compiled.document.svgOutputs[0]!,compiled.document.printOutputs[0]!]) {
          expect(buildOutputPlan({compiledDocument:compiled,output,evaluation:result}).drawables.map(d=>d.name)).toEqual(old&&!row.printed?[]:["Mark"]);
        }
      }
    }
  } finally {await rust.dispose();}
});

it("#2969 removing Layer visible changes Canvas inclusion, not formal output inclusion", async () => {
  const rust=exactRust();
  try {
    for (const gate of ["(visible:false)",""]) {
      const fixture=fixtureFromSource([
        "nui 1","layer ink"+gate,"group Pattern {","line Mark in ink = segment(start:(1,2),end:(4,2))","}",
        "layout L {","place Pattern(at:(0,0))","}","svg S(layout:L,layers:[ink],margin:0)",
        "print Page(layout:L,layers:[ink],paper:a4,overlap:10)"
      ].join("\n"),true);
      const compiled=fixture.compiled!.doc;
      const id=fixture.elements.find(e=>e.name==="Mark")!.id;
      expect(isRustEligibleFixture(fixture)).toBe(true);
      for(const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const evaluation=evaluationPayloadToResult(wire);
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.computedGeometry.get(id)).toMatchObject({kind:"line",start:{x:1,y:2},end:{x:4,y:2}});
        expect(evaluation.effectiveVisibleElementIds?.has(id)).toBe(true);
        const canvasLayerPresentation=projectCanvasLayerPresentation({compiledDocument:compiled,elements:fixture.elements,evaluation,sourceVisibility:true});
        expect(canvasPresentationEligibleElementIds({elements:fixture.elements,evaluation,canvasLayerPresentation,showCanvasPoints:true}).has(id)).toBe(!gate);
        for(const output of [compiled.document.svgOutputs[0]!,compiled.document.printOutputs[0]!]) {
          expect(buildOutputPlan({compiledDocument:compiled,output,evaluation}).drawables.map(d=>d.name)).toEqual(["Mark"]);
        }
      }
    }
  } finally {await rust.dispose();}
});

it("#2969 removal of enabled can activate a previously unevaluated invalid value", async () => {
  const rust=exactRust();
  try {
    for (const gate of [", enabled:false",""]) {
      const fixture=fixtureFromSource(["nui 1","point Survivor = coordinate(x:2,y:3)",`text Bad = label(anchor:(0,0),text:"bad",size:0${gate})`].join("\n"),true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const id=fixture.elements.find(e=>e.name==="Bad")!.id;
      const survivor=fixture.elements.find(e=>e.name==="Survivor")!.id;
      for (const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]) {
        const result=evaluationPayloadToResult(wire);
        expect(result.computedGeometry.has(survivor)).toBe(true);
        expect(result.computedGeometry.has(id)).toBe(false);
        expect(result.errors.some(e=>e.elementId===id)).toBe(!gate);
        expect(result.effectiveEnabledElementIds?.has(id)).toBe(!gate);
      }
    }
  } finally {await rust.dispose();}
});

it.each(["visible","enabled"] as const)("#2969 hidden vs disabled reference source: %s", async gate => {
  const rust=exactRust();
  try {
    for(const on of [true,false]) {
      const fixture=fixtureFromSource(["nui 1",`point Base = coordinate(x:2,y:3${on?", "+gate+":false":""})`,"point Use = offset(from:Base,dx:2,dy:1)"].join("\n"),true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      const base=fixture.elements.find(e=>e.name==="Base")!.id;
      const use=fixture.elements.find(e=>e.name==="Use")!.id;
      for(const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const result=evaluationPayloadToResult(wire);
        const evaluable=!(on&&gate==="enabled");
        expect(result.computedGeometry.has(base)).toBe(evaluable);
        expect(result.computedGeometry.has(use)).toBe(evaluable);
        if(evaluable) expect(result.computedGeometry.get(use)).toMatchObject({kind:"point",x:4,y:4});
      }
    }
  } finally {await rust.dispose();}
});

it.each(["visible","enabled"] as const)("#2969 removing %s on a Module instance or generated declaration", async gate => {
  const rust=exactRust();
  try {
    for (const target of ["module","extract","copy"] as const) {
      for(const old of [true,false]) {
        const header=old?", "+gate+":false":"";
        const source = target==="module" ? [
          "nui 1","module Piece() {","line Mark = segment(start:(1,2),end:(4,2))","export { Mark }","}",
          `instance I${old?"("+gate+":false)":""} = Piece()`
        ] : [
          "nui 1","line L = segment(start:(1,2),end:(4,2))",
          ...(target==="extract"?[`extract E(source:L, parts:[Mark:start..end]${header})`]:
            [`transformCopy E(startPoint:(0,0),parts:[Mark:L]${header})`])
        ];
        const fixture=fixtureFromSource(source.join("\n"),true);
        expect(isRustEligibleFixture(fixture)).toBe(true);
        const mark=fixture.elements.find(e=>e.name?.split("::").at(-1)==="Mark")!;
        expect(mark).toBeDefined();
        for (const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]) {
          const result=evaluationPayloadToResult(wire);
          expect(result.errors).toEqual([]);
          expect(result.computedGeometry.has(mark.id)).toBe(!(old&&gate==="enabled"));
          expect(result.effectiveVisibleElementIds?.has(mark.id)).toBe(!old);
        }
      }
    }
  } finally {await rust.dispose();}
});

it.each(["visible","enabled"] as const)("#2969 enclosing %s gate affects the concrete iteration/if descendants without changing the if condition", async gate => {
  const rust=exactRust();
  try {
    for(const old of [true,false]) {
      const source=[
        "nui 1",`group Outer${old?"("+gate+":false)":""} {`,
        "for i in range(min:0,max:2,step:1) {","if (i > 0) {","point Mark = coordinate(x:i,y:3)","}","}","}"
      ].join("\n");
      const fixture=fixtureFromSource(source,true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      for(const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const result=evaluationPayloadToResult(wire);
        expect(result.errors).toEqual([]);
        const marks=[...result.computedGeometry.values()].filter(g=>g.kind==="point"&&g.name?.endsWith("Mark"));
        expect(marks.map(g=>[g.x,g.y])).toEqual(old&&gate==="enabled"?[]:[[1,3],[2,3]]);
        const ids = result.forGroupGeneratedRows?.filter(row=>result.computedGeometry.get(row.generatedElementId)?.kind==="point").map(row=>row.generatedElementId) ?? [];
        const visible=effectiveCanvasVisibleElementIds({elements:fixture.elements,evaluation:result,showCanvasPoints:true});
        expect(ids.filter(id=>visible.has(id)).length).toBe(old?0:2);
      }
    }
  } finally {await rust.dispose();}
});

it("#2969 gate removal cannot delete ordinary Module parameters and conditional selection", async () => {
  const rust=exactRust();
  try {
    for(const gate of ["(visible:false)",""]) {
      const source=[
        "nui 1","module M(enabled: boolean, visible: boolean) {",
        "if (enabled) {","point Selected = coordinate(x:1,y:2)","}",
        "if (visible) {","point Other = coordinate(x:3,y:4)","}","}",
        `instance I${gate} = M(enabled:true,visible:false)`
      ].join("\n");
      const fixture=fixtureFromSource(source,true);
      expect(isRustEligibleFixture(fixture)).toBe(true);
      for(const wire of [evaluateElementsReferencePayload(fixture.elements,optionsFor(fixture)),await rust.evaluate(fixture.elements,optionsFor(fixture))]){
        const result=evaluationPayloadToResult(wire);
        expect(result.errors).toEqual([]);
        const selected=fixture.elements.find(e=>e.name==="Selected")!.id;
        const other=fixture.elements.find(e=>e.name==="Other")!.id;
        expect(result.computedGeometry.get(selected)).toMatchObject({kind:"point",x:1,y:2});
        expect(result.computedGeometry.has(other)).toBe(false);
        expect(result.effectiveVisibleElementIds?.has(selected)).toBe(!gate);
      }
    }
  } finally {await rust.dispose();}
});

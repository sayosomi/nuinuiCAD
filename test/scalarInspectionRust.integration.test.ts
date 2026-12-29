import { resolveSourceLexicalDeclaration, materializedRuntimeElementId, sourceNamespaceScopeIdForDeclaration, resolveSourceGeneratedPart, queryDslLocalRangeInspectionSite, queryDslSelectedLegacyNumericEvaluationResult, readDslSelectedLegacyNumericInspectionRow, recordFieldContentsCollectionValueIdFor, recordValueCollectionIdFor, recordScalarBindingIdForPath } from "@nuinuicad/nui-language";
import { localLoopInspectionSelectorFor } from "../src/scalars/localLoopInspectionCapture";
import { compileDslDocument, createModuleRuntimeContext, geometryValueOccurrenceKey, moduleGeometryInterfaceTypeOfElement, physicalSpanForLogicalRange, queryDslDefinition, readDslEvaluationResult, tokenizeScalarExpression, directModuleLineUseStage, ordinaryDirectLineTranslationRecipe, transformationPrefixName, transformationStageKey } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, inject, it, vi } from "vitest";
import { queryDslGraphMaterializedModuleGeometryOperandEvaluationResult, queryDslGraphDrawableEvaluationResult, queryDslGraphImmutablePointEvaluationResult, queryDslGraphOrdinaryPointOperandEvaluationResult, queryDslGraphMaterializedModulePointOperandEvaluationResult, queryDslTransformationNumericEvaluationResult, queryDslDirectConstructionEvaluationResult, queryDslOrdinaryConstructionOperandEvaluationResult, queryDslSegmentPointOperandEvaluationResult, queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslDrawableEvaluationResult, queryDslEvaluationResult, queryDslPointEvaluationResult, queryDslLocalImmutablePointEvaluationResult, queryDslMaterializedGeometryOperandEvaluationResult, queryDslMaterializedPointOperandEvaluationResult, readDslDrawableNumericLiteralInspectionRows, readDslScalarInspectionRows, type ScalarInspectionSelector, type ScalarInspectionResult } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { forGroupGeneratedElementId } from "../src/geometry/forGroupExpansion";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { computedReferencePathValue } from "../src/geometry/numericExpressionsRuntime";
import { runtimeDrawableAtStage } from "../src/geometry/runtimeDrawablePublication";
import { runtimeGeometryStagePublication } from "../src/geometry/runtimeGeometryStagePublication";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { directConstructionEvaluationResultRows, drawableEvaluationResultRows, immutablePointEvaluationResultRows, ordinaryLineOperandEvaluationResultRows, materializedLinearOperandEvaluationResultRows, materializedPointOperandEvaluationResultRows, pointEvaluationResultRows, segmentPointOperandEvaluationResultRows } from "../src/geometry/geometryEvaluationResultPresentation";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";
import "./moduleLoopMaterializationCensusCases";

it("#2152 observes only the requested legacy operation in the real committed coordinate", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const y of ["9 - 2 + 2", "2 / 0"]) {
      const line = `point P = coordinate(x: 2 + 3 + 4, y: ${y})`;
      const fixture = fixtureFromSource("nui 1\n" + line, true);
      const doc = fixture.compiled!.doc;
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input).not.toHaveProperty("inspectionSelector");
      expect(options.numericBindingEntries ?? []).toEqual([]);
      const baseline = await rust.evaluateInput(input);
      expect(baseline).not.toHaveProperty("inspectionResult");
      expect(baseline.errors).toHaveLength(y === "2 / 0" ? 1 : 0);
      const targets = [
        [line.indexOf("+"), "x", "2 + 3", 5],
        [line.indexOf("+", line.indexOf("+") + 1), "x", "2 + 3 + 4", 9],
        ...(y === "2 / 0" ? [] : [[line.indexOf("-"), "y", "9 - 2", 7] as const])
      ] as const;
      for (const [character, slot, expression, value] of targets) {
        const selected = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character });
        if (!selected) throw new Error(`missing exact Source operator: ${slot} at ${character} in ${line}`);
        expect(selected.selector.parameterKey).toBe(slot);
        const requested = { ...options, inspectionSelector: selected.selector };
        const { inspectionResult, ...normal } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, requested));
        expect(normal).toEqual(baseline);
        expect(inspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, requested).inspectionResult);
        const row = readDslSelectedLegacyNumericInspectionRow(doc, selected, inspectionResult);
        if (y === "2 / 0") {
          expect(inspectionResult).toMatchObject({ status: "unavailable" });
          expect(row).toBeNull();
        } else {
          expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 9 } });
          expect(row).toMatchObject({ expression, value: { kind: "number", value } });
        }
      }
    }
  } finally {
    await rust.dispose();
  }
});

it("#2152 both runtime parsers stop observing above 20,000 actual tokens without changing geometry", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const [addends, unary, status] of [[9_900, "+", "ok"], [9_901, "", "unavailable"]] as const) {
      // Parenthesize 100 shallow sums so the authored scalar frontend can
      // compile this large legacy coordinate without a deep left spine.
      const expression = unary + Array.from({ length: 100 }, (_, index) =>
        `(${Array.from({ length: 99 + (index === 0 ? addends - 9_900 : 0) }, () => "1").join(" + ")})`).join(" + ");
      const line = `point P = coordinate(x: ${expression}, y: 1)`;
      const fixture = fixtureFromSource("nui 1\n" + line, true);
      const doc = fixture.compiled!.doc;
      const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 1, character: line.indexOf(" + ") + 1 });
      expect(target?.selector).toMatchObject({ ownerKind: "drawableLegacyNumeric", parameterKey: "x" });
      const opts = optionsFor(fixture);
      expect(opts.numericBindingEntries ?? []).toEqual([]);
      const ordinaryTS = evaluateElementsReferencePayload(fixture.elements, opts);
      const ordinaryRust = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts));
      for (const ordinary of [ordinaryTS, ordinaryRust]) {
        expect(ordinary.errors).toEqual([]);
        expect(evaluationPayloadToResult(ordinary).computedGeometry.get(fixture.elements[0]!.id))
          .toMatchObject({ kind: "point", x: addends, y: 1 });
      }
      const requested = { ...opts, inspectionSelector: target!.selector };
      const { inspectionResult: ts, ...selectedTS } = evaluateElementsReferencePayload(fixture.elements, requested);
      const { inspectionResult: native, ...selectedRust } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, requested));
      expect(selectedTS).toEqual(ordinaryTS);
      expect(selectedRust).toEqual(ordinaryRust);
      expect(native).toMatchObject({ status });
      expect(ts).toEqual(native);
      if (status === "ok") expect(readDslSelectedLegacyNumericInspectionRow(doc, target!, native))
        .toMatchObject({ expression: "1 + 1", value: { kind: "number", value: 2 } });
    }
  } finally { await rust.dispose(); }
});

it("#2152 keeps equal-valued generated frames distinct before a selected legacy observation", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  const source = [
    "nui 1", "// 縫い代🧵",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 0, y: 3)",
    "const offset: number = -12",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  point P = coordinate(x: distance(A, B) + offset + i, y: i - offset)",
    "  point Q = coordinate(x: distance(A, B) + offset + i, y: i - offset)",
    "}"
  ].join("\r\n");
  try {
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    const templates = fixture.elements.filter(element => element.name === "P" || element.name === "Q");
    expect(templates).toHaveLength(2);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    for (const template of templates) {
      const entry = wire.scalarExpressionPayload?.numericBindings?.find(binding =>
        binding.elementId === template.id && binding.parameterKey === "x");
      expect(entry?.references).toHaveLength(2);
      expect(entry).not.toHaveProperty("typedExpression");
    }
    for (const payload of [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(wire)
    ]) {
      expect(payload.errors).toEqual([]);
      expect(payload).not.toHaveProperty("inspectionResult");
      const result = evaluationPayloadToResult(payload);
      const all = new Set<string>();
      for (const template of templates) {
        const rows = result.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1]]);
        for (const row of rows) all.add(row.generatedElementId);
        expect(rows.map(row => result.computedGeometry.get(row.generatedElementId))).toEqual([
          expect.objectContaining({ kind: "point", x: -9, y: 12 }),
          expect.objectContaining({ kind: "point", x: -8, y: 13 })
        ]);
      }
      expect(all.size).toBe(4);
    }
  } finally {
    await rust.dispose();
  }
});

it("#2152 observes the exact legacy segment endpoint and axis only after line commit", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const operand of ["2 + 3 + 4", "2 / 0"]) {
      const axes = ["2 + 3 + 4", "6 - 1 + 4", "1 + 6 + 2", operand];
      const segment = `line P = segment(start: (${axes[0]}, ${axes[1]}), end: (${axes[2]}, ${axes[3]}))`;
      const fixture = fixtureFromSource("nui 1\n" + segment, true);
      const options = optionsFor(fixture);
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(baseline.errors).toHaveLength(operand === "2 / 0" ? 1 : 0);
      expect(options.numericBindingEntries ?? []).toEqual([]);
      for (const [i, slot, excerpt, value] of [
        [0, "startPoint:x", "2 + 3", 5], [1, "startPoint:y", "6 - 1", 5],
        [2, "endPoint:x", "1 + 6", 7], [3, "endPoint:y", "2 + 3", 5]
      ] as const) {
        if (i === 3 && operand === "2 / 0") continue;
        const expression = axes[i]!;
        const expressionOffset = i === 3 ? segment.lastIndexOf(expression) : segment.indexOf(expression);
        const selected = queryDslSelectedLegacyNumericEvaluationResult(fixture.compiled!.doc, {
          line: 1, character: expressionOffset + expression.search(/[+-]/)
        });
        if (!selected) throw new Error(`missing exact named coordinate ${slot}`);
        expect(selected.selector.parameterKey).toBe(slot);
        const requested = { ...options, inspectionSelector: selected.selector };
        const { inspectionResult, ...normal } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, requested));
        expect(normal).toEqual(baseline);
        expect(inspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, requested).inspectionResult);
        const row = readDslSelectedLegacyNumericInspectionRow(fixture.compiled!.doc, selected, inspectionResult);
        if (operand === "2 / 0") {
          expect(inspectionResult).toMatchObject({ status: "unavailable" });
          expect(row).toBeNull();
        } else {
          expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 9 } });
          expect(row).toMatchObject({ expression: excerpt, value: { kind: "number", value } });
        }
      }
    }
  } finally {
    await rust.dispose();
  }
});

it("#2152 keeps polyline vertex identity across a zero-length edge and a late failed vertex", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const lastY of ["10 + 6", "2 / 0"]) {
      const line = `line P = polyline(points: [(2 + 3 + 4, 9), (4 + 3 + 2, 9), (12, ${lastY})])`;
      const fixture = fixtureFromSource("nui 1\n" + line, true);
      const options = optionsFor(fixture);
      expect(options.numericBindingEntries ?? []).toEqual([]);
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      const broken = lastY === "2 / 0";
      expect(baseline.errors).toHaveLength(broken ? 1 : 0);
      for (const [operand, slot, excerpt, root, value] of [
        ["2 + 3 + 4", "points:0:x", "2 + 3", 9, 5],
        ["4 + 3 + 2", "points:1:x", "4 + 3", 9, 7],
        ["10 + 6", "points:2:y", "10 + 6", 16, 16]
      ] as const) {
        if (broken && slot === "points:2:y") continue;
        const selected = queryDslSelectedLegacyNumericEvaluationResult(fixture.compiled!.doc, {
          line: 1, character: line.indexOf(operand) + operand.indexOf("+")
        });
        if (!selected) throw new Error(`missing exact polyline vertex ${slot}`);
        expect(selected.selector.parameterKey).toBe(slot);
        const requested = { ...options, inspectionSelector: selected.selector };
        const { inspectionResult, ...normal } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, requested));
        expect(normal).toEqual(baseline);
        expect(inspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, requested).inspectionResult);
        const row = readDslSelectedLegacyNumericInspectionRow(fixture.compiled!.doc, selected, inspectionResult);
        if (broken) {
          expect(inspectionResult).toMatchObject({ status: "unavailable" });
          expect(row).toBeNull();
        } else {
          expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: root } });
          expect(row).toMatchObject({ expression: excerpt, value: { kind: "number", value } });
        }
      }
    }
  } finally {
    await rust.dispose();
  }
});

it("#2152 observes consumed compound leaves and groups at their real canonical slot", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  const expr = "(2 + 3) * 4";
  const reversed = "(3 + 2) * 4";
  const knot = (x: string, outgoing: string) => `knot(point: (${x}, ${expr}), angle: ${expr}, incoming: ${expr}, outgoing: ${outgoing})`;
  const bezier = "curve P = bezier(start: (0, 0), end: (25, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8, intermediates: [";
  const cases = [
    { source: (bad: boolean) => `line P = segment(start: (${expr}, ${expr}), end: (${expr}, ${bad ? "1 / 0" : expr}))`,
      keys: ["startPoint:x", "startPoint:y", "endPoint:x", "endPoint:y"] },
    { source: (bad: boolean) => `line P = polyline(points: [(${expr}, ${expr}), (${expr}, ${expr}), (12, ${bad ? "1 / 0" : "15"})])`,
      keys: ["points:0:x", "points:0:y", "points:1:x", "points:1:y"] },
    { source: (bad: boolean) => bezier + knot(expr, expr) + ", " + knot(reversed, bad ? "1 / 0" : expr) + "])",
      keys: ["point:x", "point:y", "handleAngleDeg", "incomingHandleLength", "outgoingHandleLength"] }
  ];
  try {
    for (const { source, keys } of cases) for (const bad of [false, true]) {
      const clause = source(bad);
      const fixture = fixtureFromSource("nui 1\r\n// 縫い代🧵\r\n" + clause, true);
      const doc = fixture.compiled!.doc;
      const options = optionsFor(fixture);
      expect(options.numericBindingEntries ?? []).toEqual([]);
      const wire = buildRustEvaluationInput(fixture.elements, options);
      const baseline = await rust.evaluateInput(wire);
      expect(baseline).not.toHaveProperty("inspectionResult");
      expect(baseline.errors).toHaveLength(bad ? 1 : 0);
      const isKnot = fixture.elements[0]?.type === "bezierCurve";
      const knotId = isKnot ? fixture.elements[0].intermediatePoints[0]!.id : undefined;
      let at = 0;
      for (const field of bad ? keys.slice(0, 1) : keys) {
        at = clause.indexOf(expr, at);
        expect(at).toBeGreaterThanOrEqual(0);
        for (const [offset, authored, value] of [[0, "(2 + 3)", 5], [1, "2", 2], [5, "3", 3], [10, "4", 4]] as const) {
          const target = queryDslSelectedLegacyNumericEvaluationResult(doc, { line: 2, character: at + offset });
          if (!target) throw new Error(`missing compound consumed Source target ${field} ${authored}`);
          expect(target.selector).toMatchObject({ consumedOperand: true,
            parameterKey: knotId ? `intermediate:${knotId}:${field}` : field });
          const requested = { ...options, inspectionSelector: target.selector };
          const { inspectionResult, ...normal } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, requested));
          expect(normal).toEqual(baseline);
          expect(inspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, requested).inspectionResult);
          if (bad) {
            expect(inspectionResult).toMatchObject({ status: "unavailable" });
            expect(readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult)).toBeNull();
          } else {
            expect(inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 20 },
              nodes: [{ path: [], span: target.selector.targetSpan, value: { kind: "number", value } }] });
            const row = readDslSelectedLegacyNumericInspectionRow(doc, target, inspectionResult);
            expect(row).toMatchObject({ expression: authored, value: { kind: "number", value } });
            expect(doc.spans.sourceMap.source.slice(row!.sourceSpan.from, row!.sourceSpan.to)).toBe(authored);
            // Same expression, same value, and same local interval in another slot are not evidence.
            const other = keys.find(key => key !== field)!;
            const wrong = { ...target.selector, parameterKey: knotId ? `intermediate:${knotId}:${other}` : other };
            expect(readDslSelectedLegacyNumericInspectionRow(doc, target,
              { ...inspectionResult!, selector: wrong } as typeof inspectionResult)).toBeNull();
          }
        }
        at += expr.length;
      }
    }
    const orderedPrefix = ["nui 1", "for i in range(min: 0, max: 0, step: 1) carry n: number = 1 {",
      "  next n = n + 1", "}"];
    for (const { source } of cases) {
      const clause = source(false);
      const fixture = fixtureFromSource([...orderedPrefix, clause].join("\n"), true);
      const options = optionsFor(fixture);
      expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
      const owner = fixture.elements.find(element => element.name === "P")!;
      const sidecar = options.numericBindingEntries?.filter(entry => entry.elementId === owner.id);
      expect(sidecar?.length).toBeGreaterThan(0);
      expect(sidecar?.every(entry => !!entry.typedExpression)).toBe(true);
      expect(queryDslSelectedLegacyNumericEvaluationResult(fixture.compiled!.doc,
        { line: orderedPrefix.length, character: clause.indexOf(expr) })).toBeNull();
    }
    const duplicate = bezier + knot(expr, expr) + ", " + knot(expr, expr) + "])";
    const fixture = fixtureFromSource("nui 1\n" + duplicate, true);
    for (const offset of [0, 1]) expect(queryDslSelectedLegacyNumericEvaluationResult(fixture.compiled!.doc,
      { line: 1, character: duplicate.indexOf(expr) + offset })).toBeNull();
  } finally {
    await rust.dispose();
  }
});

it("#1943 observes the actual Rust move for compound input and a carrier-relative coordinate", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const [clause, token, raw, root, end] of [
      ["move L (from: (0, 0), to: (3, 0), scale: factor + 1)", "factor", 2, 3, [9, 0]],
      ["move L (from: (0, 0), to: (3, 0), scale: factor + 1)", "+", 3, 3, [9, 0]],
      ["move L (from: (0, 0), to: (factor, 10))", "factor", 2, 2, [4, 10]],
      ["move L (from: (0, factor), to: (5, 7))", "factor", 2, 2, [7, 5]],
      ["move L (from: (factor, 0), to: (5, 7))", "factor", 2, 2, [5, 7]],
      ["move L (from: (0, 0), to: (3, factor))", "factor", 2, 2, [5, 2]],
      ["move L (from: (0, 0), to: (1, 0), angleDeg: factor * 45)", "factor", 2, 90, [1, 2]],
      ["move L (from: (0, 0), to: (0, 0), scale: factor - 1)", "-", 1, 1, [2, 0]]
    ] as const) {
      const source = ["nui 1", "const factor: number = 2", "line L = segment(start: (0, 0), end: (2, 0))", clause].join("\n");
      const fixture = fixtureFromSource(source, true);
      const selection = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc,
        { line: 3, character: clause.indexOf(token) });
      if (!selection) throw new Error("missing canonical move selection");
      const { selector } = selection;
      const elements = fixture.elements;
      const options = optionsFor(fixture);
      const normalInput = buildRustEvaluationInput(elements, options);
      expect(normalInput).not.toHaveProperty("inspectionSelector");
      const baseline = await rust.evaluateInput(normalInput);
      expect(baseline.errors).toEqual([]);
      expect(baseline).not.toHaveProperty("inspectionResult");
      const input = buildRustEvaluationInput(elements, { ...options, inspectionSelector: selector });
      expect(input.inspectionSelector).toEqual(selector);
      const evaluated = await rust.evaluateInput(input);
      const ts = evaluateElementsReferencePayload(elements, { ...options, inspectionSelector: selector });
      expect(evaluated.inspectionResult).toEqual(ts.inspectionResult);
      const { inspectionResult, ...other } = evaluated;
      expect(other).toEqual(baseline);
      expect(inspectionResult).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: root },
        nodes: expect.arrayContaining([{ path: [], span: selector.targetSpan, value: { kind: "number", value: raw } }]) });
      const geometry = evaluationPayloadToResult(evaluated).computedGeometry.get(selector.targets[0].ownerId);
      expect(geometry?.kind).toBe("line");
      if (geometry?.kind !== "line") throw new Error("missing concrete line");
      expect(geometry.end.x).toBeCloseTo(end[0], 10);
      expect(geometry.end.y).toBeCloseTo(end[1], 10);
      const wrong = { ...selector, targets: [{ ownerId: "some-other-line", stagePath: [] }] } as const;
      const unavailable = await rust.evaluateInput({ ...input, inspectionSelector: wrong });
      expect(unavailable.inspectionResult).toMatchObject({ selector: wrong, status: "unavailable" });
    }
  } finally {
    await rust.dispose();
  }
});

it("#1943 selects actual extend and mirrorMove input after atomic endpoint or transform success", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const { clause, lineSource, token, raw, values, final } of [
      { clause: "extend L#end (to: (x, y))", lineSource: "line L = segment(start: (0, 0), end: (2, 2))",
        token: "x", raw: 5, values: [5, 5], final: { start: { x: 0, y: 0 }, end: { x: 5, y: 5 } } },
      { clause: "extend L#start (to: (x, y))", lineSource: "line L = segment(start: (0, 0), end: (2, 2))",
        token: "y", raw: -1, values: [-1, -1], final: { start: { x: -1, y: -1 }, end: { x: 2, y: 2 } } },
      { clause: "mirrorMove L (axis1: (y, 0), axis2: (y, 3))", lineSource: "line L = segment(start: (2, 1), end: (4, 1))",
        token: "y", raw: 1, values: [1, 1], final: { start: { x: 0, y: 1 }, end: { x: -2, y: 1 } } }
    ]) {
      const source = ["nui 1", `const x: number = ${values[0]}`, `const y: number = ${values[1]}`, lineSource, clause].join("\n");
      const fixture = fixtureFromSource(source, true);
      const options = optionsFor(fixture);
      const targets = fixture.compiled!.doc.transformationRecipes![0]!.targets;
      const index = clause.lastIndexOf(token);
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(baseline.errors).toEqual([]);
      expect(evaluationPayloadToResult(baseline).computedGeometry.get(targets[0]!.ownerId)).toMatchObject(final);
      const target = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc, { line: 4, character: index });
      if (!target) throw new Error("missing actual transform slot");
      const opts = { ...options, inspectionSelector: target.selector };
      const actual = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts));
      const expected = evaluateElementsReferencePayload(fixture.elements, opts);
      expect(actual.inspectionResult).toEqual(expected.inspectionResult);
      const { inspectionResult, ...normal } = actual;
      expect(normal).toEqual(baseline);
      expect(inspectionResult).toMatchObject({ selector: target.selector, status: "ok", ownerRoot: { kind: "number", value: raw } });
      if (target.selector.construction === "extend") {
        const owner = target.selector.targets[0];
        const wrong = { ...target.selector, targets: [{ ...owner, endpointKey: owner.endpointKey === "end" ? "start" : "end" }] } as const;
        const rejected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: wrong }));
        expect(rejected.inspectionResult).toMatchObject({ selector: wrong, status: "unavailable" });
      }
    }
    const axis = "mirrorMove L(axis1: (axisX, firstY), axis2: (axisX, lastY))";
    const axisRows = ["nui 1", "const axisX: number = 1", "const firstY: number = 0", "const lastY: number = 3",
      "line L = segment(start: (2, 1), end: (4, 1))", axis];
    const axisFixture = fixtureFromSource(axisRows.join("\n"), true);
    for (const [column, path, expected] of [
      [axis.indexOf("axisX"), "axisPoint1.x", 1], [axis.indexOf("firstY"), "axisPoint1.y", 0],
      [axis.lastIndexOf("axisX"), "axisPoint2.x", 1], [axis.indexOf("lastY"), "axisPoint2.y", 3]
    ] as const) {
      const target = queryDslTransformationNumericEvaluationResult(axisFixture.compiled!.doc, { line: 5, character: column });
      if (!target) throw new Error("missing distinct authored axis coordinate");
      expect(target.selector.parameterPath).toBe(path);
      const options = { ...optionsFor(axisFixture), inspectionSelector: target.selector };
      const result = await rust.evaluateInput(buildRustEvaluationInput(axisFixture.elements, options));
      expect(result.inspectionResult).toEqual(evaluateElementsReferencePayload(axisFixture.elements, options).inspectionResult);
      expect(result.inspectionResult).toMatchObject({ selector: target.selector, status: "ok", ownerRoot: { kind: "number", value: expected } });
    }
    for (const clause of ["extend L#end (to: (x, y))", "mirrorMove L (axis1: (x, y), axis2: (x, y))"]) {
      const source = ["nui 1", "const x: number = 5", "const y: number = 1",
        "line L = segment(start: (0, 0), end: (2, 0))", clause].join("\n");
      const fixture = fixtureFromSource(source, true);
      const target = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc, { line: 4, character: clause.lastIndexOf("y") });
      if (!target) throw new Error("canonical carrier is present despite later rejection");
      const options = { ...optionsFor(fixture), inspectionSelector: target.selector };
      const expected = evaluateElementsReferencePayload(fixture.elements, options);
      const actual = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(actual.errors).toHaveLength(1);
      expect(expected.errors).toHaveLength(1);
      expect(actual.inspectionResult).toMatchObject({ selector: target.selector, status: "unavailable" });
      expect(actual.inspectionResult).toEqual(expected.inspectionResult);
    }
  } finally {
    await rust.dispose();
  }
});

it("#1943 requires the whole ordered edge pair to commit atomically", async () => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const clause = "edge [A#end, B#start](index: indexValue)";
    for (const [indexValue, endY] of [[0, 50], [-1, 50], [0.5, 50], [20, 50], [0, 0]] as const) {
      const succeeds = indexValue === 0 && endY === 50;
      const text = ["nui 1", `const indexValue: number = ${indexValue}`,
        "line A = segment(start: (0, 0), end: (100, 0))",
        `line B = segment(start: (50, -50), end: (50, ${endY}))`, clause].join("\n");
      const fixture = fixtureFromSource(text, true);
      const options = optionsFor(fixture);
      const elements = fixture.elements;
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(elements, options));
      expect(baseline.errors.length).toBe(succeeds ? 0 : 1);
      const target = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc, { line: 4, character: clause.lastIndexOf("indexValue") });
      if (!target) throw new Error("missing canonical edge index carrier");
      expect(target.selector.targets.map(entry => entry.endpointKey)).toEqual(["end", "start"]);
      const evaluationOptions = { ...options, inspectionSelector: target.selector };
      const actual = await rust.evaluateInput(buildRustEvaluationInput(elements, evaluationOptions));
      const reference = evaluateElementsReferencePayload(elements, evaluationOptions);
      expect(actual.inspectionResult).toEqual(reference.inspectionResult);
      const { inspectionResult, ...normal } = actual;
      expect(normal).toEqual(baseline);
      if (succeeds) {
        expect(inspectionResult).toMatchObject({ selector: target.selector, status: "ok", ownerRoot: { kind: "number", value: 0 } });
        const geometry = evaluationPayloadToResult(actual).computedGeometry;
        const [first, second] = target.selector.targets;
        expect(geometry.get(first!.ownerId)).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 50, y: 0 } });
        expect(geometry.get(second!.ownerId)).toMatchObject({ start: { x: 50, y: 0 }, end: { x: 50, y: 50 } });
        const wrong = { ...target.selector, targets: [...target.selector.targets].reverse() };
        const denied = await rust.evaluateInput(buildRustEvaluationInput(elements, { ...options, inspectionSelector: wrong }));
        expect(denied.inspectionResult).toMatchObject({ selector: wrong, status: "unavailable" });
      } else {
        expect(inspectionResult).toMatchObject({ selector: target.selector, status: "unavailable" });
        const [first, second] = target.selector.targets;
        const geometry = evaluationPayloadToResult(actual).computedGeometry;
        expect(geometry.get(first!.ownerId)).toMatchObject({ end: { x: 100, y: 0 } });
        expect(geometry.get(second!.ownerId)).toMatchObject({ start: { x: 50, y: -50 } });
      }
    }
  } finally {
    await rust.dispose();
  }
});

it.each([
  { kind: "arcLine", lines: ["arc L = arc(center: (0, 0), radius: 2, start: 0, end: 90)"],
    clause: "move L(from: (0, 0), to: (dx, 0))", endpoints: [[5, 0, 3, 2]] },
  { kind: "bezierCurve", lines: ["curve L = bezier(start: (0, 0), end: (2, 1), startAngle: 0, startLength: 1, endAngle: 180, endLength: 1)"],
    clause: "move L(from: (0, 0), to: (dx, 0))", endpoints: [[3, 0, 5, 1]] },
  { kind: "polyline", lines: ["line L = polyline(points: [(0, 0), (2, 0), (2, 2)], closed: false)"],
    clause: "move L(from: (0, 0), to: (dx, 0))", endpoints: [[3, 0, 5, 2]] },
  { kind: "offsetLine", lines: ["line B = segment(start: (0, 0), end: (2, 0))", "line L = offset(sources: [B], distance: 1, side: @left, closed: false)"],
    clause: "move L(from: (0, 0), to: (dx, 0))", endpoints: [[3, 1, 5, 1]] },
  { kind: "line", lines: ["line A = segment(start: (0, 0), end: (2, 0))", "line B = segment(start: (0, 1), end: (2, 1))"],
    clause: "move [A, B](from: (0, 0), to: (dx, 0))", endpoints: [[3, 0, 5, 0], [3, 1, 5, 1]] },
  { kind: "line", lines: ["line A = segment(start: (0, 0), end: (2, 0))", "line B = segment(start: (0, 1), end: (2, 1))"],
    clause: "mirrorMove [A, B](axis1: (dx, 0), axis2: (dx, 2))", endpoints: [[6, 0, 4, 0], [6, 1, 4, 1]] }
])("#1943 proves actual $kind geometry and ordered targets: $clause", async ({ kind, lines, clause, endpoints }) => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const rows = ["nui 1", "const dx: number = 3", ...lines, clause];
    const fixture = fixtureFromSource(rows.join("\n"), true);
    const options = optionsFor(fixture);
    const target = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc,
      { line: rows.length - 1, character: clause.indexOf("dx") });
    if (!target) throw new Error("missing exact authored path or pair");
    const selected = { ...options, inspectionSelector: target.selector };
    const input = buildRustEvaluationInput(fixture.elements, selected);
    const actual = await rust.evaluateInput(input);
    const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const ts = evaluateElementsReferencePayload(fixture.elements, selected);
    expect(actual.errors).toEqual([]);
    expect(actual.inspectionResult).toEqual(ts.inspectionResult);
    const { inspectionResult, ...unchanged } = actual;
    expect(unchanged).toEqual(baseline);
    expect(inspectionResult).toMatchObject({ selector: target.selector, status: "ok", ownerRoot: { kind: "number", value: 3 },
      nodes: [{ path: [], span: target.selector.targetSpan, value: { kind: "number", value: 3 } }] });
    expect(target.selector.targets).toHaveLength(endpoints.length);
    for (const result of [actual, ts]) {
      const geometry = evaluationPayloadToResult(result).computedGeometry;
      for (const [index, { ownerId }] of target.selector.targets.entries()) {
        const value = geometry.get(ownerId);
        expect(value?.kind).toBe(kind);
        const ends = value?.kind === "bezierCurve" ? value.segments[0] : value;
        if (!ends || !("start" in ends) || !("end" in ends) || !ends.start || !ends.end) throw new Error("missing writable endpoints");
        const [sx, sy, ex, ey] = endpoints[index]!;
        expect(ends.start.x).toBeCloseTo(sx!, 10);
        expect(ends.start.y).toBeCloseTo(sy!, 10);
        expect(ends.end.x).toBeCloseTo(ex!, 10);
        expect(ends.end.y).toBeCloseTo(ey!, 10);
      }
    }
    if (endpoints.length === 2) {
      const { selector } = target;
      const wrong = { ...selector, targets: [...selector.targets].reverse() };
      const fail = await rust.evaluateInput({ ...input, inspectionSelector: wrong });
      expect(fail.inspectionResult).toMatchObject({ status: "unavailable", selector: wrong });
      const duplicate = { ...selector, targets: [selector.targets[0]!, selector.targets[0]!] };
      expect((await rust.evaluateInput({ ...input, inspectionSelector: duplicate })).inspectionResult).toBeUndefined();
    }
  } finally {
    await rust.dispose();
  }
});

it.each([
  ["polyline", "line L = polyline(points: [(0, 0), (2, 0), (2, 2)], closed: false)", 2, 5, false],
  ["arcLine", "arc L = arc(center: (0, 0), radius: 2, start: 0, end: 90)", -2, 0, true]
] as const)("#1943 respects the existing %s endpoint kernel", async (kind, line, x, y, succeeds) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const clause = "extend L#end(to: (x, y))";
    const source = ["nui 1", `const x: number = ${x}`, `const y: number = ${y}`, line, clause].join("\n");
    const fixture = fixtureFromSource(source, true);
    const target = queryDslTransformationNumericEvaluationResult(fixture.compiled!.doc, { line: 4, character: clause.lastIndexOf("y") });
    if (!target) throw new Error("missing ordinary authored endpoint");
    const baselineOptions = optionsFor(fixture);
    const options = { ...baselineOptions, inspectionSelector: target.selector };
    const actual = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(actual.inspectionResult).toEqual(reference.inspectionResult);
    if (!succeeds) {
      expect(actual.errors).toHaveLength(1);
      expect(reference.errors).toHaveLength(1);
      const { inspectionResult, ...normal } = actual;
      expect(inspectionResult).toMatchObject({ selector: target.selector, status: "unavailable" });
      expect(normal).toEqual(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, baselineOptions)));
      return;
    }
    expect(actual.errors).toEqual([]);
    expect(actual.inspectionResult).toMatchObject({ selector: target.selector, status: "ok", ownerRoot: { kind: "number", value: y } });
    const geometry = evaluationPayloadToResult(actual).computedGeometry.get(target.selector.targets[0]!.ownerId);
    if (geometry?.kind !== kind) throw new Error("expected the original kind of endpoint output");
    expect(geometry.end?.x).toBeCloseTo(x, 10);
    expect(geometry.end?.y).toBeCloseTo(y, 10);
  } finally {
    await rust.dispose();
  }
});

describe("#2167 explicit scalar inspection through a real saved Module graph", () => {
  it.each([false, true])("reads root and group const values from both actual producers (ordered=%s)", async ordered => {
    const lines = [
      "nui 1", 'import "./parts.nui" as lib',
      ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
        "  next count = count + 1", "}"] : []),
      "const Width: number = 7 + 5", "const Flag: boolean = false", 'const Text: string = "cotton"',
      "namespace Details {", "  const Depth: number = Width + 1", "}",
      ...(ordered ? ["instance Part = lib::Mark()"] : [])
    ];
    const source = lines.join("\n");
    const root = { kind: "root-current" as const, sourceRevision: 12, normalizedSource: source,
      documentId: documentIdFromHost("file:///inspection/main.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_importer, request) => request === "./parts.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///inspection/parts.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("fixture-2167"),
          normalizedSource: "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}" } }
        : { status: "failed", reason: "missing" } }
    });
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    expect(context.valid).toBe(true);
    const compiled = compileDslDocument(source, { preparsed: artifact.parsed,
      assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: root.sourceRevision, moduleRuntimeContext: context });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing current graph compilation");
    const options = buildEvaluationOptions({ compiledDocument: compiled,
      evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const elements = compiled.document.elements;
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    const lookup = (prefix: string, token: string) => {
      const line = lines.findIndex(text => text.includes(prefix));
      const target = queryDslEvaluationResult(compiled, { line, character: lines[line]!.lastIndexOf(token) });
      if (!target) throw new Error("missing current primitive selection");
      return target;
    };
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const baseInput = buildRustEvaluationInput(elements, options);
      const ts = evaluateElementsReferencePayload(elements, options);
      const ru = await rust.evaluateInput(baseInput);
      expect(ts.errors).toEqual([]);
      expect(ru.errors).toEqual([]);
      expect(ts).not.toHaveProperty("inspectionResult");
      expect(ru).not.toHaveProperty("inspectionResult");
      for (const [text, name, expected] of [
        ["const Width", "Width", { kind: "number", value: 12 }],
        ["const Flag", "Flag", { kind: "boolean", value: false }],
        ["const Text", "Text", { kind: "string", value: "cotton" }],
        ["const Depth", "Depth", { kind: "number", value: 13 }]
      ] as const) {
        const target = lookup(text, name);
        expect(target.selector).toBeUndefined();
        expect(readDslEvaluationResult(target, evaluationPayloadToResult(ts))).toEqual(expected);
        expect(readDslEvaluationResult(target, evaluationPayloadToResult(ru))).toEqual(expected);
      }
      const selected = lookup("const Depth", "+ 1");
      if (!selected.selector) throw new Error("missing authored operand selector");
      const selectedOptions = { ...options, inspectionSelector: selected.selector };
      const selectedInput = buildRustEvaluationInput(elements, selectedOptions);
      expect(selectedInput.inspectionSelector).toEqual(selected.selector);
      for (const [payload, baseline] of [
        [evaluateElementsReferencePayload(elements, selectedOptions), ts],
        [await rust.evaluateInput(selectedInput), ru]
      ] as const) {
        const { inspectionResult, ...canonical } = payload;
        expect(canonical).toEqual(baseline);
        const evaluation = evaluationPayloadToResult(payload);
        const owner = readDslEvaluationResult(selected, evaluation);
        expect(owner).toEqual({ kind: "number", value: 13 });
        expect(readDslScalarInspectionRows(compiled, selected, inspectionResult, owner)).toEqual([
          { expression: "Width + 1", value: { kind: "number", value: 13 } },
          { expression: "Width", value: { kind: "number", value: 12 } },
          { expression: "1", value: { kind: "number", value: 1 } }
        ]);
        if (inspectionResult?.status !== "ok") throw new Error("missing graph capture");
        expect(readDslScalarInspectionRows(compiled, selected, {
          ...inspectionResult, nodes: inspectionResult.nodes.slice(0, 2)
        }, owner)).toBeNull();
      }
    } finally {
      await rust.dispose();
    }
  });
});

const compileSavedPointGraph = async (source: string) => {
  const root = { kind: "root-current" as const, sourceRevision: 17, normalizedSource: source,
    documentId: documentIdFromHost("file:///inspection/graph-point.nui") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (_importer, request) => request === "./parts.nui"
      ? { status: "loaded", snapshot: { kind: "dependency-saved",
        documentId: documentIdFromHost("file:///inspection/parts.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("fixture-2202"),
        normalizedSource: "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}" } }
      : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);
  expect(context.valid).toBe(true);
  expect(graph.dependencyFingerprints.size).toBe(1);
  expect(artifact.source).toBe(graph.rootSource);
  const doc = compileDslDocument(source, { preparsed: artifact.parsed,
    assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: root.sourceRevision, moduleRuntimeContext: context });
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(doc)) throw new Error("missing current graph compilation");
  return { root, graph, artifact, context, doc };
};

describe("#2202 S0 graph point source-to-publication identity", () => {
  it.each([false, true])("proves ordinary authored points in both actual producers (ordered=%s)", async ordered => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
        "  next count = count + 1", "}"] : []),
      "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 100, y: 40)",
      "// 🧵 physical offsets", "point Ratio = between(", "  start: A, end: B,", "  ratio: 0.25)",
      "point Same = coordinate(x: 25, y: 10)", "namespace Details {",
      "  point Ratio = coordinate(x: 25, y: 10)", "  point Different = coordinate(x: -9, y: 12)", "}",
      "line Edge = segment(start: A, end: B)",
      ...(ordered ? ["instance Part = lib::Mark()", "const Immutable: point = coordinate(x: 1, y: 2)",
        "point Materialized = from(source: Immutable)", "module Local() {", "  point Internal = coordinate(x: 1, y: 2)",
        "  export {Internal}", "}", "for j in range(min: 0, max: 1, step: 1) {",
        "  point Generated = coordinate(x: j, y: 0)", "}", "if (true) {", "  point Conditional = coordinate(x: 1, y: 2)", "}"] : [])];
    const source = lines.join("\n");
    const { root, graph, artifact, context, doc } = await compileSavedPointGraph(source);
    const map = doc.statementMap!;
    const materialization = doc.moduleMaterialization;
    // The real import-only root has no instance materialization; the ordered
    // fixture has an actual saved Module instance and a materialization map.
    expect(Boolean(materialization)).toBe(ordered);
    const semantic = context.analysisFor(root.documentId);
    expect(semantic).toBeDefined();
    if (ordered) {
      expect(doc.moduleSemanticAnalysis).toBe(semantic);
      expect(doc.sourceSemanticAnalysis).toBeUndefined();
      expect(materialization!.rootDocumentId).toBe(root.documentId);
    } else {
      expect(doc.sourceSemanticAnalysis).toBe(semantic);
      expect(doc.moduleSemanticAnalysis).toBeUndefined();
      expect(doc.moduleGeometryRuntime).toBeUndefined();
    }
    expect(map.sourceRevision).toBe(root.sourceRevision);
    expect(doc.spans.sourceMap.source).toBe(source);
    expect(doc.spans.sourceMap.sourceRevision).toBe(root.sourceRevision);
    const cases = [
      ["point Ratio = between", "Ratio", "divisionPoint", 25, 10, false],
      ["point Same = coordinate", "Same", "freePoint", 25, 10, false],
      ["  point Ratio = coordinate", "Ratio", "freePoint", 25, 10, true],
      ["  point Different = coordinate", "Different", "freePoint", -9, 12, true]
    ] as const;
    const identities = cases.map(([prefix, name, type, x, y, nested]) => {
      const row = lines.findIndex(text => text.startsWith(prefix));
      expect(row).toBeGreaterThan(0);
      const lineStart = lines.slice(0, row).join("\n").length + 1;
      const character = lines[row]!.indexOf(name);
      const from = lineStart + character;
      const index = doc.statements.findIndex(statement => statement.documentRange.from === lineStart);
      expect(index).toBeGreaterThanOrEqual(0);
      const statement = doc.statements[index]!;
      expect(statement).toMatchObject({ kind: "element", category: "point", name, type,
        sourceRevision: root.sourceRevision, namePhysicalSpan: { sourceRevision: root.sourceRevision,
          segments: [{ from, to: from + name.length }] } });
      const sourceId = artifact.statementIdByStatementIndex.get(index)!;
      const id = map.elementIdByStatementIndex.get(index)!;
      expect(sourceId).toBeTruthy();
      expect(id).toBeTruthy();
      expect(map.statementIdByStatementIndex?.get(index)).toBe(sourceId);
      expect(map.statementIndexByStatementId?.get(sourceId)).toBe(index);
      expect(map.byElementId.get(id)).toBe(map.statements[index]);
      expect(map.statementRangeById.get(sourceId)).toBe(map.statements[index]);
      expect(map.byElementId.get(id)?.statementIndex).toBe(index);
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, type, name });
      expect(doc.document.elements.filter(element => element.id === id)).toEqual([
        expect.objectContaining({ id, name, type })
      ]);
      if (ordered) {
        expect(materialization!.elementIdBySourceStatementIndex.get(index)).toBe(id);
        expect(materialization!.originByRuntimeElementId.has(id)).toBe(false);
        expect(materialization!.runtimeIdentityByElementId.has(id)).toBe(false);
      }
      const lexical = doc.sourceLexicalNamespace!;
      const scope = lexical.scopeIndex.scopeOfStatement.get(index)!;
      expect(scope === lexical.scopeIndex.rootScopeId).toBe(!nested);
      const declarations = lexical.declarationsByScopeAndName.get(scope)?.get(name)?.filter(d => d.kind === "geometry");
      expect(declarations).toHaveLength(1);
      expect(declarations?.[0]).toMatchObject({ statementIndex: index, statementId: sourceId, scopeId: scope, name });
      return { id, sourceId, index, row, character, x, y };
    });
    expect(new Set(identities.map(target => target.id)).size).toBe(identities.length);
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input.inspectionSelector).toBeUndefined();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const payloads = [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)];
      for (const payload of payloads) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const result = evaluationPayloadToResult(payload);
        for (const { id, x, y } of identities) {
          expect(result.computedGeometry.get(id)).toMatchObject({ elementId: id, kind: "point", x, y });
          expect(pointEvaluationResultRows(result, id)).toEqual([
            { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
          ]);
        }
      }
      for (const { id, row, character } of identities) {
        const name = doc.sourceElementsByStatementIndex.get(map.byElementId.get(id)!.statementIndex)!.name!;
        for (const offset of [character, character + 1, character + name.length]) {
          const caret = { line: row, character: offset };
          expect(queryDslPointEvaluationResult(doc, caret)).toBeNull();
          expect(queryDslDrawableEvaluationResult(doc, caret)).toBeNull();
          expect(queryDslGraphDrawableEvaluationResult(doc, caret)).toMatchObject({ elementId: id, allowedKinds: ["point"] });
        }
        for (const outside of [lines[row]!.indexOf("point"), lines[row]!.indexOf("=")]) {
          expect(queryDslGraphDrawableEvaluationResult(doc, { line: row, character: outside })).toBeNull();
        }
      }
      const first = identities[0]!;
      const shadow = identities[2]!;
      const caret = { line: first.row, character: first.character };
      const shadowCaret = { line: shadow.row, character: shadow.character };
      const mapFaults = [
        { ...map, sourceRevision: root.sourceRevision + 1 },
        { ...map, statementIdByStatementIndex: new Map(map.statementIdByStatementIndex).set(first.index, shadow.sourceId) },
        { ...map, statementIndexByStatementId: new Map(map.statementIndexByStatementId).set(first.sourceId, shadow.index) },
        { ...map, byElementId: new Map(map.byElementId).set(first.id, map.byElementId.get(shadow.id)!) },
        { ...map, elementIdByStatementIndex: new Map(map.elementIdByStatementIndex).set(first.index, shadow.id) }
      ];
      for (const statementMap of mapFaults) {
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, statementMap }, caret)).toBeNull();
      }
      const sourceElements = new Map(doc.sourceElementsByStatementIndex).set(first.index, doc.sourceElementsByStatementIndex.get(shadow.index)!);
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, sourceElementsByStatementIndex: sourceElements }, caret)).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleRuntimeContext: undefined }, caret)).toBeNull();
      const foreignRoot = documentIdFromHost("file:///inspection/parts.nui");
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleRuntimeContext: { ...context, rootDocumentId: foreignRoot } }, caret)).toBeNull();
      const graphFault = { ...graph, nodes: new Map(graph.nodes).set(root.documentId, {
        ...graph.nodes.get(root.documentId)!, artifact: { ...artifact,
          statementIdByStatementIndex: new Map(artifact.statementIdByStatementIndex).set(first.index, shadow.sourceId) }
      }) };
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleRuntimeContext: { ...context, graph: graphFault } }, caret)).toBeNull();
      const lexical = doc.sourceLexicalNamespace!;
      const scopeIndex = { ...lexical.scopeIndex,
        scopeOfStatement: new Map(lexical.scopeIndex.scopeOfStatement).set(shadow.index, lexical.scopeIndex.rootScopeId) };
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, sourceLexicalNamespace: { ...lexical, scopeIndex } }, shadowCaret)).toBeNull();
      const referenceRow = lines.findIndex(line => line.includes("start: A, end: B,"));
      const referenceCaret = { line: referenceRow, character: lines[referenceRow]!.lastIndexOf("start: A") + "start: ".length };
      expect(queryDslGraphDrawableEvaluationResult(doc, referenceCaret)).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult(doc, { line: first.row - 1, character: 4 })).toBeNull();
      for (const name of (ordered ? ["Part", "Immutable", "Internal", "Generated", "Conditional"] : [])) {
        const row = lines.findIndex(line => line.includes(`${name} =`) || line.includes(`${name}:`));
        expect(row).toBeGreaterThan(0);
        expect(queryDslGraphDrawableEvaluationResult(doc, { line: row, character: lines[row]!.indexOf(name) })).toBeNull();
      }
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, spans: { ...doc.spans,
        sourceMap: { ...doc.spans.sourceMap, sourceRevision: root.sourceRevision + 1 } } }, caret)).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleRuntimeContext: { ...context, valid: false } }, caret)).toBeNull();
      for (const wrongGraph of [{ ...graph, valid: false }, { ...graph, dependencyFingerprints: new Map() },
        { ...graph, rootSource: { ...root } }]) {
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleRuntimeContext: { ...context, graph: wrongGraph } }, caret)).toBeNull();
      }
      const badPhysical = doc.statements.map((statement, index) => index === first.index ? {
        ...statement, namePhysicalSpan: { ...statement.namePhysicalSpan!, segments: [{ from: 0, to: 5 }] }
      } : statement);
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, statements: badPhysical }, caret)).toBeNull();
      const declarations = lexical.declarationsByScopeAndName;
      const rootNames = new Map(declarations.get(lexical.scopeIndex.rootScopeId));
      const original = rootNames.get("Ratio")!;
      rootNames.set("Ratio", [...original, ...original]);
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, sourceLexicalNamespace: { ...lexical,
        declarationsByScopeAndName: new Map(declarations).set(lexical.scopeIndex.rootScopeId, rootNames) } }, caret)).toBeNull();
      if (materialization) {
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: undefined }, caret)).toBeNull();
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleSemanticAnalysis: undefined }, caret)).toBeNull();
        for (const wrong of [
          { ...materialization, rootDocumentId: foreignRoot },
          { ...materialization, elementIdBySourceStatementIndex: new Map(materialization.elementIdBySourceStatementIndex).set(first.index, shadow.id) },
          { ...materialization, originByRuntimeElementId: new Map(materialization.originByRuntimeElementId).set(first.id, materialization.originByRuntimeElementId.values().next().value!) },
          { ...materialization, runtimeIdentityByElementId: new Map(materialization.runtimeIdentityByElementId).set(first.id, materialization.runtimeIdentityByElementId.values().next().value!) }
        ]) {
          expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: wrong }, caret)).toBeNull();
        }
      } else {
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, sourceSemanticAnalysis: undefined }, caret)).toBeNull();
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, sourceSemanticAnalysis: { ...semantic! } }, caret)).toBeNull();
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

describe("#2202 S1 graph materialized point identity", () => {
  it.each([{ ordered: false, staged: false }, { ordered: false, staged: true }, { ordered: true, staged: true }])(
    "reads the independently authored final destination (instance/carry=$ordered, staged=$staged)", async ({ ordered, staged }) => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {", "  next count = count + 1", "}"] : []),
      "const P: point = coordinate(x: 3, y: 4)", "point Observed = from(source: P)",
      "point Original = coordinate(x: 3, y: 4)", "point FromDrawable = from(source: Original)",
      "namespace Details {", "  point Observed = from(source: P)", "}",
      ...(staged ? ["line Seed = segment(start: (3, 4), end: (9, 4))", "move Seed(from: (0, 0), to: (8, -2))",
        "point Transformed = from(source: Seed#start)", "move Seed(from: (0, 0), to: (100, 200))"] : []),
      ...(ordered ? ["instance Part = lib::Mark()"] : [])];
    const { root, artifact, context, doc } = await compileSavedPointGraph(lines.join("\n"));
    const map = doc.statementMap!;
    const materialization = doc.moduleMaterialization!;
    expect(materialization).toBeDefined();
    const semantic = context.analysisFor(root.documentId)!;
    expect(semantic).toBeDefined();
    expect(doc.moduleSemanticAnalysis).toBe(semantic);
    expect(doc.sourceSemanticAnalysis).toBeUndefined();
    expect(materialization.rootDocumentId).toBe(root.documentId);
    const identity = (prefix: string, name: string, type?: string) => {
      const row = lines.findIndex(line => line.startsWith(prefix));
      expect(row).toBeGreaterThan(0);
      const from = lines.slice(0, row).join("\n").length + 1;
      const index = doc.statements.findIndex(statement => statement.documentRange.from === from);
      const statementId = artifact.statementIdByStatementIndex.get(index)!;
      expect(statementId).toBeTruthy();
      expect(map.statementIdByStatementIndex?.get(index)).toBe(statementId);
      expect(map.statementIndexByStatementId?.get(statementId)).toBe(index);
      const character = lines[row]!.indexOf(name);
      expect(doc.statements[index]).toMatchObject({ name, sourceRevision: root.sourceRevision,
        namePhysicalSpan: { sourceRevision: root.sourceRevision, segments: [{ from: from + character, to: from + character + name.length }] } });
      const id = map.elementIdByStatementIndex.get(index);
      if (type) {
        expect(id).toBeTruthy();
        expect(doc.statements[index]).toMatchObject({ kind: "element", type });
        expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name, type });
        expect(map.byElementId.get(id!)).toBe(map.statements[index]);
        expect(map.statementRangeById.get(statementId)).toBe(map.statements[index]);
        expect(doc.document.elements.filter(e => e.id === id)).toEqual([expect.objectContaining({ id, name, type })]);
        if (materialization) {
          expect(materialization.elementIdBySourceStatementIndex.get(index)).toBe(id);
          expect(materialization.originByRuntimeElementId.has(id!)).toBe(false);
          expect(materialization.runtimeIdentityByElementId.has(id!)).toBe(false);
        }
      }
      return { row, character, index, statementId, id: id! };
    };
    const immutable = identity("const P:", "P");
    const observed = identity("point Observed", "Observed", "materializedPoint");
    const original = identity("point Original", "Original", "freePoint");
    const fromDrawable = identity("point FromDrawable", "FromDrawable", "materializedPoint");
    const shadow = identity("  point Observed", "Observed", "materializedPoint");
    const seed = staged ? identity("line Seed", "Seed", "line") : undefined;
    const transformed = staged ? identity("point Transformed", "Transformed", "materializedPoint") : undefined;
    const ids = [observed.id, original.id, fromDrawable.id, shadow.id, ...(staged ? [seed!.id, transformed!.id] : [])];
    expect(new Set(ids).size).toBe(ids.length);
    const targets = [[observed, 3, 4], [fromDrawable, 3, 4], [shadow, 3, 4],
      ...(transformed ? [[transformed, 11, 2] as const] : [])] as const;
    expect(semantic.geometryValuesByStatementId.get(immutable.statementId)?.declaredInterfaceType).toBe("point");
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    // Actual materialized-point lowering is ordered even without user carry,
    // instance or transforms. Do not force the S0 ordinary route artificially.
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input.inspectionSelector).toBeUndefined();
    const parameter = (id: string) => input.geometryInputTargets?.find(row => row.elementId === id)?.parameters.find(row => row.parameterKey === "source")?.target;
    for (const target of [observed, shadow]) {
      expect(parameter(target.id)).toMatchObject({ kind: "geometryValue", occurrence: { sourceStatementId: immutable.statementId, instancePath: [] } });
    }
    expect(parameter(fromDrawable.id)).toMatchObject({ kind: "drawable", elementId: original.id });
    if (seed && transformed) {
      const [first, second] = options.transformationRecipes ?? [];
      expect(first?.stageName).toBeTruthy();
      expect(second?.stageName).toBeTruthy();
      expect(first!.stageName).not.toBe(second!.stageName);
      expect(parameter(transformed.id)).toMatchObject({ kind: "drawable", elementId: seed.id, pointKey: "start", stagePath: [first!.stageName] });
    }
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const result = evaluationPayloadToResult(payload);
        for (const [target, x, y] of targets) {
          expect(result.computedGeometry.get(target.id)).toMatchObject({ elementId: target.id, kind: "point", x, y });
          expect(pointEvaluationResultRows(result, target.id)).toEqual([
            { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
          ]);
        }
        if (seed) expect(result.computedGeometry.get(seed.id)).toMatchObject({ kind: "line", start: { x: 111, y: 202 } });
      }
      expect(queryDslGraphDrawableEvaluationResult(doc, { line: original.row, character: original.character })?.elementId).toBe(original.id);
      for (const [target] of targets) {
        const name = doc.sourceElementsByStatementIndex.get(target.index)!.name!;
        for (const character of [target.character, target.character + 1, target.character + name.length]) {
          const caret = { line: target.row, character };
          expect(queryDslGraphDrawableEvaluationResult(doc, caret)).toMatchObject({ elementId: target.id, allowedKinds: ["point"] });
          expect(queryDslPointEvaluationResult(doc, caret)).toBeNull();
          expect(queryDslDrawableEvaluationResult(doc, caret)).toBeNull();
        }
        const line = lines[target.row]!;
        for (const token of ["from(", "source:", "source: "]) {
          const character = line.indexOf(token) + (token.endsWith(" ") ? token.length : 0);
          expect(queryDslGraphDrawableEvaluationResult(doc, { line: target.row, character })).toBeNull();
        }
        const caret = { line: target.row, character: target.character };
        const badStatements = doc.statements.map((statement, index) => index === target.index && statement.kind === "element" ?
          { ...statement, construction: "coordinate" } : statement);
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, statements: badStatements }, caret)).toBeNull();
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: undefined }, caret)).toBeNull();
        expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: { ...materialization,
          elementIdBySourceStatementIndex: new Map(materialization.elementIdBySourceStatementIndex).set(target.index, original.id) } }, caret)).toBeNull();
      }
      expect(queryDslGraphDrawableEvaluationResult(doc, { line: immutable.row, character: immutable.character })).toBeNull();
    } finally { await rust.dispose(); }
  }, 90_000);
});

describe("#2158 E3/D4 exact optional-coalesce capture in actual TS and Rust", () => {
  const d4 = [
    "nui 1", "record Config(amount: number)", "record Wrapper(inner: Config?)",
    "const a: Config = Config(amount: 12)", "const b: Config = Config(amount: 4)",
    "const items: Config?[] = [a, b, none]", "const holder: Wrapper = Wrapper(inner: a)",
    "const empty: Wrapper = Wrapper(inner: none)", "const indexedFirst: number = items[0]?.amount ?? 0",
    "const indexedSecond: number = items[1]?.amount ?? 0", "const indexedNone: number = items[2]?.amount ?? 0",
    "const nestedPresent: number = holder.inner?.amount ?? 0", "const nestedNone: number = empty.inner?.amount ?? 0"
  ];
  it.each([
    { label: "unchanged D4 indexed and nested", lines: d4, cases: [
      [8, 12, false], [9, 4, false], [10, 0, true], [11, 12, false], [12, 0, true]
    ] },
    { label: "direct record, lazy and optional array", lines: ["nui 1", "record R(value: number)",
      "const r: R? = R(value: 7)", "const missing: R? = none", "const empty: number[]? = []",
      "const absent: number[]? = none", "const equal: number = r?.value ?? 7",
      "const chosen: number = missing?.value ?? 17", "const zero: number = empty?.length ?? 17",
      "const lengthFallback: number = absent?.length ?? 17", "const lazy: number = r?.value ?? (1 / 0)"
    ], cases: [[6, 7, false], [7, 17, true], [8, 0, false], [9, 17, true], [10, 7, false]] },
    { label: "false and empty string are present", lines: ["nui 1", "record R(flag: boolean, label: string)",
      'const r: R? = R(flag: false, label: "")', "const flag: boolean = r?.flag ?? true",
      'const label: string = r?.label ?? "fallback"'
    ], cases: [[3, false, false], [4, "", false]] }
  ] as const)("$label", async ({ lines, cases }) => {
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const canonicalWire = buildRustEvaluationInput(fixture.elements, options);
    expect(canonicalWire.bindingVersions).toBeDefined();
    expect(canonicalWire.scalarProgram).toBeUndefined();
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const baselines = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(canonicalWire)];
      const indexedReceivers = new Set<string>();
      for (const [line, value, reached] of cases) {
        const text = lines[line]!;
        const operator = text.indexOf("??");
        const start = text.indexOf(" = ") + 3;
        const end = text.length;
        const rightStart = operator + 3;
        const expression = text.slice(start);
        const rightText = text.slice(rightStart);
        const sourceStart = lines.slice(0, line).join("\n").length + 1;
        const root = queryDslEvaluationResult(doc, { line, character: operator });
        const rightCaret = rightText.startsWith("(") ? rightStart : end - 1;
        const child = queryDslEvaluationResult(doc, { line, character: rightCaret });
        expect(root).toMatchObject({ requiresPublicBinding: true, expression,
          selector: { mode: "ordered", targetPath: [], rootSpan: { start, end } },
          token: { from: sourceStart + operator, to: sourceStart + operator + 2 } });
        expect(child).toMatchObject({ requiresPublicBinding: true,
          selector: { mode: "ordered", targetPath: [{ role: "right" }], targetSpan: { start: rightStart, end } } });
        const fieldGuard = text.indexOf("?.");
        for (const character of [start, fieldGuard + 1, fieldGuard + 2, ...(text.includes("[") ? [text.indexOf("[") + 1] : [])]) {
          expect(queryDslEvaluationResult(doc, { line, character })).toBeNull();
        }
        const wire = canonicalWire.bindingVersions!.versions.find(v => v.versionId === root!.owner.versionId);
        const ast = root!.authored!.node;
        if (ast.kind !== "binary" || ast.left.kind !== "optionalMember" || !ast.left.target) throw new Error("missing typed witness");
        expect(wire).toMatchObject({ initializer: ast, statementId: root!.owner.statementId, bindingId: root!.owner.bindingId });
        const descriptor = canonicalWire.bindingVersions!.collectionValues!.find(entry =>
          entry.valueId === (ast.left.kind === "optionalMember" && ast.left.target &&
            "collectionValueId" in ast.left.target ? ast.left.target.collectionValueId : null));
        if (ast.left.target.kind === "recordField") {
          const field = ast.left.target.field;
          expect(descriptor).toMatchObject({ kind: "recordField", field });
          if (descriptor?.kind !== "recordField") throw new Error("missing field descriptor");
          const receiver = canonicalWire.bindingVersions!.collectionValues!.find(entry => entry.valueId === descriptor.sourceValueId);
          if (text.includes("items[")) {
            expect(indexedReceivers.has(descriptor.sourceValueId)).toBe(false);
            indexedReceivers.add(descriptor.sourceValueId);
            expect(receiver).toMatchObject({ kind: "if", condition: { left: { kind: "collectionIndex",
              index: { value: line - 8, span: { start: text.indexOf("[") + 1, end: text.indexOf("]") } } } } });
          } else if (text.includes(".inner")) {
            expect(field.fieldPath?.map(part => part.fieldIndex)).toEqual([0, 0]);
            expect(receiver).toMatchObject({ kind: "literal", members: [{ kind: "record", fields: [
              expect.objectContaining({ fieldPath: field.fieldPath })
            ] }] });
          }
        } else expect(descriptor?.kind).toBe(text.includes("absent?") ? "none" : "literal");
        for (const [target, rightOnly] of [[root!, false], [child!, true]] as const) {
          const selector = target.selector!;
          const captureOptions = { ...options, inspectionSelector: selector };
          const input = buildRustEvaluationInput(fixture.elements, captureOptions);
          expect(input).toEqual({ ...canonicalWire, inspectionSelector: selector });
          const witness = { kind: typeof value, value };
          const actual = [evaluateElementsReferencePayload(fixture.elements, captureOptions), await rust.evaluateInput(input)];
          for (const [engine, p] of actual.entries()) {
            const { inspectionResult, ...normal } = p;
            expect(normal).toEqual(baselines[engine]);
            const evalResult = evaluationPayloadToResult(p);
            const owner = readDslEvaluationResult(target, evalResult);
            expect(owner).toEqual(witness);
            expect(readDslEvaluationResult(target, { ...evalResult, computedScalarBindings: undefined })).toBeNull();
            if (rightOnly && !reached) {
              expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
            } else {
              const rootRow = { path: [], span: { start, end }, value: witness };
              const childRow = { path: rightOnly ? [] : [{ role: "right" }], span: { start: rightStart, end }, value: witness };
              expect(inspectionResult).toEqual({ selector, status: "ok", ownerRoot: witness,
                nodes: rightOnly ? [childRow] : reached ? [rootRow, childRow] : [rootRow] });
              expect(readDslScalarInspectionRows(doc, target, inspectionResult, owner!)).toEqual(
                rightOnly ? [{ expression: rightText, value: witness }] : [
                  { expression, value: witness }, ...(reached ? [{ expression: rightText, value: witness }] : [])
                ]);
            }
          }
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

it.each([["[]", "??", 0], ["none", "17", 17]] as const)(
  "#2158 graph authorization stays in Source for %s, including an unflagged direct target", async (initializer, token, value) => {
  const lines = ["nui 1", 'import "./lib.nui" as lib', `const items: number[]? = ${initializer}`,
    "const size: number = items?.length ?? 17"];
  const text = lines.join("\n");
  const standaloneText = [lines[0], "record Dummy(x: number)", ...lines.slice(2)].join("\n");
  const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: text,
    documentId: documentIdFromHost("file:///optional/main.nui") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (_importer, request) => request === "./lib.nui"
      ? { status: "loaded", snapshot: { kind: "dependency-saved", documentId: documentIdFromHost("file:///optional/lib.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("optional-lib"),
        normalizedSource: "nui 1\nexport module M() {\n}" } } : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  expect(context.valid).toBe(true);
  const saved = compileDslDocument(text, { preparsed: artifact.parsed,
    assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1, moduleRuntimeContext: context });
  const plain = compileDslDocument(standaloneText, { assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1 });
  expect(saved.diagnostics).toEqual([]);
  expect(plain.diagnostics).toEqual([]);
  expect(saved.moduleRuntimeContext).toBeDefined();
  expect(plain.moduleRuntimeContext).toBeUndefined();
  if (!isLastGoodDslDocument(saved) || !isLastGoodDslDocument(plain)) throw new Error("missing current graph or local compilation");
  const caret = { line: 3, character: lines[3]!.indexOf(token) };
  const selected = queryDslEvaluationResult(plain, caret)!;
  expect(selected.requiresPublicBinding).toBe(true);
  const direct = { owner: selected.owner, token: selected.token, expression: selected.expression,
    selector: selected.selector, authored: selected.authored, requiresExecutionOrdering: selected.requiresExecutionOrdering };
  expect(direct).not.toHaveProperty("requiresPublicBinding");
  expect(queryDslEvaluationResult(saved, caret)).toBeNull();
  const localOptions = { ...buildEvaluationOptions({ compiledDocument: plain }), inspectionSelector: selected.selector };
  const graphOptions = { ...buildEvaluationOptions({ compiledDocument: saved }), inspectionSelector: selected.selector };
  const actual = buildRustEvaluationInput(plain.document.elements, localOptions);
  const graphInput = buildRustEvaluationInput(saved.document.elements, graphOptions);
  expect(graphInput).toEqual(actual);
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const [localPayload, graphPayload] of [
      [evaluateElementsReferencePayload(plain.document.elements, localOptions),
        evaluateElementsReferencePayload(saved.document.elements, graphOptions)],
      [await rust.evaluateInput(actual), await rust.evaluateInput(graphInput)]
    ] as const) {
      expect(localPayload).toEqual(graphPayload);
      const evaluation = evaluationPayloadToResult(localPayload);
      const proof = readDslEvaluationResult(direct, evaluation);
      const rows = [{ expression: initializer === "none" ? "17" : "items?.length ?? 17", value: { kind: "number", value } }];
      expect(proof).toEqual({ kind: "number", value });
      expect(readDslScalarInspectionRows(plain, direct, localPayload.inspectionResult, proof!)).toEqual(rows);
      // Use the current graph's own token, logical and typed node with the
      // same valid engine input. Its refusal cannot rely on stale object identity.
      const selector = direct.selector!;
      if (selector.mode !== "ordered") throw new Error("missing ordered selector");
      const graphRoot = saved.bindingVersions!.versionsById.get(selector.versionId)!.initializer!;
      if (graphRoot.kind !== "binary") throw new Error("missing graph coalesce");
      const graphLogical = saved.spans.sourceMap.statements.find(s => s.range.startLine === 4)!;
      const start = lines.slice(0, 3).join("\n").length + 1 + caret.character;
      const graphTarget = { ...direct, token: { from: start, to: start + token.length },
        authored: { node: initializer === "none" ? graphRoot.right : graphRoot, logical: graphLogical } };
      expect(readDslScalarInspectionRows(saved, graphTarget, graphPayload.inspectionResult, proof!)).toBeNull();
      if (initializer === "none") {
        const wrongTokens = [
          { from: graphLogical.range.from - 4, to: graphLogical.range.from - 3 },
          { from: 6, to: 12 },
          { from: -1, to: 0 },
          { from: text.length + 1, to: text.length + 2 }
        ];
        const wrongTokenValues = wrongTokens.flatMap(badToken => [
          readDslScalarInspectionRows(saved, { ...graphTarget, token: badToken }, graphPayload.inspectionResult, proof!),
          readDslScalarInspectionRows(plain, { ...direct, token: badToken }, localPayload.inspectionResult, proof!)
        ]);
        const contradictory = new Map(evaluation.computedScalarBindingVersions);
        const executed = contradictory.get(selector.versionId)!;
        contradictory.set(selector.versionId, { ...executed,
          evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value: value + 1 } } });
        const missing = { ...evaluation, computedScalarBindingVersions: undefined };
        const mismatch = { ...evaluation, computedScalarBindingVersions: contradictory };
        const wrongProofs = [true, false].flatMap(requiresExecutionOrdering =>
          [missing, mismatch].map(state => readDslEvaluationResult({ ...direct, requiresExecutionOrdering }, state)));
        expect({ wrongTokenValues, wrongProofs }).toEqual({
          wrongTokenValues: Array(wrongTokenValues.length).fill(null),
          wrongProofs: Array(wrongProofs.length).fill(null)
        });
      }
      expect(readDslEvaluationResult(direct, { ...evaluation, computedScalarBindings: undefined })).toBeNull();
      const conflicting = new Map(evaluation.computedScalarBindings);
      conflicting.set(direct.owner.bindingId, { status: "ok", type: { kind: "number" }, value: { kind: "number", value: value + 1 } });
      expect(readDslEvaluationResult(direct, { ...evaluation, computedScalarBindings: conflicting })).toBeNull();
      expect(readDslScalarInspectionRows(plain, direct, localPayload.inspectionResult, { kind: "number", value })).toBeNull();
      if (initializer === "none" && localPayload.inspectionResult?.status === "ok") {
        const wrongSelector = { ...selector, targetPath: [], targetSpan: selector.rootSpan };
        expect(readDslScalarInspectionRows(plain, { ...direct, selector: wrongSelector }, {
          ...localPayload.inspectionResult, selector: wrongSelector
        }, proof!)).toBeNull();
      }
      expect(readDslScalarInspectionRows(plain, { ...direct, owner: { ...direct.owner, versionId: "wrong" } },
        localPayload.inspectionResult, proof!)).toBeNull();
      expect(readDslScalarInspectionRows(plain, { ...direct, token: { from: direct.token.from + 1, to: direct.token.to } },
        localPayload.inspectionResult, proof!)).toBeNull();
      expect(readDslScalarInspectionRows(plain, { ...direct, authored: { ...direct.authored!, logical: { ...direct.authored!.logical } } },
        localPayload.inspectionResult, proof!)).toBeNull();
    }
  } finally { await rust.dispose(); }
}, 90_000);

it.each(["9", "1 / 0"])("#2158 does not turn reached invalid index %s into a fallback or clipboard value", async index => {
  const line = "const bad: number = items[idx]?.value ?? 17";
  const fixture = fixtureFromSource(["nui 1", "record R(value: number)", "const one: R = R(value: 7)",
    "const items: R?[] = [one]", `const idx: number = ${index}`, line].join("\n"), true);
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    for (const token of ["??", "17"]) {
      const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 5, character: line.indexOf(token) })!;
      expect(target.requiresPublicBinding).toBe(true);
      const selector = target.selector!;
      const opts = { ...optionsFor(fixture), inspectionSelector: selector };
      for (const result of [evaluateElementsReferencePayload(fixture.elements, opts),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts))]) {
        const runtime = evaluationPayloadToResult(result);
        expect(readDslEvaluationResult(target, runtime)).toBeNull();
        expect(runtime.computedScalarBindingVersions?.get(target.owner.versionId)).toMatchObject({
          status: "poisoned", evaluation: { status: "error",
            issueCode: index === "9" ? "evaluation-collection-index-invalid" : "evaluation-divide-by-zero" }
        });
        expect(result.inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
      }
    }
  } finally { await rust.dispose(); }
}, 90_000);

describe("#2197 S0 authored immutable point occurrence baseline", () => {
  it.each([
    { name: "single pure point without drawables", lines: ["const Saved: point = coordinate(x: 3, y: 4)"],
    points: { Saved: [3, 4] }, release: [1], drawables: 0, broken: false },
    { name: "pure equal and distinct coordinates", lines: ["const Saved: point = coordinate(x: 3, y: 4)",
      "const Twin: point = coordinate(x: 3, y: 4)", "const Other: point = coordinate(x: 12)"],
    points: { Saved: [3, 4], Twin: [3, 4], Other: [12, 0] }, release: [3, 4, 5], drawables: 0, broken: false },
    { name: "derived values and failed pure root", lines: ["const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 100, y: 40)", "const Saved: point = between(start: A, end: B, ratio: 0.25)",
      "const Broken: point = coordinate(x: 1 / 0, y: 4)", "const Other: point = coordinate(x: 12)"],
    points: { A: [0, 0], B: [100, 40], Saved: [25, 10], Other: [12, 0] }, release: [5, 6, 7, 8, 9], drawables: 0, broken: true },
    { name: "drawable consumer before and after its limit", lines: ["const A: point = coordinate(x: 0, y: 0)",
      "const B: point = coordinate(x: 100, y: 40)", "const Saved: point = between(start: A, end: B, ratio: 0.25)",
      "point Read = offset(from: Saved, dx: 0, dy: 0)", "const Other: point = coordinate(x: 12)",
      "const Broken: point = coordinate(x: 1 / 0, y: 4)", "point Reject = offset(from: Broken, dx: 0, dy: 0)"],
    points: { A: [0, 0], B: [100, 40], Saved: [25, 10], Other: [12, 0] }, release: [0, 1, 2, 11, 4], drawables: 2, broken: true }
  ])("$name", async ({ lines, points, release, drawables, broken }) => {
    const fixture = fixtureFromSource(["nui 1", ...lines].join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const program = doc.geometryValueProgram!;
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const sourceIds = doc.statementMap!.statementIdByStatementIndex!;
    expect(fixture.elements).toHaveLength(drawables);
    expect(program.map(entry => entry.executionPosition)).toEqual(release);
    const names = [...Object.keys(points), ...(broken ? ["Broken"] : [])];
    expect(program).toHaveLength(names.length);
    const entries = new Map(names.map(name => {
      const i = lines.findIndex(line => line.startsWith(`const ${name}:`)) + 1;
      const id = sourceIds.get(i)!;
      const owner = semantic.geometryValuesByStatementIndex.get(i);
      expect(owner).toBeDefined();
      expect(semantic.geometryValuesByStatementId.get(id)).toBe(owner);
      const occurrences = program.filter(entry => entry.sourceStatementId === id);
      const occurrence = { sourceStatementId: id, instancePath: [] };
      expect(occurrences).toEqual([expect.objectContaining({
        sourceStatementId: id, sourceStatementIndex: i, declaredInterfaceType: "point", occurrence
      })]);
      expect(occurrences[0]!.occurrence).toEqual(occurrence);
      expect(doc.statementMap!.elementIdByStatementIndex.get(i)).toBeUndefined();
      return [name, occurrence];
    }));
    const selections = new Map(names.map(name => {
      const i = lines.findIndex(line => line.startsWith(`const ${name}:`));
      const selected = queryDslLocalImmutablePointEvaluationResult(doc, { line: i + 1, character: "const ".length });
      expect(selected?.occurrence).toEqual(entries.get(name));
      return [name, selected!];
    }));
    expect(new Set([...entries.values()].map(geometryValueOccurrenceKey)).size).toBe(entries.size);
    const derived = program.find(entry => entry.construction.kind === "between");
    if (entries.has("A")) expect(derived?.construction).toMatchObject({
      kind: "between", start: { kind: "target", target: { kind: "geometryValue", occurrence: entries.get("A") } },
      end: { kind: "target", target: { kind: "geometryValue", occurrence: entries.get("B") } }
    });
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      for (const limit of [undefined, 0, ...(drawables ? [1] : []), undefined]) {
        const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
        expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
        const input = buildRustEvaluationInput(fixture.elements, options);
        expect(input.geometryValueProgram).toEqual(program);
        for (const result of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
          expect(result).not.toHaveProperty("inspectionResult");
          expect(result.evaluationLimitIndex).toBe(limit ?? drawables);
          const values = evaluationPayloadToResult(result).computedGeometryValues!;
          expect(values.size).toBe(Object.keys(points).length);
          for (const [name, [x, y]] of Object.entries(points)) {
            const occurrence = entries.get(name)!;
            expect(values.get(geometryValueOccurrenceKey(occurrence))).toEqual({ occurrence, value: { kind: "point", x, y } });
            expect(immutablePointEvaluationResultRows(evaluationPayloadToResult(result), selections.get(name)!.occurrence))
              .toEqual([{ field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }]);
          }
          // A failed coordinate does not publish a geometry-value entry, even
          // when the same state still contains other successful immutable points.
          if (broken) {
            expect(values.has(geometryValueOccurrenceKey(entries.get("Broken")!))).toBe(false);
            expect(immutablePointEvaluationResultRows(evaluationPayloadToResult(result), selections.get("Broken")!.occurrence)).toBeNull();
          }
          expect(result.geometryValueErrors ?? []).toEqual([]);
          const display = result.computedGeometry ?? [];
          expect(display.some(entry => entry.name === "Read")).toBe(drawables > 0 && limit !== 0);
          if (drawables && limit !== 0) expect(display).toContainEqual(expect.objectContaining({ name: "Read", x: 25, y: 10 }));
          expect(display.some(entry => entry.name === "Reject")).toBe(false);
          if (drawables && limit === undefined) expect(result.errors).toEqual([expect.objectContaining({
            elementName: "Reject", missingDependencyId: entries.get("Broken")!.sourceStatementId
          })]);
          else expect(result.errors).toEqual([]);
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

describe("#2155 ordered array values through the actual inspection route", () => {
  it("returns selected array reads, nested indices and length without added canonical values", async () => {
    const lines = [
      "nui 1", "const items: number[] = [2, 7]", "const slots: number[] = [1]",
      "const result: number = items[0 + 1]",
      "const count: number = items.length",
      "const nested: number = items[slots[0]]"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing selected immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const baselineInput = buildRustEvaluationInput(fixture.elements, options);
      expect(baselineInput.bindingVersions).toBeDefined();
      expect(baselineInput.scalarProgram).toBeUndefined();
      const baselineRust = await rust.evaluateInput(baselineInput);
      const baselineTs = evaluateElementsReferencePayload(fixture.elements, options);
      expect(baselineRust).not.toHaveProperty("inspectionResult");
      expect(baselineTs).not.toHaveProperty("inspectionResult");
      const index = { role: "index" } as const;
      const left = { role: "left" } as const;
      const right = { role: "right" } as const;
      for (const [line, token, path, value, expression, subtree] of [
        [3, "items", [], 7, "items[0 + 1]", [[[], 7], [[index], 1], [[index, left], 0], [[index, right], 1]]],
        [3, "[", [], 7, "items[0 + 1]", [[[], 7], [[index], 1], [[index, left], 0], [[index, right], 1]]],
        [3, "]", [], 7, "items[0 + 1]", [[[], 7], [[index], 1], [[index, left], 0], [[index, right], 1]]],
        [3, "+", [index], 1, "0 + 1", [[[], 1], [[left], 0], [[right], 1]]],
        [3, "0", [index, left], 0, "0", [[[], 0]]],
        [4, "length", [], 2, "items.length", [[[], 2]]],
        [5, "slots", [index], 1, "slots[0]", [[[], 1], [[index], 0]]]
      ] as const) {
        const selected = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) });
        expect(selected?.selector).toMatchObject({ mode: "ordered", targetPath: path });
        const selector = selected!.selector!;
        const witness = readDslEvaluationResult(selected!, evaluationPayloadToResult(baselineRust));
        expect(witness).toMatchObject({ kind: "number", value: line === 4 ? 2 : 7 });
        const input = buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: selector });
        expect(input.bindingVersions).toEqual(baselineInput.bindingVersions);
        const native = await rust.evaluateInput(input);
        const ts = evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector });
        for (const [actual, baseline] of [[native, baselineRust], [ts, baselineTs]] as const) {
          const { inspectionResult, ...ordinary } = actual;
          expect(ordinary).toEqual(baseline);
          expect(inspectionResult?.status).toBe("ok");
          if (inspectionResult?.status !== "ok") throw new Error(`missing selected inspection ${token}`);
          expect(inspectionResult.nodes.map(node => [node.path, node.value.value])).toEqual(subtree);
          const rows = readDslScalarInspectionRows(doc, selected!, inspectionResult, witness!);
          expect(rows?.[0]).toEqual({ expression, value: { kind: "number", value } });
          const [first, ...rest] = inspectionResult.nodes;
          const wrong = { ...inspectionResult, nodes: [first!, ...rest.map(node => ({ ...node, path: [{ role: "else" } as const] }))] };
          if (rest.length) expect(readDslScalarInspectionRows(doc, selected!, wrong, witness!)).toBeNull();
        }
        if (token === "+") {
          const wrong = { ...selector, targetPath: [{ role: "index", index: 0 }] } as unknown as ScalarInspectionSelector;
          const malformed = await rust.evaluateInput({ ...input, inspectionSelector: wrong });
          expect(malformed).toEqual(baselineRust);
        }
      }
    } finally { rust.dispose(); }
  }, 90_000);

  it.each([
    ["carry", ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
      "  next count = count + 1", "}", "const result: number = items[0 + 1]"],
    "items", "items[0 + 1]", [["items[0 + 1]", 7], ["0 + 1", 1], ["0", 0], ["1", 1]]],
    ["mapped length", ["const mapped: number[] = for item in items { item + 10 }",
      "const result: number = mapped.length"], "length", "mapped.length", [["mapped.length", 2]]],
    ["empty length", ["const empty: number[] = []", "const result: number = empty.length"],
      "length", "empty.length", [["empty.length", 0]]],
    ["duplicate length", ["const duplicate: number[] = [7, 7, 7]", "const result: number = duplicate.length"],
      "length", "duplicate.length", [["duplicate.length", 3]]],
    ...["-1", "0.5", "2", "0 / 0"].map(index => ["invalid " + index,
      ["const result: number = items[" + index + "]"], "items", "items[" + index + "]", null] as const)
  ] as const)("keeps the actual ordered route and authored evidence for %s", async (label, tail, token, expression, rows) => {
    const lines = ["nui 1", "const items: number[] = [2, 7]", ...tail];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const authored = lines.at(-1)!;
    const character = authored.indexOf(token);
    const selected = queryDslEvaluationResult(doc, { line: lines.length - 1, character });
    const start = authored.indexOf(expression);
    const rootSpan = { start, end: start + expression.length };
    expect(selected).toMatchObject({
      token: { from: lines.slice(0, -1).join("\n").length + 1 + character,
        to: lines.slice(0, -1).join("\n").length + 1 + character + token.length },
      expression, selector: { mode: "ordered", rootSpan, targetSpan: rootSpan, targetPath: [] }
    });
    const selector = selected!.selector!;
    if (selector.mode !== "ordered") throw new Error("missing executed-version selector");
    const baselineInput = buildRustEvaluationInput(fixture.elements, options);
    const captureOptions = { ...options, inspectionSelector: selector };
    const input = buildRustEvaluationInput(fixture.elements, captureOptions);
    expect(input).toEqual({ ...baselineInput, inspectionSelector: selector });
    expect(input.bindingVersions).toBeDefined();
    expect(input.scalarProgram).toBeUndefined();
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing selected immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      for (const [actual, baseline] of [
        [evaluateElementsReferencePayload(fixture.elements, captureOptions), evaluateElementsReferencePayload(fixture.elements, options)],
        [await rust.evaluateInput(input), await rust.evaluateInput(baselineInput)]
      ] as const) {
        const { inspectionResult, ...canonical } = actual;
        expect(canonical).toEqual(baseline);
        expect(baseline).not.toHaveProperty("inspectionResult");
        const evaluation = evaluationPayloadToResult(actual);
        const witness = readDslEvaluationResult(selected!, evaluation);
        const publication = evaluation.computedScalarBindingVersions?.get(selector.versionId);
        if (!rows) {
          expect(witness).toBeNull();
          expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
          expect(publication).toMatchObject({
            status: "poisoned", statementId: selector.statementId, bindingId: selector.bindingId,
            evaluation: { status: "error", type: { kind: "number" },
              issueCode: label === "invalid 0 / 0" ? "evaluation-divide-by-zero" : "evaluation-collection-index-invalid" }
          });
          continue;
        }
        expect(actual.errors).toEqual([]);
        expect(witness).toEqual({ kind: "number", value: rows[0][1] });
        expect(publication).toMatchObject({ status: "executed", statementId: selector.statementId,
          bindingId: selector.bindingId, evaluation: { status: "ok", value: witness } });
        const index = { role: "index" };
        const paths = [[], [index], [index, { role: "left" }], [index, { role: "right" }]];
        expect(inspectionResult).toEqual({ selector, status: "ok", ownerRoot: witness,
          nodes: rows.map(([row, value], i) => {
            const column = authored.indexOf(row, start);
            return { path: paths[i], span: { start: column, end: column + row.length }, value: { kind: "number", value } };
          }) });
        expect(readDslScalarInspectionRows(doc, selected!, inspectionResult, witness!)).toEqual(
          rows.map(([expression, value]) => ({ expression, value: { kind: "number", value } })));
      }
    } finally { await rust.dispose(); }
  }, 90_000);

  it.each([["items.length", 2, "geometryProperty"], ["items[1]", 7, "collectionIndex"]] as const)(
    "never captures the drawable root %s, even when canonical geometry uses it", async (term, y, kind) => {
      const line = `point Guide = coordinate(x: 1, y: ${term})`;
      const fixture = fixtureFromSource(["nui 1", "const items: number[] = [2, 7]", line].join("\n"), true);
      expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      const input = buildRustEvaluationInput(fixture.elements, options);
      const id = fixture.elements.find(element => element.name === "Guide")!.id;
      const span = { start: line.indexOf(term), end: line.indexOf(term) + term.length };
      expect(input.scalarExpressionPayload?.numericBindings).toContainEqual(expect.objectContaining({
        elementId: id, parameterKey: "y", typedExpression: expect.objectContaining({ kind, span })
      }));
      const selector = { mode: "ordered", ownerKind: "drawableNumeric", elementId: id,
        parameterKey: "y", rootSpan: span, targetSpan: span, targetPath: [] } as const;
      expect(queryDslDrawableNumericEvaluationResult(fixture.compiled!.doc, { line: 2, character: span.end - 1 })).toBeNull();
      const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing selected immutable Rust stdio");
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
      try {
        for (const [result, baseline] of [
          [evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }),
            evaluateElementsReferencePayload(fixture.elements, options)],
          [await rust.evaluateInput({ ...input, inspectionSelector: selector }), await rust.evaluateInput(input)]
        ] as const) {
          expect(baseline.errors).toEqual([]);
          expect(baseline.computedGeometry).toContainEqual(expect.objectContaining({ name: "Guide", x: 1, y }));
          const { inspectionResult, ...canonical } = result;
          expect(canonical).toEqual(baseline);
          expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
        }
      } finally { await rust.dispose(); }
    }, 90_000
  );

  it("inspects falsy aliases and a mapped external read, but not an unreached index", async () => {
    const lines = [
      "nui 1", "const values: number[] = [1, 5]",
      "const mapped: number[] = for item in values { item + 10 }",
      "const chosen: number = mapped[1]", "const never: boolean = false and (values[99] > 0)",
      "const flags: boolean[] = [true, false]", "const flagAlias: boolean[] = flags",
      "const off: boolean = flagAlias[1]", 'const texts: string[] = ["x", ""]',
      "const textAlias: string[] = texts", "const emptyText: string = textAlias[1]"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing selected immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      for (const [line, token, value] of [
        [3, "mapped", { kind: "number", value: 15 }],
        [7, "flagAlias", { kind: "boolean", value: false }],
        [10, "textAlias", { kind: "string", value: "" }],
        [4, "values", null]
      ] as const) {
        const selected = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) })!;
        expect(selected?.selector?.mode).toBe("ordered");
        const selector = selected.selector!;
        const ts = evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector });
        const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: selector }));
        for (const result of [ts, native]) {
          expect(result.errors).toEqual([]);
          if (value === null) {
            expect(result.inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
            const publication = evaluationPayloadToResult(result).computedScalarBindings?.get(selected.owner.bindingId);
            expect(publication).toMatchObject({ status: "ok", value: { kind: "boolean", value: false } });
          } else {
            expect(result.inspectionResult).toMatchObject({ status: "ok", ownerRoot: value, nodes: [
              { path: [], value }, { path: [{ role: "index" }], value: { kind: "number", value: 1 } }
            ] });
          }
        }
      }
    } finally { rust.dispose(); }
  }, 90_000);

});

describe("#1939 selected scalar inspection through production Rust stdio", () => {
  it.each([false, true])("captures reached typed nodes without changing canonical output (ordered=%s)", async ordered => {
    const lines = [
      "nui 1", "const a: number = 100", "const b: number = 125",
      ...(ordered ? [
        "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"
      ] : []),
      "const result: number = abs(a - b)"
    ];
    const ownerLine = lines.length - 1;
    // Geometry demands the scalar before normal scalar finalization. This
    // reaches the existing persistent ordinary resolver's suspend/resume path.
    if (!ordered) lines.push("point P = coordinate(x: result, y: 0)");
    const fixture = fixtureFromSource(lines.join("\n"));
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const target = queryDslEvaluationResult(doc, { line: ownerLine, character: 7 })!;
    expect(target.requiresExecutionOrdering).toBe(ordered);
    const proof = target.owner;
    const version = doc.bindingVersions!.versionsById.get(proof.versionId)!;
    const address = {
      bindingId: proof.bindingId, sourceOrder: version.sourceOrder, rootSpan: { start: 23, end: 33 },
      targetPath: [], targetSpan: { start: 23, end: 33 }
    };
    const selector: ScalarInspectionSelector = ordered
      ? { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId }
      : { ...address, mode: "ordinary" };
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: selector });
    expect(Boolean(input.bindingVersions)).toBe(ordered);
    expect(Boolean(input.scalarProgram)).toBe(!ordered);
    expect(input.inspectionSelector).toEqual(selector);

    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) {
      throw new Error("The selected suite requires its immutable prebuilt evaluation_stdio");
    }
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(baseline).not.toHaveProperty("inspectionResult");
      for (const malformed of [null, { ...selector, extra: true }, { ...selector, targetPath: [{ role: "argument", index: -1 }] }]) {
        const response = await rust.evaluateInput({ ...input, inspectionSelector: malformed as unknown as ScalarInspectionSelector });
        expect(response).not.toHaveProperty("inspectionResult");
        expect(response).toEqual(baseline);
      }
      if (!ordered) expect(baseline.computedGeometry).toContainEqual(expect.objectContaining({
        kind: "point", name: "P", x: 25, y: 0
      }));
      const inspected = await rust.evaluateInput(input);
      const { inspectionResult, ...canonical } = inspected;
      expect(canonical).toEqual(baseline);
      const expected: Extract<ScalarInspectionResult, { status: "ok" }> = {
        status: "ok", selector, ownerRoot: { kind: "number", value: 25 },
        nodes: [
          { path: [], span: { start: 23, end: 33 }, value: { kind: "number", value: 25 } },
          { path: [{ role: "argument", index: 0 }], span: { start: 27, end: 32 }, value: { kind: "number", value: -25 } },
          { path: [{ role: "argument", index: 0 }, { role: "left" }], span: { start: 27, end: 28 }, value: { kind: "number", value: 100 } },
          { path: [{ role: "argument", index: 0 }, { role: "right" }], span: { start: 31, end: 32 }, value: { kind: "number", value: 125 } }
        ]
      };
      expect(inspectionResult).toEqual(expected);
      expect(evaluationPayloadToResult(inspected).inspectionResult).toEqual(expected);
      const corrupted = { ...expected, status: "ok" as const, nodes: [...expected.nodes, expected.nodes[0]!] };
      expect(evaluationPayloadToResult({ ...inspected, inspectionResult: corrupted }).inspectionResult).toBeUndefined();
      expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(expected);
      const operand = {
        ...selector,
        targetPath: [{ role: "argument", index: 0 }, { role: "left" }],
        targetSpan: { start: 27, end: 28 }
      };
      const actualOperand = (await rust.evaluateInput({ ...input, inspectionSelector: operand as ScalarInspectionSelector })).inspectionResult;
      expect(actualOperand?.status).toBe("ok");
      if (actualOperand?.status === "ok") expect(actualOperand.nodes.map(row => row.value.value)).toEqual([100]);
      for (const extra of [{ extra: true }, { "\n": '"\\\n'.repeat(67_000) }]) {
        const malformedRole = {
          ...operand, targetPath: [{ role: "argument", index: 0 }, { role: "left", ...extra }]
        };
        const rejectedRole = await rust.evaluateInput({
          ...input, inspectionSelector: malformedRole as unknown as ScalarInspectionSelector
        });
        expect.soft(rejectedRole).not.toHaveProperty("inspectionResult");
        expect.soft(rejectedRole).toEqual(baseline);
      }
      const wrongMode: ScalarInspectionSelector = ordered
        ? { ...address, mode: "ordinary" }
        : { ...address, mode: "ordered", versionId: proof.versionId, statementId: proof.statementId };
      const rejected = await rust.evaluateInput({ ...input, inspectionSelector: wrongMode });
      expect(rejected.inspectionResult).toEqual({ selector: wrongMode, status: "unavailable", reason: "not-provable" });
    } finally {
      rust.dispose();
    }
  }, 90_000);
});

it.each([false, true])("#1939 Rust short circuit publishes the right side only if executed (%s)", async left => {
  const fixture = fixtureFromSource(`nui 1\nconst left: boolean = ${left}\nconst result: boolean = left and (2 < 3)`);
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const queried = queryDslEvaluationResult(doc, { line: 2, character: 29 });
  expect(queried?.selector?.targetPath).toEqual([]);
  const input = buildRustEvaluationInput(fixture.elements, { ...optionsFor(fixture), inspectionSelector: queried!.selector });
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !isAbsolute(path)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
  try {
    const result = (await rust.evaluateInput(input)).inspectionResult;
    expect(result?.status).toBe("ok");
    if (result?.status !== "ok") throw new Error("No inspected Rust nodes");
    expect(result.nodes.map(row => row.value.value)).toEqual(left ? [true, true, true, true, 2, 3] : [false, false]);
    expect(result.nodes.some(row => row.path[0]?.role === "right")).toBe(left);
  } finally {
    rust.dispose();
  }
});

it.each([true, false])("#1940 value-if preserves the Rust and TS result and only publishes the reached arm (%s)", async condition => {
  const line = `const result: number = if (${condition}) { 2 + 3 } else { 8 + 9 }`;
  const fixture = fixtureFromSource(["nui 1", line].join("\n"));
  const compiled = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const root = queryDslEvaluationResult(compiled, { line: 1, character: line.indexOf("if") });
  expect(root?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const selected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: root!.selector }));
    const { inspectionResult, ...canonical } = selected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing value-if inspection proof");
    const role = condition ? "then" : "else";
    expect(inspectionResult.nodes.map(x => [x.path[0]?.role, x.value.value])).toEqual(condition
      ? [[undefined, 5], ["condition", true], [role, 5], [role, 2], [role, 3]]
      : [[undefined, 17], ["condition", false], [role, 17], [role, 8], [role, 9]]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: root!.selector }).inspectionResult)
      .toEqual(inspectionResult);
    const unreachable = queryDslEvaluationResult(compiled, {
      line: 1, character: condition ? line.lastIndexOf("+") : line.indexOf("+")
    });
    expect(unreachable?.selector?.targetPath).toEqual([{ role: condition ? "else" : "then" }]);
    const noArm = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, {
      ...options, inspectionSelector: unreachable!.selector
    }));
    expect(noArm.inspectionResult).toMatchObject({ status: "unavailable", reason: "not-provable" });
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each(["7", "none"])("#1940 coalesce emits no optional row and only observes the fallback when reached (%s)", async optional => {
  const line = "const result: number = inp ?? (30 + 3)";
  const fixture = fixtureFromSource(`nui 1\nconst inp: number? = ${optional}\n${line}`);
  const options = optionsFor(fixture);
  const doc = fixture.compiled!.doc;
  expect(queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("inp") })).toBeNull();
  const target = queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("??") });
  expect(target?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing coalesce inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(optional === "none" ? [33, 33, 33, 30, 3] : [7]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  ["const picked: choice(left, right) = @left", "match picked { @left => 5 @right => 42 }", [5, 5], 0],
  ["const picked: choice(left, right) = @right", "match picked { @left => 5 @right => 42 }", [42, 42], 1],
  ["const picked: number? = 7", "match picked { some value => value + 3 none => 0 }", [10, 10, 7, 3], 0],
  ["const picked: number? = none", "match picked { some value => value + 3 none => 0 }", [0, 0], 1]
] as const)("#1940 match keeps only the evaluated arm, including optional binder (%s)", async (declaration, expression, values, arm) => {
  const line = `const result: number = ${expression}`;
  const fixture = fixtureFromSource(["nui 1", declaration, line].join("\n"));
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const target = queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("match") });
  expect(target?.selector?.targetPath).toEqual([]);
  expect(queryDslEvaluationResult(doc, { line: 2, character: line.indexOf("picked") })).toBeNull();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing match inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(values);
    expect(inspectionResult.nodes.slice(1).every(row => row.path[0]?.role === "arm" && row.path[0].index === arm)).toBe(true);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([false, true])("#1940 reached optional some binder resolves later geometry without changing canonical output (ordered=%s)", async ordered => {
  const line = "const result: number = match picked { some value => value + AB#length none => 0 }";
  const lines = ["nui 1", "const picked: number? = 7", ...(ordered ? [
    "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}"
  ] : []), line,
  "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)", "line AB = segment(start: A, end: B)",
  "point Probe = coordinate(x: result, y: 0)"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const target = queryDslEvaluationResult(doc, { line: lines.indexOf(line), character: line.indexOf("+") });
  expect(target?.requiresExecutionOrdering).toBe(ordered);
  expect(target?.selector?.targetPath).toEqual([{ role: "arm", index: 0 }]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const inspected = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: target!.selector }));
    const { inspectionResult, ...canonical } = inspected;
    expect(canonical).toEqual(base);
    expect(canonical.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Probe", x: 12 }));
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing binder inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual([12, 7, 5]);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: target!.selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it("#1940 publishes nested shadowed match arms only after a forward scalar dependency resolves", async () => {
  const line = "const result: number = match outer { some value => value + (match inner { some value => value + later none => 80 }) none => 90 }";
  const fixture = fixtureFromSource([
    "nui 1", "const outer: number? = 7", "const inner: number? = 3", line,
    "const later: number = 5", "point Probe = coordinate(x: result, y: 0)"
  ].join("\n"));
  const options = optionsFor(fixture);
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 3, character: line.indexOf("match") });
  expect(target?.requiresExecutionOrdering).toBe(false);
  expect(target?.selector?.targetPath).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const selected = { ...options, inspectionSelector: target!.selector };
    const { inspectionResult, ...canonical } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, selected));
    expect(canonical).toEqual(base);
    expect(canonical.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Probe", x: 15 }));
    expect(inspectionResult?.status).toBe("ok");
    if (inspectionResult?.status !== "ok") throw new Error("Missing nested binder inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual([15, 15, 7, 8, 8, 8, 3, 5]);
    expect(evaluateElementsReferencePayload(fixture.elements, selected).inspectionResult).toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  [false, "B#x", "x", [3]],
  [false, "B#y", "y", [4]],
  [false, "AB#length", "length", [5]],
  [false, "AB#end#x", "x", [3]],
  [false, "distance(A, B)", "distance", [5]],
  [false, "angle(A, Up)", "angle", [90]],
  [false, "distance(AB#start, C)", "distance", [7]],
  [false, "distance(Arc#center, C)", "distance", [7]],
  [false, "lineDistance(E, H)", "lineDistance", [3]],
  [false, "lineAngle(H#start, V#end)", "lineAngle", [90]],
  [false, "pathDistance(point2: Q, path: Long, point1: P)", "pathDistance", [50]],
  [false, "abs(AB#length - 10)", "abs", [5, -5, 5, 10]],
  [true, "loc#x", "x", [3]],
  [true, "edge#length", "length", [5]],
  [true, "fresh#x", "x", [3]],
  [true, "segmentValue#length", "length", [5]],
  [true, "distance(A, fresh)", "distance", [5]]
] as const)("#2149 observes actual geometry expression values (ordered=%s, %s)", async (ordered, expr, token, values) => {
  const line = `const result: number = ${expr}`;
  const lines = [
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 3, y: 4)",
    "point Up = coordinate(x: 0, y: 1)",
    "point C = coordinate(x: 0, y: 7)",
    "line AB = segment(start: A, end: B)",
    "line H = segment(start: A, end: (1, 0))",
    "line V = segment(start: A, end: Up)",
    "point E = coordinate(x: 10, y: 3)",
    "line Long = segment(start: A, end: (100, 0))",
    "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
    "point P = coordinate(x: 20, y: 0)",
    "point Q = coordinate(x: 70, y: 0)",
    ...(ordered ? [
      "const loc: point = B", "const edge: line = AB",
      "const fresh: point = coordinate(x: 3, y: 4)",
      "const segmentValue: line = segment(start: A, end: B)",
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : []),
    line
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  const plainInput = buildRustEvaluationInput(fixture.elements, options);
  expect(Boolean(plainInput.bindingVersions)).toBe(ordered);
  expect(Boolean(plainInput.scalarProgram)).toBe(!ordered);
  const target = queryDslEvaluationResult(fixture.compiled!.doc, {
    line: lines.length - 1, character: line.lastIndexOf(token)
  });
  expect(target?.requiresExecutionOrdering).toBe(ordered);
  if (/^[A-Za-z]+#/.test(expr)) {
    const last = line.lastIndexOf(token), physical = lines.slice(0, -1).join("\n").length + 1;
    expect(target?.token).toEqual({ from: physical + last, to: physical + last + token.length });
    expect(queryDslEvaluationResult(fixture.compiled!.doc, {
      line: lines.length - 1, character: last - 1
    })).toBeNull();
  }
  expect(target?.selector?.targetPath).toEqual([]);
  const selector = target!.selector!;
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const baseline = await rust.evaluateInput(plainInput);
    const selected = await rust.evaluateInput({ ...plainInput, inspectionSelector: selector });
    const { inspectionResult, ...canonical } = selected;
    expect(canonical).toEqual(baseline);
    expect(inspectionResult).toMatchObject({ status: "ok", selector, ownerRoot: { kind: "number", value: values[0] } });
    if (inspectionResult?.status !== "ok") throw new Error("Missing geometry inspection proof");
    expect(inspectionResult.nodes.map(row => row.value.value)).toEqual(values);
    const rows = readDslScalarInspectionRows(fixture.compiled!.doc, target!, inspectionResult, {
      kind: "number", value: values[0]
    });
    expect(rows?.map(row => row.expression)).toEqual(values.length === 1 ? [expr] : [expr, "AB#length - 10", "AB#length", "10"]);
    if (expr.startsWith("fresh#") || expr.startsWith("segmentValue#")) {
      expect(target!.authored?.node).toMatchObject({
        kind: "geometryProperty", elementId: null,
        geometryValueOccurrence: { instancePath: [] }
      });
    }
    if (/^(distance|angle|lineDistance|lineAngle|pathDistance)\(/.test(expr)) {
      const child: ScalarInspectionSelector = { ...selector, targetPath: [{ role: "argument", index: 0 }] };
      const result = await rust.evaluateInput({ ...plainInput, inspectionSelector: child });
      expect(result.inspectionResult).toMatchObject({ status: "unavailable", reason: "not-provable" });
    }
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  "distance(Arc.center, B)",
  "distance(Line#center, B)",
  "lineAngle(Arc#center, Line#end)"
])("does not widen the authored center operand to %s", expression => {
  const source = [
    "nui 1", "point B = coordinate(x: 0, y: 7)",
    "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90)",
    "line Line = segment(start: (0, 0), end: (10, 0))",
    `const value: number = ${expression}`
  ].join("\n");
  const checked = compileFreshCanonicalText(source, true);
  expect(checked.status).toBe("fatal");
  expect(checked.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
});

it.each([
  ["hidden", "line Edge = segment(start: A, end: B)", "Edge#length", 5],
  ["disabled", "line Edge = segment(start: A, end: (1/0, 0))", "Edge#length", null],
  ["failed", "line Edge = segment(start: A, end: A)", "lineDistance(B, Edge)", null],
  ["degenerate tangent", "line Edge = segment(start: A, end: A)", "lineAngle(Edge#start, Edge#end)", null],
  ["forward", "", "Later#length", 5],
  ["unrelated failure", "point Broken = coordinate(x: 1 / 0, y: 0)", "distance(A, B)", 5],
  ["unreached", "", "if (false) { distance(A, B) } else { 12 }", null],
  ["reached", "", "if (true) { distance(A, B) } else { 12 }", 5],
  ["off path", "line Edge = segment(start: A, end: (100, 0))", "pathDistance(path: Edge, point1: A, point2: B)", null]
] as const)("#2149 requires a reached successful result (%s)", async (scenario, declaration, expression, value) => {
  const line = `const result: number = ${expression}`;
  const fixture = fixtureFromSource([
    "nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    declaration, line, "point Out = coordinate(x: result, y: 0)",
    ...(scenario === "forward" ? ["line Later = segment(start: A, end: B)"] : [])
  ].join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(item => item.severity === "error")).toEqual([]);
  const token = scenario === "hidden" || scenario === "disabled" || scenario === "forward" ? "length" :
    scenario === "failed" ? "lineDistance" : scenario === "degenerate tangent" ? "lineAngle" :
      scenario === "off path" ? "pathDistance" : "distance";
  const target = queryDslEvaluationResult(fixture.compiled!.doc, { line: 4, character: line.indexOf(token) });
  const selector = target?.selector;
  expect(selector).toBeDefined();
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input.scalarProgram).toBeDefined();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(input);
    const { inspectionResult, ...canonical } = await rust.evaluateInput({ ...input, inspectionSelector: selector });
    expect(canonical).toEqual(base);
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(inspectionResult);
    if (value === null) {
      expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
    } else {
      expect(inspectionResult).toMatchObject({
        selector, status: "ok", nodes: [{ value: { kind: "number", value } }]
      });
      expect(base.computedGeometry).toContainEqual(expect.objectContaining({ kind: "point", name: "Out", x: value, y: 0 }));
    }
    if (scenario === "unrelated failure") expect(base.errors).not.toHaveLength(0);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  "point P = coordinate(x: 3, y: 4)",
  "const P: point = coordinate(x: 3, y: 4)"
])("#2149 excludes same-document Module exports without disabling local geometry (%s)", async declaration => {
  const lines = [
    "nui 1",
    "module M() {", `  ${declaration}`, "  export { P: P }", "}",
    "instance Use = M()",
    "point A = coordinate(x: 0, y: 0)",
    "namespace G {",
    "  point B = coordinate(x: 3, y: 4)",
    "  const local: number = distance(A, B)",
    "}",
    "const externalCall: number = distance(A, Use.P)",
    "const externalProperty: number = Use.P#x"
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  expect(doc.moduleRuntimeContext).toBeUndefined();
  const local = queryDslEvaluationResult(doc, { line: 9, character: lines[9]!.indexOf("distance") });
  expect(local?.selector).toBeDefined();
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input.bindingVersions).toBeDefined();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const base = await rust.evaluateInput(input);
    const tsBase = evaluateElementsReferencePayload(fixture.elements, options);
    const selectors = [[11, "distance", 5], [12, "#x", 3]] as const;
    for (const [line, token, value] of selectors) {
      const at = lines[line]!.indexOf(token) + (token === "#x" ? 1 : 0);
      expect(queryDslEvaluationResult(doc, { line, character: at })).toBeNull();
      const proof = queryDslEvaluationResult(doc, { line, character: 7 })!.owner;
      const version = doc.bindingVersions!.versionsById.get(proof.versionId);
      if (version?.kind !== "declare" || !version.initializer) throw new Error("Missing exact compiled owner");
      const selector: ScalarInspectionSelector = {
        mode: "ordered", bindingId: proof.bindingId, statementId: proof.statementId, versionId: proof.versionId,
        sourceOrder: version.sourceOrder, rootSpan: version.initializer.span, targetSpan: version.initializer.span, targetPath: []
      };
      const noInspection = { selector, status: "unavailable", reason: "not-provable" };
      const { inspectionResult: rustProof, ...rustCanon } = await rust.evaluateInput({ ...input, inspectionSelector: selector });
      const { inspectionResult: tsProof, ...tsCanon } = evaluateElementsReferencePayload(fixture.elements, {
        ...options, inspectionSelector: selector
      });
      expect(rustProof).toEqual(noInspection);
      expect(tsProof).toEqual(noInspection);
      expect(rustCanon).toEqual(base);
      expect(tsCanon).toEqual(tsBase);
      for (const payload of [rustCanon, tsCanon]) {
        expect(payload.computedScalarBindings).toContainEqual(expect.objectContaining({
          bindingId: proof.bindingId, evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
        }));
      }
    }
    const selector = local!.selector!;
    const checked = (await rust.evaluateInput({ ...input, inspectionSelector: selector })).inspectionResult;
    expect(checked).toMatchObject({
      selector, status: "ok", nodes: [{ path: [], value: { kind: "number", value: 5 } }]
    });
    expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
      .toEqual(checked);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([false, true])("#2148 inspects only the typed coordinate slot applied by a successful geometry attempt (ordered=%s)", async ordered => {
  const lines = [
    "nui 1",
    "const n: number = 2",
    "const a: number = 100",
    ...(ordered ? [
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : []),
    "namespace G {",
    "  point P = coordinate(x: n + 3, y: n * 4)",
    "  point Q = coordinate(x: n + 3, y: n + 3)",
    "  point Opaque = coordinate(x: abs(a - 125), y: n - 2)",
    "  point Disabled = coordinate(x: n + 3, y: 1/0)",
    "  point Broken = coordinate(x: n + 3, y: n / (n - 2))",
    "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"));
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const targetFor = (point: string, expr: string, offset = 0) => {
    const line = lines.findIndex(text => text.includes(`point ${point} =`));
    const column = lines[line]!.indexOf(expr) + offset;
    const target = queryDslDrawableNumericEvaluationResult(doc, { line, character: column });
    expect(target, point).not.toBeNull();
    return target!;
  };
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const input = buildRustEvaluationInput(fixture.elements, options);
    const noSelector = await rust.evaluateInput(input);
    expect(noSelector).not.toHaveProperty("inspectionResult");
    expect(noSelector.computedGeometry).toContainEqual(expect.objectContaining({ name: "P", x: 5, y: 8 }));
    expect(noSelector.computedGeometry).toContainEqual(expect.objectContaining({ name: "Q", x: 5, y: 5 }));
    expect(noSelector.computedGeometry).toContainEqual(expect.objectContaining({ name: "Opaque", x: 25, y: 0 }));
    expect(noSelector.computedGeometry.some(shape => shape.name === "Disabled" || shape.name === "Broken")).toBe(false);
    if (ordered) {
      expect(JSON.stringify(noSelector.computedScalarBindingVersions)).toContain('"value":1');
    }
    for (const [target, applied, selected, text] of [
      [targetFor("P", "n + 3", 2), 5, 5, "n + 3"],
      [targetFor("P", "n * 4", 4), 8, 4, "4"],
      [targetFor("Q", "y: n + 3", 5), 5, 5, "n + 3"],
      [targetFor("Opaque", "a - 125", 2), 25, -25, "a - 125"],
      [targetFor("Opaque", "n - 2", 2), 0, 0, "n - 2"]
    ] as const) {
      const { selector } = target;
      expect(selector.mode).toBe(ordered ? "ordered" : "ordinary");
      const prepared = buildRustEvaluationInput(fixture.elements, { ...options, inspectionSelector: selector });
      expect(prepared.inspectionSelector).toEqual(selector);
      const inspected = await rust.evaluateInput(prepared);
      const { inspectionResult, ...normal } = inspected;
      expect(normal).toEqual(noSelector);
      expect(inspectionResult).toMatchObject({
        selector, status: "ok", ownerRoot: { kind: "number", value: applied },
        nodes: expect.arrayContaining([expect.objectContaining({ path: [], value: { kind: "number", value: selected } })])
      });
      expect(inspectionResult?.status === "ok" && inspectionResult.nodes[0]?.value.value).toBe(selected);
      expect(evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(inspectionResult);
      expect(readDslScalarInspectionRows(doc, target, evaluationPayloadToResult(inspected).inspectionResult)?.[0])
        .toEqual({ expression: text, value: { kind: "number", value: selected } });
    }
    const x = targetFor("P", "n + 3", 2).selector;
    for (const [selector, limit] of [
      [targetFor("Disabled", "n + 3", 2).selector, undefined],
      [targetFor("Broken", "n + 3", 2).selector, undefined],
      [{ ...x, elementId: "unknown-point" }, undefined],
      [{ ...x, mode: ordered ? "ordinary" : "ordered" }, undefined],
      [{ ...x, targetSpan: { start: 1, end: 4 } }, undefined],
      [x, 0]
    ] as const) {
      const result = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, {
        ...options, ...(limit === undefined ? {} : { evaluationLimitIndex: limit }), inspectionSelector: selector
      }));
      expect(result.inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
    }
    const selected = fixture.elements.find(element => element.id === x.elementId)!;
    expect(selected.type).toBe("freePoint");
    const selectedInput = input.elements.find(element => element.id === x.elementId)!;
    // Keep the canonical per-ID source-order evidence; only the actual element visit is repeated.
    const duplicate = { ...input, elements: [...input.elements, selectedInput], inspectionSelector: x };
    expect(duplicate.elements.filter(element => element.id === x.elementId)).toHaveLength(2);
    const unavailable = { selector: x, status: "unavailable", reason: "not-provable" };
    if (ordered) {
      // The ordered wire refuses duplicate identities before any attempt.
      await expect(rust.evaluateInput(duplicate)).rejects.toThrow("elementSourceOrders must cover every input element");
    } else {
      expect((await rust.evaluateInput(duplicate)).inspectionResult).toEqual(unavailable);
    }
    const tsOrder = options.evaluationOrder ?? fixture.elements.map(element => element.id);
    const duplicateTs = evaluateElementsReferencePayload(fixture.elements, {
      ...options, evaluationOrder: [...tsOrder, x.elementId], inspectionSelector: x
    });
    expect(duplicateTs.inspectionResult).toEqual(unavailable);

    for (const invalid of [
      { ...x, sourceOrder: 0 }, { ...x, parameterKey: "radius" }, { ...x, ownerKind: "other" },
      { ...x, targetPath: Array.from({ length: 20_000 }, () => ({ role: "left" as const })) },
      { ...x, elementId: "🧵".repeat(262_145) }
    ]) {
      const result = await rust.evaluateInput({ ...input, inspectionSelector: invalid as unknown as ScalarInspectionSelector });
      expect(result).toEqual(noSelector);
    }
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  ["no-program", "3", "4", 3, 4],
  ["ordinary-program", "-2.5", "1e2", -2.5, 100],
  ["ordered", "0", "0", 0, 0]
] as const)("#2148 observes actual plain coordinate x/y once through Rust stdio (%s)", async (mode, x, y, xValue, yValue) => {
  const point = `  point P = coordinate(x: ${x}, y: ${y})`;
  const lines = [
    "nui 1",
    ...(mode === "ordered" ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "namespace G {", point, `  point Q = coordinate(x: ${x}, y: ${y})`,
    "  point Disabled = coordinate(x: 7, y: 1/0)", "}"
  ];
  const f = fixtureFromSource(lines.join("\n"));
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  expect(f.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const input = buildRustEvaluationInput(f.elements, options);
  expect(!!input.scalarProgram).toBe(mode === "ordinary-program");
  expect(!!input.bindingVersions).toBe(mode === "ordered");
  const prebuilt = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof prebuilt !== "string" || !isAbsolute(prebuilt)) throw new Error("Missing exact immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuilt });
  try {
    const base = await rust.evaluateInput(input);
    expect(base.inspectionResult).toBeUndefined();
    expect(base.computedGeometry).toContainEqual(expect.objectContaining({ name: "P", kind: "point", x: xValue, y: yValue }));
    const find = (name: string, key: "x" | "y") => {
      const line = lines.findIndex(text => text.includes(`point ${name} =`));
      const character = lines[line]!.indexOf(`${key}: `) + 3;
      return queryDslDrawableNumericLiteralEvaluationResult(doc, { line, character })!;
    };
    for (const [name, key, expected] of [["P", "x", xValue], ["P", "y", yValue], ["Q", "x", xValue]] as const) {
      const target = find(name, key);
      const { selector } = target;
      const request = buildRustEvaluationInput(f.elements, { ...options, inspectionSelector: selector });
      expect(request.inspectionSelector).toEqual(selector);
      const { inspectionResult, ...unmodified } = await rust.evaluateInput(request);
      expect(unmodified).toEqual(base);
      const value = { kind: "number", value: expected };
      expect(inspectionResult).toEqual({ selector, status: "ok", ownerRoot: value,
        nodes: [{ path: [], span: selector.rootSpan, value }] });
      expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(inspectionResult);
      expect(readDslDrawableNumericLiteralInspectionRows(doc, target,
        evaluationPayloadToResult({ ...unmodified, inspectionResult }).inspectionResult))
        .toEqual([{ expression: key === "x" ? x : y, value }]);
    }
    const disabled = find("Disabled", "x").selector;
    const checked = await rust.evaluateInput({ ...input, inspectionSelector: disabled });
    expect(checked.inspectionResult).toEqual({ selector: disabled, status: "unavailable", reason: "not-provable" });
    const selected = find("P", "x").selector;
    const wrongMode = { ...selected, mode: mode === "ordered" ? "ordinary" : "ordered" } as const;
    expect((await rust.evaluateInput({ ...input, inspectionSelector: wrongMode })).inspectionResult)
      .toEqual({ selector: wrongMode, status: "unavailable", reason: "not-provable" });
    if (mode === "no-program") {
      const selectedElement = input.elements.find(element => element.id === selected.elementId)!;
      const duplicate = await rust.evaluateInput({ ...input,
        elements: [...input.elements, selectedElement], inspectionSelector: selected });
      expect(duplicate.inspectionResult).toEqual({ selector: selected, status: "unavailable", reason: "not-provable" });
      const broken = await rust.evaluateInput({ ...input,
        elements: input.elements.map(element => element.id === selected.elementId ? { ...element, y: { kind: "expression", expression: "1/0" } } : element),
        inspectionSelector: selected });
      expect(broken.computedGeometry.some(shape => shape.name === "P")).toBe(false);
      expect(broken.inspectionResult).toEqual({ selector: selected, status: "unavailable", reason: "not-provable" });
    }
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([false, true])("#2148 reads the applied polar/between/label typed slot in the actual stdio route (ordered=%s)", async ordered => {
  const lines = [
    "nui 1", "const n: number = 2",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "namespace G {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
    "  point P = polar(from: A, angle: n * 45, distance: n + 3)",
    "  point Q = between(start: A, end: B, ratio: n / 4)",
    "  point R = between(start: A, end: B, distance: n + 3)",
    '  text L = label(text: "probe", anchor: A, size: n * 3, angleDeg: n * 15)',
    "  point D = between(start: A, end: A, distance: n + 3)",
    '  text Bad = label(text: "probe", anchor: A, size: n - 2)', "}"
  ];
  const f = fixtureFromSource(lines.join("\n"));
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  expect(f.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("Missing exact immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: bin });
  const build = (inspectionSelector?: ScalarInspectionSelector) =>
    buildRustEvaluationInput(f.elements, { ...options, ...(inspectionSelector ? { inspectionSelector } : {}) });
  const targetFor = (name: string, valueText: string, offset: number) => {
    const line = lines.findIndex(text => text.includes(` ${name} =`));
    return queryDslDrawableNumericEvaluationResult(doc, { line, character: lines[line]!.indexOf(valueText) + offset })!;
  };
  try {
    const normal = await rust.evaluateInput(build());
    expect(normal.inspectionResult).toBeUndefined();
    const polar = normal.computedGeometry.find(x => x.name === "P");
    if (polar?.kind !== "point") throw new Error("missing computed polar point");
    expect(polar.x).toBeCloseTo(0, 10);
    expect(polar.y).toBeCloseTo(5, 10);
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "Q", kind: "point", x: 5, y: 0 }));
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "R", kind: "point", x: 5, y: 0 }));
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "L", kind: "text", fontSize: 6, angleDeg: 30 }));
    expect(normal.computedGeometry.some(x => x.name === "D" || x.name === "Bad")).toBe(false);
    for (const [name, expression, offset, key, root, chosen, token] of [
      ["P", "n * 45", 2, "angleDeg", 90, 90, "n * 45"],
      ["P", "n + 3", 2, "distance", 5, 5, "n + 3"],
      ["Q", "n / 4", 2, "ratio", 0.5, 0.5, "n / 4"],
      ["R", "n + 3", 2, "distance", 5, 5, "n + 3"],
      ["L", "n * 3", 2, "fontSize", 6, 6, "n * 3"],
      ["L", "n * 15", 4, "angleDeg", 30, 15, "15"]
    ] as const) {
      const target = targetFor(name, expression, offset);
      const { selector } = target;
      expect(selector).toMatchObject({ ownerKind: "drawableNumeric", parameterKey: key,
        mode: ordered ? "ordered" : "ordinary" });
      const request = build(selector);
      expect(request.inspectionSelector).toEqual(selector);
      const result = await rust.evaluateInput(request);
      const { inspectionResult, ...rest } = result;
      expect(rest).toEqual(normal);
      expect(inspectionResult).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: root } });
      expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(inspectionResult);
      expect(readDslScalarInspectionRows(doc, target, evaluationPayloadToResult(result).inspectionResult)?.[0])
        .toEqual({ expression: token, value: { kind: "number", value: chosen } });
    }
    const ratio = targetFor("Q", "n / 4", 2).selector;
    const wrongKey = { ...ratio, parameterKey: "distance" as const };
    const wrongKind = { ...ratio, parameterKey: "fontSize" as const };
    for (const selector of [wrongKey, wrongKind, targetFor("D", "n + 3", 2).selector, targetFor("Bad", "n - 2", 2).selector]) {
      const expected = { selector, status: "unavailable", reason: "not-provable" };
      expect((await rust.evaluateInput(build(selector))).inspectionResult).toEqual(expected);
      expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(expected);
    }
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([false, true])("#2148 inspects static drawable properties and call values in the same typed parameter attempt (ordered=%s)", async ordered => {
  const lines = ["nui 1", "const offset: number = 2",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []), "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 3, y: 4)",
    "  point U = coordinate(x: 0, y: 1)", "  line AB = segment(start: A, end: B)",
    "  point C = coordinate(x: offset + AB#length, y: B#x + B#y)",
    "  point K = coordinate(x: offset + distance(A, B), y: distance(AB#start, B))",
    "  point P = polar(from: A, angle: angle(A, U), distance: AB#length)",
    '  text L = label(text: "probe", anchor: A, size: AB#length)',
    "  point Disabled = coordinate(x: 3, y: 1/0)",
    "  point Failed = coordinate(x: 3, y: Disabled#y)", "}"
  ];
  const f = fixtureFromSource(lines.join("\n"), true);
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  expect(f.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const prebuilt = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof prebuilt !== "string" || !isAbsolute(prebuilt)) throw new Error("Missing exact immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuilt });
  const targetAt = (name: string, term: string, offset = 0) => {
    const line = lines.findIndex(text => text.includes(` ${name} =`));
    return queryDslDrawableNumericEvaluationResult(doc, { line, character: lines[line]!.indexOf(term) + offset })!;
  };
  try {
    const input = buildRustEvaluationInput(f.elements, options);
    expect(Boolean(input.bindingVersions)).toBe(ordered);
    const normal = await rust.evaluateInput(input);
    expect(normal.inspectionResult).toBeUndefined();
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "C", x: 7, y: 7 }));
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "K", x: 7, y: 5 }));
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "L", fontSize: 5 }));
    for (const [name, term, offset, owner, expected, row] of [
      ["C", "length", 0, 7, 5, "AB#length"], ["C", "B#x", 2, 7, 3, "B#x"], ["C", "B#y", 2, 7, 4, "B#y"],
      ["K", "distance(A", 0, 7, 5, "distance(A, B)"], ["K", "distance(AB", 0, 5, 5, "distance(AB#start, B)"],
      ["P", "angle(A", 0, 90, 90, "angle(A, U)"], ["L", "length", 0, 5, 5, "AB#length"]
    ] as const) {
      const target = targetAt(name, term, offset);
      expect(target).not.toBeNull();
      const { selector } = target;
      expect(selector.mode).toBe(ordered ? "ordered" : "ordinary");
      const result = await rust.evaluateInput({ ...input, inspectionSelector: selector });
      const { inspectionResult, ...other } = result;
      expect(other).toEqual(normal);
      expect(inspectionResult).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: owner },
        nodes: [{ path: [], value: { kind: "number", value: expected } }] });
      expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
        .toEqual(inspectionResult);
      expect(readDslScalarInspectionRows(doc, target, evaluationPayloadToResult(result).inspectionResult)?.[0])
        .toEqual({ expression: row, value: { kind: "number", value: expected } });
    }

    const blocked = targetAt("Failed", "Disabled#y", "Disabled#".length).selector;
    expect((await rust.evaluateInput({ ...input, inspectionSelector: blocked })).inspectionResult)
      .toEqual({ selector: blocked, status: "unavailable", reason: "not-provable" });
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each([
  ["Module", ["module M() {", "  point P = coordinate(x: 3, y: 4)", "  export { P: P }", "}", "instance Use = M()"], "Use.P#y"],
  ["immutable", ["const Imm: point = coordinate(x: 3, y: 4)"], "Imm#y"]
] as const)("#2148 rejects direct forged inspection of a %s operand without changing actual geometry", async (kind, definitions, operand) => {
  const point = `point C = coordinate(x: 3, y: ${operand})`;
  const lines = ["nui 1", ...definitions, "point A = coordinate(x: 3, y: 4)", point, "point D = coordinate(x: 3, y: A#y)"];
  const f = fixtureFromSource(lines.join("\n"), true);
  const doc = f.compiled!.doc;
  expect(f.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(queryDslDrawableNumericEvaluationResult(doc, { line: lines.indexOf(point), character: point.lastIndexOf("y") })).toBeNull();
  expect(queryDslDrawableNumericEvaluationResult(doc, { line: lines.length - 1, character: lines.at(-1)!.lastIndexOf("y") }))
    .not.toBeNull();
  const index = doc.statements.findIndex(statement => statement.name === "C");
  const id = doc.statementMap!.elementIdByStatementIndex.get(index)!;
  const entry = kind === "Module"
    ? doc.materializedNumericBindings?.find(item => item.elementId === id && item.binding.parameterKey === "y")?.binding
    : doc.numericBindings?.get(`${index}:y`);
  if (kind === "Module") expect(doc.numericBindings?.has(`${index}:y`) ?? false).toBe(false);
  expect(entry?.typedExpression?.kind).toBe("geometryProperty");
  const span = entry!.typedExpression!.span;
  const selector: ScalarInspectionSelector = {
    ownerKind: "drawableNumeric", elementId: id, parameterKey: "y",
    mode: doc.bindingVersions?.requiresExecutionOrdering ? "ordered" : "ordinary",
    rootSpan: span, targetSpan: span, targetPath: []
  };
  const options = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, options);
  const prebuilt = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof prebuilt !== "string" || !isAbsolute(prebuilt)) throw new Error("Missing exact immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuilt });
  try {
    const normal = await rust.evaluateInput(input);
    expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "C", x: 3, y: 4 }));
    const { inspectionResult, ...other } = await rust.evaluateInput({ ...input, inspectionSelector: selector });
    expect(other).toEqual(normal);
    expect(inspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
    const ts = evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector });
    expect(ts.computedGeometry).toContainEqual(expect.objectContaining({ name: "C", x: 3, y: 4 }));
    expect(ts.inspectionResult).toEqual(inspectionResult);
  } finally {
    await rust.dispose();
  }
}, 90_000);

it.each(["no-program", "ordinary-program", "ordered"] as const)(
  "#2148 observes the six remaining bare flat literal inputs through the real stdio evaluator (%s)", async mode => {
    const lines = ["nui 1",
      ...(mode === "ordinary-program" ? ["const n: number = 2"] : []),
      ...(mode === "ordered" ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"] : []),
      "namespace G {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
      "  point P = polar(from: A, angle: 90, distance: 5)", "  point Q = between(start: A, end: B, ratio: 0.5)",
      "  point R = between(start: A, end: B, distance: 5)",
      '  text L = label(text: "probe", anchor: A, size: 6, angleDeg: -30)',
      "  point D = between(start: A, end: A, distance: 5)",
      '  text Bad = label(text: "probe", anchor: A, size: 0, angleDeg: -30)',
      "  point Off = polar(from: A, angle: 90, distance: 1/0)", "}"
    ];
    const f = fixtureFromSource(lines.join("\n"));
    const doc = f.compiled!.doc;
    const options = optionsFor(f);
    expect(f.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const input = buildRustEvaluationInput(f.elements, options);
    expect(Boolean(input.scalarProgram)).toBe(mode === "ordinary-program");
    expect(Boolean(input.bindingVersions)).toBe(mode === "ordered");
    const bin = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof bin !== "string" || !isAbsolute(bin)) throw new Error("Missing exact immutable stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: bin });
    const at = (name: string, field: string) => {
      const line = lines.findIndex(text => text.includes(` ${name} =`));
      return queryDslDrawableNumericLiteralEvaluationResult(doc, { line,
        character: lines[line]!.indexOf(field + ": ") + field.length + 2 })!;
    };
    try {
      const normal = await rust.evaluateInput(input);
      expect(normal.inspectionResult).toBeUndefined();
      const polar = normal.computedGeometry.find(geometry => geometry.name === "P");
      if (polar?.kind !== "point") throw new Error("missing polar point");
      expect(polar.x).toBeCloseTo(0, 10);
      expect(polar.y).toBeCloseTo(5, 10);
      expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "Q", x: 5, y: 0 }));
      expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "R", x: 5, y: 0 }));
      expect(normal.computedGeometry).toContainEqual(expect.objectContaining({ name: "L", fontSize: 6, angleDeg: -30 }));
      for (const [name, field, key, expected] of [
        ["P", "angle", "angleDeg", 90], ["P", "distance", "distance", 5],
        ["Q", "ratio", "ratio", 0.5], ["R", "distance", "distance", 5],
        ["L", "size", "fontSize", 6], ["L", "angleDeg", "angleDeg", -30]
      ] as const) {
        const target = at(name, field);
        const { selector } = target;
        expect(selector).toMatchObject({ ownerKind: "drawableNumericLiteral", parameterKey: key, targetPath: [] });
        const result = await rust.evaluateInput({ ...input, inspectionSelector: selector });
        const { inspectionResult, ...rest } = result;
        const value = { kind: "number", value: expected };
        expect(rest).toEqual(normal);
        expect(inspectionResult).toEqual({ status: "ok", selector, ownerRoot: value,
          nodes: [{ path: [], span: selector.rootSpan, value }] });
        expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
          .toEqual(inspectionResult);
        expect(readDslDrawableNumericLiteralInspectionRows(doc, target, evaluationPayloadToResult(result).inspectionResult))
          .toEqual([{ expression: String(expected), value }]);
      }
      const ratio = at("Q", "ratio").selector;
      for (const selector of [
        { ...ratio, parameterKey: "distance" as const },
        { ...ratio, parameterKey: "fontSize" as const },
        at("D", "distance").selector, at("Bad", "angleDeg").selector, at("Off", "angle").selector
      ]) {
        const expected = { status: "unavailable", selector, reason: "not-provable" };
        expect((await rust.evaluateInput({ ...input, inspectionSelector: selector })).inspectionResult).toEqual(expected);
        expect(evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }).inspectionResult)
          .toEqual(expected);
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000
);

it.each(["no-program", "ordinary", "ordered"] as const)("#2187 reads canonical point results on actual Rust stdio (%s)", async mode => {
  const lines = [
    "nui 1", ...(mode === "no-program" ? [] : ["const n: number = 2"]),
    ...(mode === "ordered" ? [
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"
    ] : []),
    "namespace G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 100, y: 40)",
    "  point Ratio = between(start: A, end: B, ratio: 0.25)",
    "  point Same = coordinate(x: 25, y: 10)",
    "  point Polar = polar(from: A, angle: 0, distance: 10)",
    "  point Hidden = coordinate(x: -2.5, y: 0)",
    "  point Disabled = coordinate(x: 8, y: 1/0)",
    ...(mode === "no-program" ? [] : ["  point Error = coordinate(x: n / 0, y: 0)"]),
    "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"));
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const opts = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, opts);
  expect(input.inspectionSelector).toBeUndefined();
  expect(!!input.scalarProgram).toBe(mode === "ordinary");
  expect(!!input.bindingVersions).toBe(mode === "ordered");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing selected immutable stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const id = (name: string) => {
    const line = lines.findIndex(source => source.includes("point " + name + " ="));
    const character = lines[line]!.indexOf(name) + name.length;
    const target = queryDslPointEvaluationResult(fixture.compiled!.doc, { line, character });
    expect(target?.elementId).toBeDefined();
    return target!.elementId;
  };
  try {
    const rustResult = evaluationPayloadToResult(await rust.evaluateInput(input));
    const tsResult = evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, opts));
    expect(id("Ratio")).not.toBe(id("Same"));
    for (const result of [rustResult, tsResult]) {
      for (const [name, x, y] of [["Ratio", 25, 10], ["Same", 25, 10], ["Polar", 10, 0], ["Hidden", -2.5, 0]] as const) {
        expect(result.computedGeometry.get(id(name))).toMatchObject({ kind: "point", elementId: id(name), x, y });
        expect(pointEvaluationResultRows(result, id(name))).toEqual([
          { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
        ]);
      }
      expect(result.effectiveVisibleElementIds?.has(id("Hidden"))).toBe(true);
      expect(pointEvaluationResultRows(result, id("Disabled"))).toBeNull();
      if (mode !== "no-program") {
        expect(result.errors.some(e => e.elementId === id("Error"))).toBe(true);
        expect(pointEvaluationResultRows(result, id("Error"))).toBeNull();
      }
    }
    const limitedOptions = { ...opts, evaluationLimitIndex: 0 };
    const limitedInput = buildRustEvaluationInput(fixture.elements, limitedOptions);
    for (const result of [
      evaluationPayloadToResult(await rust.evaluateInput(limitedInput)),
      evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements, limitedOptions))
    ]) {
      expect(pointEvaluationResultRows(result, id("Ratio"))).toBeNull();
    }
  } finally {
    await rust.dispose();
  }
}, 90_000);

describe("#2171 explicit Module primitive inspection", () => {
  const sample = [
    'module Sample(val: number = 77, flag: boolean = true, word: string = "default") {',
    "  const InternalAnswer: number = val + 1",
    "  const InternalActive: boolean = flag",
    "  const InternalLabel: string = word",
    "  const secret: number = 999",
    "  export { answer: InternalAnswer, active: InternalActive, label: InternalLabel }",
    "}"
  ];
  it.each([false, true] as const)(
    "uses the authored instance and existing capture wire (graph=%s)", async withGraph => {
    const roles = true;
    const first = (name: string) => `First.${name}`;
    const second = "Second.answer";
    const ctor = withGraph ? "lib::Sample" : "Sample";
    const failing = withGraph ? "lib::Fail" : "Fail";
    const scope = ["module Fail(val: number) {", "  point P = coordinate(x: val / 0, y: 0)", "}"];
    const lines = [
      "nui 1", "const caller: number = 10", "const val: number = 7",
      ...(withGraph ? [] : [...sample, ...scope]),
      `instance First = ${ctor}(val: abs(caller - 20), flag: false, word: "")`,
      `instance Second = ${ctor}(val: 20)`,
      `const Number: number = ${first("answer")} + ${second}`,
      `const Active: boolean = ${first("active")}`, `const Label: string = ${first("label")}`,
      `instance Default = ${ctor}()`, `instance Shorthand = ${ctor}(val)`, `instance Zero = ${ctor}(val: 0)`,
      "if (false) {", `  instance Off = ${ctor}(val: 54)`, "}",
      `instance Failed = ${failing}(val: 55)`,
      "if (false) {", `  instance Unreached = ${ctor}(val: 56)`, "}"
    ];
    // Imports are required to precede the root's declarations.
    if (withGraph) lines.splice(1, 0, 'import "./parts.nui" as lib');
    const source = lines.join("\n");
    const compileGraph = async () => {
      const root = { kind: "root-current" as const, sourceRevision: 7, normalizedSource: source,
        documentId: documentIdFromHost("file:///2171/main.nui") };
      const imported = ["nui 1", "export " + sample[0], ...sample.slice(1), "export " + scope[0], ...scope.slice(1)].join("\n");
      const graph = await buildMultiDocumentImportGraph({
        root, declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: roles,
        loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
          kind: "dependency-saved", documentId: documentIdFromHost("file:///2171/parts.nui"),
          normalizedSource: imported, savedSourceFingerprint: savedSourceFingerprintFromHost("#2171 owner")
        } }) }
      });
      const artifact = graph.nodes.get(root.documentId)!.artifact;
      const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: roles }));
      expect(context.valid).toBe(true);
      const compiled = compileDslDocument(source, { preparsed: artifact.parsed,
        assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: root.sourceRevision, stagedRootScalarReferenceRoles: roles, moduleRuntimeContext: context });
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      if (!isLastGoodDslDocument(compiled)) throw new Error("missing exact graph compilation");
      return compiled;
    };
    const compiled = withGraph ? await compileGraph() : fixtureFromSource(source, roles).compiled!.doc!;
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      const instanceId = (name: string) => {
        const index = lines.findIndex(line => line.trimStart().startsWith("instance " + name) &&
          [" ", "("].includes(line.trimStart()["instance ".length + name.length]!));
        const statement = compiled.statements.findIndex(item => item.kind === "moduleInstance" && item.line === index + 1);
        const matches = [...compiled.moduleMaterialization!.originByRuntimeElementId].filter(([, origin]) =>
          origin.kind === "moduleInstance" && origin.sourceStatementIndex === statement);
        expect(matches, name).toHaveLength(1);
        return matches[0]![0];
      };
      const baselineOptions = { ...options };
      const baselineInput = buildRustEvaluationInput(elements, baselineOptions);
      const baseTs = evaluateElementsReferencePayload(elements, baselineOptions);
      const baseRust = await rust.evaluateInput(baselineInput);
      for (const payload of [baseTs, baseRust]) {
        expect(payload).not.toHaveProperty("inspectionResult");
        for (const name of ["First", "Second", "Default", "Shorthand"]) {
          const id = instanceId(name);
          expect(payload.evaluatedElementIds).toContain(id);
          expect(payload.effectiveEnabledElementIds).toContain(id);
          expect(payload.instanceBaseGeometry?.filter(entry => entry.instanceId === id)).toEqual([{ instanceId: id, geometry: [] }]);
        }
        expect(payload.effectiveVisibleElementIds).toContain(instanceId("Second"));
        expect(payload.instanceBaseGeometry?.some(entry => entry.instanceId === instanceId("Failed"))).toBe(false);
        expect(payload.errors.some(error => error.message.includes("0での除算"))).toBe(true);
      }
      const lookup = (lineText: string, anchor: string, delta = 0) => {
        const line = lines.findIndex(text => text.trimStart().startsWith(lineText));
        expect(line).toBeGreaterThan(0);
        const character = lines[line]!.lastIndexOf(anchor);
        expect(character).toBeGreaterThanOrEqual(0);
        return queryDslEvaluationResult(compiled, { line, character: character + delta });
      };
      const cases = [
        ["instance First", "abs", { kind: "number", value: 10 }, "abs(caller - 20)", "First"],
        ["instance First", "caller", { kind: "number", value: 10 }, "caller", "First"],
        ["instance First", "-", { kind: "number", value: -10 }, "caller - 20", "First"],
        ["instance First", "20", { kind: "number", value: 20 }, "20", "First"],
        ["instance First", "false", { kind: "boolean", value: false }, "false", "First"],
        ["instance First", '""', { kind: "string", value: "" }, '""', "First"],
        ["instance Shorthand", "val", { kind: "number", value: 7 }, "val", "Shorthand"],
        ["instance Zero", "0", { kind: "number", value: 0 }, "0", "Zero"],
        ["const Number", first("answer"), { kind: "number", value: 11 }, first("answer"), "First"],
        ["const Number", second, { kind: "number", value: 21 }, second, "Second"],
        ["const Active", first("active"), { kind: "boolean", value: false }, first("active"), "First"],
        ["const Label", first("label"), { kind: "string", value: "" }, first("label"), "First"]
      ] as const;
      for (const [line, anchor, value, expression, instance] of cases) {
        const target = lookup(line, anchor);
        expect(target?.selector, anchor).toBeDefined();
        expect(target?.selectedModuleInstanceIds).toEqual([instanceId(instance)]);
        if (!target?.selector) throw new Error("missing admitted selection for " + anchor);
        const selectedOptions = { ...options, inspectionSelector: target.selector };
        const input = buildRustEvaluationInput(elements, selectedOptions);
        expect(input).toEqual({ ...baselineInput, inspectionSelector: target.selector });
        for (const [payload, baseline] of [
          [evaluateElementsReferencePayload(elements, selectedOptions), baseTs],
          [await rust.evaluateInput(input), baseRust]
        ] as const) {
          const { inspectionResult, ...unchanged } = payload;
          expect(unchanged).toEqual(baseline);
          const evaluated = evaluationPayloadToResult(payload, target.selectedModuleInstanceIds);
          const owner = readDslEvaluationResult(target, evaluated);
          expect(owner, anchor).not.toBeNull();
          const rows = readDslScalarInspectionRows(compiled, target, inspectionResult, owner ?? undefined);
          expect(rows?.[0]).toEqual({ expression, value });
          if (anchor === "abs") expect(rows).toEqual([
            { expression: "abs(caller - 20)", value: { kind: "number", value: 10 } },
            { expression: "caller - 20", value: { kind: "number", value: -10 } },
            { expression: "caller", value: { kind: "number", value: 10 } },
            { expression: "20", value: { kind: "number", value: 20 } }
          ]);
          const extra = payload.instanceBaseGeometry?.find(entry => entry.instanceId === instanceId(instance));
          if (!extra) throw new Error("missing chosen terminal fixture entry");
          expect(() => evaluationPayloadToResult({ ...payload, instanceBaseGeometry: [
            ...payload.instanceBaseGeometry ?? [], extra
          ]}, target.selectedModuleInstanceIds)).toThrow(/selected Module/);
        }
      }
      for (const [line, anchor] of [["instance Off", "54"], ["instance Failed", "55"], ["instance Unreached", "56"]] as const) {
        const target = lookup(line, anchor);
        if (!target) continue; // Conditional owners may be rejected before dispatch.
        expect(target.selector).toBeDefined();
        const selectedOpts = { ...options, inspectionSelector: target.selector };
        for (const payload of [evaluateElementsReferencePayload(elements, selectedOpts),
          await rust.evaluateInput(buildRustEvaluationInput(elements, selectedOpts))]) {
          expect(readDslEvaluationResult(target, evaluationPayloadToResult(payload))).toBeNull();
        }
      }
      const limited = lookup("instance Second", "20")!;
      const limitedOpts = { ...options, evaluationLimitIndex: 0, inspectionSelector: limited.selector };
      for (const payload of [evaluateElementsReferencePayload(elements, limitedOpts),
        await rust.evaluateInput(buildRustEvaluationInput(elements, limitedOpts))]) {
        expect(readDslEvaluationResult(limited, evaluationPayloadToResult(payload))).toBeNull();
      }
      if (withGraph) expect(lookup("const Number", "+")).toBeNull();
      expect(lookup("instance Default", "()")).toBeNull();
      expect(lookup("instance First", "flag:")).toBeNull();
      expect(lookup("const Number", first("answer"), -1)?.moduleExport).toBeUndefined();
      expect(lookup("const Number", first("answer"), first("answer").length)?.moduleExport).toBeDefined();
      if (roles) {
        const atReceiver = lookup("const Number", first("answer"));
        const atMember = lookup("const Number", first("answer"), "First.".length);
        expect(atMember?.token).toEqual(atReceiver?.token);
        expect(atMember?.selector).toEqual(atReceiver?.selector);
        expect(atMember?.selectedModuleInstanceIds).toEqual([instanceId("First")]);
        expect(source.slice(atMember!.token.from, atMember!.token.to)).toBe(first("answer"));
      }
    } finally {
      await rust.dispose();
    }
  }, 30000);
});

describe("#2172 definition-local primitive inspection", () => {
  it.each([false, true])("proves the one selected binding and all nested receipts (graph=%s)", async withGraph => {
    const lines = [
      "nui 1", ...(withGraph ? ['import "./parts.nui" as lib'] : []),
      'module M(value: number, flag: boolean, word: string) {',
      "  const Local: number = value + 1", "  const Flag: boolean = flag",
      "  const Text: string = word", "}",
      "module Outer() {", '  instance Inner = M(value: 10, flag: false, word: "")', "}",
      "instance Only = Outer()",
      ...(withGraph ? ["instance Imported = lib::M()"] : [])
    ];
    const source = lines.join("\n");
    const compile = async () => {
      if (!withGraph) return fixtureFromSource(source).compiled!.doc!;
      const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
        documentId: documentIdFromHost("file:///2172/main.nui") };
      const graph = await buildMultiDocumentImportGraph({ root, declarationContributors: [moduleDeclarationContributor],
        loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///2172/parts.nui"),
          normalizedSource: "nui 1\nexport module M() {\n  const Local: number = 99\n}",
          savedSourceFingerprint: savedSourceFingerprintFromHost("#2172 foreign same-name M")
        } }) } });
      const artifact = graph.nodes.get(root.documentId)!.artifact;
      const moduleRuntimeContext = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
      expect(moduleRuntimeContext.valid).toBe(true);
      return compileDslDocument(source, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
        sourceRevision: root.sourceRevision, moduleRuntimeContext });
    };
    const compiled = await compile();
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing valid local/graph fixture");
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const elements = compiled.document.elements;
    const path: unknown = inject("rustStdioParityBinaryPath" as never);
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust evaluator");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      const baseline = buildRustEvaluationInput(elements, options);
      const baseTS = evaluateElementsReferencePayload(elements, options);
      const baseRust = await rust.evaluateInput(baseline);
      for (const [token, expected, value] of [
        ["Local", "value + 1", { kind: "number", value: 11 }],
        ["+", "value + 1", { kind: "number", value: 11 }],
        ["value", "value", { kind: "number", value: 10 }],
        ["Flag", "flag", { kind: "boolean", value: false }],
        ["Text", "word", { kind: "string", value: "" }]
      ] as const) {
        const line = lines.findIndex(text => text.trimStart().startsWith("const ") && text.includes(token));
        const target = queryDslEvaluationResult(compiled, { line, character: lines[line]!.indexOf(token) });
        expect(target?.selectedModuleInstanceIds, token).toEqual(
          compiled.moduleMaterialization!.instanceBaseGeometrySnapshots.slice(0, 2).map(s => s.instanceId));
        if (!target?.selector || !target.selectedModuleInstanceIds) throw new Error("missing selected local scalar");
        const selected = { ...options, inspectionSelector: target.selector };
        const input = buildRustEvaluationInput(elements, selected);
        expect(input).toEqual({ ...baseline, inspectionSelector: target.selector });
        for (const [payload, normal] of [
          [evaluateElementsReferencePayload(elements, selected), baseTS],
          [await rust.evaluateInput(input), baseRust]
        ] as const) {
          const { inspectionResult, ...unselected } = payload;
          expect(unselected).toEqual(normal);
          const result = evaluationPayloadToResult(payload, target.selectedModuleInstanceIds);
          const root = readDslEvaluationResult(target, result);
          const rows = readDslScalarInspectionRows(compiled, target, inspectionResult, root ?? undefined);
          expect(rows?.[0]).toEqual({ expression: expected, value });
          const [ancestor, local] = target.selectedModuleInstanceIds;
          const receipt = payload.instanceBaseGeometry?.find(entry => entry.instanceId === ancestor && ancestor !== local);
          if (!receipt) throw new Error("nested ancestor receipt missing");
          for (const kind of ["duplicate", "missing"] as const) {
            const base = payload.instanceBaseGeometry ?? [];
            const entries = kind === "duplicate" ? [...base, receipt] : base.filter(entry => entry !== receipt);
            expect(() => evaluationPayloadToResult({ ...payload, instanceBaseGeometry: entries },
              target.selectedModuleInstanceIds)).toThrow(/selected Module/);
          }
          expect(readDslEvaluationResult(target, { ...result, effectiveEnabledElementIds: new Set([local!]) })).toBeNull();
        }
      }
    } finally {
      await rust.dispose();
    }
  }, 30000);
});

it("#2172 does not publish an observed local if the owning Module never completes", async () => {
  const variants = [
    { call: "if (false) {\n  instance Only = M(value: 10)\n}", body: [], limit: undefined },
    { call: "instance Only = M(value: 10)", body: ["  point Broken = coordinate(x: value / 0, y: 0)"], limit: undefined },
    { call: "instance Only = M(value: 10)", body: [], limit: 0 }
  ];
  const path: unknown = inject("rustStdioParityBinaryPath" as never);
  if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
  try {
    for (const { call, body, limit } of variants) {
      const source = ["nui 1", "module M(value: number) {", "  const Local: number = value + 1",
        ...body, "}", call].join("\n");
      const compiled = fixtureFromSource(source).compiled!.doc!;
      const target = queryDslEvaluationResult(compiled, { line: 2, character: 9 });
      if (call.startsWith("if (false)") && !target) {
        // Disabled owners may be rejected before dispatch when no local lowering exists.
        expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
        continue;
      }
      expect(target?.selector, call + " / " + body.join()).toBeDefined();
      const elements = compiled.document.elements;
      const options = { ...buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: limit }),
        inspectionSelector: target!.selector };
      for (const payload of [evaluateElementsReferencePayload(elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(elements, options))]) {
        expect(readDslEvaluationResult(target!, evaluationPayloadToResult(payload)), call).toBeNull();
      }
    }
  } finally {
    await rust.dispose();
  }
}, 30000);

describe("#2178 interpolation and explicit geometry IDs", () => {
  it.each(["n+3", "n + 3", "n+ 3", "n +3", "2+3"])("evaluates authored label with %s", async expression => {
    const source = ["nui 1", "const n: number = 2", "const flag: boolean = false",
      'text T = label(text: "prefix ${' + expression + '} / ${flag}", anchor: none, size: 3)'].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    if (compiled.status === "fatal") throw new Error("expected an evaluable typed label");
    const d = compiled.doc;
    const { elements } = d.document;
    const options = buildEvaluationOptions({ compiledDocument: d, evaluationLimitIndex: d.document.evaluationLimitIndex });
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      const ts = evaluateElementsReferencePayload(elements, options);
      const ru = await rust.evaluateInput(buildRustEvaluationInput(elements, options));
      for (const result of [ts, ru]) {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry).toContainEqual(expect.objectContaining({ name: "T", text: "prefix 5 / false" }));
      }
    } finally {
      await rust.dispose();
    }
  });

  it("carries compact typed label bindings and exact physical ranges through the production wire", async () => {
    const raw = ["nui 1", "// 幅のメモ", "const n: number = 2", "const flag: boolean = false",
      "text T = label(", '  text: "prefix ${n+3} / ${flag}",',
      "  anchor: none, size: 3", ")"].join("\r\n");
    const compiled = compileFreshCanonicalText(raw);
    expect(compiled.diagnostics).toEqual([]);
    if (compiled.status === "fatal") throw new Error("expected the compact authored label to compile");
    const d = compiled.doc;
    const { elements } = d.document;
    const textElement = elements.find(element => element.name === "T")!;
    const n = d.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "n");
    const flag = d.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "flag");
    expect(n).toMatchObject({ kind: "typed", name: "n" });
    expect(flag).toMatchObject({ kind: "typed", name: "flag" });
    expect(n?.id).not.toBe(flag?.id);
    const [template] = [...(d.textTemplates?.values() ?? [])];
    expect(template?.raw).toBe("prefix ${n+3} / ${flag}");
    const holes = template!.segments.filter(segment => segment.kind === "hole");
    expect(holes.map(hole => hole.holeKind)).toEqual(["number", "boolean"]);
    const [numberHole, boolHole] = holes;
    if (numberHole?.holeKind !== "number" || boolHole?.holeKind !== "boolean") throw new Error("expected both typed holes");
    const { start, end } = numberHole.contentSpan;
    const logical = d.spans.sourceMap.statements.find(statement => statement.logicalText.startsWith("text T = label"))!;
    expect(logical.logicalText.slice(start, end)).toBe("n+3");
    const spans = (a: number, b: number) => ({ start: start + a, end: start + b });
    expect(numberHole.expression).toMatchObject({
      kind: "binary", operator: "+", span: spans(0, 3), type: { kind: "number" },
      left: { kind: "reference", name: "n", bindingId: n!.id, nameSpan: spans(0, 1), span: spans(0, 1) },
      right: { kind: "numberLiteral", value: 3, span: spans(2, 3) }
    });
    expect(boolHole.expression).toMatchObject({ kind: "reference", name: "flag", bindingId: flag!.id, type: { kind: "boolean" } });
    const op = tokenizeScalarExpression(logical.logicalText, { start, end }).tokens.find(token => token.kind === "operator");
    expect(op).toEqual({ kind: "operator", value: "+", span: spans(1, 2) });
    const normalized = raw.replaceAll("\r\n", "\n");
    const physicalStart = normalized.indexOf("n+3");
    for (const [a, b, expected] of [[0, 1, "n"], [1, 2, "+"], [2, 3, "3"], [0, 3, "n+3"]] as const) {
      const projection = physicalSpanForLogicalRange(d.spans.sourceMap, logical, spans(a, b));
      expect(projection?.segments).toEqual([{ from: physicalStart + a, to: physicalStart + b }]);
      expect(projection?.segments.map(range => normalized.slice(range.from, range.to)).join("")).toBe(expected);
    }
    expect(template?.dependencies).toEqual([
      expect.objectContaining({ bindingId: n!.id, elementId: textElement.id, span: spans(0, 1) }),
      expect.objectContaining({ bindingId: flag!.id, elementId: textElement.id, span: boolHole.contentSpan })
    ]);
    const options = buildEvaluationOptions({ compiledDocument: d, evaluationLimitIndex: d.document.evaluationLimitIndex });
    const prepared = prepareRustEvaluation(elements, options);
    expect(prepared.rustEligible).toBe(true);
    expect(prepared.input).not.toHaveProperty("inspectionSelector");
    expect(prepared.input?.textTemplates).toEqual([{
      elementId: textElement.id,
      segments: [
        { kind: "literal", cooked: "prefix " },
        { kind: "hole", holeKind: "number", expression: numberHole.expression },
        { kind: "literal", cooked: " / " },
        { kind: "hole", holeKind: "boolean", expression: boolHole.expression }
      ]
    }]);
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      for (const evaluated of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(prepared.input)]) {
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedGeometry).toContainEqual(expect.objectContaining({ elementId: textElement.id, text: "prefix 5 / false" }));
      }
    } finally {
      await rust.dispose();
    }
  });

  it("evaluates compact precedence and raw geometry on both independent engines", async () => {
    const cases = [
      ["n+3", "5"], ["n-3", "-1"], ["n*3", "6"], ["n/2", "1"], ["n%3", "2"],
      ["n^3", "8"], ["n+3*2", "8"], ["幅+3", "5"], ["-n+3", "1"], ["n^3^2", "512"],
      ["AB#length", "5"], ["AB#length-1", "4"], ["2+3", "5"]
    ];
    const source = ["nui 1", "const n: number = 2", "const 幅: number = 2",
      "point A = coordinate(x: 0, y: 0, id: n+3)", "point B = coordinate(x: 3, y: 4)",
      "line AB = segment(start: n+3, end: B)",
      ...cases.map(([expression], index) => 'text T' + index + ' = label(text: "${' + expression + '}", anchor: none, size: 3)')
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      expect(fixture.elements.find(element => element.name === "A")?.id).toBe("n+3");
      const line = fixture.elements.find(element => element.name === "AB")!;
      expect(line).toMatchObject({ startPoint: { pointId: "n+3" } });
      const templateFor = (expression: string) => {
        const index = cases.findIndex(([value]) => value === expression);
        const id = fixture.elements.find(element => element.name === "T" + index)!.id;
        return input.textTemplates?.find(template => template.elementId === id);
      };
      expect(templateFor("2+3")?.segments).toEqual([{ kind: "hole", holeKind: "numeric", raw: "2+3" }]);
      expect(templateFor("AB#length")?.segments).toMatchObject([{
        kind: "hole", holeKind: "number", expression: { kind: "geometryProperty", property: "length", elementId: line.id }
      }]);
      for (const evaluated of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
        expect(evaluated.errors).toEqual([]);
        for (const [index, [expression, expected]] of cases.entries()) {
          const elementId = fixture.elements.find(element => element.name === "T" + index)!.id;
          expect(evaluated.computedGeometry, expression).toContainEqual(expect.objectContaining({ elementId, text: expected }));
        }
      }
    } finally {
      await rust.dispose();
    }
  });

  it("does not use raw interpolation to hide an unresolved typed binding or an illegal marked reference", () => {
    for (const [expression, diagnostic] of [
      ["n+missing", "text-template-hole-unresolved"],
      ["@missing+3", "interpolation-type-mismatch"]
    ] as const) {
      const source = ["nui 1", "const n: number = 2",
        'text T = label(text: "${' + expression + '}", anchor: none, size: 3)'].join("\n");
      const compiled = compileFreshCanonicalText(source);
      expect(compiled.status).toBe("fatal");
      expect(compiled.diagnostics.map(item => item.code)).toContain(diagnostic);
      expect(compiled.doc.textTemplates?.size ?? 0).toBe(0);
    }
  });

  it("keeps drawable exponents numeric through the actual compiler, wire and both engines", async () => {
    const source = ["nui 1",
      "point A = coordinate(x: 5e-08, y: 2e-08)",
      "point B = coordinate(x: .5E+2, y: 2e+1)",
      "line L = segment(start: A, end: B)"
    ].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    if (compiled.status === "fatal") throw new Error("expected drawable exponents to compile");
    const d = compiled.doc;
    const { elements } = d.document;
    expect(elements.find(e => e.name === "A")).toMatchObject({ x: 0.00000005, y: 0.00000002 });
    expect(elements.find(e => e.name === "B")).toMatchObject({ x: 50, y: 20 });
    const options = buildEvaluationOptions({ compiledDocument: d, evaluationLimitIndex: d.document.evaluationLimitIndex });
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      const input = buildRustEvaluationInput(elements, options);
      expect(input.elements).toContainEqual(expect.objectContaining({ name: "A", x: 0.00000005, y: 0.00000002 }));
      expect(input.elements).toContainEqual(expect.objectContaining({ name: "B", x: 50, y: 20 }));
      for (const result of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(input)]) {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry).toContainEqual(expect.objectContaining({
          name: "L", start: expect.objectContaining({ x: 0.00000005, y: 0.00000002 }),
          end: expect.objectContaining({ x: 50, y: 20 })
        }));
      }
    } finally {
      await rust.dispose();
    }
    const scalar = compileFreshCanonicalText("nui 1\nconst N: number = 5e-08\n");
    expect(scalar.diagnostics.map(diagnostic => diagnostic.code)).toContain("trailing-token");
    expect(scalar.status).toBe("fatal");
  });

  it("retains a hyphenated explicit ID only in the geometry role", async () => {
    const source = ["nui 1", "point A = coordinate(x: 0, y: 1, id: pinned-b)", "point B = coordinate(x: 3, y: 4)",
      "line L = segment(start: pinned-b, end: B)"].join("\n");
    const compiled = compileFreshCanonicalText(source);
    expect(compiled.diagnostics).toEqual([]);
    if (compiled.status === "fatal") throw new Error("expected an evaluable exact ID");
    const d = compiled.doc;
    const { elements } = d.document;
    expect(elements.find(x => x.name === "L")).toMatchObject({ startPoint: { mode: "reference", pointId: "pinned-b" } });
    const options = buildEvaluationOptions({ compiledDocument: d, evaluationLimitIndex: d.document.evaluationLimitIndex });
    const path = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof path !== "string" || !isAbsolute(path)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
    try {
      for (const result of [evaluateElementsReferencePayload(elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(elements, options))]) {
        expect(result.errors).toEqual([]);
        expect(result.computedGeometry).toContainEqual(expect.objectContaining({ name: "L",
          start: expect.objectContaining({ x: 0, y: 1, elementId: "pinned-b" }), end: expect.objectContaining({ x: 3, y: 4 }) }));
      }
    } finally {
      await rust.dispose();
    }
  });
});

it.each([false, true])("#2156 captures the actual record slot in TS and persistent Rust (ordered=%s)", async ordered => {
  const declaration = 'const c: Config = Config(label: "", flag: false, amount: 5 + 7)';
  const lines = ["nui 1", "record Other(amount: number)", "const other: Other = Other(amount: 99)",
    "record Config(amount: number, flag: boolean, label: string)",
    ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}", "namespace Scope {", "  " + declaration, "}"] : [declaration])];
  const f = fixtureFromSource(lines.join("\r\n"));
  expect(f.compiled!.diagnostics).toEqual([]);
  const doc = f.compiled!.doc;
  const line = lines.findIndex(text => text.includes(declaration));
  const runtime = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as unknown as string
  });
  const options = optionsFor(f);
  try {
    const baselineTS = evaluateElementsReferencePayload(f.elements, options);
    const baselineRust = await runtime.evaluate(f.elements, options);
    for (const baseline of [baselineTS, baselineRust]) {
      expect(baseline.errors).toEqual([]);
      expect(baseline).not.toHaveProperty("inspectionResult");
    }
    const cases = [
      ["amount", "5 + 7", 12, 12, [12, 5, 7]], ["+", "5 + 7", 12, 12, [12, 5, 7]],
      ["5", "5", 12, 5, [5]], ["7", "7", 12, 7, [7]],
      ["flag", "false", false, false, [false]], ["label", '""', "", "", [""]]
    ] as const;
    for (const [token, text, ownerValue, selected, preorder] of cases) {
      const target = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) });
      expect(target?.selector?.mode).toBe(ordered ? "ordered" : "ordinary");
      const { selector, owner } = target!;
      const other = queryDslEvaluationResult(doc, { line: 2, character: lines[2]!.indexOf("amount") });
      expect(owner.bindingId).not.toBe(other?.owner.bindingId);
      for (const [payload, baseline] of [
        [evaluateElementsReferencePayload(f.elements, { ...options, inspectionSelector: selector }), baselineTS],
        [await runtime.evaluate(f.elements, { ...options, inspectionSelector: selector }), baselineRust]
      ] as const) {
        const { inspectionResult, ...unchanged } = payload;
        expect(unchanged).toEqual(baseline);
        if (ordered) expect(payload.computedScalarBindingVersions).toContainEqual(expect.objectContaining({
          versionId: owner.versionId, bindingId: owner.bindingId, statementId: owner.statementId, status: "executed"
        }));
        const declarationValue = readDslEvaluationResult(target!, evaluationPayloadToResult(payload));
        expect(declarationValue).toEqual({ kind: typeof ownerValue, value: ownerValue });
        const rows = readDslScalarInspectionRows(doc, target!, inspectionResult, declarationValue!);
        expect(rows?.[0]).toEqual({ expression: text, value: { kind: typeof selected, value: selected } });
        expect(rows?.map(row => row.value.value)).toEqual(preorder);
        if (inspectionResult?.status !== "ok") throw new Error("real capture missing");
        const wrongSlot = { ...inspectionResult, selector: { ...inspectionResult.selector, bindingId: other!.owner.bindingId } };
        expect(readDslScalarInspectionRows(doc, target!, wrongSlot, declarationValue!)).toBeNull();
      }
    }
  } finally {
    await runtime.dispose();
  }
});

const drawableMatrixSource = [
  "nui 1", "line L = segment(start: (0, 0), end: (10, 0))",
  "line P = polar(start: (0, 0), angle: 0, length: 10)",
  "arc R = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
  "curve B = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
  "line O = offset(sources: [L], distance: 2, side: @right, closed: false)",
  "line N = segment(start: (10,0), end: (10,10))",
  "line J = join(paths: [L, N], closed: false)",
  "line Q = polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)",
  'text T = label(text: "probe", anchor: (2,3), size: 6, angleDeg: -30)',
  'image I = image(source: "positive.png", origin: (2,3), naturalWidthPx: 300, naturalHeightPx: 150, sourceDpi: 300, targetPixelsPerMm: 10, scale: 2, angleDeg: -30, mirrorX: false)'
];
const drawableMatrixCases = [
  { name: "L", kind: "line", fields: ["length", "start", "end", "startAngleDeg", "endAngleDeg"], values: [10, [0, 0], [10, 0], 0, 180] },
  { name: "P", kind: "line", fields: ["length", "start", "end", "startAngleDeg", "endAngleDeg"], values: [10, [0, 0], [10, 0], 0, 180] },
  { name: "R", kind: "arcLine", fields: ["length", "radius", "center", "start", "end", "startAngleDeg", "endAngleDeg",
    "sweepAngleDeg", "startRadiusAngleDeg", "endRadiusAngleDeg"], values: [5 * Math.PI, 10, [0, 0], [10, 0], [0, 10], 90, 0, 90, 0, 90] },
  { name: "B", kind: "bezierCurve", fields: ["length", "start", "end", "startAngleDeg", "endAngleDeg"], values: [10, [0, 0], [10, 0], 0, 180] },
  { name: "O", kind: "offsetLine", fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"], values: [10, [0, -2], [10, -2], false, 0, 180] },
  { name: "J", kind: "joinedPath", fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"], values: [20, [0, 0], [10, 10], false, 0, 270] },
  { name: "Q", kind: "polyline", fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"], values: [7, [0, 0], [4, 3], false, 0, 270] },
  { name: "T", kind: "text", fields: ["text", "anchor", "fontSize", "angleDeg"], values: ["probe", [2, 3], 6, -30] },
  { name: "I", kind: "image", fields: ["origin", "widthMm", "heightMm", "angleDeg"], values: [[2, 3], 50.8, 25.4, -30] }
] as const;

describe("#2188 canonical final drawable publications in TypeScript and Rust", () => {
  it("reads all eight concrete non-point kinds by the authored selection identity with no selector", async () => {
    const source = drawableMatrixSource;
    const fixtures = drawableMatrixCases;
    const fixture = fixtureFromSource(source.join("\r\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const targets = fixtures.map(expected => {
      const line = source.findIndex(text => text.split(" ")[1] === expected.name);
      const character = source[line]!.indexOf(" ") + 1;
      const declared = doc.document.elements.find(element => element.name === expected.name);
      expect(declared).toBeDefined();
      const target = queryDslDrawableEvaluationResult(doc, { line, character });
      expect(target).toMatchObject({ elementId: declared!.id, allowedKinds: [expected.kind] });
      return { expected, target: target! };
    });
    expect(new Set(targets.map(({ target }) => target.elementId)).size).toBe(fixtures.length);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire).not.toHaveProperty("inspectionSelector");
    const verify = (payload: ReturnType<typeof evaluateElementsReferencePayload>) => {
      expect(payload.errors).toEqual([]);
      expect(payload).not.toHaveProperty("inspectionResult");
      const evaluation = evaluationPayloadToResult(payload);
      for (const { expected, target } of targets) {
        expect(evaluation.computedGeometry.get(target.elementId)).toMatchObject({ elementId: target.elementId, kind: expected.kind });
        const rows = drawableEvaluationResultRows(evaluation, target.elementId, target.allowedKinds);
        expect(rows?.map(row => row.field)).toEqual(expected.fields);
        const splitKinds = ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"] as const;
        const splitRows = drawableEvaluationResultRows(evaluation, target.elementId, splitKinds);
        expect(splitRows).toEqual(expected.kind === "text" || expected.kind === "image" ? null : rows);
        for (const [index, value] of expected.values.entries()) {
          const actual = rows![index]!.value;
          if (Array.isArray(value)) {
            expect(actual).toHaveLength(2);
            for (const axis of [0, 1] as const) expect((actual as readonly number[])[axis]).toBeCloseTo(value[axis], 8);
          } else if (typeof value === "number") {
            expect(actual).toBeCloseTo(value, 8);
          } else expect(actual).toBe(value);
        }
      }
    };
    verify(evaluateElementsReferencePayload(fixture.elements, options));
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try { verify(await rust.evaluateInput(wire)); }
    finally { await rust.dispose(); }
  }, 90_000);
});

const multiKnotTriangleSource = [
  "nui 1",
  "curve Stationary = bezier(",
  "  start: (1,2), end: (5,5), startAngle: 0, startLength: 0, endAngle: 0, endLength: 0,",
  "  intermediates: [",
  "    knot(point: (1,2), angle: 0, incoming: 0, outgoing: 0),",
  "    knot(point: (5,2), angle: 0, incoming: 0, outgoing: 0),",
  "    knot(point: (5,5), angle: 0, incoming: 0, outgoing: 0),",
  "  ],",
  ")",
  "line Bottom = segment(start: (0,0), end: (4,0))",
  "line Upright = segment(start: (4,0), end: (4,3))",
  "line Diagonal = segment(start: (4,3), end: (0,0))",
  "line Triangle = join(paths: [Bottom, Upright, Diagonal], closed: true)"
].join("\n");

describe("#2202 S2 graph nonpoint publication matrix", () => {
  it.each([
    { ordered: false, extended: false }, { ordered: true, extended: false },
    { ordered: false, extended: true }, { ordered: true, extended: true }
  ])("proves existing authored IDs and all final rows (instance/carry=$ordered, extended=$extended)", async ({ ordered, extended }) => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {", "  next count = count + 1", "}"] : []),
      ...drawableMatrixSource.slice(1), "namespace Details {", "  line L = segment(start: (0, 0), end: (10, 0))", "}",
      ...(extended ? ["line Final = segment(start: (0,0), end: (10,0))", "reverse Final()",
        "line Near = segment(start: (0,0), end: (10,0))", "line Far = split(source: Near, at: (4,0))",
        "line Closed = polyline(points: [(0,0),(4,0),(4,3)], closed: true)", "const CaptionText: string = \"案内\"",
        'text Caption = label(text: "${CaptionText} 長さ${Final#length} 起点x${Final#start#x}", anchor: (0,0), size: 4)',
        "arc Through = through(point1: (0, 0), point2: (5, 5), point3: (10, 0), start: 0, end: 90)",
        "line X = segment(start: (0,0), end: (20,0))", "line Y = segment(start: (20,0), end: (20,20))",
        "arc Corner = corner(end1: X#end, end2: Y#start, radius: 2, index: 0)",
        "arc Circle1 = arc(center: (0,0), radius: 2, start: 40, end: 80)",
        "arc Circle2 = arc(center: (10,0), radius: 2, start: 210, end: 250)",
        "line Tangent = commonTangent(first: Circle1, second: Circle2, kind: @external, side: @left)",
        "arc Clockwise = arc(center: (0,0), radius: 4, start: 0, end: -90, direction: @clockwise)",
        'text Blank = label(text: "", anchor: none, size: 6)',
        ...multiKnotTriangleSource.split("\n").slice(1), "line Materialized = from(source: L)",
        "path MaterializedPath = from(source: L)",
        "line Preview = mirrorCopy(axis1: (0,0), axis2: (0,10), baseLines: [L])",
        "module Local() {", "  line Internal = segment(start: (0,0), end: (5,0))", "  export {Internal}", "}",
        "for j in range(min: 0,max: 1,step: 1) {", "  line Generated = segment(start: (0,j), end: (5,j))", "}",
        "if (true) {", "  line Conditional = segment(start: (0,0), end: (5,0))", "}"] : []),
      ...(ordered ? ["instance Part = lib::Mark()"] : [])];
    const { root, artifact, context, doc } = await compileSavedPointGraph(lines.join("\n"));
    const map = doc.statementMap!;
    const semantic = context.analysisFor(root.documentId)!;
    const materialization = doc.moduleMaterialization;
    expect(semantic).toBeDefined();
    if (materialization) {
      expect(doc.moduleSemanticAnalysis).toBe(semantic);
      expect(doc.sourceSemanticAnalysis).toBeUndefined();
      expect(materialization.rootDocumentId).toBe(root.documentId);
    } else {
      expect(doc.sourceSemanticAnalysis).toBe(semantic);
      expect(doc.moduleSemanticAnalysis).toBeUndefined();
      expect(doc.moduleGeometryRuntime).toBeUndefined();
    }
    const lineFields = ["length", "start", "end", "startAngleDeg", "endAngleDeg"] as const;
    const arcFields = ["length", "radius", "center", "start", "end", "startAngleDeg", "endAngleDeg",
      "sweepAngleDeg", "startRadiusAngleDeg", "endRadiusAngleDeg"] as const;
    const alternate = [
      { name: "Final", kind: "line", fields: lineFields, values: [10, [10, 0], [0, 0], 180, 0] },
      { name: "Near", kind: "line", fields: lineFields, values: [4, [0, 0], [4, 0], 0, 180] },
      { name: "Far", kind: "line", fields: lineFields, values: [6, [4, 0], [10, 0], 0, 180] },
      { name: "Closed", kind: "polyline", fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"],
        values: [12, [0, 0], [0, 0], true, 0, Math.atan2(3, 4) * 180 / Math.PI] },
      { name: "Caption", kind: "text", fields: ["text", "anchor", "fontSize", "angleDeg"], values: ["案内 長さ10 起点x10", [0, 0], 4, 0] },
      { name: "Through", kind: "arcLine", fields: arcFields, values: [5 * Math.PI / 2, 5, [5, 0], [10, 0], [5, 5], 90, 0, 90, 0, 90] },
      { name: "Corner", kind: "arcLine", fields: arcFields, values: [Math.PI, 2, [18, 2], [18, 0], [20, 2], 0, 270, 90, 270, 0] },
      { name: "Tangent", kind: "line", fields: lineFields, values: [10, [0, 2], [10, 2], 0, 180] },
      { name: "Clockwise", kind: "arcLine", fields: arcFields, values: [2 * Math.PI, 4, [0, 0], [4, 0], [0, -4], 270, 0, -90, 0, 270] },
      { name: "Blank", kind: "text", fields: ["text", "fontSize", "angleDeg"], values: ["", 6, 0] },
      { name: "Stationary", kind: "bezierCurve", fields: lineFields, values: [7, [1, 2], [5, 5], 0, 270] },
      { name: "Triangle", kind: "joinedPath", fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"],
        values: [12, [0, 0], [0, 0], true, 0, Math.atan2(3, 4) * 180 / Math.PI] }
    ] as const;
    const expectedCases = [...drawableMatrixCases, drawableMatrixCases[0]!, ...(extended ? alternate : [])];
    const targets = expectedCases.map((expected, caseIndex) => {
      const shadow = caseIndex === drawableMatrixCases.length;
      const line = shadow ? lines.findIndex(text => text.startsWith("  line L =")) :
        lines.findIndex(text => text.split(" ")[1] === expected.name);
      expect(line).toBeGreaterThan(0);
      const lineStart = lines.slice(0, line).join("\n").length + 1;
      const character = lines[line]!.indexOf(expected.name);
      const index = doc.statements.findIndex(statement => statement.documentRange.from === lineStart);
      const statementId = artifact.statementIdByStatementIndex.get(index)!;
      const id = map.elementIdByStatementIndex.get(index)!;
      const sourceType = expected.name === "P" ? "angleLengthLine" : expected.name === "Far" ? "splitLine" :
        expected.name === "Through" ? "threePointArcLine" : expected.name === "Corner" ? "cornerRadiusArcLine" :
        expected.name === "Tangent" ? "commonTangentLine" : expected.kind;
      expect(statementId).toBeTruthy();
      expect(id).toBeTruthy();
      expect(doc.statements[index]).toMatchObject({ kind: "element", name: expected.name, type: sourceType,
        sourceRevision: root.sourceRevision, namePhysicalSpan: { sourceRevision: root.sourceRevision,
          segments: [{ from: lineStart + character, to: lineStart + character + expected.name.length }] } });
      expect(map.statementIdByStatementIndex?.get(index)).toBe(statementId);
      expect(map.statementIndexByStatementId?.get(statementId)).toBe(index);
      expect(map.byElementId.get(id)).toBe(map.statements[index]);
      expect(map.statementRangeById.get(statementId)).toBe(map.statements[index]);
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name: expected.name, type: sourceType });
      expect(doc.document.elements.filter(element => element.id === id)).toEqual([
        expect.objectContaining({ id, name: expected.name, type: sourceType })
      ]);
      if (materialization) {
        expect(materialization.elementIdBySourceStatementIndex.get(index)).toBe(id);
        expect(materialization.originByRuntimeElementId.has(id)).toBe(false);
        expect(materialization.runtimeIdentityByElementId.has(id)).toBe(false);
      }
      const lexical = doc.sourceLexicalNamespace!;
      const scope = lexical.scopeIndex.scopeOfStatement.get(index)!;
      expect(scope === lexical.scopeIndex.rootScopeId).toBe(!shadow);
      expect(lexical.declarationsByScopeAndName.get(scope)?.get(expected.name)?.filter(d => d.kind === "geometry")).toEqual([
        expect.objectContaining({ statementId, statementIndex: index, scopeId: scope })
      ]);
      const allowedKinds = expected.name === "Far"
        ? ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"] as const : [expected.kind];
      for (const delta of [0, 1, expected.name.length]) {
        const caret = { line, character: character + delta };
        expect(queryDslGraphDrawableEvaluationResult(doc, caret)).toEqual({ elementId: id, statementIndex: index,
          sourceRevision: root.sourceRevision, token: { from: lineStart + character, to: lineStart + character + expected.name.length },
          offset: lineStart + character + delta, allowedKinds });
        expect(queryDslDrawableEvaluationResult(doc, caret)).toBeNull();
      }
      expect(queryDslGraphDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf("=") })).toBeNull();
      return { expected, id, allowedKinds, index, line, character };
    });
    expect(new Set(targets.map(target => target.id)).size).toBe(targets.length);
    if (extended) {
      for (const name of ["Preview", "Internal", "Generated", "Conditional"]) {
        const line = lines.findIndex(text => text.includes(`${name} =`));
        expect(queryDslGraphDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(name) })).toBeNull();
      }
      for (const text of ["reverse Final()", "line Far = split(source: Near, at: (4,0))"]) {
        const line = lines.indexOf(text);
        const character = text.includes("reverse") ? text.indexOf("Final") : text.indexOf("Near");
        expect(queryDslGraphDrawableEvaluationResult(doc, { line, character })).toBeNull();
      }
    }
    const selected = targets[0]!, different = targets[1]!;
    const selectedCaret = { line: selected.line, character: selected.character };
    for (const statementMap of [
      { ...map, sourceRevision: root.sourceRevision + 1 },
      { ...map, elementIdByStatementIndex: new Map(map.elementIdByStatementIndex).set(selected.index, different.id) },
      { ...map, byElementId: new Map(map.byElementId).set(selected.id, map.byElementId.get(different.id)!) }
    ]) expect(queryDslGraphDrawableEvaluationResult({ ...doc, statementMap }, selectedCaret)).toBeNull();
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    // The extended negative-control from declarations naturally select the
    // materialized ordered route; the basic no-instance case remains ordinary.
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered || extended);
    expect(canUseRustEvaluationForElements(doc.document.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input.inspectionSelector).toBeUndefined();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const evaluation = evaluationPayloadToResult(payload);
        for (const { expected, id, allowedKinds } of targets) {
          expect(evaluation.computedGeometry.get(id)).toMatchObject({ elementId: id, kind: expected.kind });
          const rows = drawableEvaluationResultRows(evaluation, id, allowedKinds);
          expect(rows?.map(row => row.field)).toEqual(expected.fields);
          for (const [index, value] of expected.values.entries()) {
            const actual = rows![index]!.value;
            if (Array.isArray(value)) {
              expect(actual).toHaveLength(2);
              for (const axis of [0, 1] as const) expect((actual as readonly number[])[axis]).toBeCloseTo(value[axis], 8);
            } else if (typeof value === "number") expect(actual).toBeCloseTo(value, 8);
            else expect(actual).toBe(value);
          }
        }
      }
      if (!ordered && !extended) {
        const limitedOptions = { ...options, evaluationLimitIndex: 0 };
        const limitedInput = buildRustEvaluationInput(doc.document.elements, limitedOptions);
        expect(limitedInput.inspectionSelector).toBeUndefined();
        for (const payload of [evaluateElementsReferencePayload(doc.document.elements, limitedOptions), await rust.evaluateInput(limitedInput)]) {
          const evaluation = evaluationPayloadToResult(payload);
          for (const { id, allowedKinds } of targets) {
            expect(drawableEvaluationResultRows(evaluation, id, allowedKinds)).toBeNull();
          }
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

it.each([false, true])("#2188 reads selected final reverse and split, not base or the other split identity (ordered=%s)", async ordered => {
  const source = [
    "nui 1", ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
      "  next count = count + 1", "}"] : []),
    "line Final = segment(start: (0,0), end: (10,0))", "reverse Final()",
    "line Near = segment(start: (0,0), end: (10,0))", "line Far = split(source: Near, at: (4,0))",
    "line Closed = polyline(points: [(0,0),(4,0),(4,3)], closed: true)",
    "const CaptionText: string = \"案内\"",
    'text Caption = label(text: "${CaptionText} 長さ${Final#length} 起点x${Final#start#x}", anchor: (0,0), size: 4)'
  ];
  const fixture = fixtureFromSource(source.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering ?? false).toBe(ordered);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input).not.toHaveProperty("inspectionSelector");
  const verify = (payload: ReturnType<typeof evaluateElementsReferencePayload>) => {
    expect(payload.errors).toEqual([]);
    const evaluation = evaluationPayloadToResult(payload);
    const cases = [
      ["Final", [10, [10, 0], [0, 0], 180, 0]],
      ["Near", [4, [0, 0], [4, 0], 0, 180]],
      ["Far", [6, [4, 0], [10, 0], 0, 180]],
      ["Closed", [12, [0, 0], [0, 0], true, 0]],
      ["Caption", ["案内 長さ10 起点x10", [0, 0], 4, 0]]
    ] as const;
    for (const [name, values] of cases) {
      const line = source.findIndex(text => text.split(" ")[1] === name);
      const id = fixture.elements.find(element => element.name === name)!.id;
      const selected = queryDslDrawableEvaluationResult(doc, { line, character: source[line]!.indexOf(name) })!;
      expect(selected.elementId).toBe(id);
      const actual = drawableEvaluationResultRows(evaluation, id, selected.allowedKinds)?.map(row => row.value);
      if (name !== "Closed") expect(actual).toEqual(values);
      else {
        expect(actual?.slice(0, 5)).toEqual(values);
        expect(actual?.[5]).toBeCloseTo(Math.atan2(3, 4) * 180 / Math.PI, 8);
      }
    }
    const reverseLine = source.indexOf("reverse Final()");
    expect(queryDslDrawableEvaluationResult(doc, { line: reverseLine, character: "reverse ".length })).toBeNull();
  };
  verify(evaluateElementsReferencePayload(fixture.elements, options));
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try { verify(await rust.evaluateInput(input)); }
  finally { await rust.dispose(); }
}, 90_000);

describe("#2188 multi-knot and closed-path independent result oracles", () => {
  const bezierFields = ["length", "start", "end", "startAngleDeg", "endAngleDeg"] as const;
  const authored = multiKnotTriangleSource;

  it.each([
    { title: "existing named-knot corpus after its authored move", source: () =>
      readFileSync("test/fixtures/evaluation/nui1-bezier-named-knots.nui", "utf8"),
      cases: [{ name: "Curve", kind: "bezierCurve", segments: 3, fields: bezierFields,
        // Integral of the three authored cubics' speed ≈19.953; the published
        // length uses a finite approximation. Endpoint/direction oracles are exact.
        values: [19.953, [11, -3], [22, -2], 0, 270], lengthTolerance: 0.02 }] },
    { title: "stationary boundary knots and a closed 3–4–5 triangle", source: () => authored,
      cases: [
        { name: "Stationary", kind: "bezierCurve", segments: 4, fields: bezierFields,
          values: [7, [1, 2], [5, 5], 0, 270], lengthTolerance: 0 },
        { name: "Triangle", kind: "joinedPath", segments: 3,
          fields: ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"],
          values: [12, [0, 0], [0, 0], true, 0, Math.atan2(3, 4) * 180 / Math.PI], lengthTolerance: 0 }
      ] }
  ] as const)("$title", async entry => {
    const source = entry.source();
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const lines = source.split(/\r?\n/);
    const targets = entry.cases.map(expected => {
      const line = lines.findIndex(text => text.split(" ")[1] === expected.name);
      expect(line).toBeGreaterThan(0);
      const id = fixture.elements.find(element => element.name === expected.name)?.id;
      expect(id).toBeTruthy();
      const target = queryDslDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(expected.name) });
      expect(target).toMatchObject({ elementId: id, allowedKinds: [expected.kind] });
      return { expected, target: target! };
    });
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(input).not.toHaveProperty("inspectionSelector");
    const verify = (payload: ReturnType<typeof evaluateElementsReferencePayload>) => {
      expect(payload.errors).toEqual([]);
      const result = evaluationPayloadToResult(payload);
      for (const { expected, target } of targets) {
        const geometry = result.computedGeometry.get(target.elementId);
        expect(geometry?.kind).toBe(expected.kind);
        if (geometry?.kind !== "bezierCurve" && geometry?.kind !== "joinedPath") throw new Error("missing actual path geometry");
        expect(geometry.segments).toHaveLength(expected.segments);
        if (expected.name === "Stationary" && geometry.kind === "bezierCurve") {
          const [first, , turning, last] = geometry.segments;
          for (const key of ["start", "control1", "control2", "end"] as const) {
            expect(first![key]).toMatchObject({ x: 1, y: 2 });
            expect(last![key]).toMatchObject({ x: 5, y: 5 });
          }
          expect(turning!.start).toMatchObject({ x: 5, y: 2 });
        }
        const rows = drawableEvaluationResultRows(result, target.elementId, target.allowedKinds);
        expect(rows?.map(row => row.field)).toEqual(expected.fields);
        for (const [index, value] of expected.values.entries()) {
          const actual = rows![index]!.value;
          if (index === 0 && expected.lengthTolerance) {
            if (typeof actual !== "number" || typeof value !== "number") throw new Error("length must be a numeric row");
            expect(Math.abs(actual - value)).toBeLessThan(expected.lengthTolerance);
          } else if (typeof value === "number") expect(actual).toBeCloseTo(value, 8);
          else expect(actual).toEqual(value);
        }
      }
    };
    verify(evaluateElementsReferencePayload(fixture.elements, options));
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try { verify(await rust.evaluateInput(input)); }
    finally { await rust.dispose(); }
  }, 90_000);
});

describe("#2199 materialized point final publication", () => {
  it("uses the materialized destination, not an immutable source or a different transformation stage", async () => {
    const source = [
      "nui 1", "const P: point = coordinate(x: 3, y: 4)", "const Q: point = coordinate(x: 3, y: 4)",
      "point Observed = from(source: P)",
      "line Seed = segment(start: (3, 4), end: (9, 4))",
      "const Prefix: point = Seed#start",
      "move Seed(from: (0, 0), to: (8, -2))",
      "point Transformed = from(source: Seed#start)",
      "move Seed(from: (0, 0), to: (100, 200))",
      "namespace Details {", "  point Twin = from(source: Q)",
      "  if (false) {", "    point Disabled = from(source: Q)", "  }", "}"
    ];
    const fixture = fixtureFromSource(source.join("\n"), true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const identity = (name: string) => {
      const index = doc.statements.findIndex(statement => statement.name === name && statement.kind === "element");
      const id = doc.statementMap!.elementIdByStatementIndex.get(index)!;
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name, type: "materializedPoint" });
      return id;
    };
    const queried = (name: string) => {
      const id = identity(name);
      const line = source.findIndex(text => text.includes("point " + name + " ="));
      expect(line).toBeGreaterThanOrEqual(0);
      const value = queryDslDrawableEvaluationResult(doc, { line, character: source[line]!.indexOf(name) });
      expect(value).toMatchObject({ elementId: id, allowedKinds: ["point"] });
      return value!;
    };
    const observed = queried("Observed").elementId;
    const twin = queried("Twin").elementId;
    const transformed = queried("Transformed").elementId;
    const disabled = identity("Disabled");
    const disabledLine = source.findIndex(text=>text.includes("point Disabled ="));
    expect(queryDslDrawableEvaluationResult(doc,{line:disabledLine,character:source[disabledLine]!.indexOf("Disabled")})).toBeNull();
    expect(new Set([observed, twin, transformed, disabled]).size).toBe(4);
    const occurrence = (line: number, character: number) =>
      queryDslLocalImmutablePointEvaluationResult(doc, { line, character })!.occurrence;
    const p = occurrence(1, 6);
    const q = occurrence(2, 6);
    const prefix = { sourceStatementId: doc.statementMap!.statementIdByStatementIndex!.get(5)!, instancePath: [] };
    expect(doc.statements[5]?.name).toBe("Prefix");
    expect(prefix.sourceStatementId).toBeTruthy();
    expect(new Set([p.sourceStatementId, q.sourceStatementId, prefix.sourceStatementId]).size).toBe(3);
    expect(queryDslPointEvaluationResult(doc, { line: 3, character: 6 })?.elementId).toBe(observed);
    expect(queryDslPointEvaluationResult(doc, { line: 10, character: 8 })?.elementId).toBe(twin);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire).not.toHaveProperty("inspectionSelector");
    for (const [id, sourceOccurrence] of [[observed, p], [twin, q]] as const) {
      expect(wire.geometryInputTargets?.find(entry => entry.elementId === id)?.parameters).toContainEqual(
        expect.objectContaining({ parameterKey: "source", target: expect.objectContaining({
          kind: "geometryValue", occurrence: sourceOccurrence
        }) })
      );
    }
    const seedIndex = doc.statements.findIndex(statement => statement.name === "Seed" && statement.kind === "element");
    const seedId = doc.statementMap!.elementIdByStatementIndex.get(seedIndex)!;
    const transformTarget = wire.geometryInputTargets?.find(entry => entry.elementId === transformed)
      ?.parameters.find(parameter => parameter.parameterKey === "source")?.target;
    const [firstMove, secondMove] = options.transformationRecipes ?? [];
    expect(firstMove?.stageName).toBeTruthy();
    expect(secondMove?.stageName).toBeTruthy();
    expect(firstMove?.stageName).not.toBe(secondMove?.stageName);
    expect(transformTarget).toMatchObject({
      kind: "drawable", elementId: seedId, pointKey: "start", stagePath: [firstMove!.stageName]
    });
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const rows = (x: number, y: number) => [
      { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
    ];
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const result = evaluationPayloadToResult(payload);
        for (const sourceOccurrence of [p, q, prefix]) {
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(sourceOccurrence))?.value)
            .toEqual({ kind: "point", x: 3, y: 4 });
        }
        for (const [id, name, x, y] of [[observed, "Observed", 3, 4], [twin, "Twin", 3, 4], [transformed, "Transformed", 11, 2]] as const) {
          expect(result.computedGeometry.get(id)).toMatchObject({ kind: "point", elementId: id, name, x, y });
          expect(drawableEvaluationResultRows(result, queried(name).elementId, queried(name).allowedKinds)).toEqual(rows(x, y));
        }
        expect(result.computedGeometry.get(seedId)).toMatchObject({ kind: "line", start: { x: 111, y: 202 }, end: { x: 117, y: 202 } });
        expect(result.effectiveVisibleElementIds?.has(twin)).toBe(true);
        expect(result.computedGeometry.has(disabled)).toBe(false);
        expect(pointEvaluationResultRows(result, disabled)).toBeNull();
      }
      const cutoff = fixture.elements.findIndex(element => element.id === transformed);
      const earlier = fixture.elements.findIndex(element => element.id === observed);
      expect(earlier).toBeGreaterThanOrEqual(0);
      expect(cutoff).toBeGreaterThan(earlier);
      const partial = { ...options, evaluationLimitIndex: cutoff };
      const partialWire = buildRustEvaluationInput(fixture.elements, partial);
      expect(partialWire.elements.slice(0, cutoff).map(element => element.id)).toContain(observed);
      expect(partialWire.elements.slice(0, cutoff).map(element => element.id)).not.toContain(transformed);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, partial), await rust.evaluateInput(partialWire)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.evaluatedElementIds.has(observed)).toBe(true);
        expect(result.evaluatedElementIds.has(transformed)).toBe(false);
        expect(drawableEvaluationResultRows(result, queried("Observed").elementId, queried("Observed").allowedKinds)).toEqual(rows(3, 4));
        expect(drawableEvaluationResultRows(result, queried("Transformed").elementId, queried("Transformed").allowedKinds)).toBeNull();
      }
      const limited = { ...options, evaluationLimitIndex: 0 };
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, limited),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, limited))]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.computedGeometry.has(observed)).toBe(false);
        expect(pointEvaluationResultRows(result, observed)).toBeNull();
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000);

  it("does not substitute a healthy sibling when the source fails", async () => {
    const fixture = fixtureFromSource([
      "nui 1", "const zero: number = 0", "const Bad: point = coordinate(x: 3 / zero, y: 4)",
      "const Good: point = coordinate(x: 3, y: 4)",
      "point Failed = from(source: Bad)", "point Surviving = from(source: Good)"
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const target = (name: string) => {
      const index = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === name);
      expect(doc.sourceElementsByStatementIndex.get(index)?.type).toBe("materializedPoint");
      return doc.statementMap!.elementIdByStatementIndex.get(index)!;
    };
    const bad = target("Failed");
    const good = target("Surviving");
    expect(bad).not.toBe(good);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors.some(error => error.elementId === bad)).toBe(true);
        expect(result.computedGeometry.has(bad)).toBe(false);
        expect(pointEvaluationResultRows(result, bad)).toBeNull();
        expect(result.errors.some(error => error.elementId === good)).toBe(false);
        expect(pointEvaluationResultRows(result, good)).toEqual([
          { field: "coordinates", value: [3, 4] }, { field: "x", value: 3 }, { field: "y", value: 4 }
        ]);
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000);
});

describe("#2199 materialized line and path destinations", () => {
  const lineFields = ["length", "start", "end", "startAngleDeg", "endAngleDeg"] as const;
  const pathFields = ["length", "start", "end", "closed", "startAngleDeg", "endAngleDeg"] as const;
  const arcFields = ["length", "radius", "center", "start", "end", "startAngleDeg", "endAngleDeg",
    "sweepAngleDeg", "startRadiusAngleDeg", "endRadiusAngleDeg"] as const;
  const kinds = ["line", "arcLine", "bezierCurve", "offsetLine", "joinedPath", "polyline"] as const;
  const shapes = [
    ["L", "line", "segment(start: (0,0), end: (10,0))", "line", lineFields, [10, [0, 0], [10, 0], 0, 180]],
    ["A", "arc", "arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "arcLine", arcFields, [5 * Math.PI, 10, [0, 0], [10, 0], [0, 10], 90, 0, 90, 0, 90]],
    ["W", "arc", "arc(center: (0,0), radius: 10, start: 0, end: 270, direction: @clockwise)",
      "arcLine", arcFields, [5 * Math.PI, 10, [0, 0], [10, 0], [0, -10], 270, 0, -90, 0, 270]],
    ["B", "curve", "bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      "bezierCurve", lineFields, [10, [0, 0], [10, 0], 0, 180]],
    ["O", "line", "offset(sources: [Seed], distance: 2, side: @right, closed: false)",
      "offsetLine", pathFields, [10, [0, -2], [10, -2], false, 0, 180]],
    ["J", "line", "join(paths: [Seed, Upright], closed: false)",
      "joinedPath", pathFields, [20, [0, 0], [10, 10], false, 0, 270]],
    ["P", "line", "polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)",
      "polyline", pathFields, [7, [0, 0], [4, 3], false, 0, 270]],
    ["T", "line", "polyline(points: [(0,0),(4,0),(4,3)], closed: true)",
      "polyline", pathFields, [12, [0, 0], [0, 0], true, 0, Math.atan2(3, 4) * 180 / Math.PI]]
  ] as const;
  const rustForMatrix = () => {
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing selected immutable Rust stdio");
    return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  };
  const verifyValues = (actual: readonly unknown[], expected: readonly unknown[]) => {
    expect(actual).toHaveLength(expected.length);
    for (const [i, value] of expected.entries()) {
      if (typeof value === "number") expect(actual[i]).toBeCloseTo(value, 8);
      else if (Array.isArray(value)) {
        expect(actual[i]).toHaveLength(value.length);
        for (const [axis, number] of value.entries()) expect((actual[i] as readonly number[])[axis]).toBeCloseTo(number, 8);
      } else expect(actual[i]).toEqual(value);
    }
  };
  it.each([false, true])("publishes the closed concrete-kind matrix from authored %s const sources in TS and Rust", async immutable => {
    const source = ["nui 1", "line Seed = segment(start: (0,0), end: (10,0))",
      "line Upright = segment(start: (10,0), end: (10,10))"];
    const expected = shapes.flatMap(([suffix, category, expression, kind, fields, values]) => {
      const backing = "Backing" + suffix;
      // Exercise both the strict line interface and the broad path-typed alias.
      const declaration = immutable ? `const ${backing}: ${kind === "line" ? "line" : "path"}` : `${category} ${backing}`;
      source.push(`${declaration} = ${expression}`);
      if (immutable && kind === "line") source.push(`const Wide${suffix}: path = ${backing}`);
      const broad = "Path" + suffix;
      const operand = immutable && kind === "line" ? "Wide" + suffix : backing;
      source.push(`path ${broad} = from(source: ${operand})`);
      const sourceInterface: "line" | "path" = kind === "line" && !immutable ? "line" : "path";
      const result = [{ name: broad, operand, kind, fields, values, strict: false, sourceInterface }];
      if (kind === "line") {
        source.push(`line Straight = from(source: ${backing})`);
        result.push({ name: "Straight", operand: backing, kind, fields, values, strict: true, sourceInterface: "line" });
      }
      return result;
    });
    const f = fixtureFromSource(source.join("\r\n"), true);
    expect(f.compiled!.diagnostics).toEqual([]);
    const doc = f.compiled!.doc;
    const selected = expected.map(entry => {
      const line = source.findIndex(x => x.split(" ")[1] === entry.name);
      expect(line).toBeGreaterThan(0);
      const index = doc.statements.findIndex(x => x.kind === "element" && x.name === entry.name);
      const id = doc.statementMap.elementIdByStatementIndex.get(index)!;
      const type = entry.strict ? "materializedLine" : "materializedPath";
      expect(doc.statements[index]).toMatchObject({ name: entry.name, type, construction: "from" });
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name: entry.name, type });
      const sourceIndex = doc.statements.findIndex(x => x.name === entry.operand);
      const sourceId = doc.statementMap.statementIdByStatementIndex?.get(sourceIndex);
      expect(sourceId).toBeTruthy();
      const sourceTarget = doc.geometryInputTargetsByElementId?.get(id)?.get("source");
      const occurrence = { sourceStatementId: sourceId!, instancePath: [] };
      expect(sourceTarget).toMatchObject(immutable
        ? { kind: "geometryValue", geometryType: entry.sourceInterface, occurrence }
        : { kind: "drawable", elementId: doc.statementMap.elementIdByStatementIndex.get(sourceIndex) });
      if (immutable) {
        const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
        const owner = semantic.geometryValuesByStatementIndex.get(sourceIndex);
        expect(owner).toMatchObject({ statementId: sourceId, declaredInterfaceType: entry.sourceInterface });
        expect(semantic.geometryValuesByStatementId.get(sourceId!)).toBe(owner);
        expect(doc.geometryValueProgram!.filter(row => row.sourceStatementId === sourceId)).toEqual([
          expect.objectContaining({ sourceStatementIndex: sourceIndex, occurrence, declaredInterfaceType: entry.sourceInterface })
        ]);
      } else {
        // The drawable target's wire geometryType is not the static
        // construction interface: an arc is a drawable but only a path.
        expect(moduleGeometryInterfaceTypeOfElement(doc.statements[sourceIndex])).toBe(entry.sourceInterface);
      }
      const character = source[line]!.indexOf(entry.name);
      const target = queryDslDrawableEvaluationResult(doc, { line, character });
      expect(target).toMatchObject({ elementId: id, statementIndex: index, allowedKinds: entry.strict ? ["line"] : kinds });
      expect(queryDslDrawableEvaluationResult(doc, { line, character: source[line]!.indexOf(entry.operand) })).toBeNull();
      return { id, entry, allowed: target!.allowedKinds };
    });
    expect(new Set(selected.map(x => x.id)).size).toBe(expected.length);
    const options = optionsFor(f);
    expect(canUseRustEvaluationForElements(f.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(f.elements, options);
    expect(input).not.toHaveProperty("inspectionSelector");
    const verify = (payload: ReturnType<typeof evaluateElementsReferencePayload>) => {
      expect(payload.errors).toEqual([]);
      expect(payload).not.toHaveProperty("inspectionResult");
      const result = evaluationPayloadToResult(payload);
      for (const { id, entry, allowed } of selected) {
        expect(result.computedGeometry.get(id)).toMatchObject({ kind: entry.kind, elementId: id });
        const rows = drawableEvaluationResultRows(result, id, allowed);
        expect(rows?.map(row => row.field)).toEqual(entry.fields);
        verifyValues(rows!.map(row => row.value), entry.values);
      }
    };
    verify(evaluateElementsReferencePayload(f.elements, options));
    const rust = rustForMatrix();
    try { verify(await rust.evaluateInput(input)); }
    finally { await rust.dispose(); }
  }, 90_000);

  it.each([
    { immutable: false, withInstance: false }, { immutable: false, withInstance: true },
    { immutable: true, withInstance: false }, { immutable: true, withInstance: true }
  ])("#2202 S3a explicit from graph identity (immutable=$immutable, instance=$withInstance)", async ({ immutable, withInstance }) => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      ...(withInstance ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {", "  next count = count + 1", "}"] : []),
      "line Seed = segment(start: (0,0), end: (10,0))", "line Upright = segment(start: (10,0), end: (10,10))"];
    const cases: Array<{ name: string; row: number; operand: string; sourceRow: number;
      kind: typeof kinds[number]; fields: readonly string[]; values: readonly unknown[]; strict: boolean; sourceInterface: "line" | "path"; shadow?: true }> = [];
    for (const [suffix, category, expression, kind, fields, values] of shapes) {
      const backing = "Backing" + suffix;
      const backingRow = lines.length;
      const declaration = immutable ? `const ${backing}: ${kind === "line" ? "line" : "path"}` : `${category} ${backing}`;
      lines.push(`${declaration} = ${expression}`);
      let operand = backing, sourceRow = backingRow;
      if (immutable && kind === "line") {
        operand = "Wide" + suffix;
        sourceRow = lines.length;
        lines.push(`const ${operand}: path = ${backing}`);
      }
      const name = "Path" + suffix;
      cases.push({ name, row: lines.length, operand, sourceRow, kind, fields, values, strict: false,
        sourceInterface: immutable || kind !== "line" ? "path" : "line" });
      lines.push(`path ${name} = from(source: ${operand})`);
      if (kind === "line") {
        cases.push({ name: "Straight", row: lines.length, operand: backing, sourceRow: backingRow,
          kind, fields, values, strict: true, sourceInterface: "line" });
        lines.push(`line Straight = from(source: ${backing})`);
        lines.push("namespace Details {");
        cases.push({ ...cases[cases.length - 2]!, row: lines.length, shadow: true });
        lines.push(`  path ${name} = from(source: ${operand})`, "}");
      }
    }
    const diagonalRow = lines.length;
    lines.push(immutable ? "const Diagonal: line = segment(start: (0,0), end: (3,4))" : "line Diagonal = segment(start: (0,0), end: (3,4))");
    cases.push({ name: "DiagonalCopy", row: lines.length, operand: "Diagonal", sourceRow: diagonalRow,
      kind: "line", fields: lineFields, values: [5, [0, 0], [3, 4], Math.atan2(4, 3) * 180 / Math.PI, 180 + Math.atan2(4, 3) * 180 / Math.PI],
      strict: true, sourceInterface: "line" });
    lines.push("line DiagonalCopy = from(source: Diagonal)");
    if (withInstance) lines.push("instance Part = lib::Mark()");
    const { root, artifact, context, doc } = await compileSavedPointGraph(lines.join("\n"));
    const map = doc.statementMap!;
    const semantic = context.analysisFor(root.documentId)!;
    const materialization = doc.moduleMaterialization!;
    expect(semantic).toBeDefined();
    expect(materialization).toBeDefined();
    expect(materialization.rootDocumentId).toBe(root.documentId);
    expect(doc.moduleSemanticAnalysis).toBe(semantic);
    expect(doc.sourceSemanticAnalysis).toBeUndefined();
    const identity = (row: number, name: string) => {
      const from = lines.slice(0, row).join("\n").length + 1;
      const character = lines[row]!.indexOf(name);
      const index = doc.statements.findIndex(statement => statement.documentRange.from === from);
      const statementId = artifact.statementIdByStatementIndex.get(index)!;
      expect(statementId).toBeTruthy();
      expect(map.statementIdByStatementIndex?.get(index)).toBe(statementId);
      expect(map.statementIndexByStatementId?.get(statementId)).toBe(index);
      expect(doc.statements[index]).toMatchObject({ name, sourceRevision: root.sourceRevision, namePhysicalSpan: {
        sourceRevision: root.sourceRevision, segments: [{ from: from + character, to: from + character + name.length }] } });
      return { index, statementId, id: map.elementIdByStatementIndex.get(index), character };
    };
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(canUseRustEvaluationForElements(doc.document.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input.inspectionSelector).toBeUndefined();
    const targets = cases.map(entry => {
      const type = entry.strict ? "materializedLine" : "materializedPath";
      const { index, statementId, id, character } = identity(entry.row, entry.name);
      const source = identity(entry.sourceRow, entry.operand);
      expect(id).toBeTruthy();
      expect(statementId).not.toBe(source.statementId);
      expect(id).not.toBe(source.id);
      expect(doc.statements[index]).toMatchObject({ kind: "element", type, construction: "from" });
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name: entry.name, type });
      expect(map.byElementId.get(id!)).toBe(map.statements[index]);
      expect(map.statementRangeById.get(statementId)).toBe(map.statements[index]);
      expect(materialization.elementIdBySourceStatementIndex.get(index)).toBe(id);
      expect(materialization.originByRuntimeElementId.has(id!)).toBe(false);
      expect(materialization.runtimeIdentityByElementId.has(id!)).toBe(false);
      expect(doc.document.elements.filter(e => e.id === id)).toEqual([expect.objectContaining({ id, name: entry.name, type })]);
      const lexical = doc.sourceLexicalNamespace!;
      const scope = lexical.scopeIndex.scopeOfStatement.get(index)!;
      expect(scope === lexical.scopeIndex.rootScopeId).toBe(!entry.shadow);
      expect(lexical.declarationsByScopeAndName.get(scope)?.get(entry.name)?.filter(d => d.kind === "geometry")).toEqual([
        expect.objectContaining({ statementId, statementIndex: index, scopeId: scope })
      ]);
      const occurrence = { sourceStatementId: source.statementId, instancePath: [] };
      const expectedSource = immutable ? { kind: "geometryValue", geometryType: entry.sourceInterface, occurrence } :
        { kind: "drawable", elementId: source.id };
      if (immutable) {
        const owner = semantic.geometryValuesByStatementId.get(source.statementId);
        expect(owner).toMatchObject({ statementId: source.statementId, declaredInterfaceType: entry.sourceInterface });
        expect(semantic.geometryValuesByStatementIndex.get(source.index)).toBe(owner);
        expect(doc.geometryValueProgram!.filter(row => row.sourceStatementId === source.statementId)).toEqual([
          expect.objectContaining({ sourceStatementIndex: source.index, occurrence, declaredInterfaceType: entry.sourceInterface })
        ]);
      } else {
        expect(source.id).toBeTruthy();
        expect(moduleGeometryInterfaceTypeOfElement(doc.statements[source.index])).toBe(entry.sourceInterface);
      }
      expect(doc.geometryInputTargetsByElementId?.get(id!)?.get("source")).toMatchObject(expectedSource);
      let wireSource = expectedSource;
      if (immutable && entry.operand === "WideL") {
        // The authored path alias has an independent declaration occurrence,
        // but the existing graph runtime resolves its strict-line carrier.
        const backing = identity(entry.sourceRow - 1, "BackingL");
        const backingOccurrence = { sourceStatementId: backing.statementId, instancePath: [] };
        expect(semantic.geometryValuesByStatementId.get(backing.statementId)).toMatchObject({ declaredInterfaceType: "line" });
        expect(doc.geometryValueProgram!.find(row => row.sourceStatementId === source.statementId)).toMatchObject({
          construction: { kind: "reference", target: { kind: "geometryValue", occurrence: backingOccurrence } }
        });
        wireSource = { kind: "geometryValue", geometryType: "line", occurrence: backingOccurrence };
        expect(doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId?.get(id!)?.get("source")).toMatchObject(wireSource);
      }
      expect(input.geometryInputTargets?.find(row => row.elementId === id)?.parameters.find(p => p.parameterKey === "source")?.target).toMatchObject(wireSource);
      const allowed = entry.strict ? ["line"] as const : kinds;
      for (const delta of [0, 1, entry.name.length]) {
        const caret = { line: entry.row, character: character + delta };
        expect(queryDslGraphDrawableEvaluationResult(doc, caret)).toMatchObject({ elementId: id, statementIndex: index, allowedKinds: allowed });
        expect(queryDslDrawableEvaluationResult(doc, caret)).toBeNull();
        expect(queryDslPointEvaluationResult(doc, caret)).toBeNull();
      }
      for (const token of ["from(", "source:", entry.operand]) {
        const caret = { line: entry.row, character: token === entry.operand ? lines[entry.row]!.lastIndexOf(token) : lines[entry.row]!.indexOf(token) };
        expect(queryDslGraphDrawableEvaluationResult(doc, caret)).toBeNull();
      }
      const caret = { line: entry.row, character };
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: undefined }, caret)).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, moduleMaterialization: { ...materialization,
        elementIdBySourceStatementIndex: new Map(materialization.elementIdBySourceStatementIndex).set(index, source.id ?? "foreign") } }, caret)).toBeNull();
      const badConstruction = doc.statements.map((statement, i) => i === index && statement.kind === "element"
        ? { ...statement, construction: "segment" } : statement);
      expect(queryDslGraphDrawableEvaluationResult({ ...doc, statements: badConstruction }, caret)).toBeNull();
      return { entry, id: id!, sourceId: source.id, allowed };
    });
    expect(new Set(targets.map(t => t.id)).size).toBe(targets.length);
    const rust = rustForMatrix();
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const result = evaluationPayloadToResult(payload);
        for (const { entry, id, sourceId, allowed } of targets) {
          expect(result.computedGeometry.get(id)).toMatchObject({ elementId: id, kind: entry.kind });
          const rows = drawableEvaluationResultRows(result, id, allowed);
          expect(rows?.map(row => row.field)).toEqual(entry.fields);
          verifyValues(rows!.map(row => row.value), entry.values);
          if (sourceId) {
            const sourceGeometry = result.computedGeometry.get(sourceId);
            expect(sourceGeometry?.elementId).toBe(sourceId);
            const foreign = new Map(result.computedGeometry).set(id, sourceGeometry!);
            expect(drawableEvaluationResultRows({ ...result, computedGeometry: foreign }, id, allowed)).toBeNull();
          }
        }
      }
      if (!immutable && !withInstance) {
        const limitedOptions = { ...options, evaluationLimitIndex: 0 };
        const limitedInput = buildRustEvaluationInput(doc.document.elements, limitedOptions);
        for (const payload of [evaluateElementsReferencePayload(doc.document.elements, limitedOptions), await rust.evaluateInput(limitedInput)]) {
          const result = evaluationPayloadToResult(payload);
          for (const { id, allowed } of targets) expect(drawableEvaluationResultRows(result, id, allowed)).toBeNull();
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);

  it("#2202 S3a graph from reads its own final transformed destination, not the source stage", async () => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      "line Seed = segment(start: (0,0), end: (10,0))", "path Earlier = from(source: Seed)",
      "move Seed(from: (0,0), to: (10,0))", "line FinalLine = from(source: Seed)", "path FinalPath = from(source: Seed)",
      "move FinalLine(from: (0,0), to: (20,0))", "move FinalPath(from: (0,0), to: (20,0))", "reverse Seed()",
      "arc SeedArc = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "path FinalArc = from(source: SeedArc)", "move FinalArc(from: (0,0), to: (20,0))", "instance Part = lib::Mark()"];
    const { root, artifact, doc } = await compileSavedPointGraph(lines.join("\n"));
    const map = doc.statementMap!;
    const materialization = doc.moduleMaterialization!;
    expect(materialization.rootDocumentId).toBe(root.documentId);
    const identity = (name: string, type: string) => {
      const row = lines.findIndex(line => line.split(" ")[1] === name);
      const from = lines.slice(0, row).join("\n").length + 1;
      const index = doc.statements.findIndex(statement => statement.documentRange.from === from);
      const statementId = artifact.statementIdByStatementIndex.get(index)!;
      const id = map.elementIdByStatementIndex.get(index)!;
      expect(statementId).toBeTruthy();
      expect(id).toBeTruthy();
      expect(map.statementIdByStatementIndex?.get(index)).toBe(statementId);
      expect(map.statementIndexByStatementId?.get(statementId)).toBe(index);
      expect(map.byElementId.get(id)).toBe(map.statements[index]);
      expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name, type });
      expect(materialization.elementIdBySourceStatementIndex.get(index)).toBe(id);
      expect(materialization.originByRuntimeElementId.has(id)).toBe(false);
      expect(materialization.runtimeIdentityByElementId.has(id)).toBe(false);
      return { id, row, character: lines[row]!.indexOf(name) };
    };
    const seed = identity("Seed", "line"), earlier = identity("Earlier", "materializedPath");
    const finalLine = identity("FinalLine", "materializedLine"), finalPath = identity("FinalPath", "materializedPath");
    const seedArc = identity("SeedArc", "arcLine"), finalArc = identity("FinalArc", "materializedPath");
    expect(new Set([seed.id, earlier.id, finalLine.id, finalPath.id, seedArc.id, finalArc.id]).size).toBe(6);
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input.inspectionSelector).toBeUndefined();
    const sourceTarget = (id: string) => input.geometryInputTargets?.find(input => input.elementId === id)?.parameters.find(parameter => parameter.parameterKey === "source")?.target;
    const seedStages = (options.transformationRecipes ?? []).filter(recipe => recipe.targets.some(target => target.ownerId === seed.id));
    expect(seedStages).toHaveLength(2);
    const firstMove = seedStages[0]!;
    expect(firstMove.stageName).toBeTruthy();
    expect(sourceTarget(earlier.id)).toMatchObject({ kind: "drawable", elementId: seed.id, stagePath: ["base"] });
    for (const target of [finalLine, finalPath]) {
      expect(sourceTarget(target.id)).toMatchObject({ kind: "drawable", elementId: seed.id, stagePath: [firstMove.stageName] });
    }
    expect(sourceTarget(finalArc.id)).toMatchObject({ kind: "drawable", elementId: seedArc.id });
    const rust = rustForMatrix();
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        const result = evaluationPayloadToResult(payload);
        expect(drawableEvaluationResultRows(result, seed.id, ["line"])?.map(row => row.value)).toEqual([10, [20,0], [10,0], 180, 0]);
        expect(drawableEvaluationResultRows(result, earlier.id, kinds)?.map(row => row.value)).toEqual([10, [0,0], [10,0], 0, 180]);
        for (const { id } of [finalLine, finalPath]) {
          expect(result.computedGeometry.get(id)).toMatchObject({ elementId: id, kind: "line", start: { x: 30, y: 0 }, end: { x: 40, y: 0 } });
          expect(drawableEvaluationResultRows(result, id, kinds)?.map(row => row.value)).toEqual([10, [30,0], [40,0], 0, 180]);
        }
        expect(result.computedGeometry.get(seedArc.id)).toMatchObject({ elementId: seedArc.id, center: { x: 0, y: 0 } });
        expect(result.computedGeometry.get(finalArc.id)).toMatchObject({ elementId: finalArc.id, kind: "arcLine", center: { x: 20, y: 0 } });
        verifyValues(drawableEvaluationResultRows(result, finalArc.id, kinds)!.map(row => row.value),
          [5 * Math.PI, 10, [20,0], [30,0], [20,10], 90, 0, 90, 0, 90]);
      }
      for (const target of [earlier, finalLine, finalPath, finalArc]) {
        expect(queryDslGraphDrawableEvaluationResult(doc, { line: target.row, character: target.character })).toMatchObject({
          elementId: target.id, allowedKinds: target === finalLine ? ["line"] : kinds
        });
      }
    } finally { await rust.dispose(); }
  }, 90_000);

  it.each([false, true])("#2202 S3b member identity (namespace=$0)", async namespaced => {
    const lines = ["nui 1", 'import "./parts.nui" as lib',
      "line Seed = segment(start: (0,0), end: (100,0))", "point Cut = coordinate(x: 40,y: 0)",
      ...(namespaced ? ["namespace N {"] : []),
      "extract E(source: Seed, parts: [Lower: start..Cut, Upper: Cut..end])",
      "transformCopy C(startPoint: (0,0), endPoint: (20,30), parts: [First: Seed, Second: Seed])",
      "move E.Upper(from: (0,0), to: (0,20))", "move C.Second(from: (0,0), to: (0,20))",
      ...(namespaced ? ["}"] : []), "instance Part = lib::Mark()"];
    const source = lines.join("\n");
    const { root, artifact, doc } = await compileSavedPointGraph(source);
    const map = doc.statementMap!;
    const materialization = doc.moduleMaterialization!;
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const lexical = doc.sourceLexicalNamespace!;
    expect(materialization.rootDocumentId).toBe(root.documentId);
    expect(doc.statements).toBe(artifact.parsed.statements);
    const seedIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "Seed");
    const seedId = map.elementIdByStatementIndex.get(seedIndex)!;
    const seedStatementId = artifact.statementIdByStatementIndex.get(seedIndex)!;
    expect(seedId).toBeTruthy();
    const targets: Array<{ id: string; kind: "joinedPath" | "offsetLine"; length: number; start: number[]; end: number[] }> = [];
    const heads = [
      { name: "E", construction: "extractInterval", declaration: "extract", kind: "joinedPath", entries: [
        { name: "Lower", length: 40, start: [0,0], end: [40,0] }, { name: "Upper", length: 60, start: [40,20], end: [100,20] }] },
      { name: "C", construction: "transformCopy", declaration: "transformCopy", kind: "offsetLine", entries: [
        { name: "First", length: 100, start: [20,30], end: [120,30] }, { name: "Second", length: 100, start: [20,50], end: [120,50] }] }
    ] as const;
    for (const expected of heads) {
      const row = lines.findIndex(line => line.startsWith(`${expected.declaration} ${expected.name}(`));
      const from = lines.slice(0,row).join("\n").length + 1;
      const headIndex = doc.statements.findIndex(statement => statement.documentRange.from === from);
      const head = doc.statements[headIndex]!;
      if (head.kind !== "extract") throw new Error("missing authored head");
      const headId = artifact.statementIdByStatementIndex.get(headIndex)!;
      expect(head).toMatchObject({ name: expected.name, declaration: expected.declaration });
      expect(map.statementIdByStatementIndex?.get(headIndex)).toBe(headId);
      expect(map.statementIndexByStatementId?.get(headId)).toBe(headIndex);
      expect(map.elementIdByStatementIndex.has(headIndex)).toBe(false);
      expect(materialization.elementIdBySourceStatementIndex.has(headIndex)).toBe(false);
      expect(doc.sourceElementsByStatementIndex.has(headIndex)).toBe(false);
      const scope = lexical.scopeIndex.scopeOfStatement.get(headIndex)!;
      const declared = lexical.declarationsByScopeAndName.get(scope)?.get(expected.name) ?? [];
      expect(declared).toHaveLength(1);
      const receiver = declared[0]!;
      expect(receiver).toMatchObject({ kind: "extract", statementIndex: headIndex, statementId: headId });
      const memberScope = sourceNamespaceScopeIdForDeclaration(receiver)!;
      expect(memberScope).toBeTruthy();
      const roster = lexical.declarationsByScopeAndName.get(memberScope)!;
      expect(roster.size).toBe(expected.entries.length);
      expect(lexical.declarationsByScope.get(memberScope)).toHaveLength(expected.entries.length);
      expect([...roster.keys()].sort()).toEqual(expected.entries.map(entry => entry.name).sort());
      // Independent fixture checks the complete bounded logical-statement window,
      // never assuming that a head or a source operand provides a member ID.
      const window = doc.statements.map((statement,index) => ({ statement,index })).filter(entry => entry.statement.documentRange.from === from);
      expect(window).toHaveLength(expected.entries.length + 1);
      expect(head.parts).toHaveLength(expected.entries.length);
      expect(window[0]?.index).toBe(headIndex);
      expect(queryDslGraphDrawableEvaluationResult(doc, { line: row, character: lines[row]!.indexOf(expected.name + "(") })).toBeNull();
      for (const [ordinal, entry] of expected.entries.entries()) {
        const part = head.parts[ordinal]!;
        const { index, statement } = window[ordinal + 1]!;
        expect(statement).toMatchObject({ kind: "element", type: "materializedPath", category: "path", name: entry.name,
          extractPart: { declarationIndex: headIndex, partIndex: ordinal, declaration: expected.declaration }, nameSpan: part.nameSpan,
          enclosing: { statementIndex: headIndex, branch: "then" }, sourceRevision: root.sourceRevision, documentRange: head.documentRange });
        expect(part.name).toBe(entry.name);
        const character = lines[row]!.indexOf(entry.name);
        expect(part.namePhysicalSpan).toEqual({ sourceRevision: root.sourceRevision, segments: [{ from: from + character, to: from + character + entry.name.length }] });
        expect(statement.namePhysicalSpan).toEqual(part.namePhysicalSpan);
        expect(source.slice(from + character, from + character + entry.name.length)).toBe(entry.name);
        const id = map.elementIdByStatementIndex.get(index)!;
        const statementId = artifact.statementIdByStatementIndex.get(index)!;
        expect(id).toBeTruthy();
        expect(statementId).toBeTruthy();
        expect(map.statementIdByStatementIndex?.get(index)).toBe(statementId);
        expect(map.statementIndexByStatementId?.get(statementId)).toBe(index);
        expect(map.byElementId.get(id)).toBe(map.statements[index]);
        expect(map.statementRangeById.get(statementId)).toBe(map.statements[index]);
        expect(materialization.elementIdBySourceStatementIndex.get(index)).toBe(id);
        expect(materialization.originByRuntimeElementId.has(id)).toBe(false);
        expect(materialization.runtimeIdentityByElementId.has(id)).toBe(false);
        expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({ id, name: entry.name, type: "materializedPath" });
        expect(roster.get(entry.name)).toHaveLength(1);
        const resolved = resolveSourceGeneratedPart(lexical, receiver, entry.name);
        expect(resolved).toMatchObject({ kind: "resolved", declaration: { statementId, statementIndex: index, kind: "geometry", scopeId: memberScope } });
        if (resolved.kind !== "resolved") throw new Error("missing lexical member");
        expect(resolved.declaration).toBe(roster.get(entry.name)![0]);
        expect(resolved.declaration.statement).toBe(statement);
        const value = semantic.geometryValuesByStatementIndex.get(index);
        expect(value).toMatchObject({ statementId, statementIndex: index, name: entry.name, declaredInterfaceType: "path", ownerModuleDefinitionStatementId: null,
          construction: { kind: expected.construction, source: { resolution: "resolved", target: { kind: "sourceGeometry", statementId: seedStatementId, statementIndex: seedIndex } } } });
        expect(semantic.geometryValuesByStatementId.get(statementId)).toBe(value);
        for (const delta of [0, 1, entry.name.length]) {
          expect(queryDslGraphDrawableEvaluationResult(doc, { line: row, character: character + delta })).toMatchObject({elementId:id,statementIndex:index,allowedKinds:kinds});
          expect(queryDslDrawableEvaluationResult(doc,{line:row,character:character+delta})).toBeNull();
        }
        targets.push({ id, kind: expected.kind, length: entry.length, start: [...entry.start], end: [...entry.end] });
      }
    }
    expect(new Set([seedId, ...targets.map(target => target.id)]).size).toBe(5);
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: doc.document.evaluationLimitIndex });
    const input = buildRustEvaluationInput(doc.document.elements, options);
    expect(input).not.toHaveProperty("inspectionSelector");
    const rust = rustForMatrix();
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements, options), await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const result = evaluationPayloadToResult(payload);
        expect(drawableEvaluationResultRows(result, seedId, ["line"])?.map(row => row.value)).toEqual([100,[0,0],[100,0],0,180]);
        for (const target of targets) {
          expect(result.computedGeometry.get(target.id)).toMatchObject({ elementId: target.id, kind: target.kind,
            length: target.length, start: { x: target.start[0], y: target.start[1] }, end: { x: target.end[0], y: target.end[1] } });
          const rows = drawableEvaluationResultRows(result, target.id, kinds);
          expect(rows?.map(row => row.field)).toEqual(pathFields);
          expect(rows?.map(row => row.value)).toEqual([target.length,target.start,target.end,false,0,180]);
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);

  it("#2202 S3b multiline member names stay within their own head and namespace", async () => {
    const lines = ["nui 1", 'import "./parts.nui" as lib', "line Seed = segment(start: (0,0), end: (10,0))",
      "point P = coordinate(x: 1,y: 2) // 🧵",
      "transformCopy C(", "  startPoint: (0,0),", "  endPoint: (20,30),", "  parts: [", "    Part: Seed,", "    Peer: Seed,", "  ]", ")",
      "transformCopy D(", "  startPoint: (0,0),", "  endPoint: (40,50),", "  parts: [", "    Part: Seed,", "  ]", ")",
      "namespace N {", "  transformCopy C(", "    startPoint: (0,0),", "    endPoint: (60,70),", "    parts: [", "      Part: Seed,", "    ]", "  )", "}",
      "transformCopy Points(startPoint: (0,0), parts: [Part: P])", "instance Saved = lib::Mark()"];
    const source=lines.join("\n");
    const { root, artifact, doc } = await compileSavedPointGraph(source);
    expect(doc.statements).toBe(artifact.parsed.statements);
    const map=doc.statementMap!, lexical=doc.sourceLexicalNamespace!, materialization=doc.moduleMaterialization!;
    const selected: Array<{id:string;start:number[]}> = [];
    for (const [headRow, memberRow, expectedStart] of [[4,8,[20,30]],[12,16,[40,50]],[20,24,[60,70]]] as const) {
      const headIndex=doc.statements.findIndex(statement=>statement.kind==="extract" && statement.documentRange.startLine===headRow+1);
      const head=doc.statements[headIndex]!;
      if (head.kind!=="extract") throw new Error("missing multiline head");
      const scope=lexical.scopeIndex.scopeOfStatement.get(headIndex)!;
      const receiver=lexical.declarationsByScopeAndName.get(scope)?.get(head.name!)?.[0];
      expect(receiver).toMatchObject({ statementIndex:headIndex, statementId:artifact.statementIdByStatementIndex.get(headIndex) });
      const part=head.parts[0]!;
      const result=resolveSourceGeneratedPart(lexical,receiver!,part.name);
      if (result.kind!=="resolved") throw new Error("missing member");
      const memberIndex=result.declaration.statementIndex;
      const member=doc.statements[memberIndex]!;
      expect(memberIndex).toBe(headIndex+1);
      expect(member).toMatchObject({ kind:"element", name:"Part", extractPart:{declarationIndex:headIndex,partIndex:0}, documentRange:head.documentRange });
      const character=lines[memberRow]!.indexOf("Part");
      const from=lines.slice(0,memberRow).join("\n").length+1+character;
      expect(part.namePhysicalSpan).toEqual({sourceRevision:root.sourceRevision,segments:[{from,to:from+4}]});
      expect(member.namePhysicalSpan).toEqual(part.namePhysicalSpan);
      const id=map.elementIdByStatementIndex.get(memberIndex)!;
      expect(id).toBeTruthy();
      expect(artifact.statementIdByStatementIndex.get(memberIndex)).toBe(result.declaration.statementId);
      expect(map.statementIndexByStatementId?.get(result.declaration.statementId)).toBe(memberIndex);
      expect(materialization.elementIdBySourceStatementIndex.get(memberIndex)).toBe(id);
      for (const delta of [0,1,4]) expect(queryDslGraphDrawableEvaluationResult(doc,{line:memberRow,character:character+delta})).toMatchObject({elementId:id,statementIndex:memberIndex,allowedKinds:kinds});
      // Colon, operand and `parts` are independent non-name sites.
      expect(queryDslGraphDrawableEvaluationResult(doc,{line:memberRow,character:lines[memberRow]!.indexOf("Seed")})).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult(doc,{line:memberRow-1,character:lines[memberRow-1]!.indexOf("parts")})).toBeNull();
      selected.push({id,start:[...expectedStart]});
    }
    expect(new Set(selected.map(target=>target.id)).size).toBe(3);
    const pointRow=lines.findIndex(line=>line.startsWith("transformCopy Points"));
    const copiedPointIndex=doc.statements.findIndex(statement=>statement.kind==="element" && statement.type==="materializedPoint" && statement.extractPart!==undefined);
    expect(copiedPointIndex).toBeGreaterThan(0);
    expect(queryDslGraphDrawableEvaluationResult(doc,{line:pointRow,character:lines[pointRow]!.indexOf("Part:")})).toBeNull();
    const options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
    const input=buildRustEvaluationInput(doc.document.elements,options);
    const rust=rustForMatrix();
    try {
      for (const payload of [evaluateElementsReferencePayload(doc.document.elements,options),await rust.evaluateInput(input)]) {
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        for (const {id,start} of selected) expect(drawableEvaluationResultRows(result,id,kinds)?.map(row=>row.value)).toEqual([10,start,[start[0]!+10,start[1]!],false,0,180]);
        const pointId=map.elementIdByStatementIndex.get(copiedPointIndex)!;
        expect(result.computedGeometry.get(pointId)).toMatchObject({kind:"point",elementId:pointId,x:1,y:2});
      }
    } finally {await rust.dispose();}
  },90_000);

  it.each(["member-sibling", "member-unrelated", "head-unrelated", "member-head"] as const)("#2202 S3b actual duplicate %s identity", async collision => {
    const source = ["nui 1", 'import "./parts.nui" as lib',
      "line Seed = segment(start: (0,0), end: (100,0))", "point Cut = coordinate(x: 40,y: 0)",
      "extract E(source: Seed, parts: [Lower: start..Cut, Upper: Cut..end])", "point Spare = coordinate(x: 5,y: 5)",
      "instance Part = lib::Mark()"].join("\n");
    const { root, artifact } = await compileSavedPointGraph(source);
    const names = ["E", "Lower", "Upper", "Spare"] as const;
    const indices = Object.fromEntries(names.map(name => [name, artifact.parsed.statements.findIndex(st => st.name === name)])) as Record<typeof names[number],number>;
    expect(Object.values(indices).every(index => index >= 0)).toBe(true);
    const ids = new Map(artifact.statementIdByStatementIndex);
    const [owner, other] = collision === "member-sibling" ? ["Lower", "Upper"] : collision === "member-unrelated" ? ["Lower", "Spare"] :
      collision === "head-unrelated" ? ["E", "Spare"] : ["Lower", "E"];
    const ownerIndex = indices[owner as typeof names[number]], otherIndex = indices[other as typeof names[number]];
    const duplicate = ids.get(ownerIndex)!;
    ids.set(otherIndex, duplicate);
    const graph = await buildMultiDocumentImportGraph({ root, rootStatementIdByStatementIndex: ids, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: { kind: "dependency-saved",
        documentId: documentIdFromHost("file:///inspection/parts.nui"), savedSourceFingerprint: savedSourceFingerprintFromHost("fixture-2202"),
        normalizedSource: "nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}" } }) } });
    const actual = graph.nodes.get(root.documentId)!.artifact;
    expect(actual.statementIdByStatementIndex.get(ownerIndex)).toBe(duplicate);
    expect(actual.statementIdByStatementIndex.get(otherIndex)).toBe(duplicate);
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
    const doc = compileDslDocument(source, { preparsed: actual.parsed, assignedStatementIds: actual.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, moduleRuntimeContext: context });
    expect(graph.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(isLastGoodDslDocument(doc)).toBe(true);
    expect(doc.statements).toBe(actual.parsed.statements);
    const map = doc.statementMap!;
    // Real canonical graph compilation accepts this input today, so the
    // complete roster must use the inverse that drops duplicate identities.
    expect(map.statementIdByStatementIndex?.get(ownerIndex)).toBe(duplicate);
    expect(map.statementIdByStatementIndex?.get(otherIndex)).toBe(duplicate);
    expect(map.statementIndexByStatementId?.has(duplicate)).toBe(false);
    for (const name of ["Lower", "Upper"]) expect(queryDslGraphDrawableEvaluationResult(doc,{line:4,character:source.split("\n")[4]!.indexOf(name)})).toBeNull();
  });

  it("#2202 S3b fails closed on incomplete or foreign authored and runtime member proof without enumerating unrelated source", async () => {
    const lines=["nui 1",'import "./parts.nui" as lib',"line Seed = segment(start: (0,0), end: (10,0))",
      "transformCopy Copies(startPoint: (0,0), parts: [Good: Seed, Peer: Seed])", "point Peer=coordinate(x:5,y:5) // Copies",
      "instance Saved=lib::Mark()"];
    const {artifact,root,doc}=await compileSavedPointGraph(lines.join("\n"));
    const caret={line:3,character:lines[3]!.indexOf("Good:")};
    const headIndex=doc.statements.findIndex(statement=>statement.kind==="extract"&&statement.name==="Copies"),index=headIndex+1,sibling=headIndex+2;
    const map=doc.statementMap!, semantic=doc.moduleSemanticAnalysis!, namespace=doc.sourceLexicalNamespace!, materialization=doc.moduleMaterialization!;
    const id=map.elementIdByStatementIndex.get(index)!, siblingId=map.statementIdByStatementIndex!.get(sibling)!;
    expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toMatchObject({elementId:id,statementIndex:index});
    const parent=namespace.scopeIndex.scopeOfStatement.get(headIndex)!;
    const headCell=namespace.declarationsByScopeAndName.get(parent)!, head=headCell.get("Copies")![0]!;
    const memberScope=sourceNamespaceScopeIdForDeclaration(head)!;
    const roster=namespace.declarationsByScopeAndName.get(memberScope)!, list=namespace.declarationsByScope.get(memberScope)!;
    const runtime=doc.moduleRuntimeContext!,node=runtime.graph.nodes.get(root.documentId)!;
    const wrongArtifact={...artifact,statementIdByStatementIndex:new Map(artifact.statementIdByStatementIndex).set(sibling,id)};
    const wrongRoot={...node,artifact:wrongArtifact};
    const cases=[
      {...doc,moduleRuntimeContext:{...runtime,graph:{...runtime.graph,nodes:new Map(runtime.graph.nodes).set(root.documentId,wrongRoot)}}},
      {...doc,statements:doc.statements.filter((_,i)=>i!==sibling)},
      {...doc,statements:doc.statements.map((statement,i)=>i===sibling?{...statement,name:"Wrong"}:statement)},
      {...doc,statements:doc.statements.map((statement,i)=>i===sibling&&statement.kind==="element"?{...statement,extractPart:{...statement.extractPart!,partIndex:0}}:statement)},
      {...doc,statements:doc.statements.map((statement,i)=>i===sibling?{...statement,enclosing:null}:statement)},
      {...doc,statements:doc.statements.map((statement,i)=>i===sibling?{...statement,documentRange:{...statement.documentRange,to:statement.documentRange.to+1}}:statement)},
      {...doc,statements:[...doc.statements.slice(0,sibling),doc.statements[sibling]!,...doc.statements.slice(sibling)]},
      {...doc,statementMap:{...map,statementIndexByStatementId:new Map([...map.statementIndexByStatementId!].filter(([key])=>key!==siblingId))}},
      {...doc,statementMap:{...map,statementIdByStatementIndex:new Map(map.statementIdByStatementIndex).set(sibling,id)}},
      {...doc,sourceLexicalNamespace:{...namespace,declarationsByScopeAndName:new Map(namespace.declarationsByScopeAndName).set(memberScope,new Map([...roster].filter(([name])=>name!=="Peer"))) }},
      {...doc,sourceLexicalNamespace:{...namespace,declarationsByScope:new Map(namespace.declarationsByScope).set(memberScope,[list[0]!,list[0]!])}},
      {...doc,sourceLexicalNamespace:{...namespace,declarationsByScopeAndName:new Map(namespace.declarationsByScopeAndName).set(parent,new Map(headCell).set("Copies",[head,head]))}},
      {...doc,sourceLexicalNamespace:{...namespace,declarationsByScopeAndName:new Map(namespace.declarationsByScopeAndName).set(memberScope,new Map(roster).set("Good",[roster.get("Good")![0]!,roster.get("Good")![0]!]))}},
      {...doc,moduleSemanticAnalysis:{...semantic,geometryValuesByStatementIndex:new Map([...semantic.geometryValuesByStatementIndex].filter(([key])=>key!==index))}},
      {...doc,moduleMaterialization:{...materialization,elementIdBySourceStatementIndex:new Map(materialization.elementIdBySourceStatementIndex).set(index,map.elementIdByStatementIndex.get(sibling)!)}},
      {...doc,moduleMaterialization:undefined},
      {...doc,sourceElementsByStatementIndex:new Map([...doc.sourceElementsByStatementIndex].filter(([key])=>key!==index))}
    ];
    for(const candidate of cases)expect(queryDslGraphDrawableEvaluationResult(candidate,caret)).toBeNull();
    // Coherently replace the head/unselected sibling's map row in both maps.
    // The parser and reverse IDs remain genuine, so identity alone is insufficient.
    for(const i of [headIndex,sibling]){
      const original=map.statements[i]!,statementId=map.statementIdByStatementIndex!.get(i)!;
      const defects:ReadonlyArray<Partial<typeof original>>=[
        {statementIndex:index}, {kind:i===headIndex?"element":"extract"},
        {sourceRevision:original.sourceRevision+1}, {line:original.line+1}, {endLine:original.endLine+1},
        {range:{...original.range,endLine:original.range.endLine+1}},
        {enclosing:i===headIndex?{statementIndex:sibling,branch:"then"}:null}
      ];
      for(const defect of defects){
        const wrong={...original,...defect},statements=[...map.statements];
        statements[i]=wrong;
        const byElementId=new Map(map.byElementId),element=map.elementIdByStatementIndex.get(i);
        if(element)byElementId.set(element,wrong);
        expect(queryDslGraphDrawableEvaluationResult({...doc,statementMap:{...map,statements,byElementId,
          statementRangeById:new Map(map.statementRangeById).set(statementId,wrong)}},caret)).toBeNull();
      }
    }
    // Perturb the actual parser-owned roster in isolation, retaining exact
    // object/array pointers. Restore it before any later fixture evaluation.
    const parsedHead=doc.statements[headIndex]!,good=doc.statements[index]!,peer=doc.statements[sibling]!;
    if(parsedHead.kind!=="extract"||good.kind!=="element"||peer.kind!=="element")throw Error("missing member fixture");
    const physical=peer.namePhysicalSpan!,part=parsedHead.parts[1]!,originalPartPhysical=part.namePhysicalSpan;
    const originalPeer={name:peer.name,nameSpan:peer.nameSpan,namePhysicalSpan:physical,sourceRevision:peer.sourceRevision};
    try {
      Object.assign(peer,{namePhysicalSpan:{...physical,sourceRevision:physical.sourceRevision+1}});
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
      Object.assign(peer,originalPeer);
      Object.assign(part,{namePhysicalSpan:{...physical,segments:[{from:physical.segments[0]!.from+1,to:physical.segments[0]!.to+1}]}});
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
      Object.assign(part,{namePhysicalSpan:originalPartPhysical});
      Object.assign(peer,{sourceRevision:peer.sourceRevision+1});
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
      Object.assign(peer,originalPeer);
      Object.assign(peer,{name:good.name,nameSpan:good.nameSpan,namePhysicalSpan:good.namePhysicalSpan});
      const selectedIds=vi.spyOn(artifact.statementIdByStatementIndex,"get");
      try {
        expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
        expect(selectedIds).not.toHaveBeenCalled(); // exact physical hit tie precedes identity admission
      } finally {selectedIds.mockRestore();}
    } finally {Object.assign(peer,originalPeer);Object.assign(part,{namePhysicalSpan:originalPartPhysical});}
    // Same-spelling but physically unrelated occurrence: both persisted
    // sibling spans agree with each other and bytes, yet neither agrees with
    // the own logical name. Genuine array/map/reference/semantic identities
    // are retained. A correct selected Good must not accept this roster.
    const otherPhysical=lines.slice(0,4).join("\n").length+1+lines[4]!.indexOf("Peer");
    const displaced={sourceRevision:root.sourceRevision,segments:[{from:otherPhysical,to:otherPhysical+4}]};
    try {
      Object.assign(peer,{namePhysicalSpan:displaced});Object.assign(part,{namePhysicalSpan:displaced});
      expect(doc.spans.sourceMap.source.slice(otherPhysical,otherPhysical+4)).toBe("Peer");
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
    } finally{Object.assign(peer,originalPeer);Object.assign(part,{namePhysicalSpan:originalPartPhysical});}
    const originalHeadPhysical=parsedHead.namePhysicalSpan;
    const otherHead=lines.slice(0,4).join("\n").length+1+lines[4]!.indexOf("Copies");
    try {
      Object.assign(parsedHead,{namePhysicalSpan:{sourceRevision:root.sourceRevision,segments:[{from:otherHead,to:otherHead+6}]}});
      expect(doc.spans.sourceMap.source.slice(otherHead,otherHead+6)).toBe("Copies");
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
    } finally{Object.assign(parsedHead,{namePhysicalSpan:originalHeadPhysical});}
    expect(doc.statements).toBe(artifact.parsed.statements);
    expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toMatchObject({elementId:id});
    expect(artifact.source.documentId).toBe(root.documentId);
    const iterator=vi.spyOn(doc.statements,Symbol.iterator),entries=vi.spyOn(doc.statements,"entries"),scan=vi.spyOn(doc.statements,"map"),
      allDeclarations=vi.spyOn(namespace.allDeclarations,"find"), ids=vi.spyOn(map.statementIdByStatementIndex!,"values"),
      graphIds=vi.spyOn(artifact.statementIdByStatementIndex,"values"), inverse=vi.spyOn(map.statementIndexByStatementId!,"entries");
    const reads=vi.spyOn(artifact.statementIdByStatementIndex,"get");
    try {
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toMatchObject({elementId:id});
      for(const spy of [iterator,entries,scan,allDeclarations,ids,graphIds,inverse])expect(spy).not.toHaveBeenCalled();
      expect(reads.mock.calls.length).toBeGreaterThan(0);
      expect(reads.mock.calls.every(([i])=>i>=headIndex&&i<=sibling)).toBe(true);
    } finally {for(const spy of [iterator,entries,scan,allDeclarations,ids,graphIds,inverse,reads])spy.mockRestore();}
  });

  it("#2202 S3b valid selected member remains independent of a failed sibling in actual TS and Rust", async () => {
    const lines=["nui 1",'import "./parts.nui" as lib',"line Seed=segment(start:(0,0),end:(10,0))",
      "point Broken=coordinate(x:3,y:1/0)","line Bad=segment(start:Broken,end:(5,5))",
      "transformCopy C(startPoint:(0,0),endPoint:(20,30),parts:[Good: Seed, Failed: Bad])","instance Saved=lib::Mark()"];
    const {doc}=await compileSavedPointGraph(lines.join("\n"));
    const good=queryDslGraphDrawableEvaluationResult(doc,{line:5,character:lines[5]!.indexOf("Good:")})!;
    const failed=queryDslGraphDrawableEvaluationResult(doc,{line:5,character:lines[5]!.indexOf("Failed:")})!;
    expect(good).not.toBeNull();expect(failed).not.toBeNull();
    expect(good.elementId).not.toBe(failed.elementId);
    expect(doc.sourceElementsByStatementIndex.get(good.statementIndex)).toMatchObject({name:"Good",id:good.elementId});
    expect(doc.sourceElementsByStatementIndex.get(failed.statementIndex)).toMatchObject({name:"Failed",id:failed.elementId});
    const options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
    const input=buildRustEvaluationInput(doc.document.elements,options);
    const rust=rustForMatrix();
    try {
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,options),await rust.evaluateInput(input)]){
        expect(payload.errors.some(error=>error.elementId===failed.elementId)).toBe(true);
        expect(payload.errors.some(error=>error.elementId===good.elementId)).toBe(false);
        const result=evaluationPayloadToResult(payload);
        expect(drawableEvaluationResultRows(result,good.elementId,good.allowedKinds)?.map(row=>row.value)).toEqual([10,[20,30],[30,30],false,0,180]);
        expect(drawableEvaluationResultRows(result,failed.elementId,failed.allowedKinds)).toBeNull();
      }
    } finally {await rust.dispose();}
  },90000);

  it("#2202 S3b refuses oversized selected logical member work before traversing the full roster", async () => {
    const lines=["nui 1",'import "./parts.nui" as lib',"line Seed=segment(start:(0,0),end:(10,0))",
      "transformCopy Copies(startPoint:(0,0),parts:[",...Array.from({length:180},(_,i)=>`  P${i}: Seed,`),"])","instance Saved=lib::Mark()"];
    const {doc,artifact}=await compileSavedPointGraph(lines.join("\n"));
    const ids=vi.spyOn(artifact.statementIdByStatementIndex,"get");
    try {
      expect(queryDslGraphDrawableEvaluationResult(doc,{line:4,character:2})).toBeNull();
      expect(ids).not.toHaveBeenCalled();
    } finally {ids.mockRestore();}
    expect(queryDslGraphDrawableEvaluationResult(doc,{line:2,character:5})).toMatchObject({allowedKinds:["line"]});
  });

  it.each(["module", "example", "conditional", "iteration"] as const)("#2202 S3b excludes actual %s member declarations", async scope=>{
    const open=scope==="module"?"module Local() {":scope==="example"?"example {":scope==="conditional"?"if (true) {":"for i in range(min: 0, max: 0, step: 1) {";
    const lines=["nui 1",'import "./parts.nui" as lib',open,"  line Seed=segment(start:(0,0),end:(10,0))",
      "  transformCopy C(startPoint:(0,0), parts:[Part: Seed])","}",...(scope==="module"?["instance Own=Local()"]:[]),"instance Saved=lib::Mark()"];
    const {doc}=await compileSavedPointGraph(lines.join("\n"));
    expect(doc.statements.some(statement=>statement.kind==="element"&&statement.extractPart!==undefined&&statement.name==="Part")).toBe(true);
    expect(queryDslGraphDrawableEvaluationResult(doc,{line:4,character:lines[4]!.indexOf("Part:")})).toBeNull();
  });

  it.each(["duplicate-head", "duplicate-member"] as const)("#2202 S3b rejects actual malformed %s authoring", async malformed=>{
    const lines=["nui 1",'import "./parts.nui" as lib',"line Seed=segment(start:(0,0),end:(10,0))",
      ...(malformed==="duplicate-head"?["transformCopy C(startPoint:(0,0), parts:[Part: Seed])","transformCopy C(startPoint:(0,0), parts:[Peer: Seed])"]:
        ["transformCopy C(startPoint:(0,0), parts:[Part: Seed, Part: Seed])"]),"instance Saved=lib::Mark()"];
    const source=lines.join("\n"),root={kind:"root-current" as const,sourceRevision:17,normalizedSource:source,documentId:documentIdFromHost("file:///inspection/graph-point.nui")};
    const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:documentIdFromHost("file:///inspection/parts.nui"),savedSourceFingerprint:savedSourceFingerprintFromHost("fixture-2202"),normalizedSource:"nui 1\nexport module Mark() {\n  point P=coordinate(x:1,y:2)\n}"}})}});
    const artifact=graph.nodes.get(root.documentId)!.artifact;
    const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
    expect(!graph.valid||!context.valid||doc.diagnostics.some(diagnostic=>diagnostic.severity==="error")||!!doc.sourceLexicalNamespace?.collisions.length).toBe(true);
    expect(queryDslGraphDrawableEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("Part:")})).toBeNull();
  });

  it("keeps source stages, separate destination transformations, and no-value statuses distinct", async () => {
    const lines = ["nui 1", "const Zero: number = 0",
      "line Seed = segment(start: (0,0), end: (10,0))",
      "const Original: line = Seed", "move Seed(from: (0,0), to: (10,0))",
      "const Shifted: line = Seed", "line FinalLine = from(source: Shifted)",
      "path FinalPath = from(source: Shifted)",
      "move FinalLine(from: (0,0), to: (20,0))", "move FinalPath(from: (0,0), to: (20,0))",
      "reverse Seed()", "line Twin = from(source: Shifted)", "move Twin(from: (0,0), to: (20,0))",
      "path Earlier = from(source: Original)", "if (false) {", "  path Disabled = from(source: Original)", "}",
      "if (false) {", "  namespace Off {", "    line DisabledInGroup = from(source: Original)", "  }", "}",
      "const BadLine: line = segment(start: (0,0), end: (10 / Zero,0))",
      "const BadArc: path = arc(center: (0,0), radius: 10 / Zero, start: 0, end: 90, direction: @counterclockwise)",
      "line FailedLine = from(source: BadLine)", "path FailedPath = from(source: BadArc)",
      "arc SeedArc = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "path FinalArc = from(source: SeedArc)", "move FinalArc(from: (0,0), to: (20,0))"];
    const f = fixtureFromSource(lines.join("\n"), true);
    expect(f.compiled!.diagnostics).toEqual([]);
    const doc = f.compiled!.doc;
    const idOf = (name: string) => {
      const index = doc.statements.findIndex(s => s.name === name);
      const id = doc.statementMap.elementIdByStatementIndex.get(index);
      expect(id).toBeTruthy();
      return id!;
    };
    const query = (name: string) => {
      const line = lines.findIndex(text => text.trimStart().split(" ")[1] === name);
      expect(line).toBeGreaterThan(0);
      const target = queryDslDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(name) });
      expect(target?.elementId).toBe(idOf(name));
      return target!;
    };
    const a = query("FinalLine");
    const b = query("FinalPath");
    const twin = query("Twin");
    const earlier = query("Earlier");
    const stages = ["Original", "Shifted"].map((name, i) => {
      const index = doc.statements.findIndex(row => row.name === name);
      const sourceStatementId = doc.statementMap.statementIdByStatementIndex?.get(index);
      expect(sourceStatementId).toBeTruthy();
      const occurrence = { sourceStatementId: sourceStatementId!, instancePath: [] };
      expect(doc.geometryValueProgram!.filter(row => row.sourceStatementId === sourceStatementId)).toEqual([
        expect.objectContaining({ sourceStatementIndex: index, occurrence, declaredInterfaceType: "line" })
      ]);
      const consumers = i === 0 ? [earlier] : [a, b, twin];
      for (const target of consumers) expect(doc.geometryInputTargetsByElementId?.get(target.elementId)?.get("source"))
        .toMatchObject({ kind: "geometryValue", occurrence });
      return { occurrence, start: { x: i * 10, y: 0 }, end: { x: (i + 1) * 10, y: 0 } };
    });
    expect(stages[0]!.occurrence).not.toEqual(stages[1]!.occurrence);
    const arc = query("FinalArc");
    const rejected = ["FailedLine", "FailedPath"].map(query);
    const inactive = ["Disabled","DisabledInGroup"].map(name=>{
      const line=lines.findIndex(text=>text.trimStart().split(" ")[1]===name);
      expect(queryDslDrawableEvaluationResult(doc,{line,character:lines[line]!.indexOf(name)})).toBeNull();
      return idOf(name);
    });
    expect(new Set([a.elementId, b.elementId, twin.elementId, earlier.elementId, arc.elementId]).size).toBe(5);
    const options = optionsFor(f);
    expect(canUseRustEvaluationForElements(f.elements, options)).toBe(true);
    const rust = rustForMatrix();
    try {
      const both = async (configured: typeof options) => {
        const input = buildRustEvaluationInput(f.elements, configured);
        expect(input).not.toHaveProperty("inspectionSelector");
        const payloads = [evaluateElementsReferencePayload(f.elements, configured), await rust.evaluateInput(input)];
        return payloads.map(payload => evaluationPayloadToResult(payload));
      };
      for (const result of await both(options)) {
        expect(result.effectiveVisibleElementIds?.has(b.elementId)).toBe(true);
        for (const target of [a, b, twin]) {
          expect(result.computedGeometry.get(target.elementId)).toMatchObject({ elementId: target.elementId, kind: "line" });
          expect(drawableEvaluationResultRows(result, target.elementId, target.allowedKinds)?.map(row => row.value))
            .toEqual([10, [30, 0], [40, 0], 0, 180]);
        }
        for (const { occurrence, start, end } of stages) {
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence)))
            .toMatchObject({ occurrence, value: { kind: "line", start, end } });
        }
        expect(result.computedGeometry.get(earlier.elementId)).toMatchObject({
          elementId: earlier.elementId, kind: "line", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }
        });
        expect(drawableEvaluationResultRows(result, earlier.elementId, earlier.allowedKinds)?.map(row => row.value))
          .toEqual([10, [0, 0], [10, 0], 0, 180]);
        const seed = idOf("Seed");
        expect(result.computedGeometry.get(seed)).toMatchObject({ elementId: seed, start: { x: 20, y: 0 }, end: { x: 10, y: 0 } });
        expect(drawableEvaluationResultRows(result, seed, ["line"])?.map(row => row.value))
          .toEqual([10, [20, 0], [10, 0], 180, 0]);
        expect(result.computedGeometry.get(idOf("SeedArc"))).toMatchObject({ center: { x: 0, y: 0 } });
        verifyValues(drawableEvaluationResultRows(result, arc.elementId, arc.allowedKinds)!.map(row => row.value),
          [5 * Math.PI, 10, [20, 0], [30, 0], [20, 10], 90, 0, 90, 0, 90]);
        for (const id of inactive) expect(result.computedGeometry.has(id)).toBe(false);
        for (const target of rejected) {
          expect(result.computedGeometry.has(target.elementId)).toBe(false);
          expect(drawableEvaluationResultRows(result, target.elementId, target.allowedKinds)).toBeNull();
          expect(result.errors.some(error => error.elementId === target.elementId)).toBe(true);
        }
      }
      for (const result of await both({ ...options, evaluationLimitIndex: 0 })) {
        for (const target of [a, b]) expect(drawableEvaluationResultRows(result, target.elementId, target.allowedKinds)).toBeNull();
      }
      const cutoff = f.elements.findIndex(element => element.id === b.elementId);
      expect(cutoff).toBeGreaterThan(0);
      for (const result of await both({ ...options, evaluationLimitIndex: cutoff })) {
        expect(result.evaluatedElementIds.has(a.elementId)).toBe(true);
        expect(result.evaluatedElementIds.has(b.elementId)).toBe(false);
        expect(drawableEvaluationResultRows(result, a.elementId, a.allowedKinds)).not.toBeNull();
        expect(drawableEvaluationResultRows(result, b.elementId, b.allowedKinds)).toBeNull();
      }
    } finally { await rust.dispose(); }
  }, 90_000);

});

describe("#2367 S1 existing producer admission", () => {
  it("publishes exact construction-stage and immutable operand values before adding new Source selections", async () => {
    const source = [
      "nui 1",
      "const Zero: number = 0",
      "const P: point = coordinate(x: 3, y: 4)",
      "const Q: point = coordinate(x: 8, y: 9)",
      "const Bad: point = coordinate(x: 3 / Zero, y: 4)",
      "point Observed = from(source: P)",
      "point Other = from(source: Q)",
      "if (false) {", "  point Disabled = from(source: P)", "}",
      "point Failed = from(source: Bad)"
    ].join("\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const statementId = (name: string) =>
      doc.statementMap!.statementIdByStatementIndex!.get(doc.statements.findIndex(statement => statement.name === name))!;
    const id = (name: string) => {
      const element = fixture.elements.find(value => value.name === name);
      expect(element).toMatchObject({ name, type: "materializedPoint" });
      return element!.id;
    };
    const observed = id("Observed");
    const other = id("Other");
    const disabled = id("Disabled");
    const failed = id("Failed");
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    const occurrence = (name: string) => ({ sourceStatementId: statementId(name), instancePath: [] });
    for (const [elementId, sourceName] of [[observed, "P"], [other, "Q"], [failed, "Bad"]] as const) {
      expect(doc.geometryInputTargetsByElementId?.get(elementId)?.get("source")).toMatchObject({
        kind: "geometryValue", occurrence: occurrence(sourceName)
      });
    }
    const payloads = async (current: typeof options) => {
      const wire = buildRustEvaluationInput(fixture.elements, current);
      expect(wire).not.toHaveProperty("inspectionSelector");
      return [evaluateElementsReferencePayload(fixture.elements, current), await rust.evaluateInput(wire)]
        .map(payload => evaluationPayloadToResult(payload));
    };
    try {
      for (const result of await payloads(options)) {
        const values = [[observed, "P", 3, 4], [other, "Q", 8, 9]] as const;
        for (const [elementId, sourceName, x, y] of values) {
          expect(result.evaluatedElementIds.has(elementId)).toBe(true);
          expect(result.preMutationGeometry?.get(elementId)).toMatchObject({ elementId, kind: "point", x, y });
          expect(result.computedGeometry.get(elementId)).toMatchObject({ elementId, kind: "point", x, y });
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence(sourceName)))?.value)
            .toEqual({ kind: "point", x, y });
        }
        expect(result.effectiveVisibleElementIds?.has(other)).toBe(true);
        expect(result.preMutationGeometry?.has(disabled)).toBe(false);
        expect(result.preMutationGeometry?.has(failed)).toBe(false);
        expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence("Bad")))?.value).toBeUndefined();
      }
      const cutoff = fixture.elements.findIndex(element => element.id === other);
      expect(cutoff).toBeGreaterThan(fixture.elements.findIndex(element => element.id === observed));
      for (const result of await payloads({ ...options, evaluationLimitIndex: cutoff })) {
        expect(result.preMutationGeometry?.get(observed)).toMatchObject({ elementId: observed, kind: "point", x: 3, y: 4 });
        expect(result.preMutationGeometry?.has(other)).toBe(false);
        expect(result.evaluatedElementIds.has(other)).toBe(false);
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000);
});

describe("#2367 S2 compiler and producer pre-edit proof", () => {
  it("keeps direct line stage and immutable polyline occurrence distinct through TS and real Rust", async () => {
    const lines = [
      "nui 1", "line Edge = segment(start: (0, 0), end: (10, 0))",
      "move Edge(from: (0, 0), to: (4, 5))",
      "line Observed = from(source: Edge)", "path ReadAsPath = from(source: Edge)",
      "move Observed(from: (0, 0), to: (20, 30))", "move Edge(from: (0, 0), to: (100, 200))",
      "const P: path = polyline(points: [(0, 0), (4, 0), (4, 3)], closed: false)",
      "path Route = from(source: P)", "move Route(from: (0, 0), to: (40, 50))",
      "arc SeedArc = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "path ArcPath = from(source: SeedArc)", "line Hidden = from(source: Edge)",
      "if (false) {", "  line Disabled = from(source: Edge)", "}"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const id = (name: string) => {
      const element = fixture.elements.find(value => value.name === name);
      if (!element) throw new Error("Missing independent drawable " + name);
      return element.id;
    };
    const statementIndex = (name: string) => doc.statements.findIndex(s => s.name === name);
    const statementId = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statementIndex(name))!;
    const edge = id("Edge");
    const firstMove = doc.statements.findIndex(s => s.documentRange.from === lines.slice(0, 2).join("\n").length + 1);
    expect(firstMove).toBeGreaterThan(statementIndex("Edge"));
    expect(firstMove).toBeLessThan(statementIndex("Observed"));
    const stagePath = [transformationPrefixName(firstMove)];
    const occurrence = { sourceStatementId: statementId("P"), instancePath: [] };
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire).not.toHaveProperty("inspectionSelector");
    for (const name of ["Observed", "ReadAsPath"]) {
      const expected = { kind: "drawable", geometryType: "line", elementId: edge, stagePath };
      const source = doc.geometryInputTargetsByElementId?.get(id(name))?.get("source");
      expect(source).toMatchObject(expected);
      expect(source).not.toHaveProperty("pointKey");
      expect(wire.geometryInputTargets?.find(row => row.elementId === id(name))?.parameters)
        .toContainEqual(expect.objectContaining({ parameterKey: "source", target: expect.objectContaining(expected) }));
      const refs = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)
        ?.rootGeometryReferencesByStatementId.get(statementId(name))?.filter(site => site.parameterKey === "source");
      expect(refs).toHaveLength(1);
      expect(refs?.[0]?.reference).toMatchObject({ resolution: "resolved", source: "Edge" });
    }
    expect(doc.geometryInputTargetsByElementId?.get(id("Route"))?.get("source")).toMatchObject({
      kind: "geometryValue", geometryType: "path", occurrence
    });
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    const line = (x1: number, y1: number, x2: number, y2: number) => ({
      kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, length: 10
    });
    const openPath = {
      kind: "polyline", start: { x: 0, y: 0 }, end: { x: 4, y: 3 },
      closed: false, length: 7, startTangentAngleDeg: 0, endTangentAngleDeg: 270
    };
    const targetFor = (lineIndex: number, token: string) => {
      const target = queryDslMaterializedGeometryOperandEvaluationResult(doc, {
        line: lineIndex, character: lines[lineIndex]!.lastIndexOf(token)
      });
      if (!target || !("source" in target)) throw new Error("Expected exact linear target at " + lineIndex + ":" + token);
      return target;
    };
    const observedUse = targetFor(3, "Edge");
    const pathUse = targetFor(8, "P");
    const resultRows = materializedLinearOperandEvaluationResultRows;
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
        const result = evaluationPayloadToResult(payload);
        expect(result.errors).toEqual([]);
        expect(result.transformationStageGeometry?.get(transformationStageKey(edge, undefined, stagePath)))
          .toMatchObject({ elementId: edge, ...line(4, 5, 14, 5) });
        for (const name of ["Observed", "ReadAsPath"]) {
          expect(result.preMutationGeometry?.get(id(name))).toMatchObject({ elementId: id(name), ...line(4, 5, 14, 5) });
        }
        expect(result.computedGeometry.get(id("Observed"))).toMatchObject(line(24, 35, 34, 35));
        expect(result.computedGeometry.get(edge)).toMatchObject(line(104, 205, 114, 205));
        expect(result.preMutationGeometry?.get(id("Route"))).toMatchObject({ elementId: id("Route"), ...openPath });
        const immutable = result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))?.value;
        expect(immutable).toMatchObject(openPath);
        expect(immutable).not.toHaveProperty("elementId");
        // The last authored segment travels upward at 90°, but the existing
        // result row is the outward-from-end direction (270°).
        expect(immutable).toHaveProperty("segments.1", {
          start: { x: 4, y: 0 }, end: { x: 4, y: 3 }, length: 3
        });
        expect(computedReferencePathValue(immutable, "startAngleDeg")).toBe(0);
        expect(computedReferencePathValue(immutable, "endAngleDeg")).toBe(270);
        const snapshot = result.preMutationGeometry?.get(id("Observed"));
        expect(computedReferencePathValue(snapshot, "startAngleDeg")).toBe(0);
        expect(computedReferencePathValue(snapshot, "endAngleDeg")).toBe(180);
        expect(result.computedGeometry.get(id("Route"))).toMatchObject({ kind: "polyline", start: { x: 40, y: 50 }, end: { x: 44, y: 53 } });
        expect(result.preMutationGeometry?.get(id("ArcPath"))?.kind).toBe("arcLine");
        expect(result.preMutationGeometry?.has(id("Hidden"))).toBe(true);
        expect(result.effectiveVisibleElementIds?.has(id("Hidden"))).toBe(true);
        expect(result.preMutationGeometry?.has(id("Disabled"))).toBe(false);

        for (const lineIndex of [3, 4]) {
          for (const token of ["from", "source", "Edge"]) {
            expect(resultRows(result, targetFor(lineIndex, token))?.map(row => row.value))
              .toEqual([10, [4, 5], [14, 5], 0, 180]);
          }
        }
        for (const token of ["from", "source", "P"]) {
          expect(resultRows(result, targetFor(8, token))?.map(row => row.value))
            .toEqual([7, [0, 0], [4, 3], false, 0, 270]);
        }
        expect(resultRows(result, targetFor(11, "SeedArc"))?.map(row => row.field)).toEqual([
          "length", "radius", "center", "start", "end", "startAngleDeg", "endAngleDeg",
          "sweepAngleDeg", "startRadiusAngleDeg", "endRadiusAngleDeg"
        ]);
        expect(resultRows(result, targetFor(12, "Edge"))).not.toBeNull();
        expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:14,character:lines[14]!.indexOf("source")})).toBeNull();
        const wrongStage = new Map(result.transformationStageGeometry);
        wrongStage.delete(transformationStageKey(edge, undefined, stagePath));
        expect(resultRows({ ...result, transformationStageGeometry: wrongStage }, observedUse)).toBeNull();
        const key = geometryValueOccurrenceKey(occurrence);
        const wrongOccurrence = new Map(result.computedGeometryValues);
        const entry = wrongOccurrence.get(key)!;
        wrongOccurrence.set(key, { ...entry, occurrence: { ...occurrence, sourceStatementId: "same-value-peer" } });
        expect(resultRows({ ...result, computedGeometryValues: wrongOccurrence }, pathUse)).toBeNull();
      }
      const cutoff = fixture.elements.findIndex(element => element.id === id("Route"));
      expect(cutoff).toBeGreaterThan(0);
      const limited = { ...options, evaluationLimitIndex: cutoff };
      for (const payload of [
        evaluateElementsReferencePayload(fixture.elements, limited),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, limited))
      ]) {
        const result = evaluationPayloadToResult(payload);
        expect(resultRows(result, observedUse)?.map(row => row.value)).toEqual([10, [4, 5], [14, 5], 0, 180]);
        expect(result.evaluatedElementIds.has(id("Route"))).toBe(false);
        expect(resultRows(result, pathUse)).toBeNull();
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

describe("#2367 S3 ordinary scope and concrete publication matrix in actual TS/Rust", () => {
  it.each([false, true])("proves stage or occurrence through every admitted shape (grouped=%s)", async grouped => {
    const ends = (start: readonly [number, number], end: readonly [number, number]) => [
      { field: "start", value: start }, { field: "end", value: end }
    ];
    const directions = (start: number, end: number) => [
      { field: "startAngleDeg", value: start }, { field: "endAngleDeg", value: end }
    ];
    const length = (lengthKind: string, value: number) => ({ field: "length", value, lengthKind });
    const straight = (kind: "line" | "curve" | "path", mm: number,
      start: readonly [number, number], end: readonly [number, number], endAngle: number) => [
      length(kind, mm), ...ends(start, end),
      ...(kind === "path" ? [{ field: "closed", value: false }] : []), ...directions(0, endAngle)
    ];
    // Radius 10, quarter turn CCW: tangents face away from each endpoint.
    const quarterArc = (x: number, y: number) => [
      length("arc", Math.PI * 5), { field: "radius", value: 10 }, { field: "center", value: [x,y] },
      { field: "start", value: [x + 10,y] }, { field: "end", value: [expect.closeTo(x, 12), y + 10] },
      ...directions(90, 0), { field: "sweepAngleDeg", value: 90 },
      { field: "startRadiusAngleDeg", value: 0 }, { field: "endRadiusAngleDeg", value: 90 }
    ];
    const shapes = [
      ["Edge", "line", straight("line", 10, [4,5], [14,5], 180)],
      ["Round", "arcLine", quarterArc(0,0)],
      ["Curve", "bezierCurve", straight("curve", 10, [0,0], [10,0], 180)],
      ["Inset", "offsetLine", straight("path", 10, [4,3], [14,3], 180)],
      ["Joined", "joinedPath", straight("path", 20, [4,5], [14,15], 270)],
      ["Poly", "polyline", straight("path", 7, [0,0], [4,3], 270)],
      ["DrawArc", "arcLine", quarterArc(20,30)],
      ["DrawPoly", "polyline", straight("path", 7, [10,10], [14,13], 270)],
      ["BaseOnly", "line", straight("line", 6, [6,2], [12,2], 180)]
    ] as const;
    const contents = [
      "line Edge = segment(start: (0,0), end: (10,0))",
      "move Edge(from: (0,0), to: (4,5))",
      "const Round: path = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "curve Curve = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      "line Inset = offset(sources: [Edge], distance: 2, side: @right, closed: false)",
      "line Next = segment(start: (14,5), end: (14,15))",
      "line Joined = join(paths: [Edge, Next], closed: false)",
      "const Poly: path = polyline(points: [(0,0),(4,0),(4,3)], closed: false)",
      "arc DrawArc = arc(center: (20,30), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      "line DrawPoly = polyline(points: [(10,10),(14,10),(14,13)], closed: false)",
      "line BaseOnly = segment(start: (6,2), end: (12,2))",
      ...shapes.map(([name]) => `path Result${name} = from(source: ${name})`),
      "move BaseOnly(from: (0,0), to: (50,60))",
      "move ResultEdge(from: (0,0), to: (20,30))"
    ];
    const lines = ["nui 1", ...(grouped ? ["namespace G {", ...contents.map(text => "  " + text), "}"] : contents)];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const statement = (name: string) => doc.statements.findIndex(s => s.name === name);
    const id = (name: string) => doc.statementMap!.elementIdByStatementIndex.get(statement(name))!;
    const sid = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(statement(name))!;
    const options = optionsFor(fixture), wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire).not.toHaveProperty("inspectionSelector");
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const evaluations = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]
        .map(payload => evaluationPayloadToResult(payload));
      for (const [name, kind, expectedRows] of shapes) {
        const destination = "Result" + name, idDestination = id(destination);
        const lineIndex = lines.findIndex(row => row.includes(`path ${destination} =`));
        const exactInput = name === "Round" || name === "Poly"
          ? { kind: "geometryValue", occurrence: { sourceStatementId: sid(name), instancePath: [] } }
          : { kind: "drawable", elementId: id(name), stagePath: [name === "Edge" ? (grouped ? "$prefix:3" : "$prefix:2") : name === "BaseOnly" ? "base" : "final"] };
        expect(wire.geometryInputTargets?.find(row => row.elementId === idDestination)?.parameters)
          .toContainEqual(expect.objectContaining({ parameterKey: "source", target: expect.objectContaining(exactInput) }));
        for (const token of ["from", "source", name]) {
          const target = queryDslMaterializedGeometryOperandEvaluationResult(doc, {line: lineIndex, character: lines[lineIndex]!.lastIndexOf(token)});
          if (!target || !("source" in target)) throw new Error("missing exact construction/source target in " + destination);
          expect(target).toMatchObject({destinationStatementId: sid(destination), elementId: idDestination, source: exactInput});
          for (const evaluation of evaluations) {
            expect(evaluation.errors).toEqual([]);
            const rows = materializedLinearOperandEvaluationResultRows(evaluation, target);
            expect(rows).toEqual(expectedRows);
            const construction = evaluation.preMutationGeometry?.get(idDestination);
            expect(construction).toMatchObject({elementId: idDestination, kind});
            if (target.source.kind === "geometryValue") {
              const occurrence = target.source.occurrence;
              const key = geometryValueOccurrenceKey(occurrence);
              const publication = evaluation.computedGeometryValues?.get(key);
              expect(publication).toMatchObject({occurrence: {sourceStatementId: sid(name), instancePath: []}, value: {kind}});
              const wrong = new Map(evaluation.computedGeometryValues);
              wrong.delete(key);
              expect(materializedLinearOperandEvaluationResultRows({...evaluation, computedGeometryValues: wrong}, target)).toBeNull();
            } else {
              const source = target.source;
              const published = name === "Edge"
                ? evaluation.transformationStageGeometry?.get(transformationStageKey(source.elementId, undefined, source.stagePath))
                : evaluation.computedGeometry.get(source.elementId);
              expect(published).toMatchObject({elementId: id(name), kind});
              if (name === "Edge") {
                expect(published).toMatchObject({start: {x:4,y:5}, end: {x:14,y:5}});
                expect(construction).toMatchObject({start: {x:4,y:5}, end: {x:14,y:5}});
                expect(evaluation.computedGeometry.get(idDestination)).toMatchObject({start: {x:24,y:35}, end: {x:34,y:35}});
              }
              if (name === "BaseOnly") {
                expect(construction).toMatchObject({start: {x:6,y:2}, end: {x:12,y:2}});
                expect(published).toMatchObject({start: {x:56,y:62}, end: {x:62,y:62}});
              }
            }
          }
        }
      }
    } finally { await rust.dispose(); }
  }, 90_000);
});

it.each([false, true])("#2367 S4 reads eight exact authored construction publications through both engines (Group=%s)", async grouped => {
  const declarations = [
    ["A", "coordinate", "point", "point A = coordinate(x: 3, y: 4)", [[3, 4], 3, 4]],
    ["L", "segment", "line", "line L = segment(start: (0,0), end: (10,0))", [10, [0, 0], [10, 0], 0, 180]],
    ["P", "polar", "line", "line P = polar(start: (0,0), angle: 0, length: 10)", [10, [0, 0], [10, 0], 0, 180]],
    ["R", "arc", "arcLine", "arc R = arc(center: (0,0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
      [Math.PI * 5, 10, [0, 0], [10, 0], [0, 10], 90, 0, 90, 0, 90]],
    ["B", "bezier", "bezierCurve", "curve B = bezier(start: (0,0), end: (10,0), startAngle: 0, startLength: 3, endAngle: 0, endLength: 3)",
      [10, [0, 0], [10, 0], 0, 180]],
    ["Q", "polyline", "polyline", "line Q = polyline(points: [(0,0),(0,0),(4,0),(4,3)], closed: false)",
      [7, [0, 0], [4, 3], false, 0, 270]],
    ["O", "offset", "offsetLine", "line O = offset(sources: [L], distance: 2, side: @right, closed: false)",
      [10, [0, -2], [10, -2], false, 0, 180]],
    ["J", "join", "joinedPath", "line J = join(paths: [L, N], closed: false)", [20, [0, 0], [10, 10], false, 0, 270]]
  ] as const;
  const body = [...declarations.slice(0, -1).map(row => row[3]), "line N = segment(start: (10,0), end: (10,10))",
    declarations[7][3], "move L(from: (0,0), to: (20,30))", "move R(from: (0,0), to: (20,30))"];
  const lines = ["nui 1", ...(grouped ? ["namespace G {", ...body.map(text => "  " + text), "}"] : body)];
  const fixture = fixtureFromSource(lines.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const wire = buildRustEvaluationInput(fixture.elements, options);
  expect(wire).not.toHaveProperty("inspectionSelector");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
      expect(payload.errors).toEqual([]);
      expect(payload).not.toHaveProperty("inspectionResult");
      const evaluation = evaluationPayloadToResult(payload);
      for (const [name, callee, kind, declaration, expected] of declarations) {
        const line = lines.findIndex(text => text.trim() === declaration);
        const target = queryDslDirectConstructionEvaluationResult(doc, { line, character: lines[line]!.indexOf(callee + "(") })!;
        const named = queryDslDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(" " + name + " ") + 1 })!;
        expect(target).toMatchObject({ elementId: named.elementId, allowedKinds: [kind] });
        expect(doc.spans.sourceMap.source.slice(target.token.from, target.token.to)).toBe(callee);
        const rows = directConstructionEvaluationResultRows(evaluation, target);
        expect(rows).toHaveLength(expected.length);
        expected.forEach((value, index) => {
          const actual = rows![index]!.value;
          if (Array.isArray(value)) {
            expect(actual).toHaveLength(2);
            value.forEach((axis, i) => expect((actual as readonly number[])[i]).toBeCloseTo(axis, 8));
          } else if (typeof value === "number") expect(actual).toBeCloseTo(value, 8);
          else expect(actual).toBe(value);
        });
        if (name === "L" || name === "R") {
          expect(drawableEvaluationResultRows(evaluation, named.elementId, named.allowedKinds)
            ?.find(row => row.field === (name === "L" ? "start" : "center"))?.value).toEqual([20, 30]);
        }
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([false, true])("#2367 S4 keeps exact callee results across visibility, failure and real evaluation limits (Group=%s)", async grouped => {
  const declarations = [
    ["Hidden", "point Hidden = coordinate(x: 3, y: 4)"],
    ["Failed", "point Failed = coordinate(x: 1 / Zero, y: 8)"],
    ["Healthy", "point Healthy = coordinate(x: 11, y: 12)"]
  ] as const;
  const body = declarations.map(([, declaration]) => declaration);
  const lines = ["nui 1", "const Zero: number = 0",
    ...(grouped ? ["namespace G {", ...body.map(row => "  " + row), "}"] : body)];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const [hidden, failed, healthy] = declarations.map(([name, declaration]) => {
    const line = lines.findIndex(row => row.trim() === declaration);
    const target = queryDslDirectConstructionEvaluationResult(doc, { line, character: lines[line]!.indexOf("coordinate(") });
    const nameTarget = queryDslDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(name) });
    if (!target || !nameTarget) throw new Error("missing exact authored target for " + name);
    expect(target).toMatchObject({ elementId: nameTarget.elementId, allowedKinds: ["point"] });
    return target;
  });
  expect(new Set([hidden!.elementId, failed!.elementId, healthy!.elementId]).size).toBe(3);
  const cutoff = fixture.elements.findIndex(element => element.id === failed!.elementId);
  expect(cutoff).toBeGreaterThan(0);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const pointRows = (x: number, y: number) => [
    { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
  ];
  try {
    for (const limit of [0, cutoff, undefined]) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const wire = buildRustEvaluationInput(fixture.elements, options);
      expect(wire).not.toHaveProperty("inspectionSelector");
      expect(wire.elements.slice(0, cutoff).map(element => element.id)).toContain(hidden!.elementId);
      expect(wire.elements.slice(0, cutoff).map(element => element.id)).not.toContain(healthy!.elementId);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.evaluationLimitIndex).toBe(limit ?? fixture.elements.length);
        expect(evaluated.errors.map(error => error.elementId)).toEqual(limit === undefined ? [failed!.elementId] : []);
        expect(evaluated.effectiveVisibleElementIds?.has(hidden!.elementId)).toBe(limit !== 0);
        expect(evaluated.evaluatedElementIds.has(hidden!.elementId)).toBe(limit !== 0);
        expect(evaluated.evaluatedElementIds.has(healthy!.elementId)).toBe(limit === undefined);
        expect(evaluated.preMutationGeometry?.has(failed!.elementId)).toBe(false);
        expect(directConstructionEvaluationResultRows(evaluated, failed!)).toBeNull();
        expect(directConstructionEvaluationResultRows(evaluated, hidden!)).toEqual(limit === 0 ? null : pointRows(3, 4));
        expect(directConstructionEvaluationResultRows(evaluated, healthy!)).toEqual(limit === undefined ? pointRows(11, 12) : null);
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([false, true])("#2367 S5 preserves point construction publications and controls (Group=%s)", async grouped => {
  const shapes = [
    ["Off", "offset", "offsetPoint", "from: A, dx: 2, dy: 3", [2, 3]],
    ["Pol", "polar", "polarOffsetPoint", "from: A, angle: 90, distance: 5", [0, 5]],
    ["BetR", "between", "divisionPoint", "start: A, end: B, ratio: 0.25", [2.5, 0]],
    ["BetD", "between", "divisionPoint", "start: A, end: B, distance: 7", [7, 0]],
    ["LineR", "onLine", "lineDivisionPoint", "from: H#start, ratio: 0.4", [4, 0]],
    ["LineD", "onLine", "lineDivisionPoint", "from: H#end, distance: 3", [7, 0]],
    ["Meet", "intersection", "intersectionPoint", "line1: H, line2: V", [4, 0]]
  ] as const;
  const body = [
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "line H = segment(start: A, end: B)", "line V = segment(start: (4,-5), end: (4,5))",
    "line Parallel = segment(start: (1,3), end: (11,3))",
    ...shapes.map(([name, callee, , input]) =>
      `point ${name} = ${callee}(${input})`),
    "point Bad = intersection(line1: H, line2: Parallel)",
    "point BadBetween = between(start: A, end: A, distance: 1)",
    "line Degenerate = segment(start: A, end: A)",
    "point BadOnLine = onLine(from: Degenerate#start, distance: 1)",
    "point After = offset(from: B, dx: 2, dy: 3)",
    "if (false) {", "  point Disabled = offset(from: A, dx: 5, dy: 6)", "}"
  ];
  const lines = ["nui 1", ...(grouped ? ["namespace 確認 {", ...body.map(line => "  " + line), "}"] : body)];
  const fixture = fixtureFromSource(lines.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const target = (name: string, callee: string) => {
    const line = lines.findIndex(row => row.includes(`point ${name} =`));
    const item = queryDslDirectConstructionEvaluationResult(doc, { line, character: lines[line]!.indexOf(callee + "(") });
    const named = queryDslDrawableEvaluationResult(doc, { line, character: lines[line]!.indexOf(name + " =") });
    expect(item).toMatchObject({ elementId: named?.elementId, allowedKinds: ["point"] });
    expect(doc.spans.sourceMap.source.slice(item!.token.from, item!.token.to)).toBe(callee);
    expect(doc.statementMap!.statementIdByStatementIndex!.get(item!.statementIndex)).toBe(item!.destinationStatementId);
    return item!;
  };
  const admitted = shapes.map(([name, callee, type, , expected]) => {
    const pick = target(name, callee);
    expect(fixture.elements.find(element => element.id === pick.elementId)?.type).toBe(type);
    return { pick, expected };
  });
  const failed = target("Bad", "intersection");
  const failedBetween = target("BadBetween", "between");
  const failedOnLine = target("BadOnLine", "onLine");
  const after = target("After", "offset");
  const disabledLine=lines.findIndex(row=>row.includes("point Disabled ="));
  expect(queryDslDirectConstructionEvaluationResult(doc,{line:disabledLine,character:lines[disabledLine]!.indexOf("offset(")})).toBeNull();
  const disabledId=fixture.elements.find(e=>e.name==="Disabled")!.id;
  const cutoff = fixture.elements.findIndex(element => element.id === failed.elementId);
  expect(cutoff).toBeGreaterThan(0);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const limit of [0, cutoff, undefined]) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const wire = buildRustEvaluationInput(fixture.elements, options);
      expect(wire).not.toHaveProperty("inspectionSelector");
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors.map(error => error.elementId)).toEqual(limit === undefined
          ? [failed.elementId, failedBetween.elementId, failedOnLine.elementId] : []);
        expect(evaluated.effectiveVisibleElementIds?.has(admitted[0]!.pick.elementId)).toBe(limit !== 0);
        for (const { pick, expected: [x, y] } of admitted) {
          const rows = directConstructionEvaluationResultRows(evaluated, pick);
          if (limit === 0) {
            expect(rows).toBeNull();
            continue;
          }
          expect(rows?.map(row => row.field)).toEqual(["coordinates", "x", "y"]);
          expect(rows?.[0]?.value).toEqual([expect.closeTo(x, 8), expect.closeTo(y, 8)]);
          expect(rows?.[1]?.value).toBeCloseTo(x, 8);
          expect(rows?.[2]?.value).toBeCloseTo(y, 8);
          expect(directConstructionEvaluationResultRows({ ...evaluated, preMutationGeometry: new Map() }, pick)).toBeNull();
        }
        for (const point of [failed, failedBetween, failedOnLine]) {
          expect(directConstructionEvaluationResultRows(evaluated, point)).toBeNull();
        }
        expect(evaluated.preMutationGeometry?.has(disabledId)).toBe(false);
        expect(directConstructionEvaluationResultRows(evaluated, after)?.[0]?.value ?? null)
          .toEqual(limit === undefined ? [12, 3] : null);
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

describe("#2417 authored reference names", () => {
  it.each([
    {
      scenario: "#3033 root self construction-input provenance",
      lines: [
        "const Size:number=3",
        "namespace Origin {",
        '  text Tag=label(text:(sourceName(Tag#input#size) ?? ""),anchor:(0,0),size:Size)',
        "}"
      ],
      expected: "Size"
    },
    ...[
      ["#3033 direct alias", "sourceName(Tag#input#size) ?? \"\"", "Alias", "Size"],
      ["#3033 anonymous input", "sourceName(Tag#input#size) ?? \"none\"", "3", "none"],
      ["#3033 calculated input", "sourceName(Tag#input#size) ?? \"none\"", "Size+1", "none"],
      ["#3033 interpolation", '"origin=${sourceName(Tag#input#size) ?? Fallback}"', "Size", "origin=Size"],
      ["#3033 ordinary numeric interpolation", '"${Tag#input#size}"', "Size", "3"]
    ].map(([scenario, expression, size, expected]) => ({
      scenario,
      lines: ["const Size:number=3", "const Alias:number=Size", 'const Fallback:string="none"', `text Tag=label(text:${expression},anchor:(0,0),size:${size})`],
      expected
    })),
    {
      scenario: "static name without a dependency on the drawable being evaluated",
      lines: [
        "const Waist: number = 10",
        'text Tag = label(text: nameOf(Tag) + "/" + nameOf(Waist) + "/" + nameOf(Future), anchor: (3, 4), size: 2)',
        "point Future = coordinate(x: 0, y: 0)"
      ],
      expected: "Tag/Waist/Future"
    },
    {
      scenario: "a standalone nameOf as the entire text argument without scalar bindings",
      lines: ["text Tag = label(text: nameOf(Tag), anchor: (3, 4), size: 2)"],
      expected: "Tag"
    },
    {
      scenario: "a static name in a typed scalar initializer",
      lines: [
        "namespace Outer {",
        "  const Width: number = 10",
        "}",
        "const Caption: string = nameOf(Outer::Width)",
        "text Tag = label(text: Caption, anchor: (3, 4), size: 2)"
      ],
      expected: "Width"
    },
    {
      scenario: "the static name of a public slot instead of its private backing declaration",
      lines: [
        "module Pattern() {",
        "  const Internal: number = 10",
        "  point Guide = coordinate(x: 0, y: 0)",
        "  export { Width: Internal, Mark: Guide }",
        "}",
        "instance P = Pattern()",
        "const Alias: number = (P.Width)",
        'const PName: string = sourceName(P.Width) ?? "none"',
        'const AliasName: string = sourceName(Alias) ?? "none"',
        'const Caption: string = nameOf(P.Width) + "/" + nameOf(P.Mark) + "/" + PName + "/" + AliasName',
        "text Tag = label(text: Caption, anchor: (3, 4), size: 2)"
      ],
      expected: "Width/Mark/Width/Width"
    },
    {
      scenario: "declared numeric input provenance rather than a computed geometry attribute",
      lines: [
        "const Radius: number = 10",
        "arc Named = arc(center: (0, 0), radius: Radius, start: 0, end: 90, direction: @counterclockwise)",
        "arc Literal = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: @counterclockwise)",
        "arc Formula = arc(center: (0, 0), radius: Radius + 1, start: 0, end: 90, direction: @counterclockwise)",
        "const Alias: number = Named#input#radius",
        'const A: string = sourceName(Alias) ?? "none"',
        'const B: string = sourceName(Literal#input#radius) ?? "none"',
        'const C: string = sourceName(Formula#input#radius) ?? "none"',
        'text Tag = label(text: A + "/" + B + "/" + C, anchor: (3, 4), size: 2)'
      ],
      expected: "Radius/none/none"
    },
    ...[
      ["nameOf(P.Width)", "Width"],
      ['sourceName(P.Width) ?? "none"', "Width"],
      ['"name=${nameOf(P.Width)}"', "name=Width"],
      ['"origin=${sourceName(P.Width) ?? Fallback}"', "origin=Width"]
    ].map(([expression, expected]) => ({
      scenario: "public reference name in a label: " + expression,
      lines: [
        "module Pattern() {",
        "  const Secret: number = 10",
        "  export { Width: Secret }",
        "}",
        "instance P = Pattern()",
        'const Fallback: string = "none"',
        `text Tag = label(text: ${expression}, anchor: (3, 4), size: 2)`
      ],
      expected
    })),
    {
      scenario: "lexical shadowing and explicit Group qualification",
      lines: [
        "const Waist: number = 10",
        "namespace Outer {",
        "  const Width: number = 10",
        "  namespace Inner {",
        "    const Width: number = Waist",
        '    text Tag = label(text: nameOf(Outer::Width) + "/" + (sourceName(Width) ?? "none"), anchor: (3, 4), size: 2)',
        "  }",
        "}"
      ],
      expected: "Width/Waist"
    },
    {
      scenario: "an alias chain versus a same-value independent producer and an anonymous calculation",
      lines: [
        "const Waist: number = 10",
        "const Width: number = Waist",
        "const RoundTrip: number = Width",
        "const Independent: number = 10",
        "const Formula: number = Waist * 2",
        'const Left: string = sourceName(RoundTrip) ?? "none"',
        'const Middle: string = sourceName(Independent) ?? "none"',
        'const Right: string = sourceName(Formula) ?? "none"',
        'text Tag = label(text: Left + "/" + Middle + "/" + Right, anchor: (3, 4), size: 2)'
      ],
      expected: "Waist/Independent/none"
    }
  ])("renders $scenario through actual TypeScript and Rust", async ({ scenario, lines, expected }) => {
    const source = ["nui 1", ...lines].join("\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    if (scenario.startsWith("#3033")) {
      const compiled = fixture.compiled!.doc;
      const sourceRevision = compiled.spans.sourceMap.sourceRevision;
      const query = (position: number) => queryDslDefinition({source:{normalizedSource:source,sourceRevision},position, semantic:{sourceRevision,compiled}})?.declarationRange;
      const receiver = source.indexOf("Tag#input#size");
      const owner = source.indexOf("text Tag") + "text ".length;
      const input = source.lastIndexOf("size:");
      expect(query(receiver + 1)).toEqual({from:owner,to:owner+3});
      expect(query(receiver + "Tag#input#".length)).toEqual({from:input,to:input+4});
      if (scenario === "#3033 root self construction-input provenance") {
        const declaration = source.indexOf("Size:number");
        expect(query(source.lastIndexOf("Size") + 1)).toEqual({from:declaration,to:declaration+4});
      }
    }
    if (expected === "Tag/Waist/Future") {
      const resolution = fixture.compiled!.doc;
      const template = [...resolution.textTemplates!.values()].find(value => value.staticNameReferences?.length === 3);
      expect(template?.staticNameReferences?.map(ref => ref.name)).toEqual(["Tag", "Waist", "Future"]);
      expect(template?.dependencies).toEqual([]);
      for (const [name, declaration] of [["Tag", "text Tag"], ["Waist", "const Waist"], ["Future", "point Future"]]) {
        const position = source.indexOf(`nameOf(${name})`) + "nameOf(".length;
        const from = source.indexOf(declaration!) + declaration!.lastIndexOf(" ") + 1;
        expect(queryDslDefinition({ source: { normalizedSource: source, sourceRevision: 1 }, position,
          semantic: { sourceRevision: 1, compiled: resolution } })?.declarationRange).toEqual({ from, to: from + name!.length });
      }
    }
    const text = fixture.elements.find(element => element.type === "text" && element.name === "Tag");
    if (!text) throw new Error("expected the authored Tag drawable");
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        expect(evaluated.computedGeometry.get(text.id)).toMatchObject({ kind: "text", elementId: text.id, text: expected,
          ...(scenario.startsWith("#3033") ? {fontSize:scenario === "#3033 calculated input" ? 4 : 3} : {}) });
      }
    } finally { await rust.dispose(); }
  }, 60_000);
});

it.each([
  ["size:3", "Tag#input#missing", "construction-input-unknown"],
  ["size:3", "Tag#input#anchor", "construction-input-unsupported"],
  ["size:3", "Tag#input#angleDeg", "construction-input-omitted"]
])("#3033 diagnoses unavailable authored input %s %s", (size, input, code) => {
  const source = ["nui 1", "const Fallback:string=\"none\"",
    `text Tag=label(text:sourceName(${input}) ?? Fallback,anchor:(0,0),${size})`].join("\n");
  const compiled = compileFreshCanonicalText(source,true);
  const member=input.slice(input.lastIndexOf("#")+1); const at=source.indexOf(input)+input.length-member.length;
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({severity:"error", code:"text-template-hole-invalid",
    presentation: expect.objectContaining({key:`diagnostic.${code}`}), physicalSpan:expect.objectContaining({segments:[{from:at,to:at+member.length}]})}));
});

it("#3033 follows another construction input's actual producer without reading its drawable", async()=>{
  const source=["nui 1", "const Size:number=3", "point P=coordinate(x:Size,y:0)",
    'text Tag=label(text:sourceName(Tag#input#size) ?? "none",anchor:(0,0),size:P#input#x)'].join("\n");
  const fixture=fixtureFromSource(source,true); const options=optionsFor(fixture);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluateInput(buildRustEvaluationInput(fixture.elements,options))]){
    const result=evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(fixture.elements.find(row=>row.name==="Tag")!.id)).toMatchObject({kind:"text",text:"Size",fontSize:3});
  }} finally {await rust.dispose();}
});

it("#3033 keeps an actual self-input cycle invalid", () => {
  const source = 'nui 1\ntext Tag=label(text:sourceName(Tag#input#size) ?? "none",anchor:(0,0),size:Tag#input#size)';
  const compiled = compileFreshCanonicalText(source,true);
  expect(compiled.diagnostics.some(row=>row.code==="dependency-cycle")).toBe(true);
});

it("#3033 propagates failure from a distinct construction input instead of returning unnamed", async () => {
  const fixture=fixtureFromSource(["nui 1", "const Zero:number=0", "const Bad:number=10/Zero",
    'text Tag=label(text:sourceName(Tag#input#size) ?? "none",anchor:(0,0),size:Bad)',
    'text Control=label(text:sourceName(Control#input#size) ?? "none",anchor:(0,3),size:Zero+2)'
  ].join("\n"),true);
  const options=optionsFor(fixture); const failed=fixture.elements.find(row=>row.name==="Tag")!;
  const control=fixture.elements.find(row=>row.name==="Control")!;
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluateInput(buildRustEvaluationInput(fixture.elements,options))]){
    const result=evaluationPayloadToResult(payload);
    expect(result.errors.some(row=>row.elementId===failed.id)).toBe(true);
    expect(result.computedGeometry.has(failed.id)).toBe(false);
    expect(result.computedGeometry.get(control.id)).toMatchObject({kind:"text",text:"none",fontSize:2});
  }} finally {await rust.dispose();}
});

it("#2417 propagates a failed evaluated source instead of substituting an unnamed result", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const Zero: number = 0",
    "const Bad: number = 10 / Zero",
    'text Failed = label(text: sourceName(Bad) ?? "unnamed", anchor: (0, 0), size: 2)',
    'text Control = label(text: sourceName(Zero) ?? "unnamed", anchor: (0, 3), size: 2)'
  ].join("\n"), true);
  const failed = fixture.elements.find(element => element.name === "Failed")!;
  const control = fixture.elements.find(element => element.name === "Control")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors.some(error => error.elementId === failed.id)).toBe(true);
      expect(evaluated.computedGeometry.has(failed.id)).toBe(false);
      expect(evaluated.computedGeometry.get(control.id)).toMatchObject({ kind: "text", text: "Zero" });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2417 names a Module parameter and a disabled drawable without reading their values", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "module Pattern(Width: number) {",
    '  const Caption: string = nameOf(Width) + "/" + nameOf(Guide)',
    "  point Guide = coordinate(x: Width, y: 0)",
    "  text Note = label(text: Caption, anchor: (0, 0), size: 2)",
    "}",
    "instance First = Pattern(Width: 4)",
    "instance Second = Pattern(Width: 19)"
  ].join("\n"), true);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].flatMap(geometry => geometry.kind === "text" ? [geometry.text] : []))
        .toEqual(["Width/Guide", "Width/Guide"]);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2417 distinguishes supplied, default, anonymous and forwarded Module origins per instance", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "const DefaultWidth: number = 10",
    "const FirstWidth: number = 10",
    "const SecondWidth: number = 10",
    "module Leaf(Width: number = DefaultWidth) {",
    '  text Note = label(text: sourceName(Width) ?? "unnamed", anchor: (0, 0), size: 2)',
    "}",
    "module Wrapper(Width: number) {",
    "  instance Child = Leaf(Width: Width)",
    "}",
    "instance First = Leaf(Width: FirstWidth)",
    "instance Default = Leaf()",
    "instance Anonymous = Leaf(Width: 10)",
    "instance Forwarded = Wrapper(Width: SecondWidth)"
  ].join("\n"), true);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].flatMap(geometry => geometry.kind === "text" ? [geometry.text] : []).sort())
        .toEqual(["DefaultWidth", "FirstWidth", "SecondWidth", "unnamed"]);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2417 reads the saved public slot identity without exposing the backing name", async () => {
  const source = [
    "nui 1", 'import "./parts.nui" as lib',
    "const Secret: number = 10",
    "instance Part = lib::Pattern()",
    "const Alias: number = Part.VisibleWidth",
    'const A: string = nameOf(Part.VisibleWidth)',
    'const B: string = sourceName(Alias) ?? "none"',
    'text Tag = label(text: A + "/" + B, anchor: (0, 0), size: 2)'
  ].join("\n");
  const dependency = [
    "nui 1", "const DefaultWidth: number = 10", "export module Pattern(Width: number = DefaultWidth) {",
    "  const Secret: number = Width",
    '  const Caption: string = sourceName(Width) ?? "unnamed"',
    "  text Note = label(text: Caption, anchor: (0, 0), size: 2)",
    "  export { VisibleWidth: Secret }", "}"
  ].join("\n");
  const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
    documentId: documentIdFromHost("file:///source-name/main.nui") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (_importer, request) => request === "./parts.nui"
      ? { status: "loaded", snapshot: { kind: "dependency-saved",
        documentId: documentIdFromHost("file:///source-name/parts.nui"),
        savedSourceFingerprint: savedSourceFingerprintFromHost("source-name-parts"), normalizedSource: dependency } }
      : { status: "failed", reason: "missing" } }
  });
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
  expect(context.valid).toBe(true);
  const compiled = compileDslDocument(source, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: root.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true });
  expect(compiled.diagnostics).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("missing current saved graph result");
  const elements = compiled.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
  expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(elements, options), await rust.evaluateInput(buildRustEvaluationInput(elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect([...evaluated.computedGeometry.values()].flatMap(geometry => geometry.kind === "text" ? [geometry.text] : []).sort())
        .toEqual(["DefaultWidth", "VisibleWidth/VisibleWidth"]);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  ["defaults", "", false, "", "foreground/none/1/solid/1"],
  ["authored style on open geometry", "[Ink]", false, "", "#2a6688/#6f2f00/0/dashed/0.25"],
  ["ordinary drawable with Style", "[Ink]", false, "", "#2a6688/#6f2f00/0/dashed/0.25"],
  ["Layer membership", "[Ink]", false, "", "#2a6688/#6f2f00/0/dashed/0.25"],
  ["explicit generated drawable", "[Ink]", true, "", "#2a6688/#6f2f00/0/dashed/0.25"]
])("#2418 S1 reads the five effective Style settings through TypeScript and Rust: %s", async (scenario, selector, indexed, activityArgument, expected) => {
  const receiver = indexed ? "Edge[1]" : "Edge";
  const layerOff = scenario === "Layer membership";
  const fixture = fixtureFromSource([
    "nui 1",
    ...(layerOff ? ["layer InkLayer"] : []),
    ...(selector ? ["style Ink {",
    "  color: #2A6688,",
    "  fill: #6F2F00,",
    "  width: 0px,",
    "  lineType: dashed,",
    "  fillOpacity: 0.25,",
    "}"] : []),
    ...(indexed ? [
      "for i in range(min: 0, max: 1, step: 1) {",
      `  line Edge${selector} = segment(start: (0, i), end: (20, i))`,
      "}"
    ] : [`line Edge${selector}${layerOff ? " in InkLayer" : ""} = segment(start: (0, 0), end: (20, 0)${activityArgument})`]),
    `const Color: string = ${receiver}#style#color`,
    `const Fill: string? = ${receiver}#style#fill`,
    `const Width: number = ${receiver}#style#width`,
    `const Type: string = string(${receiver}#style#lineType)`,
    `const Opacity: number = ${receiver}#style#fillOpacity`,
    'const DisplayFill: string = Fill ?? "none"',
    'text Tag = label(text: "${Color}/${DisplayFill}/${Width}/${Type}/${Opacity}", anchor: (2, 3), size: 2)'
  ].join("\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const label = fixture.elements.find(element => element.name === "Tag");
  expect(label).toBeDefined();
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label!.id)).toMatchObject({ kind: "text", text: expected });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S1 keeps public drawable Style reads scoped to the exact Module instance", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "style Ink {", "  color: #2A6688,", "  fill: #6F2F00,", "  width: 0px,", "}",
    "module Maker() {",
    "  line Edge = segment(start: (0, 0), end: (20, 0))",
    "  export { Edge: Edge }",
    "}",
    "instance Plain = Maker()",
    "instance Painted[Ink] = Maker()",
    "const PlainColor: string = Plain.Edge#style#color",
    "const PaintedColor: string = Painted.Edge#style#color",
    "const PaintedFill: string? = Painted.Edge#style#fill",
    "const PaintedWidth: number = Painted.Edge#style#width",
    'const DisplayFill: string = PaintedFill ?? "none"',
    'text Tag = label(text: "${PlainColor}/${PaintedColor}/${DisplayFill}/${PaintedWidth}", anchor: (2, 3), size: 2)'
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "Tag");
  expect(label).toBeDefined();
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label!.id)).toMatchObject({ kind: "text", text: "foreground/#2a6688/#6f2f00/0" });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S1 refuses a Style read from a disabled drawable in both engines", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "line Edge = segment(start: (0, 0), end: (1/0, 0))",
    "const Color: string = Edge#style#color",
    'text Tag = label(text: Color, anchor: (2, 3), size: 2)'
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "Tag")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.computedGeometry.get(label.id)).toBeUndefined();
      expect(evaluated.errors).toEqual(expect.arrayContaining([expect.objectContaining({ elementId: label.id })]));
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S1 reads example and Group overrides without changing the effective Style", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    "style Guide {", "  color: muted,", "  fill: #6F2F00,", "}",
    "style Wide {", "  width: 4px,", "}",
    "style Clear {", "  fill: none,", "  fillOpacity: 0.4,", "}",
    "example [Guide] {",
    "  group SampleSet=Sample::*", "  apply SampleSet(style: Wide)", "  namespace Sample {",
    "    line Edge[Clear] = segment(start: (0, 0), end: (20, 0))",
    "    const Color: string = Edge#style#color",
    "    const Fill: string? = Edge#style#fill",
    "    const Width: number = Edge#style#width",
    "    const Opacity: number = Edge#style#fillOpacity",
    '    const DisplayFill: string = Fill ?? "none"',
    '    text Tag = label(text: "${Color}/${DisplayFill}/${Width}/${Opacity}", anchor: (2, 3), size: 2)',
    "  }",
    "}"
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "Tag")!;
  const edge = fixture.elements.find(element => element.name === "Edge")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "muted/none/4/0.4" });
      expect(evaluated.effectiveDrawingModifierResolutions?.get(edge.id)).toMatchObject({
        color: { value: { kind: "themeRole", role: "muted" } },
        fill: { value: { kind: "none" } },
        widthPx: { value: 4 },
        fillOpacity: { value: 0.4 }
      });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S2 reports exact Style suppliers rather than matching equal values", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const First: string = "#6F2F00"',
    'const Second: string = "#6F2F00"',
    "const Size: number = 0",
    "const Opacity: number = 0.5",
    "style Base {", "  color: First,", "  fill: First,", "  width: Size,", "  fillOpacity: Opacity,", "}",
    "style Override {", "  color: Second,", "  fill: none,", "}",
    "line Edge[Base, Override] = segment(start: (0, 0), end: (20, 0))",
    "line Other[Base] = segment(start: (0, 1), end: (20, 1))",
    'const ColorName: string = sourceName(Edge#style#color) ?? "-"',
    'const FillName: string = sourceName(Edge#style#fill) ?? "-"',
    'const WidthName: string = sourceName(Edge#style#width) ?? "-"',
    'const OpacityName: string = sourceName(Edge#style#fillOpacity) ?? "-"',
    'const OtherName: string = sourceName(Other#style#color) ?? "-"',
    'text Tag = label(text: "${ColorName}/${FillName}/${WidthName}/${OpacityName}/${OtherName}", anchor: (2, 3), size: 2)'
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "Tag")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: "Second/-/Size/Opacity/First" });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S2 preserves the public slot and exact forwarded supplier across Module instances", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const Named: string = "#6F2F00"',
    "module Palette() {", '  const Private: string = "#6F2F00"', "  export { Public: Private }", "}",
    "instance Swatches = Palette()",
    'module Leaf(tone: string = "#6F2F00") {',
    "  style Ink {", "    color: tone,", "  }",
    "  line Body[Ink] = segment(start: (0, 0), end: (20, 0))",
    "  export { Edge: Body }", "}",
    "module Wrapper(tone: string) {",
    "  instance Child = Leaf(tone: tone)",
    "  text Inner = label(text: sourceName(Child.Edge#style#color) ?? \"-\", anchor: (2, 3), size: 2)",
    "}",
    "instance Default = Leaf()",
    "instance PublicRead = Leaf(tone: Swatches.Public)",
    "instance Forwarded = Wrapper(tone: Named)",
    'const DefaultName: string = sourceName(Default.Edge#style#color) ?? "-"',
    'const PublicName: string = sourceName(PublicRead.Edge#style#color) ?? "-"',
    'text Tag = label(text: "${DefaultName}/${PublicName}", anchor: (2, 3), size: 2)'
  ].join("\n"), true);
  const ids = ["Tag", "Inner"].map(name => fixture.elements.find(element => element.name === name)!.id);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(ids.map(id => evaluated.computedGeometry.get(id))).toEqual([
        expect.objectContaining({ kind: "text", text: "-/Public" }),
        expect.objectContaining({ kind: "text", text: "Named" })
      ]);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  ["DMC300", "DMC300", "#6f2f00", { kind: "fixed", hex: "#6f2f00" }],
  ["DMC14", "DMC14", "#d0fbb2", { kind: "fixed", hex: "#d0fbb2" }],
  ["none", "", "#000000", { kind: "none" }]
] as const)("#2418 S2 keeps the dependent label paint and supplier in sync when fill is %s", async (
  fill, expectedName, expectedLabelColor, expectedShapeFill
) => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const DMC300: string = "#6F2F00"',
    'const DMC14: string = "#D0FBB2"',
    "style Hair {", `  fill: ${fill},`, "  width: 0px,", "}",
    "line HairShape[Hair] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)",
    "style Annotation {", '  color: HairShape#style#fill ?? "#000000",', "}",
    'text HairColor[Annotation] = label(text: sourceName(HairShape#style#fill) ?? "", anchor: (0, -5), size: 3)'
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "HairColor")!;
  const shape = fixture.elements.find(element => element.name === "HairShape")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [engine, payload] of [["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]] as const) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors).toEqual([]);
      expect(evaluated.computedGeometry.get(label.id)).toMatchObject({ kind: "text", text: expectedName });
      expect(evaluated.effectiveDrawingModifierResolutions?.get(label.id), engine).toMatchObject({
        color: { value: { kind: "fixed", hex: expectedLabelColor } }
      });
      expect(evaluated.effectiveDrawingModifierResolutions?.get(shape.id)).toMatchObject({
        fill: { value: expectedShapeFill }
      });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S2 ties dependent Style paints to each concrete Module call", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const First: string = "#6F2F00"',
    'const Second: string = "#D0FBB2"',
    "module Sample(tint: string, dx: number) {",
    "  style Hair {", "    fill: tint,", "  }",
    "  line Patch[Hair] = polyline(points: [(dx, 0), (dx + 20, 0), (dx + 20, 20)], closed: true)",
    "  style Annotation {", '    color: Patch#style#fill ?? "#000000",', "  }",
    '  text Tag[Annotation] = label(text: sourceName(Patch#style#fill) ?? "", anchor: (dx, -5), size: 3)',
    "}",
    "instance A = Sample(tint: First, dx: 0)",
    "instance B = Sample(tint: Second, dx: 40)"
  ].join("\n"), true);
  const labels = fixture.elements.filter(element => element.name === "Tag");
  expect(labels).toHaveLength(2);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [engine, payload] of [["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]] as const) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors, engine).toEqual([]);
      const actual = labels.map(({ id }) => {
        const text = evaluated.computedGeometry.get(id);
        const color = evaluated.effectiveDrawingModifierResolutions?.get(id)?.color.value;
        return [text?.kind === "text" ? text.text : null, color] as const;
      }).sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""));
      expect(actual, engine).toEqual([
        ["First", { kind: "fixed", hex: "#6f2f00" }],
        ["Second", { kind: "fixed", hex: "#d0fbb2" }]
      ]);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each(["1", "Ordinal"])("#2418 S2 propagates a generated drawable paint and its provenance through a Style chain (ordinal %s)", async ordinal => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const Thread: string = "#6F2F00"',
    ...(ordinal === "Ordinal" ? ["const Ordinal: number = 1"] : []),
    "style Ink {", "  fill: Thread,", "}",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  line Edge[Ink] = segment(start: (0, i), end: (20, i))",
    "}",
    "style Derived {", `  color: Edge[${ordinal}]#style#fill ?? "#000000",`, "}",
    "line Relay[Derived] = segment(start: (0, 3), end: (20, 3))",
    "style Annotation {", "  color: Relay#style#color,", "}",
    'text Tag[Annotation] = label(text: sourceName(Relay#style#color) ?? "-", anchor: (0, -5), size: 3)'
  ].join("\n"), true);
  const label = fixture.elements.find(element => element.name === "Tag")!;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [engine, payload] of [["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]] as const) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors, engine).toEqual([]);
      expect(evaluated.computedGeometry.get(label.id), engine).toMatchObject({ kind: "text", text: "Thread" });
      expect(evaluated.effectiveDrawingModifierResolutions?.get(label.id), engine).toMatchObject({
        color: { value: { kind: "fixed", hex: "#6f2f00" } }
      });
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#2418 S2 diagnoses a cycle between exact Style paint slots", () => {
  const source = [
    "nui 1",
    "style One {", "  color: B#style#color,", "}",
    "style Two {", "  color: A#style#color,", "}",
    "line A[One] = segment(start: (0, 0), end: (20, 0))",
    "line B[Two] = segment(start: (0, 1), end: (20, 1))"
  ].join("\n");
  expect(() => fixtureFromSource(source, true)).toThrow(/A#style#color|B#style#color/);
});

it("#2418 S2 publishes dependent paint for each generated recipient", async () => {
  const fixture = fixtureFromSource([
    "nui 1",
    'const Thread: string = "#6F2F00"',
    "style Ink {", "  fill: Thread,", "}",
    "line Patch[Ink] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)",
    "style Annotation {", '  color: Patch#style#fill ?? "#000000",', "}",
    "for i in range(min: 0, max: 1, step: 1) {",
    '  text Tag[Annotation] = label(text: sourceName(Patch#style#fill) ?? "", anchor: (i, -5), size: 3)',
    "}"
  ].join("\n"), true);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [engine, payload] of [["TypeScript", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]] as const) {
      const evaluated = evaluationPayloadToResult(payload);
      expect(evaluated.errors, engine).toEqual([]);
      const labels = [...evaluated.computedGeometry].filter(([, geometry]) => geometry.kind === "text");
      expect(labels, engine).toHaveLength(2);
      for (const [id, label] of labels) {
        expect(label, engine).toMatchObject({ kind: "text", text: "Thread" });
        expect(evaluated.effectiveDrawingModifierResolutions?.get(id)?.color.value, engine)
          .toEqual({ kind: "fixed", hex: "#6f2f00" });
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  [false, false], [false, true], [true, false], [true, true]
])("#2154 reads only the existing executed local Record field in TS and native Rust (group=%s, carry=%s)", async (group, carry) => {
  const definitions = ["nui 1", "record Config(amount: number, flag: boolean, label: string)",
    "record Other(amount: number)",
    'const cfg: Config = Config(amount: 12, flag: false, label: "")',
    "const outerAmount: number = cfg.amount", "namespace Shadow {",
    '  const cfg: Config = Config(amount: 19, flag: true, label: "ok")',
    "  const shadowAmount: number = cfg.amount", "  const shadowLabel: string = cfg.label", "}",
    "const other: Other = Other(amount: 12)", "const otherAmount: number = other.amount"];
  const body = [
    "const direct: number = cfg.amount", "const compound: number = cfg.amount + 1",
    "const flag: boolean = cfg.flag", "const text: string = cfg.label",
    "const repeated: number = cfg.amount + cfg.amount"];
  const local = 'const cfg: Config = Config(amount: 12, flag: false, label: "")';
  const lines = [...definitions, ...(carry ? [
    "for order in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
    "  next unrelated = unrelated + 1", "}"
  ] : []), ...(group ? ["namespace Local {", ...[local, ...body].map(line => "  " + line), "}"] : body)];

  const f = fixtureFromSource(lines.join("\r\n"), true);
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(canUseRustEvaluationForElements(f.elements, options)).toBe(true);
  const wire = buildRustEvaluationInput(f.elements, options);
  expect(wire.bindingVersions).toBeDefined();
  expect(wire.scalarProgram).toBeUndefined();
  try {
    const tsBaseline = evaluateElementsReferencePayload(f.elements, options);
    const rustBaseline = await rust.evaluateInput(wire);
    const cases = [
      ["const direct", "amount", "cfg.amount", 12, 12, [12]],
      ["const compound", "amount", "cfg.amount", 13, 12, [12]],
      ["const compound", "+", "cfg.amount + 1", 13, 13, [13, 12, 1]],
      ["const compound", "1", "1", 13, 1, [1]],
      ["const flag", "flag", "cfg.flag", false, false, [false]],
      ["const text", "label", "cfg.label", "", "", [""]],
      ["const outerAmount", "amount", "cfg.amount", 12, 12, [12]],
      ["const shadowAmount", "amount", "cfg.amount", 19, 19, [19]],
      ["const shadowLabel", "label", "cfg.label", "ok", "ok", ["ok"]],
      ["const otherAmount", "amount", "other.amount", 12, 12, [12]],
      ["const repeated", "amount", "cfg.amount", 24, 12, [12], "first"],
      ["const repeated", "amount", "cfg.amount", 24, 12, [12], "last"]
    ] as const;
    const identities = new Map<string, string>();
    for (const [name, token, expression, ownerValue, picked, preorder, occurrence] of cases) {
      const line = lines.findIndex(row => row.includes(name));
      const character = occurrence === "first" ? lines[line]!.indexOf(token) : lines[line]!.lastIndexOf(token);
      const target = queryDslEvaluationResult(doc, { line, character });
      if (!target?.selector) throw new Error(`missing actual Source selection ${name}/${token}`);
      expect(target.selector.mode).toBe("ordered");
      expect(doc.spans.sourceMap.source.slice(target.token.from, target.token.to)).toBe(token);
      if (name === "const repeated") {
        expect(target.selector.targetPath).toEqual([{ role: occurrence === "first" ? "left" : "right" }]);
      }
      if (target.reference) identities.set(name, target.reference.bindingId);
      const selectedNode = target.authored?.node;
      if (selectedNode?.kind === "reference") {
        expect(selectedNode.name).toBe(expression);
        expect(selectedNode.span).toEqual(target.selector.targetSpan);
        const edges = doc.bindingAnalysis?.graph.edgesByFromBindingId.get(target.owner.bindingId);
        expect(edges?.filter(edge => edge.toBindingId === selectedNode.bindingId &&
          edge.reference.span?.start === selectedNode.span.start &&
          edge.reference.span?.end === selectedNode.span.end)).toHaveLength(1);
      }
      const selected = { ...options, inspectionSelector: target.selector };
      for (const [payload, baseline] of [
        [evaluateElementsReferencePayload(f.elements, selected), tsBaseline],
        [await rust.evaluate(f.elements, selected), rustBaseline]
      ] as const) {
        const { inspectionResult, ...ordinary } = payload;
        expect(ordinary).toEqual(baseline);
        expect(payload.errors).toEqual([]);
        const decoded = evaluationPayloadToResult(payload);
        const current = readDslEvaluationResult(target, decoded);
        expect(current).toEqual({ kind: typeof ownerValue, value: ownerValue });
        const withoutOwner = new Map(decoded.computedScalarBindings);
        withoutOwner.delete(target.owner.bindingId);
        const withoutPublicOwner = readDslEvaluationResult(target, { ...decoded, computedScalarBindings: withoutOwner });
        expect(withoutPublicOwner, `${name}/${token}: missing public owner with executed history intact`).toBeNull();
        expect(readDslScalarInspectionRows(doc, target, inspectionResult, withoutPublicOwner ?? undefined)).toBeNull();
        const rows = readDslScalarInspectionRows(doc, target, inspectionResult, current!);
        expect(rows?.[0]).toEqual({ expression, value: { kind: typeof picked, value: picked } });
        expect(rows?.map(row => row.value.value)).toEqual(preorder);
        if (target.reference) {
          const reference = target.reference;
          expect(decoded.computedScalarBindingVersions?.get(reference.versionId)).toMatchObject({
            status: "executed", statementId: reference.statementId, bindingId: reference.bindingId
          });
          const withoutField = new Map(decoded.computedScalarBindings);
          withoutField.delete(reference.bindingId);
          expect(readDslEvaluationResult(target, { ...decoded, computedScalarBindings: withoutField })).toBeNull();
          const without = new Map(decoded.computedScalarBindingVersions);
          without.delete(reference.versionId);
          expect(readDslEvaluationResult(target, { ...decoded, computedScalarBindingVersions: without })).toBeNull();
        }
      }
    }
    expect(identities.get("const direct")).toBeTruthy();
    expect(identities.get("const outerAmount")).toBeTruthy();
    expect(identities.get("const otherAmount")).toBeTruthy();
    expect(identities.get("const shadowAmount")).toBeTruthy();
    expect(identities.get("const direct")).not.toBe(identities.get("const shadowAmount"));
    expect(identities.get("const direct") === identities.get("const outerAmount")).toBe(!group);
    expect(identities.get("const direct")).not.toBe(identities.get("const otherAmount"));
  } finally {
    await rust.dispose();
  }
});

it.each([
  { ordered: false, owned: false }, { ordered: true, owned: false }, { ordered: true, owned: true }
])("#2468 reads binder from actual Rust retirement (ordered=$ordered, owned=$owned)", async ({ ordered, owned }) => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const unrelated = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const fixture = fixtureFromSource([
      "nui 1", ...unrelated, "for i in range(min: 5, max: 7, step: 2) {",
      ...(owned ? ["  const v: number = i + 12"] : []),
      `  point P = coordinate(x: ${owned ? "v" : "i"}, y: 0)`, "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 1 + unrelated.length, character: 4 });
    if (!target) throw new Error("missing compiler-proven range binder");
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
    const options = optionsFor(fixture);
    const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(normal.errors).toEqual([]);
    const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
    expect(input.inspectionSelector).toEqual({ mode: "localRange", selector: localLoopInspectionSelector });
    const result = await rust.evaluateInput(input);
    const { localLoopInspectionResult, ...ordinary } = result;
    expect(ordinary).toEqual(normal);
    expect(localLoopInspectionResult).toMatchObject({
      selector: localLoopInspectionSelector, status: "complete", failed: false, unreached: false,
      rows: [5, 7].map((binder, ordinal) => ({
        binder, ordinal, value: { kind: "number", value: binder },
        route: owned ? "ordered" : "generic", terminal: owned ? "committed" : "retired"
      }))
    });
    expect(evaluationPayloadToResult(result).localLoopInspectionResult).toEqual(localLoopInspectionResult);
    const stale = await rust.evaluateInput({
      ...input, inspectionSelector: { mode: "localRange", selector: { ...localLoopInspectionSelector, scopeId: "for:wrong" } }
    });
    expect(stale).toEqual(normal);
  } finally {
    await rust.dispose();
  }
});

it.each([false, true])("#2468 reads reached Rust const names without re-evaluation (ordered=%s)", async ordered => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const unrelated = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    for (const { declaration, consumer, rows, kind, failed } of [
      { declaration: "const v: number = 1 / (i - 5)", consumer:"point P = coordinate(x: v, y: 0)",
        rows: [[1, 1]], kind: "number", failed: true },
      { declaration: "const v: boolean = i > 5", consumer:"point P = coordinate(x: if (v) { 1 } else { 0 }, y: 0)",
        rows: [[0, false], [1, true]], kind: "boolean", failed: false },
      { declaration: 'const v: string = "前身頃"', consumer:"text T = label(text: v, anchor: none, size: 3)",
        rows: [[0, "前身頃"], [1, "前身頃"]], kind: "string", failed: false }
    ] as const) {
      const fixture = fixtureFromSource([
        "nui 1", ...unrelated, "for i in range(min: 5, max: 6, step: 1) {",
        `  ${declaration}`, `  ${consumer}`, "}"
      ].join("\n"), true);
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2 + unrelated.length, character: 8 });
      if (!target || target.selected.kind !== "const-name") throw new Error("wrong const target");
      const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
      const options = optionsFor(fixture);
      const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
      const { localLoopInspectionResult, ...ordinary } = await rust.evaluateInput(input);
      expect(ordinary).toEqual(normal);
      expect(localLoopInspectionResult).toMatchObject({
        selector: localLoopInspectionSelector, status: "complete", failed, unreached: false,
        rows: rows.map(([ordinal, value]) => ({
          ordinal, binder: 5 + ordinal, route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired",
          value: { kind, value }
        }))
      });
      const stale = await rust.evaluateInput({ ...input, inspectionSelector: { mode: "localRange",
        selector: { ...localLoopInspectionSelector, selected: { ...target.selected, sourceOrder: target.selected.sourceOrder + 1 } }
      } });
      expect(stale).toEqual(normal);
    }
  } finally {
    await rust.dispose();
  }
});

it.each([false, true])("#2468 proves reached partial-expression Rust observations (ordered=%s)", async ordered => {
  const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
  try {
    const unrelated = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const declaration = "  const v: number = if (i > 5) { i + 12 } else { i + 50 }";
    const fixture = fixtureFromSource([
      "nui 1", ...unrelated, "for i in range(min: 5, max: 6, step: 1) {",
      declaration, "  point P = coordinate(x: v, y: 0)", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
      line: 2 + unrelated.length, character: declaration.indexOf("12") + 1
    });
    if (!target || target.selected.kind !== "const-expression") throw new Error("wrong partial expression target");
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
    const options = optionsFor(fixture);
    const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
    const result = await rust.evaluateInput(input);
    const { localLoopInspectionResult, ...ordinary } = result;
    expect(ordinary).toEqual(baseline);
    expect(localLoopInspectionResult).toMatchObject({
      selector: localLoopInspectionSelector, status: "complete", failed: false, unreached: true,
      rows: [{ ordinal: 1, binder: 6, route: ordered ? "ordered" : "generic",
        terminal: ordered ? "committed" : "retired", value: { kind: "number", value: 12 }
      }]
    });
    expect(evaluationPayloadToResult(result).localLoopInspectionResult).toEqual(localLoopInspectionResult);
    const forged = await rust.evaluateInput({ ...input, inspectionSelector: { mode: "localRange",
      selector: { ...localLoopInspectionSelector, selected: { ...target.selected, targetPath: [] } }
    } });
    expect(forged).toEqual(baseline);
  } finally {
    await rust.dispose();
  }
});

const primitiveLoopFixtureCases = [
  { kind: "number", values: [42, 7, 42], consumer: "point P = coordinate(x: selected, y: 0)" },
  { kind: "boolean", values: [false, true, false], consumer: "point P = coordinate(x: if (selected) { 7 } else { 3 }, y: 0)" },
  { kind: "string", values: ["", "縫う", ""], consumer: "text T = label(text: selected, anchor: (0, 0))" },
  { kind: "string", values: [], consumer: "text T = label(text: selected, anchor: (0, 0))" }
] as const;

it.each(primitiveLoopFixtureCases.flatMap(fixture => [false, true].map(ordered => ({ ...fixture, ordered }))))(
  "#2468 preserves the $kind collection member rather than its ordinal (ordered=$ordered)",
  async ({ kind, values, consumer, ordered }) => {
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const unrelated = ordered ? [
        "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"
      ] : [];
      for (const useConst of [false, true]) {
        const fixture = fixtureFromSource([
          "nui 1", ...unrelated, `const entries: ${kind}[] = ${JSON.stringify(values)}`, "for item in entries {",
          ...(useConst ? [`  const selected: ${kind} = item`] : []),
          `  ${useConst ? consumer : consumer.replace("selected", "item")}`, "}"
        ].join("\n"), true);
        const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
          line: (useConst ? 3 : 2) + unrelated.length, character: useConst ? 8 : 4
        });
        if (!target?.collection) throw new Error("missing compiler-proven primitive collection");
        expect(target.collection.valueType).toBe(kind);
        const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
        const options = optionsFor(fixture);
        const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
        expect(baseline.errors).toEqual([]);
        const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
        const rustResult = await rust.evaluateInput(input);
        const tsResult = evaluateElementsReferencePayload(fixture.elements, { ...options, localLoopInspectionSelector });
        const { localLoopInspectionResult, ...ordinary } = rustResult;
        expect(ordinary).toEqual(baseline);
        expect(localLoopInspectionResult).toEqual(tsResult.localLoopInspectionResult);
        const owned = ordered && useConst;
        expect(localLoopInspectionResult).toMatchObject({
          selector: localLoopInspectionSelector, status: "complete", failed: false, unreached: false,
          rows: values.map((value, ordinal) => ({
            ordinal, binder: ordinal, route: owned ? "ordered" : "generic", terminal: owned ? "committed" : "retired",
            member: { kind, value }, value: { kind, value }
          }))
        });
        expect(evaluationPayloadToResult(rustResult).localLoopInspectionResult).toEqual(localLoopInspectionResult);
      }
    } finally {
      await rust.dispose();
    }
  }
);

describe("#2468 C1/C2 nonprimitive admission boundaries", () => {
  const loop = (declarations: readonly string[], read: string) => [
    "nui 1", ...declarations, "for item in entries {",
    `  const selected: number = ${read}`, "  point Result = coordinate(x: selected, y: 0)", "}",
  ].join("\n");

  it("admits only the scoped projected Number from the actual ordered Record frame", async () => {
    const source = loop([
      "record Pair(x: number, label: string)",
      'const entries: Pair[] = [Pair(x: 1, label: "one"), Pair(x: 2, label: "two")]',
    ], "item.x + 10").replace("  point Result", "  const unrelated: number = 99\n  point Result");
    const fixture = fixtureFromSource(source, true);
    const opts = optionsFor(fixture);
    expect(opts.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const doc = fixture.compiled!.doc;
    const line = source.split("\n").findIndex(text => text.includes("const selected"));
    const authored = source.split("\n")[line]!;
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts));
      expect(baseline.errors).toEqual([]);
      for (const [token, values] of [["selected", [11, 12]], ["x +", [1, 2]]] as const) {
        const site = queryDslLocalRangeInspectionSite(doc, { line, character: authored.indexOf(token) });
        if (!site) throw new Error("missing exact record field inspection site");
        const selector = localLoopInspectionSelectorFor(site);
        const witness = selector.collection?.valueType;
        if (!witness || typeof witness !== "object" || witness.kind !== "recordField") throw new Error("missing field witness");
        const request = { ...opts, localLoopInspectionSelector: selector };
        const { localLoopInspectionResult, ...ordinary } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, request));
        expect(ordinary).toEqual(baseline);
        expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, request).localLoopInspectionResult);
        expect(evaluationPayloadToResult({ ...ordinary, localLoopInspectionResult }).localLoopInspectionResult).toMatchObject({
          status: "complete", rows: values.map((value, ordinal) => ({
            ordinal, binder: ordinal, route: "ordered", terminal: "committed",
            member: { kind: "number", value: ordinal + 1 }, value: { kind: "number", value }
          }))
        });
        const unrelatedLine = source.split("\n").findIndex(text => text.includes("const unrelated"));
        expect(queryDslLocalRangeInspectionSite(doc, { line: unrelatedLine,
          character: source.split("\n")[unrelatedLine]!.indexOf("unrelated") })).toBeNull();
        const unrelatedId = doc.statementMap!.statementIdByStatementIndex!.get(unrelatedLine)!;
        const unrelated = opts.bindingVersions?.versionsById.get(unrelatedId);
        if (!unrelated?.initializer) throw new Error("missing unrelated const control");
        const wrongConst = { ...opts, localLoopInspectionSelector: {
          ...selector, selected: { kind: "const-name" as const, bindingId: unrelated.bindingId,
            statementId: unrelatedId, sourceOrder: unrelated.sourceOrder, valueType: "number" as const,
            rootSpan: unrelated.initializer.span, targetSpan: unrelated.initializer.span, targetPath: [] }
        } };
        expect(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, wrongConst))).toEqual(baseline);
        expect(evaluateElementsReferencePayload(fixture.elements, wrongConst)).not.toHaveProperty("localLoopInspectionResult");
        for (const valueType of [
          { ...witness, fieldIndex: 1 },
          { ...witness, recordStatementId: "unrelated-record" },
          { ...witness, bindingId: "unrelated-field" },
        ]) {
          const wrong = { ...opts, localLoopInspectionSelector: {
            ...selector, collection: { valueId: selector.collection!.valueId, valueType }
          } };
          expect(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, wrong))).toEqual(baseline);
          expect(evaluateElementsReferencePayload(fixture.elements, wrong)).not.toHaveProperty("localLoopInspectionResult");
        }
      }
    } finally { await rust.dispose(); }
  });

  it.each(([
    [ ["const entries: point[] = [(1, 2), (2, 4)]"], "item#x + 10" ],
    [ ["line A = segment(start: (0, 0), end: (1, 0))", "line B = segment(start: (0, 0), end: (2, 0))",
      "const entries: line[] = [A, B]"], "item#length + 10" ],
  ] as const).flatMap(([declarations, read]) => [false, true].flatMap(ordered => [false, true].map(fragment => ({ declarations, read, ordered, fragment })))))(
    "#2468 C2 exact prepared geometry declaration ($read, ordered=$ordered, fragment=$fragment)",
    async ({ declarations, read, ordered, fragment }) => {
      const prefix = ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"] : [];
      const source = loop([...prefix, ...declarations], read);
      const fixture = fixtureFromSource(source, true);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      const options = optionsFor(fixture);
      expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
      const lines = source.split("\n");
      const line = lines.findIndex(text => text.includes("const selected"));
      const site = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
        line, character: fragment ? lines[line]!.indexOf("#") + 1 : lines[line]!.indexOf("selected") + 1
      });
      if (!site) throw new Error("missing exact geometry const site");
      expect(site.selected.kind).toBe(fragment ? "const-expression" : "const-name");
      expect(queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
        line: line - 1, character: lines[line - 1]!.indexOf("item")
      })).toBeNull();
      const selector = localLoopInspectionSelectorFor(site);
      const type = selector.collection?.valueType;
      if (!type || typeof type !== "object" || type.kind !== "geometryMember") throw new Error("missing actual geometry type");
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      try {
        const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
        const inspectedOptions = { ...options, localLoopInspectionSelector: selector };
        const { localLoopInspectionResult, ...ordinary } = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, inspectedOptions));
        expect(ordinary).toEqual(baseline);
        expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, inspectedOptions).localLoopInspectionResult);
        expect(evaluationPayloadToResult({ ...ordinary, localLoopInspectionResult }).localLoopInspectionResult).toMatchObject({
          status: "complete", rows: (fragment ? [1, 2] : [11, 12]).map((value, ordinal) => ({
            ordinal, binder: ordinal, route: ordered ? "ordered" : "generic",
            terminal: ordered ? "committed" : "retired", value: { kind: "number", value }
          }))
        });
        expect(localLoopInspectionResult?.rows.every(row => !Object.hasOwn(row, "member"))).toBe(true);
        const bad = { ...options, localLoopInspectionSelector: { ...selector, collection: {
          valueId: selector.collection!.valueId, valueType: { ...type, geometryKind: type.geometryKind === "point" ? "line" as const : "point" as const }
        } } };
        expect(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, bad))).toEqual(baseline);
        expect(evaluateElementsReferencePayload(fixture.elements, bad)).not.toHaveProperty("localLoopInspectionResult");
      } finally { await rust.dispose(); }
    }
  );

  it("#2468 C2 observes only the concrete Path length in the exact ordered frame", async () => {
    const lines = ["nui 1", "line A = segment(start: (0, 0), end: (1, 0))",
      "line B = segment(start: (0, 0), end: (2, 0))", "path First = from(source: A)",
      "path Second = from(source: B)", "const entries: path[] = [First, Second]", "for item in entries {",
      "  const selected: number = item#length + 10", "  point P = coordinate(x: selected, y: 0)", "}"];
    const f = fixtureFromSource(lines.join("\n"), true);
    const opts = optionsFor(f);
    const nativeInput = buildRustEvaluationInput(f.elements, opts);
    expect(f.compiled?.diagnostics).toEqual([]);
    expect(canUseRustEvaluationForElements(f.elements, opts)).toBe(true);
    expect(opts.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const declared = queryDslLocalRangeInspectionSite(f.compiled!.doc, {
      line: 7, character: lines[7]!.indexOf("selected")
    });
    const fragment = queryDslLocalRangeInspectionSite(f.compiled!.doc, {
      line: 7, character: lines[7]!.indexOf("length") + 1
    });
    expect(queryDslLocalRangeInspectionSite(f.compiled!.doc, { line: 6, character: 5 })).toBeNull();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baseline = [evaluateElementsReferencePayload(f.elements, opts), await rust.evaluateInput(nativeInput)];
      for (const [site, kind, values] of [
        [declared, "const-name", [11, 12]], [fragment, "const-expression", [1, 2]]
      ] as const) {
        expect(site).toMatchObject({
          collection: { valueType: { kind: "geometryMember", geometryKind: "path" } }, selected: { kind }
        });
        const selector = localLoopInspectionSelectorFor(site!);
        const options = { ...opts, localLoopInspectionSelector: selector };
        const observed = [evaluateElementsReferencePayload(f.elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))];
        for (const [engine, payload] of observed.entries()) {
          const ordinary = { ...payload };
          delete ordinary.localLoopInspectionResult;
          expect(ordinary).toEqual(baseline[engine]);
          const result = evaluationPayloadToResult(payload).localLoopInspectionResult;
          expect(result).toMatchObject({ selector, status: "complete", failed: false, unreached: false });
          expect(result?.rows.map(row => [row.ordinal, row.binder, row.terminal, row.value, Object.hasOwn(row, "member")])).toEqual(
            values.map((value, ordinal) => [ordinal, ordinal, "committed", { kind: "number", value }, false])
          );
        }
      }
      const exact = localLoopInspectionSelectorFor(declared!);
      const forged = { ...opts, localLoopInspectionSelector: { ...exact,
        collection: { valueId: exact.collection!.valueId, valueType: { kind: "geometryMember" as const, geometryKind: "line" as const } } } };
      expect(evaluateElementsReferencePayload(f.elements, forged)).toEqual(baseline[0]);
      expect(await rust.evaluateInput(buildRustEvaluationInput(f.elements, forged))).toEqual(baseline[1]);

      for (const members of ["A, B", "First, B"]) {
        const mixed = fixtureFromSource(lines.map(line => line.replace("First, Second", members)).join("\n"), true);
        expect(queryDslLocalRangeInspectionSite(mixed.compiled!.doc, {
          line: 7, character: lines[7]!.indexOf("selected")
        })).toBeNull();
      }
    } finally { await rust.dispose(); }
  });

  it.each([
    [ "primitive", "const entries: number[] = [1, 2]", "item + 10", [11, 12] ],
    [ "optional", "const entries: number?[] = [1, none, 2]", "(item ?? 0) + 10", [11, 10, 12] ],
    [ "choice", "const entries: choice(left, right)[] = [@left, @right]", "if (item == @left) { 11 } else { 12 }", [11, 12] ],
    [ "record-independent", 'record Pair(x: number, label: string)\nconst entries: Pair[] = [Pair(x: 1, label: "one"), Pair(x: 2, label: "two")]', "12", [12, 12] ],
    [ "optional empty", "const entries: number?[] = []", "(item ?? 0) + 10", [] ],
    [ "choice empty", "const entries: choice(left, right)[] = []", "if (item == @left) { 11 } else { 12 }", [] ],
  ] as const)("characterizes %s ordinary results and bounded authored inspection", async (lane, declaration, read, xs) => {
    const source = loop([declaration], read);
    const fixture = fixtureFromSource(source, true);
    const options = optionsFor(fixture);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const doc = fixture.compiled!.doc;
    const lines = source.split("\n");
    const line = lines.findIndex(text => text.includes("const selected"));
    const selected = queryDslLocalRangeInspectionSite(doc, { line, character: lines[line]!.indexOf("selected") + 1 });
    const admitted = lane !== "record-independent";
    if (admitted) expect(selected?.selected.kind).toEqual("const-name");
    else expect(selected).toBeNull();
    const selector = selected ? localLoopInspectionSelectorFor(selected) : undefined;
    const provided = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof provided !== "string" || !isAbsolute(provided)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: provided });
    try {
      const request = { ...options, localLoopInspectionSelector: selector };
      for (const payload of [
        evaluateElementsReferencePayload(fixture.elements, request),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, request)),
      ]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(payload.errors).toEqual([]);
        const template = fixture.elements.find(element => element.name === "Result");
        if (!template) throw new Error("missing authored point witness");
        const rows = evaluated.forGroupGeneratedRows?.filter(row => row.templateElementId === template.id) ?? [];
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual(xs.map((_, ordinal) => [ordinal]));
        expect(rows.map(row => evaluated.computedGeometry.get(row.generatedElementId))).toEqual(
          xs.map(x => expect.objectContaining({ kind: "point", x, y: 0 }))
        );
        if (admitted) expect(evaluated.localLoopInspectionResult).toMatchObject({
          status: "complete", rows: xs.map((value, ordinal) => ({ ordinal, terminal: "retired", value: { kind: "number", value } })),
        });
        else expect(evaluated.localLoopInspectionResult).toBeUndefined();
      }
    } finally { await rust.dispose(); }
  });
});

it.each(([
  { label: "optional", type: "number?", array: "[1, none, 2]", read: "(item ?? 0) + 10", values: [11, 10, 12],
    token: "??", child: [1, 0, 2], childKind: "number", skipped: { token: "0", value: 0, ordinal: 1 }, members: [
      { kind: "number", value: 1 }, { kind: "none" }, { kind: "number", value: 2 }
    ], authored: { kind: "optional", valueType: { kind: "number" } } },
  { label: "choice", type: "choice(left, right)", array: "[@left, @right]", read: "if (item == @left) { 11 } else { 12 }", values: [11, 12],
    token: "==", child: [true, false], childKind: "boolean", skipped: { token: "11", value: 11, ordinal: 0 }, members: [
      { kind: "choice", options: ["left", "right"], value: "left" },
      { kind: "choice", options: ["left", "right"], value: "right" }
    ], authored: { kind: "choice", options: ["left", "right"] } },
] as const).flatMap(lane => [false, true].map(ordered => ({ ...lane, ordered }))))(
  "#2468 C2 proves authored root $label through the existing runtime (ordered document=$ordered)",
  async ({ type, array, read, values, authored, ordered, token, child, childKind, members, skipped }) => {
    const prefix = ordered ? [
      "for other in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const declaration = `  const selected: number = ${read}`;
    const fixture = fixtureFromSource([
      "nui 1", ...prefix, `const entries: ${type}[] = ${array}`, "for item in entries {",
      declaration, "  point Result = coordinate(x: selected, y: 0)", "}"
    ].join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    const loop = fixture.elements.find(element => element.type === "forGroup" && element.iterationSource === "entries");
    if (loop?.type !== "forGroup" || !loop.iterationSourceValueId) throw new Error("missing canonical collection loop");
    expect(loop.iterationElementType).toEqual(authored);
    expect(loop.iterationElementValueType).toEqual(authored);
    expect(options.scalarProgram?.collectionValues?.filter(value => value.valueId === loop.iterationSourceValueId)).toHaveLength(1);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(Boolean(input.bindingVersions)).toBe(ordered);
    expect(input.inspectionSelector).toBeUndefined();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const ordinaryRust = await rust.evaluateInput(input);
      const ordinaryTs = evaluateElementsReferencePayload(fixture.elements, options);
      for (const payload of [ordinaryTs, ordinaryRust]) {
        expect(payload.errors).toEqual([]);
        expect(payload.localLoopInspectionResult).toBeUndefined();
        const evaluated = evaluationPayloadToResult(payload);
        const point = fixture.elements.find(element => element.name === "Result");
        if (!point) throw new Error("missing authored point");
        const rows = evaluated.forGroupGeneratedRows?.filter(row => row.templateElementId === point.id) ?? [];
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual(values.map((_, ordinal) => [ordinal]));
        expect(rows.map(row => evaluated.computedGeometry.get(row.generatedElementId))).toEqual(
          values.map(x => expect.objectContaining({ kind: "point", x, y: 0 })));
      }
      for (const [caret, expected, kind, reached] of [
        ["selected", values, "number", undefined],
        [token, child, childKind, undefined],
        [skipped.token, [skipped.value], "number", skipped.ordinal]
      ] as const) {
        const selected = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
          line: 3 + prefix.length, character: declaration.indexOf(caret)
        });
        if (!selected || (selected.selected.kind !== "const-name" && selected.selected.kind !== "const-expression")) {
          throw new Error(`missing canonical C2 selection for ${caret}`);
        }
        expect(selected.collection).toEqual({ valueId: loop.iterationSourceValueId, valueType: authored });
        const localLoopInspectionSelector = localLoopInspectionSelectorFor(selected);
        const request = { ...options, localLoopInspectionSelector };
        const rustInput = buildRustEvaluationInput(fixture.elements, request);
        expect(rustInput.inspectionSelector).toEqual({ mode: "localRange", selector: localLoopInspectionSelector });
        const native = await rust.evaluateInput(rustInput);
        const ts = evaluateElementsReferencePayload(fixture.elements, request);
        for (const [payload, baseline] of [[native, ordinaryRust], [ts, ordinaryTs]] as const) {
          const { localLoopInspectionResult, ...withoutInspection } = payload;
          expect(withoutInspection).toEqual(baseline);
          expect(localLoopInspectionResult).toMatchObject({
            selector: localLoopInspectionSelector, status: "complete", failed: false, unreached: reached !== undefined,
            rows: expected.map((value, index) => {
              const ordinal = reached ?? index;
              return { ordinal, binder: ordinal, member: members[ordinal], value: { kind, value },
                route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired" };
            })
          });
          expect(evaluationPayloadToResult(payload).localLoopInspectionResult).toEqual(localLoopInspectionResult);
        }
        expect(native.localLoopInspectionResult).toEqual(ts.localLoopInspectionResult);
        const wrongType = authored.kind === "choice" ? { ...authored, options: ["right", "left"] } : "number";
        const forged = await rust.evaluateInput({ ...rustInput, inspectionSelector: {
          mode: "localRange", selector: { ...localLoopInspectionSelector,
            collection: { valueId: loop.iterationSourceValueId, valueType: wrongType } }
        } });
        expect(forged).toEqual(ordinaryRust);
        const reported = native.localLoopInspectionResult!;
        const [first, ...rest] = reported.rows;
        const wrongMember = authored.kind === "choice"
          ? { kind: "choice" as const, value: "left", options: ["right", "left"] }
          : { kind: "boolean" as const, value: true };
        expect(evaluationPayloadToResult({ ...native, localLoopInspectionResult: {
          ...reported, rows: [{ ...first!, member: wrongMember }, ...rest]
        } }).localLoopInspectionResult).toBeUndefined();
      }
    } finally { await rust.dispose(); }
  }
);

describe("#2468 C3/D authored ancestry and Module admission boundaries", () => {
  const moduleRows = ["nui 1", "module Mark() {", "  for i in range(min: 0, max: 1, step: 1) {",
    "    const selected: number = i + 12", "    point P = coordinate(x: selected, y: 0)", "  }", "}"];
  const taggedModuleRows = moduleRows.map(line => line.replace("Mark()", "Mark(tag: number)")
    .replace("y: 0", "y: tag"));
  const localMatrix = [
    { lane: "C3 nested collection", lines: ["nui 1", "const entries: number[] = [2, 3]",
      "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {",
      "    const selected: number = i * 10 + k + 12", "    point P = coordinate(x: selected, y: 0)", "  }", "}"],
      token: "selected:", occurrences: [[["0.0", [14, 0]], ["0.1", [15, 0]]], [["1.0", [24, 0]], ["1.1", [25, 0]]]] },
    { lane: "C3 Group/if wrapper", lines: ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      "  namespace W {", "    if (i > 0) {", "      const selected: number = i + 12",
      "      point P = coordinate(x: selected, y: 0)", "    }", "  }", "}"],
      token: "selected:", occurrences: [[["0", null], ["1", [13, 0]]]] },
    { lane: "C3 nested collection condition", lines: ["nui 1", "const entries: number[] = [2, 3]",
      "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {", "    if (k > 2 && k < 4) {",
      "      point P = coordinate(x: k, y: i)", "    }", "  }", "}"],
      token: "&&", occurrences: [[["0.0", null], ["0.1", [3, 0]]], [["1.0", null], ["1.1", [3, 1]]]] },
    { lane: "D1 local Module", lines: [...moduleRows, "instance One = Mark()"],
      token: "selected:", occurrences: [[["0", [12, 0]], ["1", [13, 0]]]] },
    { lane: "D2 distinct actual instances", lines: [...taggedModuleRows, "instance One = Mark(tag: 20)", "instance Two = Mark(tag: 70)"],
      token: "selected:", occurrences: [[["0", [12, 20]], ["1", [13, 20]]], [["0", [12, 70]], ["1", [13, 70]]]] },
    { lane: "D4 generated instance remap", lines: [...taggedModuleRows.map(line => line.replace("i + 12", "i + tag * 10 + 12")),
      "for j in range(min: 0, max: 1, step: 1) {", "  instance Is = Mark(tag: j)", "}"],
      token: "selected:", occurrences: [[["0.0", [12, 0]], ["0.1", [13, 0]]], [["1.0", [22, 1]], ["1.1", [23, 1]]]] },
  ] as const;

  it.each([
    { lane: "no outer frames (reversed bounds)", outer: -1, inner: 1, expression: "12", rows: [] },
    { lane: "no inner frames (reversed bounds)", outer: 1, inner: -1, expression: "12", rows: [] },
    { lane: "single", outer: 0, inner: 0, expression: "12", rows: [[[0, 0], 12]] },
    { lane: "equal values", outer: 1, inner: 1, expression: "12",
      rows: [[[0, 0], 12], [[0, 1], 12], [[1, 0], 12], [[1, 1], 12]] },
    { lane: "failed selected expression in two completed inner loops", outer: 1, inner: 2, expression: "12 / (i - 1)",
      rows: [[[0, 0], -12], [[0, 2], 12], [[1, 0], -12], [[1, 2], 12]], failed: true },
  ])("D4 checks $lane against actual outer and inner terminal receipts",
    async ({ outer, inner, expression, rows, failed = false }) => {
      const lines = [
        "nui 1", "module Mark(tag: number) {",
        "  for i in range(min: 0, max: " + inner + ", step: 1) {",
        "    const selected: number = " + expression,
        "    point P = coordinate(x: selected, y: tag)", "  }", "}",
        "for j in range(min: 0, max: " + outer + ", step: 1) {",
        "  instance Is = Mark(tag: j)", "}"
      ];
      const fixture = fixtureFromSource(lines.join("\n"), true);
      const options = optionsFor(fixture);
      expect(fixture.compiled?.diagnostics).toEqual([]);
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
        line: 3, character: lines[3]!.indexOf("selected")
      });
      expect(target).toMatchObject({
        moduleInstanceId: expect.any(String), ancestor: { ownerId: expect.any(String) },
        selected: { kind: "const-name" }
      });
      const inspection = { ...options, localLoopInspectionSelector: localLoopInspectionSelectorFor(target!) };
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      try {
        const observed = [evaluateElementsReferencePayload(fixture.elements, inspection),
          await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, inspection))];
        if (outer < 0 || inner < 0) {
          // The ascending numeric range cannot be empty. Reversed bounds
          // must preserve the ordinary error without publishing any receipt.
          const ordinary = [evaluateElementsReferencePayload(fixture.elements, options),
            await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
          expect(ordinary[0].errors).not.toHaveLength(0);
          expect(ordinary[1].errors).not.toHaveLength(0);
          expect(observed).toEqual(ordinary);
          for (const payload of observed) expect(payload).not.toHaveProperty("localLoopInspectionResult");
          return;
        }
        for (const payload of observed) {
          if (!failed) expect(payload.errors).toEqual([]);
          const receipt = evaluationPayloadToResult(payload).localLoopInspectionResult;
          expect(receipt).toMatchObject({ status: "complete", failed, unreached: false });
          expect(receipt?.rows.map(row => [row.path?.map(step => step.ordinal), row.value])).toEqual(
            rows.map(([path, value]) => [path, { kind: "number", value }])
          );
        }
      } finally { await rust.dispose(); }
    }
  );

  it.each(localMatrix)("$lane preserves actual ordinary values and ancestry across Source admission",
    async ({ lane, lines, token, occurrences }) => {
      const fixture = fixtureFromSource(lines.join("\n"), true);
      const options = optionsFor(fixture);
      const doc = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics).toEqual([]);
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const line = lines.findIndex(text => text.includes(token));
      const target = queryDslLocalRangeInspectionSite(doc, { line, character: lines[line]!.indexOf(token) + 1 });
      if (lane === "C3 Group/if wrapper" || lane === "C3 nested collection") expect(target?.selected.kind).toBe("const-name");
      else if (lane === "C3 nested collection condition") expect(target?.selected.kind).toBe("condition");
      else if (lane === "D1 local Module") expect(target).toMatchObject({ moduleInstanceId: expect.any(String),
        selected: { kind: "const-name" } });
      else if (lane === "D4 generated instance remap") expect(target).toMatchObject({
        moduleInstanceId: expect.any(String), ancestor: { ownerId: expect.any(String) }, selected: { kind: "const-name" }
      });
      else expect(target).toBeNull();
      const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
      if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
      const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
      try {
        if (lane === "D4 generated instance remap") {
          const baseline = [
            evaluateElementsReferencePayload(fixture.elements, options),
            await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))
          ];
          const valuesByIndex = [[12, 13, 22, 23], [0, 0, 1, 1]] as const;
          const selections = [target, queryDslLocalRangeInspectionSite(doc, {
            line, character: lines[line]!.indexOf("tag *") + 1
          })];
          for (const [index, selection] of selections.entries()) {
            expect(selection?.selected.kind).toBe(index ? "const-expression" : "const-name");
            const selector = localLoopInspectionSelectorFor(selection!);
            const inspectionOptions = { ...options, localLoopInspectionSelector: selector };
            const observed = [
              evaluateElementsReferencePayload(fixture.elements, inspectionOptions),
              await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, inspectionOptions))
            ];
            for (const [engine, payload] of observed.entries()) {
              const ordinary = { ...payload };
              delete ordinary.localLoopInspectionResult;
              expect(ordinary).toEqual(baseline[engine]);
              const receipt = evaluationPayloadToResult(payload).localLoopInspectionResult;
              expect(receipt).toMatchObject({ status: "complete", failed: false, unreached: false });
              expect(receipt?.rows.map(row => [row.path?.map(step => step.ordinal), row.value, row.terminal])).toEqual(
                valuesByIndex[index]!.map((value, ordinal) => [
                  [Math.floor(ordinal / 2), ordinal % 2], { kind: "number", value }, "committed"
                ])
              );
            }
          }
          const exact = localLoopInspectionSelectorFor(target!);
          for (const selector of [
            { ...exact, moduleInstanceId: "unrelated-instance" },
            { ...exact, ancestor: { ownerId: "unrelated-outer-range" } }
          ]) {
            const refused = { ...options, localLoopInspectionSelector: selector };
            expect(evaluateElementsReferencePayload(fixture.elements, refused)).toEqual(baseline[0]);
            expect(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, refused))).toEqual(baseline[1]);
          }
        }

        for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))]) {
          const evaluated = evaluationPayloadToResult(payload);
          expect(payload.errors).toEqual([]);
          expect(evaluated.localLoopInspectionResult).toBeUndefined();
          const rows = evaluated.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" P")) ?? [];
          expect(new Set(rows.map(row => row.generatedElementId)).size).toBe(rows.length);
          const byOwner = new Map<string, [string, [number, number] | null][]>();
          for (const row of rows) {
            const last = row.occurrencePath.at(-1);
            expect(last?.iterationIndex).toBe(row.iterationIndex);
            if (row.occurrencePath.length === 1) expect(last?.templateForGroupId).toBe(row.forGroupId);
            if (row.occurrencePath.length === 2) {
              const [outer, inner] = row.occurrencePath;
              if (!outer || !inner) throw new Error("missing nested occurrence frames");
              const authoredOuter = fixture.elements.find(element => element.type === "forGroup" && !element.parentGroupId);
              const templatePoint = fixture.elements.find(element => element.id === row.templateElementId);
              expect(outer.templateForGroupId).toBe(authoredOuter?.id);
              const parent = templatePoint?.parentGroupId;
              const templateParent = fixture.elements.find(element => element.id === parent);
              const pointLoopId = templateParent?.type === "forGroup" ? parent : templateParent?.parentGroupId;
              expect(inner.templateForGroupId).toBe(pointLoopId);
              expect(row.forGroupId).toBe(forGroupGeneratedElementId({
                forGroupId: outer.templateForGroupId,
                templateElementId: inner.templateForGroupId,
                iterationIndex: outer.iterationIndex,
              }));
            }
            expect(row.generatedElementId).toBe(forGroupGeneratedElementId({
              forGroupId: row.forGroupId, templateElementId: row.templateElementId, iterationIndex: row.iterationIndex,
            }));
            const geometry = evaluated.computedGeometry.get(row.generatedElementId);
            if (geometry && geometry.kind !== "point") throw new Error("expected point geometry or a skipped occurrence");
            const list = byOwner.get(row.forGroupId) ?? [];
            list.push([row.occurrencePath.map(step => step.iterationIndex).join("."),
              geometry ? [geometry.x, geometry.y] : null]);
            byOwner.set(row.forGroupId, list);
          }
          // Normalize for comparison only: no cross-instance display order is asserted.
          const normalize = (groups: Iterable<readonly (readonly [string, readonly [number, number] | null])[]>) =>
            Array.from(groups, group => JSON.stringify([...group].sort(([a], [b]) => a.localeCompare(b)))).sort();
          expect(normalize(byOwner.values())).toEqual(normalize(occurrences));
        }
      } finally { await rust.dispose(); }
    });

  it.each([[false, false], [true, false], [false, true], [true, true]] as const)(
    "C3a reads each numeric member with its actual nested terminal (ordered=%s, duplicate=%s)", async (ordered, duplicate) => {
    const carry = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "next total = total + 1", "}"
    ] : [];
    const lines = ["nui 1", ...carry, duplicate ? "const entries: number[] = [2, 2]" : "const entries: number[] = [2, 3]",
      "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {",
      "    const selected: number = i * 10 + k + 12", "    point P = coordinate(x: selected, y: 0)", "  }", "}"];
    const f = fixtureFromSource(lines.join("\n"), true);
    const opts = optionsFor(f);
    const line = lines.findIndex(text => text.includes("const selected"));
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const normal = [
        evaluateElementsReferencePayload(f.elements, opts),
        await rust.evaluateInput(buildRustEvaluationInput(f.elements, opts)),
      ];
      for (const token of ["selected", "+ k"]) {
        const target = queryDslLocalRangeInspectionSite(f.compiled!.doc, { line, character: lines[line]!.indexOf(token) });
        if (!target || !target.ancestor || !target.collection) throw new Error("missing admitted nested collection target");
        const selector = localLoopInspectionSelectorFor(target);
        const options = { ...opts, localLoopInspectionSelector: selector };
        const observations = [evaluateElementsReferencePayload(f.elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))];
        for (const [engine, payload] of observations.entries()) {
          const { localLoopInspectionResult, ...ordinary } = payload;
          expect(ordinary).toEqual(normal[engine]);
          expect(localLoopInspectionResult).toMatchObject({
            selector, status: "complete", failed: false, unreached: false,
            rows: (token === "selected"
              ? duplicate ? [14, 14, 24, 24] : [14, 15, 24, 25]
              : duplicate ? [2, 2, 12, 12] : [2, 3, 12, 13]).map((value, ordinal) => ({
              ordinal, binder: ordinal % 2, route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired",
              path: [{ ordinal: Math.floor(ordinal / 2), binder: Math.floor(ordinal / 2) },
                { ordinal: ordinal % 2, binder: ordinal % 2 }],
              member: { kind: "number", value: duplicate ? 2 : 2 + ordinal % 2 }, value: { kind: "number", value },
            })),
          });
          expect(evaluationPayloadToResult(payload).localLoopInspectionResult).toEqual(localLoopInspectionResult);
          if (!localLoopInspectionResult) throw new Error("missing native selected result");
          const rejected = { ...localLoopInspectionResult,
            rows: localLoopInspectionResult.rows.map(row => row.ordinal === 2 ? { ...row, binder: 2 } : row) };
          expect(evaluationPayloadToResult({ ...payload, localLoopInspectionResult: rejected }).localLoopInspectionResult)
            .toBeUndefined();
        }
      }
    } finally { await rust.dispose(); }
  });

  it.each([false, true])("C3b compares the Group/if compiled carrier with the admitted direct-if carrier (ordered=%s)", async ordered => {
    const carry = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const wrapped of [false, true]) {
        const lines = ["nui 1", ...carry, "for i in range(min: 0, max: 1, step: 1) {",
          ...(wrapped ? ["  namespace W {"] : []),
          "    if (i > 0) {", "      const selected: number = i + 12",
          "      point P = coordinate(x: selected, y: 0)", "    }",
          ...(wrapped ? ["  }"] : []), "}"];
        const f = fixtureFromSource(lines.join("\n"), true);
        const doc = f.compiled!.doc;
        const opts = optionsFor(f);
        const line = lines.findIndex(text => text.includes("const selected"));
        const statementId = doc.statementMap.statementIdByStatementIndex?.get(line);
        const version = statementId ? doc.bindingVersions?.versionsById.get(statementId) : undefined;
        const loop = f.elements.find(el => el.type === "forGroup" && el.variableName === "i");
        const branch = f.elements.find(el => el.type === "conditionalGroup");
        const group = f.elements.find(el => el.type === "group" && el.name === "W");
        if (!loop || !branch || !version?.initializer) throw new Error("missing exact compiled carriers");
        expect(group).toBeUndefined();
        expect(branch.parentGroupId).toBe(loop.id);
        expect(version.control.ownerChain).toMatchObject([
          { kind: "forGroup", ownerStatementId: loop.id, scopeId: `for:${loop.id}` },
          { kind: "conditionalBranch", ownerStatementId: branch.id, branch: "then", scopeId: `if:${branch.id}:then` },
        ]);
        expect(version.scopeId).toBe(`if:${branch.id}:then`);
        expect(Boolean(opts.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
        const caret = { line, character: lines[line]!.indexOf("selected") + 1 };
        const target = queryDslLocalRangeInspectionSite(doc, caret);
        expect(target?.selected.kind).toBe("const-name");
        const options = target ? { ...opts, localLoopInspectionSelector: localLoopInspectionSelectorFor(target) } : opts;
        const tsNormal = evaluateElementsReferencePayload(f.elements, opts);
        const rustNormal = await rust.evaluateInput(buildRustEvaluationInput(f.elements, opts));
        for (const [payload, baseline] of [
          [evaluateElementsReferencePayload(f.elements, options), tsNormal],
          [await rust.evaluateInput(buildRustEvaluationInput(f.elements, options)), rustNormal],
        ] as const) {
          const { localLoopInspectionResult: inspection, ...ordinary } = payload;
          expect(ordinary).toEqual(baseline);
          expect(inspection).toBeDefined();
          const actual = evaluationPayloadToResult(payload);
          expect(payload.errors).toEqual([]);
          const traces = [0, 1].map(iterationIndex => actual.conditionEvaluationTraces?.get(forGroupGeneratedElementId({
            forGroupId: loop.id, templateElementId: branch.id, iterationIndex,
          }))?.finalEvaluation);
          expect(traces.map(value => value?.status === "ok" && value.value)).toEqual([
            { kind: "boolean", value: false }, { kind: "boolean", value: true },
          ]);
          expect(actual.localLoopInspectionResult).toMatchObject({
            status: "complete", failed: false, unreached: true,
            rows: [{ ordinal: 1, route: ordered ? "ordered" : "generic", terminal: ordered ? "committed" : "retired",
              value: { kind: "number", value: 13 } }],
          });
        }
      }
    } finally { await rust.dispose(); }
  });

  it.each([[false, false], [true, false], [true, true]] as const)(
    "C3c uses actual nested trace and short-circuit terminal (ordered document=%s, ordered leaf=%s)", async (ordered, orderedLeaf) => {
    const carry = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const fixture = fixtureFromSource([
      "nui 1", ...carry, "const entries: number[] = [2, 3]",
      "for i in range(min: 0, max: 1, step: 1) {", "  for k in entries {",
      ...(orderedLeaf ? ["    const leaf: number = k + 0"] : []),
      "    if (k > 2 && k < 4) {",
      orderedLeaf ? "      point P = coordinate(x: leaf, y: i)" : "      point P = coordinate(x: k, y: i)",
      "    }", "  }", "}"
    ].join("\n"), true);
    const opts = optionsFor(fixture);
    const outer = fixture.elements.find(el => el.type === "forGroup" && el.variableName === "i");
    const inner = fixture.elements.find(el => el.type === "forGroup" && el.variableName === "k");
    const condition = fixture.elements.find(el => el.type === "conditionalGroup");
    if (!outer || !inner || !condition) throw new Error("missing authored condition ancestry");
    expect(inner.parentGroupId).toBe(outer.id);
    expect(condition.parentGroupId).toBe(inner.id);
    expect(opts.conditionalGroupConditionsByElementId?.get(condition.id)).toBeDefined();
    expect(Boolean(opts.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    expect(canUseRustEvaluationForElements(fixture.elements, opts)).toBe(true);
    const line = carry.length + 4 + Number(orderedLeaf);
    const whole = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line, character: 14 });
    const right = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line, character: 19 });
    if (whole?.selected.kind !== "condition" || right?.selected.kind !== "condition") throw new Error("missing exact authored condition targets");

    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, opts),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts))]) {
        const result = evaluationPayloadToResult(payload);
        expect(payload.errors).toEqual([]);
        expect(result.localLoopInspectionResult).toBeUndefined();
        const traces = result.conditionEvaluationTraces;
        expect(traces?.size).toBe(4);
        const observations = [0, 1].flatMap(outerOrdinal => {
          const actualInner = forGroupGeneratedElementId({
            forGroupId: outer.id, templateElementId: inner.id, iterationIndex: outerOrdinal,
          });
          return [0, 1].map(innerOrdinal => {
            const occurrence = forGroupGeneratedElementId({
              forGroupId: actualInner, templateElementId: condition.id, iterationIndex: innerOrdinal,
            });
            const trace = traces?.get(occurrence);
            return [outerOrdinal, innerOrdinal, trace?.finalEvaluation,
              trace?.nodes.filter(node => node.kind === "reference" && node.evaluation.status === "ok").length];
          });
        });
        const bool = (value: boolean) => ({
          status: "ok", type: { kind: "boolean" }, value: { kind: "boolean", value },
        });
        expect(observations).toEqual([
          [0, 0, bool(false), 1], [0, 1, bool(true), 2], [1, 0, bool(false), 1], [1, 1, bool(true), 2],
        ]);
      }
      const baseline = [
        evaluateElementsReferencePayload(fixture.elements, opts),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts)),
      ];
      for (const [target, partial] of [[whole, false], [right, true]] as const) {
        const selector = localLoopInspectionSelectorFor(target);
        const options = { ...opts, localLoopInspectionSelector: selector };
        const selected = [
          evaluateElementsReferencePayload(fixture.elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options)),
        ];
        for (const [index, payload] of selected.entries()) {
          const { localLoopInspectionResult, ...ordinary } = payload;
          expect(ordinary).toEqual(baseline[index]);
          expect(localLoopInspectionResult).toMatchObject({
            selector, status: "complete", unreached: partial, failed: false,
            rows: (partial ? [1, 3] : [0, 1, 2, 3]).map(ordinal => ({
              ordinal, binder: ordinal % 2,
              path: [{ ordinal: Math.floor(ordinal / 2), binder: Math.floor(ordinal / 2) },
                { ordinal: ordinal % 2, binder: ordinal % 2 }],
              member: { kind: "number", value: 2 + ordinal % 2 },
              value: { kind: "boolean", value: ordinal % 2 === 1 },
              route: orderedLeaf ? "ordered" : "generic",
              terminal: orderedLeaf ? "committed" : "retired",
            })),
          });
          expect(evaluationPayloadToResult(payload).localLoopInspectionResult).toEqual(localLoopInspectionResult);
        }
      }
    } finally { await rust.dispose(); }
  });

  it.each([true, false])("D3 distinguishes a saved dependency binder consumer from a binder-independent control (%s)", async readsBinder => {
    const dependency = [...moduleRows.slice(0, -1).map((line, index) => index === 1 ? "export " + line
      : readsBinder ? line : line.replace("= i + 12", "= 12")),
      "  const Public: number = 1", "  export { Ready: Public }", "}"].join("\n");
    const source = ['nui 1', 'import "./parts.nui" as lib', 'instance One = lib::Mark()'].join("\n");
    const root = { kind: "root-current" as const, sourceRevision: 1, normalizedSource: source,
      documentId: documentIdFromHost("file:///local-loop-admission/main.nui") };
    const graph = await buildMultiDocumentImportGraph({
      root, declarationContributors: [moduleDeclarationContributor],
      loader: { loadSavedDependency: async (_from, request) => request === "./parts.nui"
        ? { status: "loaded", snapshot: { kind: "dependency-saved",
          documentId: documentIdFromHost("file:///local-loop-admission/parts.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("local-loop-admission-parts"), normalizedSource: dependency } }
        : { status: "failed", reason: "missing" } },
    });
    expect(graph.diagnostics).toEqual([]);
    const artifact = graph.nodes.get(root.documentId)!.artifact;
    const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }));
    const compiled = compileDslDocument(source, { preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
      sourceRevision: root.sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true });
    expect(compiled.diagnostics).toEqual([]);
    expect(context.valid).toBe(true);
    if (!isLastGoodDslDocument(compiled)) throw new Error("missing saved graph");
    expect(queryDslLocalRangeInspectionSite(compiled, { line: 2, character: 10 })).toBeNull();
    const elements = compiled.document.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    expect(canUseRustEvaluationForElements(elements, options)).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(elements, options))]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(payload.errors).toEqual([]);
        expect(evaluated.localLoopInspectionResult).toBeUndefined();
        const rows = evaluated.forGroupGeneratedRows?.filter(row => row.elementName.endsWith(" P")) ?? [];
        expect(rows.map(row => row.occurrencePath.map(step => step.iterationIndex))).toEqual([[0], [1]]);
        expect(rows.map(row => evaluated.computedGeometry.get(row.generatedElementId))).toEqual([
          expect.objectContaining({ kind: "point", x: 12, y: 0 }),
          expect.objectContaining({ kind: "point", x: readsBinder ? 13 : 12, y: 0 }),
        ]);
      }
    } finally { await rust.dispose(); }
  });
});

it.each([false, true])("#2468 proves both nested frame identities in Rust (ordered document=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    for (const owned of [false, true]) {
      const fixture = fixtureFromSource([
        "nui 1", ...prefix, "for i in range(min: 3, max: 4, step: 1) {",
        "  for k in range(min: i, max: i + 1, step: 1) {",
        ...(owned ? ["    const v: number = k + 10"] : []),
        `    point P = coordinate(x: ${owned ? "v" : "k"}, y: i)`, "  }", "}"
      ].join("\n"), true);
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2 + prefix.length, character: 6 });
      if (!target?.ancestor) throw new Error("missing compiler-proven parent scope");
      const options = optionsFor(fixture);
      const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
      const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      expect(normal.errors).toEqual([]);
      const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
      const raw = await rust.evaluateInput(input);
      const { localLoopInspectionResult, ...ordinary } = raw;
      expect(ordinary).toEqual(normal);
      expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, {
        ...options, localLoopInspectionSelector
      }).localLoopInspectionResult);
      expect(localLoopInspectionResult?.rows.map(row => row.path)).toEqual([
        [{ordinal: 0, binder: 3}, {ordinal: 0, binder: 3}],
        [{ordinal: 0, binder: 3}, {ordinal: 1, binder: 4}],
        [{ordinal: 1, binder: 4}, {ordinal: 0, binder: 4}],
        [{ordinal: 1, binder: 4}, {ordinal: 1, binder: 5}]
      ]);
      expect(evaluationPayloadToResult(raw).localLoopInspectionResult).toEqual(localLoopInspectionResult);
      const wrong = await rust.evaluateInput({ ...input, inspectionSelector: { mode: "localRange",
        selector: { ...localLoopInspectionSelector, ancestor: { ownerId: "unrelated" } }
      } });
      expect(wrong).toEqual(normal);
    }
  } finally { await rust.dispose(); }
});

it("#2468 retains exactly the first 1,000 nested occurrences without reordering binder values", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const fixture = fixtureFromSource([
      "nui 1", "for i in range(min: 0, max: 10, step: 1) {",
      "  for k in range(min: 0, max: 90, step: 1) {",
      "    point P = coordinate(x: k, y: i)", "  }", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2, character: 6 });
    if (!target?.ancestor) throw new Error("missing nested target");
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
    const rustOutput = await rust.evaluateInput(input);
    expect(rustOutput.errors).toEqual([]);
    const result = evaluationPayloadToResult(rustOutput).localLoopInspectionResult;
    expect(result).toEqual(evaluateElementsReferencePayload(fixture.elements, { ...options, localLoopInspectionSelector }).localLoopInspectionResult);
    expect(result?.status).toBe("truncated");
    expect(result?.rows).toHaveLength(1000);
    expect(result?.rows.at(-1)).toMatchObject({
      ordinal: 999, binder: 89, path: [{ordinal: 10, binder: 10}, {ordinal: 89, binder: 89}]
    });
  } finally { await rust.dispose(); }
});

it.each([false, true])("#2468 evaluates i*10+k+12 at each exact nested occurrence (ordered=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const declaration = "    const v: number = i * 10 + k + 12";
    const fixture = fixtureFromSource([
      "nui 1", ...prefix, "for i in range(min: 0, max: 1, step: 1) {",
      "  for k in range(min: 0, max: 1, step: 1) {",
      declaration, "    point P = coordinate(x: v, y: i)", "  }", "}"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(normal.errors).toEqual([]);
    for (const character of [declaration.indexOf("v:"), declaration.lastIndexOf("+")]) {
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 3 + prefix.length, character });
      if (!target?.ancestor || target.selected.kind === "binder") throw new Error("missing exact nested declaration selection");
      const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
      const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
      const raw = await rust.evaluateInput(input);
      const { localLoopInspectionResult, ...ordinary } = raw;
      expect(ordinary).toEqual(normal);
      expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, {
        ...options, localLoopInspectionSelector
      }).localLoopInspectionResult);
      expect(localLoopInspectionResult?.rows.map(row => row.value.value)).toEqual([12, 13, 22, 23]);
      expect(evaluationPayloadToResult(raw).localLoopInspectionResult).toEqual(localLoopInspectionResult);
    }
  } finally { await rust.dispose(); }
});

it.each([false, true])("#2468 retires three actual numeric frames without inferring generated order (ordered=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for other in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const declaration = "      const v: number = i * 100 + j * 10 + k";
    const fixture = fixtureFromSource([
      "nui 1", ...prefix, "for i in range(min: 0, max: 1, step: 1) {",
      "  for j in range(min: 0, max: 1, step: 1) {", "    for k in range(min: 0, max: 1, step: 1) {",
      declaration, "      point P = coordinate(x: v, y: 0)", "    }", "  }", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
      line: 4 + prefix.length, character: declaration.lastIndexOf("+")
    });
    if (!target?.ancestor?.lineage || target.selected.kind !== "const-expression") throw new Error("missing deep canonical selection");
    expect(target.ancestor.lineage).toHaveLength(2);
    const options = optionsFor(fixture);
    const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
    const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(normal.errors).toEqual([]);
    const result = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector }));
    const { localLoopInspectionResult, ...ordinary } = result;
    expect(ordinary).toEqual(normal);
    expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, {
      ...options, localLoopInspectionSelector
    }).localLoopInspectionResult);
    expect(localLoopInspectionResult?.rows.map(row => row.value.value)).toEqual([0, 1, 10, 11, 100, 101, 110, 111]);
    expect(localLoopInspectionResult?.rows.map(row => row.path?.map(part => part.ordinal))).toEqual([
      [0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1], [1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1]
    ]);
    expect(evaluationPayloadToResult(result).localLoopInspectionResult).toEqual(localLoopInspectionResult);
  } finally { await rust.dispose(); }
});

it.each([false, true].flatMap(ordered => ["group", "if"].map(wrapper => ({ wrapper, ordered }))))(
  "#2468 observes only reached local declarations inside $wrapper (ordered=$ordered)", async ({ wrapper, ordered }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for other in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const declaration = "    const v: number = i + 12";
    const fixture = fixtureFromSource([
      "nui 1", ...prefix, "for i in range(min: 0, max: 1, step: 1) {",
      wrapper === "group" ? "  namespace G {" : "  if (i > 0) {", declaration, "    point P = coordinate(x: v, y: 0)", "  }", "}"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(normal.errors).toEqual([]);
    for (const character of [declaration.indexOf("v:"), declaration.lastIndexOf("+")]) {
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 3 + prefix.length, character });
      if (!target || (target.selected.kind !== "const-name" && target.selected.kind !== "const-expression")) throw new Error("missing exact declaration in wrapper");
      expect(target.selected.lexical?.kind).toBe(wrapper==="group"?"namespace":wrapper);
      const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
      const input = buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector });
      const result = await rust.evaluateInput(input);
      const { localLoopInspectionResult, ...ordinary } = result;
      expect(ordinary).toEqual(normal);
      expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, {
        ...options, localLoopInspectionSelector
      }).localLoopInspectionResult);
      expect(localLoopInspectionResult?.rows.map(row => [row.ordinal, row.value.value])).toEqual(
        wrapper === "group" ? [[0, 12], [1, 13]] : [[1, 13]]
      );
      expect(localLoopInspectionResult?.unreached).toBe(wrapper === "if");
      expect(evaluationPayloadToResult(result).localLoopInspectionResult).toEqual(localLoopInspectionResult);
      const forgedLexical = target.selected.lexical?.kind === "if"
        ? { kind: "if" as const, ownerId: "other-condition", scopeId: "if:other-condition:then", branch: "then" as const }
        : { kind: "namespace" as const, ownerId: "other-group", scopeId: "namespace:other-group" };
      const forged = await rust.evaluateInput({ ...input, inspectionSelector: {
        mode: "localRange", selector: { ...localLoopInspectionSelector, selected: { ...target.selected, lexical: forgedLexical } }
      } });
      expect(forged).toEqual(normal);
    }
  } finally { await rust.dispose(); }
});

it.each([false, true])("#2468 consumes the real for-owned condition trace (ordered=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for other in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const conditional = "  if (i > 0 && i < 2) {";
    const fixture = fixtureFromSource([
      "nui 1", ...prefix, "for i in range(min: 0, max: 1, step: 1) {",
      conditional, "    const v: number = i + 12", "    point P = coordinate(x: v, y: 0)", "  }", "}"
    ].join("\n"), true);
    const options = optionsFor(fixture);
    const normal = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    expect(normal.errors).toEqual([]);
    for (const [token, expected, unreached] of [
      ["&&", [[0, false], [1, true]], false], ["2", [[1, 2]], true]
    ] as const) {
      const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, {
        line: 2 + prefix.length, character: conditional.indexOf(token)
      });
      if (target?.selected.kind !== "condition") throw new Error("missing for-owned condition address");
      const localLoopInspectionSelector = localLoopInspectionSelectorFor(target);
      const result = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...options, localLoopInspectionSelector }));
      const { localLoopInspectionResult, ...ordinary } = result;
      expect(ordinary).toEqual(normal);
      expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(fixture.elements, {
        ...options, localLoopInspectionSelector
      }).localLoopInspectionResult);
      expect(localLoopInspectionResult?.rows.map(row => [row.ordinal, row.value.value])).toEqual(expected);
      expect(localLoopInspectionResult?.unreached).toBe(unreached);
      expect(evaluationPayloadToResult(result).localLoopInspectionResult).toEqual(localLoopInspectionResult);
    }
  } finally { await rust.dispose(); }
});

it.each([false, true])("#2468 does not mark a skipped 1,001st expression as truncated (ordered=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const prefix = ordered ? [
      "for other in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"
    ] : [];
    const line = "    const v: number = if (i * 91 + j < 1000) { i + j + 12 } else { 0 }";
    const f = fixtureFromSource([
      "nui 1", ...prefix, "for i in range(min: 0, max: 10, step: 1) {",
      "  for j in range(min: 0, max: 90, step: 1) {", line,
      "    point P = coordinate(x: v, y: i)", "  }", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(f.compiled!.doc, { line: 3 + prefix.length, character: line.indexOf("12") + 1 });
    if (!target) throw new Error("missing nested fragment");
    const options = { ...optionsFor(f), localLoopInspectionSelector: localLoopInspectionSelectorFor(target) };
    const reference = evaluateElementsReferencePayload(f.elements, options);
    const native = await rust.evaluateInput(buildRustEvaluationInput(f.elements, options));
    expect(native.localLoopInspectionResult).toEqual(reference.localLoopInspectionResult);
    const actual = evaluationPayloadToResult(native).localLoopInspectionResult;
    expect(actual).toMatchObject({ status: "complete", unreached: true, failed: false });
    expect(actual?.rows).toHaveLength(1000);
    expect(actual?.rows.at(-1)).toMatchObject({ ordinal: 999, value: { kind: "number", value: 12 } });
  } finally { await rust.dispose(); }
});

it("#2468 keeps the actual successes on either side of a failed selected initializer", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const f = fixtureFromSource([
      "nui 1", "for i in range(min: 0, max: 2, step: 1) {",
      "  const v: number = 12 / (i - 1)", "  point P = coordinate(x: v, y: 0)", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(f.compiled!.doc, { line: 2, character: 23 });
    if (!target || target.selected.kind !== "const-expression") throw new Error("missing selection");
    const options = optionsFor(f);
    const baseline = await rust.evaluateInput(buildRustEvaluationInput(f.elements, options));
    expect(baseline.errors.length).toBeGreaterThan(0);
    const inspectedOptions = { ...options, localLoopInspectionSelector: localLoopInspectionSelectorFor(target) };
    const { localLoopInspectionResult, ...ordinary } = await rust.evaluateInput(buildRustEvaluationInput(f.elements, inspectedOptions));
    expect(ordinary).toEqual(baseline);
    expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(f.elements, inspectedOptions).localLoopInspectionResult);
    expect(localLoopInspectionResult).toMatchObject({ failed: true, unreached: false, status: "complete" });
    expect(localLoopInspectionResult?.rows.map(row => [row.ordinal, row.value.value])).toEqual([[0, -12], [2, 12]]);
  } finally { await rust.dispose(); }
});

it("#2468 does not confuse exhausting trace evidence with reaching a short-circuited condition", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const operand = ["12", ...Array(20).fill("0")].join(" + ");
    const line = `  if (i < 800 && (${operand} > 0)) {`;
    const fixture = fixtureFromSource([
      "nui 1", "for i in range(min: 0, max: 800, step: 1) {", line, "  }", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2, character: line.indexOf("12") + 1 });
    if (target?.selected.kind !== "condition") throw new Error("missing condition leaf");
    expect(target.selected.targetPath).toHaveLength(23);
    const options = { ...optionsFor(fixture), localLoopInspectionSelector: localLoopInspectionSelectorFor(target) };
    const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(native.localLoopInspectionResult).toEqual(reference.localLoopInspectionResult);
    const result = evaluationPayloadToResult(native).localLoopInspectionResult;
    expect(result).toMatchObject({ status: "complete", unreached: true, failed: false, nodeCount: 20_000 });
    expect(result?.rows).toHaveLength(800);
  } finally { await rust.dispose(); }
});

it.each(["a", "縫"])("#2468 debits an observed fragment that exceeds the shared byte prefix (%s)", async character => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const long = character.repeat(1400);
    const line = `  const v: string = "${long}"`;
    const fixture = fixtureFromSource([
      "nui 1", "for i in range(min: 0, max: 999, step: 1) {",
      line, "  text T = label(text: v, anchor: (0, 0))", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(fixture.compiled!.doc, { line: 2, character: line.indexOf('"') + 2 });
    if (target?.selected.kind !== "const-expression") throw new Error("missing literal fragment");
    const options = { ...optionsFor(fixture), localLoopInspectionSelector: localLoopInspectionSelectorFor(target) };
    const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    expect(native.errors).toEqual([]);
    expect(native.localLoopInspectionResult).toEqual(reference.localLoopInspectionResult);
    const actual = evaluationPayloadToResult(native).localLoopInspectionResult;
    expect(actual?.status).toBe("truncated");
    expect(actual?.rows.length).toBeGreaterThan(0);
    expect(actual?.rows.length).toBeLessThan(1000);
    expect(actual?.rows.every((row, i) => row.ordinal === i && row.value.value === long)).toBe(true);
    expect(actual?.nodeCount).toBeGreaterThan(actual?.rows.reduce((sum, row) => sum + row.nodes, 0) ?? 0);
  } finally { await rust.dispose(); }
});

describe("#2153 S1 compiled geometry collections across both current evaluators", () => {
  const definitions = [
    "point P0 = coordinate(x: 0, y: 0)",
    "point P1 = coordinate(x: 50, y: 0)",
    "line A = segment(start: P0, end: P1)",
    "line B = segment(start: (50, 0), end: (50, 30))",
    "line Curve = polyline(points: [(0, 0), (30, 0), (30, 40)], closed: false)",
    "const points: point[] = [P0, P1]",
    "const paths: path[] = [A, B]",
    "const curves: path[] = [Curve]",
    "const lines: line[] = [A, B]",
    "const emptyPaths: path[] = []",
    "const emptyLines: line[] = []",
    "const emptyPoints: point[] = []",
    "const takeBoth: boolean = true",
    "const chosen: path[] = if (takeBoth) { paths } else { emptyPaths }",
    "const alias: path[] = paths",
    "const index: number = 1",
    "const indexes: number[] = [1]",
    "const seeds: point[] = [(2, 0), (3, 0)]",
    "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }"
  ];
  const values = [
    ["first", "paths[0]#length", 50],
    ["second", "paths[1]#length", 30],
    ["dynamic", "paths[index]#length", 30],
    ["curveLength", "curves[0]#length", 70],
    ["sumIndex", "paths[0 + 1]#length", 30],
    ["nestedIndex", "paths[indexes[0]]#length", 30],
    ["pathCount", "paths.length", 2],
    ["pointCount", "points.length", 2],
    ["lineCount", "lines.length", 2],
    ["emptyPathCount", "emptyPaths.length", 0],
    ["emptyLineCount", "emptyLines.length", 0],
    ["emptyPointCount", "emptyPoints.length", 0],
    ["aliasReading", "alias[1]#length", 30],
    ["conditionalReading", "chosen[1]#length", 30],
    ["across", "distance(points[0], points[index])", 50],
    ["along", "pathDistance(point2: points[1], path: paths[0], point1: points[0])", 50],
    ["mappedFirst", "mapped[0]#x", 12],
    ["mappedSecond", "mapped[1]#x", 13]
  ] as const;

  it.each(["root", "group"] as const)("retains the authored canonical operands and independently expected values in %s", async scope => {
    const lines = [...definitions, ...values.map(([name, value]) => `const ${name}: number = ${value}`)];
    const source = ["nui 1", ...(scope === "root" ? lines : ["namespace Measure {", ...lines.map(line => `  ${line}`), "}"])].join("\n");
    const fixture = fixtureFromSource(source, true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect.soft(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect.soft(input.bindingVersions).toBeDefined();
    expect.soft(input.scalarProgram).toBeUndefined();
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const compiledEntry = (name: string) => {
      const statementIndex = doc.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === name);
      const statementId = doc.statementMap.statementIdByStatementIndex!.get(statementIndex)!;
      const id = `binding:${statementId}`;
      const binding = doc.bindingAnalysis!.catalog.bindingsById.get(id);
      expect(binding).toMatchObject({name, kind: "typed", declaredType: {kind: "number"}, statementIndex});
      const expression = input.bindingVersions?.versions.find(version => version.bindingId === id)?.initializer;
      const statement = doc.statements[statementIndex]!;
      const logical = doc.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
      if (!logical || !expression) throw new Error(`Missing canonical authored initializer for ${name}`);
      const projection = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, expression.span);
      expect(projection?.segments, name).toHaveLength(1);
      const physical = projection!.segments[0]!;
      const authored = values.find(([candidate]) => candidate === name)?.[1];
      if (!authored) throw new Error(`Missing independent fixture text for ${name}`);
      expect(source.slice(physical.from, physical.to), `${name} Source initializer`).toBe(authored);
      const assertToken = (token: { start: number; end: number }, start: number, spelling: string, role: string) => {
        const mapped = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, token);
        expect(mapped?.segments, `${name} ${role}`).toEqual([{ from: physical.from + start,
          to: physical.from + start + spelling.length }]);
        expect(source.slice(mapped!.segments[0]!.from, mapped!.segments[0]!.to), role).toBe(spelling);
      };
      if (expression.kind === "geometryProperty") {
        const point = authored.endsWith("#x");
        const indexed = authored.includes("[");
        const property = point ? "x" : "length";
        const separator = indexed ? "#" : ".";
        const receiver = authored.slice(0, authored.indexOf(indexed ? "[" : separator));
        expect(expression).toMatchObject({ elementName: receiver, property });
        assertToken(expression.elementNameSpan!, 0, receiver, "property receiver");
        assertToken(expression.propertySpan!, authored.lastIndexOf(property), property, "property terminal");
        if (indexed) {
          const target = expression.geometryCollectionPropertyArgument?.target;
          if (target?.kind !== "geometryCollectionIndex") throw new Error(`Missing retained property index ${name}`);
          const first = authored.indexOf("[") + 1;
          const indexText = authored.slice(first, authored.lastIndexOf("]"));
          const expectedKind = name === "sumIndex" ? "binary" : name === "nestedIndex" ? "collectionIndex"
            : name === "dynamic" ? "reference" : "numberLiteral";
          expect(target.index.kind).toBe(expectedKind);
          assertToken(target.index.span, first, indexText, "property/index");
          if (target.index.kind === "binary") {
            expect(target.index.operator).toBe("+");
            assertToken(target.index.left.span, first, "0", "property/index/left");
            assertToken(target.index.right.span, first + indexText.lastIndexOf("1"), "1", "property/index/right");
          } else if (target.index.kind === "collectionIndex") {
            assertToken(target.index.nameSpan!, first, "indexes", "property/index/receiver");
            assertToken(target.index.index.span, first + indexText.indexOf("0"), "0", "property/index/index");
          }
        } else {
          expect(expression.geometryCollectionPropertyArgument).toBeUndefined();
          const receiverIndex = doc.statements.findIndex(stmt => stmt.kind === "typedDeclaration" && stmt.name === receiver);
          expect(expression.collectionValueId).toBe(doc.statementMap!.statementIdByStatementIndex!.get(receiverIndex));
        }
      } else if (expression.kind === "call") {
        assertToken(expression.nameSpan!, 0, expression.name, "builtin callee");
        const operands = name === "along"
          ? [[1, "points[0]", "0"], [2, "points[1]", "1"]] as const
          : [[0, "points[0]", "0"], [1, "points[index]", "index"]] as const;
        for (const [slot, spelling, text] of operands) {
          const argument = expression.args[slot];
          if (argument?.kind !== "geometryReference" || argument.target.kind !== "geometryCollectionIndex")
            throw new Error(`Missing retained canonical builtin slot ${slot}`);
          assertToken(argument.target.index.span, authored.indexOf(spelling) + spelling.indexOf("[") + 1,
            text, `argument/${slot}/index`);
        }
      } else {
        throw new Error(`Unexpected canonical initializer: ${name}: ${expression.kind}`);
      }
      return {statementIndex, statementId, id, expression};
    };
    const distance = compiledEntry("across");
    const pathDistance = compiledEntry("along");
    expect.soft(distance.expression).toMatchObject({kind: "call", name: "distance", args: [
      {kind: "geometryReference", target: {kind: "geometryCollectionIndex", index: {kind: "numberLiteral", value: 0}}},
      {kind: "geometryReference", target: {kind: "geometryCollectionIndex", index: {kind: "reference"}}}
    ]});
    const pathIndex = doc.statements.findIndex(statement => statement.kind === "element" && statement.name === "A");
    const authoredPathId = doc.statementMap.statementIdByStatementIndex!.get(pathIndex);
    expect(authoredPathId).toBeTruthy();
    // Existing pathDistance lowers the first literal-index operand to a direct
    // authored line. No runtime numeric index node can be inferred from it.
    expect.soft(pathDistance.expression).toMatchObject({kind: "call", name: "pathDistance", args: [
      {kind: "geometryReference", expectedGeometryType: "path", target: {geometryType: "path", statementId: authoredPathId}},
      {kind: "geometryReference", expectedGeometryType: "point", target: {kind: "geometryCollectionIndex", index: {kind: "numberLiteral", value: 0}}},
      {kind: "geometryReference", expectedGeometryType: "point", target: {kind: "geometryCollectionIndex", index: {kind: "numberLiteral", value: 1}}}
    ]});
    if (pathDistance.expression?.kind !== "call" || pathDistance.expression.args[0]?.kind !== "geometryReference") {
      throw new Error("Expected canonical path argument");
    }
    expect(pathDistance.expression.args[0].target).not.toHaveProperty("index");
    for (const [name, owner] of [["mappedFirst", 0], ["mappedSecond", 1]] as const) {
      const projection = compiledEntry(name).expression;
      expect.soft(projection, name).toMatchObject({kind: "geometryProperty", property: "x",
        geometryCollectionPropertyArgument: {target: {kind: "geometryCollectionIndex", index: {kind: "numberLiteral", value: owner}}}});
    }
    const mappedIndex = doc.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === "mapped");
    const mappedId = doc.statementMap.statementIdByStatementIndex!.get(mappedIndex)!;
    const mappedTargets = (input.geometryValueProgram ?? [])
      .filter(entry => entry.occurrence.sourceStatementId === mappedId && entry.occurrence.mappedMemberIndex !== undefined)
      .sort((left, right) => left.occurrence.mappedMemberIndex! - right.occurrence.mappedMemberIndex!);
    expect.soft(mappedTargets.map(entry => [entry.occurrence.instancePath, entry.occurrence.mappedMemberIndex])).toEqual([[[], 0], [[], 1]]);
    for (const name of ["sumIndex", "along"] as const) {
      const {statementIndex} = compiledEntry(name);
      const line = source.split("\n")[statementIndex]!;
      const token = name === "sumIndex" ? "paths" : "pathDistance";
      const target = queryDslEvaluationResult(doc, { line: statementIndex, character: line.indexOf(token) + 1 });
      if (name === "sumIndex") {
        expect.soft(target?.selector?.targetPath).toEqual([]);
        expect.soft(target?.expression).toBe("paths[0 + 1]#length");
      } else {
        expect.soft(target?.selector?.targetPath).toEqual([]);
        expect.soft(queryDslEvaluationResult(doc, {
          line: statementIndex, character: line.indexOf("paths[0]") + "paths[".length,
        })).toBeNull(); // Main keeps the first operand folded.
      }
    }

    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing prebuilt Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
    try {
      for (const [engine, result] of [
        ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rust.evaluateInput(input)]
      ] as const) {
        expect.soft(result.errors ?? [], engine).toEqual([]);
        const decoded = evaluationPayloadToResult(result);
        const scalars = decoded.computedScalarBindings;
        for (const [ordinal, entry] of mappedTargets.entries()) {
          const key = geometryValueOccurrenceKey(entry.occurrence);
          const raw = result.computedGeometryValues?.find(value => geometryValueOccurrenceKey(value.occurrence) === key);
          expect.soft(raw, `${engine} mapped raw ${ordinal}`).toMatchObject({occurrence: entry.occurrence, value: {kind: "point", x: 12 + ordinal, y: 0}});
          expect.soft(decoded.computedGeometryValues.get(key), `${engine} mapped decode ${ordinal}`).toEqual(raw);
        }
        for (const [name, , value] of values) {
          const {id, statementId} = compiledEntry(name);
          expect.soft(scalars?.get(id), `${engine} ${name} public`).toMatchObject({status: "ok", value: {kind: "number", value}});
          expect.soft(result.computedScalarBindingVersions?.find(version => version.bindingId === id), `${engine} ${name} actual version`).toMatchObject({
            versionId: statementId, statementId, status: "executed", evaluation: {status: "ok", value: {kind: "number", value}}
          });
        }
      }
    } finally { rust.dispose(); }
  }, 60_000);
});

it.each(["forward", "late"] as const)("#2153 S1 H-q03 nested canonical argument (%s)", async order => {
  const definitions = [
    "line Axis = segment(start: (30, 30), end: (40, 30))",
    "line Diagonal = segment(start: (0, 0), end: (10, 10))",
    "const Paths: path[] = [Axis, Diagonal]",
    "const selectors: number[] = [1]"
  ];
  const resultLine = "const result: number = lineAngle(Paths[selectors[0]]#start, Axis#end)";
  const lines = ["nui 1", ...(order === "forward" ? [resultLine, ...definitions] : [...definitions, resultLine])];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const input = buildRustEvaluationInput(fixture.elements, options);
  const absoluteId = (start: string) => doc.statementMap.statementIdByStatementIndex!.get(lines.findIndex(line => line.startsWith(start)))!;
  const statementId = absoluteId("const result");
  const bindingId = `binding:${statementId}`;
  const axisId = absoluteId("line Axis");
  const selectorId = absoluteId("const selectors");
  const version = input.bindingVersions?.versions.find(candidate => candidate.bindingId === bindingId);
  expect(version).toMatchObject({statementId, versionId: statementId, initializer: {kind: "call", name: "lineAngle", args: [
    {kind: "geometryEndpoint", endpointKey: "start", target: {kind: "geometryCollectionIndex",
      index: {kind: "collectionIndex", collectionValueId: selectorId, index: {kind: "numberLiteral", value: 0}}}},
    {kind: "geometryEndpoint", endpointKey: "end", target: {statementId: axisId}}
  ]}});
  // Dense canonical ranks are not the authoring line numbers. The early
  // spelling keeps its later prerequisite descriptors instead of inventing
  // a second version or relying only on the successful value.
  const [consumerRank, collectionRank, selectorRank, axisRank] =
    order === "forward" ? [0, 2.5, 3, 1] : [3, 1.5, 2, 0];
  expect(input.bindingVersions?.versions).toHaveLength(1);
  expect(version).toMatchObject({ sourceOrder: consumerRank, control: { ownerChain: [], kind: "linear" },
    initializer: { args: [
      { target: { targetSourceOrder: collectionRank, index: { targetSourceOrder: selectorRank } } },
      { target: { statementIndex: axisRank } }
    ] }
  });
  expect(input.bindingVersions?.collectionValues?.map(value => value.valueId)).toEqual(
    expect.arrayContaining([absoluteId("const Paths"), selectorId])
  );
  const logical = doc.spans.logicalStatementByRangeFrom.get(doc.statements[lines.indexOf(resultLine)]!.documentRange.from)!;
  const firstEndpoint = version?.initializer?.kind === "call" ? version.initializer.args[0] : undefined;
  if (firstEndpoint?.kind !== "geometryEndpoint" || firstEndpoint.target.kind !== "geometryCollectionIndex" ||
      firstEndpoint.target.index.kind !== "collectionIndex") throw new Error("missing H-q03 physical typed carriers");
  const nested = firstEndpoint.target.index;
  const raw = lines.join("\n");
  const checkPhysical = (span: { start: number; end: number }, expected: string) => {
    const matched = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, span)?.segments;
    expect(matched).toHaveLength(1);
    const segment = matched![0]!;
    expect(raw.slice(segment.from, segment.to)).toBe(expected);
  };
  checkPhysical(nested.span, "selectors[0]");
  checkPhysical(nested.nameSpan, "selectors");
  checkPhysical(nested.index.span, "0");
  const driver = await import("../src/scalars/expressionEvaluator");
  const actual = driver.evaluateTypedExpressionWithGeometryDemands;
  const history: Array<readonly [string, unknown, unknown?]> = [];
  const normal = evaluateElementsReferencePayload(fixture.elements, options);
  const spy = vi.spyOn(driver, "evaluateTypedExpressionWithGeometryDemands").mockImplementation((expr, env, service) => {
    if (expr.kind !== "call" || expr.name !== "lineAngle") return actual(expr, env, service);
    const resolveIndex = env.lookupCollectionIndex;
    const resolveEndpoint = env.lookupGeometryCollectionEndpoint;
    const resolveTarget = env.lookupGeometryTarget;
    if (!resolveIndex || !resolveEndpoint || !resolveTarget) throw new Error("missing actual LineAngle environment");
    const result = actual(expr, {
      ...env,
      lookupCollectionIndex: (...args) => {
        const resolved = resolveIndex(...args);
        history.push(["primitive index", [args[0], args[1], args[4]], resolved]);
        return resolved;
      },
      lookupGeometryCollectionEndpoint: (...args) => {
        const resolved = resolveEndpoint(...args);
        history.push(["indexed endpoint", [args[0].collectionValueId, args[1]], resolved]);
        return resolved;
      },
      lookupGeometryTarget: target => {
        const resolved = resolveTarget(target);
        history.push(["geometry target", target.statementId, resolved?.kind]);
        return resolved;
      }
    }, service);
    history.push(["returned", result]);
    return result;
  });
  try {
    expect(evaluateElementsReferencePayload(fixture.elements, options)).toEqual(normal);
  } finally {
    spy.mockRestore();
  }
  expect(history.map(entry => entry[0])).toEqual([
    "primitive index", "indexed endpoint", "geometry target", "geometry target", "returned"
  ]);
  expect(history[0]).toEqual(["primitive index", [selectorId, 0, selectorRank],
    { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 1 } }]);
  expect(history[1]).toMatchObject(["indexed endpoint", [absoluteId("const Paths"), 1],
    { kind: "resolved", target: { statementId: absoluteId("line Diagonal") } }]);
  expect(history[2]).toEqual(["geometry target", absoluteId("line Diagonal"), "line"]);
  expect(history[3]).toEqual(["geometry target", axisId, "line"]);
  expect(history[4]).toEqual(["returned", { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 45 } }]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, evaluated] of [
      ["TS", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust", await rust.evaluateInput(input)]
    ] as const) {
      expect(evaluated.errors ?? [], engine).toEqual([]);
      expect(evaluationPayloadToResult(evaluated).computedScalarBindings?.get(bindingId), engine)
        .toMatchObject({status: "ok", value: {kind: "number", value: 45}});
      expect(evaluated.computedScalarBindingVersions, engine).toEqual([{
        bindingId, versionId: statementId, statementId, status: "executed",
        evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 45 } }
      }]);
    }
    const line = lines.indexOf(resultLine);
    const at = (character: number) => queryDslEvaluationResult(doc, { line, character });
    const selected = at(resultLine.indexOf("lineAngle"));
    if (!selected?.selector) throw new Error("missing H-q03 selected canonical builtin");
    expect(at(resultLine.indexOf("Paths"))).toBeNull();
    expect(at(resultLine.indexOf("#start") + 1)).toBeNull();
    expect(at(resultLine.indexOf("selectors"))?.selector?.targetPath)
      .toEqual([{ role: "geometryArgumentIndex", index: 0 }]);
    const literal = at(resultLine.indexOf("[0]") + 1);
    expect(literal?.selector?.targetPath).toEqual([{ role: "geometryArgumentIndex", index: 0 }, { role: "index" }]);
    const selectedOptions = { ...options, inspectionSelector: selected.selector };
    const selectedInput = buildRustEvaluationInput(fixture.elements, selectedOptions);
    const native = await rust.evaluateInput(selectedInput);
    const reference = evaluateElementsReferencePayload(fixture.elements, selectedOptions);
    expect(native.inspectionResult).toEqual(reference.inspectionResult);
    for (const receipt of [native, reference]) {
      const owner = readDslEvaluationResult(selected, evaluationPayloadToResult(receipt));
      expect(owner?.kind).toBe("number");
      expect(receipt.inspectionResult).toMatchObject({ status: "ok", nodes: [
        { path: [], value: { kind: "number", value: 45 } },
        { path: [{ role: "geometryArgumentIndex", index: 0 }], value: { kind: "number", value: 1 } },
        { path: [{ role: "geometryArgumentIndex", index: 0 }, { role: "index" }], value: { kind: "number", value: 0 } },
      ] });
      expect(readDslScalarInspectionRows(doc, selected, receipt.inspectionResult, owner)?.map(row => row.expression))
        .toEqual([resultLine.slice(resultLine.indexOf("lineAngle")), "selectors[0]", "0"]);
    }
  } finally { rust.dispose(); }
  // Forward source order alone does not establish a runtime demand or retry.
}, 60_000);

it("#2153 S1b keeps equal-valued indexed members distinct in compiled paths and physical Source", async () => {
  const lines = [
    "nui 1",
    "line A = segment(start: (0, 0), end: (30, 0))",
    "line B = segment(start: (0, 5), end: (30, 5))",
    "const paths: path[] = [A, B]",
    "const indexes: number[] = [0, 1]",
    "const left: number = paths[indexes[0]]#length",
    "const right: number = paths[indexes[1]]#length"
  ];
  const source = lines.join("\n");
  const f = fixtureFromSource(source, true);
  const doc = f.compiled!.doc;
  const opts = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, opts);
  const collectionId = doc.statementMap!.statementIdByStatementIndex!.get(3)!;
  expect(canUseRustEvaluationForElements(f.elements, opts)).toBe(true);
  expect(opts.bindingVersions?.requiresExecutionOrdering).toBe(true);
  const proof = ([5, 6] as const).map((line, index) => {
    const statementId = doc.statementMap!.statementIdByStatementIndex!.get(line)!;
    const bindingId = `binding:${statementId}`;
    const init = input.bindingVersions?.versions.find(version => version.bindingId === bindingId)?.initializer;
    expect(init).toMatchObject({ kind: "geometryProperty", property: "length", geometryCollectionPropertyArgument: {
      target: { kind: "geometryCollectionIndex", collectionValueId: collectionId, index: { kind: "collectionIndex", index: { kind: "numberLiteral", value: index } } }
    } });
    if (init?.kind !== "geometryProperty" || !init.geometryCollectionPropertyArgument?.target ||
        init.geometryCollectionPropertyArgument.target.kind !== "geometryCollectionIndex") throw new Error("missing actual index");
    const logical = doc.spans.logicalStatementByRangeFrom.get(doc.statements[line]!.documentRange.from)!;
    const carrier = init.geometryCollectionPropertyArgument.target.index;
    if (carrier.kind !== "collectionIndex") throw new Error("missing actual nested index");
    const numeric = lines[line]!.lastIndexOf("[") + 1;
    const absolute = lines.slice(0, line).reduce((n, text) => n + text.length + 1, 0);
    const span = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, carrier.index.span);
    expect(span?.segments).toEqual([{ from: absolute + numeric, to: absolute + numeric + 1 }]);
    expect(source.slice(span!.segments[0]!.from, span!.segments[0]!.to)).toBe(String(index));
    const at = (character: number) => queryDslEvaluationResult(doc, { line, character });
    for (const character of [lines[line]!.indexOf("paths") + 1, lines[line]!.indexOf("["),
      lines[line]!.lastIndexOf("]"), lines[line]!.indexOf("length") + 1]) {
      expect(at(character)?.selector?.targetPath).toEqual([]);
    }
    expect(at(numeric)?.selector?.targetPath).toEqual([{ role: "index" }, { role: "index" }]);
    return { statementId, bindingId };
  });
  expect(proof[0].statementId).not.toBe(proof[1].statementId);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const payload of [evaluateElementsReferencePayload(f.elements, opts), await rust.evaluateInput(input)]) {
      expect(payload.errors).toEqual([]);
      expect(payload.inspectionResult).toBeUndefined();
      for (const { statementId, bindingId } of proof) {
        expect(payload.computedScalarBindingVersions?.filter(version => version.bindingId === bindingId)).toEqual([{
          statementId, bindingId, versionId: statementId, status: "executed",
          evaluation: { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 30 } }
        }]);
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each(["root", "group"] as const)("#2153 S1b canonical mapped builtin keeps equal-valued demand occurrences distinct (%s)", async scope => {
  const body = ["point Origin = coordinate(x: 0, y: 0)",
    "const seeds: point[] = [(2, 0), (-2, 0)]",
    "const mapped: point[] = for item in seeds { coordinate(x: item#x * 5, y: item#y) }",
    "const first: number = distance(mapped[0], Origin)",
    "const second: number = distance(mapped[1], Origin)"];
  const lines = ["nui 1", ...(scope === "root" ? body : ["namespace Measure {", ...body.map(line => "  " + line), "}"])];
  const f = fixtureFromSource(lines.join("\n"), true);
  const doc = f.compiled!.doc;
  const options = optionsFor(f);
  const input = buildRustEvaluationInput(f.elements, options);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(canUseRustEvaluationForElements(f.elements, options)).toBe(true);
  const idFor = (name: string) => doc.statementMap!.statementIdByStatementIndex!.get(
    doc.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === name)
  )!;
  const mappedId = idFor("mapped");
  const consumers = ["first", "second"].map(idFor);
  const canonical = input.bindingVersions?.versions.filter(version => consumers.includes(version.statementId)) ?? [];
  expect(canonical).toHaveLength(2);
  canonical.forEach((version, index) => {
    expect(version.initializer).toMatchObject({ kind: "call", name: "distance", args: [
      { kind: "geometryReference", target: { kind: "geometryCollectionIndex",
        index: { kind: "numberLiteral", value: index } } },
      { kind: "geometryReference" }
    ] });
  });
  const baseline = evaluateElementsReferencePayload(f.elements, options);
  const driver = await import("../src/scalars/expressionEvaluator");
  const original = driver.evaluateTypedExpressionWithGeometryDemands;
  const order: unknown[] = [];
  const spy = vi.spyOn(driver, "evaluateTypedExpressionWithGeometryDemands").mockImplementation((expr, env, service) => {
    const target = expr.kind === "call" && expr.name === "distance";
    if (target) order.push(["enter"]);
    const result = original(expr, env, service && target ? demand => {
      const { sourceOrder, target: { occurrence } } = demand;
      order.push(["request", sourceOrder, occurrence]);
      service(demand);
      order.push(["service", sourceOrder, occurrence]);
    } : service);
    if (target) order.push(["return", result]);
    return result;
  });
  try {
    expect(evaluateElementsReferencePayload(f.elements, options)).toEqual(baseline);
  } finally {
    spy.mockRestore();
  }
  const numberTen = { status: "ok", type: { kind: "number" }, value: { kind: "number", value: 10 } };
  expect(order).toEqual(canonical.flatMap((version, index) => {
    const occurrence = { sourceStatementId: mappedId, instancePath: [], mappedMemberIndex: index };
    return [["enter"], ["request", version.sourceOrder, occurrence], ["service", version.sourceOrder, occurrence],
      ["return", numberTen]];
  }));
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const actual of [baseline, await rust.evaluateInput(input)]) {
      expect(actual.errors).toEqual([]);
      expect(actual.inspectionResult).toBeUndefined();
      expect(actual.computedScalarBindingVersions?.filter(version => consumers.includes(version.statementId)))
        .toEqual(consumers.map(statementId => ({ statementId, versionId: statementId,
          bindingId: `binding:${statementId}`, status: "executed", evaluation: numberTen })));
      const occurrences = actual.computedGeometryValues?.filter(row => row.occurrence.sourceStatementId === mappedId)
        .sort((left, right) => left.occurrence.mappedMemberIndex! - right.occurrence.mappedMemberIndex!);
      expect(occurrences).toEqual([10, -10].map((x, index) => expect.objectContaining({
        occurrence: { sourceStatementId: mappedId, instancePath: [], mappedMemberIndex: index },
        value: expect.objectContaining({ kind: "point", x, y: 0 })
      })));
    }
  } finally { await rust.dispose(); }
}, 60_000);

describe("#2153 S2a geometry collection cardinality", () => {
  it.each([false, true])("reads exact runtime cardinality from both Source tokens (group=%s)", async group => {
    const setup = [
      "point P = coordinate(x: 3, y: 4)",
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const paths: path[] = [A, B]",
      "const lines: line[] = [A, B]",
      "const points: point[] = [P, P]",
      "const emptyPaths: path[] = []",
      "const emptyLines: line[] = []",
      "const emptyPoints: point[] = []",
      "const alias: path[] = paths",
      "const flag: boolean = false",
      "const conditional: path[] = if (flag) { paths } else { emptyPaths }",
    ];
    const expected = { paths: 2, lines: 2, points: 2, emptyPaths: 0, emptyLines: 0, emptyPoints: 0, alias: 2, conditional: 0 };
    const sources = [...setup, ...Object.keys(expected).map((name, i) => `const count${i}: number = ${name}.length`)];
    const lines = ["nui 1", ...(group ? ["namespace Details {", ...sources.map(text => `  ${text}`), "}"] : sources)];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baseOptions = buildRustEvaluationInput(fixture.elements, options);
      const ordinaryTs = evaluateElementsReferencePayload(fixture.elements, options);
      const ordinaryRust = await rust.evaluateInput(baseOptions);
      expect(ordinaryTs.errors).toEqual([]);
      expect(ordinaryRust.errors).toEqual([]);
      for (const [name, value] of Object.entries(expected)) {
        const expression = `${name}.length`;
        const line = lines.findIndex(text => text.endsWith(`= ${expression}`));
        const receiver = lines[line]!.lastIndexOf(expression);
        const onReceiver = queryDslEvaluationResult(doc, { line, character: receiver });
        const onLength = queryDslEvaluationResult(doc, { line, character: receiver + name.length + 1 });
        if (!onReceiver?.selector || !onLength?.selector) throw new Error(`missing cardinality selection for ${name}`);
        expect(onLength.selector).toEqual(onReceiver.selector);
        expect(onLength.expression).toBe(expression);
        expect(onReceiver.expression).toBe(expression);
        expect(onReceiver.selector).toMatchObject({ mode: "ordered", targetPath: [] });
        const selectedOptions = { ...options, inspectionSelector: onReceiver.selector };
        const selectedInput = buildRustEvaluationInput(fixture.elements, selectedOptions);
        expect(selectedInput.inspectionSelector).toEqual(onReceiver.selector);
        for (const [actual, baseline] of [
          [evaluateElementsReferencePayload(fixture.elements, selectedOptions), ordinaryTs],
          [await rust.evaluateInput(selectedInput), ordinaryRust],
        ] as const) {
          const { inspectionResult, ...unchanged } = actual;
          expect(unchanged).toEqual(baseline);
          const owner = readDslEvaluationResult(onReceiver, evaluationPayloadToResult(actual));
          expect(owner).toEqual({ kind: "number", value });
          expect(readDslScalarInspectionRows(doc, onReceiver, inspectionResult, owner)).toEqual([
            { expression, value: { kind: "number", value } },
          ]);
        }
      }
    } finally { await rust.dispose(); }
  });
});

describe("#2153 S2b canonical geometry builtin index", () => {
  it.each([false, true])("observes only retained scalar indices in canonical argument slots (group=%s)", async group => {
    const sources = [
      "point P0 = coordinate(x: 0, y: 0)",
      "point P1 = coordinate(x: 50, y: 0)",
      "line A = segment(start: P0, end: P1)",
      "line WrongPath = segment(start: (5, 5), end: (25, 5))",
      "const points: point[] = [P0, P1]",
      "const paths: path[] = [A]",
      "const pick: number = 1",
      "const across: number = distance(points[0],points[pick])",
      "const along: number = pathDistance(point2: points[1],path: paths[0],point1: points[0])",
    ];
    const lines = ["nui 1", ...(group ? ["namespace Details {", ...sources.map(text => `  ${text}`), "}"] : sources)];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const tsBase = evaluateElementsReferencePayload(fixture.elements, options);
      const rustBase = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      for (const [name, fragments, slots] of [
        ["across", ["points[0]", "points[pick]"], [0, 1]],
        ["along", ["points[0]", "points[1]"], [1, 2]],
      ] as const) {
        const line = lines.findIndex(text => text.includes(`const ${name}:`));
        const source = lines[line]!;
        const expression = source.slice(source.indexOf(" = ") + 3);
        const select = (character: number) => queryDslEvaluationResult(doc, { line, character });
        const root = select(source.indexOf(expression));
        if (!root?.selector) throw new Error(`missing geometry builtin selection for ${name}`);
        expect(root.selector.targetPath).toEqual([]);
        for (const [i, fragment] of fragments.entries()) {
          const start = source.indexOf(fragment);
          const bracket = fragment.indexOf("[");
          const index = select(start + bracket + 1);
          expect(index?.selector?.targetPath).toEqual([{ role: "geometryArgumentIndex", index: slots[i] }]);
          expect(select(start)).toBeNull();
          expect(select(start + bracket)).toBeNull();
        }
        if (name === "along") expect(select(source.indexOf("paths[0]") + "paths[".length)).toBeNull();
        if (!group && name === "along") {
          const ownerId = root.owner.versionId;
          const version = doc.bindingVersions!.versionsById.get(ownerId)!;
          const expression = version.initializer;
          if (expression?.kind !== "call") throw new Error("missing compiled call");
          const folded = expression.args[0];
          const retained = expression.args[1];
          if (folded?.kind !== "geometryReference" || !folded.target ||
              retained?.kind !== "geometryReference" || retained.target?.kind !== "geometryCollectionIndex")
            throw new Error("missing folded and retained operands");
          const otherElement = fixture.elements.find(element => element.name === "WrongPath");
          if (!otherElement) throw new Error("missing wrong-member control");
          const rankChanged = { ...expression, args: expression.args.map((arg, i) => i === 1
            ? { ...retained, target: { ...retained.target!, statementIndex: 0, targetSourceOrder: 0 } } : arg) };
          const wrongMember = { ...expression, args: expression.args.map((arg, i) => i === 0
            ? { ...folded, target: { ...folded.target!, statementId: otherElement.id } } : arg) };
          for (const [initializer, replaceProgram] of [[rankChanged, false], [wrongMember, true]] as const) {
            const versionsById = new Map(doc.bindingVersions!.versionsById);
            versionsById.set(ownerId, { ...version, initializer } as typeof version);
            const changed = { ...doc, bindingVersions: { ...doc.bindingVersions!, versionsById },
              scalarProgram: replaceProgram ? { ...doc.scalarProgram!, statements: doc.scalarProgram!.statements.map(stmt =>
                stmt.bindingId === version.bindingId ? { ...stmt, declaration: { ...stmt.declaration, initializer } } : stmt) } : doc.scalarProgram };
            expect(queryDslEvaluationResult(changed, { line, character: source.indexOf("pathDistance") })).toBeNull();
          }
        }
        if (!group && name === "across") {
          const index = select(source.indexOf("points[0]") + "points[".length);
          if (!index?.selector) throw new Error("missing exact builtin index selector");
          const chosenIndex = { ...options, inspectionSelector: index.selector };
          const input = buildRustEvaluationInput(fixture.elements, chosenIndex);
          const native = await rust.evaluateInput(input);
          const ts = evaluateElementsReferencePayload(fixture.elements, chosenIndex);
          expect(native.inspectionResult).toEqual(ts.inspectionResult);
          expect(native.inspectionResult).toMatchObject({ status: "ok", nodes: [
            { path: [], value: { kind: "number", value: 0 } },
          ] });
          expect(native.inspectionResult?.selector.targetPath).toEqual([{ role: "geometryArgumentIndex", index: 0 }]);
          for (const path of [
            [{ role: "argument", index: 0 }], [{ role: "geometryArgumentIndex", index: 1 }],
            [{ role: "geometryArgumentIndex", index: 0, extra: true }], [{ role: "geometryArgumentIndex" }],
          ]) {
            const wrong = { ...index.selector, targetPath: path } as unknown as ScalarInspectionSelector;
            const invalidRust = await rust.evaluateInput({ ...input, inspectionSelector: wrong });
            const invalidTs = evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: wrong });
            for (const denied of [invalidRust, invalidTs]) expect(denied.inspectionResult?.status).not.toBe("ok");
          }
        }
        const chosen = { ...options, inspectionSelector: root.selector };
        const typed = buildRustEvaluationInput(fixture.elements, chosen);
        expect(typed.inspectionSelector).toEqual(root.selector);
        for (const [receipt, baseline] of [
          [evaluateElementsReferencePayload(fixture.elements, chosen), tsBase],
          [await rust.evaluateInput(typed), rustBase],
        ] as const) {
          const { inspectionResult, ...unchanged } = receipt;
          expect(unchanged).toEqual(baseline);
          expect(inspectionResult).toMatchObject({ status: "ok", nodes: [
            { path: [], value: { kind: "number", value: 50 } },
            { path: [{ role: "geometryArgumentIndex", index: slots[0] }], value: { kind: "number", value: 0 } },
            { path: [{ role: "geometryArgumentIndex", index: slots[1] }], value: { kind: "number", value: 1 } },
          ] });
          const owner = readDslEvaluationResult(root, evaluationPayloadToResult(receipt));
          expect(owner).toEqual({ kind: "number", value: 50 });
          expect(readDslScalarInspectionRows(doc, root, inspectionResult, owner)).toMatchObject([
            { expression, value: { kind: "number", value: 50 } },
            { expression: "0", value: { kind: "number", value: 0 } },
            { expression: name === "across" ? "pick" : "1", value: { kind: "number", value: 1 } },
          ]);
        }
      }
    } finally { await rust.dispose(); }
  });
});

describe("#2153 S3 selected indexed geometry property", () => {
  it.each([[false, false], [true, false], [false, true], [true, true]] as const)(
    "observes only the canonical property and reached index subtree (group=%s, ordered=%s)", async (group, ordered) => {
    const body = [
      "line A = segment(start: (0, 0), end: (50, 0))",
      "line B = segment(start: (50, 0), end: (50, 30))",
      "const paths: path[] = [A, B]",
      "const seeds: point[] = [(1, 2), (3, 4)]",
      "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }",
      "const length: number = paths[0 + 1]#length",
      "const x: number = mapped[1]#x",
      ...(ordered ? ["const count: number = paths.length"] : []),
    ];
    const lines = ["nui 1", ...(group ? ["namespace Details {", ...body.map(text => `  ${text}`), "}"] : body)];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const tsBase = evaluateElementsReferencePayload(fixture.elements, options);
      const rustBase = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
      for (const [expr, values, tokens] of [
        ["paths[0 + 1]#length", [30, 1, 0, 1], ["paths", "[", "]", "length"]],
        ["mapped[1]#x", [13, 1], ["mapped", "[", "]", "x"]],
      ] as const) {
        const line = lines.findIndex(source => source.endsWith(expr));
        const offset = lines[line]!.lastIndexOf(expr);
        const query = (local: number) => queryDslEvaluationResult(doc, { line, character: offset + local });
        const target = query(0);
        if (expr.startsWith("mapped") && !ordered) {
          // The ordinary program did not materialize this map. Do not choose
          // another resolver or manufacture a selectable evaluated property.
          expect(target).toBeNull();
          continue;
        }
        if (!target?.selector) throw new Error(`missing property selection for ${expr}`);
        expect(target.selector.targetPath).toEqual([]);
        if (!group && expr.startsWith("paths")) {
          const version = doc.bindingVersions!.versionsById.get(target.owner.versionId)!;
          const root = version.initializer;
          const arg = root?.kind === "geometryProperty" ? root.geometryCollectionPropertyArgument : undefined;
          if (root?.kind !== "geometryProperty" || arg?.target?.kind !== "geometryCollectionIndex")
            throw new Error("missing actual ordered property carrier");
          const wrongOrder = arg.target.targetSourceOrder + 1;
          const changedInitializer = { ...root, targetSourceOrder: wrongOrder,
            geometryCollectionPropertyArgument: { ...arg, target: { ...arg.target,
              targetSourceOrder: wrongOrder, statementIndex: wrongOrder } } };
          const versionsById = new Map(doc.bindingVersions!.versionsById);
          versionsById.set(version.id, { ...version, initializer: changedInitializer });
          const changed = { ...doc, bindingVersions: { ...doc.bindingVersions!, versionsById } };
          expect(queryDslEvaluationResult(changed, { line, character: offset })).toBeNull();
        }
        for (const token of tokens) expect(query(expr.indexOf(token))?.selector).toEqual(target.selector);
        expect(query(expr.indexOf("#"))).toBeNull();
        const ordinal = query(expr.indexOf("[") + 1);
        expect(ordinal?.selector?.targetPath).toEqual(expr.includes("+")
          ? [{ role: "index" }, { role: "left" }] : [{ role: "index" }]);
        if (expr.includes("+")) expect(query(expr.indexOf("+"))?.selector?.targetPath).toEqual([{ role: "index" }]);
        const selectedOptions = { ...options, inspectionSelector: target.selector };
        const selectedInput = buildRustEvaluationInput(fixture.elements, selectedOptions);
        const rustSelected = await rust.evaluateInput(selectedInput);
        const driver = await import("../src/scalars/expressionEvaluator");
        const evaluate = driver.evaluateTypedExpressionWithGeometryDemands;
        const mappedDemand: string[] = [];
        const spy = expr.startsWith("mapped") ? vi.spyOn(driver, "evaluateTypedExpressionWithGeometryDemands")
          .mockImplementation((node, environment, service) => {
            if (node.kind !== "geometryProperty" || node.elementName !== "mapped" || !service ||
                !environment.lookupGeometryProperty) return evaluate(node, environment, service);
            const lookup = environment.lookupGeometryProperty;
            return evaluate(node, {
              ...environment,
              lookupGeometryProperty: reference => {
                mappedDemand.push("lookup");
                try { return lookup(reference); }
                catch (error) {
                  if (error instanceof driver.GeometryMaterializationDemand) {
                    const statementIndex = lines.findIndex(text => text.trimStart().startsWith("const mapped:"));
                    const mappedId = doc.statementMap!.statementIdByStatementIndex!.get(statementIndex);
                    expect(error.target.occurrence).toEqual({ sourceStatementId: mappedId, instancePath: [], mappedMemberIndex: 1 });
                    mappedDemand.push("demand");
                  }
                  throw error;
                }
              }
            }, demand => {
              mappedDemand.push("service");
              return service(demand);
            });
          }) : undefined;
        let tsSelected: ReturnType<typeof evaluateElementsReferencePayload>;
        try { tsSelected = evaluateElementsReferencePayload(fixture.elements, selectedOptions); }
        finally { spy?.mockRestore(); }
        if (spy) expect(mappedDemand).toEqual(["lookup", "demand", "service", "lookup"]);
        expect(rustSelected.inspectionResult).toEqual(tsSelected.inspectionResult);
        for (const [actual, baseline] of [[tsSelected, tsBase], [rustSelected, rustBase]] as const) {
          const { inspectionResult, ...ordinary } = actual;
          expect(ordinary).toEqual(baseline);
          const owner = readDslEvaluationResult(target, evaluationPayloadToResult(actual));
          expect(owner).toEqual({ kind: "number", value: values[0] });
          expect(readDslScalarInspectionRows(doc, target, inspectionResult, owner)?.map(row => row.value.value))
            .toEqual(values);
          const path = expr.includes("+")
            ? [[], [{ role: "index" }], [{ role: "index" }, { role: "left" }], [{ role: "index" }, { role: "right" }]]
            : [[], [{ role: "index" }]];
          expect(inspectionResult?.status === "ok" && inspectionResult.nodes.map(node => node.path)).toEqual(path);
        }
      }
    } finally { await rust.dispose(); }
  });
});

it.each([
  ["paths[index ?? 0]#length", ["paths[index ?? 0]#length", "index ?? 0"], [30, 1]],
  ["paths[match side { @first => 1 @second => 0 }]#length",
    ["paths[match side { @first => 1 @second => 0 }]#length", "match side { @first => 1 @second => 0 }", "1"], [30, 1, 1]],
] as const)("#2153 S3 retains actual borrowed control witnesses (%s)", async (expression, texts, values) => {
  const lines = [
    "nui 1",
    "line Short = segment(start: (0, 0), end: (1, 0))",
    "line Long = segment(start: (0, 0), end: (30, 0))",
    "const paths: path[] = [Short, Long]",
    "const count: number = paths.length",
    expression.includes("??") ? "const index: number? = 1" : "const side: choice(first, second) = @first",
    "const result: number = " + expression,
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const baselineInput = buildRustEvaluationInput(fixture.elements, options);
    const baseline = await rust.evaluateInput(baselineInput);
    const line = lines.length - 1;
    const target = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf("paths") });
    if (!target?.selector) throw new Error("missing indexed property selection");
    const selected = { ...options, inspectionSelector: target.selector };
    const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, selected));
    const reference = evaluateElementsReferencePayload(fixture.elements, selected);
    const { inspectionResult, ...ordinary } = native;
    expect(ordinary).toEqual(baseline);
    expect(inspectionResult).toEqual(reference.inspectionResult);
    for (const receipt of [native, reference]) {
      const witness = readDslEvaluationResult(target, evaluationPayloadToResult(receipt));
      expect(readDslScalarInspectionRows(doc, target, receipt.inspectionResult, witness)?.map(row => [
        row.expression, row.value.value,
      ])).toEqual(texts.map((text, i) => [text, values[i]]));
    }
  } finally { await rust.dispose(); }
});

it("#2153 keeps a nested geometry-property expression with no admitted scalar lowering out of Source inspection", () => {
  const lines = [
    "nui 1", "line Short = segment(start: (0, 0), end: (1, 0))",
    "line Long = segment(start: (0, 0), end: (30, 0))", "const paths: path[] = [Short, Long]",
    "const single: path[] = [Short]", "const count: number = paths.length",
    "const result: number = paths[single[0]#length]#length",
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const line = lines.length - 1;
  const id = doc.statementMap!.statementIdByStatementIndex!.get(line)!;
  const initializer = doc.bindingVersions!.versionsById.get(id)?.initializer;
  // This compiler's evaluator-ready initializer has no numeric property
  // carrier here. Do not lower it again or start a native inspection.
  expect(initializer).toMatchObject({ kind: "noneLiteral", type: null });
  for (const text of ["paths", "single", "length"]) {
    expect(queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(text) })).toBeNull();
  }
});

it("#2153 S2b retains the exact unqualified immutable other geometry operand", async () => {
  const lines = ["nui 1", "point P0 = coordinate(x: 0, y: 0)",
    "const P1: point = coordinate(x: 50, y: 0)", "const Other: point = coordinate(x: 50, y: 0)",
    "const points: point[] = [P0]", "const count: number = points.length",
    "const result: number = distance(points[0], P1)"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const line = lines.length - 1;
  const caret = { line, character: lines[line]!.indexOf("distance") };
  const selected = queryDslEvaluationResult(doc, caret);
  if (!selected?.selector) throw new Error("missing retained index plus immutable operand");
  expect(queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf("P1") })).toBeNull();
  const version = doc.bindingVersions!.versionsById.get(selected.owner.versionId)!;
  const initializer = version.initializer;
  if (initializer?.kind !== "call") throw new Error("missing immutable call");
  const operand = initializer.args[1];
  if (operand?.kind !== "geometryReference" || operand.target?.kind !== "geometryValue")
    throw new Error("missing actual immutable geometry carrier");
  const wrongId = doc.statementMap!.statementIdByStatementIndex!.get(3)!;
  const changedInitializer = { ...initializer, args: initializer.args.map((arg, i) => i === 1
    ? { ...operand, target: { ...operand.target!, statementId: wrongId, occurrence: { sourceStatementId: wrongId, instancePath: [] } } }
    : arg) };
  const versionsById = new Map(doc.bindingVersions!.versionsById);
  versionsById.set(version.id, { ...version, initializer: changedInitializer });
  const changed = { ...doc, bindingVersions: { ...doc.bindingVersions!, versionsById }, scalarProgram: {
    ...doc.scalarProgram!, statements: doc.scalarProgram!.statements.map(stmt => stmt.bindingId === version.bindingId
      ? { ...stmt, declaration: { ...stmt.declaration, initializer: changedInitializer } } : stmt),
  } };
  expect(queryDslEvaluationResult(changed, caret)).toBeNull();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const request = { ...options, inspectionSelector: selected.selector };
    const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, request));
    const reference = evaluateElementsReferencePayload(fixture.elements, request);
    expect(native.inspectionResult).toEqual(reference.inspectionResult);
    expect(native.inspectionResult).toMatchObject({ status: "ok", nodes: [
      { path: [], value: { kind: "number", value: 50 } },
      { path: [{ role: "geometryArgumentIndex", index: 0 }], value: { kind: "number", value: 0 } },
    ] });
  } finally { await rust.dispose(); }
});

describe("#2200 S0 exact ordinary geometry reference carriers", () => {
  const openRust = () => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    return createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  };
  const actualGeometry = async (source: string) => {
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const rust = openRust();
    try {
      const evaluations = [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))].map(payload => evaluationPayloadToResult(payload));
      for (const evaluation of evaluations) {
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.geometryValueErrors ?? []).toEqual([]);
      }
      return { fixture, evaluations };
    } finally { await rust.dispose(); }
  };

  it("connects each authored segment operand to its own point, not a same-value twin or shadow", async () => {
    const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
      "line Use = segment(start: P, end: (0, 0))", "line UseTwin = segment(start: Twin, end: (0, 0))",
      "namespace G {", "  point P = coordinate(x: 8, y: 9)", "  line Nested = segment(start: P, end: (0, 0))", "}"];
    const { fixture, evaluations } = await actualGeometry(lines.join("\n"));
    const doc = fixture.compiled!.doc;
    const analysis = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
    const ids = doc.statementMap!;
    const points = new Set<string>();
    for (const [row, ownerRow, token, x, y] of [[3, 1, "P", 4, 6], [4, 2, "Twin", 4, 6], [7, 6, "P", 8, 9]] as const) {
      const indexAt = (sourceRow: number) => doc.statements.findIndex(statement =>
        statement.documentRange.from === lines.slice(0, sourceRow).join("\n").length + 1);
      const index = indexAt(row), ownerIndex = indexAt(ownerRow);
      const consumerStatement = ids.statementIdByStatementIndex!.get(index)!;
      const pointStatement = ids.statementIdByStatementIndex!.get(ownerIndex)!;
      const consumer = ids.elementIdByStatementIndex.get(index)!;
      const point = ids.elementIdByStatementIndex.get(ownerIndex)!;
      expect(point).toBeTruthy();
      expect(consumer).not.toEqual(point);
      points.add(point);
      const sites = analysis?.rootGeometryReferencesByStatementId.get(consumerStatement)?.filter(site =>
        !site.runtimeOnly && site.parameterKey === "startPoint");
      expect(sites).toHaveLength(1);
      const reference = sites![0]!.reference;
      expect(reference).toMatchObject({ source: token, resolution: "resolved", target: {
        kind: "sourceGeometry", statementId: pointStatement, statementIndex: ownerIndex, stagePath: ["final"]
      } });
      const logical = doc.spans.sourceMap.statements.find(statement => statement.range.startLine === row + 1)!;
      const character = lines[row]!.indexOf("start: ") + "start: ".length;
      const from = lines.slice(0, row).join("\n").length + 1 + character;
      expect(logical.range.sourceRevision).toBe(doc.spans.sourceMap.sourceRevision);
      for (const span of [reference.span, reference.nameSpan!]) {
        expect(physicalSpanForLogicalRange(doc.spans.sourceMap, logical, span)?.segments)
          .toEqual([{ from, to: from + token.length }]);
      }
      expect(fixture.elements.find(element => element.id === consumer))
        .toMatchObject({ type: "line", startPoint: { mode: "reference", pointId: point } });
      // The carrier exists, but these existing narrow queries must not pretend it is a declaration or a scalar result.
      for (const caret of [character, character + token.length]) {
        expect(queryDslPointEvaluationResult(doc, { line: row, character: caret })).toBeNull();
        expect(queryDslEvaluationResult(doc, { line: row, character: caret })).toBeNull();
      }
      for (const evaluation of evaluations) {
        expect(evaluation.computedGeometry.get(point)).toMatchObject({ kind: "point", elementId: point, x, y });
        expect(evaluation.computedGeometry.get(consumer)).toMatchObject({
          kind: "line", elementId: consumer, start: { elementId: point, x, y }, end: { x: 0, y: 0 }
        });
      }
    }
    expect(points.size).toBe(3);
  });

  it("binds the specification's saved initializer uses to their source-position prefix", async () => {
    const source = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
const original: line = L
move L(from: (0, 0), to: (10, 0))
const shifted: line = L
reverse L()
const reversedStart: point = L#start
line original_preview = from(source: original)
line shifted_preview = from(source: shifted)`;
    const { fixture, evaluations } = await actualGeometry(source);
    const doc = fixture.compiled!.doc;
    const analysis = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
    const ids = doc.statementMap!;
    const index = (name: string) => doc.statements.findIndex(statement => statement.name === name);
    const statementId = (name: string) => ids.statementIdByStatementIndex!.get(index(name))!;
    const elementId = (name: string) => ids.elementIdByStatementIndex.get(index(name))!;
    const owner = elementId("L");
    const line = (start: number, end: number) => ({ kind: "line", start: { x: start, y: 0 }, end: { x: end, y: 0 } });
    for (const [name, token, stage, expected, pointKey] of [
      ["original", "L", "base", line(0, 100), undefined],
      ["shifted", "L", "$prefix:3", line(10, 110), undefined],
      ["reversedStart", "L#start", "$prefix:5", { kind: "point", x: 110, y: 0 }, "start"]
    ] as const) {
      const sid = statementId(name), occurrence = { sourceStatementId: sid, instancePath: [] };
      const sites = analysis?.rootGeometryReferencesByStatementId.get(sid)?.filter(site => !site.runtimeOnly);
      expect(sites).toHaveLength(1);
      expect(sites![0]!.reference).toMatchObject({ source: token, resolution: "resolved", target: {
        kind: "sourceGeometry", statementId: statementId("L"), stagePath: [stage], ...(pointKey ? { pointKey } : {})
      } });
      for (const evaluation of evaluations) {
        expect(evaluation.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence)))
          .toMatchObject({ occurrence, value: expected });
        const publication = stage === "base" ? evaluation.preMutationGeometry?.get(owner)
          : evaluation.transformationStageGeometry?.get(transformationStageKey(owner, undefined, [stage]));
        expect(publication).toMatchObject({ elementId: owner, ...(pointKey ? line(110, 10) : expected) });
        if (!pointKey) {
          const preview = elementId(name + "_preview");
          expect(preview).not.toEqual(owner);
          expect(doc.geometryInputTargetsByElementId?.get(preview)?.get("source")).toMatchObject({ kind: "geometryValue", occurrence });
          expect(evaluation.computedGeometry.get(preview)).toMatchObject({ elementId: preview, ...expected });
        }
        expect(evaluation.computedGeometry.get(owner)).toMatchObject({ elementId: owner, ...line(110, 10) });
      }
    }
  });
});

it.each([
  { max: -1, values: [] }, { max: 0, values: [12] }, { max: 1, values: [12, 13] }
])("#2468 D1 actual Module parity with max=$max and exact selection", async ({ max, values }) => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const line = "    const selected: number = i + 12";
    const f = fixtureFromSource([
      "nui 1", "const selected: number = 99", "module Mark() {", `  for i in range(min: 0, max: ${max}, step: 1) {`,
      line, "    point P = coordinate(x: selected, y: 0)", "  }", "}", "instance One = Mark()"
    ].join("\n"), true);
    const site = queryDslLocalRangeInspectionSite(f.compiled!.doc, { line: 4, character: line.indexOf("selected") });
    if (!site?.moduleInstanceId || site.selected.kind !== "const-name") throw new Error("missing exact Module selection");
    const selector = localLoopInspectionSelectorFor(site);
    const options = optionsFor(f);
    const baseline = await rust.evaluateInput(buildRustEvaluationInput(f.elements, options));
    const { localLoopInspectionResult, ...ordinary } = await rust.evaluateInput(buildRustEvaluationInput(f.elements,
      { ...options, localLoopInspectionSelector: selector }));
    expect(baseline).not.toHaveProperty("localLoopInspectionResult");
    expect(ordinary).toEqual(baseline);
    expect(localLoopInspectionResult).toEqual(evaluateElementsReferencePayload(f.elements,
      { ...options, localLoopInspectionSelector: selector }).localLoopInspectionResult);
    if (values.length === 0) {
      // Unlike collection loops, an ascending numeric range cannot be empty.
      // Reversed bounds keep the ordinary diagnostic and publish no receipt.
      expect(baseline.errors).not.toHaveLength(0);
      expect(localLoopInspectionResult).toBeUndefined();
      return;
    }
    expect(baseline.errors).toEqual([]);
    expect(localLoopInspectionResult).toMatchObject({ selector, status: "complete", failed: false, unreached: false,
      rows: values.map((value, ordinal) => ({ ordinal, binder: ordinal, route: "ordered", terminal: "committed",
        value: { kind: "number", value } }))
    });
    expect(evaluationPayloadToResult({ ...ordinary, localLoopInspectionResult }).localLoopInspectionResult)
      .toEqual(localLoopInspectionResult);
    for (const forged of [
      { ...selector, moduleInstanceId: "wrong-instance" },
      { ...selector, ownerStatementId: "wrong-owner" },
      { ...selector, selected: { ...site.selected, statementId: "wrong-version" } }
    ]) {
      const native = await rust.evaluateInput(buildRustEvaluationInput(f.elements,
        { ...options, localLoopInspectionSelector: forged }));
      expect(native).not.toHaveProperty("localLoopInspectionResult");
      expect(evaluateElementsReferencePayload(f.elements, { ...options, localLoopInspectionSelector: forged }))
        .not.toHaveProperty("localLoopInspectionResult");
    }
  } finally { await rust.dispose(); }
});

it.each([[false, false], [false, true], [true, false], [true, true]] as const)(
  "#2168 measures the existing authored record backing before query admission (group=%s carry=%s)",
  async (group, carry) => {
    const declarations = ["nui 1", "record Size(value: number)", "record Pair(size: Size)",
      'record Config(amount: number = 12, flag: boolean = false, label: string = "") {',
      "  const doubled: number = self.amount * 2", "}",
      "record Other(amount: number)"];
    const body = [
      "const nested: Pair = Pair(size: Size(value: 40 + 2))",
      "const nestedAlias: Pair = nested",
      "const inner: Size = Size(value: 42)",
      "const heldInner: Size = inner",
      "const nestedForward: Pair = Pair(size: heldInner)",
      "const base: Config = Config()",
      "const alias: Config = base",
      "const aliasAgain: Config = alias",
      "const override: Config = Config(amount: 15)",
      "const zero: Config = Config(amount: 0)", "const zeroAlias: Config = zero",
      "const conditional: Config = if (true) { Config(amount: 7) } else { Config(amount: 17) }",
      "const alternate: Config = if (false) { Config(amount: 7) } else { Config(amount: 17) }",
      "const choiceOf: choice(left, right) = @right",
      "const otherChoice: choice(left, right) = @left",
      "const matched: Config = match choiceOf { @left => Config(amount: 8) @right => Config(amount: 18) }",
      "const otherMatch: Config = match otherChoice { @left => Config(amount: 8) @right => Config(amount: 18) }",
      "const other: Other = Other(amount: 12)",
      "const direct: number = other.amount",
      "const nestedRead: number = nested.size.value",
      "const aliasRead: number = nestedAlias.size.value",
      "const aliasPlus: number = nestedAlias.size.value + 1",
      "const innerAliasRead: number = nestedForward.size.value",
      "const defaultRead: number = aliasAgain.amount",
      "const computedRead: number = aliasAgain.doubled",
      "const flagRead: boolean = aliasAgain.flag",
      "const stringRead: string = aliasAgain.label",
      "const overrideRead: number = override.doubled",
      "const zeroRead: number = zeroAlias.amount",
      "const ifRead: number = conditional.amount",
      "const ifOtherRead: number = alternate.amount",
      "const matchRead: number = matched.amount",
      "const matchOtherRead: number = otherMatch.amount"
    ];
    const lines = [...declarations, ...(carry ? [
      "for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"
    ] : []), ...(group ? ["namespace Nested {", ...body.map(line => `  ${line}`), "}"] : body)];
    const source = lines.join("\r\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const opts = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, opts);
    expect(opts.bindingVersions?.requiresExecutionOrdering).toBe(true);
    expect(wire.bindingVersions).toBeDefined();
    expect(wire.scalarProgram).toBeUndefined();
    const lookup = (name: string) => {
      const statementIndex = doc.statements.findIndex(entry => entry.name === name);
      const id = doc.statementMap!.statementIdByStatementIndex!.get(statementIndex);
      if (!id) throw new Error("no exact declaration " + name);
      return { statementIndex, id };
    };
    const id = (name: string) => lookup(name).id;
    const field = (type: string, fieldIndex: number) => ({ recordStatementId: id(type), fieldIndex });
    const analysis = doc.bindingAnalysis!;
    const publisher = doc.bindingVersions!;
    const semantic = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)!;
    const expected = [
      ["direct", "other.amount", "other", [field("Other", 0)], 12],
      ["nestedRead", "nested.size.value", "nested", [field("Pair", 0), field("Size", 0)], 42],
      ["aliasRead", "nestedAlias.size.value", "nested", [field("Pair", 0), field("Size", 0)], 42],
      ["aliasPlus", "nestedAlias.size.value", "nested", [field("Pair", 0), field("Size", 0)], 42, 43],
      ["innerAliasRead", "nestedForward.size.value", "nestedForward", [field("Pair", 0), field("Size", 0)], 42],
      ["defaultRead", "aliasAgain.amount", "base", [field("Config", 0)], 12],
      ["computedRead", "aliasAgain.doubled", "base", [field("Config", 3)], 24],
      ["flagRead", "aliasAgain.flag", "base", [field("Config", 1)], false],
      ["stringRead", "aliasAgain.label", "base", [field("Config", 2)], ""],
      ["overrideRead", "override.doubled", "override", [field("Config", 3)], 30],
      ["zeroRead", "zeroAlias.amount", "zero", [field("Config", 0)], 0],
      ["ifRead", "conditional.amount", "conditional", [field("Config", 0)], 7],
      ["ifOtherRead", "alternate.amount", "alternate", [field("Config", 0)], 17],
      ["matchRead", "matched.amount", "matched", [field("Config", 0)], 18],
      ["matchOtherRead", "otherMatch.amount", "otherMatch", [field("Config", 0)], 8]
    ] as const;
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const tsBaseline = evaluateElementsReferencePayload(fixture.elements, opts);
      const rustBaseline = await rust.evaluateInput(wire);
      for (const [name, spelling, backingName, fields, value, ownerValue = value] of expected) {
        const owner = lookup(name), backing = lookup(backingName);
        const ownerBinding = analysis.catalog.bindings.find(binding => binding.name === name && binding.statementIndex === owner.statementIndex)!;
        const backingId = recordScalarBindingIdForPath(backing.id, fields);
        const slot = analysis.catalog.bindingsById.get(backingId);
        expect(slot, name).toMatchObject({ statementIndex: backing.statementIndex, kind: "typed", resolutionMode: "preResolvedOnly" });
        const ownerVersionId = publisher.versionIdsByBindingId.get(ownerBinding.id)?.[0];
        const ownerVersion = ownerVersionId && publisher.versionsById.get(ownerVersionId);
        const root = ownerVersion && ownerVersion.initializer;
        const read = root?.kind === "binary" ? root.left : root;
        if (!ownerVersion || !root || read?.kind !== "reference") throw new Error("missing actual read " + name);
        expect(read, name).toMatchObject({ name: spelling, bindingId: backingId, type: { kind: typeof value } });
        const fieldVersion = publisher.versionsById.get(slot!.declarationVersionId!)!;
        expect(publisher.versionIdsByBindingId.get(backingId)).toEqual([fieldVersion.id]);
        const property = semantic.rootScalarExpressionsByStatementId.get(owner.id)?.expression.geometryProperties
          .filter(candidate => candidate.span.start === read.span.start && candidate.span.end === read.span.end);
        expect(property, name).toHaveLength(1);
        expect(property![0]).toMatchObject({ resolution: "resolved", target: {
          kind: "recordField", field: fields.at(-1), fieldName: spelling.split(".").at(-1),
          record: { kind: "recordValue", typeIdentity: fields[0].recordStatementId }
        } });
        const matching = analysis.graph.edgesByFromBindingId.get(ownerBinding.id)?.filter(edge =>
          edge.toBindingId === backingId && edge.reference.span?.start === read.span.start && edge.reference.span?.end === read.span.end);
        expect(matching, name).toHaveLength(1);
        const line = lines.findIndex(text => text.includes(`const ${name}:`));
        const logical = doc.spans.sourceMap.statements.find(statement => statement.range.startLine === line + 1)!;
        const segment = physicalSpanForLogicalRange(doc.spans.sourceMap, logical, read.span)?.segments[0];
        expect(segment && doc.spans.sourceMap.source.slice(segment.from, segment.to)).toBe(spelling);
        const at = lines[line]!.lastIndexOf(spelling.split(".").at(-1)!);
        const queried = queryDslEvaluationResult(doc, { line, character: at });
        expect(queried?.expression, name).toBe(spelling);
        if (!queried?.selector) throw new Error("missing production selection " + name);
        if (root === read) expect(queried.reference?.bindingId).toBe(backingId);
        const segmentName = spelling.split(".").at(-1)!;
        expect(doc.spans.sourceMap.source.slice(queried.token.from, queried.token.to)).toBe(segmentName);
        expect(queryDslEvaluationResult(doc, { line, character: at + segmentName.length })?.selector).toEqual(queried.selector);
        if (spelling.split(".").length > 2) {
          expect(queryDslEvaluationResult(doc, { line, character: lines[line]!.lastIndexOf(".size.") + 2 })).toBeNull();
        }
        const selector: ScalarInspectionSelector = {
          mode: "ordered", bindingId: ownerBinding.id, versionId: ownerVersion.id, statementId: ownerVersion.id,
          sourceOrder: ownerVersion.sourceOrder, rootSpan: root.span, targetSpan: read.span,
          targetPath: root === read ? [] : [{ role: "left" }]
        };
        expect(queried.selector, name).toEqual(selector);
        const selected = { ...opts, inspectionSelector: queried.selector };
        for (const [result, baseline] of [
          [evaluateElementsReferencePayload(fixture.elements, selected), tsBaseline],
          [await rust.evaluate(fixture.elements, selected), rustBaseline]
        ] as const) {
          const { inspectionResult, ...unchanged } = result;
          expect(unchanged, name).toEqual(baseline);
          expect(result.errors, name).toEqual([]);
          for (const [bindingId, version, published] of [[ownerBinding.id, ownerVersion, ownerValue], [backingId, fieldVersion, value]] as const) {
            expect(result.computedScalarBindings).toContainEqual(expect.objectContaining({
              bindingId, evaluation: { status: "ok", type: { kind: typeof published }, value: { kind: typeof published, value: published } }
            }));
            expect(result.computedScalarBindingVersions).toContainEqual(expect.objectContaining({
              bindingId, versionId: version.id, statementId: version.id, status: "executed"
            }));
          }
          expect(inspectionResult, name).toMatchObject({
            selector, status: "ok", ownerRoot: { kind: typeof ownerValue, value: ownerValue },
            nodes: [{ path: [], span: read.span, value: { kind: typeof value, value } }]
          });
          const state = evaluationPayloadToResult(result);
          const current = readDslEvaluationResult(queried, state);
          expect(current).toEqual({ kind: typeof ownerValue, value: ownerValue });
          expect(readDslScalarInspectionRows(doc, queried, inspectionResult, current!)).toEqual([
            { expression: spelling, value: { kind: typeof value, value } }
          ]);
          if (root === read) {
            const withoutValue = new Map(state.computedScalarBindings);
            withoutValue.delete(backingId);
            expect(readDslEvaluationResult(queried, { ...state, computedScalarBindings: withoutValue })).toBeNull();
            const withoutVersion = new Map(state.computedScalarBindingVersions);
            withoutVersion.delete(fieldVersion.id);
            expect(readDslEvaluationResult(queried, { ...state, computedScalarBindingVersions: withoutVersion })).toBeNull();
            if (!group && !carry && name === "defaultRead") {
              // other.amount has the same value but a different nominal field/producer.
              const equalOther = recordScalarBindingIdForPath(id("other"), [field("Other", 0)]);
              const otherVersion = publisher.versionIdsByBindingId.get(equalOther)?.[0];
              const otherHistory = otherVersion && state.computedScalarBindingVersions?.get(otherVersion);
              expect(otherHistory).toMatchObject({ bindingId: equalOther, status: "executed" });
              if (!otherHistory) throw new Error("missing same-value history control");
              const wrongVersion = new Map(state.computedScalarBindingVersions).set(fieldVersion.id, otherHistory);
              expect(readDslEvaluationResult(queried, { ...state, computedScalarBindingVersions: wrongVersion })).toBeNull();
              const wrongPublication = new Map(state.computedScalarBindings).set(backingId, {
                status: "ok", type: { kind: "number" }, value: { kind: "number", value: 99 }
              });
              expect(readDslEvaluationResult(queried, { ...state, computedScalarBindings: wrongPublication })).toBeNull();
              expect(inspectionResult?.status).toBe("ok");
              if (inspectionResult?.status !== "ok") throw new Error("missing capture");
              expect(readDslScalarInspectionRows(doc, queried, {
                ...inspectionResult, selector: { ...selector, bindingId: equalOther }
              }, current!)).toBeNull();
            }
          }
        }
      }
    } finally {
      await rust.dispose();
    }
  }, 90_000
);

it("#2168 preserves the independent existing ordinary primitive observer", async () => {
  const text = "const primitive: number = 5 + 7";
  const f = fixtureFromSource(["nui 1", text].join("\n"), true);
  const doc = f.compiled!.doc;
  expect(f.compiled!.diagnostics).toEqual([]);
  const opts = optionsFor(f);
  expect(Boolean(opts.bindingVersions?.requiresExecutionOrdering)).toBe(false);
  const query = queryDslEvaluationResult(doc, { line: 1, character: text.indexOf("+") })!;
  expect(query?.selector).toMatchObject({ mode: "ordinary" });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const withSelector = { ...opts, inspectionSelector: query.selector };
    const ts = evaluateElementsReferencePayload(f.elements, opts);
    const native = await rust.evaluate(f.elements, opts);
    for (const [payload, baseline] of [
      [evaluateElementsReferencePayload(f.elements, withSelector), ts],
      [await rust.evaluate(f.elements, withSelector), native]
    ] as const) {
      const { inspectionResult, ...normal } = payload;
      expect(normal).toEqual(baseline);
      expect(payload.errors).toEqual([]);
      expect(inspectionResult).toMatchObject({ selector: query.selector, status: "ok", ownerRoot: { kind: "number", value: 12 } });
      const owner = readDslEvaluationResult(query, evaluationPayloadToResult(payload));
      expect(owner).toEqual({ kind: "number", value: 12 });
      expect(readDslScalarInspectionRows(doc, query, inspectionResult, owner!)?.map(row => row.value.value)).toEqual([12, 5, 7]);
    }
  } finally {
    await rust.dispose();
  }
});

it("#2468 D2 returns exact committed rows for both Module instances in one native request", async () => {
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"),
    import("../src/scalars/localLoopInspectionPayload")
  ]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  try {
    const fixture = fixtureFromSource([
      "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
      "    const selected: number = i + tag * 10 + 12", "    point P = coordinate(x: selected, y: tag)",
      "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
    ].join("\n"), true);
    const owners = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc, {line:3,character:12});
    expect(owners).toHaveLength(2);
    const selector = parseModuleLoopInspectionBatchSelector({
      kind:"module-instances", instances:owners?.map(localLoopInspectionSelectorFor)
    });
    if (!selector) throw new Error("missing exact compiler Module batch");
    const original = optionsFor(fixture);
    const options = {...original, moduleLoopInspectionBatchSelector:selector};
    const ordinary = await rust.evaluate(fixture.elements, original);
    expect(ordinary.errors).toEqual([]);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(input.inspectionSelector).toEqual({mode:"moduleLoopBatch",selector});
    const native = await rust.evaluateInput(input);
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    const {moduleLoopInspectionBatchResult: result, ...geometry} = native;
    expect(geometry).toEqual(ordinary);
    expect(result).toBeDefined();
    expect(result).toEqual(reference.moduleLoopInspectionBatchResult);
    expect(evaluationPayloadToResult(native).moduleLoopInspectionBatchResult).toEqual(result);
    expect(result?.results.map(owner=>owner.rows.map(row=>[row.ordinal,row.binder,row.terminal,row.value.value])))
      .toEqual([[[0,0,"committed",12],[1,1,"committed",13]],[[0,0,"committed",22],[1,1,"committed",23]]]);
    const [first, second] = selector.instances;
    for (const instances of [[second!, first!], [first!, {...second!, scopeId:"for:forged"}]]) {
      const invalid = await rust.evaluateInput({...input, inspectionSelector:{mode:"moduleLoopBatch",selector:{...selector,instances}}});
      expect(invalid).not.toHaveProperty("moduleLoopInspectionBatchResult");
      expect(invalid).toEqual(ordinary);
    }
  } finally { rust.dispose(); }
});

it("#2468 D2 shares the 1000-row cap across real instance terminals", async () => {
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"),
    import("../src/scalars/localLoopInspectionPayload")
  ]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  try {
    const fixture = fixtureFromSource([
      "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 500, step: 1) {",
      "    const selected: number = i + tag * 1000 + 12", "    point P = coordinate(x: selected, y: tag)",
      "  }", "}", "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
    ].join("\n"), true);
    const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:3,character:12});
    const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
    if (!batch) throw new Error("missing exact compiler Module batch");
    const options = {...optionsFor(fixture),moduleLoopInspectionBatchSelector:batch};
    const native = (await rust.evaluate(fixture.elements,options)).moduleLoopInspectionBatchResult;
    const ref = evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult;
    expect(native).toEqual(ref);
    expect(native?.status).toBe("truncated");
    expect(native?.results.map(owner=>owner.rows.length)).toEqual([501,499]);
    expect(native?.results[1]?.rows.at(-1)).toMatchObject({ordinal:498,value:{kind:"number",value:1510}});
  } finally { rust.dispose(); }
});

it.each([
  {type:"boolean", expression:"i > tag", use:["    if (selected) {","      point P = coordinate(x: i, y: tag)","    }"],
    expected:[[false,true],[false,false]]},
  {type:"string", expression:'"same"', use:["    text P = label(text: selected, anchor: none, size: 3)"],
    expected:[["same","same"],["same","same"]]}
])("#2468 D2 preserves exact required $type values in each live Module instance", async ({type,expression,use,expected}) => {
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"),
    import("../src/scalars/localLoopInspectionPayload")
  ]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  try {
    const fixture = fixtureFromSource([
      "nui 1", "module Sample(tag: number) {", "  for i in range(min: 0, max: 1, step: 1) {",
      `    const selected: ${type} = ${expression}`, ...use, "  }", "}",
      "instance First = Sample(tag: 0)", "instance Second = Sample(tag: 1)"
    ].join("\n"), true);
    const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:3,character:12});
    const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
    if (!batch) throw new Error("missing compiler Module batch");
    const options = {...optionsFor(fixture), moduleLoopInspectionBatchSelector:batch};
    const native = (await rust.evaluate(fixture.elements,options)).moduleLoopInspectionBatchResult;
    expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult);
    expect(native?.results.map(owner=>owner.rows.map(row=>row.value.value))).toEqual(expected);
    expect(native?.results.every(owner=>owner.rows.every(row=>row.value.kind===type && row.terminal==="committed"))).toBe(true);
  } finally { rust.dispose(); }
});

it("#2468 D2 reads the Module range binder, not the ordinal, at each exact committed owner", async () => {
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"),
    import("../src/scalars/localLoopInspectionPayload")
  ]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    const fixture = fixtureFromSource([
      "nui 1","module Sample(tag: number) {","  for i in range(min: 5, max: 6, step: 1) {",
      "    point P = coordinate(x: i, y: tag)","  }","}",
      "instance First = Sample(tag: 0)","instance Second = Sample(tag: 1)"
    ].join("\n"), true);
    const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:2,character:6});
    expect(sites?.map(site=>site.expression)).toEqual(["i","i"]);
    const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
    if (!batch) throw new Error("missing exact compiler binder batch");
    const options = {...optionsFor(fixture),moduleLoopInspectionBatchSelector:batch};
    const input = buildRustEvaluationInput(fixture.elements,options);
    const native = (await rust.evaluateInput(input)).moduleLoopInspectionBatchResult;
    expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult);
    expect(native?.results.map(result=>result.rows.map(row=>[row.ordinal,row.binder,row.value.value])))
      .toEqual([[[0,5,5],[1,6,6]],[[0,5,5],[1,6,6]]]);
    const [first,second] = batch.instances;
    const corrupted = await rust.evaluateInput({...input,inspectionSelector:{mode:"moduleLoopBatch",selector:{...batch,
      instances:[{...first!,selected:{kind:"binder",sourceOrder:0}},second!]
    }}});
    expect(corrupted).not.toHaveProperty("moduleLoopInspectionBatchResult");
  } finally { rust.dispose(); }
});

it("#2468 D2 retains unequal valid counts and does not treat invalid bounds as an empty terminal", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"), import("../src/scalars/localLoopInspectionPayload")
  ]);
  try {
    for (const ends of [[0,1],[1,0],[-1,1],[1,-1],[-1,-1]]) {
      const fixture = fixtureFromSource([
        "nui 1","module Sample(last: number) {","  for i in range(min: 0, max: last, step: 1) {",
        "    const selected: number = i + 12","    point P = coordinate(x: selected,y:0)","  }","}",
        `instance First = Sample(last: ${ends[0]})`,`instance Second = Sample(last: ${ends[1]})`
      ].join("\n"),true);
      const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:3,character:12});
      const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
      if (!batch) throw new Error("missing exact compiler Module batch");
      const options = {...optionsFor(fixture),moduleLoopInspectionBatchSelector:batch};
      const nativePayload = await rust.evaluate(fixture.elements,options);
      const native = nativePayload.moduleLoopInspectionBatchResult;
      expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult);
      if (ends.some(end=>end<0)) {
        // A numeric range with reversed bounds failed before a terminal.
        expect(nativePayload.errors).not.toHaveLength(0);
        expect(native).toBeUndefined();
      } else {
        expect(native).toMatchObject({status:"complete", failed:false, unreached:false});
        expect(native?.results.map(owner=>owner.rows.map(row=>row.value.value))).toEqual(ends.map(end=>end===0?[12]:[12,13]));
      }
    }
  } finally { rust.dispose(); }
});

it.each([false,true])("#2468 D2/D4 direct/generated contiguous terminal segments (generated first=%s)", async generatedFirst => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"), import("../src/scalars/localLoopInspectionPayload")
  ]);
  try {
    const direct=["instance First = Sample(tag: 0)"];
    const generated=["for j in range(min: 1, max: 2, step: 1) {","  instance Generated = Sample(tag: j)","}"];
    const fixture = fixtureFromSource([
      "nui 1","module Sample(tag: number) {","  for i in range(min: 0, max: 1, step: 1) {",
      "    const selected: number = i + tag * 10 + 12","    point P = coordinate(x: selected, y: tag)","  }","}",
      ...(generatedFirst ? [...generated,...direct] : [...direct,...generated])
    ].join("\n"),true);
    const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:3,character:12});
    expect(sites?.map(site=>!!site.ancestor)).toEqual(generatedFirst ? [true,false] : [false,true]);
    const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
    if (!batch) throw new Error("missing exact direct/generated batch");
    const options = {...optionsFor(fixture),moduleLoopInspectionBatchSelector:batch};
    const native = (await rust.evaluate(fixture.elements,options)).moduleLoopInspectionBatchResult;
    expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult);
    expect(native?.status).toBe("complete");
    expect(native?.results.flatMap(owner=>owner.rows.map(row=>row.value.value)))
      .toEqual(generatedFirst?[22,23,32,33,12,13]:[12,13,22,23,32,33]);
    const descendant = native?.results.find(owner=>owner.selector.ancestor);
    expect(descendant?.rows.map(row=>row.path?.map(step=>step.ordinal))).toEqual([[0,0],[0,1],[1,0],[1,1]]);
    const forged = parseModuleLoopInspectionBatchSelector({...batch,instances:batch.instances.map(site=>
      site.ancestor ? {...site,ancestor:{ownerId:"wrong-outer"}} : site)});
    if (!forged) throw new Error("the structural validator must leave the exact owner check to the evaluator");
    const invalidOptions = {...options,moduleLoopInspectionBatchSelector:forged};
    const rejected = await rust.evaluate(fixture.elements,invalidOptions);
    expect(rejected).not.toHaveProperty("moduleLoopInspectionBatchResult");
    expect(evaluateElementsReferencePayload(fixture.elements,invalidOptions)).not.toHaveProperty("moduleLoopInspectionBatchResult");
  } finally { rust.dispose(); }
});

it("#2468 D2/D4 applies the same row allowance before capturing a generated segment", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath:binary});
  const [{queryDslLocalModuleRangeConstInstances}, {parseModuleLoopInspectionBatchSelector}] = await Promise.all([
    import("@nuinuicad/nui-language"), import("../src/scalars/localLoopInspectionPayload")
  ]);
  try {
    const fixture = fixtureFromSource([
      "nui 1","module Sample(last: number, tag: number) {","  for i in range(min: 0, max: last, step: 1) {",
      "    const selected: number = i + tag * 1000 + 12","    point P = coordinate(x: selected,y:tag)","  }","}",
      "instance First = Sample(last: 500, tag: 0)","for j in range(min: 1, max: 2, step: 1) {",
      "  instance Generated = Sample(last: 249, tag: j)","}"
    ].join("\n"),true);
    const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc,{line:3,character:12});
    const batch = parseModuleLoopInspectionBatchSelector({kind:"module-instances",instances:sites?.map(localLoopInspectionSelectorFor)});
    if (!batch) throw new Error("missing exact mixed batch");
    const options = {...optionsFor(fixture),moduleLoopInspectionBatchSelector:batch};
    const native = (await rust.evaluate(fixture.elements,options)).moduleLoopInspectionBatchResult;
    expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements,options).moduleLoopInspectionBatchResult);
    expect(native?.status).toBe("truncated");
    expect(native?.results.map(owner=>owner.rows.length)).toEqual([501,499]);
    expect(native?.results[1]?.rows.at(-1)).toMatchObject({path:[{ordinal:1,binder:2},{ordinal:248,binder:248}],
      value:{kind:"number",value:2260}});
  } finally { rust.dispose(); }
});

it.each(["before", "after", "equal", "cap", "missing"] as const)(
  "#2468 grouped generated siblings have exact persistent/native prefix and terminal proof (%s)", async mode => {
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    const [{queryDslLocalModuleRangeConstInstances}, wireProof] = await Promise.all([
      import("@nuinuicad/nui-language"), import("../src/scalars/localLoopInspectionPayload")
    ]);
    try {
      const direct = [`instance A = Sample(last: ${mode === "cap" ? 499 : 1}, tag: 0)`];
      const gen = ["for j in range(min: 1, max: 2, step: 1) {",
        `  instance B = Sample(last: ${mode === "cap" ? 124 : mode === "missing" ? -1 : 1}, tag: j)`,
        `  instance C = Sample(last: ${mode === "cap" ? 125 : 1}, tag: ${mode === "equal" ? "j" : "j + 10"})`, "}"];
      const fixture = fixtureFromSource([
        "nui 1", "module Sample(last: number, tag: number) {", "  for i in range(min: 0, max: last, step: 1) {",
        `    const selected: number = i + tag * ${mode === "cap" ? 1000 : 10} + 12`,
        "    point P = coordinate(x: selected, y: tag)", "  }", "}",
        ...(mode === "after" ? [...gen, ...direct] : [...direct, ...gen])
      ].join("\n"), true);
      const sites = queryDslLocalModuleRangeConstInstances(fixture.compiled!.doc, {line: 3, character: 12});
      expect(sites).toHaveLength(3);
      const selector = wireProof.parseModuleLoopInspectionBatchSelector({
        kind:"module-instances", instances:sites?.map(localLoopInspectionSelectorFor)
      });
      if (!selector) throw new Error("missing the exact local batch selector");
      const options = {...optionsFor(fixture), moduleLoopInspectionBatchSelector:selector};
      const nativePayload = await rust.evaluate(fixture.elements, options);
      const native = nativePayload.moduleLoopInspectionBatchResult;
      expect(native).toEqual(evaluateElementsReferencePayload(fixture.elements, options).moduleLoopInspectionBatchResult);
      if (mode === "missing") {
        expect(native).toBeUndefined();
        expect(nativePayload.errors).not.toHaveLength(0);
        return;
      }
      expect(native?.status).toBe(mode === "cap" ? "truncated" : "complete");
      const parsed = wireProof.parseModuleLoopInspectionBatchResult(native);
      if (!parsed) throw new Error("missing validated sibling batch result");
      expect(parsed.siblingGroup).toMatchObject({
        outerId: selector.instances[1]!.ancestor!.ownerId,
        outerCount: 2,
        firstTruncated: mode === "cap" ? {outerOrdinal: 1, site: 1} : null
      });
      expect(parsed.siblingGroup?.terminals).toEqual(mode === "cap"
        ? [{attempted:500,retained:500}, {attempted:250,retained:250}, {attempted:252,retained:250}]
        : [{attempted:2,retained:2}, {attempted:4,retained:4}, {attempted:4,retained:4}]);
      expect(parsed.siblingGroup?.perOuter).toEqual(mode === "cap"
        ? [[125,125,126,126],[125,125,126,124]] : [[2,2,2,2],[2,2,2,2]]);
      const ordered = wireProof.orderedModuleLoopBatchRows(parsed);
      const numbers = ordered.map(entry => entry.row.value.value);
      if (mode === "cap") {
        expect(numbers).toEqual([
          ...Array.from({length:500}, (_,i) => 12 + i),
          ...Array.from({length:125}, (_,i) => 1012 + i),
          ...Array.from({length:126}, (_,i) => 11012 + i),
          ...Array.from({length:125}, (_,i) => 2012 + i),
          ...Array.from({length:124}, (_,i) => 12012 + i)
        ]);
        const forged = {...parsed, siblingGroup:{...parsed.siblingGroup, firstTruncated:{outerOrdinal: 0, site: 1}}};
        expect(wireProof.parseModuleLoopInspectionBatchResult(forged)).toBeUndefined();
      } else {
        expect(numbers).toEqual(mode === "after" ? [22,23,122,123,32,33,132,133,12,13]
          : mode === "equal" ? [12,13,22,23,22,23,32,33,32,33] : [12,13,22,23,122,123,32,33,132,133]);
        expect(wireProof.parseModuleLoopInspectionBatchResult({...parsed, siblingGroup: undefined})).toBeUndefined();
        if (mode === "before") {
          const forged = { ...selector, instances: selector.instances.map((site, index) => index === 2
            ? {...site, ancestor: { ownerId: "wrong-outer" }} : site) };
          const wire = buildRustEvaluationInput(fixture.elements, options);
          expect((await rust.evaluateInput({ ...wire, inspectionSelector: {mode:"moduleLoopBatch", selector:forged} }))
            .moduleLoopInspectionBatchResult).toBeUndefined();
          for (const childIndex of [0, 1, 2]) {
            const missingLast = structuredClone(parsed);
            const child = missingLast.results[childIndex]!;
            Object.assign(child, { rows: child.rows.slice(0, -1) });
            expect(wireProof.parseModuleLoopInspectionBatchResult(missingLast)).toBeUndefined();
          }
          const missingSibling = structuredClone(parsed);
          Object.assign(missingSibling.results[2]!, { rows: [] });
          expect(wireProof.parseModuleLoopInspectionBatchResult(missingSibling)).toBeUndefined();
          const wrongCount = structuredClone(parsed);
          Object.assign(wrongCount.siblingGroup!, { outerCount: 3 });
          expect(wireProof.parseModuleLoopInspectionBatchResult(wrongCount)).toBeUndefined();
          const shorterProof = structuredClone(parsed);
          Object.assign(shorterProof.results[2]!, { rows: shorterProof.results[2]!.rows.slice(0, -1) });
          Object.assign(shorterProof.siblingGroup!.terminals[2], { attempted: 3, retained: 3 });
          Object.assign(shorterProof.siblingGroup!.perOuter[1]!, { 2: 1, 3: 1 });
          expect(wireProof.parseModuleLoopInspectionBatchResult(shorterProof)).toBeUndefined();
          const redistributed = structuredClone(parsed);
          const c = redistributed.results[2]!.rows;
          Object.assign(c[1]!.path![0]!, { ordinal: 1, binder: 2 });
          for (const [index, row] of c.slice(1).entries()) Object.assign(row.path![1]!, { ordinal: index });
          expect(wireProof.parseModuleLoopInspectionBatchResult(redistributed)).toBeUndefined();
          const wrongValues = structuredClone(parsed);
          const sibling = wrongValues.results[2]!.rows[0]!;
          Object.assign(sibling.path![0]!, { binder: 77 });
          expect(wireProof.parseModuleLoopInspectionBatchResult(wrongValues)).toBeUndefined();
        }
      }
    } finally { rust.dispose(); }
  }, 60_000);

describe("#2159 S0 canonical generated and escaped-carry owners", () => {
  const orderControl = ["for tick in range(min: 0, max: 0, step: 1) carry clock: number = 0 {",
    "  next clock = clock + 1", "}"];
  const lineRead = (min: number, max: number, step: number) => [
    "nui 1", `for i in range(min: ${min}, max: ${max}, step: ${step}) {`,
    "  line H = segment(start: (0, i * 10), end: (10 + 10 * i, i * 10))", "}",
    "const first: number = H[0]#length", "const second: number = H[1]#length",
    "const expressionIndex: number = H[0 + 1]#length",
    "const ordinal: number = 1", "const dynamic: number = H[ordinal]#length"];
  it("#2159 S1 reads the generated property and its existing scalar index in both producers", async () => {
    const lines = lineRead(2, 4, 2);
    const fixture = fixtureFromSource(lines.join("\r\n"), true);
    const compiled = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(wire.bindingVersions).toBeDefined();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baselines = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)];
      const line = lines.findIndex(text => text.startsWith("const expressionIndex:"));
      const text = lines[line]!;
      const root = queryDslEvaluationResult(compiled, { line, character: text.indexOf("[") });
      const child = queryDslEvaluationResult(compiled, { line, character: text.indexOf("+") });
      expect(root?.selector).toMatchObject({ mode: "ordered", targetPath: [] });
      expect(child?.selector).toMatchObject({ mode: "ordered", targetPath: [{ role: "index" }] });
      for (const [selection, expected] of [[root, 50], [child, 1]] as const) {
        if (!selection?.selector) throw new Error("missing generated selection proof");
        const inspectionSelector = selection.selector;
        const withInspection = [
          evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector }),
          await rust.evaluateInput({ ...wire, inspectionSelector }),
        ];
        for (const [index, result] of withInspection.entries()) {
          const { inspectionResult, ...normal } = result;
          expect(inspectionResult, index === 0 ? "TypeScript capture" : "Rust capture").toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 50 } });
          const decoded = evaluationPayloadToResult(result);
          const published = readDslEvaluationResult(selection, decoded);
          expect(published).toEqual({ kind: "number", value: 50 });
          expect(readDslScalarInspectionRows(compiled, selection, decoded.inspectionResult, published ?? undefined)?.[0],
            index === 0 ? "TypeScript presentation" : "Rust presentation").toMatchObject({
            value: { kind: "number", value: expected },
          });
          expect(normal).toEqual(baselines[index]);
        }
      }
    } finally { await rust.dispose(); }
  });
  const staged = [
    "nui 1", "line Axis = segment(start: (100, 40), end: (110, 40))",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  line L = polar(start: (i * 20, 0), angle: 25 + i * 10, length: 10)",
    "  line L_base = from(source: L[((i - (0)) / (1))])",
    "  move L(from: (0, 0), to: (0, 0), angleDeg: 30)", "}",
    "const baseline: number = lineAngle(L_base[1]#start, Axis#start)",
    "const finalAngle: number = lineAngle(L[1]#start, Axis#start)",
    "const secondEndpoint: number = lineAngle(Axis#start, L[1]#start)",
    "const occurrence: number = 1", "const selected: number = lineAngle(L_base[occurrence]#start, Axis#start)",
    "line Ordinary = polar(start: (20, 0), angle: 35, length: 10)",
    "line Ordinary_base = from(source: Ordinary)",
    "move Ordinary(from: (0, 0), to: (0, 0), angleDeg: 30)",
    "const ordinary: number = lineAngle(Ordinary_base#start, Axis#start)"];
  const cloneRoute = ["nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  point G = coordinate(x: i * 20, y: 0)", "}",
    "const cloneLookup: number = distance(G[1], Anchor)"];
  it.each([
    ["baseline", "L_base", "1", 35, 1, 0, "lineAngle", staged],
    ["finalAngle", "L", "1", 65, 1, 0, "lineAngle", staged],
    ["selected", "L_base", "occurrence", 35, 1, 0, "lineAngle", staged],
    ["secondEndpoint", "L", "1", 65, 1, 1, "lineAngle", staged],
    ["cloneLookup", "G", "1", 20, 1, 0, "distance", cloneRoute],
  ] as const)("#2159 S1 admits only the borrowed generated builtin index in %s", async (name, receiver, ordinal, angle, index, slot, callee, lines) => {
    const fixture = fixtureFromSource(lines.join("\r\n"), true);
    const compiled = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(wire.bindingVersions).toBeDefined();
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");

    const line = lines.findIndex(text => text.startsWith(`const ${name}:`));
    const text = lines[line]!;
    const inspect = (character: number) => queryDslEvaluationResult(compiled, { line, character });
    const geometryStart = text.indexOf(`${receiver}[`);
    const bracket = geometryStart + receiver.length;
    const ordinalStart = bracket + 1;
    expect(text.slice(ordinalStart, ordinalStart + ordinal.length)).toBe(ordinal);
    expect(inspect(geometryStart + 1)).toBeNull();
    expect(inspect(bracket)).toBeNull();
    if (callee === "lineAngle") expect(inspect(text.indexOf("#start", ordinalStart) + 2)).toBeNull();
    const root = inspect(text.indexOf(callee) + 2);
    const selected = inspect(ordinalStart);
    expect(root?.selector).toMatchObject({ mode: "ordered", targetPath: [] });
    expect(selected?.selector).toMatchObject({ mode: "ordered", targetPath: [{ role: "geometryArgumentIndex", index: slot }] });

    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baselines = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)];
      for (const [address, expected] of [[root, angle], [selected, index]] as const) {
        if (!address?.selector) throw new Error("missing exact generated builtin Source proof");
        const inspectionSelector = address.selector;
        const withInspection = [
          evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector }),
          await rust.evaluateInput({ ...wire, inspectionSelector }),
        ];
        for (const [producer, result] of withInspection.entries()) {
          const { inspectionResult, ...normal } = result;
          expect(inspectionResult, producer === 0 ? "TypeScript capture" : "Rust capture").toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: angle } });
          expect(normal).toEqual(baselines[producer]);
          const decoded = evaluationPayloadToResult(result);
          const published = readDslEvaluationResult(address, decoded);
          expect(readDslScalarInspectionRows(compiled, address, decoded.inspectionResult, published ?? undefined)?.[0])
            .toMatchObject({ value: { kind: "number", value: expected } });
        }
      }
      if (!selected?.selector) throw new Error("missing actual generated argument index");
      const wrongSlot = { ...selected.selector, targetPath: [{ role: "geometryArgumentIndex", index: 1 - slot }] } as const;
      for (const result of [
        evaluateElementsReferencePayload(fixture.elements, { ...options, inspectionSelector: wrongSlot }),
        await rust.evaluateInput({ ...wire, inspectionSelector: wrongSlot })
      ]) expect(result.inspectionResult?.status).not.toBe("ok");
    } finally { await rust.dispose(); }
  });
  const demandSource = ["nui 1", "point Anchor = coordinate(x: 0, y: 0)",
    "const seeds: point[] = [(1, 2), (3, 4)]",
    "const mapped: point[] = for item in seeds { coordinate(x: item#x + 10, y: item#y) }",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  line H = segment(start: (0, 0), end: (10 + 20 * i, 0))", "  point G = coordinate(x: i * 20, y: 0)", "}",
    "const forceOrder: number = seeds.length"];
  it.each([
    ["property", "H[0 * mapped[1]#x + 1]#length", "length", 30, [30, 1, 0, 0, 13, 1, 1]],
    ["builtin", "distance(G[0 + 1], Anchor) + mapped[1]#x", "distance", 33, [20, 1, 0, 1]],
  ] as const)("#2159 S1 preserves the selected %s through the actual ordered geometry demand", async (lane, expression, marker, rootValue, expected) => {
    const declaration = `const selected: number = ${expression}`;
    const f = fixtureFromSource([...demandSource, declaration].join("\n"), true);
    const control = fixtureFromSource(demandSource.join("\n"), true);
    const doc = f.compiled!.doc;
    const options = optionsFor(f);
    const line = demandSource.length;
    const target = queryDslEvaluationResult(doc, { line, character: declaration.indexOf(marker) + 1 });
    if (!target?.selector || target.selector.mode !== "ordered") throw new Error("missing actual ordered Source target");
    expect(target.selector.targetPath).toEqual(lane === "property" ? [] : [{ role: "left" }]);
    const version = doc.bindingVersions!.versionsById.get(target.owner.versionId);
    if (!version?.initializer) throw new Error("missing actual selected typed producer");
    const mapId = doc.statementMap.statementIdByStatementIndex?.get(3);
    if (!mapId) throw new Error("missing authored mapped collection identity");
    const driver = await import("../src/scalars/expressionEvaluator");
    const evaluate = driver.evaluateTypedExpressionWithGeometryDemands;
    const operations: string[] = [];
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const untouched = [
        evaluateElementsReferencePayload(control.elements, optionsFor(control)),
        await rust.evaluateInput(buildRustEvaluationInput(control.elements, optionsFor(control))),
      ];
      for (const payload of untouched) expect(payload.computedGeometryValues ?? []).toEqual([]);
      const ordinary = [evaluateElementsReferencePayload(f.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(f.elements, options))];
      const request = { ...options, inspectionSelector: target.selector };
      const spy = vi.spyOn(driver, "evaluateTypedExpressionWithGeometryDemands").mockImplementation((node, env, service) => {
        if (node !== version.initializer || !service || !env.lookupGeometryProperty) return evaluate(node, env, service);
        const lookup = env.lookupGeometryProperty;
        return evaluate(node, {
          ...env,
          lookupGeometryProperty: ref => {
            operations.push(ref.elementName);
            return lookup(ref);
          }
        }, demand => {
          expect(demand.target.occurrence).toEqual({ sourceStatementId: mapId, instancePath: [], mappedMemberIndex: 1 });
          operations.push("service");
          return service(demand);
        });
      });
      let ts: ReturnType<typeof evaluateElementsReferencePayload>;
      try { ts = evaluateElementsReferencePayload(f.elements, request); }
      finally { spy.mockRestore(); }
      expect(operations).toEqual(lane === "property" ? ["H", "service", "H"] : ["mapped", "service", "mapped"]);
      const native = await rust.evaluateInput(buildRustEvaluationInput(f.elements, request));
      expect(native.inspectionResult).toEqual(ts.inspectionResult);
      for (const [engine, output] of [ts, native].entries()) {
        const { inspectionResult, ...normal } = output;
        expect(normal).toEqual(ordinary[engine]);
        expect(normal.computedGeometryValues?.map(entry => entry.occurrence)).toEqual([
          { sourceStatementId: mapId, instancePath: [], mappedMemberIndex: 1 },
        ]);
        const result = evaluationPayloadToResult(output);
        const published = readDslEvaluationResult(target, result);
        expect(published).toEqual({ kind: "number", value: rootValue });
        expect(readDslScalarInspectionRows(doc, target, inspectionResult, published ?? undefined)?.map(row => row.value.value))
          .toEqual(expected);
      }
    } finally { await rust.dispose(); }
  });

  it.each([
    "distance(G[0 * distance(Anchor, Anchor) + 1], Anchor)",
    "distance(G[0 * mapped[1]#x + 1], Anchor)",
  ])("#2159 S1 evaluates the newly typed nested ordinal %s", async expression => {
    const declaration = `const selected: number = ${expression}`;
    const f=fixtureFromSource([...demandSource,declaration].join("\n"),true);
    const doc=f.compiled!.doc, options=optionsFor(f);
    expect(f.compiled?.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    const target=queryDslEvaluationResult(doc,{line:demandSource.length,character:declaration.indexOf("distance")+1});
    if(!target?.selector)throw new Error("missing typed nested builtin Source target");
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw new Error("missing immutable Rust stdio");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try{
      const request={...options,inspectionSelector:target.selector};
      for(const payload of [evaluateElementsReferencePayload(f.elements,request),await rust.evaluateInput(buildRustEvaluationInput(f.elements,request))]){
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        expect(readDslEvaluationResult(target,result)).toEqual({kind:"number",value:20});
        expect(payload.inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value:20}});
      }
    }finally{await rust.dispose();}
  });
  it.each([
    "distance(G[distance(Anchor, G[1]) / 20], Anchor)",
    "distance(Anchor, G[distance(Anchor, G[1]) / 20])",
  ])("#3126 publishes the correct value for nested same-name measurement %s", async expression => {
    const declaration = `const selected: number = ${expression}`;
    const f = fixtureFromSource([...demandSource, declaration].join("\n"), true);
    const target = queryDslEvaluationResult(f.compiled!.doc, {
      line: demandSource.length, character: declaration.indexOf("distance") + 1,
    });
    if (!target?.selector) throw new Error("missing typed nested builtin Source target");
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const request = {...optionsFor(f), inspectionSelector: target.selector};
      for (const payload of [evaluateElementsReferencePayload(f.elements, request), await rust.evaluateInput(buildRustEvaluationInput(f.elements, request))]) {
        expect(payload.errors).toEqual([]);
        expect(readDslEvaluationResult(target, evaluationPayloadToResult(payload))).toEqual({kind: "number", value: 20});
        // A nested geometry demand cannot publish speculative intermediate rows.
        expect(payload.inspectionResult).toMatchObject({status: "unavailable", reason: "not-provable"});
      }
    } finally { await rust.dispose(); }
  });
  it("#2159 S1 keeps genuinely nonnumeric ordinals closed",()=>{
    for(const expression of ["distance(G[true], Anchor)",'distance(G["one"], Anchor)']){
      expect(compileFreshCanonicalText([...demandSource,`const invalid: number = ${expression}`].join("\n")))
        .toMatchObject({status:"fatal",diagnostics:expect.arrayContaining([expect.objectContaining({code:"module-collection-index-type"})])});
    }
  });

  it("#2159 S1 uses the actual authored call rather than another same-name slot inside its span", () => {
    const declaration = "const selected: number = distance(G[0 + 1], Anchor) + distance(Anchor, G[1])";
    const f = fixtureFromSource([...demandSource, declaration].join("\n"), true);
    const doc = f.compiled!.doc;
    const line = demandSource.length;
    const left = { line, character: declaration.indexOf("distance") + 1 };
    const right = { line, character: declaration.lastIndexOf("distance") + 1 };
    const control = queryDslEvaluationResult(doc, left);
    expect(control?.selector?.targetPath).toEqual([{ role: "left" }]);
    expect(queryDslEvaluationResult(doc, right)?.selector?.targetPath).toEqual([{ role: "right" }]);
    const analysis = doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis;
    const id = control?.owner.statementId;
    const semantic = id ? analysis?.rootScalarExpressionsByStatementId.get(id) : undefined;
    const original = semantic?.expression.geometryBuiltinArguments.find(arg => arg.argumentIndex === 0);
    if (!id || !analysis || !semantic || !original) throw new Error("missing actual authored argument site");
    const cloneWith = (site: typeof original) => {
      const map = new Map(analysis.rootScalarExpressionsByStatementId);
      map.set(id, { ...semantic, expression: {
        ...semantic.expression, geometryBuiltinArguments: [...semantic.expression.geometryBuiltinArguments, site],
      } });
      const changed = { ...analysis, rootScalarExpressionsByStatementId: map };
      return doc.moduleSemanticAnalysis ? { ...doc, moduleSemanticAnalysis: changed } : { ...doc, sourceSemanticAnalysis: changed };
    };
    // Query-level control only: inject a synthetic site inside the child.
    // It must not replace the actual authored outer argument.
    const childStart = declaration.indexOf("0 + 1");
    const nested = { ...original, callSpan: { start: childStart, end: childStart + 1 }, span: { start: childStart, end: childStart + 1 } };
    expect(queryDslEvaluationResult(cloneWith(nested), left)?.selector).toEqual(control?.selector);
    expect(queryDslEvaluationResult(cloneWith(original), left)).toBeNull();
  });

  const nested = [
    "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
    "  for j in range(min: 0, max: 1, step: 1) {",
    "    point P = coordinate(x: i * 10 + j, y: 5)",
    "    point Q = coordinate(x: i * 10 + j, y: 5)", "  }", "}",
    "const first: number = P[0]#x", "const last: number = P[3]#x",
    "const sameValue: number = Q[0]#x"];
  const escaped = (next: "Curve25" | "Curve40" | "Broken") => [
    "nui 1", "line Axis = segment(start: (30, 30), end: (40, 30))",
    "curve Curve25 = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
    "curve Curve40 = bezier(start: (0, 0), end: (20, 5), startAngle: 40, startLength: 12, endAngle: 145, endLength: 8)",
    ...(next === "Broken" ? [
      "curve Broken = bezier(start: (0, 0), end: (20, 5), startAngle: 1 / 0, startLength: 12, endAngle: 145, endLength: 8)"
    ] : []),
    "const ticks: number[] = [1]", "for i in ticks carry Edge: path = Curve25 {", `  next Edge = ${next}`, "}",
    "const builtin: number = lineAngle(Edge#start, Axis#start)", "const property: number = Edge#startAngleDeg"];
  const zero = ["nui 1", "const seed: line = segment(start: (2, 2), end: (2, 2))",
    "const empty: number[] = []", "for n in empty carry Edge: line = seed {", "  next Edge = Edge", "}",
    "const angle: number = Edge#startAngleDeg", "const length: number = Edge#length",
    "const startX: number = Edge#start#x", "const startY: number = Edge#start#y",
    "const endX: number = Edge#end#x", "const endY: number = Edge#end#y"];
  const plain = [...lineRead(0, 1, 1).slice(0, 4), "line AB = segment(start: (0, 0), end: (3, 4))",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 3, y: 4)",
    "const scalar: number = 3 + 4", "const geometry: number = AB#length",
    "const builtin: number = distance(A, B)"];
  type Witness = readonly [name: string, value: number | null, carrier?: string, ordinal?: number];
  const controls: { label: string; lines: string[]; values: readonly Witness[]; kind: "generated" | "plain" | "carry" | "invalid" }[] = [
    { label: "ordinal and computed index", lines: lineRead(0, 1, 1), kind: "generated",
      values: [["first", 10, "H", 0], ["second", 20, "H", 1], ["expressionIndex", 20, "H", 1], ["dynamic", 20, "H", 1]] },
    { label: "nonzero binder is not the ordinal", lines: lineRead(2, 4, 2), kind: "generated",
      values: [["first", 30, "H", 0], ["second", 50, "H", 1], ["expressionIndex", 50, "H", 1], ["dynamic", 50, "H", 1]] },
    { label: "actual generated endpoint vs authored copy", lines: staged, kind: "generated",
      values: [["baseline", 35, "L_base", 1], ["finalAngle", 65, "L", 1], ["selected", 35, "L_base", 1], ["ordinary", 35]] },
    { label: "failed first generated row does not fall back to its live sibling", kind: "generated",
      lines: ["nui 1", "for i in range(min: 0, max: 1, step: 1) {",
        "  line H = segment(start: (0, 0), end: (10 / i, 0))", "}",
        "const failed: number = H[0]#length", "const surviving: number = H[1]#length"],
      values: [["failed", null, "H", 0], ["surviving", 10, "H", 1]] },
    { label: "nested generated path plus same-value sibling", lines: nested, kind: "generated",
      values: [["first", 0, "P", 0], ["last", 11, "P", 3], ["sameValue", 0, "Q", 0]] },
    { label: "plain ordinary route", lines: plain, kind: "plain",
      values: [["scalar", 7], ["geometry", 5], ["builtin", 5]] }
  ];
  const carryCases: typeof controls = [
    { label: "escaped stable 25", lines: escaped("Curve25"), kind: "carry", values: [["builtin", 25], ["property", 25]] },
    { label: "escaped commit 40 differs from seed", lines: escaped("Curve40"), kind: "carry",
      values: [["builtin", 40], ["property", 40]] },
    { label: "failed next does not publish seed", lines: escaped("Broken"), kind: "carry",
      values: [["builtin", null], ["property", null]] },
    { label: "zero-iteration seed", lines: zero, kind: "carry",
      values: [["angle", null], ["length", 0], ["startX", 2], ["startY", 2], ["endX", 2], ["endY", 2]] },
    { label: "same-named carries in distinct scopes", kind: "carry",
      lines: [...escaped("Curve40"), "namespace Local {", "  const ticks: number[] = [1]",
        "  for i in ticks carry Edge: path = Curve40 {", "    next Edge = Curve25", "  }",
        "  const inner: number = Edge#startAngleDeg", "}"],
      values: [["builtin", 40], ["property", 40], ["inner", 25]] }
  ];
  const invalidCases: typeof controls = [
    ...["-1", "0.5", "9"].map(index => ({ label: `invalid index ${index}`, kind: "invalid" as const,
      lines: [...lineRead(0, 1, 1).slice(0, 4), `const invalid: number = H[${index}]#length`],
      values: [["invalid", null]] as const })),
    { label: "disabled generated producer", kind: "invalid",
      lines: [...lineRead(0, 1, 1).slice(0, 4).map(line => line.includes("line H") ?
        line.replace("i * 10))", "i * 10 + 1/0))") : line), "const invalid: number = H[0]#length"],
      values: [["invalid", null]] }
  ];
  const cases = [
    ...controls.flatMap(test => [false, true].map(addCarry => ({
      ...test, label: `${test.label}; independent carry=${addCarry}`,
      lines: addCarry ? [test.lines[0]!, ...orderControl, ...test.lines.slice(1)] : test.lines,
      ordered: test.kind === "generated" || addCarry
    }))),
    ...carryCases.map(test => ({ ...test, ordered: true })),
    ...invalidCases.map(test => ({ ...test, ordered: true }))
  ];
  it.each(cases)("$label", async ({ lines, values, kind, ordered }) => {
    const fixture = fixtureFromSource(lines.join("\r\n"), true);
    const compiled = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    expect(fixture.compiled?.diagnostics).toEqual([]);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    expect(Boolean(options.bindingVersions?.requiresExecutionOrdering)).toBe(ordered);
    expect(Boolean(wire.bindingVersions)).toBe(ordered);
    expect(Boolean(wire.scalarProgram)).toBe(!ordered);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const baselines = [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)];
      const carryPlans = wire.bindingVersions?.immutableForGroups?.flatMap(plan => plan.geometryCarries ?? []);
      if (kind === "carry") {
        expect(carryPlans).toHaveLength(lines.some(line => line.startsWith("namespace Local")) ? 2 : 1);
      }
      const carryByConsumer = new Map<string, string>();
      const checkCarry = (consumer: string, bindingId: string, sourceOrder: number) => {
        carryByConsumer.set(consumer, bindingId);
        const parents = wire.bindingVersions?.immutableForGroups?.filter(plan =>
          plan.geometryCarries?.some(carry => carry.bindingId === bindingId));
        expect(parents).toHaveLength(1);
        const plan = parents![0]!;
        const ownerMeta = wire.bindingVersions?.forGroupOwners.find(x => x.ownerStatementId === plan.ownerStatementId);
        expect(ownerMeta).toBeDefined();
        expect(ownerMeta!.exitSourceOrder).toBeLessThanOrEqual(sourceOrder);
        const ownerElement = fixture.elements.find(element => element.id === ownerMeta!.elementId);
        const sourcePlan = compiled.bindingVersions?.immutableForGroups?.get(plan.ownerStatementId);
        expect(sourcePlan?.geometryCarries?.map(carry => carry.bindingId)).toContain(bindingId);
        const carry = plan.geometryCarries?.find(x => x.bindingId === bindingId);
        if (!carry) throw new Error("missing exact owning carry");
        expect(carry.nextSourceOrder).toBe(sourcePlan?.geometryCarries?.find(x => x.bindingId === bindingId)?.nextSourceOrder);
        const zeroIteration = lines.includes("const empty: number[] = []");
        const seedName = zeroIteration ? "seed" : consumer === "inner" ? "Curve40" : "Curve25";
        expect(ownerElement).toMatchObject({ type: "forGroup", carries: expect.arrayContaining([
          expect.objectContaining({ name: "Edge", initializer: seedName })
        ]) });
        if (zeroIteration) {
          const seedIndex = compiled.statements.findIndex(statement => statement.kind === "typedDeclaration" &&
            statement.name === "seed");
          const seedId = compiled.statementMap?.statementIdByStatementIndex?.get(seedIndex);
          expect(seedId).toBeTruthy();
          expect(carry.initializerTarget).toMatchObject({ kind: "geometryValue", statementId: seedId,
            occurrence: { sourceStatementId: seedId, instancePath: [] } });
          expect(carry.nextTarget).toMatchObject({ kind: "geometryCarry", bindingId });
        } else {
          const nextName = consumer === "inner" ? "Curve25" : lines.find(line => line.startsWith("  next Edge = "))!.split(" = ")[1]!;
          const sourceId = (name: string) => fixture.elements.find(element => element.name === name)?.id;
          expect(sourceId(seedName)).toBeTruthy();
          expect(sourceId(nextName)).toBeTruthy();
          expect(carry.initializerTarget).toMatchObject({ statementId: sourceId(seedName), stagePath: ["final"] });
          expect(carry.nextTarget).toMatchObject({ statementId: sourceId(nextName), stagePath: ["final"] });
        }
      };
      const checkBrackets = (logical: string, span: { start: number; end: number } | undefined,
        range: { start: number; end: number } | undefined) => {
        if (!span || !range) throw new Error("missing authored occurrence delimiters");
        expect(logical[range.start]).toBe("[");
        expect(logical[range.end - 1]).toBe("]");
        expect(range.start).toBeLessThan(span.start);
        expect(range.end).toBeGreaterThan(span.end);
      };
      for (const [name, expected, templateName, ordinal] of values) {
        const line = lines.findIndex(text => text.trimStart().startsWith(`const ${name}:`));
        const declaration = queryDslEvaluationResult(compiled, { line, character: lines[line]!.indexOf(`const ${name}`) + 6 });
        if (!declaration) throw new Error(`missing declaration proof for ${name}`);
        expect(declaration.selector).toBeUndefined();
        const owner = declaration.owner;
        const version = compiled.bindingVersions?.versionsById.get(owner.versionId);
        const root = version?.initializer;
        const semantic = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)
          ?.rootScalarExpressionsByStatementId.get(owner.statementId)?.expression;
        const statementIndex = compiled.statementMap?.statementIndexByStatementId?.get(owner.statementId);
        const statement = statementIndex === undefined ? undefined : compiled.statements[statementIndex];
        const logical = statement && compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)?.logicalText;
        const baselineNegative = templateName !== undefined || kind === "carry";
        let templateId: string | undefined;
        if (baselineNegative) {
          if (!version || !root) throw new Error(`missing canonical ordered owner ${name}`);
          expect(wire.bindingVersions?.versions.find(entry => entry.versionId === owner.versionId ||
            entry.statementId === owner.statementId)).toMatchObject({
            statementId: owner.statementId, bindingId: owner.bindingId, initializer: root
          });
          if (templateName !== undefined) {
            const element = fixture.elements.find(candidate => candidate.name === templateName);
            if (!element) throw new Error(`missing template ${templateName}`);
            templateId = element.id;
            if (root.kind === "geometryProperty") {
              expect(root).toMatchObject({ forGroupOccurrenceTemplateElementId: templateId, targetSourceOrder: expect.any(Number),
                forGroupOccurrenceIndex: expect.objectContaining({ type: { kind: "number" } }) });
              expect(semantic?.geometryProperties).toContainEqual(expect.objectContaining({ resolution: "resolved",
                span: root.span, target: expect.objectContaining({ kind: "forGroupOccurrenceProperty",
                  statementId: templateId, occurrenceIndexSpan: root.forGroupOccurrenceIndex?.span }) }));
              const authored = semantic?.geometryProperties.find(site => site.span.start === root.span.start);
              const target = authored?.target;
              if (!logical || target?.kind !== "forGroupOccurrenceProperty") throw new Error("missing authored indexed property");
              checkBrackets(logical, target.occurrenceIndexSpan, target.occurrenceRange);
              expect(root.forGroupOccurrencePointKey).toBeUndefined();
              expect(root.stagePath).toBeUndefined();
            } else if (root.kind === "call") {
              const endpoint = root.args[0];
              expect(endpoint).toMatchObject({ kind: "geometryEndpoint", endpointKey: "start",
                target: { kind: "forGroupOccurrence", templateElementId: templateId, targetSourceOrder: expect.any(Number) } });
              if (endpoint?.kind !== "geometryEndpoint" || endpoint.target.kind !== "forGroupOccurrence") {
                throw new Error("missing generated endpoint target");
              }
              expect(semantic?.geometryBuiltinArguments).toContainEqual(expect.objectContaining({
                argumentIndex: 0, endpointKey: "start", reference: expect.objectContaining({ resolution: "resolved",
                  target: expect.objectContaining({ kind: "forGroupOccurrence", statementId: templateId,
                    occurrenceIndexSpan: endpoint.target.index?.span }) })
              }));
              const target = semantic?.geometryBuiltinArguments.find(arg => arg.argumentIndex === 0)?.reference.target;
              if (!logical || target?.kind !== "forGroupOccurrence") throw new Error("missing authored indexed endpoint");
              checkBrackets(logical, target.occurrenceIndexSpan, target.occurrenceRange);
              expect(endpoint.endpointKey).toBe("start");
              if (templateName === "L") {
                const move = compiled.runtimeTransformationRecipes?.find(recipe =>
                  recipe.construction === "move" && recipe.targets.some(target => target.ownerId === templateId));
                expect(move?.stageName).toBeTruthy();
                expect(endpoint.target.stagePath).toEqual([move!.stageName]);
              } else expect(endpoint.target.stagePath).toBeUndefined();
            } else throw new Error("unexpected generated carrier");
          } else if (root.kind === "call") {
            const endpoint = root.args[0];
            if (endpoint?.kind !== "geometryEndpoint" || endpoint.target.kind !== "geometryCarry") {
              throw new Error("missing escaped carry endpoint");
            }
            const { bindingId } = endpoint.target;
            checkCarry(name, bindingId, version.sourceOrder);
            expect(semantic?.geometryBuiltinArguments).toContainEqual(expect.objectContaining({
              argumentIndex: 0, reference: expect.objectContaining({ resolution: "resolved",
                target: expect.objectContaining({ kind: "geometryCarry", bindingId }) })
            }));
          } else {
            if (root.kind !== "geometryProperty" || !root.geometryCarryBindingId) throw new Error("missing escaped carry property");
            const bindingId = root.geometryCarryBindingId;
            checkCarry(name, bindingId, version.sourceOrder);
            expect(semantic?.geometryProperties).toContainEqual(expect.objectContaining({
              span: root.span, resolution: "resolved", target: expect.objectContaining({ kind: "geometryCarry", bindingId })
            }));
          }
          const character = root.kind === "call" ? lines[line]!.indexOf(" = ") + 3 : lines[line]!.lastIndexOf("#") + 1;
          const selected = queryDslEvaluationResult(compiled, { line, character });
          if (!selected?.selector) throw new Error("missing generated occurrence or escaped carry Source proof");
          const selector = { bindingId: owner.bindingId, versionId: owner.versionId, statementId: owner.statementId,
            mode: "ordered" as const, sourceOrder: version.sourceOrder, rootSpan: root.span,
            targetSpan: root.span, targetPath: [] };
          expect(selected.selector).toEqual(selector);
          const candidate = { ...options, inspectionSelector: selector };
          for (const [index, result] of [
            evaluateElementsReferencePayload(fixture.elements, candidate),
            await rust.evaluateInput({ ...wire, inspectionSelector: selector })
          ].entries()) {
            const { inspectionResult, ...original } = result;
            if (expected === null) expect(inspectionResult?.status).not.toBe("ok");
            else {
              const head = { path: [], span: root.span, value: { kind: "number", value: expected } };
              const propertyIndex = root.kind === "geometryProperty" ? root.forGroupOccurrenceIndex : undefined;
              const endpoint = root.kind === "call" ? root.args[0] : undefined;
              const builtinIndex = endpoint?.kind === "geometryEndpoint" && endpoint.target.kind === "forGroupOccurrence"
                ? endpoint.target.index : undefined;
              const borrowed = propertyIndex ?? builtinIndex;
              expect(inspectionResult).toMatchObject({ selector, status: "ok",
                ownerRoot: { kind: "number", value: expected },
                nodes: borrowed ? expect.arrayContaining([
                  head, { path: [builtinIndex ? { role: "geometryArgumentIndex", index: 0 } : { role: "index" }],
                    span: borrowed.span, value: { kind: "number", value: ordinal } }
                ]) : [head] });
            }
            expect(original).toEqual(baselines[index]);
          }
        }
        if (kind === "plain" && name === "scalar") {
          const selected = queryDslEvaluationResult(compiled, { line, character: lines[line]!.indexOf("+") });
          if (!selected?.selector) throw new Error("missing ordinary expression control");
          expect(selected.selector.mode).toBe(ordered ? "ordered" : "ordinary");
          const candidate = { ...options, inspectionSelector: selected.selector };
          for (const result of [evaluateElementsReferencePayload(fixture.elements, candidate),
            await rust.evaluateInput({ ...wire, inspectionSelector: selected.selector })]) {
            expect(result.inspectionResult).toMatchObject({ status: "ok", ownerRoot: { kind: "number", value: 7 } });
          }
        }
        for (const payload of baselines) {
          const result = evaluationPayloadToResult(payload);
          if (expected === null) {
            expect(readDslEvaluationResult(declaration, result)).toBeNull();
            expect(result.computedScalarBindings?.get(owner.bindingId)).toMatchObject({ status: "error" });
          } else {
            expect(readDslEvaluationResult(declaration, result)).toEqual({ kind: "number", value: expected });
            expect(result.computedScalarBindings?.get(owner.bindingId)).toMatchObject({
              status: "ok", value: { kind: "number", value: expected }
            });
            if (ordered) expect(result.computedScalarBindingVersions?.get(owner.versionId)).toMatchObject({
              status: "executed", statementId: owner.statementId, bindingId: owner.bindingId
            });
          }
          if (templateId) {
            const generated = result.forGroupGeneratedRows?.filter(row => row.templateElementId === templateId);
            expect(new Set(generated?.map(row => row.generatedElementId)).size).toBe(generated?.length);
            const selected = generated?.[ordinal!];
            expect(selected?.templateElementId).toBe(templateId);
            const geometry = result.computedGeometry.get(selected!.generatedElementId);
            const paths = generated?.map(row => row.occurrencePath.map(step => step.iterationIndex));
            if (templateName === "P" || templateName === "Q") {
              expect(paths).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
              const xs = generated?.map(row => result.computedGeometry.get(row.generatedElementId));
              expect(xs).toEqual([0, 1, 10, 11].map(x => expect.objectContaining({ kind: "point", x, y: 5 })));
              expect(geometry).toMatchObject({ kind: "point", x: expected, y: 5 });
            } else {
              expect(paths).toEqual([[0], [1]]);
              if (expected === null) expect(geometry).toBeUndefined();
              else if (templateName === "H") expect(geometry).toMatchObject({ kind: "line", length: expected });
              else expect(geometry).toMatchObject({ kind: "line", startAngleDeg: expected });
            }
          }
        }
      }
      if (carryByConsumer.has("inner")) {
        expect(carryByConsumer.get("builtin")).toBe(carryByConsumer.get("property"));
        expect(carryByConsumer.get("inner")).not.toBe(carryByConsumer.get("property"));
      }
    } finally { await rust.dispose(); }
  });
  it("keeps same-named generated siblings distinct and refuses the ambiguous outside read", async () => {
    const lines = ["nui 1", "namespace Left {", "  for i in range(min: 0, max: 0, step: 1) {",
      "    line H = segment(start: (0, 0), end: (10, 0))", "  }", "}", "namespace Right {",
      "  for j in range(min: 0, max: 0, step: 1) {", "    line H = segment(start: (0, 0), end: (10, 0))", "  }", "}"];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics).toEqual([]);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
    const templates = fixture.elements.filter(element => element.name === "H");
    expect(templates).toHaveLength(2);
    expect(templates[0]!.id).not.toBe(templates[1]!.id);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      const options = optionsFor(fixture);
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)]) {
        const evaluated = evaluationPayloadToResult(payload);
        expect(evaluated.errors).toEqual([]);
        const siblings = templates.map(template => evaluated.forGroupGeneratedRows?.find(row => row.templateElementId === template.id));
        expect(siblings.every(Boolean)).toBe(true);
        expect(siblings[0]!.forGroupId).not.toBe(siblings[1]!.forGroupId);
        expect(siblings[0]!.generatedElementId).not.toBe(siblings[1]!.generatedElementId);
        expect(siblings.map(row => evaluated.computedGeometry.get(row!.generatedElementId))).toEqual([
          expect.objectContaining({ kind: "line", length: 10 }), expect.objectContaining({ kind: "line", length: 10 })
        ]);
      }
      const ambiguous = compileFreshCanonicalText([...lines, "const read: number = H[0]#length"].join("\n"));
      expect(ambiguous.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code: "geometry-property-invalid" }));
    } finally { await rust.dispose(); }
  });

});

it.each([false, true])("#2159 S2 reads the actual escaped geometry carry after its successful commit (group=%s)", async group => {
  const body = [
    "line Axis = segment(start: (30, 30), end: (40, 30))",
    "curve Curve25 = bezier(start: (0, 0), end: (20, 5), startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)",
    "curve Curve40 = bezier(start: (0, 0), end: (20, 5), startAngle: 40, startLength: 12, endAngle: 145, endLength: 8)",
    "const ticks: number[] = [1]",
    "for i in ticks carry Edge: path = Curve25 {",
    "  next Edge = Curve40",
    "}",
    // A distinct execution owner must not change admission according to
    // which owner the Rust map happens to visit first.
    "for j in range(min: 0, max: 0, step: 1) carry clock: number = 0 {",
    "  next clock = clock + 1", "}",
    "const builtin: number = lineAngle(Edge#start, Axis#start)",
    "const property: number = Edge#startAngleDeg",
  ];
  const lines = ["nui 1", ...(group ? ["namespace Local {", ...body.map(text => "  " + text), "}"] : body)];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const provenance = options.bindingVersions?.immutableForGroups;
    const plans = [...(provenance?.values() ?? [])].filter(plan => plan.geometryCarries?.length);
    expect(plans).toHaveLength(1);
    const binding = plans[0]!.geometryCarries![0]!;
    expect(binding.nextTarget).not.toEqual(binding.initializerTarget);
    const tsBase = evaluateElementsReferencePayload(fixture.elements, options);
    const rustBase = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options));
    for (const [expression, token] of [
      ["lineAngle(Edge#start, Axis#start)", "lineAngle"],
      ["Edge#startAngleDeg", "startAngleDeg"],
    ] as const) {
      const line = lines.findIndex(text => text.endsWith(expression));
      const leaf = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf(token) });
      if (!leaf?.selector) throw new Error("missing escaped carry expression: " + expression);
      expect(leaf.selector).toMatchObject({ mode: "ordered", targetPath: [] });
      const version = doc.bindingVersions!.versionsById.get(leaf.owner.versionId)!;
      expect(version.sourceOrder).toBeGreaterThanOrEqual(plans[0]!.executionOwner!.exitSourceOrder);
      if (token === "lineAngle") {
        const opaque = queryDslEvaluationResult(doc, { line, character: lines[line]!.indexOf("Edge") });
        expect(opaque).toBeNull();
      }
      const selected = { ...options, inspectionSelector: leaf.selector };
      const typed = buildRustEvaluationInput(fixture.elements, selected);
      for (const [actual, baseline] of [
        [evaluateElementsReferencePayload(fixture.elements, selected), tsBase],
        [await rust.evaluateInput(typed), rustBase],
      ] as const) {
        const { inspectionResult, ...unchanged } = actual;
        expect(unchanged).toEqual(baseline);
        const owner = readDslEvaluationResult(leaf, evaluationPayloadToResult(actual));
        expect(owner).toEqual({ kind: "number", value: 40 });
        expect(readDslScalarInspectionRows(doc, leaf, inspectionResult, owner)).toEqual([
          { expression, value: { kind: "number", value: 40 } },
        ]);
      }
    }
  } finally { await rust.dispose(); }
});

it("#2159 S2 preserves a zero-iteration carry and does not publish a stale seed after a failed next", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [domain, carryNext, tail, expected] of [
      ["[]", "Edge", "Edge#length", 0],
      ["[]", "Edge", "Edge#start#x", 2],
      ["[]", "Edge", "Edge#startAngleDeg", null],
      ["[1]", "Broken", "Edge#length", null],
    ] as const) {
      const lines = ["nui 1", "const Seed: line = segment(start: (2, 2), end: (2, 2))",
        "const Broken: line = segment(start: (2, 2), end: (1 / 0, 2))",
        "const ticks: number[] = " + domain, "for i in ticks carry Edge: line = Seed {",
        "  next Edge = " + carryNext, "}", "const result: number = " + tail];
      const fixture = fixtureFromSource(lines.join("\n"), true);
      const doc = fixture.compiled!.doc;
      expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      const options = optionsFor(fixture);
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const selectedLine = lines.length - 1;
      const caret = { line: selectedLine, character: lines[selectedLine]!.lastIndexOf("#") + 1 };
      const selection = queryDslEvaluationResult(doc, caret);
      if (!selection?.selector) throw new Error("missing authored carry property: " + tail + " for " + domain);
      if (expected === 0) {
        const graph = doc.bindingVersions!;
        const plans = new Map(graph.immutableForGroups);
        const [key, plan] = [...plans].find(([, entry]) => entry.geometryCarries?.length)!;
        plans.set(key, { ...plan, executionOwner: { ...plan.executionOwner!, exitSourceOrder:
          graph.versionsById.get(selection.owner.versionId)!.sourceOrder + 1 } });
        expect(queryDslEvaluationResult({ ...doc, bindingVersions: { ...graph, immutableForGroups: plans } }, caret)).toBeNull();
      }
      const request = { ...options, inspectionSelector: selection.selector };
      const input = buildRustEvaluationInput(fixture.elements, request);
      const native = await rust.evaluateInput(input);
      const reference = evaluateElementsReferencePayload(fixture.elements, request);
      for (const result of [native, reference]) {
        const witness = readDslEvaluationResult(selection, evaluationPayloadToResult(result));
        if (expected === null) {
          expect(witness).toBeNull();
          expect(result.inspectionResult?.status).not.toBe("ok");
        } else {
          expect(witness).toEqual({ kind: "number", value: expected });
          const rows = readDslScalarInspectionRows(doc, selection, result.inspectionResult, witness);
          expect(rows).toEqual([{ expression: tail, value: { kind: "number", value: expected } }]);
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2159 applies one occurrence budget to AST work and repeated generated-owner proofs in both engines", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    // 19 additions, 20 numeric leaves, one property and two owner lookups
    // per row. The old AST-only allowance admitted too many iterations.
    const index = [...Array<string>(19).fill("0"), "1"].join(" + ");
    const line = `  const selected: number = H[${index}]#length`;
    const f = fixtureFromSource([
      "nui 1", "for i in range(min: 0, max: 1, step: 1) {",
      "  line H = segment(start: (0, i * 10), end: (10 + 20 * i, i * 10))", "}",
      "for j in range(min: 0, max: 500, step: 1) {", line,
      "  point Checked = coordinate(x: selected, y: j)", "}"
    ].join("\n"), true);
    const target = queryDslLocalRangeInspectionSite(f.compiled!.doc, {
      line: 5, character: line.indexOf("1]")
    });
    if (target?.selected.kind !== "const-expression") throw new Error("missing generated index leaf");
    const options = optionsFor(f);
    const inspected = { ...options, localLoopInspectionSelector: localLoopInspectionSelectorFor(target) };
    const ts = evaluateElementsReferencePayload(f.elements, inspected);
    const native = await rust.evaluateInput(buildRustEvaluationInput(f.elements, inspected));
    const { localLoopInspectionResult: receipt, ...ordinary } = native;
    expect(receipt).toEqual(ts.localLoopInspectionResult);
    expect(ordinary).toEqual(await rust.evaluateInput(buildRustEvaluationInput(f.elements, options)));
    expect(receipt).toMatchObject({ status: "truncated", failed: false, unreached: false });
    expect(receipt?.rows).toHaveLength(465);
    expect(receipt?.rows.at(0)).toMatchObject({ nodes: 43, ordinal: 0, value: { kind: "number", value: 1 } });
    expect(receipt?.rows.at(-1)).toMatchObject({ ordinal: 464, value: { kind: "number", value: 1 } });
    expect(receipt?.nodeCount).toBe(19_999);
  } finally { await rust.dispose(); }
});

it("#2200 projects exact ordinary segment point operands on TS and real Rust, excluding limited and disabled consumers", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
    "line RootUse = segment(start: P, end: (0, 0))", "line TwinUse = segment(start: (0, 0), end: Twin)",
    "namespace G {", "  point P = coordinate(x: 8, y: 9)", "  line InnerUse = segment(start: (0, 0), end: P)", "}",
    "if (false) {", "line Off = segment(start: P, end: (0, 0))", "}",
    "move RootUse (from: (0, 0), to: (20, 40))"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const ids = doc.statementMap!.elementIdByStatementIndex;
  const elementAt = (line: number) => ids.get(doc.statements.findIndex(statement => statement.line === line + 1));
  const targets = ([[3, 1, "P", "start", 4, 6], [4, 2, "Twin", "end", 4, 6],
    [7, 6, "P", "end", 8, 9]] as const).map(
    ([line, ownerLine, name, endpoint, x, y]) => {
      const suffix = lines[line]!.indexOf(`${endpoint}: `) + endpoint.length + 2;
      const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: suffix });
      expect(target).toMatchObject({ elementId: elementAt(line), pointId: elementAt(ownerLine), endpoint });
      expect(lines[line]!.slice(suffix, suffix + name.length)).toBe(name);
      return { target: target!, rows: [
        { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
      ] };
    }
  );
  expect(new Set(targets.slice(0, 3).map(({target}) => target.pointId)).size).toBe(3);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const evaluationLimitIndex of [undefined, 0]) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex };
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const input = buildRustEvaluationInput(fixture.elements, options);
      expect(input.inspectionSelector).toBeUndefined();
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(input)]) {
        const result = evaluationPayloadToResult(payload);
        if (evaluationLimitIndex === undefined) {
          expect(result.preMutationGeometry?.has(fixture.elements.find(e=>e.name==="Off")!.id)).not.toBe(true);
        expect(result.computedGeometry.get(targets[0]!.target.elementId)).toMatchObject({ start: { x: 24, y: 46 } });
          expect(result.preMutationGeometry?.get(targets[0]!.target.elementId)).toMatchObject({
            start: { x: 4, y: 6, elementId: targets[0]!.target.pointId }
          });
        }
        for (const [i, { target, rows }] of targets.entries()) {
          expect(segmentPointOperandEvaluationResultRows(result, target))
            .toEqual(evaluationLimitIndex === undefined && i < 3 ? rows : null);
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S2 proves equal-value qualified endpoints are distinct current publications on TS and Rust", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 88, y: 99)",
    "namespace G {", "  point P = coordinate(x: 4, y: 6)", "}",
    "line OuterUse = segment(start: G::P, end: (0, 0))",
    "namespace Area {", "  namespace G {", "    point P = coordinate(x: 4, y: 6)", "  }",
    "  line InnerUse = segment(start: (0, 0), end: G::P)", "}"];
  const fixture = fixtureFromSource(lines.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const sidFor = doc.statementMap!.statementIdByStatementIndex!;
  const idFor = doc.statementMap!.elementIdByStatementIndex;
  const indexAt = (row: number) => doc.statements.findIndex(statement => statement.line === row + 1);
  const cases = ([[5, 3, "start"], [10, 8, "end"]] as const).map(([line, pointLine, endpoint]) => {
    const index = indexAt(line), pointIndex = indexAt(pointLine);
    const pointId = idFor.get(pointIndex), elementId = idFor.get(index);
    const column = lines[line]!.indexOf("G::P");
    const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: column + 2 });
    const site = (doc.moduleSemanticAnalysis ?? doc.sourceSemanticAnalysis)?.rootGeometryReferencesByStatementId
      .get(sidFor.get(index)!)?.find(item => item.parameterKey === `${endpoint}Point`);
    expect(site?.reference.target).toMatchObject({
      kind: "sourceGeometry", statementId: sidFor.get(pointIndex), statementIndex: pointIndex, stagePath: ["final"]
    });
    expect(doc.sourceElementsByStatementIndex.get(index)).toMatchObject({
      id: elementId, [`${endpoint}Point`]: { mode: "reference", pointId }
    });
    expect(target).toMatchObject({ pointId, elementId, endpoint });
    return { endpoint, target: target! };
  });
  expect(cases[0]!.target.pointId).not.toBe(cases[1]!.target.pointId);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  try {
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]);
      for (const {target, endpoint} of cases) {
        expect(result.preMutationGeometry?.get(target.elementId)).toMatchObject({
          [`${endpoint}PointId`]: target.pointId,
          [endpoint]: { elementId: target.pointId, x: 4, y: 6 }
        });
        expect(segmentPointOperandEvaluationResultRows(result, target)).toEqual([
          { field: "coordinates", value: [4, 6] }, { field: "x", value: 4 }, { field: "y", value: 6 }
        ]);
        const twin = cases.find(other => other.target !== target)!.target.pointId;
        expect(segmentPointOperandEvaluationResultRows(result, { ...target, pointId: twin })).toBeNull();
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S3 reads only actual reached immutable root point slots on TS and Rust", async () => {
  const rows = ["nui 1","point P = coordinate(x: 4, y: 6)","const Alias: point = P",
    "const Twin: point = coordinate(x: 4, y: 6)","line UA = segment(start: Alias, end: (0, 0))",
    "line UB = segment(start: (0, 0), end: Twin)","if (false) {", "line Off = segment(start: Alias, end: (0, 0))", "}",
    "const Zero: number = 0", "line Fail = segment(start: Alias, end: (1 / Zero, 0))"];
  const fixture = fixtureFromSource(rows.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const cases = ([[4, "Alias", "start"], [5, "Twin", "end"], [10, "Alias", "start"]] as const)
    .map(([line, token, endpoint]) => {
      const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: rows[line]!.indexOf(token) });
      expect(target?.occurrence).toBeDefined();
      expect(target?.endpoint).toBe(endpoint);
      expect(doc.geometryInputTargetsByElementId?.get(target!.elementId)?.get(`${endpoint}Point`))
        .toMatchObject({ kind: "geometryValue", occurrence: target!.occurrence, sourceText: token });
      return { target: target!, endpoint };
    });
  const a = cases[0]!.target.occurrence!, b = cases[1]!.target.occurrence!;
  expect(a.sourceStatementId).not.toBe(b.sourceStatementId);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const limit of [undefined, 0]) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const payloads = [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
      for (const payload of payloads) {
        const result = evaluationPayloadToResult(payload);
        expect(result.preMutationGeometry?.has(fixture.elements.find(e=>e.name==="Off")!.id)).not.toBe(true);
        // A pure const publication alone cannot prove the limited consumer executed.
        expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(b))).toMatchObject({ occurrence: b, value: { x: 4, y: 6 } });
        if (limit === undefined) {
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(a))).toMatchObject({ occurrence: a, value: { x: 4, y: 6 } });
          expect(result.errors.some(error => error.elementId === cases[2]!.target.elementId)).toBe(true);
        }
        for (const [i, { target, endpoint }] of cases.entries()) {
          const reached = limit === undefined && i < 2;
          if (reached) expect(result.preMutationGeometry?.get(target.elementId)).toMatchObject({
            [`${endpoint}PointId`]: null, [endpoint]: { elementId: `${target.elementId}:${endpoint}`, x: 4, y: 6 }
          });
          expect(segmentPointOperandEvaluationResultRows(result, target)).toEqual(reached ? [
            { field: "coordinates", value: [4, 6] }, { field: "x", value: 4 }, { field: "y", value: 6 }
          ] : null);
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S4 reads direct final, base, and exact authored prefix endpoints on both engines", async () => {
  const lines = ["nui 1", "point P = coordinate(x: 4, y: 6)", "line Base = segment(start: P, end: (5, 7))",
    "line Before = segment(start: Base#start, end: (0, 0))", "move Base(from: (0, 0), to: (10, 20))",
    "line After = segment(start: (0, 0), end: Base#end)", "reverse Base()"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const staged of [false, true]) {
      const source = staged ? lines : lines.slice(0, 4);
      const fixture = fixtureFromSource(source.join("\r\n"), true), doc = fixture.compiled!.doc;
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const cases = staged ? [[3, "Base#start", "start", 4, 6, "base"], [5, "Base#end", "end", 15, 27, "$prefix:4"]] as const
        : [[3, "Base#start", "start", 4, 6, "final"]] as const;
      const opts = optionsFor(fixture);
      expect(canUseRustEvaluationForElements(fixture.elements, opts)).toBe(true);
      const results = [evaluateElementsReferencePayload(fixture.elements, opts),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts))].map(payload => evaluationPayloadToResult(payload));
      for (const [line, token, endpoint, x, y, stage] of cases) {
        const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: source[line]!.indexOf(token) + 4 });
        const sourceId = fixture.elements.find(element => element.name === "Base")!.id;
        expect(target).toMatchObject({ endpoint, derived: { sourceId, pointKey: endpoint, stagePath: [stage] } });
        for (const result of results) {
          expect(result.errors).toEqual([]);
          expect(result.preMutationGeometry?.get(target!.elementId)).toMatchObject({
            [`${endpoint}PointId`]: staged ? null : sourceId,
            [endpoint]: { elementId: `${staged ? target!.elementId : sourceId}:${endpoint}`, x, y }
          });
          if (staged) expect(result.computedGeometry.get(sourceId)).toMatchObject({
            start: { x: 15, y: 27 }, end: { x: 14, y: 26 }
          });
          expect(segmentPointOperandEvaluationResultRows(result, target!)).toEqual([
            { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
          ]);
          expect(segmentPointOperandEvaluationResultRows({ ...result, evaluatedElementIds: new Set([sourceId]) }, target!)).toBeNull();
          if (stage === "base") expect(segmentPointOperandEvaluationResultRows({
            ...result, preMutationGeometry: new Map([...result.preMutationGeometry!].filter(([id]) => id !== sourceId))
          }, target!)).toBeNull();
          if (stage.startsWith("$prefix:")) {
            const publication = new Map(result.transformationStageGeometry);
            publication.set(transformationStageKey(sourceId, undefined, [stage]), result.computedGeometry.get(sourceId)!);
            expect(segmentPointOperandEvaluationResultRows({ ...result, transformationStageGeometry: publication }, target!)).toBeNull();
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S5 uses actual per-construction input slots on real Rust and TS", async () => {
  const lines = ["nui 1", "point Origin = coordinate(x: 4, y: 6)", "point Twin = coordinate(x: 4, y: 6)",
    "point Far = coordinate(x: 11, y: 15)", "point Mid = coordinate(x: 7, y: 9)",
    "line L = polar(start: Origin, angle: 45, length: 20)",
    "arc A = arc(center: Twin, radius: 5, start: 0, end: 90)",
    "curve C = bezier(start: Origin, end: Far, intermediates: [knot(point: Mid, angle: 45, incoming: 3, outgoing: 5)])",
    "move [L, A, C](from: (0, 0), to: (20, 40))",
    "if (false) {", "line Off = polar(start: Origin, angle: 45, length: 20)", "}"];
  const fixture = fixtureFromSource(lines.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const payloads = [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
    for (const payload of payloads) {
      const result = evaluationPayloadToResult(payload);
      expect(result.preMutationGeometry?.has(fixture.elements.find(e=>e.name==="Off")!.id)).not.toBe(true);
        expect(result.errors).toEqual([]);
      for (const [line, endpoint, name, form, x, y] of [[5,"start","Origin","polar",4,6], [6,"center","Twin","arc",4,6],
        [7,"start","Origin","bezier",4,6], [7,"end","Far","bezier",11,15]] as const) {
        const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: lines[line]!.indexOf(name) });
        const pointId = fixture.elements.find(element => element.name === name)!.id;
        expect(target).toMatchObject({ pointId, endpoint, consumerForm: form });
        if (!target?.consumerForm) throw new Error("missing extra construction point target");
        const pre = result.preMutationGeometry?.get(target.elementId);
        const final = result.computedGeometry.get(target.elementId);
        if (line === 9) {
          expect(pre).toBeUndefined();
          expect(segmentPointOperandEvaluationResultRows(result, target!)).toBeNull();
          continue;
        }
        const currentPoint = (geometry: typeof pre) => {
          if (geometry?.kind === "bezierCurve") {
            expect(geometry.segments).toHaveLength(2);
            return endpoint === "start" ? geometry.segments[0]!.start : geometry.segments[1]!.end;
          }
          return geometry?.kind === "arcLine" ? geometry.center : geometry?.kind === "line" ? geometry.start : undefined;
        };
        expect(currentPoint(pre)).toMatchObject({
          x, y, elementId: form === "polar" ? `${target!.elementId}:start` : pointId
        });
        expect(currentPoint(final)).toMatchObject({ x: x + 20, y: y + 40 });
        if (pre?.kind === "arcLine") expect(pre.start.elementId).not.toBe(pointId);
        expect(segmentPointOperandEvaluationResultRows(result, target!)).toEqual([
          { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
        ]);
        if (name !== "Far") {
          const twinId = fixture.elements.find(element => element.name === (name === "Twin" ? "Origin" : "Twin"))!.id;
          expect(segmentPointOperandEvaluationResultRows(result, { ...target, pointId: twinId })).toBeNull();
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S6 keeps distinct chained and polar const occurrences in real reached segment slots", async () => {
  const rows = ["nui 1", "point P = coordinate(x: 4, y: 6)", "const Alias: point = P",
    "const Via: point = Alias", "const ViaAgain: point = Via", "const Stable: point = coordinate(x: 4, y: 6)",
    "const Same: point = Stable", "const Polar: point = polar(from: ViaAgain, angle: 0, distance: 10)",
    "line Shared = segment(start: ViaAgain, end: Polar)", "line Control = segment(start: (0, 0), end: Same)",
    "if (false) {", "line Off = segment(start: ViaAgain, end: Polar)", "}"];
  const fixture = fixtureFromSource(rows.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc = fixture.compiled!.doc;
  const cases = ([[8,"ViaAgain","start",4], [8,"Polar","end",14], [9,"Same","end",4]] as const)
    .map(([line, name, endpoint, x]) => {
      const target = queryDslSegmentPointOperandEvaluationResult(doc, { line, character: rows[line]!.indexOf(name) + 1 });
      if (!target?.occurrence) throw new Error("missing existing root point occurrence");
      const index = doc.statements.findIndex(statement => statement.name === name);
      const sid = doc.statementMap!.statementIdByStatementIndex!.get(index);
      expect(target).toMatchObject({ occurrence: { sourceStatementId: sid, instancePath: [] }, endpoint });
      expect(doc.geometryInputTargetsByElementId?.get(target.elementId)?.get(`${endpoint}Point`))
        .toMatchObject({ kind: "geometryValue", occurrence: target.occurrence, geometryType: "point", sourceText: name });
      return { target, endpoint, x };
    });
  const distinct = new Set(cases.map(({ target }) => target.occurrence!.sourceStatementId));
  expect(distinct.size).toBe(3);
  const same = cases[2]!.target.occurrence!;
  const sameKey = geometryValueOccurrenceKey(same);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const limit of [undefined, 0]) {
      const options = { ...optionsFor(fixture), evaluationLimitIndex: limit };
      expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
      const payloads = [evaluateElementsReferencePayload(fixture.elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
      for (const payload of payloads) {
        const evaluation = evaluationPayloadToResult(payload);
        expect(evaluation.preMutationGeometry?.has(fixture.elements.find(e=>e.name==="Off")!.id)).not.toBe(true);
        expect(evaluation.errors).toEqual([]);
        const alternate = evaluation.computedGeometryValues?.get(sameKey);
        for (const [i, {target, endpoint, x}] of cases.entries()) {
          const reached = limit === undefined && i < 3;
          const occurrence = target.occurrence!;
          const occurrenceKey = geometryValueOccurrenceKey(occurrence);
          if (reached) {
            expect(evaluation.computedGeometryValues?.get(occurrenceKey)).toEqual({ occurrence, value: {kind:"point", x, y:6} });
            expect(evaluation.preMutationGeometry?.get(target.elementId)).toMatchObject({
              [`${endpoint}PointId`]: null,
              [endpoint]: { elementId: `${target.elementId}:${endpoint}`, x, y: 6 }
            });
          }
          expect(segmentPointOperandEvaluationResultRows(evaluation, target)).toEqual(reached ? [
            {field:"coordinates",value:[x,6]}, {field:"x",value:x}, {field:"y",value:6}
          ] : null);
          if (i === 0 && reached) {
            expect(alternate).toBeDefined();
            const corrupted = new Map(evaluation.computedGeometryValues).set(occurrenceKey, alternate!);
            expect(segmentPointOperandEvaluationResultRows({ ...evaluation, computedGeometryValues: corrupted }, target)).toBeNull();
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S9 reads the two ordinary line operands only after successful real TS and Rust intersection evaluation", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const disabled of [false, true]) {
      const use = "point Cross = intersection(line1: L, line2: V)";
      const source = ["nui 1", "line L = segment(start: (0, 0), end: (100, 0))",
        "line V = segment(start: (70, -10), end: (70, 10))", use];
      const fixture = fixtureFromSource(source.join("\r\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const options = optionsFor(fixture);
      const elements = disabled ? fixture.elements.map(element => element.name === "V"
        ? { ...element, enabled: false, activity: "disabled" as const } : element) : fixture.elements;
      const results = [evaluateElementsReferencePayload(elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(elements, options))];
      for (const payload of results) {
        const evaluation = evaluationPayloadToResult(payload);
        for (const [name, length] of [["L", 100], ["V", 20]] as const) {
          const target = queryDslOrdinaryConstructionOperandEvaluationResult(fixture.compiled!.doc,
            { line: 3, character: use.indexOf(name) });
          if (target?.consumerForm !== "intersection-line" || !target.lineId) throw new Error("missing exact drawable line operand");
          const terminal = evaluation.preMutationGeometry?.get(target.elementId);
          const rows = ordinaryLineOperandEvaluationResultRows(evaluation, target);
          if (disabled) {
            expect(terminal).toBeUndefined();
            expect(rows).toBeNull();
          } else {
            expect(terminal).toMatchObject({ elementId: target.elementId, kind: "point", x: 70, y: 0 });
            expect(rows?.[0]).toEqual({ field: "length", lengthKind: "line", value: length });
            const input = evaluation.computedGeometry.get(target.lineId)!;
            expect(ordinaryLineOperandEvaluationResultRows({ ...evaluation,
              computedGeometry: new Map(evaluation.computedGeometry).set(target.lineId, { ...input, elementId: "twin" })
            }, target)).toBeNull();
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S10 uses the same default-start line with actual TS and Rust and fails when that line cannot evaluate", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const from of ["L", "L#end"] as const) {
      const use = `point At = onLine(from: ${from}, distance: 20)`;
      const source = ["nui 1", "line Twin = segment(start: (0, 0), end: (100, 0))",
        "line L = segment(start: (0, 0), end: (100, 0))", use];
      const fixture = fixtureFromSource(source.join("\r\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const target = queryDslOrdinaryConstructionOperandEvaluationResult(fixture.compiled!.doc,
        { line: 3, character: use.indexOf("from: ") + "from: ".length });
      if (from === "L#end") expect(target).toMatchObject({ consumerForm: "onLine-endpoint" });
      else expect(target).toMatchObject({ consumerForm: "onLine-line" });
      const point = fixture.elements.find(element => element.name === "At")!;
      for (const disabled of [false, true]) {
        const options = optionsFor(fixture);
        const elements = disabled ? fixture.elements.map(element => element.name === "L"
          ? { ...element, enabled: false, activity: "disabled" as const } : element) : fixture.elements;
        const results = [evaluateElementsReferencePayload(elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(elements, options))];
        for (const payload of results) {
          const evaluation = evaluationPayloadToResult(payload);
          const terminal = evaluation.preMutationGeometry?.get(point.id);
          if (disabled) expect(terminal).toBeUndefined();
          else expect(terminal).toMatchObject({ kind: "point", x: from === "L" ? 20 : 80, y: 0 });
          if (target?.consumerForm === "onLine-line") {
            const rows = ordinaryLineOperandEvaluationResultRows(evaluation, target);
            if (disabled) expect(rows).toBeNull();
            else expect(rows?.[0]).toEqual({ field: "length", value: 100, lengthKind: "line" });
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S11 projects qualified operands of the existing point construction slots in real TS and Rust", async () => {
  const source = ["nui 1", "namespace G {", "  point P = coordinate(x: 4, y: 6)",
    "  point Q = coordinate(x: 14, y: 16)", "}", "namespace Room {", "  namespace G {",
    "    point P = coordinate(x: 8, y: 9)", "  }", "  curve C = bezier(start: G::P, end: ::G::Q)",
    "  point Off = offset(from: G::P, dx: 10, dy: 5)",
    "  point Pol = polar(from: ::G::P, angle: 0, distance: 10)",
    "  point Half = between(start: G::P, end: ::G::Q, ratio: 0.5)", "}"];
  const fixture = fixtureFromSource(source.join("\r\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const options = optionsFor(fixture);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const results = [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
    for (const payload of results) {
      const evaluation = evaluationPayloadToResult(payload);
      for (const [line, spelling, x, y] of [[9, "G::P", 8, 9], [9, "::G::Q", 14, 16], [10, "G::P", 8, 9],
        [11, "::G::P", 4, 6], [12, "G::P", 8, 9], [12, "::G::Q", 14, 16]] as const) {
        const target = queryDslSegmentPointOperandEvaluationResult(fixture.compiled!.doc,
          { line, character: source[line]!.indexOf(spelling) + spelling.length });
        if (!target) throw new Error("missing qualified ordinary point proof");
        expect(segmentPointOperandEvaluationResultRows(evaluation, target)).toEqual([
          { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
        ]);
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S12 projects each proven kind for both consumer forms in actual TS and Rust", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [definition, name, kind, length] of [
      ["line L = polar(start: (0, 0), angle: 0, length: 10)", "L", "line", 10],
      ["arc A = arc(center: (0, 0), radius: 10, start: 0, end: 180)", "A", "arcLine", 10 * Math.PI],
      ["curve B = bezier(start: (0, 4), end: (12, 4))", "B", "bezierCurve", 29.25],
      ["line C = polyline(points: [(0, 4), (5, 5), (12, 4)], closed: false)", "C", "polyline", Math.sqrt(26) + Math.sqrt(50)],
      ["line J = join(paths: [L0, L1], closed: false)", "J", "joinedPath", 12],
      ["line O = offset(sources: [L0], distance: 2, side: @left)", "O", "offsetLine", 6]
    ] as const) {
      const intersection = `point Cross = intersection(line1: ${name}, line2: V)`;
      const onLine = `point At = onLine(from: ${name}, distance: 3)`;
      const source = ["nui 1", "line L0 = segment(start: (0, 2), end: (6, 2))",
        "line L1 = segment(start: (6, 2), end: (12, 2))", "line V = segment(start: (3, -10), end: (3, 15))",
        definition, intersection, onLine];
      const fixture = fixtureFromSource(source.join("\r\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const options = optionsFor(fixture);
      for (const disabled of name === "A" ? [false, true] : [false]) {
        const elements = disabled ? fixture.elements.map(element => element.name === name
          ? { ...element, enabled: false, activity: "disabled" as const } : element) : fixture.elements;
        const results = [evaluateElementsReferencePayload(elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(elements, options))];
        for (const payload of results) {
          const evaluation = evaluationPayloadToResult(payload);
          for (const [line, key, form] of [[5, "line1: ", "intersection-line"], [6, "from: ", "onLine-line"]] as const) {
            const target = queryDslOrdinaryConstructionOperandEvaluationResult(fixture.compiled!.doc, {
              line, character: source[line]!.indexOf(key) + key.length
            });
            if (target?.consumerForm !== form || !target.lineId) throw new Error("missing canonical ordinary drawable input");
            expect(target.publicationKind).toBe(kind);
            const rows = ordinaryLineOperandEvaluationResultRows(evaluation, target);
            if (disabled) {
              expect(rows).toBeNull();
              continue;
            }
            expect(rows?.[0]?.value).toBeCloseTo(length, 4);
            expect(rows).toEqual(drawableEvaluationResultRows(evaluation, target.lineId, [kind]));
            const terminal = evaluation.preMutationGeometry?.get(target.elementId);
            if (!terminal) throw new Error("expected the current consumer terminal");
            expect(terminal.kind).toBe("point");
            const wrongKind = new Map(evaluation.computedGeometry).set(target.lineId, { ...terminal, elementId: target.lineId });
            expect(ordinaryLineOperandEvaluationResultRows({ ...evaluation, computedGeometry: wrongKind }, target)).toBeNull();
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S13 reads the exact final, base and prefix line endpoint in actual TS and Rust", async () => {
  const rows = ["nui 1", "line Base = segment(start: (0, 0), end: (100, 0))",
    "point Before = onLine(from: Base#start, distance: 20)", "move Base(from: (0, 0), to: (10, 20))",
    "point After = onLine(from: Base#end, distance: 20)", "reverse Base()"];
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const staged of [false, true]) {
      const fixture = fixtureFromSource((staged ? rows : rows.slice(0, 3)).join("\r\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      for (const evaluationLimitIndex of [undefined, 1]) {
        const options = { ...optionsFor(fixture), evaluationLimitIndex };
        const results = [evaluateElementsReferencePayload(fixture.elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, options))];
        for (const payload of results) {
          const evaluation = evaluationPayloadToResult(payload);
          for (const [line, stage, x, y, outX] of [
            [2, staged ? "base" : "final", 0, 0, 20],
            ...(staged ? [[4, "$prefix:3", 110, 20, 90] as const] : [])
          ] as const) {
            const target = queryDslSegmentPointOperandEvaluationResult(fixture.compiled!.doc, {
              line, character: rows[line]!.indexOf("#")
            });
            if (target?.consumerForm !== "onLine-endpoint") throw new Error("expected exact onLine endpoint");
            expect(target.derived.stagePath).toEqual([stage]);
            const result = segmentPointOperandEvaluationResultRows(evaluation, target);
            if (evaluationLimitIndex !== undefined) {
              expect(result).toBeNull();
              continue;
            }
            expect(evaluation.preMutationGeometry?.get(target.elementId))
              .toMatchObject({ kind: "point", x: outX, y });
            expect(result).toEqual([
              { field: "coordinates", value: [x, y] }, { field: "x", value: x }, { field: "y", value: y }
            ]);
            if (stage === "$prefix:3") {
              const key = transformationStageKey(target.derived.sourceId, undefined, target.derived.stagePath);
              const publication = evaluation.transformationStageGeometry?.get(key);
              if (!publication) throw new Error("expected the exact prefix publication");
              const layer = new Map(evaluation.transformationStageGeometry).set(key, { ...publication, elementId: "same-coordinates-but-other-line" });
              expect(segmentPointOperandEvaluationResultRows({ ...evaluation, transformationStageGeometry: layer }, target)).toBeNull();
            }
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S14 requires the actual pure line occurrence and successful consumer in real TS and Rust", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const type of ["line", "path"]) {
      const source = ["nui 1", "line Equal = segment(start: (0, 3), end: (10, 3))", "point Seed = coordinate(x: 0, y: 3)",
        "line V = segment(start: (3, 0), end: (3, 15))", `const Beam: ${type} = segment(start: Seed, end: (10, 3))`,
        `const Twin: ${type === "line" ? "path" : "line"} = segment(start: (0, 3), end: (10, 3))`,
        "line Use = segment(start: Beam#start, end: (13, 5))", "point Cross = intersection(line1: Beam, line2: V)",
        "point At = onLine(from: Beam#end, distance: 2)"];
      const fixture = fixtureFromSource(source.join("\r\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const doc = fixture.compiled!.doc;
      const beam = doc.statementMap!.statementIdByStatementIndex!.get(4)!;
      const twin = doc.statementMap!.statementIdByStatementIndex!.get(5)!;
      const key = geometryValueOccurrenceKey({ sourceStatementId: beam, instancePath: [] });
      const otherKey = geometryValueOccurrenceKey({ sourceStatementId: twin, instancePath: [] });
      for (const disabled of [false, true]) {
        const options = optionsFor(fixture);
        const elements = disabled ? fixture.elements.map(element => element.name === "Seed"
          ? { ...element, enabled: false, activity: "disabled" as const } : element) : fixture.elements;
        const results = [evaluateElementsReferencePayload(elements, options),
          await rust.evaluateInput(buildRustEvaluationInput(elements, options))];
        for (const payload of results) {
          const evaluation = evaluationPayloadToResult(payload);
          const other = evaluation.computedGeometryValues?.get(otherKey);
          expect(other?.value.kind).toBe("line");
          for (const [line, spelling, firstValue] of [[6, "Beam#start", [0, 3]], [7, "Beam", 10], [8, "Beam#end", [10, 3]]] as const) {
            const target = queryDslOrdinaryConstructionOperandEvaluationResult(doc, { line, character: source[line]!.indexOf(spelling) });
            if (!target || !("lineOccurrence" in target) || !target.lineOccurrence) throw new Error("expected typed value proof");
            expect(target.lineOccurrence.sourceStatementId).toBe(beam);
            const read = (input: typeof evaluation) => "publicationKind" in target
              ? ordinaryLineOperandEvaluationResultRows(input, target) : segmentPointOperandEvaluationResultRows(input, target);
            if (disabled) {
              expect(evaluation.computedGeometryValues?.get(key)).toBeUndefined();
              expect(read(evaluation)).toBeNull();
            } else {
              expect(read(evaluation)?.[0]?.value).toEqual(firstValue);
              const actual = evaluation.computedGeometryValues?.get(key);
              if (!actual || !other) throw new Error("expected both distinct line occurrences");
              const wrong = new Map(evaluation.computedGeometryValues).set(key, { occurrence: other.occurrence, value: actual.value });
              expect(read({ ...evaluation, computedGeometryValues: wrong })).toBeNull();
            }
          }
        }
      }
    }
  } finally { await rust.dispose(); }
});

it("#2200 S13 refuses truly disabled input and a reached onLine error despite a current finite source endpoint", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const disabled of [true, false]) {
      const source = ["nui 1", `line L = segment(start: (0, 0), end: (${disabled ? 10 : 0}, 0))`,
        "point At = onLine(from: L#start, distance: 20)"];
      const fixture = fixtureFromSource(source.join("\n"), true);
      expect(fixture.compiled!.diagnostics).toEqual([]);
      const target = queryDslSegmentPointOperandEvaluationResult(fixture.compiled!.doc, {
        line: 2, character: source[2]!.indexOf("#")
      });
      if (target?.consumerForm !== "onLine-endpoint") throw new Error("expected exact authored source endpoint before runtime");
      const options = optionsFor(fixture);
      const elements = disabled ? fixture.elements.map(element => element.id === target.derived.sourceId
        ? { ...element, enabled: false, activity: "disabled" as const } : element) : fixture.elements;
      const payloads = [evaluateElementsReferencePayload(elements, options),
        await rust.evaluateInput(buildRustEvaluationInput(elements, options))];
      for (const payload of payloads) {
        const evaluation = evaluationPayloadToResult(payload);
        expect(evaluation.preMutationGeometry?.has(target.elementId)).toBe(false);
        expect(evaluation.computedGeometry.has(target.elementId)).toBe(false);
        expect(segmentPointOperandEvaluationResultRows(evaluation, target)).toBeNull();
        const owner = evaluation.computedGeometry.get(target.derived.sourceId);
        if (disabled) {
          expect(evaluation.effectiveEnabledElementIds?.has(target.derived.sourceId)).toBe(false);
          expect(owner).toBeUndefined();
        } else {
          expect(owner).toMatchObject({ kind: "line", elementId: target.derived.sourceId, length: 0,
            start: { x: 0, y: 0 }, end: { x: 0, y: 0 } });
          expect(evaluation.errors.some(error => error.elementId === target.elementId)).toBe(true);
        }
      }
    }
  } finally { await rust.dispose(); }
});


it.each([1,5].flatMap(depth => [false,true].map(branch => ({depth,branch}))))("inspects real ordered namespace consts at depth $depth (branch=$branch)", async ({depth,branch})=>{
  const rows = ["nui 1",...Array.from({length:depth},(_,i)=>`namespace Outer${i} {`),
    "for i in range(min:5,max:6,step:1) {", ...(branch?["if (i > 5) {"]:[]),
    ...Array.from({length:depth},(_,i)=>`namespace Local${i} {`),
    "const v: number = i + 12", "point Probe = coordinate(x:v,y:0)",
    ...Array.from({length:depth},()=>"}"), ...(branch?["}"]:[]),"}",...Array.from({length:depth},()=>"}")];
  const fixture=fixtureFromSource(rows.join("\n"),true);
  const target=queryDslLocalRangeInspectionSite(fixture.compiled!.doc,{line:rows.findIndex(row=>row.startsWith("const v")),character:6});
  expect(target?.selected).toMatchObject({kind:"const-name",lexical:{kind:"namespace",...(branch?{conditional:{branch:"then"}}:{})}});
  if(!target)throw new Error("missing namespace const target");
  const options={...optionsFor(fixture),localLoopInspectionSelector:localLoopInspectionSelectorFor(target)};
  const result=evaluateElementsReferencePayload(fixture.elements,options);
  expect(result.errors).toEqual([]);
  expect(result.localLoopInspectionResult).toMatchObject({status:"complete",rows:(branch?[18]:[17,18]).map(value=>({value:{kind:"number",value}}))});
  const path=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof path!=="string"||!isAbsolute(path))throw new Error("missing native stdio binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:path});
  try {
    const input=buildRustEvaluationInput(fixture.elements,options);
    const native=await rust.evaluateInput(input);
    expect(native.localLoopInspectionResult).toEqual(result.localLoopInspectionResult);
    const ordinary=await rust.evaluateInput(buildRustEvaluationInput(fixture.elements,optionsFor(fixture)));
    const {localLoopInspectionResult, ...unchanged}=native;
    expect(localLoopInspectionResult).toBeDefined();
    expect(unchanged).toEqual(ordinary);
    if(target.selected.kind!=="const-name" || !target.selected.lexical)throw new Error("missing exact lexical owner");
    const selector={...localLoopInspectionSelectorFor(target),selected:{...target.selected,lexical:{...target.selected.lexical,scopeId:"namespace:wrong"}}};
    expect(await rust.evaluateInput({...input,inspectionSelector:{mode:"localRange",selector}})).toEqual(ordinary);
  } finally { await rust.dispose(); }
});

it("#2169 S0/S1 proves the closed authored constructor carrier and reached observer matrix with direct N query", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const config = "record Config(amount: number, flag: boolean, label: string)";
  const left = 'Config(amount: 5 + 7, flag: false, label: "")';
  const right = (amount: string) => 'Config(amount: '+amount+', flag: true, label: "other")';
  const cases = [
    {id:"D",defs:[config],type:"Config",expression:left,chosen:0,values:[[12,5,7]],leaf:"amount"},
    {id:"N",defs:["record Size(value: number)","record Pair(size: Size)"],type:"Pair",expression:"Pair(size: Size(value: 40 + 2))",chosen:0,values:[[42,40,2]],leaf:"value"},
    ...([["I1",true,"8 - 4",[4,8,4]],["I2",false,"8 - 4",[4,8,4]],["I3",true,"6 + 6",[12,6,6]],["I4",false,"6 + 6",[12,6,6]]] as const).map(([id,condition,amount,other])=>({
      id,defs:[config],type:"Config",expression:`if (${condition}) { ${left} } else { ${right(amount)} }`,chosen:condition?0:1,values:[[12,5,7],other],leaf:"amount"
    })),
    ...([["M1","left"],["M2","right"]] as const).map(([id,picked])=>({
      id,defs:[config,`const picked: choice(left, right) = @${picked}`],type:"Config",expression:`match picked { @left => ${left} @right => ${right("0")} }`,chosen:picked==="left"?0:1,values:[[12,5,7],[0]],leaf:"amount"
    })),
    ...([["O1","7"],["O2","none"]] as const).map(([id,picked])=>({
      id,defs:[config,`const picked: number? = ${picked}`],type:"Config",expression:`match picked { some value => Config(amount: value + 3, flag: false, label: "") none => ${right("0")} }`,chosen:picked==="7"?0:1,values:[[10,7,3],[0]],leaf:"amount"
    }))
  ];
  try {
    for (const carry of [false,true]) for (const shape of cases) {
      const line = `const Target: ${shape.type} = ${shape.expression}`;
      const lines = ["nui 1", "record Other(amount: number)", "const OtherValue: Other = Other(amount: 99)", ...shape.defs,
        ...(carry?["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {","next total = total + 1","}"]:[]),line];
      const context = shape.id + " carry=" + carry;
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
      expect(fixture.compiled!.diagnostics,context).toEqual([]);
      const ordered=carry||shape.id!=="D";
      expect(options.bindingVersions?.requiresExecutionOrdering===true,context).toBe(ordered);
      const records=doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
      const definition=(name:string)=>[...records.definitionsByStatementId.values()].find(row=>row.name===name)!;
      const target=[...records.valuesByStatementId.values()].find(row=>row.name==="Target")!;
      const nominal=definition(shape.type);
      const path=shape.id==="N"?[nominal.fields[0]!.identity,definition("Size").fields[0]!.identity]:[nominal.fields[0]!.identity];
      expect(path.map(p=>p.fieldIndex),context).toEqual(shape.id==="N"?[0,0]:[0]);
      expect(target.typeIdentity,context).toBe(nominal.statementId);
      const runtime=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!.rootRecordValuesByStatementId.get(target.statementId)!;
      expect(runtime.target,context).toMatchObject({kind:"recordValue",statementId:target.statementId,typeIdentity:nominal.statementId});
      const typed=runtime.valueExpression!;
      const constructors=typed.kind==="if"?[typed.thenBranch!,typed.elseBranch!]:typed.kind==="match"?typed.arms.map(arm=>arm.expression!):[typed];
      expect(constructors.length,context).toBe(shape.values.length);
      const bindingId=recordScalarBindingIdForPath(target.statementId,path);
      const other=[...records.valuesByStatementId.values()].find(row=>row.name==="OtherValue")!;
      const otherId=recordScalarBindingIdForPath(other.statementId,[definition("Other").fields[0]!.identity]);
      expect(doc.bindingAnalysis!.catalog.bindingsById.has(otherId),context).toBe(true);
      expect(otherId,context).not.toBe(bindingId);
      const binding=doc.bindingAnalysis!.catalog.bindingsById.get(bindingId)!;
      expect(binding,context).toMatchObject({statementIndex:target.statementIndex,resolutionMode:"preResolvedOnly",declaredType:{kind:"number"}});
      const versionId=binding.declarationVersionId!;
      const versions=doc.bindingVersions!;
      expect(versions.versionIdsByBindingId.get(bindingId),context).toEqual([versionId]);
      const version=versions.versionsById.get(versionId)!;
      const root=version.initializer!;
      expect(version,context).toMatchObject({bindingId,kind:"declare",scopeId:binding.effectiveScopeId});
      const program=doc.scalarProgram!.statements.filter(row=>row.bindingId===bindingId);
      expect(program,context).toHaveLength(1);
      expect(program[0]!.sourceOrder,context).toBe(version.sourceOrder);
      expect(program[0]!.declaration.initializer,context).toBe(root);
      if(shape.id==="N")for(const token of ["size","Size"])expect(queryDslEvaluationResult(doc,{line:lines.length-1,character:line.indexOf(token)}),context).toBeNull();
      if(root.kind==="valueIf"||root.kind==="valueMatch")expect(queryDslEvaluationResult(doc,{line:lines.length-1,character:line.indexOf(root.kind==="valueIf"?"if":"match")}),context).toBeNull();
      const base=[evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)];
      for(const payload of base){
        expect(payload.errors,context).toEqual([]);
        expect(payload,context).not.toHaveProperty("inspectionResult");
      }
      const logical=doc.spans.sourceMap.statements.at(-1)!;
      for(const [index,ctor] of constructors.entries()){
        expect(ctor.kind,context).toBe("constructor");
        if(ctor.kind!=="constructor")throw Error(context+" nonconstructor");
        const outer=ctor.constructor.fields[0]!;
        expect(outer.field,context).toEqual(path[0]);
        const nested=outer.valueExpression?.kind==="record"?outer.valueExpression.expression:null;
        const field=shape.id==="N"&&nested?.kind==="constructor"?nested.constructor.fields[0]!:outer;
        expect(field.field,context).toEqual(path.at(-1));
        expect(field.fieldName,context).toBe(shape.leaf);
        expect(field.defaultOrigin,context).toBeUndefined();
        const physical=physicalSpanForLogicalRange(doc.spans.sourceMap,logical,field.labelSpan)!;
        expect(physical.segments.map(x=>doc.spans.sourceMap.source.slice(x.from,x.to)),context).toEqual([shape.leaf]);
        const valuePhysical=physicalSpanForLogicalRange(doc.spans.sourceMap,logical,field.valueSpan)!;
        expect(valuePhysical.segments.map(x=>doc.spans.sourceMap.source.slice(x.from,x.to)).join(" "),context).toBe(field.value);
        const branch=root.kind==="valueIf"?index===0?root.thenBranch:root.elseBranch:root.kind==="valueMatch"?root.arms[index]!.expression:root;
        const role: Extract<ScalarInspectionSelector,{ownerKind?:never}>["targetPath"]=root.kind==="valueIf"?[{role:index===0?"then":"else"}]:root.kind==="valueMatch"?[{role:"arm",index}]:[];
        expect(branch.span,context).toEqual(field.valueSpan);
        const address={bindingId,sourceOrder:version.sourceOrder,rootSpan:root.span,targetPath:role,targetSpan:branch.span};
        const selector=ordered?{...address,mode:"ordered" as const,versionId,statementId:versionId}:{...address,mode:"ordinary" as const};
        const requested={...options,inspectionSelector:selector};
        const payloads=[evaluateElementsReferencePayload(fixture.elements,requested),await rust.evaluate(fixture.elements,requested)];
        for(const [i,payload] of payloads.entries()){
          const {inspectionResult,...unchanged}=payload;
          expect(unchanged,context).toEqual(base[i]);
          expect(inspectionResult?.selector,context).toEqual(selector);
          if(index!==shape.chosen){expect(inspectionResult,context).toMatchObject({status:"unavailable",reason:"not-provable"});continue;}
          expect(inspectionResult?.status,context).toBe("ok");
          if(inspectionResult?.status!=="ok")throw Error(context+" missing capture");
          expect(inspectionResult.ownerRoot,context).toEqual({kind:"number",value:shape.values[index]![0]});
          expect(inspectionResult.nodes.map(row=>row.value.value),context).toEqual(shape.values[index]);
          // Capture paths are relative to the selected subtree; the echoed selector retains the branch role.
          expect(inspectionResult.nodes[0]?.path,context).toEqual([]);
          expect(inspectionResult.nodes[0]?.span,context).toEqual(branch.span);
          const proof={owner:{bindingId,versionId,statementId:versionId,type:"number" as const},token:physical.segments[0]!,
            expression:logical.logicalText.slice(branch.span.start,branch.span.end),requiresExecutionOrdering:ordered,requiresPublicBinding:true as const,
            authored:{node:branch,logical},selector};
          const result=evaluationPayloadToResult(payload);
          const terminal=readDslEvaluationResult(proof,result);
          expect(terminal,context).toEqual({kind:"number",value:shape.values[index]![0]});
          const rows=readDslScalarInspectionRows(doc,proof,inspectionResult,terminal!)!;
          expect(rows.map(row=>row.value.value),context).toEqual(shape.values[index]);
          expect(rows[0]?.expression,context).toBe(field.value);
          for(const echo of [
            {...selector,bindingId:otherId},
            {...selector,sourceOrder:selector.sourceOrder+1},
            {...selector,targetSpan:{start:selector.targetSpan.start+1,end:selector.targetSpan.end}},
            ...(selector.mode==="ordered"?[{...selector,versionId:"wrong-version"},{...selector,statementId:"wrong-statement"}]:[]),
            ...(role.length?[{...selector,targetPath:root.kind==="valueIf"?[{role:index===0?"else" as const:"then" as const}]:
              [{role:"arm" as const,index:1-index}]}]:[])
          ])expect(readDslScalarInspectionRows(doc,proof,{...inspectionResult,selector:echo},terminal!),context).toBeNull();
        }
        expect(payloads[0].inspectionResult,context).toEqual(payloads[1].inspectionResult);
        if(index===shape.chosen){
          // Each child token selects its own actual subtree, not the Record or
          // the whole field; wrong role/span/version receipts cannot observe it.
          if(branch.kind==="binary"){
            for(const [childRole,child,value] of [["left",branch.left,shape.values[index]![1]],["right",branch.right,shape.values[index]![2]]] as const){
              const childSelector={...selector,targetPath:[...role,{role:childRole}],targetSpan:child.span};
              const childOptions={...options,inspectionSelector:childSelector};
              for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,childOptions),await rust.evaluate(fixture.elements,childOptions)].entries()){
                const {inspectionResult,...unchanged}=payload;
                expect(unchanged,context).toEqual(base[i]);
                expect(inspectionResult,context).toMatchObject({selector:childSelector,status:"ok",nodes:[{path:[],span:child.span,value:{kind:"number",value}}]});
              }
            }
          }
          for(const wrong of [
            {...selector,targetPath:[{role:"condition" as const}]},
            {...selector,targetSpan:role.length?root.span:{start:branch.span.start+1,end:branch.span.end}},
            {...selector,bindingId:"wrong-slot"},
            ...(selector.mode==="ordered"?[{...selector,versionId:"wrong-version"}]:[])
          ]){
            const bad={...options,inspectionSelector:wrong};
            for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,bad),await rust.evaluate(fixture.elements,bad)].entries()){
              const {inspectionResult,...unchanged}=payload;
              expect(unchanged,context).toEqual(base[i]);
              expect(inspectionResult,context).toMatchObject({status:"unavailable",reason:"not-provable"});
            }
          }
        }
        // Required boolean/string leaves (including false and empty string)
        // retain independent field owners and the same reached branch proof.
        if(shape.id!=="N"){
          for(const [fieldIndex,expected] of [[1,index!==0],[2,index===0?"":"other"]] as const){
            const leaf=ctor.constructor.fields[fieldIndex]!;
            const identity=nominal.fields[fieldIndex]!.identity;
            expect(leaf.field,context).toEqual(identity);
            expect(leaf.defaultOrigin,context).toBeUndefined();
            const leafId=recordScalarBindingIdForPath(target.statementId,[identity]);
            const leafSlot=doc.bindingAnalysis!.catalog.bindingsById.get(leafId)!;
            const leafVersionId=leafSlot.declarationVersionId!;
            const leafVersion=versions.versionsById.get(leafVersionId)!;
            const leafRoot=leafVersion.initializer!;
            const leafNode=leafRoot.kind==="valueIf"?index===0?leafRoot.thenBranch:leafRoot.elseBranch:leafRoot.kind==="valueMatch"?leafRoot.arms[index]!.expression:leafRoot;
            expect(leafNode.span,context).toEqual(leaf.valueSpan);
            const leafAddress={bindingId:leafId,sourceOrder:leafVersion.sourceOrder,rootSpan:leafRoot.span,targetPath:role,targetSpan:leafNode.span};
            const leafSelector=ordered?{...leafAddress,mode:"ordered" as const,versionId:leafVersionId,statementId:leafVersionId}:{...leafAddress,mode:"ordinary" as const};
            const leafOptions={...options,inspectionSelector:leafSelector};
            for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,leafOptions),await rust.evaluate(fixture.elements,leafOptions)].entries()){
              const {inspectionResult,...unchanged}=payload;
              expect(unchanged,context).toEqual(base[i]);
              if(index!==shape.chosen)expect(inspectionResult,context).toMatchObject({status:"unavailable"});
              else expect(inspectionResult,context).toMatchObject({selector:leafSelector,status:"ok",ownerRoot:{kind:typeof expected,value:expected},
                nodes:[{path:[],span:leafNode.span,value:{kind:typeof expected,value:expected}}]});
            }
          }
        }
        // The independent carrier oracle remains. N now must be selected by
        // the actual product query; branch I/M/O remain deliberately RED.
        const query=queryDslEvaluationResult(doc,{line:lines.length-1,character:field.labelSpan.start});
        if(shape.id==="D"||shape.id==="N")expect(query?.selector,context).toEqual(selector);
        else expect(query,context).toBeNull();
        if(shape.id==="N"){
          expect(query,context).toMatchObject({owner:{bindingId,versionId,statementId:versionId,type:"number"},
            requiresPublicBinding:true,token:physical.segments[0],expression:field.value});
          if(!query?.selector)throw Error(context+" missing N product selection");
          const actual={...options,inspectionSelector:query.selector};
          for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,actual),await rust.evaluate(fixture.elements,actual)].entries()){
            const {inspectionResult,...unchanged}=payload;
            expect(unchanged,context).toEqual(base[i]);
            const evaluated=evaluationPayloadToResult(payload);
            const terminal=readDslEvaluationResult(query,evaluated);
            expect(terminal,context).toEqual({kind:"number",value:42});
            expect(readDslEvaluationResult(query,{...evaluated,computedScalarBindings:undefined}),context).toBeNull();
            expect(readDslEvaluationResult(query,{...evaluated,computedScalarBindingVersions:undefined}),context).toBeNull();
            expect(readDslScalarInspectionRows(doc,query,inspectionResult,terminal!)?.map(row=>row.value.value),context).toEqual([42,40,2]);
          }
        }
        // Independent authored child-token admission, including the
        // non-selected branch, is not implied by the label query control.
        const tokenCases=branch.kind==="binary"?[
          {offset:branch.left.span.start,path:[...role,{role:"left" as const}],span:branch.left.span},
          {offset:line.indexOf(branch.operator,branch.left.span.end),path:role,span:branch.span},
          {offset:branch.right.span.start,path:[...role,{role:"right" as const}],span:branch.right.span}
        ]:[{offset:branch.span.start,path:role,span:branch.span}];
        for(const tokenCase of tokenCases){
          expect(tokenCase.offset,context).toBeGreaterThanOrEqual(branch.span.start);
          expect(tokenCase.offset,context).toBeLessThan(branch.span.end);
          const byToken=queryDslEvaluationResult(doc,{line:lines.length-1,character:tokenCase.offset});
          if(shape.id==="D"||shape.id==="N")expect(byToken?.selector,context).toEqual({...selector,targetPath:tokenCase.path,targetSpan:tokenCase.span});
          else expect(byToken,context).toBeNull();
          if(shape.id==="N"){
            if(!byToken?.selector)throw Error(context+" missing N product token selection");
            const expected=tokenCase.path[0]?.role==="left"?40:tokenCase.path[0]?.role==="right"?2:42;
            const request={...options,inspectionSelector:byToken.selector};
            for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,request),await rust.evaluate(fixture.elements,request)].entries()){
              const {inspectionResult,...unchanged}=payload;
              expect(unchanged,context).toEqual(base[i]);
              const terminal=readDslEvaluationResult(byToken,evaluationPayloadToResult(payload));
              expect(terminal,context).toEqual({kind:"number",value:42});
              const rows=readDslScalarInspectionRows(doc,byToken,inspectionResult,terminal!);
              expect(rows?.map(row=>row.value.value),context).toEqual(expected===42?[42,40,2]:[expected]);
            }
          }
        }
      }
    }
  } finally { await rust.dispose(); }
},90_000);

it("#2169 N actual failed nested initializer does not publish a selected value",async()=>{
  const line="const Target: Pair = Pair(size: Size(value: 1 / 0))";
  const fixture=fixtureFromSource(["nui 1","record Size(value: number)","record Pair(size: Size)",line].join("\n"),true);
  const doc=fixture.compiled!.doc;
  const query=queryDslEvaluationResult(doc,{line:3,character:line.indexOf("value:")});
  if(!query?.selector)throw Error("Missing actual nested failure selection");
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing immutable Rust stdio binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const options=optionsFor(fixture);
    const base=[evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)];
    const selected={...options,inspectionSelector:query.selector};
    for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,selected),await rust.evaluate(fixture.elements,selected)].entries()){
      const {inspectionResult,...unchanged}=payload;
      expect(unchanged).toEqual(base[i]);
      const evaluated=evaluationPayloadToResult(payload);
      expect(readDslEvaluationResult(query,evaluated)).toBeNull();
      expect(evaluated.computedScalarBindingVersions?.get(query.owner.versionId)).toMatchObject({
        status:"poisoned",evaluation:{status:"error",issueCode:"evaluation-divide-by-zero"}});
      expect(inspectionResult).toMatchObject({selector:query.selector,status:"unavailable",reason:"not-provable"});
    }
  }finally{await rust.dispose();}
},90_000);

it.each([99,7])("#2169 N actual authored reference never borrows the equal-name sibling owner (donor=%s)",async donorValue=>{
  const lines=["nui 1","record Size(value:number)","record Pair(size:Size)","namespace B {",`const x:number=${donorValue}`,
    "const Other:Pair=Pair(size:Size(value:x+2))","}","namespace A {","const x:number=7",
    "const Target:Pair=Pair(size:Size(value:x+2))","}"];
  const fixture=fixtureFromSource(lines.join("\n"),true,true);
  const doc=fixture.compiled!.doc;
  const query=(candidate:typeof doc,line:number,token:string)=>queryDslEvaluationResult(candidate,{line,character:lines[line]!.indexOf(token)});
  const target=query(doc,9,"value:"),child=query(doc,9,"x+2"),other=query(doc,5,"value:");
  if(!target?.selector||!child?.selector||!other?.selector)throw Error("Missing actual authored reference proof");
  const versions=doc.bindingVersions!,program=doc.scalarProgram!,analysis=doc.bindingAnalysis!;
  const version=versions.versionsById.get(target.owner.versionId)!;
  const root=version.initializer,foreign=versions.versionsById.get(other.owner.versionId)?.initializer;
  if(root?.kind!=="binary"||root.left.kind!=="reference"||foreign?.kind!=="binary"||foreign.left.kind!=="reference")
    throw Error("Missing independent actual same-name scalar references");
  expect(root.left.name).toBe(foreign.left.name);
  expect(root.left.bindingId).not.toBe(foreign.left.bindingId);
  const forged={...root,left:{...root.left,bindingId:foreign.left.bindingId}};
  const fakeVersion={...version,initializer:forged};
  const coherent={...doc,bindingVersions:{...versions,
    versionsById:new Map(versions.versionsById).set(version.id,fakeVersion),
    versions:versions.versions.map(row=>row.id===version.id?fakeVersion:row)},
    scalarProgram:{...program,statements:program.statements.map(row=>row.bindingId===target.owner.bindingId?
      {...row,declaration:{...row.declaration,initializer:forged}}:row)}};
  for(const token of ["value:","x+2","+","2)"])expect(query(coherent,9,token)).toBeNull();
  expect(query(coherent,5,"value:")).toEqual(other);
  const edges=analysis.graph.edgesByFromBindingId.get(target.owner.bindingId)!;
  const edge=edges[0]!;
  expect(edges).toHaveLength(1);
  for(const changed of [[],[edge,edge],[{...edge,toBindingId:foreign.left.bindingId!}],
    [{...edge,reference:{...edge.reference,fromBindingId:other.owner.bindingId}}],
    [{...edge,reference:{...edge.reference,span:null}}],
    [{...edge,reference:{...edge.reference,occurrenceIndex:1}}]]){
    const candidate={...doc,bindingAnalysis:{...analysis,graph:{...analysis.graph,
      edgesByFromBindingId:new Map(analysis.graph.edgesByFromBindingId).set(target.owner.bindingId,changed)}}};
    expect(query(candidate,9,"value:")).toBeNull();
    expect(query(candidate,9,"x+2")).toBeNull();
    expect(query(candidate,5,"value:")).toEqual(other);
  }
  const semantic=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!;
  const targetId=doc.statementMap!.statementIdByStatementIndex!.get(9)!;
  const otherId=doc.statementMap!.statementIdByStatementIndex!.get(5)!;
  const actual=semantic.rootRecordValuesByStatementId.get(targetId)!;
  const donor=semantic.rootRecordValuesByStatementId.get(otherId)!;
  const outer=actual.valueExpression,otherOuter=donor.valueExpression;
  if(outer?.kind!=="constructor"||otherOuter?.kind!=="constructor")throw Error("Missing canonical source constructors");
  const field=outer.constructor.fields[0]!,foreignField=otherOuter.constructor.fields[0]!;
  const nested=field.valueExpression,foreignNested=foreignField.valueExpression;
  if(nested?.kind!=="record"||nested.expression?.kind!=="constructor"||
      foreignNested?.kind!=="record"||foreignNested.expression?.kind!=="constructor")throw Error("Missing canonical nested source constructors");
  const inner=nested.expression;
  const leaf=inner.constructor.fields[0]!,foreignLeaf=foreignNested.expression.constructor.fields[0]!;
  const expression=leaf.expression,foreignExpression=foreignLeaf.expression;
  if(!expression||!foreignExpression)throw Error("Missing actual source references");
  const ownReference=expression.references[0]!,foreignReference=foreignExpression.references[0]!;
  for(const references of [[],[ownReference,ownReference],[{...ownReference,target:foreignReference.target}],
    [{...ownReference,nameSpan:{start:ownReference.nameSpan.start+1,end:ownReference.nameSpan.end}}]]){
    const changedExpression={...expression,references};
    const changedLeaf={...leaf,expression:changedExpression,valueExpression:{kind:"scalar" as const,expression:changedExpression}};
    const changedNested={...nested,expression:{...inner,constructor:{...inner.constructor,fields:[changedLeaf]}}};
    const fields=[{...field,valueExpression:changedNested}];
    const candidate={...doc,moduleSemanticAnalysis:{...semantic,rootRecordValuesByStatementId:new Map(semantic.rootRecordValuesByStatementId).set(targetId,{
      ...actual,fields,valueExpression:{...outer,constructor:{...outer.constructor,fields}},
      fieldExpressions:actual.fieldExpressions.map(row=>row.valueExpression===nested?{...row,valueExpression:changedNested}:row)
    })}};
    expect(query(candidate,9,"value:")).toBeNull();
    expect(query(candidate,9,"x+2")).toBeNull();
    expect(query(candidate,5,"value:")).toEqual(other);
  }
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing immutable Rust stdio binary");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const options=optionsFor(fixture);
    const base=[evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluate(fixture.elements,options)];
    for(const [selected,expected,owner] of [[target,[9,7,2],9],[child,[7],9],[other,[donorValue+2,donorValue,2],donorValue+2]] as const){
      const request={...options,inspectionSelector:selected.selector};
      for(const [i,payload] of [evaluateElementsReferencePayload(fixture.elements,request),await rust.evaluate(fixture.elements,request)].entries()){
        const {inspectionResult,...unchanged}=payload;
        expect(unchanged).toEqual(base[i]);
        const terminal=readDslEvaluationResult(selected,evaluationPayloadToResult(payload));
        expect(terminal).toEqual({kind:"number",value:owner});
        expect(readDslScalarInspectionRows(doc,selected,inspectionResult,terminal!)?.map(row=>row.value.value)).toEqual(expected);
      }
    }
  }finally{await rust.dispose();}
},90_000);

describe.each(["TS", "Rust"] as const)("#2158 E2/E4b %s selected authored record collection", engine => {
  const pair = ["record Pair(value:number)", "const pairs:Pair[]=[Pair(value:42),Pair(value:23)]"];
  const packet = ["record Packet(xs:number[])", "const packet:Packet=Packet(xs:[7,19])", "const i:number=1", "const indexes:number[]=[1]"];
  type Cell = { defs: readonly string[]; expr: string; token: string; value: number|boolean|string|null; rawIndex?: number; hidden?: boolean;
    children?: readonly (readonly [string, number])[]; refused?: string; scope?: "namespace"|"qualified" };
  const cases: Cell[] = [
    ...[0,1].map(i=>({defs:[...pair,`const chosen:Pair=pairs[${i}]`],expr:"chosen.value",token:"value",value:i===0?42:23})),
    {defs:[...pair,"const chosen:Pair=pairs[0]","const Alias:Pair=chosen"],expr:"Alias.value",token:"value",value:42},
    {defs:["record Pair(value:number)","const pairs:Pair[]=[Pair(value:1)]","const mapped:Pair[]=for item in pairs { Pair(value:item.value+10) }","const chosen:Pair=mapped[0]"],expr:"chosen.value",token:"value",value:11},
    {defs:["record Size(value:number)","record Pair(size:Size)","const pools:Pair[]=[Pair(size:Size(value:42))]","const chosen:Pair=pools[0]"],expr:"chosen.size.value",token:"value",value:42},
    ...[true,false].flatMap(present=>["coalesce","match"].map(kind=>({defs:["record Pair(value:number)","const seed:Pair=Pair(value:42)","const fallback:Pair=Pair(value:23)",`const maybe:Pair?=${present?"seed":"none"}`,
      `const selected:Pair=${kind==="coalesce"?"maybe ?? fallback":"match maybe { none => fallback some item => item }"}`],expr:"selected.value",token:"value",value:present?42:23,rawIndex:0,hidden:true}))),
    ...["maybe ?? Pair(value:1/0)","match maybe { none => Pair(value:1/0) some item => item }"].map(expr=>({defs:["record Pair(value:number)","const seed:Pair=Pair(value:42)","const maybe:Pair?=seed",`const selected:Pair=${expr}`],expr:"selected.value",token:"value",value:42,rawIndex:0,hidden:true})),
    ...[0,1].map(i=>({defs:pair,expr:`pairs[${i}].value`,token:"value",value:i===0?42:23,refused:`[${i}]`})),
    {defs:[...pair,"const i:number=1"],expr:"pairs[i].value",token:"value",value:23,rawIndex:1,children:[["i",1]]},
    {defs:[...pair,"const i:number=1"],expr:"pairs[i+0].value",token:"value",value:23,rawIndex:1,children:[["i+0",1],["i",1],["0",0]]},
    {defs:["record R(x:number)","record Bag(rows:R[])","const pool:R[]=[R(x:5)]","const bag:Bag=Bag(rows:[pool[0]])"],expr:"bag.rows[0].x",token:"x",value:5,rawIndex:0,hidden:true,refused:"[0]"},
    ...[0,1].map(i=>({defs:packet,expr:`packet.xs[${i}]`,token:"xs",value:i===0?7:19,rawIndex:i,children:[[String(i),i]] as const})),
    {defs:packet,expr:"packet.xs[i]",token:"xs",value:19,rawIndex:1,children:[["i",1]]},
    {defs:packet,expr:"packet.xs[i+0]",token:"xs",value:19,rawIndex:1,children:[["i+0",1],["i",1],["0",0]]},
    {defs:packet,expr:"packet.xs[indexes[0]]",token:"xs",value:19,rawIndex:1,children:[["indexes[0]",1],["0",0]]},
    {defs:packet,expr:"packet.xs[2]",token:"xs",value:null},
    {defs:packet,expr:"packet.xs[-1]",token:"xs",value:null},
    {defs:packet,expr:"packet.xs.length",token:"length",value:2},
    {defs:["record Packet(xs:number[])","const packet:Packet=Packet(xs:[])"],expr:"packet.xs.length",token:"length",value:0},
    {defs:["record Pair(value:boolean)","const pairs:Pair[]=[Pair(value:false)]"],expr:"pairs[0].value",token:"value",value:false},
    {defs:["record Pair(value:string)",'const pairs:Pair[]=[Pair(value:"")]'],expr:"pairs[0].value",token:"value",value:""},
    {defs:["record Pair(value:number)","const pairs:Pair[]=[Pair(value:0)]"],expr:"pairs[0].value",token:"value",value:0},
    {defs:[...packet,"const alias:Packet=packet"],expr:"alias.xs[i]",token:"xs",value:19,rawIndex:1,children:[["i",1]]},
    {defs:[...packet,"const alias:Packet=packet"],expr:"alias.xs[1]",token:"xs",value:19,rawIndex:1,children:[["1",1]]},
    {defs:[...packet,"const alias:Packet=packet","const second:Packet=alias"],expr:"second.xs[i]",token:"xs",value:19,rawIndex:1,children:[["i",1]]},
    {defs:[...packet,"const alias:Packet=packet"],expr:"alias.xs.length",token:"length",value:2},
    {defs:["record R(x:number)","record Bag(rows:R[])","const pool:R[]=[R(x:5)]","const bag:Bag=Bag(rows:[pool[0]])","const alias:Bag=bag"],expr:"alias.rows[0].x",token:"x",value:5,rawIndex:0,hidden:true,refused:"[0]"},
    {defs:packet,expr:"packet.xs[1]",token:"xs",value:19,rawIndex:1,children:[["1",1]],scope:"namespace"},
    {defs:packet,expr:"::N::packet.xs[1]",token:"xs",value:19,rawIndex:1,children:[["1",1]],scope:"qualified"},
  ];
  it.each(cases)("$expr ($value)", async cell => {
    const declaration=`const observed:${typeof cell.value === "string" ? "string" : typeof cell.value === "boolean" ? "boolean" : "number"}=${cell.expr}`;
    const lines=["nui 1",...(cell.scope?[cell.defs[0]!,"namespace N {",...cell.defs.slice(1)]:cell.defs),...(cell.scope==="qualified"?["}"]:[]),declaration,...(cell.scope==="namespace"?["}"]:[])];
    const line=lines.indexOf(declaration),fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
    const wire=buildRustEvaluationInput(fixture.elements,options);
    expect(wire.bindingVersions).toBeDefined();
    const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
    if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust binary");
    const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
    try {
      const baseline=rust?await rust.evaluateInput(wire):evaluateElementsReferencePayload(fixture.elements,options);
      expect(baseline).not.toHaveProperty("inspectionResult");
      const target=queryDslEvaluationResult(doc,{line,character:declaration.lastIndexOf(cell.token)})!;
      expect(target).toMatchObject({expression:cell.expr,requiresPublicBinding:true,selector:{mode:"ordered",targetPath:[]}});
      const selector=target.selector!;
      const actual=rust?await rust.evaluateInput({...wire,inspectionSelector:selector}):evaluateElementsReferencePayload(fixture.elements,{...options,inspectionSelector:selector});
      const {inspectionResult,...normal}=actual;
      expect(normal).toEqual(baseline);
      const result=evaluationPayloadToResult(actual),owner=readDslEvaluationResult(target,result);
      if(cell.value===null){expect(inspectionResult?.status).toBe("unavailable");expect(owner).toBeNull();return;}
      const expected={kind:typeof cell.value,value:cell.value};
      expect(owner).toEqual(expected);
      expect(readDslEvaluationResult(target,{...result,computedScalarBindings:undefined})).toBeNull();
      expect(inspectionResult).toMatchObject({selector,status:"ok",ownerRoot:expected,nodes:[expect.objectContaining({path:[],value:expected}) , ...Array.from({length:cell.hidden?1:cell.children?.length??0},()=>expect.anything())]});
      const expectedRows=[{expression:cell.expr,value:expected},...(cell.children??[]).map(([expression,value])=>({expression,value:{kind:"number",value}}))];
      expect(readDslScalarInspectionRows(doc,target,inspectionResult,owner!)).toEqual(expectedRows);
      expect(readDslScalarInspectionRows(doc,target,inspectionResult,expected as never)).toBeNull(); // no history-only or fabricated root proof
      if(cell.refused)expect(queryDslEvaluationResult(doc,{line,character:declaration.indexOf(cell.refused)+1})).toBeNull();
      if(inspectionResult?.status!=="ok")throw Error("missing actual selected capture");
      if(cell.rawIndex!==undefined){
        const node=inspectionResult.nodes[1]!;
        expect(node).toMatchObject({path:[{role:"index"}],value:{kind:"number",value:cell.rawIndex}});
        if(cell.hidden)expect(node.span).toEqual(inspectionResult.nodes[0]!.span);
        else expect(node.span).not.toEqual(inspectionResult.nodes[0]!.span);
        for(const nodes of [inspectionResult.nodes.slice(0,1),[...inspectionResult.nodes,node],
          [inspectionResult.nodes[0]!,{...node,path:[{role:"right" as const}]},...inspectionResult.nodes.slice(2)],
          [inspectionResult.nodes[0]!,{...node,value:{kind:"number" as const,value:Infinity}},...inspectionResult.nodes.slice(2)],
          [inspectionResult.nodes[0]!,{...node,value:{kind:"string" as const,value:"bad"}},...inspectionResult.nodes.slice(2)]])
          expect(readDslScalarInspectionRows(doc,target,{...inspectionResult,nodes},owner!)).toBeNull();
        if(cell.hidden)expect(readDslScalarInspectionRows(doc,target,{...inspectionResult,nodes:[inspectionResult.nodes[0]!,{...node,value:{kind:"number",value:999}}]},owner!)).toBeNull();
      }
      if(cell.children?.length){
        const index=cell.children[0]![0],character=declaration.indexOf("[")+1+(index==="i+0"?1:0);
        const child=queryDslEvaluationResult(doc,{line,character})!;
        expect(child.selector?.targetPath[0]?.role).toBe("index");
      }
    } finally {await rust?.dispose();}
  });
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s sentinel refuses unproved descriptor/order, including valid ordinary values",async engine=>{
  const lines=["nui 1","record Packet(xs:number[])","const packet:Packet=Packet(xs:[7,19])","const xs:number[]=[7,19]","const observed:number=packet.xs[1]"];
  const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
  const target=queryDslEvaluationResult(doc,{line:4,character:lines[4]!.indexOf(".xs")+1})!;
  const selector=target.selector!;expect(selector.mode).toBe("ordered");if(selector.mode!=="ordered")throw Error("ordered required");
  const version=doc.bindingVersions!.versionsById.get(selector.versionId)!;
  if(version.initializer?.kind!=="collectionIndex"||!version.initializer.collectionValueId)throw Error("actual field index required");
  const root=version.initializer,wire=buildRustEvaluationInput(fixture.elements,options),ordinary=doc.sourceLexicalNamespace!.geometryArraySemanticAnalysis!.genericValuesByStatementIndex.get(3)!;
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try {
    for(const initializer of [{...root,targetSourceOrder:-2},{...root,collectionValueId:ordinary.statementId}]){
      const changed={...version,initializer},versions=doc.bindingVersions!.versions.map(v=>v===version?changed:v),versionsById=new Map(doc.bindingVersions!.versionsById).set(version.id,changed);
      const altered={...doc.bindingVersions!,versions,versionsById};
      // A coherent altered compiler view still disagrees with its authored semantic field carrier.
      expect(queryDslEvaluationResult({...doc,bindingVersions:altered},{line:4,character:lines[4]!.indexOf(".xs")+1})).toBeNull();
      const changedWire={...wire,bindingVersions:{...wire.bindingVersions!,versions:wire.bindingVersions!.versions.map(v=>v.versionId===version.id?{...v,initializer}:v)}};
      const baseline=rust?await rust.evaluateInput(changedWire):evaluateElementsReferencePayload(fixture.elements,{...options,bindingVersions:altered});
      const requested=rust?await rust.evaluateInput({...changedWire,inspectionSelector:selector}):evaluateElementsReferencePayload(fixture.elements,{...options,bindingVersions:altered,inspectionSelector:selector});
      const {inspectionResult,...unchanged}=requested;
      expect(unchanged).toEqual(baseline);
      expect(inspectionResult?.status).toBe("unavailable");
    }
  } finally {await rust?.dispose();}
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s actual coherent alternate descriptor cannot authenticate the authored field",async engine=>{
  const lines=["nui 1","record Packet(xs:number[],ys:number[])","const packet:Packet=Packet(xs:[7,19],ys:[29,83])",
    "const observed:number=packet.xs[1]","const other:number=packet.ys[1]"];
  const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
  const target=queryDslEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("xs")})!,other=queryDslEvaluationResult(doc,{line:4,character:lines[4]!.indexOf("ys")})!;
  const selector=target.selector!;if(selector.mode!=="ordered"||other.authored?.node.kind!=="collectionIndex")throw Error("actual ordered collection required");
  const version=doc.bindingVersions!.versionsById.get(selector.versionId)!;
  if(version.initializer?.kind!=="collectionIndex")throw Error("missing selected authored initializer");
  const initializer={...version.initializer,collectionValueId:other.authored.node.collectionValueId};
  expect(initializer.collectionValueId).not.toBe(version.initializer.collectionValueId);
  const changed={...version,initializer},versions=doc.bindingVersions!.versions.map(v=>v===version?changed:v),versionsById=new Map(doc.bindingVersions!.versionsById).set(version.id,changed);
  const altered={...doc.bindingVersions!,versions,versionsById};
  const changedDoc={...doc,bindingVersions:altered};
  // Source and reader retain the actual authored xs field even though the
  // altered explicit runtime input is internally coherent and yields ys.
  expect(queryDslEvaluationResult(changedDoc,{line:3,character:lines[3]!.indexOf("xs")})).toBeNull();
  const wire=buildRustEvaluationInput(fixture.elements,options);
  const changedWire={...wire,bindingVersions:{...wire.bindingVersions!,versions:wire.bindingVersions!.versions.map(v=>v.versionId===version.id?{...v,initializer}:v)}};
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try {
    const baseline=rust?await rust.evaluateInput(changedWire):evaluateElementsReferencePayload(fixture.elements,{...options,bindingVersions:altered});
    const selected=rust?await rust.evaluateInput({...changedWire,inspectionSelector:selector}):evaluateElementsReferencePayload(fixture.elements,{...options,bindingVersions:altered,inspectionSelector:selector});
    const {inspectionResult,...unchanged}=selected;
    expect(unchanged).toEqual(baseline);
    expect(inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value:83}});
    const proof=readDslEvaluationResult(target,evaluationPayloadToResult(selected));
    expect(proof).toEqual({kind:"number",value:83});
    expect(readDslScalarInspectionRows(changedDoc,target,inspectionResult,proof!)).toBeNull();
  } finally {await rust?.dispose();}
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s paired Record field alias refuses foreign owner, alternate field and cycle",async engine=>{
  const lines=["nui 1","record Packet(xs:number[],ys:number[])","const p:Packet=Packet(xs:[11,37],ys:[21,83])",
    "const foreign:Packet=Packet(xs:[41,97],ys:[51,109])","const alias:Packet=p","const i:number=1",
    "const observed:number=alias.xs[i]","const otherField:number=p.ys[i]","const otherOwner:number=foreign.xs[i]"];
  const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
  const select=(line:number)=>queryDslEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf(line===7?"ys":"xs")})!;
  const selected=select(6),otherField=select(7),otherOwner=select(8),selector=selected.selector!;
  const field=selected.authored?.node,alternate=otherField.authored?.node,foreign=otherOwner.authored?.node;
  if(field?.kind!=="collectionIndex"||!field.collectionValueId||alternate?.kind!=="collectionIndex"||!alternate.collectionValueId||foreign?.kind!=="collectionIndex"||!foreign.collectionValueId)throw Error("actual typed field descriptor required");
  const aliasOwnerId=recordValueCollectionIdFor([],doc.statementMap!.statementIdByStatementIndex!.get(4)!);
  const fieldId=field.collectionValueId,wire=buildRustEvaluationInput(fixture.elements,options);
  const collections=wire.bindingVersions!.collectionValues!,alias=collections.find(c=>c.valueId===fieldId),owner=collections.find(c=>c.valueId===aliasOwnerId);
  expect(alias?.kind).toBe("alias");expect(owner?.kind).toBe("alias");
  if(alias?.kind!=="alias"||owner?.kind!=="alias")throw Error("paired aliases missing");
  const node=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(1)!;
  expect(fieldId).toBe(recordFieldContentsCollectionValueIdFor(aliasOwnerId,[node.fields[0]!.identity]));
  expect(alias.targetValueId).toBe(recordFieldContentsCollectionValueIdFor(owner.targetValueId,[node.fields[0]!.identity]));
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try {
    for(const {fieldTarget,ownerTarget,expected} of [
      {fieldTarget:alternate.collectionValueId,ownerTarget:owner.targetValueId,expected:83},
      {fieldTarget:foreign.collectionValueId,ownerTarget:owner.targetValueId,expected:97},
      {fieldTarget:fieldId,ownerTarget:aliasOwnerId,expected:null},
    ]) {
      const altered=collections.map(c=>c.valueId===fieldId?{...alias,targetValueId:fieldTarget}:c.valueId===aliasOwnerId?{...owner,targetValueId:ownerTarget}:c);
      const requestOptions={...options,scalarProgram:{...options.scalarProgram!,collectionValues:altered}};
      const alteredWire={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:altered}};
      const baseline=rust?await rust.evaluateInput(alteredWire):evaluateElementsReferencePayload(fixture.elements,requestOptions);
      const observed=baseline.computedScalarBindings?.find(b=>b.bindingId===selected.owner.bindingId)?.evaluation;
      if(expected===null)expect(observed?.status).toBe("error");
      else expect(observed).toMatchObject({status:"ok",value:{kind:"number",value:expected}});
      const actual=rust?await rust.evaluateInput({...alteredWire,inspectionSelector:selector}):evaluateElementsReferencePayload(fixture.elements,{...requestOptions,inspectionSelector:selector});
      const {inspectionResult,...unchanged}=actual;
      expect(unchanged).toEqual(baseline);expect(inspectionResult?.status).toBe("unavailable");
    }
  } finally {await rust?.dispose();}
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s coherent paired Record aliases cannot replace the authored target",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    for(const equal of [false,true]){
      const lines=["nui 1","record Packet(xs:number[])","const p:Packet=Packet(xs:[11,37])",
        "const foreign:Packet=Packet(xs:"+(equal?"[11,37]":"[41,97,109]")+")","const alias:Packet=p",
        "const second:Packet=alias","const i:number=1","const directIndex:number=alias.xs[i]","const directLength:number=alias.xs.length",
        "const chainedIndex:number=second.xs[i]","const chainedLength:number=second.xs.length",
        "const foreignIndex:number=foreign.xs[i]","const foreignLength:number=foreign.xs.length"];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
      const wire=buildRustEvaluationInput(fixture.elements,options);
      const id=(line:number)=>recordValueCollectionIdFor([],doc.statementMap!.statementIdByStatementIndex!.get(line)!);
      const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(1)!.fields[0]!.identity;
      const contents=(line:number)=>recordFieldContentsCollectionValueIdFor(id(line),[field]);
      const collections=wire.bindingVersions!.collectionValues!;
      const select=(candidate:typeof doc,line:number)=>queryDslEvaluationResult(candidate,{line,character:lines[line]!.indexOf(lines[line]!.includes(".length")?"length":"xs")});
      const evaluate=async(rows:typeof collections,selector?:ScalarInspectionSelector)=>{
        const runtimeOptions={...options,scalarProgram:{...options.scalarProgram!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        const input={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        return rust?await rust.evaluateInput(input):evaluateElementsReferencePayload(fixture.elements,runtimeOptions);
      };
      const normal=await evaluate(collections);
      const selected=new Map<number,NonNullable<ReturnType<typeof select>>>();
      const receipts=new Map<number,Awaited<ReturnType<typeof evaluate>>>();
      for(const line of [7,8,9,10,11,12]){
        const target=select(doc,line);
        if(!target?.selector)throw Error("missing genuine authored query at "+line);
        selected.set(line,target);
        const payload=await evaluate(collections,target.selector);
        receipts.set(line,payload);
        const {inspectionResult,...unchanged}=payload;
        expect(unchanged).toEqual(normal);
        const value=line%2===1?(line===11&&!equal?97:37):(line===12&&!equal?3:2);
        const terminal=readDslEvaluationResult(target,evaluationPayloadToResult(payload));
        expect(terminal).toEqual({kind:"number",value});
        expect(readDslScalarInspectionRows(doc,target,inspectionResult,terminal!)?.map(row=>row.value.value))
          .toEqual(line%2===1?[value,1]:[value]);
      }
      expect(new Set([...selected.values()].map(target=>target.owner.bindingId)).size).toBe(6);
      for(const [from,to,affected] of [[4,2,[7,8,9,10]],[5,4,[9,10]]] as const){
        const owner=collections.find(row=>row.valueId===id(from)),member=collections.find(row=>row.valueId===contents(from));
        if(owner?.kind!=="alias"||member?.kind!=="alias")throw Error("missing actual paired alias descriptors");
        expect(owner.targetValueId).toBe(id(to));expect(member.targetValueId).toBe(contents(to));
        // Alter both actual runtime edges coherently to a genuine different
        // declaration of the same nominal type. The native evaluator must
        // still evaluate its explicit alternate input, not infer Source.
        const changed=collections.map(row=>row===owner?{...owner,targetValueId:id(3)}:row===member?{...member,targetValueId:contents(3)}:row);
        const changedDoc={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:changed}};
        const semantic=(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis)!;
        const sourceId=doc.statementMap!.statementIdByStatementIndex!.get(from)!;
        const source=semantic.rootRecordValuesByStatementId.get(sourceId)!;
        const foreignSource=semantic.rootRecordValuesByStatementId.get(doc.statementMap!.statementIdByStatementIndex!.get(3)!)!;
        if(source.valueExpression?.kind!=="reference"||!foreignSource.target)throw Error("missing actual authored alias semantic");
        const wrongSemantic={...changedDoc,moduleSemanticAnalysis:{...semantic,
          rootRecordValuesByStatementId:new Map(semantic.rootRecordValuesByStatementId).set(sourceId,{
            ...source,valueExpression:{...source.valueExpression,reference:{...source.valueExpression.reference,target:foreignSource.target}}
          })}};
        const alteredNormal=await evaluate(changed);
        for(const line of affected){
          const original=selected.get(line)!,selector=original.selector!;
          expect(select(changedDoc,line)).toBeNull();
          const result=await evaluate(changed,selector);
          const {inspectionResult,...unchanged}=result;
          expect(unchanged).toEqual(alteredNormal);
          const value=line%2===1?(equal?37:97):(equal?2:3);
          expect(inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value}});
          const terminal=readDslEvaluationResult(original,evaluationPayloadToResult(result));
          expect(terminal).toEqual({kind:"number",value});
          expect(readDslScalarInspectionRows(changedDoc,original,inspectionResult,terminal!)).toBeNull();
          expect(select(wrongSemantic,line)).toBeNull();
          expect(readDslScalarInspectionRows(wrongSemantic,original,inspectionResult,terminal!)).toBeNull();
        }
        // Same-valued foreign declarations retain their own genuine authority.
        expect(select(changedDoc,11)).toEqual(selected.get(11));
        expect(select(changedDoc,12)).toEqual(selected.get(12));
        for(const malformed of [
          collections.filter(row=>row!==owner),collections.filter(row=>row!==member),
          [...collections,owner],[...collections,member],
          collections.map(row=>row===owner?{...owner,targetValueId:id(from)}:row===member?{...member,targetValueId:contents(from)}:row)
        ]){
          const bad={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:malformed}};
          for(const line of affected){
            const original=selected.get(line)!,receipt=receipts.get(line)!;
            const terminal=readDslEvaluationResult(original,evaluationPayloadToResult(receipt));
            expect(select(bad,line)).toBeNull();
            expect(readDslScalarInspectionRows(bad,original,receipt.inspectionResult,terminal!)).toBeNull();
          }
        }
      }
      // A terminal explicit constructor cannot disguise itself as a different
      // whole-Record alias, even when an earlier genuine alias still names it.
      const terminalAlias=collections.map(row=>row.valueId===id(2)?{valueId:id(2),kind:"alias" as const,targetValueId:id(3)}:
        row.valueId===contents(2)?{valueId:contents(2),kind:"alias" as const,targetValueId:contents(3)}:row);
      const terminalDoc={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:terminalAlias}};
      for(const line of [7,8,9,10])expect(select(terminalDoc,line)).toBeNull();
      // A field-only alias at the terminal is independently observable on
      // length (the indexed collector already denies this malformed bypass).
      const fieldOnly=collections.map(row=>row.valueId===contents(2)?{valueId:contents(2),kind:"alias" as const,targetValueId:contents(3)}:row);
      const fieldOnlyDoc={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:fieldOnly}};
      const fieldOnlyNormal=await evaluate(fieldOnly);
      for(const line of [7,8,9,10]){
        const original=selected.get(line)!;
        expect(select(fieldOnlyDoc,line)).toBeNull();
        const payload=await evaluate(fieldOnly,original.selector);
        const {inspectionResult,...unchanged}=payload;
        expect(unchanged).toEqual(fieldOnlyNormal);
        const terminal=readDslEvaluationResult(original,evaluationPayloadToResult(payload));
        expect(terminal).toEqual({kind:"number",value:line%2===1?(equal?37:97):(equal?2:3)});
        expect(inspectionResult?.status).toBe(line%2===1?"unavailable":"ok");
        expect(readDslScalarInspectionRows(fieldOnlyDoc,original,inspectionResult,terminal!)).toBeNull();
      }
    }
  }finally{await rust?.dispose();}
},90_000);

it("#2158 E2/E4b authored alias chain authority is shared by scalar selected and nested record-field projections",()=>{
  for(const lines of [
    ["nui 1","record Pair(value:number)","const pairs:Pair[]=[Pair(value:42),Pair(value:23)]","const chosen:Pair=pairs[1]",
      "const foreign:Pair=Pair(value:99)","const alias:Pair=chosen","const observed:number=alias.value"],
    ["nui 1","record Row(x:number)","record Bag(rows:Row[])","const chosen:Bag=Bag(rows:[Row(x:37)])",
      "const foreign:Bag=Bag(rows:[Row(x:97)])","const alias:Bag=chosen","const observed:number=alias.rows[0].x"]
  ]){
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc;
    const caret={line:6,character:lines[6]!.lastIndexOf(".")+1};
    expect(queryDslEvaluationResult(doc,caret)?.selector).toBeDefined();
    const id=(line:number)=>recordValueCollectionIdFor([],doc.statementMap!.statementIdByStatementIndex!.get(line)!);
    const values=doc.scalarProgram!.collectionValues!,owner=values.find(value=>value.valueId===id(5));
    if(owner?.kind!=="alias")throw Error("missing authored alias");
    const changed=values.map(row=>row===owner?{...owner,targetValueId:id(4)}:row);
    expect(queryDslEvaluationResult({...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:changed}},caret)).toBeNull();
  }
});

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s actual terminal array and nested Record aliases retain their source target",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    for(const equal of [false,true])for(const nested of [false,true]){
      const foreign=equal?"[11,37]":"[41,97,109]";
      const lines=nested?["nui 1","record Inner(xs:number[])","record Outer(inner:Inner)","const inr:Inner=Inner(xs:[11,37])",
        "const foreign:Inner=Inner(xs:"+foreign+")","const p:Outer=Outer(inner:inr)","const alias:Outer=p","const observed:number=alias.inner.xs.length"]
        :["nui 1","record Packet(xs:number[])","const xs:number[]=[11,37]","const foreign:number[]="+foreign,
          "const p:Packet=Packet(xs:xs)","const alias:Packet=p","const observed:number=alias.xs.length"];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
      const wire=buildRustEvaluationInput(fixture.elements,options);
      const source=doc.sourceLexicalNamespace!.recordSemanticAnalysis!;
      const id=(index:number)=>doc.statementMap!.statementIdByStatementIndex!.get(index)!;
      const owner=(index:number)=>recordValueCollectionIdFor([],id(index));
      const inner=source.definitionsByStatementIndex.get(1)!.fields[0]!.identity;
      const path=nested?[source.definitionsByStatementIndex.get(2)!.fields[0]!.identity,inner]:[inner];
      const contents=recordFieldContentsCollectionValueIdFor(owner(nested?5:4),path);
      const sourceId=nested?recordFieldContentsCollectionValueIdFor(owner(3),[inner]):id(2);
      const foreignId=nested?recordFieldContentsCollectionValueIdFor(owner(4),[inner]):id(3);
      const values=wire.bindingVersions!.collectionValues!,descriptor=values.find(row=>row.valueId===contents);
      if(descriptor?.kind!=="alias")throw Error("missing actual terminal authored alias");
      expect(descriptor.targetValueId).toBe(sourceId);expect(sourceId).not.toBe(foreignId);
      const caret={line:lines.length-1,character:lines.at(-1)!.indexOf("length")};
      const target=queryDslEvaluationResult(doc,caret);
      if(!target?.selector)throw Error("missing genuine terminal Source selection");
      const base=rust?await rust.evaluateInput({...wire,inspectionSelector:target.selector}):evaluateElementsReferencePayload(fixture.elements,{...options,inspectionSelector:target.selector});
      const value=readDslEvaluationResult(target,evaluationPayloadToResult(base));
      expect(value).toEqual({kind:"number",value:2});
      expect(readDslScalarInspectionRows(doc,target,base.inspectionResult,value!)?.map(row=>row.value.value)).toEqual([2]);
      const altered=values.map(row=>row===descriptor?{...descriptor,targetValueId:foreignId}:row);
      const changedDoc={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:altered}};
      expect(queryDslEvaluationResult(changedDoc,caret)).toBeNull();
      const changedOpts={...options,scalarProgram:{...options.scalarProgram!,collectionValues:altered}};
      const changedWire={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:altered}};
      const normal=rust?await rust.evaluateInput(changedWire):evaluateElementsReferencePayload(fixture.elements,changedOpts);
      const requested=rust?await rust.evaluateInput({...changedWire,inspectionSelector:target.selector}):evaluateElementsReferencePayload(fixture.elements,{...changedOpts,inspectionSelector:target.selector});
      const {inspectionResult,...unchanged}=requested;expect(unchanged).toEqual(normal);
      expect(inspectionResult).toMatchObject({status:"ok",ownerRoot:{kind:"number",value:equal?2:3}});
      const terminal=readDslEvaluationResult(target,evaluationPayloadToResult(requested));
      expect(terminal).toEqual({kind:"number",value:equal?2:3});
      expect(readDslScalarInspectionRows(changedDoc,target,inspectionResult,terminal!)).toBeNull();
    }
  }finally{await rust?.dispose();}
},90_000);

it.each(["TS","Rust"] as const)("#2158 E2/E4b %s unproved selected-record and branch field contents remain ordinary-only",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    for(const equal of [false,true])for(const producer of ["arr[0]","if(true){p}else{Packet(xs:[97])}"]){
      const lines=["nui 1","record Packet(xs:number[])","const arr:Packet[]=[Packet(xs:[11,37]),Packet(xs:[97])]",
        "const p:Packet=Packet(xs:[11,37])","const foreign:Packet=Packet(xs:"+(equal?"[11,37]":"[41,97,109]")+")",
        "const selected:Packet="+producer,"const alias:Packet=selected","const i:number=1",
        "const observed:number=selected.xs.length","const indexed:number=alias.xs[i]",
        "const wrapped:number=selected.xs.length + 3"];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
      const wire=buildRustEvaluationInput(fixture.elements,options);
      const id=(index:number)=>doc.statementMap!.statementIdByStatementIndex!.get(index)!;
      const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(1)!.fields[0]!.identity;
      const contents=(index:number)=>recordFieldContentsCollectionValueIdFor(recordValueCollectionIdFor([],id(index)),[field]);
      const values=wire.bindingVersions!.collectionValues!,descriptor=values.find(row=>row.valueId===contents(5));
      if(descriptor?.kind!=="if")throw Error("missing actual selected field contents descriptor");
      const altered=values.map(row=>row===descriptor?{valueId:descriptor.valueId,kind:"alias" as const,targetValueId:contents(4)}:row);
      const changedDoc={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:altered}};
      const evaluate=async(rows:typeof values,selector?:ScalarInspectionSelector)=>{
        const opts={...options,scalarProgram:{...options.scalarProgram!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        const input={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        return rust?await rust.evaluateInput(input):evaluateElementsReferencePayload(fixture.elements,opts);
      };
      const normal=await evaluate(values),changedNormal=await evaluate(altered);
      for(const [line,name,token,expected,donor] of [[8,"observed","length",2,equal?2:3],
        [9,"indexed","xs",37,equal?37:97],[10,"wrapped","+",5,equal?5:6]] as const){
        // Pre-existing whole-const value lookup is not changed. Only the
        // newly introduced individual initializer observation remains out.
        const nameTarget=queryDslEvaluationResult(doc,{line,character:lines[line]!.indexOf(name)});
        if(!nameTarget||nameTarget.selector)throw Error("missing existing ordinary const name");
        expect(readDslEvaluationResult(nameTarget,evaluationPayloadToResult(normal))).toEqual({kind:"number",value:expected});
        expect(readDslEvaluationResult(nameTarget,evaluationPayloadToResult(changedNormal))).toEqual({kind:"number",value:donor});
        const caret={line,character:lines[line]!.lastIndexOf(token)};
        const tokens=line===9?["xs","[","]","i]"]:line===10?["length","+"]:[token];
        for(const selectedToken of tokens){
          const selectedCaret={line,character:lines[line]!.lastIndexOf(selectedToken)};
          expect(queryDslEvaluationResult(doc,selectedCaret)).toBeNull();
          expect(queryDslEvaluationResult(changedDoc,selectedCaret)).toBeNull();
        }
        // The previous Source selector shape is a legal explicit execution
        // input, not proof of permission to display its captured rows.
        const version=doc.bindingVersions!.versionsById.get(id(line))!,node=version.initializer!;
        const logical=doc.spans.logicalStatementByRangeFrom.get(doc.statements[line]!.documentRange.from)!;
        const selector={mode:"ordered" as const,bindingId:version.bindingId,versionId:version.id,statementId:id(line),
          sourceOrder:version.sourceOrder,rootSpan:node.span,targetPath:[],targetSpan:node.span};
        const stale={...nameTarget,token:{from:logical.range.from+caret.character,to:logical.range.from+caret.character+token.length},
          selector,requiresPublicBinding:true as const,authored:{node,logical}};
        for(const [candidate,roster,baseline,wanted] of [[doc,values,normal,expected],[changedDoc,altered,changedNormal,donor]] as const){
          const result=await evaluate(roster,selector),{inspectionResult,...unchanged}=result;
          expect(unchanged).toEqual(baseline);
          const terminal=readDslEvaluationResult(stale,evaluationPayloadToResult(result));
          expect(terminal).toEqual({kind:"number",value:wanted});
          expect(readDslScalarInspectionRows(candidate,stale,inspectionResult,terminal!)).toBeNull();
        }
      }
    }
  }finally{await rust?.dispose();}
},90_000);

it.each(["TS","Rust"] as const)("#2158 E2c %s literal Record member and projection must retain actual authored backing",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    for(const equal of [false,true])for(const nested of [false,true]){
      const leaf=nested?"record Row(inner:Inner)":"record Row(x:number)";
      const row=(n:number)=>nested?"Row(inner:Inner(x:"+n+"))":"Row(x:"+n+")";
      const lines=["nui 1","record Inner(x:number)",leaf,"record Bag(rows:Row[])",
        "const p:Bag=Bag(rows:["+row(37)+"])","const foreign:Bag=Bag(rows:["+row(equal?37:97)+"])",
        "const alias:Bag=p","const observed:number=alias.rows[0]."+(nested?"inner.x":"x")];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture);
      const wire=buildRustEvaluationInput(fixture.elements,options);
      const id=(i:number)=>doc.statementMap!.statementIdByStatementIndex!.get(i)!;
      const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(3)!.fields[0]!.identity;
      const contents=(i:number)=>recordFieldContentsCollectionValueIdFor(recordValueCollectionIdFor([],id(i)),[field]);
      const values=wire.bindingVersions!.collectionValues!;
      const original=values.find(row=>row.valueId===contents(4)),foreign=values.find(row=>row.valueId===contents(5));
      if(original?.kind!=="literal"||foreign?.kind!=="literal"||original.members[0]?.kind!=="record"||foreign.members[0]?.kind!=="record")throw Error("missing actual nominal literal members");
      expect(original.members[0].typeIdentity).toBe(foreign.members[0].typeIdentity);
      expect(original.members[0].fields[0]!.bindingId).not.toBe(foreign.members[0].fields[0]!.bindingId);
      const caret={line:7,character:lines[7]!.lastIndexOf("x")},target=queryDslEvaluationResult(doc,caret);
      if(!target?.selector||target.authored?.node.kind!=="collectionIndex")throw Error("missing genuine selected field");
      const projectionId=target.authored.node.collectionValueId;
      const projection=values.find(row=>row.valueId===projectionId);
      if(projection?.kind!=="recordField")throw Error("missing actual field projection");
      expect(projection.sourceValueId).toBe(contents(6));
      const evaluate=async(rows:typeof values,selector?:ScalarInspectionSelector)=>{
        const opts={...options,scalarProgram:{...options.scalarProgram!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        const input={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:rows},...(selector?{inspectionSelector:selector}:{})};
        return rust?await rust.evaluateInput(input):evaluateElementsReferencePayload(fixture.elements,opts);
      };
      const normal=await evaluate(values),selected=await evaluate(values,target.selector);
      const value=readDslEvaluationResult(target,evaluationPayloadToResult(selected));
      expect(value).toEqual({kind:"number",value:37});
      const {inspectionResult,...unchanged}=selected;expect(unchanged).toEqual(normal);
      expect(readDslScalarInspectionRows(doc,target,inspectionResult,value!)?.map(row=>row.value.value)).toEqual([37]);
      const altered=values.map(row=>row===original?{...original,members:foreign.members}:row);
      const changed={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:altered}};
      expect(queryDslEvaluationResult(changed,caret)).toBeNull();
      const alteredNormal=await evaluate(altered),alteredResult=await evaluate(altered,target.selector);
      const {inspectionResult:alteredReceipt,...sameNormal}=alteredResult;
      expect(sameNormal).toEqual(alteredNormal);expect(alteredReceipt?.status).toBe("ok");
      const alteredValue=readDslEvaluationResult(target,evaluationPayloadToResult(alteredResult));
      expect(alteredValue).toEqual({kind:"number",value:equal?37:97});
      expect(readDslScalarInspectionRows(changed,target,alteredReceipt,alteredValue!)).toBeNull();
      const member=original.members[0];
      for(const malformed of [
        values.map(row=>row===original?{...original,members:[{...member,fields:[]}]}:row),
        values.map(row=>row===original?{...original,members:[{...member,fields:[...member.fields,...member.fields]}]}:row),
        values.map(row=>row===original?{...original,members:[{...member,fields:member.fields.map(f=>({...f,type:{kind:"boolean" as const}}))}]}:row),
        values.map(row=>row===projection?{...projection,sourceValueId:contents(5)}:row),
        values.map(row=>row===projection?{...projection,field:{...projection.field,fieldPath:[field]}}:row)
      ]){
        const bad={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:malformed}};
        expect(queryDslEvaluationResult(bad,caret)).toBeNull();
        expect(readDslScalarInspectionRows(bad,target,inspectionResult,value!)).toBeNull();
      }
    }
  }finally{await rust?.dispose();}
},90_000);

it.each(["TS","Rust"] as const)("#2158 E2d %s terminal scalar literal/alias members preserve their exact value source",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    for(const named of [false,true])for(const equal of [false,true]){
      if(equal&&!named)continue; // identical primitive literal is not a distinct binding.
      const lines=["nui 1","record Packet(xs:number[])","const a:number=37","const b:number="+(equal?37:97),
        "const xs:number[]="+(named?"[a]":"[37]"),"const ys:number[]="+(named?"[b]":"[97]"),
        "const p:Packet=Packet(xs:"+(named?"xs":"[37]")+")","const foreign:Packet=Packet(xs:"+(named?"ys":"[97]")+")",
        "const observed:number=p.xs[0]","const count:number=p.xs.length"];
      const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
      const id=(i:number)=>doc.statementMap!.statementIdByStatementIndex!.get(i)!;
      const field=doc.sourceLexicalNamespace!.recordSemanticAnalysis!.definitionsByStatementIndex.get(1)!.fields[0]!.identity;
      const contents=(i:number)=>recordFieldContentsCollectionValueIdFor(recordValueCollectionIdFor([],id(i)),[field]);
      const values=wire.bindingVersions!.collectionValues!,original=values.find(row=>row.valueId===(named?id(4):contents(6))),foreign=values.find(row=>row.valueId===(named?id(5):contents(7)));
      if(original?.kind!=="literal"||foreign?.kind!=="literal")throw Error("missing genuine scalar literal/alias terminal");
      for(const [line,token,value] of [[8,"xs",37],[9,"length",1]] as const){
        if(named&&line===8)continue; // native retained-index collection alias capture is not admitted here.
        const caret={line,character:lines[line]!.indexOf(token)};
        const target=queryDslEvaluationResult(doc,caret);
        if(!target?.selector)throw Error("missing genuine scalar field read");
        const payload=rust?await rust.evaluateInput({...wire,inspectionSelector:target.selector}):evaluateElementsReferencePayload(fixture.elements,{...options,inspectionSelector:target.selector});
        const terminal=readDslEvaluationResult(target,evaluationPayloadToResult(payload));
        expect(terminal).toEqual({kind:"number",value});
        expect(readDslScalarInspectionRows(doc,target,payload.inspectionResult,terminal!)?.[0]?.value.value).toEqual(value);
        const changed=values.map(row=>row===original?{...original,members:foreign.members}:row);
        const altered={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:changed}};
        expect(queryDslEvaluationResult(altered,caret)).toBeNull();
        expect(readDslScalarInspectionRows(altered,target,payload.inspectionResult,terminal!)).toBeNull();
      }
    }
  }finally{await rust?.dispose();}
},90_000);

it.each(["TS","Rust"] as const)("#2158 E2c %s dynamic Record literal index validates each actual member's exact source",async engine=>{
  const binary=engine==="Rust"?inject("rustStdioParityBinaryPath" as never) as unknown:undefined;
  if(engine==="Rust"&&(typeof binary!=="string"||!isAbsolute(binary)))throw Error("missing immutable Rust stdio binary");
  const rust=typeof binary==="string"?createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary}):null;
  try{
    const lines=["nui 1","record Row(x:number)","const rows:Row[]=[Row(x:37),Row(x:97)]",
      "const i:number=1","const observed:number=rows[i].x"];
    const fixture=fixtureFromSource(lines.join("\n"),true,true),doc=fixture.compiled!.doc,options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
    const id=doc.statementMap!.statementIdByStatementIndex!.get(2)!;
    const values=wire.bindingVersions!.collectionValues!,literal=values.find(row=>row.valueId===id);
    if(literal?.kind!=="literal"||literal.members.length!==2)throw Error("missing actual literal roster");
    const caret={line:4,character:lines[4]!.lastIndexOf("x")},target=queryDslEvaluationResult(doc,caret);
    if(!target?.selector)throw Error("missing actual dynamic read");
    const base=rust?await rust.evaluateInput({...wire,inspectionSelector:target.selector}):evaluateElementsReferencePayload(fixture.elements,{...options,inspectionSelector:target.selector});
    const original=readDslEvaluationResult(target,evaluationPayloadToResult(base));
    expect(original).toEqual({kind:"number",value:97});
    expect(readDslScalarInspectionRows(doc,target,base.inspectionResult,original!)?.map(row=>row.value.value)).toEqual([97,1]);
    const altered=values.map(row=>row===literal?{...literal,members:[literal.members[1]!,literal.members[0]!]}:row);
    const changed={...doc,scalarProgram:{...doc.scalarProgram!,collectionValues:altered}};
    expect(queryDslEvaluationResult(changed,caret)).toBeNull();
    const opts={...options,scalarProgram:{...options.scalarProgram!,collectionValues:altered}};
    const input={...wire,bindingVersions:{...wire.bindingVersions!,collectionValues:altered}};
    const normal=rust?await rust.evaluateInput(input):evaluateElementsReferencePayload(fixture.elements,opts);
    const actual=rust?await rust.evaluateInput({...input,inspectionSelector:target.selector}):evaluateElementsReferencePayload(fixture.elements,{...opts,inspectionSelector:target.selector});
    const {inspectionResult,...unchanged}=actual;expect(unchanged).toEqual(normal);
    const received=readDslEvaluationResult(target,evaluationPayloadToResult(actual));
    expect(received).toEqual({kind:"number",value:37});
    expect(readDslScalarInspectionRows(changed,target,inspectionResult,received!)).toBeNull();
    // A coherent swap of resolved targets while retaining the actual source
    // member spans must still not attest a different inline occurrence.
    const arrays=doc.sourceLexicalNamespace!.geometryArraySemanticAnalysis!,source=arrays.genericValuesByStatementId.get(id)!;
    if(source.value?.kind!=="literal")throw Error("missing authored literal");
    const members=source.value.members;
    const forged={...source,value:{...source.value,members:[{...members[0]!,target:members[1]!.target},{...members[1]!,target:members[0]!.target}]}};
    const namespace=doc.sourceLexicalNamespace!;
    const semanticChanged={...changed,sourceLexicalNamespace:{...namespace,geometryArraySemanticAnalysis:{...arrays,
      genericValuesByStatementId:new Map(arrays.genericValuesByStatementId).set(id,forged),
      genericValuesByStatementIndex:new Map(arrays.genericValuesByStatementIndex).set(2,forged)}}};
    expect(queryDslEvaluationResult(semanticChanged,caret)).toBeNull();
    expect(readDslScalarInspectionRows(semanticChanged,target,inspectionResult,received!)).toBeNull();
  }finally{await rust?.dispose();}
},90_000);

it.each([7,3])("#2203 S0 test-only direct local exported point and line identity (second=%s)", async second => {
  // Current normative instance export spelling is First.P, not a namespace
  // separator. Use ordinary authored Module exports only (no alias/graph).
  const lines=["nui 1","module M(x: number) {","  point P = coordinate(x: x, y: 4)","  point Private = coordinate(x: 99, y: 99)","  export { P }","}",
    "module Rail(n: number) {","  line L=segment(start:(0,0),end:(n,0))","  export { L }","}",
    "instance First = M(x: 3)",`instance Second = M(x: ${second})`,"instance Failed = M(x: 1/0)",
    "instance I=Rail(n:15)","instance R1=Rail(n:5)","instance R2=Rail(n:13)",
    "point A = from(source: First.P)","point B = from(source: Second.P)","point Invalid = from(source: Failed.P)",
    "line LineI=from(source:I.L)","line Line1=from(source:R1.L)","line Line2=from(source:R2.L)"];
  const source=lines.join("\n"),fixture=fixtureFromSource(source,true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const doc=fixture.compiled!.doc;
  expect(doc.moduleRuntimeContext).toBeUndefined();
  const analysis=doc.moduleSemanticAnalysis!,materialization=doc.moduleMaterialization!,map=doc.statementMap!;
  expect(analysis).toBeTruthy();expect(materialization).toBeTruthy();
  expect(materialization.rootDocumentId).toBeUndefined();
  const options=optionsFor(fixture),input=buildRustEvaluationInput(fixture.elements,options);
  expect(canUseRustEvaluationForElements(fixture.elements,options)).toBe(true);
  expect(input).not.toHaveProperty("inspectionSelector");
  const identity=(name:string)=>{
    const index=doc.statements.findIndex(st=>st.name===name),sid=map.statementIdByStatementIndex!.get(index)!;
    expect(index).toBeGreaterThan(0);expect(sid).toBeTruthy();expect(map.statementIndexByStatementId!.get(sid)).toBe(index);
    return {index,sid};
  };
  const rows=[
    {consumer:"A",instance:"First",definition:"M",body:"P",kind:"point",number:3},
    {consumer:"B",instance:"Second",definition:"M",body:"P",kind:"point",number:second},
    {consumer:"Invalid",instance:"Failed",definition:"M",body:"P",kind:"point",number:null},
    {consumer:"LineI",instance:"I",definition:"Rail",body:"L",kind:"line",number:15},
    {consumer:"Line1",instance:"R1",definition:"Rail",body:"L",kind:"line",number:5},
    {consumer:"Line2",instance:"R2",definition:"Rail",body:"L",kind:"line",number:13}
  ] as const;
  const targets=rows.map(entry=>{
    const consumer=identity(entry.consumer),instance=identity(entry.instance),definition=identity(entry.definition),body=identity(entry.body);
    const id=map.elementIdByStatementIndex.get(consumer.index)!;
    expect(id).toBeTruthy();expect(map.byElementId.get(id)?.statementIndex).toBe(consumer.index);
    const declared=analysis.definitionsByStatementId.get(definition.sid)!;
    expect(declared).toMatchObject({statementId:definition.sid,statementIndex:definition.index,name:entry.definition});
    expect(declared.exports).toEqual([expect.objectContaining({kind:"geometry",name:entry.body,ownerModuleDefinitionStatementId:definition.sid,
      exportedStatementId:body.sid,exportedStatementIndex:body.index,category:entry.kind,interfaceType:entry.kind,sourceSlot:expect.objectContaining({shorthand:true,targetStatementId:body.sid})})]);
    expect(analysis.instancesByStatementId.get(instance.sid)).toMatchObject({statementId:instance.sid,statementIndex:instance.index,name:entry.instance,
      callerModuleDefinitionStatementId:null,calleeResolution:"resolved",callee:{definitionStatementId:definition.sid,definitionStatementIndex:definition.index,name:entry.definition}});
    const refs=analysis.rootGeometryReferencesByStatementId.get(consumer.sid)?.filter(site=>!site.runtimeOnly&&site.parameterKey==="source");
    expect(refs).toHaveLength(1);
    const ref=refs![0]!.reference,token=`${entry.instance}.${entry.body}`;
    expect(ref).toMatchObject({source:token,resolution:"deferred",target:{kind:"deferredModuleExport",instanceStatementId:instance.sid,
      instanceStatementIndex:instance.index,instanceName:entry.instance,exportName:entry.body,expectedGeometryKind:entry.kind,expectedInterfaceType:entry.kind}});
    const target=ref.target;
    if(target?.kind!=="deferredModuleExport")throw Error("missing actual exported reference");
    const row=lines.findIndex(line=>line.includes(`source:${token}`)||line.includes(`source: ${token}`));
    const character=lines[row]!.indexOf(token),from=lines.slice(0,row).join("\n").length+1+character;
    const logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===row+1)!;
    for(const [span,start,end] of [[target.referenceSpan,from,from+token.length],[target.instanceSpan,from,from+entry.instance.length],
      [target.memberSpan,from+entry.instance.length+1,from+token.length]] as const){
      expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,span)?.segments).toEqual([{from:start,to:end}]);
    }
    const own=materializedRuntimeElementId("moduleBody",[instance.sid,body.sid]);
    const runtime=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!.get(id)?.get("source");
    expect(runtime).toMatchObject({kind:"drawable",elementId:own,geometryType:entry.kind});
    expect(runtime).not.toHaveProperty("pointKey");
    if(entry.kind==="point")expect(runtime).not.toHaveProperty("stagePath");
    expect(input.geometryInputTargets?.find(row=>row.elementId===id)?.parameters).toContainEqual({parameterKey:"source",target:runtime});
    expect(materialization.originByRuntimeElementId.get(own)).toMatchObject({kind:"moduleBody",sourceStatementId:body.sid,sourceStatementIndex:body.index,
      moduleDefinitionStatementId:definition.sid,callerModuleDefinitionStatementId:null,instancePath:[instance.sid],runtimeInstancePath:[instance.sid]});
    expect(materialization.runtimeIdentityByElementId.get(own)).toMatchObject({kind:"moduleBody",path:[instance.sid,body.sid]});
    expect(materialization.originByRuntimeElementId.get(materializedRuntimeElementId("moduleInstance",[instance.sid]))).toMatchObject({
      kind:"moduleInstance",sourceStatementId:instance.sid,sourceStatementIndex:instance.index,moduleDefinitionStatementId:definition.sid,instancePath:[instance.sid]});
    expect(materialization.elementIdBySourceStatementIndex.get(consumer.index)).toBe(id);
    expect(id).not.toBe(own);
    for(const delta of [0,entry.instance.length+1,token.length]){
      const caret={line:row,character:character+delta};
      expect(queryDslDrawableEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslMaterializedPointOperandEvaluationResult(doc,caret)).toBeNull();
      const selected=queryDslMaterializedGeometryOperandEvaluationResult(doc,caret);
      if(entry.kind==="point"&&delta!==0)expect(selected).toMatchObject({elementId:id,modulePointId:own,role:"reference",token:{from:from+entry.instance.length+1,to:from+token.length}});
      else if(entry.kind==="line"&&delta!==0)expect(selected).toMatchObject({elementId:id,source:{kind:"moduleDrawable",elementId:own,instanceId:materializedRuntimeElementId("moduleInstance",[instance.sid]),stagePath:["final"]},role:"reference"});
      else expect(selected).toBeNull();
    }
    const selected=queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:row,character:character+entry.instance.length+1});
    const publicationTarget=selected&&"modulePointId" in selected?selected:null;
    return {...entry,id,own,publicationTarget};
  });
  expect(new Set(targets.flatMap(row=>[row.id,row.own])).size).toBe(12);
  const provided=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof provided!=="string"||!isAbsolute(provided))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:provided});
  try {
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluateInput(input)]){
      expect(payload.errors.length).toBeGreaterThan(0);
      expect(payload).not.toHaveProperty("inspectionResult");
      const result=evaluationPayloadToResult(payload);
      for(const row of targets){
        if(row.number===null){expect(drawableEvaluationResultRows(result,row.own,["point"])).toBeNull();expect(drawableEvaluationResultRows(result,row.id,["point"])).toBeNull();expect(materializedPointOperandEvaluationResultRows(result,row.publicationTarget!)).toBeNull();continue;}
        if(row.kind==="point"){
          expect(runtimeDrawableAtStage(result,row.id,["base"])).toMatchObject({elementId:row.id,kind:"point",x:row.number,y:4});
          expect(materializedPointOperandEvaluationResultRows(result,row.publicationTarget!)?.map(value=>value.value)).toEqual([[row.number,4],row.number,4]);
        }
        for(const id of [row.own,row.id]){
          expect(result.computedGeometry.get(id)).toMatchObject(row.kind==="point"?{elementId:id,kind:"point",x:row.number,y:4}:
            {elementId:id,kind:"line",start:{x:0,y:0},end:{x:row.number,y:0},length:row.number});
        }
      }
    }
    const limited={...options,evaluationLimitIndex:0};
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,limited),await rust.evaluateInput(buildRustEvaluationInput(fixture.elements,limited))]){
      const result=evaluationPayloadToResult(payload);
      for(const row of targets){expect(drawableEvaluationResultRows(result,row.own,[row.kind])).toBeNull();if(row.publicationTarget)expect(materializedPointOperandEvaluationResultRows(result,row.publicationTarget)).toBeNull();}
    }
  } finally {await rust.dispose();}
},90000);

it.each(["Private","Missing"])("#2203 S0 test-only denies nonexported and missing local member %s", member=>{
  const lines=["nui 1","module M(x: number) {","  point P=coordinate(x:x,y:4)","  point Private=coordinate(x:99,y:99)","  export { P }","}",
    "instance First=M(x:3)",`point A=from(source:First.${member})`];
  const compiled=compileFreshCanonicalText(lines.join("\n"),true);
  expect(compiled.status).toBe("fatal");
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({severity:"error",line:8,
    code:member==="Private"?"module-private-member":"module-undefined-export"}));
  // No valid canonical fixture or Rust request can be constructed.

});

it.each(["First.P","First","Before"])("#2203 S0 test-only direct point and instance mutation selectors are illegal: %s", selector=>{
  const lines=["nui 1","module M() {","  point P=coordinate(x:3,y:4)","  export {P}","}","instance First=M()",
    "point Before=from(source:First.P)",`move ${selector}(from:(3,4),to:(30,40))`,"point After=from(source:First.P)"];
  const compiled=compileFreshCanonicalText(lines.join("\n"),true);
  expect(compiled.status).toBe("fatal");
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({severity:"error",line:8,
    code:selector==="First"?"unresolved-transformation-target":"transformation-target-kind-incompatible"}));
});

it("#2203 S0 test-only independent direct coordinate export stays final across an unrelated line mutation", async ()=>{
  const lines=["nui 1","module M() {","  line L=segment(start:(3,4),end:(13,4))","  point Marker=coordinate(x:3,y:4)","  export {Marker,L}","}","instance First=M()",
    "point Before=from(source:First.Marker)","move First.L(from:(0,0),to:(10,20))",
    "point After=from(source:First.Marker)","line LineAfter=from(source:First.L)","move LineAfter(from:(0,0),to:(1,2))"];
  const source=lines.join("\n"),fixture=fixtureFromSource(source,true),doc=fixture.compiled!.doc,map=doc.statementMap!,analysis=doc.moduleSemanticAnalysis!;
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const options=optionsFor(fixture),wire=buildRustEvaluationInput(fixture.elements,options);
  expect(canUseRustEvaluationForElements(fixture.elements,options)).toBe(true);
  const instanceIndex=doc.statements.findIndex(st=>st.name==="First"),body=doc.statements.findIndex(st=>st.name==="Marker"),lineBody=doc.statements.findIndex(st=>st.name==="L");
  const instanceId=map.statementIdByStatementIndex!.get(instanceIndex)!,bodyId=map.statementIdByStatementIndex!.get(body)!;
  const own=materializedRuntimeElementId("moduleBody",[instanceId,bodyId]);
  const lineOwn=materializedRuntimeElementId("moduleBody",[instanceId,map.statementIdByStatementIndex!.get(lineBody)!]);
  const targets=["Before","After"].map(name=>{
    const index=doc.statements.findIndex(st=>st.name===name),sid=map.statementIdByStatementIndex!.get(index)!,id=map.elementIdByStatementIndex.get(index)!;
    const refs=analysis.rootGeometryReferencesByStatementId.get(sid)?.filter(site=>!site.runtimeOnly&&site.parameterKey==="source");
    expect(refs).toHaveLength(1);
    expect(refs![0]!.reference.target).toMatchObject({kind:"deferredModuleExport",instanceStatementId:instanceId,exportName:"Marker",expectedInterfaceType:"point"});
    const expected={kind:"drawable",elementId:own,geometryType:"point"};
    expect(doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!.get(id)?.get("source")).toEqual(expected);
    expect(wire.geometryInputTargets?.find(row=>row.elementId===id)?.parameters).toContainEqual({parameterKey:"source",target:expected});
    const row=lines.findIndex(line=>line.startsWith(`point ${name}`)),char=lines[row]!.indexOf("Marker");
    for(const offset of [0,1,"Marker".length]){
      const caret={line:row,character:char+offset};
      expect(queryDslDrawableEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toMatchObject({elementId:id,modulePointId:own,role:"reference"});
    }
    for(const token of ["First.","from(","source:"])expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:row,character:lines[row]!.indexOf(token)})).toBeNull();
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:row,character:char-1})).toBeNull();
    return id;
  });
  expect(new Set([own,...targets]).size).toBe(3);
  const lineDestIndex=doc.statements.findIndex(st=>st.name==="LineAfter"),lineDest=map.elementIdByStatementIndex.get(lineDestIndex)!;
  const provided=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof provided!=="string"||!isAbsolute(provided))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:provided});
  try {
    for(const payload of [evaluateElementsReferencePayload(fixture.elements,options),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);expect(payload).not.toHaveProperty("inspectionResult");
      const result=evaluationPayloadToResult(payload);
      for(const id of [own,...targets])expect(result.computedGeometry.get(id)).toMatchObject({kind:"point",elementId:id,x:3,y:4});
      expect(result.computedGeometry.get(lineOwn)).toMatchObject({kind:"line",elementId:lineOwn,start:{x:13,y:24},end:{x:23,y:24}});
      expect(result.computedGeometry.get(lineDest)).toMatchObject({kind:"line",elementId:lineDest,start:{x:14,y:26},end:{x:24,y:26}});
    }
  } finally{await rust.dispose();}
},90000);

it("#2203 S0 test-only calculation-only instance is not an ordinary drawable export owner", async ()=>{
  const lines=["nui 1","module M() {","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}",
    "const instance Hidden=M()","point Read=from(source:Hidden.Marker)"];
  const fixture=fixtureFromSource(lines.join("\n"),true),doc=fixture.compiled!.doc,map=doc.statementMap!;
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const index=doc.statements.findIndex(st=>st.name==="Hidden"),statementId=map.statementIdByStatementIndex!.get(index)!;
  const id=materializedRuntimeElementId("moduleInstance",[statementId]);
  expect(doc.moduleMaterialization?.calculationOnlyInstanceIds?.has(id)).toBe(true);
  expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:6,character:lines[6]!.indexOf("Marker")})).toBeNull();
});

it("#2203 S0 test-only import without graph authority can compile provisionally but is outside local scope", ()=>{
  const lines=["nui 1",'import "./missing.nui" as bad',"module M() {","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}",
    "instance First=M()","point Read=from(source:First.Marker)"];
  const compiled=compileFreshCanonicalText(lines.join("\n"),true);
  expect(compiled.status).toBe("valid");
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.doc.moduleRuntimeContext).toBeUndefined();
  expect(compiled.doc.statements.some(statement=>statement.kind==="import")).toBe(true);
  expect(queryDslMaterializedGeometryOperandEvaluationResult(compiled.doc,{line:7,character:lines[7]!.indexOf("Marker")})).toBeNull();
});

it("#2203 S1 rejects forged direct local point proof and preserves selected-owner bound", async ()=>{
  const lines=["nui 1","module M(){","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}","instance First=M()","instance Second=M()",
    "point Read=from(source:First.Marker)","point Other=from(source:Second.Marker)","line WrongKind=segment(start:(0,0),end:(5,0))"];
  const fixture=fixtureFromSource(lines.join("\n"),true),doc=fixture.compiled!.doc,map=doc.statementMap!,semantic=doc.moduleSemanticAnalysis!,mat=doc.moduleMaterialization!;
  const caret={line:7,character:lines[7]!.indexOf("Marker")};
  const selected=queryDslMaterializedGeometryOperandEvaluationResult(doc,caret);
  if(!selected||!("modulePointId" in selected))throw Error("expected proven point operand");
  const other=queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:8,character:lines[8]!.indexOf("Marker")});
  if(!other||!("modulePointId" in other))throw Error("expected distinct equal point operand");
  const owner=selected.destinationStatementId,list=semantic.rootGeometryReferencesByStatementId.get(owner)!,site=list[0]!,ref=site.reference,target=ref.target;
  if(target?.kind!=="deferredModuleExport")throw Error("expected authored local export use");
  const instance=semantic.instancesByStatementId.get(target.instanceStatementId)!,definition=semantic.definitionsByStatementId.get(instance.callee!.definitionStatementId)!;
  const inputMap=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!,lowered=inputMap.get(selected.elementId)!.get("source")!;
  if(!("kind" in lowered)||lowered.kind!=="drawable")throw Error("expected point lower");
  const withReference=(reference:typeof ref)=>({...doc,moduleSemanticAnalysis:{...semantic,rootGeometryReferencesByStatementId:new Map(semantic.rootGeometryReferencesByStatementId).set(owner,[{...site,reference}])}});
  const withTarget=(next:typeof target)=>withReference({...ref,target:next});
  const withDefinition=(def:typeof definition)=>({...doc,moduleSemanticAnalysis:{...semantic,definitionsByStatementId:new Map(semantic.definitionsByStatementId).set(definition.statementId,def)}});
  const withLower=(value:typeof lowered)=>({...doc,moduleGeometryRuntime:{...doc.moduleGeometryRuntime!,geometryInputTargetsByRuntimeElementId:new Map(inputMap).set(selected.elementId,new Map(inputMap.get(selected.elementId)).set("source",value))}});
  const wrongOrigin={...mat.originByRuntimeElementId.get(selected.modulePointId)!,sourceStatementId:"foreign"};
  const wrongIdentity={...mat.runtimeIdentityByElementId.get(selected.modulePointId)!,path:["foreign"]};
  const lexical=doc.sourceLexicalNamespace!,root=lexical.scopeIndex.rootScopeId,rootCell=lexical.declarationsByScopeAndName.get(root)!;
  const first=rootCell.get("First")![0]!;
  const exportEntry=definition.exports[0]!,slot=exportEntry.sourceSlot!;
  const cases=[
    {...doc,sourceLexicalNamespace:{...lexical,declarationsByScopeAndName:new Map(lexical.declarationsByScopeAndName).set(root,new Map(rootCell).set("First",[first,first]))}},
    withDefinition({...definition,exports:[{...exportEntry,sourceSlot:{...slot,targetStatementId:"foreign"}}]}),
    withReference({...ref,source:"Second.Marker"}),withReference({...ref,span:{...ref.span,end:ref.span.end-1}}),
    withTarget({...target,memberSpan:target.instanceSpan}),withTarget({...target,instanceStatementId:"foreign"}),
    withTarget({...target,stagePath:["base"]}),withTarget({...target,pointKey:"start"}),
    {...doc,moduleSemanticAnalysis:{...semantic,rootGeometryReferencesByStatementId:new Map(semantic.rootGeometryReferencesByStatementId).set(owner,[site,site])}},
    {...doc,moduleSemanticAnalysis:{...semantic,rootGeometryReferencesByStatementId:new Map(semantic.rootGeometryReferencesByStatementId).set(owner,Array.from({length:20001},()=>site))}},
    withDefinition({...definition,exports:[...definition.exports,...definition.exports]}),
    withDefinition({...definition,exports:Array.from({length:20001},()=>definition.exports[0]!)}),
    {...doc,statementMap:{...map,statementIndexByStatementId:new Map([...map.statementIndexByStatementId!].filter(([key])=>key!==instance.statementId))}},
    {...doc,moduleMaterialization:{...mat,originByRuntimeElementId:new Map(mat.originByRuntimeElementId).set(selected.modulePointId,wrongOrigin)}},
    {...doc,moduleMaterialization:{...mat,runtimeIdentityByElementId:new Map(mat.runtimeIdentityByElementId).set(selected.modulePointId,wrongIdentity)}},
    {...doc,moduleMaterialization:{...mat,calculationOnlyInstanceIds:new Set([materializedRuntimeElementId("moduleInstance",[instance.statementId])])}},
    withLower({...lowered,elementId:other.modulePointId}),withLower({...lowered,stagePath:["base"]}),withLower({...lowered,pointKey:"start"}),
    withLower({...lowered,elementId:selected.elementId})
  ];
  for(const candidate of cases)expect(queryDslMaterializedGeometryOperandEvaluationResult(candidate,caret)).toBeNull();
  // Keep the actual parser statement and lexical/semantic references intact;
  // physical source payload disagreement itself must refuse the target.
  const statement=doc.statements[selected.statementIndex]!;
  if(statement.kind!=="element")throw Error("expected destination");
  const original=statement.payloadPhysicalSpans,physical=original!.source!;
  try{
    Object.assign(statement,{payloadPhysicalSpans:{...original,source:{...physical,sourceRevision:physical.sourceRevision+1}}});
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toBeNull();
  }finally{Object.assign(statement,{payloadPhysicalSpans:original});}
  expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toEqual(selected);
  const statementSome=vi.spyOn(doc.statements,"some"),statementEntries=vi.spyOn(doc.statements,"entries"),instanceScan=vi.spyOn(semantic.instances,"find"),
    definitionScan=vi.spyOn(semantic.definitions,"find"),originScan=vi.spyOn(mat.originByRuntimeElementId,"values"),lexicalScan=vi.spyOn(doc.sourceLexicalNamespace!.allDeclarations,"find");
  try{
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:7,character:lines[7]!.indexOf("from")})).toBeNull();
    expect(statementSome).toHaveBeenCalledTimes(1);statementSome.mockClear();
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toEqual(selected);
    expect(statementSome).toHaveBeenCalledTimes(1); // pre-existing bounded import guard only
    for(const spy of [statementEntries,instanceScan,definitionScan,originScan,lexicalScan])expect(spy).not.toHaveBeenCalled();
  }finally{for(const spy of [statementSome,statementEntries,instanceScan,definitionScan,originScan,lexicalScan])spy.mockRestore();}
  const options=optionsFor(fixture),result=evaluationPayloadToResult(evaluateElementsReferencePayload(fixture.elements,options));
  const source=result.computedGeometry.get(selected.modulePointId)!,dest=result.computedGeometry.get(selected.elementId)!,base=result.preMutationGeometry!.get(selected.elementId)!;
  if(source.kind!=="point"||dest.kind!=="point"||base.kind!=="point")throw Error("point proof fixture");
  const expected=[[3,4],3,4];
  expect(materializedPointOperandEvaluationResultRows(result,selected)?.map(row=>row.value)).toEqual(expected);
  const line=result.computedGeometry.get(map.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name==="WrongKind"))!)!;
  expect(line.kind).toBe("line");
  expect(materializedPointOperandEvaluationResultRows({...result,effectiveVisibleElementIds:new Set([...result.effectiveVisibleElementIds!].filter(id=>id!==selected.modulePointId&&id!==selected.elementId))},selected)?.map(row=>row.value)).toEqual(expected);
  const corruptions=[
    {...result,computedGeometry:new Map(result.computedGeometry).set(selected.modulePointId,{...line,elementId:selected.modulePointId})},
    {...result,computedGeometry:new Map([...result.computedGeometry].filter(([id])=>id!==selected.modulePointId))},
    {...result,computedGeometry:new Map(result.computedGeometry).set(selected.modulePointId,result.computedGeometry.get(other.modulePointId)!)},
    {...result,computedGeometry:new Map(result.computedGeometry).set(selected.modulePointId,{...source,x:99})},
    {...result,computedGeometry:new Map(result.computedGeometry).set(selected.modulePointId,{...source,x:Infinity})},
    {...result,computedGeometry:new Map(result.computedGeometry).set(selected.elementId,{...dest,y:99})},
    {...result,preMutationGeometry:new Map(result.preMutationGeometry).set(selected.elementId,{...base,x:99})},
    {...result,preMutationGeometry:new Map([...result.preMutationGeometry!].filter(([id])=>id!==selected.elementId))},
    {...result,evaluatedElementIds:new Set([...result.evaluatedElementIds!].filter(id=>id!==selected.modulePointId))},
    {...result,effectiveEnabledElementIds:new Set([...result.effectiveEnabledElementIds!].filter(id=>id!==selected.modulePointId))},
    {...result,conditionInactiveElementIds:new Set([...result.conditionInactiveElementIds!,selected.modulePointId])},
    {...result,effectiveEnabledElementIds:new Set([...result.effectiveEnabledElementIds!].filter(id=>id!==selected.elementId))},
    {...result,evaluatedElementIds:new Set([...result.evaluatedElementIds!].filter(id=>id!==selected.elementId))},
    {...result,conditionInactiveElementIds:new Set([...result.conditionInactiveElementIds!,selected.elementId])},
    {...result,errors:[...result.errors,{elementId:selected.modulePointId,elementName:"Marker",missingDependencyId:"bad",message:"failure"}]},
    {...result,errors:[...result.errors,{elementId:selected.elementId,elementName:"Read",missingDependencyId:"bad",message:"failure"}]}
  ];
  for(const corrupt of corruptions)expect(materializedPointOperandEvaluationResultRows(corrupt,selected)).toBeNull();
});

it.each(["renamed","explicitSameName","alias","derived","namespace","example","generated","conditional","definition"] as const)("#2203 S1 leaves actual %s public geometry use outside the narrow route", mode=>{
  const exported=mode==="renamed"?"  export { Public: Marker }":mode==="explicitSameName"?"  export { Marker: Marker }":mode==="alias"?"  const Alias:point=Marker\n  export {Alias}":"  export {Marker}";
  const member=mode==="renamed"?"Public":mode==="alias"?"Alias":"Marker";
  const declaration=mode==="derived"?"  point Base=coordinate(x:1,y:2)\n  point Marker=offset(from:Base,dx:2,dy:2)":"  point Marker=coordinate(x:3,y:4)";
  const suffix=mode==="namespace"?["namespace N {","  instance First=M()",`  point Read=from(source:First.${member})`,"}"]:
    mode==="example"?["example {","  instance First=M()",`  point Read=from(source:First.${member})`,"}"]:
    mode==="generated"?["for i in range(min:0,max:0,step:1) {","  instance First=M()",`  point Read=from(source:First.${member})`,"}"]:
    mode==="conditional"?["if (true) {","  instance First=M()",`  point Read=from(source:First.${member})`,"}"]:
    mode==="definition"?["module Wrap(){","  instance First=M()",`  point Read=from(source:First.${member})`,"}","instance Outer=Wrap()"]:
    ["instance First=M()",`point Read=from(source:First.${member})`];
  const lines=["nui 1","module M(){",...declaration.split("\n"),...exported.split("\n"),"}",...suffix];
  const fixture=fixtureFromSource(lines.join("\n"),true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const row=lines.findIndex(line=>line.includes(`source:First.${member}`));
  expect(queryDslMaterializedGeometryOperandEvaluationResult(fixture.compiled!.doc,{line:row,character:lines[row]!.indexOf(`.${member}`)+1})).toBeNull();
});

describe("#2214 S0 graph source-use proof only", () => {
  it.each([false,true])("retains each ordinary point operand's exact owner, not an equal-valued sibling (ordered=%s)", async ordered => {
    const lines=["nui 1",'import "./parts.nui" as lib',
      ...(ordered?["instance Part=lib::Mark()","for i in range(min:0,max:0,step:1) carry count:number=0 {","  next count=count+1","}"]:[]),
      "point P=coordinate(x:4,y:6)","point Twin=coordinate(x:4,y:6)",
      "line Use=segment(start:P,end:Twin)","namespace N {","  point P=coordinate(x:8,y:9)",
      "  line Nested=segment(start:P,end:Twin)","}","line Qualified=segment(start:N::P,end:P)"];
    const source=lines.join("\n"),{root,artifact,context,doc}=await compileSavedPointGraph(source);
    const map=doc.statementMap!,semantic=context.analysisFor(root.documentId)!;
    expect(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis).toBe(semantic);
    expect(Boolean(doc.moduleMaterialization)).toBe(ordered);
    expect(map.sourceRevision).toBe(root.sourceRevision);
    expect(doc.spans.sourceMap.sourceRevision).toBe(root.sourceRevision);
    expect(doc.spans.sourceMap.source).toBe(source);
    const options=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
    expect(canUseRustEvaluationForElements(doc.document.elements,options)).toBe(true);
    const input=buildRustEvaluationInput(doc.document.elements,options);
    expect(input.inspectionSelector).toBeUndefined();
    const index=(prefix:string)=> {
      const row=lines.findIndex(line=>line.startsWith(prefix));
      const offset=lines.slice(0,row).join("\n").length+1;
      const statementIndex=doc.statements.findIndex(statement=>statement.documentRange.from===offset);
      expect(statementIndex).toBeGreaterThan(0);
      const sid=artifact.statementIdByStatementIndex.get(statementIndex)!;
      expect(map.statementIdByStatementIndex!.get(statementIndex)).toBe(sid);
      expect(map.statementIndexByStatementId!.get(sid)).toBe(statementIndex);
      const id=map.elementIdByStatementIndex.get(statementIndex)!;
      expect(id).toBeTruthy();
      expect(map.byElementId.get(id)).toBe(map.statements[statementIndex]);
      expect(map.statementRangeById.get(sid)).toBe(map.statements[statementIndex]);
      if(ordered){
        const mat=doc.moduleMaterialization!;
        expect(mat.rootDocumentId).toBe(root.documentId);
        expect(mat.elementIdBySourceStatementIndex.get(statementIndex)).toBe(id);
        expect(mat.originByRuntimeElementId.has(id)).toBe(false);
        expect(mat.runtimeIdentityByElementId.has(id)).toBe(false);
      }
      return {row,statementIndex,sid,id};
    };
    const P=index("point P="),Twin=index("point Twin="),shadow=index("  point P=");
    expect(new Set([P.id,Twin.id,shadow.id]).size).toBe(3);
    const cases=[
      [index("line Use="),P,"P","start",4,6],[index("line Use="),Twin,"Twin","end",4,6],
      [index("  line Nested="),shadow,"P","start",8,9],[index("  line Nested="),Twin,"Twin","end",4,6],
      [index("line Qualified="),shadow,"N::P","start",8,9],[index("line Qualified="),P,"P","end",4,6]
    ] as const;
    for(const [consumer,owner,token,endpoint] of cases){
      const sites=semantic.rootGeometryReferencesByStatementId.get(consumer.sid)?.filter(site=>!site.runtimeOnly&&site.parameterKey===endpoint+"Point");
      expect(sites).toHaveLength(1);
      const ref=sites![0]!.reference;
      expect(ref).toMatchObject({source:token,role:"pointReference",resolution:"resolved",target:{kind:"sourceGeometry",statementId:owner.sid,statementIndex:owner.statementIndex,stagePath:["final"]}});
      const char=lines[consumer.row]!.indexOf(endpoint+":")+endpoint.length+1;
      const from=lines.slice(0,consumer.row).join("\n").length+1+char;
      const logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===consumer.row+1)!;
      expect(logical.range.sourceRevision).toBe(root.sourceRevision);
      for(const span of [ref.span,ref.nameSpan!])expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,span)?.segments).toEqual([{from,to:from+token.length}]);
      const anchor={type:"line",[endpoint+"Point"]:{mode:"reference",pointId:owner.id}};
      expect(doc.sourceElementsByStatementIndex.get(consumer.statementIndex)).toMatchObject(anchor);
      expect(doc.document.elements.find(element=>element.id===consumer.id)).toMatchObject(anchor);
      const key=endpoint+"Point";
      const edges=doc.typedDependencyGraph?.directByEndpointId.get("element:"+consumer.id);
      expect(edges).toEqual(expect.arrayContaining([expect.objectContaining({
        kind:"geometry",requiredness:"required",from:expect.objectContaining({kind:"element",id:consumer.id,statementIndex:consumer.statementIndex}),
        to:expect.objectContaining({kind:"geometry-stage",id:transformationStageKey(owner.id,undefined,["final"]),ownerId:owner.id,statementIndex:owner.statementIndex,stagePath:["final"]})
      })]));
      const expectedEdge=edges?.find(edge=>edge.kind==="geometry"&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===owner.id&&edge.to.id===transformationStageKey(owner.id,undefined,["final"]));
      expect(expectedEdge?.activation).toBeUndefined();
      expect(expectedEdge?.to).not.toHaveProperty("occurrenceIndex");
      const lowered=doc.geometryInputTargetsByElementId?.get(consumer.id)?.get(key);
      const runtime=doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId?.get(consumer.id)?.get(key);
      const wire=input.geometryInputTargets?.find(row=>row.elementId===consumer.id)?.parameters.find(row=>row.parameterKey===key)?.target;
      expect(runtime).toBeUndefined();
      if(ordered){
        const expected={kind:"drawable",elementId:owner.id,geometryType:"point",stagePath:["final"],sourceText:token};
        expect(lowered).toMatchObject(expected);
        expect(wire).toMatchObject({kind:"drawable",elementId:owner.id,geometryType:"point",stagePath:["final"]});
        expect(wire).not.toHaveProperty("sourceText");
      }else{
        expect(lowered).toBeUndefined();expect(wire).toBeUndefined();
      }
      for(const cursor of [...new Set([char-1,char,char+Math.floor(token.length/2),char+token.length,char+token.length+1])]){
        const caret={line:consumer.row,character:cursor};
        expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
        expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toBeNull();
        expect(queryDslEvaluationResult(doc,caret)).toBeNull();
        expect(queryDslOrdinaryConstructionOperandEvaluationResult(doc,caret)).toBeNull();
        const selected=queryDslGraphOrdinaryPointOperandEvaluationResult(doc,caret);
        if(!token.includes("::")&&cursor>=char&&cursor<=char+token.length)
          expect(selected).toEqual({elementId:consumer.id,pointId:owner.id,endpoint,statementIndex:consumer.statementIndex,sourceRevision:root.sourceRevision,token:{from,to:from+token.length},offset:from+cursor-char});
        else expect(selected).toBeNull();
      }
    }
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try {
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,options),await rust.evaluateInput(input)]){
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        for(const [consumer,owner,token,endpoint,x,y] of cases){
          expect(result.computedGeometry.get(owner.id)).toMatchObject({kind:"point",elementId:owner.id,x,y});
          expect(result.computedGeometry.get(consumer.id)).toMatchObject({kind:"line",elementId:consumer.id,[endpoint]:{elementId:owner.id,x,y}});
          expect(result.preMutationGeometry?.get(consumer.id)).toMatchObject({kind:"line",elementId:consumer.id,[endpoint+"PointId"]:owner.id,[endpoint]:{elementId:owner.id,x,y}});
          // Test-only reader witness from the independently proven source/consumer IDs.
          // The public graph operand query is not implemented in this slice.
          const char=lines[consumer.row]!.indexOf(endpoint+":")+endpoint.length+1,from=lines.slice(0,consumer.row).join("\n").length+1+char;
          const target={elementId:consumer.id,pointId:owner.id,endpoint,statementIndex:consumer.statementIndex,sourceRevision:root.sourceRevision,token:{from,to:from+token.length},offset:from};
          expect(segmentPointOperandEvaluationResultRows(result,target)).toEqual([{field:"coordinates",value:[x,y]},{field:"x",value:x},{field:"y",value:y}]);
          const otherId=owner.id===P.id?Twin.id:P.id;
          expect(segmentPointOperandEvaluationResultRows(result,{...target,pointId:otherId})).toBeNull();
        }
      }
    }finally{await rust.dispose();}
  });
});

it.each([false,true])("#2214 S0 graph prefix and immutable occurrence proof (ordered=%s)", async ordered=>{
  const lines=["nui 1",'import "./parts.nui" as lib',
    ...(ordered?["instance Part=lib::Mark()","for i in range(min:0,max:0,step:1) carry count:number=0 {","  next count=count+1","}"]:[]),
    "line L=segment(start:(0,0),end:(100,0))","const original:line=L",
    "move L(from:(0,0),to:(10,0))","const shifted:line=L","reverse L()",
    "const reversedStart:point=L#start","line original_preview=from(source:original)",
    "line shifted_preview=from(source:shifted)","point endpoint_preview=from(source:reversedStart)"];
  const source=lines.join("\n"),{root,artifact,context,doc}=await compileSavedPointGraph(source);
  const map=doc.statementMap!,semantic=context.analysisFor(root.documentId)!;
  expect(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis).toBe(semantic);
  // Geometry-value initializers themselves require the graph materialization
  // route even without an explicit instance; the second fixture also uses
  // a saved instance and ordered carry. Do not conflate the two carriers.
  expect(doc.moduleMaterialization?.rootDocumentId).toBe(root.documentId);
  expect(doc.moduleSemanticAnalysis).toBe(semantic);
  expect([...doc.moduleMaterialization!.originByRuntimeElementId.values()].some(origin=>origin.kind==="moduleBody"&&origin.sourceDocumentId===documentIdFromHost("file:///inspection/parts.nui"))).toBe(ordered);
  const index=(prefix:string)=>{
    const row=lines.findIndex(line=>line.startsWith(prefix)),offset=lines.slice(0,row).join("\n").length+1;
    const i=doc.statements.findIndex(statement=>statement.documentRange.from===offset);
    expect(i).toBeGreaterThan(0);const sid=artifact.statementIdByStatementIndex.get(i)!;
    expect(map.statementIdByStatementIndex!.get(i)).toBe(sid);expect(map.statementIndexByStatementId!.get(sid)).toBe(i);
    return {i,row,sid,id:map.elementIdByStatementIndex.get(i)};
  };
  const owner=index("line L="),original=index("const original:"),shifted=index("const shifted:"),reversed=index("const reversedStart:");
  const line=(start:number,end:number)=>({kind:"line",start:{x:start,y:0},end:{x:end,y:0}});
  const cases=[
    [original,"L",["base"],line(0,100),undefined,index("line original_preview")],
    [shifted,"L",[transformationPrefixName(index("move L(").i)],line(10,110),undefined,index("line shifted_preview")],
    [reversed,"L#start",[transformationPrefixName(index("reverse L(").i)],{kind:"point",x:110,y:0},"start",index("point endpoint_preview")]
  ] as const;
  for(const [selected,token,stage,,pointKey,preview] of cases){
    const sites=semantic.rootGeometryReferencesByStatementId.get(selected.sid)?.filter(site=>!site.runtimeOnly);
    expect(sites).toHaveLength(1);
    const ref=sites![0]!.reference;
    expect(ref).toMatchObject({source:token,resolution:"resolved",target:{kind:"sourceGeometry",statementId:owner.sid,statementIndex:owner.i,stagePath:stage,...(pointKey?{pointKey}:{})}});
    const char=lines[selected.row]!.indexOf("=")+1,from=lines.slice(0,selected.row).join("\n").length+1+char;
    const logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===selected.row+1)!;
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,ref.span)?.segments).toEqual([{from,to:from+token.length}]);
    const occurrence={sourceStatementId:selected.sid,instancePath:[]};
    const selectedName=lines[selected.row]!.slice("const ".length,lines[selected.row]!.indexOf(":"));
    const geometryType=pointKey?"point":"line";
    const backing={kind:"sourceGeometry",statementId:owner.sid,statementIndex:owner.i,stagePath:stage,...(pointKey?{pointKey}:{})};
    const consumerSites=semantic.rootGeometryReferencesByStatementId.get(preview.sid)?.filter(site=>!site.runtimeOnly&&site.parameterKey==="source");
    expect(consumerSites).toHaveLength(1);
    expect(consumerSites![0]!.reference).toMatchObject({source:selectedName,resolution:"resolved",target:{kind:"geometryValue",statementId:selected.sid,statementIndex:selected.i,identity:{documentId:root.documentId,localIdentity:selected.sid},backingTarget:backing}});
    const consumerChar=lines[preview.row]!.indexOf("source:")+7,consumerFrom=lines.slice(0,preview.row).join("\n").length+1+consumerChar;
    const consumerLogical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===preview.row+1)!;
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap,consumerLogical,consumerSites![0]!.reference.nameSpan!)?.segments).toEqual([{from:consumerFrom,to:consumerFrom+selectedName.length}]);
    const mat=doc.moduleMaterialization!;
    expect(mat.elementIdBySourceStatementIndex.get(preview.i)).toBe(preview.id);
    expect(mat.elementIdBySourceStatementIndex.get(owner.i)).toBe(owner.id);
    expect(mat.originByRuntimeElementId.has(preview.id!)).toBe(false);
    expect(doc.geometryInputTargetsByElementId?.get(preview.id!)?.get("source")).toMatchObject({kind:"geometryValue",occurrence,geometryType,sourceText:selectedName});
    const runtime={kind:"drawable",elementId:owner.id,geometryType,stagePath:stage,...(pointKey?{pointKey}:{})};
    expect(doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId?.get(preview.id!)?.get("source")).toMatchObject(runtime);
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line:selected.row,character:char})).toBeNull();
  }
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const wire=buildRustEvaluationInput(doc.document.elements,opts);
  expect(wire.inspectionSelector).toBeUndefined();
  for(const [,,stage,,pointKey,preview] of cases)expect(wire.geometryInputTargets?.find(entry=>entry.elementId===preview.id)?.parameters.find(p=>p.parameterKey==="source")?.target).toMatchObject({kind:"drawable",elementId:owner.id,geometryType:pointKey?"point":"line",stagePath:stage,...(pointKey?{pointKey}:{})});
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);
      const result=evaluationPayloadToResult(payload);
      for(const [selected,,stage,expected,pointKey,preview] of cases){
        const occurrence={sourceStatementId:selected.sid,instancePath:[]};
        expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))).toMatchObject({occurrence,value:expected});
        const publication=stage[0]==="base"?result.preMutationGeometry?.get(owner.id!):result.transformationStageGeometry?.get(transformationStageKey(owner.id!,undefined,stage));
        expect(publication).toMatchObject({elementId:owner.id,...(pointKey?line(110,10):expected)});
        expect(result.computedGeometry.get(preview.id!)).toMatchObject({elementId:preview.id,...expected});
      }
      expect(result.computedGeometry.get(owner.id!)).toMatchObject({elementId:owner.id,...line(110,10)});
    }
  }finally{await rust.dispose();}
});

it.each([false,true])("#2214 S0 graph derived source-use is the actual anchor and reached prefix, not final or same-value owner (ordered=%s)", async ordered=>{
  const lines=["nui 1",'import "./parts.nui" as lib',
    ...(ordered?["instance Part=lib::Mark()","for i in range(min:0,max:0,step:1) carry count:number=0 {","  next count=count+1","}"]:[]),
    "line Base=segment(start:(0,0),end:(100,0))",
    "line Twin=segment(start:(0,0),end:(100,0))","point Before=onLine(from:Base#start,distance:20)",
    "move Base(from:(0,0),to:(10,20))","point After=onLine(from:Base#end,distance:20)","reverse Base()",
    "point TwinRead=onLine(from:Twin#start,distance:20)","point Failed=coordinate(x:1/0,y:0)",
    "line Failure=segment(start:Failed,end:(0,0))","const Observed:number=Base#length"];
  const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
  const map=doc.statementMap!,semantic=context.analysisFor(root.documentId)!;
  const index=(name:string)=>{
    const i=doc.statements.findIndex(statement=>statement.name===name);
    const sid=artifact.statementIdByStatementIndex.get(i)!;
    expect(map.statementIdByStatementIndex!.get(i)).toBe(sid);expect(map.statementIndexByStatementId!.get(sid)).toBe(i);
    return {i,sid,id:map.elementIdByStatementIndex.get(i)!};
  };
  const base=index("Base"),twin=index("Twin"),failed=index("Failed"),failure=index("Failure");
  const moveRow=lines.findIndex(line=>line.startsWith("move Base(")),moveOffset=lines.slice(0,moveRow).join("\n").length+1;
  const moveIndex=doc.statements.findIndex(st=>st.documentRange.from===moveOffset),moveSid=artifact.statementIdByStatementIndex.get(moveIndex)!;
  expect(moveIndex).toBeGreaterThan(base.i);expect(map.statementIndexByStatementId!.get(moveSid)).toBe(moveIndex);
  expect(map.statementIdByStatementIndex!.get(moveIndex)).toBe(moveSid);
  const prefix=transformationPrefixName(moveIndex);
  expect(base.id).not.toBe(twin.id);
  const cases=[
    [index("Before"),base,"Base#start","start","base",0,0,20,0],
    [index("After"),base,"Base#end","end",prefix,110,20,90,20],
    [index("TwinRead"),twin,"Twin#start","start","final",0,0,20,0]
  ] as const;
  for(const [consumer,owner,token,pointKey,stage] of cases){
    const site=semantic.rootGeometryReferencesByStatementId.get(consumer.sid)?.filter(site=>!site.runtimeOnly&&site.parameterKey==="endpoint");
    expect(site).toHaveLength(1);
    expect(site![0]!.reference).toMatchObject({source:token,role:"lineEndpointReference",resolution:"resolved",target:{kind:"sourceGeometry",statementId:owner.sid,pointKey,stagePath:[stage]}});
    const row=lines.findIndex(line=>line.includes("from:"+token)),char=lines[row]!.indexOf(token);
    const from=lines.slice(0,row).join("\n").length+1+char;
    const logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===row+1)!;
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,site![0]!.reference.span)?.segments).toEqual([{from,to:from+token.length}]);
    expect(doc.sourceElementsByStatementIndex.get(consumer.i)).toMatchObject({type:"lineDivisionPoint",endpoint:{lineId:owner.id,endpointKey:pointKey}});
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,site![0]!.reference.nameSpan!)?.segments).toEqual([{from,to:from+token.indexOf("#")}]);
    const mat=doc.moduleMaterialization!;
    expect(mat.rootDocumentId).toBe(root.documentId);
    expect(mat.elementIdBySourceStatementIndex.get(consumer.i)).toBe(consumer.id);
    expect(mat.elementIdBySourceStatementIndex.get(owner.i)).toBe(owner.id);
    expect(mat.originByRuntimeElementId.has(consumer.id)).toBe(false);
    const lowering={kind:"drawable",elementId:owner.id,geometryType:"line",pointKey,stagePath:[stage]};
    expect(doc.geometryInputTargetsByElementId?.get(consumer.id)?.get("endpoint")).toMatchObject({...lowering,sourceText:token});
    expect(doc.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId?.get(consumer.id)?.get("endpoint")).toMatchObject(lowering);
    expect(queryDslSegmentPointOperandEvaluationResult(doc,{line:row,character:char+token.indexOf("#")})).toBeNull();
  }
  const scalarCaret={line:lines.length-1,character:lines.at(-1)!.indexOf("length")};
  // The existing graph staged scalar property token is not currently admitted.
  // Keep it a separate baseline; the geometry-only operand route cannot claim it.
  expect(queryDslEvaluationResult(doc,scalarCaret)).toBeNull();
  expect(queryDslSegmentPointOperandEvaluationResult(doc,scalarCaret)).toBeNull();
  const scalar=queryDslEvaluationResult(doc,{line:lines.length-1,character:lines.at(-1)!.indexOf("Observed")});
  expect(scalar).toBeTruthy();
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try {
    for(const limit of [undefined,1]){
      const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:limit});
      expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
      const wire=buildRustEvaluationInput(doc.document.elements,opts);
      for(const [consumer,owner,,pointKey,stage] of cases)expect(wire.geometryInputTargets?.find(entry=>entry.elementId===consumer.id)?.parameters.find(p=>p.parameterKey==="endpoint")?.target).toMatchObject({kind:"drawable",elementId:owner.id,geometryType:"line",pointKey,stagePath:[stage]});
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
        const result=evaluationPayloadToResult(payload);
        for(const [consumer,owner,,pointKey,stage,x,y,outX,outY] of cases){
          if(limit!==undefined){
            expect(result.evaluatedElementIds?.has(consumer.id)).toBe(false);
            expect(result.computedGeometry.has(consumer.id)).toBe(false);
            continue;
          }
          const publication=stage==="final"?result.computedGeometry.get(owner.id):stage==="base"?result.preMutationGeometry?.get(owner.id):result.transformationStageGeometry?.get(transformationStageKey(owner.id,undefined,[stage]));
          expect(publication).toMatchObject({elementId:owner.id,kind:"line",[pointKey]:{x,y}});
          expect(result.computedGeometry.get(consumer.id)).toMatchObject({elementId:consumer.id,kind:"point",x:outX,y:outY});
          expect(runtimeDrawableAtStage(result,owner.id,[stage])).toBe(publication);
          expect(runtimeDrawableAtStage(result,owner.id,["$prefix:999999"])).toBeNull();
          expect(runtimeDrawableAtStage(result,owner.id,[stage,"final"])).toBeNull();
          if(stage===prefix){
            expect(runtimeDrawableAtStage(result,twin.id,[stage])).toBeNull();
            const key=transformationStageKey(owner.id,undefined,[stage]);
            const wrongOwner=new Map(result.transformationStageGeometry).set(key,{...publication!,elementId:twin.id});
            expect(runtimeDrawableAtStage({...result,transformationStageGeometry:wrongOwner},owner.id,[stage])).toBeNull();
            const missing=new Map(result.transformationStageGeometry);missing.delete(key);
            expect(runtimeDrawableAtStage({...result,transformationStageGeometry:missing},owner.id,[stage])).toBeNull();
          }
        }
        if(limit===undefined){
          expect(result.errors).toEqual(expect.arrayContaining([expect.objectContaining({elementId:failed.id})]));
          expect(result.computedGeometry.has(failed.id)).toBe(false);
          expect(result.computedGeometry.has(failure.id)).toBe(false);
          expect(result.computedGeometry.get(base.id)).toMatchObject({kind:"line",start:{x:110,y:20},end:{x:10,y:20}});
          expect(readDslEvaluationResult(scalar!,result)).toEqual({kind:"number",value:100});
        }
      }
    }
  }finally{await rust.dispose();}
});

it("#2214 S0 exact graph root and twin dependency point identities survive identical values and source text", async()=>{
  const lines=["nui 1",'import "./left.nui" as a','import "./right.nui" as b',
    "instance First=a::Mark()","instance Second=b::Mark()","point P=coordinate(x:4,y:6)",
    "line Use=segment(start:P,end:P)"];
  const source=lines.join("\n");
  const savedSource="nui 1\nexport module Mark(){\n  point P=coordinate(x:4,y:6)\n  export {P}\n}";
  const paths=["file:///proof/left.nui","file:///proof/right.nui"].map(documentIdFromHost);
  const compile=async(name:string,sourceRevision:number)=>{
    const root={kind:"root-current" as const,sourceRevision,normalizedSource:source,documentId:documentIdFromHost("file:///proof/"+name+".nui")};
    const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async(_importer,request)=>{
        const id=request==="./left.nui"?paths[0]:request==="./right.nui"?paths[1]:undefined;
        return id?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:id,savedSourceFingerprint:savedSourceFingerprintFromHost(request+":same-bytes"),normalizedSource:savedSource}}:{status:"failed",reason:"missing"};
      }}});
    const artifact=graph.nodes.get(root.documentId)!.artifact;
    const ctx=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    expect(graph.valid).toBe(true);expect(ctx.valid).toBe(true);expect(graph.dependencyFingerprints.size).toBe(2);
    const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision,moduleRuntimeContext:ctx});
    expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
    if(!isLastGoodDslDocument(compiled))throw Error("missing canonical graph compilation");
    const map=compiled.statementMap!,mat=compiled.moduleMaterialization!,semantic=ctx.analysisFor(root.documentId)!;
    expect(map.sourceRevision).toBe(sourceRevision);expect(compiled.spans.sourceMap.sourceRevision).toBe(sourceRevision);
    expect(artifact.source).toBe(graph.rootSource);
    expect(mat.rootDocumentId).toBe(root.documentId);
    expect(compiled.moduleSemanticAnalysis).toBe(semantic);
    const pointIndex=compiled.statements.findIndex(st=>st.name==="P"),useIndex=compiled.statements.findIndex(st=>st.name==="Use");
    const pointSid=artifact.statementIdByStatementIndex.get(pointIndex)!,useSid=artifact.statementIdByStatementIndex.get(useIndex)!;
    const pointId=map.elementIdByStatementIndex.get(pointIndex)!,useId=map.elementIdByStatementIndex.get(useIndex)!;
    expect(map.statementIdByStatementIndex!.get(pointIndex)).toBe(pointSid);expect(map.statementIdByStatementIndex!.get(useIndex)).toBe(useSid);
    expect(map.statementIndexByStatementId!.get(pointSid)).toBe(pointIndex);expect(map.statementIndexByStatementId!.get(useSid)).toBe(useIndex);
    expect(mat.elementIdBySourceStatementIndex.get(pointIndex)).toBe(pointId);expect(mat.elementIdBySourceStatementIndex.get(useIndex)).toBe(useId);
    expect(mat.originByRuntimeElementId.has(pointId)).toBe(false);expect(mat.runtimeIdentityByElementId.has(pointId)).toBe(false);
    const imported=paths.map(path=>{
      const bodies=[...mat.originByRuntimeElementId].filter(([,o])=>o.kind==="moduleBody"&&o.sourceDocumentId===path);
      expect(bodies).toHaveLength(1);
      return bodies[0]![0];
    });
    expect(new Set([pointId,...imported]).size).toBe(3);
    const sites=semantic.rootGeometryReferencesByStatementId.get(useSid)?.filter(s=>!s.runtimeOnly);
    expect(sites).toHaveLength(2);
    for(const endpoint of ["start","end"]){
      const site=sites?.filter(s=>s.parameterKey===endpoint+"Point");expect(site).toHaveLength(1);
      expect(site![0]!.reference).toMatchObject({source:"P",role:"pointReference",resolution:"resolved",target:{kind:"sourceGeometry",statementIndex:pointIndex,statementId:pointSid,stagePath:["final"],identity:{documentId:root.documentId,localIdentity:pointSid}}});
      const char=lines[6]!.indexOf(endpoint+":")+endpoint.length+1,from=lines.slice(0,6).join("\n").length+1+char;
      const logical=compiled.spans.sourceMap.statements.find(st=>st.range.startLine===7)!;
      expect(physicalSpanForLogicalRange(compiled.spans.sourceMap,logical,site![0]!.reference.nameSpan!)?.segments).toEqual([{from,to:from+1}]);
      const target=compiled.geometryInputTargetsByElementId?.get(useId)?.get(endpoint+"Point");
      expect(target).toMatchObject({kind:"drawable",elementId:pointId,geometryType:"point",stagePath:["final"],sourceText:"P"});
      expect(queryDslMaterializedGeometryOperandEvaluationResult(compiled,{line:6,character:char})).toBeNull();
      expect(queryDslGraphOrdinaryPointOperandEvaluationResult(compiled,{line:6,character:char})).toMatchObject({elementId:useId,pointId,endpoint,sourceRevision});
    }
    return {root,compiled,pointId,useId,imported,pointSid};
  };
  const A=await compile("rootA",17),B=await compile("rootB",18);
  expect(A.root.documentId).not.toBe(B.root.documentId);
  expect(A.compiled.moduleRuntimeContext).not.toBe(B.compiled.moduleRuntimeContext);
  // Existing graph declaration authority is the same candidate source-proof
  // boundary to reuse; the new operand route is still intentionally absent.
  const declarationCaret={line:5,character:lines[5]!.indexOf("P")};
  expect(queryDslGraphDrawableEvaluationResult(A.compiled,declarationCaret)).toMatchObject({elementId:A.pointId});
  expect(queryDslGraphDrawableEvaluationResult(B.compiled,declarationCaret)).toMatchObject({elementId:B.pointId});
  const wrongRoot={...A.compiled,moduleRuntimeContext:B.compiled.moduleRuntimeContext};
  expect(queryDslGraphDrawableEvaluationResult(wrongRoot,declarationCaret)).toBeNull();
  const operandCaret={line:6,character:lines[6]!.indexOf("start:P")+6};
  expect(queryDslGraphOrdinaryPointOperandEvaluationResult(wrongRoot,operandCaret)).toBeNull();
  const use=A.compiled.statements.find(st=>st.name==="Use")!;
  if(use.kind!=="element")throw Error("missing actual dual operand");
  const originalAttrs=use.attrs,originalSpans=use.payloadSpans,originalPhysical=use.payloadPhysicalSpans;
  const first=originalAttrs.find(attr=>attr.key==="start")!;
  try{
    // Actual same-name operands at different tokens; corrupt the second
    // selected physical/logical span into an exact competing tie.
    Object.assign(use,{attrs:originalAttrs.map(attr=>attr.key==="end"?{...first,key:"end"}:attr),
      payloadSpans:{...originalSpans,end:originalSpans.start},
      payloadPhysicalSpans:{...originalPhysical,end:originalPhysical?.start}});
    expect(queryDslGraphOrdinaryPointOperandEvaluationResult(A.compiled,operandCaret)).toBeNull();
  }finally{Object.assign(use,{attrs:originalAttrs,payloadSpans:originalSpans,payloadPhysicalSpans:originalPhysical});}
  expect(queryDslGraphOrdinaryPointOperandEvaluationResult(A.compiled,operandCaret)).toMatchObject({pointId:A.pointId,endpoint:"start"});
  expect(queryDslGraphOrdinaryPointOperandEvaluationResult({...A.compiled,statementMap:{...A.compiled.statementMap!,sourceRevision:B.root.sourceRevision}},operandCaret)).toBeNull();
  expect(queryDslGraphDrawableEvaluationResult({...A.compiled,statementMap:{...A.compiled.statementMap!,sourceRevision:B.root.sourceRevision}},declarationCaret)).toBeNull();
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const {compiled,pointId,useId,imported} of [A,B]){
      const opts=buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex});
      expect(canUseRustEvaluationForElements(compiled.document.elements,opts)).toBe(true);
      const wire=buildRustEvaluationInput(compiled.document.elements,opts);
      for(const endpoint of ["start","end"])expect(wire.geometryInputTargets?.find(row=>row.elementId===useId)?.parameters.find(p=>p.parameterKey===endpoint+"Point")?.target).toMatchObject({kind:"drawable",elementId:pointId,geometryType:"point",stagePath:["final"]});
      for(const payload of [evaluateElementsReferencePayload(compiled.document.elements,opts),await rust.evaluateInput(wire)]){
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        for(const id of [pointId,...imported])expect(result.computedGeometry.get(id)).toMatchObject({kind:"point",elementId:id,x:4,y:6});
        expect(result.computedGeometry.get(useId)).toMatchObject({kind:"line",elementId:useId,start:{elementId:pointId,x:4,y:6},end:{elementId:pointId,x:4,y:6}});
      }
    }
  }finally{await rust.dispose();}
});

it.each([false,true])("#2214 S1 graph point operand rejects corrupt ownership and bounded evidence (ordered=%s)",async ordered=>{
  const lines=["nui 1",'import "./parts.nui" as lib',
    ...(ordered?["instance Part=lib::Mark()","for i in range(min:0,max:0,step:1) carry count:number=0 {","  next count=count+1","}"]:[]),
    "point P=coordinate(x:4,y:6)","point Twin=coordinate(x:4,y:6)",
    "line Use=segment(start:P,end:Twin)","line Later=segment(start:P,end:Twin)"];
  const {root,doc,context}=await compileSavedPointGraph(lines.join("\n"));
  const map=doc.statementMap!,semantic=context.analysisFor(root.documentId)!;
  const namespace=doc.sourceLexicalNamespace!,graph=doc.typedDependencyGraph!;
  const index=(name:string)=>doc.statements.findIndex(st=>st.name===name);
  const pi=index("P"),ti=index("Twin"),ci=index("Use"),li=index("Later");
  const pid=map.elementIdByStatementIndex.get(pi)!,tid=map.elementIdByStatementIndex.get(ti)!,cid=map.elementIdByStatementIndex.get(ci)!;
  const csid=map.statementIdByStatementIndex!.get(ci)!,psid=map.statementIdByStatementIndex!.get(pi)!;
  const crow=lines.findIndex(line=>line.startsWith("line Use")),char=lines[crow]!.indexOf("start:P")+6,caret={line:crow,character:char};
  const query=()=>queryDslGraphOrdinaryPointOperandEvaluationResult(doc,caret);
  const selected=query();expect(selected).toMatchObject({elementId:cid,pointId:pid,endpoint:"start"});
  const reject=(candidate:typeof doc)=>expect(queryDslGraphOrdinaryPointOperandEvaluationResult(candidate,caret)).toBeNull();
  reject({...doc,statementMap:{...map,sourceRevision:root.sourceRevision+1}});
  reject({...doc,statementMap:{...map,statementIndexByStatementId:new Map(map.statementIndexByStatementId).set(psid,ti)}});
  reject({...doc,sourceElementsByStatementIndex:new Map(doc.sourceElementsByStatementIndex).set(pi,doc.sourceElementsByStatementIndex.get(ti)!)});
  const consumer=doc.sourceElementsByStatementIndex.get(ci)!;
  if(consumer.type!=="line")throw Error("missing real line");
  reject({...doc,sourceElementsByStatementIndex:new Map(doc.sourceElementsByStatementIndex).set(ci,{...consumer,startPoint:{mode:"reference",pointId:tid}})});
  const edges=graph.directByEndpointId.get("element:"+cid)!;
  const alteredEdges=edges.filter(edge=>!(edge.kind==="geometry"&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===pid));
  expect(alteredEdges.length).toBeLessThan(edges.length);
  reject({...doc,typedDependencyGraph:{...graph,directByEndpointId:new Map(graph.directByEndpointId).set("element:"+cid,alteredEdges)}});
  reject({...doc,typedDependencyGraph:{...graph,directByEndpointId:new Map(graph.directByEndpointId).set("element:"+cid,Array.from({length:20001},()=>edges[0]!))}});
  const sites=semantic.rootGeometryReferencesByStatementId.get(csid)!;
  const start=sites.find(s=>s.parameterKey==="startPoint")!,ref=start.reference,sourceTarget=ref.target;
  if(sourceTarget?.kind!=="sourceGeometry")throw Error("missing real semantic owner");
  const siteMap=semantic.rootGeometryReferencesByStatementId as Map<string,typeof sites>;
  const corruptSites=(changed:typeof sites)=>{siteMap.set(csid,changed);try{expect(query()).toBeNull();}finally{siteMap.set(csid,sites);}};
  corruptSites([...sites,start]);
  corruptSites(Array.from({length:20001},()=>start));
  corruptSites(sites.map(site=>site===start?{...site,runtimeOnly:true}:site));
  for(const resolution of ["invalid","deferred","forward","outerCapture","undefined"] as const)
    corruptSites(sites.map(site=>site===start?{...site,reference:{...ref,resolution}}:site));
  corruptSites(sites.map(site=>site===start?{...site,reference:{...ref,target:{...sourceTarget,identity:{documentId:documentIdFromHost("file:///foreign.nui"),localIdentity:psid}}}}:site));
  corruptSites(sites.map(site=>site===start?{...site,reference:{...ref,target:{...sourceTarget,statementId:map.statementIdByStatementIndex!.get(ti)!,statementIndex:ti}}}:site));
  const statement=doc.statements[ci]!,other=doc.statements[li]!;
  if(statement.kind!=="element"||other.kind!=="element")throw Error("missing real authored statements");
  const attrs=statement.attrs,physical=statement.payloadPhysicalSpans;
  const peerAttr=other.attrs.find(attr=>attr.key==="start")!;
  try {
    // Coherent same-text physical displacement of both copies must not
    // match the selected statement's canonical logical projection.
    Object.assign(statement,{attrs:attrs.map(attr=>attr.key==="start"?{...attr,physicalSpan:peerAttr.physicalSpan}:attr),
      payloadPhysicalSpans:{...physical,start:other.payloadPhysicalSpans?.start}});
    expect(query()).toBeNull();
    Object.assign(statement,{attrs:[...attrs,attrs.find(attr=>attr.key==="start")!],payloadPhysicalSpans:physical});
    expect(query()).toBeNull();
  }finally{Object.assign(statement,{attrs,payloadPhysicalSpans:physical});}
  if(ordered){
    const lowered=doc.geometryInputTargetsByElementId!.get(cid)!;
    const startLowered=lowered.get("startPoint")!;
    expect(startLowered).toMatchObject({kind:"drawable",elementId:pid});
    reject({...doc,geometryInputTargetsByElementId:new Map(doc.geometryInputTargetsByElementId).set(cid,new Map(lowered).set("startPoint",{...startLowered,elementId:tid}))});
    reject({...doc,geometryInputTargetsByElementId:new Map(doc.geometryInputTargetsByElementId).set(cid,new Map([...lowered].filter(([key])=>key!=="startPoint")))});
  }
  // The graph-specific route must not enumerate root import buckets, all
  // declarations or unrelated semantic/element maps. Proxy permits keyed reads.
  const noEnumeration=<K,V>(original:ReadonlyMap<K,V>)=>new Proxy(original,{get(target,prop){
    if(prop==="get"||prop==="has")return Reflect.get(target,prop,target).bind(target);
    if(prop==="size")return target.size;
    throw Error("unexpected whole-map inspection");
  }});
  const noRootBuckets=new Proxy(namespace.declarationsByScope,{get(){throw Error("unexpected graph import census");}});
  const guarded={...doc,sourceLexicalNamespace:{...namespace,declarationsByScope:noRootBuckets,
    declarationsByScopeAndName:noEnumeration(namespace.declarationsByScopeAndName)},
    sourceElementsByStatementIndex:noEnumeration(doc.sourceElementsByStatementIndex)};
  expect(queryDslGraphOrdinaryPointOperandEvaluationResult(guarded,caret)).toEqual(selected);
  expect(query()).toEqual(selected);
});

it("#2214 S1 admits only ordinary unqualified graph segment point references",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"point P=coordinate(x:4,y:6)",
    "line RootRead=segment(start:P,end:(0,0))",
    "const A:point=coordinate(x:4,y:6)","line ConstRead=segment(start:A,end:(0,0))",
    "point Mat=from(source:P)","line MaterializedRead=segment(start:Mat,end:(0,0))",
    "line Base=segment(start:(0,0),end:(20,0))","line DerivedRead=segment(start:Base#start,end:(0,0))",
    "point OffsetRead=offset(from:P,dx:1,dy:2)",
    "namespace Details {","  point P=coordinate(x:7,y:8)","}",
    "line QualifiedRead=segment(start:Details::P,end:(0,0))",
    "example {","  point EP=coordinate(x:4,y:6)","  line ExampleRead=segment(start:EP,end:(0,0))","}",
    "for i in range(min:0,max:0,step:1) {","  point GP=coordinate(x:i,y:6)","  line GeneratedRead=segment(start:GP,end:(0,0))","}",
    "if (true) {","  point CP=coordinate(x:4,y:6)","  line ConditionalRead=segment(start:CP,end:(0,0))","}",
    "module M(){","  point MP=coordinate(x:4,y:6)","  line DefinitionRead=segment(start:MP,end:(0,0))","  export {MP}","}",
    "instance I=M()","line ExportRead=segment(start:I.MP,end:(0,0))"];
  const {doc}=await compileSavedPointGraph(lines.join("\n"));
  const select=(prefix:string,token:string)=>{
    const row=lines.findIndex(line=>line.trimStart().startsWith(prefix));
    const char=lines[row]!.indexOf(token,lines[row]!.indexOf("="));
    return queryDslGraphOrdinaryPointOperandEvaluationResult(doc,{line:row,character:char});
  };
  expect(select("line RootRead","P")).toBeTruthy();
  for(const [prefix,token] of [
    ["line ConstRead","A"],["line MaterializedRead","Mat"],["line DerivedRead","Base#start"],["point OffsetRead","P"],
    ["line QualifiedRead","Details::P"],["line ExampleRead","EP"],["line GeneratedRead","GP"],["line ConditionalRead","CP"],["line DefinitionRead","MP"],["line ExportRead","I.MP"]
  ])expect(select(prefix!,token!),prefix).toBeNull();
  const local=fixtureFromSource("nui 1\npoint P=coordinate(x:4,y:6)\nline L=segment(start:P,end:(0,0))",true).compiled!.doc;
  expect(queryDslOrdinaryConstructionOperandEvaluationResult(local,{line:2,character:"line L=segment(start:".length})).toBeTruthy();
  expect(queryDslGraphOrdinaryPointOperandEvaluationResult(local,{line:2,character:"line L=segment(start:".length})).toBeNull();
});

it.each([7,3])("#2215 S0 saved Module direct export graph identities and atomic terminal (second=%s)",async second=>{
  const lines=["nui 1",'import "./left.nui" as a','import "./right.nui" as b',
    "instance First=a::Mark(x:3)",`instance Second=b::Mark(x:${second})`,"instance Broken=a::Broken()",
    "line Use=segment(start:First.P,end:(0,0))","line Other=segment(start:Second.P,end:(0,0))",
    "line EndUse=segment(start:(0,0),end:First.P)",
    "point Read=from(source:First.P)","point ReadOther=from(source:Second.P)",
    "line Failed=segment(start:Broken.Good,end:(0,0))","point FailedRead=from(source:Broken.Good)",
    "instance RailA=a::Rail(n:15)","instance RailB=b::Rail(n:5)","instance RailC=b::Rail(n:13)",
    "line LineA=from(source:RailA.L)","line LineB=from(source:RailB.L)","line LineC=from(source:RailC.L)"];
  const saved=["nui 1","export module Mark(x:number){","  point P=coordinate(x:x,y:4)","  point Private=coordinate(x:99,y:99)","  export {P}","}",
    "export module Broken(){","  point Good=coordinate(x:1,y:2)","  point Bad=coordinate(x:1/0,y:0)","  export {Good}","}",
    "export module Rail(n:number){","  line L=segment(start:(0,0),end:(n,0))","  export {L}","}"].join("\n");
  const source=lines.join("\n"),root={kind:"root-current" as const,sourceRevision:29,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")};
  const left=documentIdFromHost("file:///proof/left.nui"),right=documentIdFromHost("file:///proof/right.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async(_importer,request)=>{
    const id=request==="./left.nui"?left:request==="./right.nui"?right:undefined;
    return id?{status:"loaded",snapshot:{kind:"dependency-saved",documentId:id,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2215:"+request),normalizedSource:saved}}:{status:"failed",reason:"missing"};
  }}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);expect(context.valid).toBe(true);expect(graph.dependencyFingerprints.size).toBe(2);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(doc))throw Error("missing canonical graph doc");
  const map=doc.statementMap!,mat=doc.moduleMaterialization!,semantic=context.analysisFor(root.documentId)!;
  expect(doc.moduleSemanticAnalysis).toBe(semantic);expect(mat.rootDocumentId).toBe(root.documentId);
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const wire=buildRustEvaluationInput(doc.document.elements,opts);expect(wire.inspectionSelector).toBeUndefined();
  const sourceIdentity=(sourceArtifact:typeof artifact,name:string)=>{
    const index=sourceArtifact.parsed.statements.findIndex(st=>st.name===name);
    expect(index).toBeGreaterThan(0);
    return {index,sid:sourceArtifact.statementIdByStatementIndex.get(index)!};
  };
  const rows=[
    ["Use","First",left,"Mark","P","point","startPoint",3],["Other","Second",right,"Mark","P","point","startPoint",second],
    ["EndUse","First",left,"Mark","P","point","endPoint",3],
    ["Read","First",left,"Mark","P","point","source",3],["ReadOther","Second",right,"Mark","P","point","source",second],
    ["Failed","Broken",left,"Broken","Good","point","startPoint",null],["FailedRead","Broken",left,"Broken","Good","point","source",null],
    ["LineA","RailA",left,"Rail","L","line","source",15],["LineB","RailB",right,"Rail","L","line","source",5],["LineC","RailC",right,"Rail","L","line","source",13]
  ] as const;
  const targets=rows.map(([name,instanceName,dep,defName,member,kind,slot,n])=>{
    const consumer=sourceIdentity(artifact,name),instance=sourceIdentity(artifact,instanceName),dependency=graph.nodes.get(dep)!.artifact;
    const definition=sourceIdentity(dependency,defName),body=sourceIdentity(dependency,member);
    const id=map.elementIdByStatementIndex.get(consumer.index)!;
    expect(map.statementIdByStatementIndex!.get(consumer.index)).toBe(consumer.sid);
    expect(map.statementIndexByStatementId!.get(consumer.sid)).toBe(consumer.index);
    const definitionSemantic=context.analysisFor(dep)!.definitionsByStatementId.get(definition.sid)!;
    expect(definitionSemantic).toMatchObject({statementId:definition.sid,statementIndex:definition.index,documentId:dep,identity:{documentId:dep,localIdentity:definition.sid}});
    expect(definitionSemantic.exports).toContainEqual(expect.objectContaining({kind:"geometry",name:member,ownerModuleDefinitionStatementId:definition.sid,exportedStatementId:body.sid,
      exportedStatementIndex:body.index,category:kind,interfaceType:kind,sourceSlot:expect.objectContaining({shorthand:true,targetStatementId:body.sid})}));
    const instanceSemantic=semantic.instancesByStatementId.get(instance.sid)!;
    expect(instanceSemantic).toMatchObject({statementIndex:instance.index,statementId:instance.sid,documentId:root.documentId,calleeResolution:"resolved",
      callee:{definitionStatementId:definition.sid,definitionStatementIndex:definition.index,definitionIdentity:{documentId:dep,localIdentity:definition.sid}}});
    const sites=semantic.rootGeometryReferencesByStatementId.get(consumer.sid)?.filter(s=>!s.runtimeOnly&&s.parameterKey===slot);
    expect(sites).toHaveLength(1);const ref=sites![0]!.reference,token=instanceName+"."+member;
    expect(ref).toMatchObject({source:token,resolution:"deferred",target:{kind:"deferredModuleExport",instanceStatementId:instance.sid,instanceStatementIndex:instance.index,instanceName,exportName:member,expectedInterfaceType:kind}});
    const deferred=ref.target;if(deferred?.kind!=="deferredModuleExport")throw Error("missing deferred export");
    expect(deferred.instanceIdentity).toEqual({documentId:root.documentId,localIdentity:instance.sid});
    expect(deferred.exportedIdentity).toEqual({documentId:dep,localIdentity:body.sid});
    const row=lines.findIndex(line=>line.startsWith((slot!=="source"||kind==="line"?"line ":"point ")+name+"="));
    const char=lines[row]!.indexOf(token),from=lines.slice(0,row).join("\n").length+1+char;
    const logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===row+1)!;
    for(const [span,start,end] of [[deferred.referenceSpan,from,from+token.length],[deferred.instanceSpan,from,from+instanceName.length],
      [deferred.memberSpan,from+instanceName.length+1,from+token.length]] as const){
      expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,span)?.segments).toEqual([{from:start,to:end}]);
    }
    const runtimePath=context.runtimePathForInstance([],instanceSemantic),own=materializedRuntimeElementId("moduleBody",[...runtimePath,body.sid]),instanceId=materializedRuntimeElementId("moduleInstance",runtimePath);
    expect(mat.originByRuntimeElementId.get(own)).toMatchObject({kind:"moduleBody",sourceStatementId:body.sid,sourceStatementIndex:body.index,sourceDocumentId:dep,
      sourceIdentity:{documentId:dep,localIdentity:body.sid},moduleDefinitionStatementId:definition.sid,moduleDefinitionDocumentId:dep,
      moduleDefinitionIdentity:{documentId:dep,localIdentity:definition.sid},instancePath:[instance.sid],runtimeInstancePath:runtimePath});
    expect(mat.runtimeIdentityByElementId.get(own)).toMatchObject({kind:"moduleBody",path:[...runtimePath,body.sid]});
    expect(mat.originByRuntimeElementId.get(instanceId)).toMatchObject({kind:"moduleInstance",sourceDocumentId:root.documentId,sourceStatementId:instance.sid,
      moduleDefinitionDocumentId:dep,moduleDefinitionStatementId:definition.sid,runtimeInstancePath:runtimePath});
    expect(mat.elementIdBySourceStatementIndex.get(consumer.index)).toBe(id);expect(id).not.toBe(own);
    const snapshots=mat.instanceBaseGeometrySnapshots.filter(snapshot=>snapshot.instanceId===instanceId);
    expect(snapshots).toHaveLength(1);expect(snapshots[0]!.instancePath).toEqual(runtimePath);
    expect(snapshots[0]!.descendantIds).toContain(own);
    const edges=doc.typedDependencyGraph?.directByEndpointId.get("element:"+id);
    // The runtime stage and atomic occurrence edges use canonical IDs;
    // their graph index is not the imported body's authored statement index.
    const producerEdge=edges?.find(edge=>edge.kind==="geometry"&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===own);
    const occurrenceEdge=edges?.find(edge=>edge.kind==="geometry"&&edge.to.kind==="module-occurrence"&&edge.to.id==="module-occurrence:"+instanceId);
    expect(producerEdge).toMatchObject({kind:"geometry",requiredness:"required",from:{kind:"element",id,statementIndex:consumer.index},
      to:{kind:"geometry-stage",id:transformationStageKey(own,undefined,["final"]),ownerId:own,stagePath:["final"]}});
    expect(occurrenceEdge).toMatchObject({kind:"geometry",requiredness:"required",from:{kind:"element",id,statementIndex:consumer.index},
      to:{kind:"module-occurrence",id:"module-occurrence:"+instanceId}});
    expect(producerEdge?.activation).toBeUndefined();expect(occurrenceEdge?.activation).toBeUndefined();
    const lowered=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!.get(id)?.get(slot);
    if(slot!=="source"){
      // Graph direct segment points are already resolved in the actual
      // compiled CAD anchor; no override or synthetic target is needed.
      expect(doc.sourceElementsByStatementIndex.get(consumer.index)).toMatchObject({type:"line",[slot]:{mode:"reference",pointId:own}});
      expect(doc.document.elements.find(element=>element.id===id)).toMatchObject({type:"line",[slot]:{mode:"reference",pointId:own}});
      expect(doc.geometryInputTargetsByElementId?.get(id)?.get(slot)).toBeUndefined();
      expect(lowered).toBeUndefined();
      expect(wire.geometryInputTargets?.find(row=>row.elementId===id)?.parameters.find(p=>p.parameterKey===slot)).toBeUndefined();
    }else{
      expect(lowered).toMatchObject({kind:"drawable",elementId:own,geometryType:kind});expect(lowered).not.toHaveProperty("pointKey");
      if(kind==="point")expect(lowered).not.toHaveProperty("stagePath");
      expect(wire.geometryInputTargets?.find(row=>row.elementId===id)?.parameters.find(p=>p.parameterKey===slot)?.target).toEqual(lowered);
    }
    const caret={line:row,character:char+instanceName.length+1};
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,caret)).toBeNull();
    expect(queryDslOrdinaryConstructionOperandEvaluationResult(doc,caret)).toBeNull();
    const query=slot==="source"?queryDslGraphMaterializedModulePointOperandEvaluationResult:queryDslGraphOrdinaryPointOperandEvaluationResult;
    const selected=query(doc,caret);
    if(kind==="point"){
      expect(selected).toMatchObject({elementId:id,graphInstanceId:instanceId,token:{from:from+instanceName.length+1,to:from+token.length},
        ...(slot==="source"?{modulePointId:own}:{pointId:own,endpoint:slot==="startPoint"?"start":"end"})});
      for(const character of [char+instanceName.length+1+member.length-1,char+token.length])
        expect(query(doc,{line:row,character})).toMatchObject({elementId:id,graphInstanceId:instanceId});
      for(const character of [char,char+instanceName.length])
        expect(query(doc,{line:row,character})).toBeNull();
      if(name==="Use"||name==="Read"){
        const reject=(candidate:typeof doc)=>expect(query(candidate,caret)).toBeNull();
        const depGraph=doc.typedDependencyGraph!,actualEdges=edges!;
        const withEdges=(list:typeof actualEdges)=>({...doc,typedDependencyGraph:{...depGraph,directByEndpointId:new Map(depGraph.directByEndpointId).set("element:"+id,list)}});
        reject(withEdges(actualEdges.filter(edge=>edge!==producerEdge)));
        reject(withEdges(actualEdges.filter(edge=>edge!==occurrenceEdge)));
        reject(withEdges([...actualEdges,producerEdge!]));
        reject(withEdges([...actualEdges,occurrenceEdge!]));
        reject(withEdges(Array.from({length:20001},()=>actualEdges[0]!)));
        const allSites=semantic.rootGeometryReferencesByStatementId.get(consumer.sid)!;
        const siteMap=semantic.rootGeometryReferencesByStatementId as Map<string,typeof allSites>;
        const corrupt=(changed:typeof allSites)=>{siteMap.set(consumer.sid,changed);try{expect(query(doc,caret)).toBeNull();}finally{siteMap.set(consumer.sid,allSites);}};
        const selectedSite=sites![0]!;
        corrupt([...allSites,selectedSite]);
        corrupt(allSites.map(site=>site===selectedSite?{...site,reference:{...ref,resolution:"invalid"}}:site));
        corrupt(allSites.map(site=>site===selectedSite?{...site,reference:{...ref,target:{...deferred,exportedIdentity:{...deferred.exportedIdentity!,documentId:right}}}}:site));
        corrupt(allSites.map(site=>site===selectedSite?{...site,reference:{...ref,target:{...deferred,instanceIdentity:{...deferred.instanceIdentity!,documentId:right}}}}:site));
        const rootInput=new Map(doc.geometryInputTargetsByElementId).set(id,new Map([[slot,{kind:"drawable" as const,elementId:own,geometryType:"point" as const}]]));
        reject({...doc,geometryInputTargetsByElementId:rootInput});
        const runtime=doc.moduleGeometryRuntime!,runtimeInputs=new Map(runtime.geometryInputTargetsByRuntimeElementId);
        const current=runtimeInputs.get(id);
        runtimeInputs.set(id,new Map(current).set(slot,{kind:"drawable",elementId:own,geometryType:"point",stagePath:["base"]}));
        reject({...doc,moduleGeometryRuntime:{...runtime,geometryInputTargetsByRuntimeElementId:runtimeInputs}});
        const origin=mat.originByRuntimeElementId.get(own)!;
        reject({...doc,moduleMaterialization:{...mat,originByRuntimeElementId:new Map(mat.originByRuntimeElementId).set(own,{...origin,sourceDocumentId:right})}});
        const authored=dependency.parsed.statements[body.index]!,physical=authored.namePhysicalSpan;
        try{Object.assign(authored,{namePhysicalSpan:null});expect(query(doc,caret)).toBeNull();}finally{Object.assign(authored,{namePhysicalSpan:physical});}
        const noEnumeration=<K,V>(original:ReadonlyMap<K,V>)=>new Proxy(original,{get(map,property){
          if(property==="get"||property==="has")return Reflect.get(map,property,map).bind(map);
          if(property==="size")return map.size;
          throw Error("unexpected whole-map inspection");
        }});
        const ns=doc.sourceLexicalNamespace!;
        const guarded={...doc,sourceLexicalNamespace:{...ns,declarationsByScope:new Proxy(ns.declarationsByScope,{get(){throw Error("unexpected graph import census");}}),
          declarationsByScopeAndName:noEnumeration(ns.declarationsByScopeAndName)},
          sourceElementsByStatementIndex:noEnumeration(doc.sourceElementsByStatementIndex),
          moduleMaterialization:{...mat,originByRuntimeElementId:noEnumeration(mat.originByRuntimeElementId),runtimeIdentityByElementId:noEnumeration(mat.runtimeIdentityByElementId)}};
        expect(query(guarded,caret)).toEqual(selected);
        expect(query(doc,caret)).toEqual(selected);
      }
    }else expect(selected).toBeNull();
    return {name,id,own,instanceId,kind,slot,n,consumer,from,memberFrom:from+instanceName.length+1,memberEnd:from+token.length,selected};
  });
  expect(new Set(targets.filter(row=>row.slot==="source").map(row=>row.own)).size).toBe(6);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors.length).toBeGreaterThan(0);
      const result=evaluationPayloadToResult(payload);
      for(const target of targets){
        const {id,own,instanceId,kind,slot,n}=target;
        const read=(evaluation:typeof result)=>target.selected&&"modulePointId" in target.selected
          ?materializedPointOperandEvaluationResultRows(evaluation,target.selected)
          :target.selected?segmentPointOperandEvaluationResultRows(evaluation,target.selected):null;
        if(n===null){
          expect(read(result)).toBeNull();
          expect(result.instanceBaseGeometry?.has(instanceId)).toBe(false);
          expect(result.computedGeometry.has(own)).toBe(false);expect(result.computedGeometry.has(id)).toBe(false);continue;
        }
        expect(result.instanceBaseGeometry?.has(instanceId)).toBe(true);
        if(kind==="point"){
          expect(read(result)?.map(row=>row.value)).toEqual([[n,4],n,4]);
          const removed=new Map(result.instanceBaseGeometry);removed.delete(instanceId);
          expect(read({...result,instanceBaseGeometry:removed})).toBeNull();
          const unevaluated=new Set(result.evaluatedElementIds);unevaluated.delete(instanceId);
          expect(read({...result,evaluatedElementIds:unevaluated})).toBeNull();
          const disabled=new Set(result.effectiveEnabledElementIds);disabled.delete(instanceId);
          expect(read({...result,effectiveEnabledElementIds:disabled})).toBeNull();
          const inactive=new Set(result.conditionInactiveElementIds);inactive.add(instanceId);
          expect(read({...result,conditionInactiveElementIds:inactive})).toBeNull();
          expect(read({...result,errors:[...result.errors,{...result.errors[0]!,elementId:instanceId}]})).toBeNull();
          expect(result.computedGeometry.get(own)).toMatchObject({elementId:own,kind:"point",x:n,y:4});
          if(slot==="source"){
            expect(result.computedGeometry.get(id)).toMatchObject({elementId:id,kind:"point",x:n,y:4});
            expect(runtimeDrawableAtStage(result,id,["base"])).toMatchObject({elementId:id,kind:"point",x:n,y:4});
            const targetProof={elementId:id,destinationStatementId:target.consumer.sid,statementIndex:target.consumer.index,sourceRevision:root.sourceRevision,role:"reference" as const,modulePointId:own,token:{from:target.memberFrom,to:target.memberEnd},offset:target.memberFrom};
            expect(materializedPointOperandEvaluationResultRows(result,targetProof)?.map(row=>row.value)).toEqual([[n,4],n,4]);
          }else{
            const endpoint=slot==="startPoint"?"start" as const:"end" as const;
            expect(result.computedGeometry.get(id)).toMatchObject({elementId:id,kind:"line",[endpoint]:{x:n,y:4},[endpoint==="start"?"end":"start"]:{x:0,y:0}});
            expect(result.preMutationGeometry?.get(id)).toMatchObject({elementId:id,kind:"line",[slot+"Id"]:own,[endpoint]:{elementId:own,x:n,y:4}});
            const targetProof={elementId:id,statementIndex:target.consumer.index,sourceRevision:root.sourceRevision,pointId:own,endpoint,token:{from:target.memberFrom,to:target.memberEnd},offset:target.memberFrom};
            expect(segmentPointOperandEvaluationResultRows(result,targetProof)?.map(row=>row.value)).toEqual([[n,4],n,4]);
          }
        }else for(const shape of [own,id])expect(result.computedGeometry.get(shape)).toMatchObject({elementId:shape,kind:"line",length:n,start:{x:0,y:0},end:{x:n,y:0}});
      }
    }
    const limited={...opts,evaluationLimitIndex:0};
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,limited),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,limited))]){
      const result=evaluationPayloadToResult(payload);
      for(const row of targets){
        expect(result.instanceBaseGeometry?.has(row.instanceId)).toBe(false);
        expect(result.computedGeometry.has(row.own)).toBe(false);
        expect(result.computedGeometry.has(row.id)).toBe(false);
      }
    }
  }finally{await rust.dispose();}
});

it.each([0,1,2,3])("#2215 S0 active-root definition token has distinct actual instance candidates (case=%s)",async count=>{
  // Case 3 has exactly one failed candidate. Count is an independent test-only
  // census; no production definition-internal lookup is authorized by it.
  const lines=["nui 1",'import "./parts.nui" as lib',"point Root=coordinate(x:0,y:0)",
    "module M(x:number){","  point P=coordinate(x:x,y:4)","  export {P}","}",
    "module N(){","  point P=coordinate(x:3,y:4)","  export {P}","}","instance Independent=N()",
    ...(count===0?[]:count===3?["instance Broken=M(x:1/0)"]:["instance First=M(x:3)",...(count===2?["instance Second=M(x:3)"]:[])])];
  const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
  const semantic=context.analysisFor(root.documentId)!,map=doc.statementMap!,mat=doc.moduleMaterialization!;
  const bodyIndex=doc.statements.findIndex(st=>st.name==="P"),defIndex=doc.statements.findIndex(st=>st.name==="M");
  const bodyId=artifact.statementIdByStatementIndex.get(bodyIndex)!,defId=artifact.statementIdByStatementIndex.get(defIndex)!;
  expect(map.statementIdByStatementIndex!.get(bodyIndex)).toBe(bodyId);expect(map.statementIndexByStatementId!.get(bodyId)).toBe(bodyIndex);
  expect(semantic.definitionsByStatementId.get(defId)).toMatchObject({statementId:defId,documentId:root.documentId,identity:{documentId:root.documentId,localIdentity:defId}});
  expect(mat.elementIdBySourceStatementIndex.has(bodyIndex)).toBe(false);
  const matches=[...mat.originByRuntimeElementId].filter(([,origin])=>origin.kind==="moduleBody"&&origin.sourceStatementId===bodyId&&origin.sourceDocumentId===root.documentId&&origin.moduleDefinitionStatementId===defId);
  expect(matches).toHaveLength(count===3?1:count);
  const other=[...mat.originByRuntimeElementId].filter(([,origin])=>origin.kind==="moduleBody"&&origin.sourceStatementId!==bodyId&&doc.document.elements.some(element=>element.id===materializedRuntimeElementId("moduleBody",[...origin.runtimeInstancePath!,origin.sourceStatementId])&&element.name==="P"));
  expect(other).toHaveLength(1);
  expect(queryDslGraphDrawableEvaluationResult(doc,{line:4,character:lines[4]!.indexOf("P")})).toBeNull();
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      const result=evaluationPayloadToResult(payload);
      for(const [id,origin] of matches){
        const instanceId=materializedRuntimeElementId("moduleInstance",origin.runtimeInstancePath!);
        expect(mat.runtimeIdentityByElementId.get(id)).toMatchObject({kind:"moduleBody",path:[...origin.runtimeInstancePath!,bodyId]});
        if(count===3){
          expect(result.instanceBaseGeometry?.has(instanceId)).toBe(false);expect(result.computedGeometry.has(id)).toBe(false);
        }else{
          expect(result.instanceBaseGeometry?.has(instanceId)).toBe(true);
          expect(result.computedGeometry.get(id)).toMatchObject({elementId:id,kind:"point",x:3,y:4});
        }
      }
      expect(result.computedGeometry.get(other[0]![0])).toMatchObject({elementId:other[0]![0],kind:"point",x:3,y:4});
    }
  }finally{await rust.dispose();}
});

it("#2215 S0 immutable public point and nested forwarding keep separate occurrence identity",async()=>{
  const lines=["nui 1",'import "./provider.nui" as defs',
    "instance One=defs::Value(x:3)","instance Two=defs::Value(x:3)","instance W=defs::Wrapper(x:8)",
    "point A=from(source:One.P)","point B=from(source:Two.P)","point C=from(source:W.P)"];
  const provider=["nui 1","export module Value(x:number){","  const V:point=coordinate(x:x,y:4)","  export {P:V}","}",
    "export module Inner(x:number){","  point P=coordinate(x:x,y:4)","  export {P}","}",
    "export module Wrapper(x:number){","  instance Child=Inner(x:x)","  const Forward:point=Child.P","  export {P:Forward}","}"].join("\n");
  const source=lines.join("\n"),root={kind:"root-current" as const,sourceRevision:33,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")};
  const dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2215-forward"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);expect(context.valid).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing canonical graph");
  const dependency=graph.nodes.get(dep)!.artifact,semantic=context.analysisFor(root.documentId)!,map=doc.statementMap!,mat=doc.moduleMaterialization!;
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const wire=buildRustEvaluationInput(doc.document.elements,opts);
  const rows=[["A","One","Value","V",3],["B","Two","Value","V",3],["C","W","Wrapper","Forward",8]] as const;
  const targets=rows.map(([consumer,instance,definition,body,x])=>{
    const index=doc.statements.findIndex(st=>st.name===consumer),sid=artifact.statementIdByStatementIndex.get(index)!,id=map.elementIdByStatementIndex.get(index)!;
    const ii=doc.statements.findIndex(st=>st.name===instance),isid=artifact.statementIdByStatementIndex.get(ii)!;
    const di=dependency.parsed.statements.findIndex(st=>st.name===definition),dsid=dependency.statementIdByStatementIndex.get(di)!;
    const bi=dependency.parsed.statements.findIndex(st=>st.name===body),bsid=dependency.statementIdByStatementIndex.get(bi)!;
    const instanceSemantic=semantic.instancesByStatementId.get(isid)!;
    expect(instanceSemantic.callee).toMatchObject({definitionStatementId:dsid,definitionIdentity:{documentId:dep,localIdentity:dsid}});
    const ref=semantic.rootGeometryReferencesByStatementId.get(sid)?.find(site=>site.parameterKey==="source")?.reference;
    expect(ref).toMatchObject({source:instance+".P",resolution:"deferred",target:{kind:"deferredModuleExport",instanceIdentity:{documentId:root.documentId,localIdentity:isid},exportedIdentity:{documentId:dep,localIdentity:bsid}}});
    const path=context.runtimePathForInstance([],instanceSemantic),instanceId=materializedRuntimeElementId("moduleInstance",path);
    const occurrence={sourceStatementId:bsid,instancePath:path};
    const lowered=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!.get(id)?.get("source");
    expect(doc.geometryInputTargetsByElementId?.get(id)?.get("source")).toBeUndefined();
    expect(wire.geometryInputTargets?.find(row=>row.elementId===id)?.parameters.find(p=>p.parameterKey==="source")?.target).toEqual(lowered);
    if(definition==="Value"){
      expect(lowered).toMatchObject({kind:"geometryValue",occurrence,geometryType:"point"});
    }else{
      // The forwarded *public value* occurrence remains independently
      // published even though the materialized consumer lowers to Child.P.
      const childIndex=dependency.parsed.statements.findIndex(st=>st.name==="Child"),childSid=dependency.statementIdByStatementIndex.get(childIndex)!;
      const child=context.analysisFor(dep)!.instancesByStatementId.get(childSid)!;
      const innerPointIndex=dependency.parsed.statements.findIndex(st=>st.name==="P"),innerPointSid=dependency.statementIdByStatementIndex.get(innerPointIndex)!;
      const nestedPath=context.runtimePathForInstance(path,child);
      const nested=materializedRuntimeElementId("moduleBody",[...nestedPath,innerPointSid]);
      expect(lowered).toMatchObject({kind:"drawable",elementId:nested,geometryType:"point"});
      expect(mat.originByRuntimeElementId.get(nested)).toMatchObject({kind:"moduleBody",sourceDocumentId:dep,sourceStatementId:innerPointSid,
        sourceIdentity:{documentId:dep,localIdentity:innerPointSid},instancePath:[isid,childSid],runtimeInstancePath:nestedPath});
      expect(geometryValueOccurrenceKey(occurrence)).not.toBe(nested);
    }
    expect(mat.originByRuntimeElementId.has(materializedRuntimeElementId("moduleBody",[...path,bsid]))).toBe(false);
    const line=lines.findIndex(text=>text.startsWith("point "+consumer+"="));
    expect(queryDslMaterializedGeometryOperandEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf(".P")+1})).toBeNull();
    expect(queryDslGraphMaterializedModulePointOperandEvaluationResult(doc,{line,character:lines[line]!.lastIndexOf(".P")+1})).toBeNull();
    return {id,occurrence,instanceId,x};
  });
  expect(new Set(targets.map(row=>geometryValueOccurrenceKey(row.occurrence))).size).toBe(3);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);
      const result=evaluationPayloadToResult(payload);
      for(const {id,occurrence,instanceId,x} of targets){
        expect(result.instanceBaseGeometry?.has(instanceId)).toBe(true);
        expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))).toMatchObject({occurrence,value:{kind:"point",x,y:4}});
        expect(result.computedGeometry.get(id)).toMatchObject({elementId:id,kind:"point",x,y:4});
      }
    }
  }finally{await rust.dispose();}
});

it.each([["Private","module-private-member"],["Missing","module-undefined-export"],["Mutation","transformation-target-kind-incompatible"]])("#2215 S0 actual graph rejects inaccessible public slot %s before evaluation",async(member,code)=>{
  const source=["nui 1",'import "./provider.nui" as lib',"instance I=lib::Mark()",...(member==="Mutation"?["point Read=from(source:I.Public)","move I.Public(from:(0,0),to:(10,20))"]: [`point Read=from(source:I.${member})`])].join("\n");
  const dep=documentIdFromHost("file:///proof/provider.nui"),root={kind:"root-current" as const,sourceRevision:35,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")};
  const provider=["nui 1","export module Mark(){","  point Public=coordinate(x:3,y:4)","  point Private=coordinate(x:3,y:4)","  export {Public}","}"].join("\n");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2215-private"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,ctx=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx});
  expect(compiled.diagnostics).toContainEqual(expect.objectContaining({severity:"error",code}));
  expect(isLastGoodDslDocument(compiled)).toBe(false);
});

it("#2215 S0 independent exported coordinate point stays unchanged across a line mutation",async()=>{
  const lines=["nui 1",'import "./provider.nui" as lib',"instance I=lib::M()",
    "point Before=from(source:I.P)","move I.L(from:(0,0),to:(10,20))",
    "point After=from(source:I.P)"];
  const source=lines.join("\n"),provider=["nui 1","export module M(){","  point P=coordinate(x:3,y:4)","  line L=segment(start:(3,4),end:(13,4))","  export {P,L}","}"].join("\n");
  const dep=documentIdFromHost("file:///proof/provider.nui"),root={kind:"root-current" as const,sourceRevision:37,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2215-stage"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,ctx=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);expect(ctx.valid).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing canonical graph");
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const wire=buildRustEvaluationInput(doc.document.elements,opts),map=doc.statementMap!,sem=ctx.analysisFor(root.documentId)!;
  const dependent=graph.nodes.get(dep)!.artifact;
  const ii=doc.statements.findIndex(st=>st.name==="I"),isid=artifact.statementIdByStatementIndex.get(ii)!;
  const path=ctx.runtimePathForInstance([],sem.instancesByStatementId.get(isid)!);
  const pointBody=dependent.parsed.statements.findIndex(st=>st.name==="P"),lineBody=dependent.parsed.statements.findIndex(st=>st.name==="L");
  const point=materializedRuntimeElementId("moduleBody",[...path,dependent.statementIdByStatementIndex.get(pointBody)!]);
  const line=materializedRuntimeElementId("moduleBody",[...path,dependent.statementIdByStatementIndex.get(lineBody)!]);
  const id=(name:string)=>map.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name===name))!;
  for(const name of ["Before","After"]){
    expect(doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId!.get(id(name))?.get("source")).toEqual({kind:"drawable",elementId:point,geometryType:"point"});
  }
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);
      const result=evaluationPayloadToResult(payload);
      for(const name of ["Before","After"])expect(result.computedGeometry.get(id(name))).toMatchObject({kind:"point",x:3,y:4});
      expect(result.preMutationGeometry?.get(line)).toMatchObject({kind:"line",start:{x:3,y:4},end:{x:13,y:4}});
      expect(result.computedGeometry.get(line)).toMatchObject({kind:"line",start:{x:13,y:24},end:{x:23,y:24}});
    }
  }finally{await rust.dispose();}
});

it.each(["renamed","explicitSameName","derived","namespace","example","generated","conditional","rootLocal","calcOnly","definition","alias","immutable","forwarded"] as const)("#2215 S1 rejects actual imported %s public point beyond the direct root lane",async mode=>{
  const entry=mode==="renamed"?"Public":mode==="alias"?"Alias":"Marker";
  const provider=["nui 1",...(mode==="forwarded"?["module Child(){","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}"]:[]),"export module M(){",
    ...(mode==="derived"?["  point Base=coordinate(x:1,y:2)","  point Marker=offset(from:Base,dx:2,dy:2)"]:
      mode==="immutable"?["  const Marker:point=coordinate(x:3,y:4)"]:
      mode==="forwarded"?["  instance C=Child()","  const Forward:point=C.Marker"]:
      ["  point Marker=coordinate(x:3,y:4)",...(mode==="alias"?["  const Alias:point=Marker"]:[])]),
    mode==="renamed"?"  export {Public:Marker}":mode==="explicitSameName"?"  export {Marker:Marker}":
      mode==="alias"?"  export {Alias}":mode==="forwarded"?"  export {Marker:Forward}":"  export {Marker}","}"].join("\n");
  const ordinary=[mode==="calcOnly"?"const instance I=lib::M()":mode==="rootLocal"?"instance I=Local()":"instance I=lib::M()",`point Read=from(source:I.${entry})`,`line Segment=segment(start:I.${entry},end:(0,0))`];
  const opener=mode==="namespace"?"namespace N {":mode==="example"?"example {":mode==="generated"?"for i in range(min:0,max:0,step:1) {":mode==="conditional"?"if (true) {":mode==="definition"?"module Wrap(){":null;
  const lines=["nui 1",'import "./provider.nui" as lib',
    ...(mode==="rootLocal"?["module Local(){","  point Marker=coordinate(x:3,y:4)","  export {Marker}","}"]:[]),
    ...(opener?[opener,...ordinary.map(line=>"  "+line),"}",...(mode==="definition"?["instance Outer=Wrap()"]:[])]:ordinary)];
  const source=lines.join("\n"),dep=documentIdFromHost("file:///proof/provider.nui"),root={kind:"root-current" as const,sourceRevision:38,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")};
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2215-exclusion"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);expect(context.valid).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  expect(isLastGoodDslDocument(doc)).toBe(true);
  expect(doc.moduleRuntimeContext).toBe(context);
  if(mode==="rootLocal"||mode==="calcOnly"){
    const instanceIndex=doc.statements.findIndex(st=>st.name==="I"),sid=artifact.statementIdByStatementIndex.get(instanceIndex)!;
    const instance=context.analysisFor(root.documentId)!.instancesByStatementId.get(sid)!;
    expect(instance.calleeResolution).toBe("resolved");
    if(mode==="rootLocal")expect(instance.callee?.definitionIdentity?.documentId).toBe(root.documentId);
    else expect(doc.moduleMaterialization?.calculationOnlyInstanceIds?.has(materializedRuntimeElementId("moduleInstance",context.runtimePathForInstance([],instance)))).toBe(true);
  }
  for(const [construct,query] of [["from",queryDslGraphMaterializedModulePointOperandEvaluationResult],["segment",queryDslGraphOrdinaryPointOperandEvaluationResult]] as const){
    const line=lines.findIndex(text=>text.includes(construct+"(")),character=lines[line]!.indexOf("."+entry)+1;
    expect(query(doc,{line,character})).toBeNull();
  }
});

it.each([{consumer:false,ordered:false},{consumer:true,ordered:false},{consumer:false,ordered:true},{consumer:true,ordered:true}])("#2213 S0 graph immutable coordinate declarations (consumer=$consumer ordered=$ordered)",async({consumer,ordered})=>{
  const lines=["nui 1",'import "./parts.nui" as lib',...(ordered?["instance Part=lib::Mark()"]:[]),"const Saved:point=coordinate(x:3,y:4)",
    "const Twin:point=coordinate(x:3,y:4)","const Other:point=coordinate(x:12)","namespace N {","  const Saved:point=coordinate(x:8,y:9)","}",
    ...(consumer?["point Read=from(source:Saved)","point ShadowRead=from(source:N::Saved)","point Display=coordinate(x:3,y:4)"]:[])];
  const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
  const semantic=context.analysisFor(root.documentId)!,map=doc.statementMap!,program=doc.geometryValueProgram!;
  expect(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis).toBe(semantic);
  expect(map.sourceRevision).toBe(root.sourceRevision);
  const targets=[["const Saved:","Saved",3,4],["const Twin:","Twin",3,4],["const Other:","Other",12,0],["  const Saved:","Saved",8,9]] as const;
  const rows=targets.map(([prefix,name,x,y])=>{
    const row=lines.findIndex(line=>line.startsWith(prefix)),offset=lines.slice(0,row).join("\n").length+1;
    const i=doc.statements.findIndex(st=>st.documentRange.from===offset),sid=artifact.statementIdByStatementIndex.get(i)!;
    expect(map.statementIdByStatementIndex!.get(i)).toBe(sid);expect(map.statementIndexByStatementId!.get(sid)).toBe(i);
    const owner=semantic.geometryValuesByStatementIndex.get(i)!;
    expect(semantic.geometryValuesByStatementId.get(sid)).toBe(owner);
    expect(owner).toMatchObject({statementId:sid,statementIndex:i,name,declaredInterfaceType:"point",ownerModuleDefinitionStatementId:null,identity:{documentId:root.documentId,localIdentity:sid}});
    const namespace=doc.sourceLexicalNamespace!,scope=namespace.scopeIndex.scopeOfStatement.get(i)!;
    const declarations=namespace.declarationsByScopeAndName.get(scope)?.get(name);
    expect(declarations).toHaveLength(1);
    expect(declarations![0]).toMatchObject({statementIndex:i,statementId:sid,scopeId:scope,name,kind:"typedDeclaration"});
    expect(declarations![0]!.statement).toBe(doc.statements[i]);
    expect(map.statementRangeById.get(sid)).toBe(map.statements[i]);
    const occurrence={sourceStatementId:sid,instancePath:[]},key=geometryValueOccurrenceKey(occurrence);
    const matches=program.filter(entry=>entry.sourceStatementId===sid);
    expect(matches).toEqual([expect.objectContaining({sourceStatementId:sid,sourceStatementIndex:i,declaredInterfaceType:"point",occurrence})]);
    expect(doc.typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(key)).toBe(matches[0]!.executionPosition);
    expect(map.elementIdByStatementIndex.has(i)).toBe(false);
    const statement=doc.statements[i]!,logical=doc.spans.sourceMap.statements.find(st=>st.range.startLine===row+1)!;
    if(statement.kind!=="typedDeclaration"||!statement.nameSpan)throw Error("missing typed declaration source name");
    expect(owner.construction?.span).toEqual(statement.payloadSpans.initializer);
    expect(owner.initializer).toBeNull();
    expect(owner.construction?.kind).toBe("coordinate");
    expect(owner.declaredValueType?.kind).toBe("point");
    expect(doc.moduleSemanticAnalysis).toBe(semantic);
    expect(doc.moduleMaterialization?.rootDocumentId).toBe(root.documentId);
    expect(Number.isSafeInteger(matches[0]!.executionPosition)).toBe(true);
    expect(matches[0]!.executionPosition).toBeGreaterThanOrEqual(0);
    const char=lines[row]!.indexOf(name),from=offset+char;
    expect(physicalSpanForLogicalRange(doc.spans.sourceMap,logical,statement.nameSpan)?.segments).toEqual([{from,to:from+name.length}]);
    expect(statement.namePhysicalSpan?.segments).toEqual([{from,to:from+name.length}]);
    for(const pos of [char,char+1,char+name.length]){
      const caret={line:row,character:pos};
      expect(queryDslLocalImmutablePointEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslEvaluationResult(doc,caret)).toBeNull();
      expect(queryDslGraphImmutablePointEvaluationResult(doc,caret)).toMatchObject({occurrence,statementIndex:i,sourceRevision:root.sourceRevision,token:{from,to:from+name.length}});

    }
    expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:row,character:char-1})).toBeNull();
    return {occurrence,x,y};
  });
  expect(new Set(rows.map(row=>geometryValueOccurrenceKey(row.occurrence))).size).toBe(rows.length);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const limit of [undefined,0,...(consumer?[1]:[]),undefined]){
      const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:limit});expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
      const wire=buildRustEvaluationInput(doc.document.elements,opts);expect(wire.geometryValueProgram).toEqual(program);
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
        expect(payload.errors).toEqual([]);expect(payload).not.toHaveProperty("inspectionResult");
        const result=evaluationPayloadToResult(payload);
        for(const {occurrence,x,y} of rows){
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))).toEqual({occurrence,value:{kind:"point",x,y}});
          expect(immutablePointEvaluationResultRows(result,occurrence)).toEqual([{field:"coordinates",value:[x,y]},{field:"x",value:x},{field:"y",value:y}]);
        }
      }
    }
  }finally{await rust.dispose();}
});

describe("#2213 S0 graph immutable computed occurrences",()=>{
  it.each([
    {name:"between from drawable endpoints",lines:["point A=coordinate(x:0,y:0)","point B=coordinate(x:100,y:40)","const Saved:point=between(start:A,end:B,ratio:0.25)","point Read=from(source:Saved)"],
      expected:[{name:"Saved",construction:"between",kind:"point",value:{kind:"point",x:25,y:10}}]},
    {name:"between with actual saved instance",lines:["instance Part=lib::Mark()","point A=coordinate(x:0,y:0)","point B=coordinate(x:100,y:40)","const Saved:point=between(start:A,end:B,ratio:0.25)","point Read=from(source:Saved)"],expected:[{name:"Saved",construction:"between",kind:"point",value:{kind:"point",x:25,y:10}}]},
    {name:"value-if",lines:["const flag:boolean=true","const chosen:point=if (flag) { coordinate(x:1,y:2) } else { coordinate(x:7,y:8) }","point Use=from(source:chosen)","point Later=coordinate(x:30,y:40)"],
      expected:[{name:"chosen",construction:"if",kind:"point",value:{kind:"point",x:1,y:2}}]},
    {name:"value-match short circuit",lines:["const side:choice(left,right)=@right","const chosen:point=match side { @left => coordinate(x:1/0,y:9) @right => coordinate(x:3,y:4) }","point Use=from(source:chosen)"],
      expected:[{name:"chosen",construction:"match",kind:"point",value:{kind:"point",x:3,y:4}}]},
    {name:"failed selector",lines:["const flag:boolean=1/0>0","const chosen:point=if (flag) { coordinate(x:1,y:2) } else { coordinate(x:7,y:8) }","point Use=from(source:chosen)"],
      expected:[{name:"chosen",construction:"if",kind:"point",error:true}]},
    {name:"optional none and some",lines:['const note:string?="hello"',"point A=coordinate(x:1,y:2)","const maybePoint:point?=if (false) { A }","const selected:point?=match note { none => none some value => A }"],
      expected:[{name:"maybePoint",construction:"if",kind:"point"},{name:"selected",construction:"match",kind:"point",value:{kind:"point",x:1,y:2}}]},
    {name:"optional coalesce selects existing point or fallback",lines:["const Maybe:point?=if(false){coordinate(x:9,y:9)}","const Chosen:point=Maybe ?? coordinate(x:3,y:4)","const Some:point?=if(true){coordinate(x:7,y:8)}","const ChosenSome:point=Some ?? coordinate(x:1/0,y:0)"],
      expected:[{name:"Maybe",construction:"if",kind:"point"},{name:"Chosen",construction:"coalesce",kind:"point",value:{kind:"point",x:3,y:4}},{name:"Some",construction:"if",kind:"point",value:{kind:"point",x:7,y:8}},{name:"ChosenSome",construction:"coalesce",kind:"point",value:{kind:"point",x:7,y:8}}]},
    {name:"root aliases and distinct declaration identity",lines:["point A=coordinate(x:4,y:6)","const Saved:point=A","const Twin:point=A","const n:number=4"],
      expected:[{name:"Saved",construction:"reference",kind:"point",value:{kind:"point",x:4,y:6}},{name:"Twin",construction:"reference",kind:"point",value:{kind:"point",x:4,y:6}}]},
    {name:"nonpoint pure and alias",lines:["const L:line=segment(start:(0,0),end:(3,4))","const Alias:line=L","const Path:path=polyline(points:[(0,0),(3,0),(3,4)])","const Copy:path=Path"],
      expected:[{name:"L",construction:"segment",kind:"line",value:{kind:"line",length:5,start:{x:0,y:0},end:{x:3,y:4}}},{name:"Alias",construction:"reference",kind:"line",value:{kind:"line",length:5,start:{x:0,y:0},end:{x:3,y:4}}},{name:"Path",construction:"polyline",kind:"path",value:{kind:"polyline",length:7,closed:false,start:{x:0,y:0},end:{x:3,y:4},segments:[{start:{x:0,y:0},end:{x:3,y:0},length:3},{start:{x:3,y:0},end:{x:3,y:4},length:4}]}},{name:"Copy",construction:"reference",kind:"path",value:{kind:"polyline",length:7,closed:false,start:{x:0,y:0},end:{x:3,y:4},segments:[{start:{x:0,y:0},end:{x:3,y:0},length:3},{start:{x:3,y:0},end:{x:3,y:4},length:4}]}}]}
  ])("$name",async({name,lines:body,expected})=>{
    const lines=["nui 1",'import "./parts.nui" as lib',...body];
    const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
    const semantic=context.analysisFor(root.documentId)!,map=doc.statementMap!,program=doc.geometryValueProgram!;
    expect(doc.moduleSemanticAnalysis??doc.sourceSemanticAnalysis).toBe(semantic);
    const rows=expected.map(entry=>{
      const i=doc.statements.findIndex(st=>st.name===entry.name),sid=artifact.statementIdByStatementIndex.get(i)!;
      expect(map.statementIdByStatementIndex!.get(i)).toBe(sid);expect(map.statementIndexByStatementId!.get(sid)).toBe(i);
      const owner=semantic.geometryValuesByStatementIndex.get(i)!;expect(semantic.geometryValuesByStatementId.get(sid)).toBe(owner);
      expect(owner).toMatchObject({statementId:sid,statementIndex:i,name:entry.name,declaredInterfaceType:entry.kind,ownerModuleDefinitionStatementId:null,identity:{documentId:root.documentId,localIdentity:sid}});
      if(entry.construction==="between"){
        const statement=doc.statements[i]!;
        if(statement.kind!=="typedDeclaration")throw Error("missing actual typed construction");
        expect(owner.construction?.span).toEqual(statement.payloadSpans.initializer);
        expect(owner.initializer).toBeNull();
        expect(owner.construction?.kind).toBe("between");
        expect(owner.declaredValueType?.kind).toBe("point");
        expect(doc.moduleSemanticAnalysis).toBe(semantic);
        expect(doc.moduleMaterialization?.rootDocumentId).toBe(root.documentId);
        const namespace=doc.sourceLexicalNamespace!,scope=namespace.scopeIndex.scopeOfStatement.get(i)!;
        expect(scope).toBe(namespace.scopeIndex.rootScopeId);
        const declaration=namespace.declarationsByScopeAndName.get(scope)?.get(entry.name);
        expect(declaration).toHaveLength(1);expect(declaration?.[0]?.statement).toBe(statement);
      }
      const occurrence={sourceStatementId:sid,instancePath:[]},key=geometryValueOccurrenceKey(occurrence);
      const entries=program.filter(item=>item.sourceStatementId===sid);
      expect(entries).toEqual([expect.objectContaining({sourceStatementId:sid,sourceStatementIndex:i,occurrence,declaredInterfaceType:entry.kind,
        construction:expect.objectContaining({kind:entry.construction})})]);
      expect(doc.typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(key)).toBe(entries[0]!.executionPosition);
      expect(Number.isSafeInteger(entries[0]!.executionPosition)).toBe(true);
      expect(entries[0]!.executionPosition).toBeGreaterThanOrEqual(0);
      expect(map.elementIdByStatementIndex.has(i)).toBe(false);
      const row=lines.findIndex(line=>line.startsWith("const "+entry.name+":")),char=lines[row]!.indexOf(entry.name);
      expect(queryDslLocalImmutablePointEvaluationResult(doc,{line:row,character:char})).toBeNull();
      const selected=queryDslGraphImmutablePointEvaluationResult(doc,{line:row,character:char});
      if(entry.construction==="between"||name==="root aliases and distinct declaration identity")expect(selected).toMatchObject({occurrence,statementIndex:i});
      else expect(selected).toBeNull();
      expect(queryDslGraphDrawableEvaluationResult(doc,{line:row,character:char})).toBeNull();
      return {...entry,occurrence,key};
    });
    expect(new Set(rows.map(row=>row.key)).size).toBe(rows.length);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try{
      for(const limit of [undefined,...(name==="value-if"?[0,1,undefined]:name==="between from drawable endpoints"?[0,1,2,undefined]:[])]){
        const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:limit});
        expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
        const wire=buildRustEvaluationInput(doc.document.elements,opts);expect(wire.geometryValueProgram).toEqual(program);
        for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
          expect(payload).not.toHaveProperty("inspectionResult");
          const result=evaluationPayloadToResult(payload);
          for(const row of rows){
            const errors=result.geometryValueErrors?.filter(error=>geometryValueOccurrenceKey(error.occurrence)===row.key)??[];
            // Both explicit drawable source prerequisites must be reached.
            if(name==="between from drawable endpoints"&&limit!==undefined&&limit<2){
              expect(result.computedGeometryValues?.has(row.key)).toBe(false);
              expect(immutablePointEvaluationResultRows(result,row.occurrence)).toBeNull();
              expect(errors).toEqual([]);continue;
            }
            if(row.value){
              expect(errors).toEqual([]);expect(result.computedGeometryValues?.get(row.key)).toMatchObject({occurrence:row.occurrence,value:row.value});
              if(row.value.kind==="point")expect(immutablePointEvaluationResultRows(result,row.occurrence)).toEqual([{field:"coordinates",value:[row.value.x,row.value.y]},{field:"x",value:row.value.x},{field:"y",value:row.value.y}]);
            }else{
              expect(result.computedGeometryValues?.has(row.key)).toBe(false);
              expect(immutablePointEvaluationResultRows(result,row.occurrence)).toBeNull();
              expect(errors.length).toBe(row.error?1:0);
            }
          }
        }
      }
    }finally{await rust.dispose();}
  });
});

it("#2213 S0 same-named saved Module value and root immutable are distinct occurrences in two real graph roots",async()=>{
  const lines=["nui 1",'import "./provider.nui" as lib',"const Saved:point=coordinate(x:3,y:4)","instance I=lib::Mark()",
    "point RootRead=from(source:Saved)","point ImportedRead=from(source:I.Saved)"];
  const source=lines.join("\n"),provider=["nui 1","export module Mark(){","  const Saved:point=coordinate(x:3,y:4)","  export {Saved}","}"].join("\n");
  const dep=documentIdFromHost("file:///proof/provider.nui");
  const compile=async(name:string,sourceRevision:number)=>{
    const root={kind:"root-current" as const,sourceRevision,normalizedSource:source,documentId:documentIdFromHost("file:///proof/"+name+".nui")};
    const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2213-twin"),normalizedSource:provider}})}});
    const artifact=graph.nodes.get(root.documentId)!.artifact,dependency=graph.nodes.get(dep)!.artifact,ctx=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
    expect(graph.valid).toBe(true);expect(ctx.valid).toBe(true);
    const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision,moduleRuntimeContext:ctx});
    expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing canonical graph");
    const map=doc.statementMap!,semantic=ctx.analysisFor(root.documentId)!,program=doc.geometryValueProgram!;
    const ri=doc.statements.findIndex(st=>st.name==="Saved"),rid=artifact.statementIdByStatementIndex.get(ri)!;
    const bi=dependency.parsed.statements.findIndex(st=>st.name==="Saved"),bid=dependency.statementIdByStatementIndex.get(bi)!;
    const ii=doc.statements.findIndex(st=>st.name==="I"),iid=artifact.statementIdByStatementIndex.get(ii)!;
    const rootValue=semantic.geometryValuesByStatementId.get(rid),bodyValue=ctx.analysisFor(dep)!.geometryValuesByStatementId.get(bid);
    expect(rootValue).toMatchObject({identity:{documentId:root.documentId,localIdentity:rid},name:"Saved",statementIndex:ri});
    expect(bodyValue).toMatchObject({identity:{documentId:dep,localIdentity:bid},name:"Saved",statementIndex:bi});
    const rootOccurrence={sourceStatementId:rid,instancePath:[]},bodyOccurrence={sourceStatementId:bid,instancePath:ctx.runtimePathForInstance([],semantic.instancesByStatementId.get(iid)!)};
    expect(geometryValueOccurrenceKey(rootOccurrence)).not.toBe(geometryValueOccurrenceKey(bodyOccurrence));
    expect(program.filter(entry=>entry.sourceStatementId===rid)).toEqual([expect.objectContaining({sourceStatementId:rid,sourceStatementIndex:ri,occurrence:rootOccurrence})]);
    expect(program.filter(entry=>entry.sourceStatementId===bid)).toEqual([expect.objectContaining({sourceStatementId:bid,sourceStatementIndex:bi,occurrence:bodyOccurrence})]);
    expect(map.elementIdByStatementIndex.has(ri)).toBe(false);
    const rootReadIndex=doc.statements.findIndex(st=>st.name==="RootRead"),rootReadId=map.elementIdByStatementIndex.get(rootReadIndex)!;
    expect(queryDslGraphDrawableEvaluationResult(doc,{line:4,character:lines[4]!.indexOf("RootRead")})).toMatchObject({elementId:rootReadId});
    const selected=queryDslGraphImmutablePointEvaluationResult(doc,{line:2,character:lines[2]!.indexOf("Saved")});
    expect(selected).toMatchObject({occurrence:rootOccurrence,sourceRevision});
    expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:5,character:lines[5]!.lastIndexOf("Saved")})).toBeNull();
    return {root,doc,rootOccurrence,bodyOccurrence};
  };
  const A=await compile("rootA",15),B=await compile("rootB",16);
  const caret={line:4,character:lines[4]!.indexOf("RootRead")};
  expect(queryDslGraphDrawableEvaluationResult({...A.doc,moduleRuntimeContext:B.doc.moduleRuntimeContext},caret)).toBeNull();
  expect(queryDslGraphDrawableEvaluationResult({...A.doc,statementMap:{...A.doc.statementMap!,sourceRevision:B.root.sourceRevision}},caret)).toBeNull();
  const immutableCaret={line:2,character:lines[2]!.indexOf("Saved")};
  expect(queryDslGraphImmutablePointEvaluationResult({...A.doc,moduleRuntimeContext:B.doc.moduleRuntimeContext},immutableCaret)).toBeNull();
  expect(queryDslGraphImmutablePointEvaluationResult({...A.doc,statementMap:{...A.doc.statementMap!,sourceRevision:B.root.sourceRevision}},immutableCaret)).toBeNull();
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const {doc,rootOccurrence,bodyOccurrence} of [A,B]){
      const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
      const wire=buildRustEvaluationInput(doc.document.elements,opts);
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
        expect(payload.errors).toEqual([]);
        const result=evaluationPayloadToResult(payload);
        for(const occurrence of [rootOccurrence,bodyOccurrence]){
          expect(result.computedGeometryValues?.get(geometryValueOccurrenceKey(occurrence))).toEqual({occurrence,value:{kind:"point",x:3,y:4}});
        }
      }
    }
  }finally{await rust.dispose();}
});

it("#2213 S1 rejects corrupted graph immutable owner or publication and never scans program",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"const Saved:point=coordinate(x:3,y:4)","const Twin:point=coordinate(x:3,y:4)","point A=from(source:Saved)"];
  const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
  const caret={line:2,character:lines[2]!.indexOf("Saved")},query=(candidate=doc)=>queryDslGraphImmutablePointEvaluationResult(candidate,caret);
  const selected=query();expect(selected).toBeTruthy();if(!selected)throw Error("missing actual graph query");
  const {occurrence,statementIndex:index}=selected,sid=occurrence.sourceStatementId,key=geometryValueOccurrenceKey(occurrence);
  const map=doc.statementMap!,semantic=context.analysisFor(root.documentId)!,mat=doc.moduleMaterialization!,graph=doc.typedDependencyGraph!,ns=doc.sourceLexicalNamespace!;
  const owner=semantic.geometryValuesByStatementId.get(sid)!,statement=doc.statements[index]!,twinIndex=doc.statements.findIndex(st=>st.name==="Twin"),twinId=artifact.statementIdByStatementIndex.get(twinIndex)!;
  const twin=semantic.geometryValuesByStatementId.get(twinId)!,twinOccurrence={sourceStatementId:twinId,instancePath:[]};
  if(statement.kind!=="typedDeclaration"||!owner.construction)throw Error("missing source proof");
  const reject=(candidate:typeof doc)=>expect(query(candidate)).toBeNull();
  reject({...doc,moduleMaterialization:{...mat,rootDocumentId:documentIdFromHost("file:///foreign.nui")}});
  reject({...doc,moduleMaterialization:{...mat,elementIdBySourceStatementIndex:new Map(mat.elementIdBySourceStatementIndex).set(index,"fake-drawable")}});
  reject({...doc,statementMap:{...map,elementIdByStatementIndex:new Map(map.elementIdByStatementIndex).set(index,"fake-drawable")}});
  reject({...doc,statementMap:{...map,statementIdByStatementIndex:new Map(map.statementIdByStatementIndex).set(index,twinId)}});
  reject({...doc,statementMap:{...map,statementRangeById:new Map(map.statementRangeById).set(sid,map.statements[twinIndex]!) }});
  for(const bad of [NaN,-1,0.5])reject({...doc,typedDependencyGraph:{...graph,
    geometryValueExecutionPositionByOccurrence:new Map(graph.geometryValueExecutionPositionByOccurrence).set(key,bad)}});
  const positions=new Map(graph.geometryValueExecutionPositionByOccurrence);positions.delete(key);
  reject({...doc,typedDependencyGraph:{...graph,geometryValueExecutionPositionByOccurrence:positions}});
  const owners=semantic.geometryValuesByStatementId as Map<string,typeof owner>,byIndex=semantic.geometryValuesByStatementIndex as Map<number,typeof owner>;
  const corrupt=(value:typeof owner)=>{owners.set(sid,value);byIndex.set(index,value);try{expect(query()).toBeNull();}finally{owners.set(sid,owner);byIndex.set(index,owner);}};
  corrupt({...owner,identity:{documentId:documentIdFromHost("file:///foreign.nui"),localIdentity:sid}});
  corrupt({...owner,identity:{documentId:root.documentId,localIdentity:twinId}});
  corrupt(twin);
  corrupt({...owner,declaredValueType:{kind:"line"}});
  corrupt({...owner,construction:{...owner.construction,span:{start:0,end:1}}});
  corrupt({...owner,construction:{...owner.construction,kind:"between"} as typeof owner.construction});
  const physical=statement.namePhysicalSpan,initializer=statement.initializer;
  try{
    Object.assign(statement,{namePhysicalSpan:doc.statements[twinIndex]!.namePhysicalSpan});expect(query()).toBeNull();
    Object.assign(statement,{namePhysicalSpan:physical,initializer:"between(start:A,end:A,ratio:0.5)"});expect(query()).toBeNull();
  }finally{Object.assign(statement,{namePhysicalSpan:physical,initializer});}
  const rootScope=ns.scopeIndex.rootScopeId,decls=ns.declarationsByScopeAndName.get(rootScope)!,cells=decls.get("Saved")!;
  for(const changed of [[...cells,...cells],Array.from({length:20001},()=>cells[0]!)])
    reject({...doc,sourceLexicalNamespace:{...ns,declarationsByScopeAndName:new Map(ns.declarationsByScopeAndName).set(rootScope,new Map(decls).set("Saved",changed))}});
  const noEnumeration=<K,V>(original:ReadonlyMap<K,V>)=>new Proxy(original,{get(map,property){
    if(property==="get"||property==="has")return Reflect.get(map,property,map).bind(map);
    if(property==="size")return map.size;
    throw Error("unexpected whole-map inspection");
  }});
  const guarded={...doc,geometryValueProgram:new Proxy(doc.geometryValueProgram!,{get(){throw Error("unexpected immutable program scan");}}),
    sourceLexicalNamespace:{...ns,declarationsByScope:new Proxy(ns.declarationsByScope,{get(){throw Error("unexpected import census");}}),declarationsByScopeAndName:noEnumeration(ns.declarationsByScopeAndName)}};
  expect(query(guarded)).toEqual(selected);expect(query()).toEqual(selected);
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      expect(payload.errors).toEqual([]);
      const result=evaluationPayloadToResult(payload),entry=result.computedGeometryValues!.get(key)!;
      expect(immutablePointEvaluationResultRows(result,selected.occurrence)?.map(row=>row.value)).toEqual([[3,4],3,4]);
      const values=new Map(result.computedGeometryValues);values.delete(key);
      expect(immutablePointEvaluationResultRows({...result,computedGeometryValues:values},occurrence)).toBeNull();
      for(const forged of [{...entry,occurrence:twinOccurrence},{...entry,value:{kind:"point" as const,x:NaN,y:4}},
        {...entry,value:{kind:"line",start:{x:0,y:0},end:{x:3,y:4},length:5} as const}]){
        const corrupted=new Map(result.computedGeometryValues).set(key,forged as typeof entry);
        expect(immutablePointEvaluationResultRows({...result,computedGeometryValues:corrupted},occurrence)).toBeNull();
      }
      expect(immutablePointEvaluationResultRows({...result,geometryValueErrors:[{occurrence,message:"actual owner failed"}]},occurrence)).toBeNull();
    }
  }finally{await rust.dispose();}
});

it.each([
  {name:"Outside",body:["point Base=coordinate(x:0,y:0)","const Outside:point=offset(from:Base,dx:3,dy:4)"]},
  {name:"Inside",body:["module Local(){","  const Inside:point=coordinate(x:3,y:4)","}","instance I=Local()"]},
  {name:"Demo",body:["example {","  const Demo:point=coordinate(x:3,y:4)","}"]},
  {name:"Present",body:["const Present:point?=coordinate(x:3,y:4)"]},
  {name:"Collection",body:["const Collection:point[]=[(3,4),(5,6)]"]}
])("#2213 S1 legal graph excluded $name",async({name,body})=>{
  const lines=["nui 1",'import "./parts.nui" as lib',...body];
  const {doc}=await compileSavedPointGraph(lines.join("\n"));
  const line=lines.findIndex(text=>text.includes("const "+name+":")),character=lines[line]!.indexOf(name);
  expect(queryDslGraphImmutablePointEvaluationResult(doc,{line,character})).toBeNull();
});


it.each(["if (true) {","for i in range(min:0,max:0,step:1) {"])("#2213 S1 direct immutable construction in %s remains invalid by compiler contract",async opener=>{
  const lines=["nui 1",'import "./parts.nui" as lib',opener,"  const Excluded:point=coordinate(x:3,y:4)","}"],source=lines.join("\n");
  const root={kind:"root-current" as const,sourceRevision:39,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/parts.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2213-control"),normalizedSource:"nui 1\nexport module Mark() {\n  point P = coordinate(x: 1, y: 2)\n}"}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid).toBe(true);expect(context.valid).toBe(false);
  expect(context.analysis.diagnostics).toContainEqual(expect.objectContaining({authoredDiagnostic:expect.objectContaining({code:"geometry-value-construction-control-flow-unsupported",severity:"error"})}));
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("Excluded")})).toBeNull();
});


it("#2213 S1 graph carry declaration and standalone graph query remain excluded",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"const Seed:point=coordinate(x:3,y:4)","for i in range(min:0,max:0,step:1) carry Held:point=Seed {","  next Held=Held","}"];
  const {doc}=await compileSavedPointGraph(lines.join("\n"));
  expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:3,character:lines[3]!.indexOf("Held")})).toBeNull();
  const standalone=fixtureFromSource("nui 1\nconst Seed:point=coordinate(x:3,y:4)",true).compiled!.doc;
  const caret={line:1,character:6};
  expect(queryDslLocalImmutablePointEvaluationResult(standalone,caret)).toBeTruthy();
  expect(queryDslGraphImmutablePointEvaluationResult(standalone,caret)).toBeNull();
});


it.each([false,true].flatMap(importedInstance=>[false,true].map(consumer=>({importedInstance,consumer}))))("#2213 S2 actual exact bare alias dependency ($importedInstance $consumer)",async({importedInstance,consumer})=>{
  const lines=["nui 1",'import "./parts.nui" as lib',...(importedInstance?["instance Part=lib::Mark()"]:[]),
    "point P=coordinate(x:3,y:4)","point Twin=coordinate(x:3,y:4)","const D:point=P","const C:point=coordinate(x:11,y:12)","const Alias:point=C","const Deep:point=Alias",
    "namespace N {","  point P=coordinate(x:7,y:8)","  const D:point=P","  const Alias:point=D","}",...(consumer?["point Read=from(source:Deep)","point ShadowRead=from(source:N::Alias)"]:[])];
  const {root,artifact,context,doc}=await compileSavedPointGraph(lines.join("\n"));
  const sem=context.analysisFor(root.documentId)!,map=doc.statementMap!,program=doc.geometryValueProgram!,ns=doc.sourceLexicalNamespace!;
  const cases=[
    {source:"const D:point=P",target:"point P=coordinate(x:3,y:4)",kind:"sourceGeometry",terminal:"point P=coordinate(x:3,y:4)",x:3,y:4},
    {source:"const Alias:point=C",target:"const C:point=coordinate(x:11,y:12)",kind:"geometryValue",terminal:"const C:point=coordinate(x:11,y:12)",x:11,y:12},
    {source:"const Deep:point=Alias",target:"const Alias:point=C",kind:"geometryValue",terminal:"const C:point=coordinate(x:11,y:12)",x:11,y:12},
    {source:"  const D:point=P",target:"  point P=coordinate(x:7,y:8)",kind:"sourceGeometry",terminal:"  point P=coordinate(x:7,y:8)",x:7,y:8},
    {source:"  const Alias:point=D",target:"  const D:point=P",kind:"geometryValue",terminal:"  point P=coordinate(x:7,y:8)",x:7,y:8},
  ] as const;
  const offsets=lines.map((line,index)=>lines.slice(0,index).join("\n").length+(index?1:0));
  const indexAt=(line:string)=>{const row=lines.indexOf(line),offset=offsets[row]!;return doc.statements.findIndex(st=>st.documentRange.from===offset);};
  const rows=cases.map(({source,target,kind,terminal,x,y})=>{
    const index=indexAt(source),targetIndex=indexAt(target),sid=artifact.statementIdByStatementIndex.get(index)!,targetId=artifact.statementIdByStatementIndex.get(targetIndex)!;
    const statement=doc.statements[index]!,targetStatement=doc.statements[targetIndex]!,owner=sem.geometryValuesByStatementId.get(sid)!;
    if(statement.kind!=="typedDeclaration"||!statement.nameSpan||!targetStatement.name||!owner.initializer)throw Error("missing actual alias proof");
    expect(owner.initializer).toMatchObject({source:targetStatement.name,resolution:"resolved",target:{kind,statementId:targetId,statementIndex:targetIndex}});
    expect(owner.initializer.span).toEqual(statement.payloadSpans.initializer);
    expect(owner.initializer.target&&"identity" in owner.initializer.target?owner.initializer.target.identity:undefined).toEqual({documentId:root.documentId,localIdentity:targetId});
    expect(owner.construction).toBeNull();
    expect(owner).toMatchObject({statementId:sid,statementIndex:index,identity:{documentId:root.documentId,localIdentity:sid},declaredValueType:{kind:"point"},declaredInterfaceType:"point",ownerModuleDefinitionStatementId:null});
    const scope=ns.scopeIndex.scopeOfStatement.get(index)!;
    expect(ns.declarationsByScopeAndName.get(scope)?.get(statement.name!)).toContainEqual(expect.objectContaining({statementId:sid,statementIndex:index,statement}));
    const occurrence={sourceStatementId:sid,instancePath:[]},key=geometryValueOccurrenceKey(occurrence);
    const lowered=program.filter(entry=>entry.sourceStatementId===sid);expect(lowered).toHaveLength(1);
    expect(lowered[0]).toMatchObject({occurrence,construction:{kind:"reference"},declaredInterfaceType:"point"});
    expect(doc.typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(key)).toBe(lowered[0]!.executionPosition);
    expect(map.elementIdByStatementIndex.has(index)).toBe(false);
    const actualGraph=doc.typedDependencyGraph!;
    const terminalIndex=indexAt(terminal),terminalId=artifact.statementIdByStatementIndex.get(terminalIndex)!;
    const terminalElementId=map.elementIdByStatementIndex.get(terminalIndex);
    const terminalOccurrence={sourceStatementId:terminalId,instancePath:[]};
    const terminalKey=geometryValueOccurrenceKey(terminalOccurrence);
    const edge=actualGraph.directByEndpointId.get("geometry-value:"+key)?.filter(e=>e.kind==="geometry");
    expect(edge).toHaveLength(1);expect(edge![0]).toMatchObject({requiredness:"required",from:{kind:"geometry-value",id:key,name:sid,statementIndex:index}});
    expect(edge![0]!.activation).toBeUndefined();
    expect(edge![0]!.from.kind).toBe("geometry-value");
    if(edge![0]!.from.kind!=="geometry-value")throw Error("missing root value endpoint");
    expect(edge![0]!.from.rootConstruction).toBe(lowered[0]!.construction);
    expect(edge![0]!.from.sourceExecutionPosition).toBe(lowered[0]!.sourceExecutionPosition);
    expect(Number.isFinite(edge![0]!.from.sourceExecutionPosition)).toBe(true);
    expect(edge![0]!.from.sourceExecutionPosition).toBeGreaterThanOrEqual(0);
    const expectedTerminal=terminalElementId?{kind:"geometry-stage",id:transformationStageKey(terminalElementId,undefined,["final"]),ownerId:terminalElementId,statementIndex:terminalIndex}:
      {kind:"geometry-value",id:terminalKey,statementIndex:terminalIndex};
    expect(edge![0]!.to).toMatchObject(expectedTerminal);
    expect(lowered[0]!.construction).toMatchObject({kind:"reference",target:terminalElementId?
      {statementId:terminalId,geometryType:"point",stagePath:["final"]}:{kind:"geometryValue",geometryType:"point",occurrence:terminalOccurrence}});
    // Prove the immediate semantic chain independently from collapsed runtime target.
    let authorIndex=index, authorId=sid;
    const visited=new Set<string>();
    for(;;){
      expect(visited.has(authorId)).toBe(false);visited.add(authorId);
      const alias=sem.geometryValuesByStatementId.get(authorId)!;
      const current=doc.statements[authorIndex]!;
      if(current.kind!=="typedDeclaration"||!alias.initializer)throw Error("missing alias link");
      const ref=alias.initializer;
      expect(alias.backingTarget).toEqual(ref.target);
      expect(ref).toMatchObject({resolution:"resolved",source:current.initializer,span:current.payloadSpans.initializer,nameSpan:current.payloadSpans.initializer,role:"pointReference",expectedGeometryKind:"point"});
      const lookup=resolveSourceLexicalDeclaration(ns,authorIndex,ref.source);
      expect(lookup.kind).toBe("resolved");
      if(lookup.kind!=="resolved"||!ref.target||!(ref.target.kind==="geometryValue"||ref.target.kind==="sourceGeometry"))throw Error("missing exact lexical link");
      expect(ref.target).toMatchObject({statementId:lookup.declaration.statementId,statementIndex:lookup.declaration.statementIndex,identity:{documentId:root.documentId,localIdentity:lookup.declaration.statementId}});
      expect(lookup.declaration.statement).toBe(doc.statements[ref.target.statementIndex]);
      const logical=doc.spans.logicalStatementByRangeFrom.get(current.documentRange.from)!;
      const physical=physicalSpanForLogicalRange(doc.spans.sourceMap,logical,ref.span);
      expect(physical?.segments).toHaveLength(1);
      const physicalSpan=physical!.segments[0]!;
      expect(doc.spans.sourceMap.source.slice(physicalSpan.from,physicalSpan.to)).toBe(ref.source);
      if(ref.target.statementId===terminalId){expect(ref.target.statementIndex).toBe(terminalIndex);break;}
      expect(ref.target.kind).toBe("geometryValue");
      authorId=ref.target.statementId;authorIndex=ref.target.statementIndex;
    }
    const row=lines.indexOf(source),character=source.indexOf(statement.name!);
    for(const pos of [character,character+1,character+statement.name!.length])expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:row,character:pos})).toMatchObject({occurrence,statementIndex:index});
    expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:row,character:source.lastIndexOf("=")+1})).toBeNull();
    return {occurrence,x,y,key,terminalElementId,terminalKey,terminalId};
  });
  expect(new Set(rows.map(row=>row.key)).size).toBe(rows.length);
  const twinId=map.elementIdByStatementIndex.get(indexAt("point Twin=coordinate(x:3,y:4)"))!;
  expect(twinId).not.toBe(rows[0]!.terminalElementId);
  expect(doc.typedDependencyGraph!.directByEndpointId.get("geometry-value:"+rows[0]!.key)?.some(edge=>edge.to.kind==="geometry-stage"&&edge.to.ownerId===twinId)).toBe(false);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      expect(payload.errors).toEqual([]);const result=evaluationPayloadToResult(payload);
      expect(result.computedGeometry.get(twinId)).toMatchObject({kind:"point",x:3,y:4});
      for(const row of rows){expect(result.computedGeometryValues?.get(row.key)).toEqual({occurrence:row.occurrence,value:{kind:"point",x:row.x,y:row.y}});
        expect(immutablePointEvaluationResultRows(result,row.occurrence)?.map(value=>value.value)).toEqual([[row.x,row.y],row.x,row.y]);
        const removed=new Map(result.computedGeometryValues);removed.delete(row.key);
        expect(immutablePointEvaluationResultRows({...result,computedGeometryValues:removed},row.occurrence)).toBeNull();
        if(row.terminalElementId)expect(result.computedGeometry.get(row.terminalElementId)).toMatchObject({kind:"point",x:row.x,y:row.y});
        else expect(removed.get(row.terminalKey)).toMatchObject({value:{kind:"point",x:row.x,y:row.y}});
      }
    }
    // Cutoff: a drawable-backed alias must not manufacture a value before its
    // actual drawable prerequisite; direct immutable coordinate chain remains eligible.
    const limited=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:0});
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,limited),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,limited))]){
      const r=evaluationPayloadToResult(payload);
      for(const row of rows){
        if(row.terminalElementId){expect(r.computedGeometryValues?.has(row.key)).toBe(false);expect(immutablePointEvaluationResultRows(r,row.occurrence)).toBeNull();}
        else expect(r.computedGeometryValues?.get(row.key)).toMatchObject({value:{kind:"point",x:row.x,y:row.y}});
      }
    }
  }finally{await rust.dispose();}
});

it.each(["point Bad=coordinate(x:1/0,y:2)","const Bad:point=coordinate(x:1/0,y:2)"])(
  "#2213 S2 actual failed root alias dependency %s",async bad=>{
  const lines=["nui 1",'import "./parts.nui" as lib',bad,"const Alias:point=Bad","const Deep:point=Alias","const Good:point=coordinate(x:3,y:4)","const GoodAlias:point=Good"];
  const {doc,artifact}=await compileSavedPointGraph(lines.join("\n"));
  const aliasIndex=doc.statements.findIndex(st=>st.name==="Alias"),deepIndex=doc.statements.findIndex(st=>st.name==="Deep"),goodIndex=doc.statements.findIndex(st=>st.name==="GoodAlias");
  const occurrence=(index:number)=>({sourceStatementId:artifact.statementIdByStatementIndex.get(index)!,instancePath:[]});
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      const r=evaluationPayloadToResult(payload);
      for(const i of [aliasIndex,deepIndex]){
        const own=occurrence(i),key=geometryValueOccurrenceKey(own);
        expect(r.computedGeometryValues?.has(key)).toBe(false);
        expect(immutablePointEvaluationResultRows(r,own)).toBeNull();
        const errors=r.geometryValueErrors?.filter(e=>geometryValueOccurrenceKey(e.occurrence)===key)??[];
        expect(errors.length).toBeGreaterThan(0);
      }
      expect(immutablePointEvaluationResultRows(r,occurrence(goodIndex))?.map(row=>row.value)).toEqual([[3,4],3,4]);
    }
  }finally{await rust.dispose();}
});

it.each([
  ["Ancestor",["const Base:point=coordinate(x:3,y:4)","namespace N {","  const Ancestor:point=Base","}"]],
  ["Qualified",["namespace N {","  const Base:point=coordinate(x:3,y:4)","}","const Qualified:point=N::Base"]],
  ["OtherTerminal",["point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:20)","const Mid:point=between(start:A,end:B,ratio:0.5)","const OtherTerminal:point=Mid"]],
  ["Derived",["line L=segment(start:(0,0),end:(10,20))","const Derived:point=L#start"]],
  ["Optional",["const Base:point=coordinate(x:3,y:4)","const Optional:point?=Base"]],
  ["Inside",["module M(){","  const Base:point=coordinate(x:3,y:4)","  const Inside:point=Base","}","instance I=M()"]],
] as const)("#2213 S2 actual legal excluded alias %s",async(name,body)=>{
  const lines=["nui 1",'import "./parts.nui" as lib',...body];
  const {doc}=await compileSavedPointGraph(lines.join("\n"));
  const line=lines.findIndex(text=>text.includes("const "+name+":")),character=lines[line]!.indexOf(name);
  expect(queryDslGraphImmutablePointEvaluationResult(doc,{line,character})).toBeNull();
});

it("#2213 S2 rejects inconsistent actual alias chain and collapsed publication proof",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"point P=coordinate(x:3,y:4)","point Twin=coordinate(x:3,y:4)",
    "const Direct:point=P","const Deep:point=Direct","const C:point=coordinate(x:9,y:8)","const Other:point=C"];
  const {doc,root,context,artifact}=await compileSavedPointGraph(lines.join("\n"));
  const caret={line:5,character:lines[5]!.indexOf("Deep")},query=(candidate=doc)=>queryDslGraphImmutablePointEvaluationResult(candidate,caret);
  const selected=query();expect(selected).toBeTruthy();if(!selected)throw Error("missing alias acquisition");
  const graph=doc.typedDependencyGraph!,semantic=context.analysisFor(root.documentId)!,map=doc.statementMap!,ns=doc.sourceLexicalNamespace!;
  const {occurrence,statementIndex}=selected,key=geometryValueOccurrenceKey(occurrence),endpointKey="geometry-value:"+key;
  const deep=semantic.geometryValuesByStatementIndex.get(statementIndex)!,directIndex=doc.statements.findIndex(st=>st.name==="Direct"),
    direct=semantic.geometryValuesByStatementIndex.get(directIndex)!,twinIndex=doc.statements.findIndex(st=>st.name==="Twin"),
    twinId=artifact.statementIdByStatementIndex.get(twinIndex)!,twinElement=map.elementIdByStatementIndex.get(twinIndex)!;
  const owners=semantic.geometryValuesByStatementId as Map<string,typeof deep>,byIndex=semantic.geometryValuesByStatementIndex as Map<number,typeof deep>;
  const corrupt=(owner:typeof deep,changed:typeof deep)=>{owners.set(owner.statementId,changed);byIndex.set(owner.statementIndex,changed);
    try{expect(query()).toBeNull();}finally{owners.set(owner.statementId,owner);byIndex.set(owner.statementIndex,owner);}};
  const directTarget=direct.initializer!.target!;
  if(directTarget.kind!=="sourceGeometry")throw Error("missing independently selected terminal");
  const badTerminal={...directTarget,statementId:twinId,statementIndex:twinIndex,identity:{documentId:root.documentId,localIdentity:twinId}};
  corrupt(direct,{...direct,initializer:{...direct.initializer!,target:badTerminal},backingTarget:badTerminal});
  corrupt(deep,{...deep,identity:{documentId:documentIdFromHost("file:///foreign.nui"),localIdentity:deep.statementId}});
  corrupt(deep,{...deep,backingTarget:badTerminal});
  corrupt(deep,{...deep,initializer:{...deep.initializer!,span:{start:0,end:1}}});
  const link=deep.initializer!.target!;
  if(link.kind!=="geometryValue")throw Error("missing intermediate alias");
  const cyclic={...link};cyclic.backingTarget=cyclic;
  corrupt(deep,{...deep,initializer:{...deep.initializer!,target:cyclic},backingTarget:cyclic});
  const edges=graph.directByEndpointId.get(endpointKey)!,edge=edges.find(e=>e.kind==="geometry")!;
  if(edge.from.kind!=="geometry-value"||edge.from.rootConstruction?.kind!=="reference"||edge.to.kind!=="geometry-stage")throw Error("missing canonical graph receipt");
  const from=edge.from,rootConstruction=from.rootConstruction!;
  const withFrom=(changed:Partial<typeof from>)=>({...edge,from:{...from,rootConstruction,sourceExecutionPosition:from.sourceExecutionPosition,...changed}});
  const withEdges=(replacement:typeof edges)=>({...doc,typedDependencyGraph:{...graph,directByEndpointId:new Map(graph.directByEndpointId).set(endpointKey,replacement)}});
  const reject=(candidate:typeof doc)=>expect(query(candidate)).toBeNull();
  reject(withEdges([]));reject(withEdges([edge,edge]));reject(withEdges([{...edge,requiredness:"conditional"}]));
  reject(withEdges([withFrom({statementIndex:directIndex})]));reject(withEdges([withFrom({name:direct.statementId})]));
  for(const bad of [NaN,-1,Infinity])reject(withEdges([withFrom({sourceExecutionPosition:bad})]));
  reject(withEdges([withFrom({rootConstruction:undefined})]));
  if(rootConstruction.kind!=="reference")throw Error("missing reference root");
  const lowered=rootConstruction.target;
  if(!(lowered.kind===undefined||lowered.kind==="drawable"))throw Error("missing legacy drawable target");
  const wrongStage={...edge.to,ownerId:twinElement,id:transformationStageKey(twinElement,undefined,["final"]),statementIndex:twinIndex};
  reject(withEdges([{...edge,to:wrongStage}]));
  reject(withEdges([{...withFrom({rootConstruction:{kind:"reference",target:{...lowered,statementId:twinId}}}),to:wrongStage}]));
  const runtimeOrder=doc.scalarExecutionPositionByRuntimeElementId!.get(edge.to.ownerId)!,
    twinOrder=doc.scalarExecutionPositionByRuntimeElementId!.get(twinElement)!;
  expect(lowered.statementIndex).toBe(runtimeOrder);expect(twinOrder).not.toBe(runtimeOrder);
  reject(withEdges([withFrom({rootConstruction:{kind:"reference",target:{...lowered,statementIndex:twinOrder}}})]));

  const directKey="geometry-value:"+geometryValueOccurrenceKey({sourceStatementId:direct.statementId,instancePath:[]});
  reject({...doc,typedDependencyGraph:{...graph,directByEndpointId:new Map(graph.directByEndpointId).set(directKey,[])}});
  for(const bad of [NaN,-1,0.5])reject({...doc,typedDependencyGraph:{...graph,
    geometryValueExecutionPositionByOccurrence:new Map(graph.geometryValueExecutionPositionByOccurrence).set(key,bad)}});
  reject({...doc,statementMap:{...map,sourceRevision:root.sourceRevision+1}});
  const foreign=await compileSavedPointGraph(lines.join("\n")+"\n// foreign snapshot");
  reject({...doc,moduleRuntimeContext:foreign.doc.moduleRuntimeContext});
  const scope=ns.scopeIndex.rootScopeId,bucket=ns.declarationsByScopeAndName.get(scope)!;
  reject({...doc,sourceLexicalNamespace:{...ns,declarationsByScopeAndName:new Map(ns.declarationsByScopeAndName).set(scope,
    new Map(bucket).set("Direct",Array.from({length:20001},()=>bucket.get("Direct")![0]!)))}});
  const noEnumeration=<K,V>(original:ReadonlyMap<K,V>)=>new Proxy(original,{get(m,property){
    if(property==="get"||property==="has")return Reflect.get(m,property,m).bind(m);
    if(property==="size")return m.size;throw Error("unexpected whole-map inspection");
  }});
  expect(query({...doc,geometryValueProgram:new Proxy(doc.geometryValueProgram!,{get(){throw Error("unexpected program scan");}}),
    typedDependencyGraph:{...graph,directByEndpointId:noEnumeration(graph.directByEndpointId)},
    sourceLexicalNamespace:{...ns,declarationsByScopeAndName:noEnumeration(ns.declarationsByScopeAndName)}})).toEqual(selected);
  expect(query()).toEqual(selected);
});

it.each(["point Later=coordinate(x:3,y:4)","const Later:point=coordinate(x:3,y:4)"])(
  "#2213 S2 actual same-scope authored forward alias %s",async terminal=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"const Alias:point=Later",terminal];
  const {doc,artifact}=await compileSavedPointGraph(lines.join("\n"));
  const index=doc.statements.findIndex(st=>st.name==="Alias"),sid=artifact.statementIdByStatementIndex.get(index)!;
  const occurrence={sourceStatementId:sid,instancePath:[]};
  expect(queryDslGraphImmutablePointEvaluationResult(doc,{line:2,character:6})).toMatchObject({occurrence,statementIndex:index});
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      expect(payload.errors).toEqual([]);
      expect(immutablePointEvaluationResultRows(evaluationPayloadToResult(payload),occurrence)?.map(row=>row.value)).toEqual([[3,4],3,4]);
    }
  }finally{await rust.dispose();}
});

it("#2213 S2 exact immutable alias immediate scalar clock differs from collapsed terminal",async()=>{
  const lines=["nui 1",'import "./parts.nui" as lib',"const C:point=coordinate(x:3,y:4)",
    "point Barrier=coordinate(x:10,y:20)","const Inner:point=C",
    "point Barrier2=coordinate(x:30,y:40)","const Deep:point=Inner"];
  const {doc,artifact}=await compileSavedPointGraph(lines.join("\n"));
  const index=(name:string)=>doc.statements.findIndex(st=>st.name===name);
  const key=(name:string)=>"geometry-value:"+geometryValueOccurrenceKey({sourceStatementId:artifact.statementIdByStatementIndex.get(index(name))!,instancePath:[]});
  const graph=doc.typedDependencyGraph!,deepKey=key("Deep"),edges=graph.directByEndpointId.get(deepKey)!,
    edge=edges.find(e=>e.kind==="geometry")!,inner=graph.directByEndpointId.get(key("Inner"))!.find(e=>e.kind==="geometry")!;
  if(edge.from.kind!=="geometry-value"||edge.from.rootConstruction?.kind!=="reference"||
    edge.from.rootConstruction.target.kind!=="geometryValue"||edge.to.kind!=="geometry-value"||inner.from.kind!=="geometry-value")
    throw Error("missing actual clock receipts");
  const target=edge.from.rootConstruction.target;
  expect(target.statementId).toBe(artifact.statementIdByStatementIndex.get(index("C")));
  const innerClock=inner.from.sourceExecutionPosition!,terminalClock=edge.to.sourceExecutionPosition!;
  expect(Number.isFinite(innerClock)).toBe(true);expect(Number.isFinite(terminalClock)).toBe(true);
  expect(innerClock).not.toBe(terminalClock);expect(target.statementIndex).toBe(innerClock);
  const caret={line:6,character:6};
  const selected=queryDslGraphImmutablePointEvaluationResult(doc,caret);
  expect(selected).toMatchObject({occurrence:{sourceStatementId:artifact.statementIdByStatementIndex.get(index("Deep"))!,instancePath:[]}});
  for(const wrong of [terminalClock,index("Inner"),NaN]){
    const changed={...edge,from:{...edge.from,sourceExecutionPosition:edge.from.sourceExecutionPosition,rootConstruction:{kind:"reference" as const,target:{...target,statementIndex:wrong}}}};
    expect(queryDslGraphImmutablePointEvaluationResult({...doc,typedDependencyGraph:{...graph,directByEndpointId:new Map(graph.directByEndpointId).set(deepKey,[changed])}},caret)).toBeNull();
  }
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      expect(payload.errors).toEqual([]);
      expect(immutablePointEvaluationResultRows(evaluationPayloadToResult(payload),selected!.occurrence)?.map(row=>row.value)).toEqual([[3,4],3,4]);
    }
  }finally{await rust.dispose();}
});

it.each([false,true].flatMap(imported=>[false,true].flatMap(providerMove=>[0,1,2].map(callerMoves=>({imported,providerMove,callerMoves})))))(
  "#3485 S1 actual compiler source-use prefix ($imported $providerMove $callerMoves)",async({imported,providerMove,callerMoves})=>{
  const provider=["nui 1","export module M(){","  line L=segment(start:(0,0),end:(10,0))","  line BeforeInternal=from(source:L)","  const k:number=1",
    ...(providerMove?["  move L(from:(0,0),to:(5,6))"]:[]),"  line Internal=from(source:L)","  export {L}","}"];
  const tail=["instance I=lib::M()","instance J=lib::M()","line Prior=from(source:I.L)",
    ...(callerMoves?["move I.L(from:(0,0),to:(10,20))"]:[]),...(callerMoves===2?["line Mid=from(source:I.L)","move I.L(from:(0,0),to:(100,0))"]:[]),
    "line Later=from(source:I.L)","line Other=from(source:J.L)"];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:[...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M()","M()"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:45,normalizedSource:source,documentId:documentIdFromHost("file:///audit/root.nui")},dep=documentIdFromHost("file:///audit/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture3485-receipts"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,context=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(context!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
  const sem=doc.moduleSemanticAnalysis!,mat=doc.moduleMaterialization!,rt=doc.moduleGeometryRuntime!,map=doc.statementMap!,recipes=doc.runtimeTransformationRecipes??[];
  const sourceIndex=(name:string)=>doc.statements.findIndex(s=>s.name===name),sid=(name:string)=>map.statementIdByStatementIndex!.get(sourceIndex(name))!;
  const instancePath=(name:string)=>context?context.runtimePathForInstance([],sem.instancesByStatementId.get(sid(name))!):[sid(name)];
  const bodyDocument=imported?graph!.nodes.get(dep)!.artifact.parsed.statements:doc.statements;
  const bodyStatementId=(name:string)=>{const index=bodyDocument.findIndex(s=>s.name===name);
    return imported?graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(index)!:map.statementIdByStatementIndex!.get(index)!;};
  const samePath=(a:readonly string[]|undefined,b:readonly string[])=>!!a&&a.length===b.length&&a.every((item,index)=>item===b[index]);
  const pathI=instancePath("I"),pathJ=instancePath("J"),ownerI=materializedRuntimeElementId("moduleBody",[...pathI,bodyStatementId("L")]),ownerJ=materializedRuntimeElementId("moduleBody",[...pathJ,bodyStatementId("L")]);
  const ownerRecipes=(ownerId:string)=>recipes.filter(recipe=>recipe.targets.some(target=>target.ownerId===ownerId&&target.stagePath.length===0&&target.occurrenceIndex===undefined));
  const reads:Array<{id:string;owner:string;stage:string;expected:readonly number[]}>= [];
  const rootReceipts:Array<{id:string;owner:string;stage:string;selectedRecipeId:string|undefined;instanceId:string;statementId:string;ownerRecipeIds:string[]}>=[];
  const providerX=providerMove?5:0,providerY=providerMove?6:0;
  const expectedLine=(dx:number,dy:number)=>[providerX+dx,providerY+dy,providerX+dx+10,providerY+dy];
  const exactProviderI=ownerRecipes(ownerI).filter(recipe=>samePath(recipe.runtimeInstancePath,pathI)),exactProviderJ=ownerRecipes(ownerJ).filter(recipe=>samePath(recipe.runtimeInstancePath,pathJ));
  const exactCallerI=ownerRecipes(ownerI).filter(recipe=>recipe.runtimeInstancePath===undefined),exactCallerJ=ownerRecipes(ownerJ).filter(recipe=>recipe.runtimeInstancePath===undefined);
  expect(exactProviderI).toHaveLength(Number(providerMove));expect(exactProviderJ).toHaveLength(Number(providerMove));expect(exactCallerI).toHaveLength(callerMoves);expect(exactCallerJ).toHaveLength(0);
  const sourceFacts=(runtimeElementId:string,expectedOwner:string)=>{
    const entry=mat.executionStatements.find(item=>item.runtimeElementId===runtimeElementId)!;
    expect(entry.type).toBe("materializedLine");expect(entry.statement.kind).toBe("element");
    const targets=rt.geometryInputTargetsByRuntimeElementId.get(runtimeElementId),sourceTargets=rt.geometryInputTargetSourcesByRuntimeElementId.get(runtimeElementId);
    const target=targets?.get("source"),sourceTarget=sourceTargets?.get("source");
    expect(target).toMatchObject({kind:"drawable",elementId:expectedOwner,geometryType:"line"});
    expect(sourceTarget).toEqual(target);
    expect(doc.geometryInputTargetsByElementId?.get(runtimeElementId)?.get("source")).toBeUndefined();
    expect(doc.document.elements.find(element=>element.id===runtimeElementId)).toMatchObject({type:"materializedLine",id:runtimeElementId});
    return {entry,target};
  };
  const rootRead=(name:string,instanceName:string,expectedRecipe:typeof recipes[number]|undefined,expectedStage:string)=>{
    const useI=sourceIndex(name),useId=map.elementIdByStatementIndex.get(useI)!,owner=instanceName==="I"?ownerI:ownerJ,path=instancePath(instanceName);
    const facts=sourceFacts(useId,owner);
    expect(facts.entry.sourceStatementId).toBe(sid(name));expect(facts.entry.sourceStatementIndex).toBe(useI);expect(facts.entry.instancePath).toEqual([]);
    const site=sem.rootGeometryReferencesByStatementId.get(sid(name))?.filter(s=>s.parameterKey==="source"&&!s.runtimeOnly);
    expect(site).toHaveLength(1);
    const target=site![0]!.reference.target;
    expect(target).toMatchObject({kind:"deferredModuleExport",instanceStatementId:sid(instanceName),exportName:"L",expectedGeometryKind:"line",expectedInterfaceType:"line"});
    if(imported)expect(target).toMatchObject({instanceIdentity:{documentId:root.documentId,localIdentity:sid(instanceName)},exportedIdentity:{documentId:dep,localIdentity:bodyStatementId("L")}});
    const exported=rt.compiledLineExport!(path,"L")!;
    expect(exported.elementId).toBe(owner);
    expect(exported.exported).toMatchObject({kind:"geometry",name:"L",exportedStatementId:bodyStatementId("L"),sourceSlot:{shorthand:true}});
    // Independent test-only selection by actual exact use and owner clock.
    // Provider completion is a different document/path; compare indices only
    // within that frame and root caller authored order only with root use.
    const caller=ownerRecipes(owner).filter(recipe=>recipe.runtimeInstancePath===undefined);
    const own=ownerRecipes(owner).filter(recipe=>samePath(recipe.runtimeInstancePath,path));
    const preceding=caller.filter(recipe=>recipe.sourceStatementIndex<facts.entry.sourceStatementIndex).at(-1);
    const selected=preceding??(caller.length?own.at(-1):undefined);
    expect(selected?.id).toBe(expectedRecipe?.id);
    const collision=selected&&ownerRecipes(owner).some(recipe=>recipe.id!==selected.id&&recipe.stageName===selected.stageName);
    const stage=selected?(collision?"$recipe-prefix:"+selected.id:selected.stageName):caller.length?"base":"final";
    expect(stage).toBe(expectedStage);
    // S0-R capability: the actual finalizer's owner grouping and source-role
    // proofs can support a source-only receipt. Restrict to at least one,
    // at most one provider and caller recipe each for this independently
    // admitted display slice. No product output/plan is modified.
    const all=ownerRecipes(owner);
    if(all.length>0&&caller.length<=1&&own.length<=1){
      expect(all.length).toBe(caller.length+own.length);
      expect(recipes.filter(recipe=>recipe.targets.some(target=>target.ownerId===owner))).toEqual(all);
      for(const recipe of all){
        expect(ordinaryDirectLineTranslationRecipe(recipe,owner)).toBe(true);
        const providerRecipe=recipe.runtimeInstancePath!==undefined;
        const authored=(providerRecipe?bodyDocument:doc.statements)[recipe.sourceStatementIndex];
        expect(authored).toMatchObject({kind:"transformation",construction:"move",stageName:null});
        if(authored?.kind!=="transformation")throw Error("missing authored recipe");
        expect(authored.targets).toHaveLength(1);expect(authored.targets[0]?.source).toBe(providerRecipe?"L":instanceName+".L");
        expect(authored.attrs.find(attr=>attr.key==="from")?.value).toBe("(0,0)");
        expect(authored.attrs.find(attr=>attr.key==="to")?.value).toBe(providerRecipe?"(5,6)":"(10,20)");
        const recipeSourceId=providerRecipe?(imported?graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(recipe.sourceStatementIndex):
          map.statementIdByStatementIndex!.get(recipe.sourceStatementIndex)):map.statementIdByStatementIndex!.get(recipe.sourceStatementIndex);
        expect(recipe.sourceStatementId).toBe(recipeSourceId);
      }
      const actualProducer=selected??(!caller.length?own.at(-1):undefined);
      rootReceipts.push({id:useId,owner,stage:stage!,selectedRecipeId:actualProducer?.id,
        instanceId:materializedRuntimeElementId("moduleInstance",path),statementId:sid(name),ownerRecipeIds:all.map(recipe=>recipe.id)});
    }
    reads.push({id:useId,owner,stage:stage!,expected:expectedLine(name==="Mid"?10:name==="Later"?callerMoves===2?110:callerMoves===1?10:0:0,name==="Mid"||name==="Later"&&callerMoves?20:0)});
  };
  const first=exactCallerI[0],last=exactCallerI.at(-1),own=exactProviderI[0];
  const selectedStage=(recipe:typeof recipes[number]|undefined)=>recipe?
    ownerRecipes(ownerI).some(other=>other.id!==recipe.id&&other.stageName===recipe.stageName)?"$recipe-prefix:"+recipe.id:recipe.stageName!:"base";
  rootRead("Prior","I",callerMoves?own:undefined,callerMoves?selectedStage(own):"final");
  if(callerMoves===2)rootRead("Mid","I",first,selectedStage(first));
  rootRead("Later","I",last,callerMoves?selectedStage(last):"final");
  rootRead("Other","J",undefined,"final");
  if(first){
    expect(directModuleLineUseStage({ownerId:ownerI,ownerRecipes:ownerRecipes(ownerI),providerPath:pathI,usePath:[],useStatementIndex:first.sourceStatementIndex}))
      .toEqual([selectedStage(own)]);
    expect(directModuleLineUseStage({ownerId:ownerI,ownerRecipes:ownerRecipes(ownerI),providerPath:pathI,usePath:[],useStatementIndex:first.sourceStatementIndex+1}))
      .toEqual([selectedStage(first)]);
  }
  for(const [path,owner,providerRecipes] of [[pathI,ownerI,exactProviderI],[pathJ,ownerJ,exactProviderJ]] as const){
    for(const name of ["BeforeInternal","Internal"]){
      const memberId=materializedRuntimeElementId("moduleBody",[...path,bodyStatementId(name)]),facts=sourceFacts(memberId,owner);
      expect(facts.entry.origin?.kind).toBe("moduleBody");expect(facts.entry.origin?.sourceStatementId).toBe(bodyStatementId(name));
      expect(facts.entry.sourceStatementIndex).toBe(bodyDocument.findIndex(s=>s.name===name));
      expect(samePath(facts.entry.runtimeInstancePath??facts.entry.instancePath,path)).toBe(true);
      const definition=context&&imported?context.analysisFor(dep)!.definitionsByStatementId.get(graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(bodyDocument.findIndex(s=>s.kind==="moduleDefinition"))!)!:sem.definitionsByStatementId.get(map.statementIdByStatementIndex!.get(sourceIndex("M"))!)!;
      const site=definition.bodyStatements.find(item=>item.statementId===bodyStatementId(name))?.geometryReferences.filter(site=>site.parameterKey==="source"&&!site.runtimeOnly);
      expect(site).toHaveLength(1);expect(site![0]!.reference.target).toMatchObject({kind:"sourceGeometry",statementId:bodyStatementId("L")});
      const prior=providerRecipes.filter(recipe=>recipe.sourceStatementIndex<facts.entry.sourceStatementIndex).at(-1);
      expect(prior?.id).toBe(name==="Internal"&&providerMove?providerRecipes[0]?.id:undefined);
      const colliding=prior&&ownerRecipes(owner).some(recipe=>recipe.id!==prior.id&&recipe.stageName===prior.stageName);
      const stage=prior?(colliding?"$recipe-prefix:"+prior.id:prior.stageName!):ownerRecipes(owner).length?"base":"final";
      reads.push({id:memberId,owner,stage,expected:name==="Internal"?expectedLine(0,0):[0,0,10,0]});
    }
  }
  // Acceptance: actual production compiler only. No copies amended.
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  const original=doc.typedDependencyGraph!,wire=buildRustEvaluationInput(doc.document.elements,opts);
  expect(rt.finalizeDirectModuleLineReadStages).toBeUndefined();
  const aliasOutputs=original.transformationPlans.flatMap(plan=>plan.outputStages.filter(stage=>stage.stagePath[0]?.startsWith("$recipe-prefix:")));
  const collided=imported&&providerMove&&callerMoves>0;
  expect(aliasOutputs).toHaveLength(collided?2:0);
  if(collided)expect(aliasOutputs).toEqual(expect.arrayContaining([own!,first!].map(recipe=>({ownerId:ownerI,stagePath:["$recipe-prefix:"+recipe.id]}))));
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const actualStages=reads.map(read=>{
    const runtimeTarget=rt.geometryInputTargetsByRuntimeElementId.get(read.id)?.get("source");
    const sourceTarget=rt.geometryInputTargetSourcesByRuntimeElementId.get(read.id)?.get("source");
    const stage=runtimeTarget&&"kind" in runtimeTarget&&runtimeTarget.kind==="drawable"?runtimeTarget.stagePath??["final"]:null;
    const wireTarget=wire.geometryInputTargets?.find(row=>row.elementId===read.id)?.parameters.find(p=>p.parameterKey==="source")?.target;
    const dependencies=original.directByEndpointId.get("element:"+read.id)?.filter(edge=>edge.kind==="geometry"&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===read.owner);
    const expectedKey=transformationStageKey(read.owner,undefined,[read.stage]);
    return {id:read.id,stage,expected:[read.stage],sourceMatches:JSON.stringify(sourceTarget)===JSON.stringify(runtimeTarget),wireMatches:JSON.stringify(wireTarget)===JSON.stringify(runtimeTarget),
      edgeMatches:dependencies?.length===1&&dependencies[0]?.to.id===expectedKey&&dependencies[0].requiredness==="required"&&!dependencies[0].activation};
  });
  for(const receipt of rootReceipts){
    const finalKey="geometry-stage:"+transformationStageKey(receipt.owner,undefined,["final"]);
    const stageKey="geometry-stage:"+transformationStageKey(receipt.owner,undefined,[receipt.stage]);
    const finalEdges=original.directByEndpointId.get(finalKey)!;
    expect(finalEdges.filter(edge=>edge.to.kind==="transformation-recipe").map(edge=>edge.to.id).sort()).toEqual(receipt.ownerRecipeIds.map(id=>"recipe:"+id).sort());
    expect(finalEdges).toHaveLength(receipt.ownerRecipeIds.length);
    const selectedEdges=original.directByEndpointId.get(stageKey)!;
    if(receipt.stage==="base"){
      expect(receipt.selectedRecipeId).toBeUndefined();
      expect(selectedEdges).toEqual([expect.objectContaining({kind:"geometry",requiredness:"required",to:expect.objectContaining({kind:"element",id:receipt.owner})})]);
    }else{
      expect(receipt.selectedRecipeId).toBeTruthy();
      expect(selectedEdges).toEqual([expect.objectContaining({kind:"geometry",requiredness:"required",to:expect.objectContaining({kind:"transformation-recipe",id:"recipe:"+receipt.selectedRecipeId})})]);
      expect(original.transformationPlans.find(p=>p.recipeId===receipt.selectedRecipeId)?.outputStages).toContainEqual(
        expect.objectContaining({ownerId:receipt.owner,stagePath:[receipt.stage]}));
    }
    const edges=original.directByEndpointId.get("element:"+receipt.id)!;
    expect(edges.filter(edge=>edge.to.kind==="module-occurrence"&&edge.to.id==="module-occurrence:"+receipt.instanceId))
      .toEqual([expect.objectContaining({kind:"geometry",requiredness:"required",moduleCompletion:"snapshot-reader"})]);
    expect(map.statements[map.statementIndexByStatementId!.get(receipt.statementId)!]?.statementIndex)
      .toBe(map.byElementId.get(receipt.id)?.statementIndex);
  }
  expect(rootReceipts.filter(receipt=>receipt.owner===ownerI)).toHaveLength(callerMoves<=1&&(callerMoves>0||providerMove)?2:0);
  expect(rootReceipts.filter(receipt=>receipt.owner===ownerJ)).toHaveLength(providerMove?1:0);
  if(callerMoves===2)expect(rootReceipts.every(receipt=>receipt.owner===ownerJ)).toBe(true);
  const compiledReceipts=rt.directPublicLineSourceStageReceipts;
  expect(compiledReceipts?.size??0).toBe(rootReceipts.length);
  const ownerObjects=new Map<string,unknown>();
  for(const receipt of rootReceipts){
    const current=compiledReceipts!.get(receipt.id)!;
    const index=map.statementIndexByStatementId!.get(receipt.statementId)!;
    const use=doc.statements[index]!;
    if(use.kind!=="element")throw Error("missing actual consumer source");
    const path=receipt.owner===ownerI?pathI:pathJ,instanceName=receipt.owner===ownerI?"I":"J";
    const exportFacts=rt.compiledLineExport!(path,"L")!.exported,sourceSlot=exportFacts.sourceSlot!;
    const physical=use.payloadPhysicalSpans?.source?.segments[0];
    if(!physical)throw Error("missing actual physical consumer span");
    expect(current).toMatchObject({consumerRuntimeElementId:receipt.id,consumerStatementId:receipt.statementId,consumerStatementIndex:index,
      sourceRevision:doc.spans.sourceMap.sourceRevision,parameterKey:"source",sourceText:instanceName+".L",sourceSpan:use.payloadSpans.source,
      physicalSpan:physical,stagePath:[receipt.stage],owner:{sourceDrawableId:receipt.owner,sourceStatementId:bodyStatementId("L"),
        sourceStatementIndex:bodyDocument.findIndex(st=>st.name==="L"),providerInstanceId:receipt.instanceId,providerInstanceStatementId:sid(instanceName),
        providerInstanceStatementIndex:sourceIndex(instanceName),providerPath:path,exportName:"L",exportBlockStatementId:sourceSlot.blockStatementId,
        exportEntryIndex:sourceSlot.entryIndex}});
    expect(current.selectedRecipeId).toBe(receipt.selectedRecipeId);
    expect(current.rootDocumentId).toBe(imported?root.documentId:undefined);
    expect(current.owner.definitionDocumentId).toBe(imported?dep:undefined);
    expect(current.owner.definitionStatementId).toBe(exportFacts.ownerModuleDefinitionStatementId);
    expect(source.slice(physical.from,physical.to)).toBe(current.sourceText);
    const records=[current.owner.providerRecipe,current.owner.callerRecipe].filter(record=>record!==undefined);
    expect(records.map(record=>record!.recipeId).sort()).toEqual([...receipt.ownerRecipeIds].sort());
    for(const record of records){
      const actual=recipes.find(recipe=>recipe.id===record!.recipeId)!;
      expect(record).toMatchObject({sourceStatementId:actual.sourceStatementId,sourceStatementIndex:actual.sourceStatementIndex});
      expect(record!.runtimeInstancePath).toEqual(actual.runtimeInstancePath);
      expect(record!.documentId).toBe(imported?(actual.runtimeInstancePath?dep:root.documentId):undefined);
    }
    if(ownerObjects.has(receipt.owner))expect(current.owner).toBe(ownerObjects.get(receipt.owner));
    else ownerObjects.set(receipt.owner,current.owner);
    expect(Object.isFrozen(current)).toBe(true);expect(Object.isFrozen(current.owner)).toBe(true);
  }
  expect(wire).not.toHaveProperty("directPublicLineSourceStageReceipts");
  const withoutReceipt={...doc,moduleGeometryRuntime:{...rt,directPublicLineSourceStageReceipts:undefined}};
  expect(buildRustEvaluationInput(doc.document.elements,buildEvaluationOptions({compiledDocument:withoutReceipt,
    evaluationLimitIndex:doc.document.evaluationLimitIndex}))).toEqual(wire);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    const result=[];
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);
      const r=evaluationPayloadToResult(payload);
      for(const receipt of rootReceipts){
        const oracle=reads.find(read=>read.id===receipt.id)!;
        const selected=receipt.stage==="final"?r.computedGeometry.get(receipt.owner):receipt.stage==="base"?
          r.preMutationGeometry?.get(receipt.owner):r.transformationStageGeometry?.get(transformationStageKey(receipt.owner,undefined,[receipt.stage]));
        const base=r.preMutationGeometry?.get(receipt.id);
        for(const [value,owner] of [[selected,receipt.owner],[base,receipt.id]] as const){
          expect(value).toMatchObject({kind:"line",elementId:owner,length:10});
          if(value?.kind!=="line")throw Error("missing actual stage");
          expect([value.start.x,value.start.y,value.end.x,value.end.y]).toEqual(oracle.expected);
        }
        expect(r.instanceBaseGeometry?.has(receipt.instanceId)).toBe(true);
      }
      result.push(reads.map(read=>{const value=r.computedGeometry.get(read.id);return value?.kind==="line"?[value.start.x,value.start.y,value.end.x,value.end.y]:null;}));
    }
    expect(result).toEqual([reads.map(read=>read.expected),reads.map(read=>read.expected)]);
    expect(actualStages.map(row=>({stage:row.stage,source:row.sourceMatches,wire:row.wireMatches,dependency:row.edgeMatches})))
      .toEqual(actualStages.map(row=>({stage:row.expected,source:true,wire:true,dependency:true})));
    for(const read of reads.filter(read=>read.stage.startsWith("$recipe-prefix:"))){
      const selected=recipes.find(recipe=>"$recipe-prefix:"+recipe.id===read.stage)!;
      const stageId=transformationStageKey(read.owner,undefined,[read.stage]);
      expect(original.transformationPlans.find(plan=>plan.recipeId===selected.id)?.outputStages).toContainEqual(expect.objectContaining({ownerId:read.owner,stagePath:[read.stage]}));
      expect(original.directByEndpointId.get("geometry-stage:"+stageId)).toEqual([expect.objectContaining({to:expect.objectContaining({kind:"transformation-recipe",id:"recipe:"+selected.id})})]);
    }
  }finally{await rust.dispose();}
});

it.each([false,true].flatMap(imported=>[false,true].map(consumerMoved=>({imported,consumerMoved}))))("#3491 literal signed fractional source and move receipt ($imported $consumerMoved)",async({imported,consumerMoved})=>{
  const provider=["nui 1","export module M(){","  line L=segment(start:(-1.5,2.25),end:(8.5,2.25))",
    "  move L(from:(0,0),to:(2.5,-1.25))","  export {L}","}"];
  const tail=["instance I=lib::M()","line Prior=from(source:I.L)",
    "move I.L(from:(0,0),to:(-3.75,4.5))","line Later=from(source:I.L)",...(consumerMoved?["move Prior(from:(0,0),to:(100,50))"]:[])];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M()","M()"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:45,normalizedSource:source,documentId:documentIdFromHost("file:///audit/root.nui")},
    dep=documentIdFromHost("file:///audit/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,
      savedSourceFingerprint:savedSourceFingerprintFromHost("fixture3491-fractional"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,context=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(context!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
    sourceRevision:root.sourceRevision,moduleRuntimeContext:context}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
  const receipts=doc.moduleGeometryRuntime!.directPublicLineSourceStageReceipts!;
  expect(receipts.size).toBe(2);
  const id=(name:string)=>doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name===name))!;
  const prior=receipts.get(id("Prior"))!,later=receipts.get(id("Later"))!;
  expect(prior.owner).toBe(later.owner);
  expect(prior.selectedRecipeId).toBe(prior.owner.providerRecipe!.recipeId);
  expect(later.selectedRecipeId).toBe(later.owner.callerRecipe!.recipeId);
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex});
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
  if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,opts))]){
      expect(payload.errors).toEqual([]);
      const result=evaluationPayloadToResult(payload);
      for(const [receipt,expected] of [[prior,[1,1,11,1]],[later,[-2.75,5.5,7.25,5.5]]] as const){
        const coordinates=(line:ReturnType<typeof result.computedGeometry.get>)=>line?.kind==="line"?[line.start.x,line.start.y,line.end.x,line.end.y]:null;
        const base=result.preMutationGeometry?.get(receipt.consumerRuntimeElementId);
        expect(coordinates(base)).toEqual(expected);
        // S2 feasibility, actual native publications only. A later mutation of
        // either source or consumer must not replace the authored read stage.
        const sourceId=receipt.owner.sourceDrawableId,consumerId=receipt.consumerRuntimeElementId,instanceId=receipt.owner.providerInstanceId;
        for(const exactId of [sourceId,consumerId,instanceId]){
          expect(result.evaluatedElementIds?.has(exactId)).toBe(true);
          expect(result.effectiveEnabledElementIds?.has(exactId)).toBe(true);
          expect(result.conditionInactiveElementIds?.has(exactId)).toBe(false);
        }
        expect(result.instanceBaseGeometry?.has(instanceId)).toBe(true);
        expect(coordinates(result.preMutationGeometry?.get(sourceId))).toEqual([-1.5,2.25,8.5,2.25]);
        expect(coordinates(result.computedGeometry.get(sourceId))).toEqual([-2.75,5.5,7.25,5.5]);
        expect(coordinates(result.transformationStageGeometry?.get(transformationStageKey(sourceId,undefined,receipt.stagePath)))).toEqual(expected);
        expect(coordinates(result.computedGeometry.get(consumerId))).toEqual(consumerMoved&&receipt===prior?[101,51,111,51]:expected);
      }
    }
  }finally{await rust.dispose();}
});

it.each(["renamed","immutable","nonsegment","path","namespace","dynamic","reverse","rotation","coupled"] as const)(
  "#3485 S1 leaves out-of-scope actual %s source-use lane unchanged",async mode=>{
  const provider=["nui 1","export module M(){",
    ... (mode==="nonsegment"?["  line L=polar(start:(0,0),angle:0,length:10)"]:mode==="path"?["  line Base=segment(start:(0,0),end:(10,0))","  path L=from(source:Base)"]:["  line L=segment(start:(0,0),end:(10,0))"]),
    ...(mode==="immutable"?["  const Captured:line=L"]:[]),
    mode==="renamed"?"  export {Alias:L}":mode==="immutable"?"  export {L,Captured}":"  export {L}","}"].join("\n");
  const target=mode==="renamed"?"I.Alias":mode==="immutable"?"I.Captured":"I.L";
  const read=(mode==="path"?"path":"line")+" Prior=from(source:"+target+")";
  const transform=mode==="renamed"?"move I.Alias(from:(0,0),to:(10,20))":mode==="reverse"?"reverse I.L()":mode==="dynamic"?"move I.L(from:(0,0),to:(Shift,20))":
    mode==="rotation"?"move I.L(from:(0,0),to:(10,20),angleDeg:90)":
    mode==="coupled"?"move [I.L,J.L](from:(0,0),to:(10,20))":"move I.L(from:(0,0),to:(10,20))";
  const lines=["nui 1",'import "./provider.nui" as lib',"instance I=lib::M()","instance J=lib::M()",...(mode==="dynamic"?["const Shift:number=10"]:[]),
    ...(mode==="namespace"?["namespace N {","  "+read,"}"]:[read]),transform];
  const source=lines.join("\n"),root={kind:"root-current" as const,sourceRevision:46,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture3485-exclusions"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid,JSON.stringify(graph.diagnostics)).toBe(true);expect(context.valid,JSON.stringify(context.analysis.diagnostics)).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing valid negative source");
  const id=doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name==="Prior"))!;
  const targetReceipt=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(id)?.get("source");
  const sourceReceipt=doc.moduleGeometryRuntime!.geometryInputTargetSourcesByRuntimeElementId.get(id)?.get("source");
  expect(doc.moduleGeometryRuntime!.directPublicLineSourceStageReceipts?.has(id)??false).toBe(false);
  expect(sourceReceipt).toEqual(targetReceipt);
  if(mode==="immutable"){
    expect(targetReceipt).toMatchObject({kind:"drawable",geometryType:"line",stagePath:["final"]});
    return;
  }
  expect(targetReceipt).toMatchObject({kind:"drawable"});
  // This is an explicit admission-boundary assertion, not acceptance of the
  // known residual source-use behavior in these unapproved lanes.
  expect(targetReceipt&&"kind" in targetReceipt&&targetReceipt.kind==="drawable"?targetReceipt.stagePath:undefined).toBeUndefined();
});

it.each(["calcOnly","definition","definitionMutation","conditional","generated","forwarded"] as const)(
  "#3485 S1 actual excluded occurrence scope %s remains unchanged",async mode=>{
  const provider=["nui 1","export module M(){","  line L=segment(start:(0,0),end:(10,0))","  export {L}","}",
    ...(mode==="forwarded"?["export module Wrap(){","  instance C=M()","  const Forward:line=C.L","  line Public=segment(start:(20,0),end:(30,0))",
      "  export {Public,L:Forward}","}"]:[])].join("\n");
  const ordinary=["instance I=lib::M()","line Prior=from(source:I.L)","move I.L(from:(0,0),to:(10,20))","line Later=from(source:I.L)"];
  const body=mode==="calcOnly"?["const instance I=lib::M()","line Prior=from(source:I.L)"]:
    mode==="forwarded"?["instance I=lib::Wrap()","line Prior=from(source:I.L)","move I.Public(from:(0,0),to:(10,20))"]:
    (mode==="definition"||mode==="definitionMutation")?["module Outer(){",...(mode==="definition"?ordinary.filter(line=>!line.startsWith("move ")):ordinary).map(line=>"  "+line),"}","instance Out=Outer()"]:
    [mode==="conditional"?"if (true) {":"for i in range(min:0,max:0,step:1) {",...ordinary.map(line=>"  "+line),"}"];
  const source=["nui 1",'import "./provider.nui" as lib',...body].join("\n"),root={kind:"root-current" as const,sourceRevision:47,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture3485-outer"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid,JSON.stringify(graph.diagnostics)).toBe(true);expect(context.valid,JSON.stringify(context.analysis.diagnostics)).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  if(mode==="definitionMutation"){
    expect(doc.diagnostics).toContainEqual(expect.objectContaining({severity:"error",code:"unresolved-transformation-target"}));
    expect(isLastGoodDslDocument(doc)).toBe(false);return;
  }
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual legal excluded scope");
  const prior=doc.moduleMaterialization!.executionStatements.find(entry=>entry.statement.name==="Prior")!;
  if(mode==="calcOnly"){
    const instance=doc.moduleMaterialization!.executionStatements.find(entry=>entry.statement.name==="I")!;
    expect(doc.moduleMaterialization!.calculationOnlyInstanceIds?.has(instance.runtimeElementId)).toBe(true);
  }else if(mode==="definition"||mode==="conditional"||mode==="generated")expect(prior.statement.enclosing).not.toBeNull();
  const sourceReceipt=doc.moduleGeometryRuntime!.geometryInputTargetSourcesByRuntimeElementId.get(prior.runtimeElementId)?.get("source");
  const target=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(prior.runtimeElementId)?.get("source");
  expect(doc.moduleGeometryRuntime!.directPublicLineSourceStageReceipts?.has(prior.runtimeElementId)??false).toBe(false);
  expect(sourceReceipt).toEqual(target);
  expect(target).toBeTruthy();
  // A new recipe prefix must not appear in the excluded receipt.
  if(target&&"kind" in target&&target.kind==="drawable")expect(target.stagePath??["final"]).toEqual(["final"]);
});

it.each(["nonsegmentCollision","noReadCollision","forwardInstance","forwardBody"] as const)(
  "#3485 S1 actual collision/forward boundary %s",async mode=>{
  const provider=["nui 1","export module M(){",
    ...(mode==="forwardBody"?["  line BeforeInternal=from(source:L)"]:[]),
    mode==="nonsegmentCollision"?"  line L=polar(start:(0,0),angle:0,length:10)":"  line L=segment(start:(0,0),end:(10,0))",
    ...(mode==="forwardBody"?[]:["  point Buffer=coordinate(x:1,y:2)"]),
    "  const k:number=1","  move L(from:(0,0),to:(5,6))","  export {L}","}"].join("\n");
  const body=mode==="forwardInstance"?["line Prior=from(source:I.L)","instance I=lib::M()","instance J=lib::M()"]:
    ["instance I=lib::M()","instance J=lib::M()",mode==="noReadCollision"?"point Filler=coordinate(x:3,y:4)":"line Prior=from(source:I.L)"];
  const source=["nui 1",'import "./provider.nui" as lib',...body,"move I.L(from:(0,0),to:(10,20))"].join("\n");
  const root={kind:"root-current" as const,sourceRevision:48,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture3485-boundary"),normalizedSource:provider}})}});
  const artifact=graph.nodes.get(root.documentId)!.artifact,context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph));
  expect(graph.valid,JSON.stringify(graph.diagnostics)).toBe(true);
  expect(context.valid,JSON.stringify(context.analysis.diagnostics)).toBe(true);
  const doc=compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:context});
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual boundary compilation");
  const recipes=doc.runtimeTransformationRecipes??[],caller=recipes.find(recipe=>recipe.runtimeInstancePath===undefined)!;
  const owner=caller.targets[0]!.ownerId,providerRecipe=recipes.find(recipe=>recipe.runtimeInstancePath?.length===1&&recipe.targets.some(target=>target.ownerId===owner))!;
  expect(providerRecipe.id).not.toBe(caller.id);expect(providerRecipe.stageName).toBe(caller.stageName);
  const aliases=doc.typedDependencyGraph!.transformationPlans.flatMap(plan=>plan.outputStages.filter(stage=>stage.stagePath[0]?.startsWith("$recipe-prefix:")));
  if(mode==="forwardBody"){
    const reads=doc.moduleMaterialization!.executionStatements.filter(entry=>entry.statement.name==="BeforeInternal");
    expect(reads).toHaveLength(2);
    for(const read of reads){
      const input=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(read.runtimeElementId)?.get("source");
      expect(input).toMatchObject({kind:"drawable",geometryType:"line"});
      expect(doc.moduleGeometryRuntime!.geometryInputTargetSourcesByRuntimeElementId.get(read.runtimeElementId)?.get("source")).toEqual(input);
      expect(input&&"kind" in input&&input.kind==="drawable"?input.stagePath:undefined).toEqual(["base"]);
    }
    return;
  }
  expect(aliases).toEqual([]);
  if(mode!=="noReadCollision"){
    const read=doc.moduleMaterialization!.executionStatements.find(entry=>entry.statement.name==="Prior")!;
    const input=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(read.runtimeElementId)?.get("source");
    expect(input).toMatchObject({kind:"drawable",geometryType:"line"});
    expect(input&&"kind" in input&&input.kind==="drawable"?input.stagePath:undefined).toBeUndefined();
  }
});

it.each([false,true].flatMap(imported=>["rootDynamic","providerDynamic","rotation","coupled","endpoint","named","nonsegment","providerTwo","angleExpr","scaleExpr","literalOverride","disabled","paramSegment","arithmeticTuple"].map(mode=>({imported,mode}))))(
  "#2203/#2215 S0-R actual admission receipt excluded ($imported $mode)",async({imported,mode})=>{
  const provider=["nui 1","export module M(k:number=5){",mode==="nonsegment"?"  line Rail=polar(start:(0,0),angle:0,length:10)":mode==="paramSegment"?"  line Rail=segment(start:(0,0),end:(k,0))":"  line Rail=segment(start:(0,0),end:(10,0))",
    ...(mode==="providerDynamic"?["  move Rail(from:(0,0),to:(k,6))"]:
      mode==="rotation"?["  move Rail(from:(0,0),to:(5,6),angleDeg:90)"]:
      mode==="providerTwo"?["  move Rail(from:(0,0),to:(5,6))","  move Rail(from:(0,0),to:(2,3))"]:[]),
    "  export {Rail}","}"];
  const mutation=mode==="rootDynamic"?["const Shift:number=10","move I.Rail(from:(0,0),to:(Shift,20))"]:
    mode==="coupled"?["move [I.Rail,J.Rail](from:(0,0),to:(10,20))"]:
    mode==="endpoint"?["extend I.Rail#end(to:(20,0))"]:
    mode==="named"?["move I.Rail as saved(from:(0,0),to:(10,20))"]:
    mode==="nonsegment"||mode==="paramSegment"?["move I.Rail(from:(0,0),to:(10,20))"]:
    mode==="angleExpr"?["move I.Rail(from:(0,0),to:(10,20),angleDeg:1-1)"]:
    mode==="scaleExpr"?["move I.Rail(from:(0,0),to:(10,20),scale:2-1)"]:
    mode==="literalOverride"?["move I.Rail(from:(0,0),to:(10,20),angleDeg:0)"]:
    mode==="disabled"?["move I.Rail(from:(0,0),to:(10,20),enabled:false)"]:
    mode==="arithmeticTuple"?["move I.Rail(from:(0,0),to:(5+5,20))"]:[];
  const tail=["instance I=lib::M()","instance J=lib::M()",...mutation,"line Read=from(source:I.Rail)"];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:55,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-receipt-negative"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):(mode==="named"||mode==="disabled")?compileDslDocument(source):fixtureFromSource(source,true).compiled!.doc;
  if(mode==="named"||mode==="disabled"){
    expect(doc.diagnostics).toContainEqual(expect.objectContaining({severity:"error",code:mode==="named"?"malformed-transformation-target":"retired-activity-transformation-enabled"}));
    expect(isLastGoodDslDocument(doc)).toBe(false);return;
  }
  if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing legal exclusion compile");
  const readIndex=doc.statements.findIndex(st=>st.name==="Read"),id=doc.statementMap!.elementIdByStatementIndex.get(readIndex)!;
  const receipt=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(id)?.get("source");
  expect(doc.moduleGeometryRuntime!.directPublicLineSourceStageReceipts?.has(id)??false).toBe(false);
  if(!receipt||!("kind" in receipt)||receipt.kind!=="drawable")throw Error("missing actual source target");
  const owner=receipt.elementId,recipes=doc.runtimeTransformationRecipes!.filter(recipe=>recipe.targets.some(t=>t.ownerId===owner));
  expect(recipes.length).toBeGreaterThan(0);
  const body=imported?graph!.nodes.get(dep)!.artifact.parsed.statements:doc.statements;
  const origins=doc.moduleMaterialization!.originByRuntimeElementId;
  const origin=origins.get(owner)!;expect(origin.kind).toBe("moduleBody");
  if(origin.kind!=="moduleBody")throw Error("missing source origin");
  const bodyStatement=body[origin.sourceStatementIndex];
  expect(bodyStatement).toMatchObject({kind:"element",name:"Rail"});
  const providerRecipes=recipes.filter(recipe=>recipe.runtimeInstancePath!==undefined),callerRecipes=recipes.filter(recipe=>recipe.runtimeInstancePath===undefined);
  const literalAuthored=recipes.every(recipe=>{
    const statement=(recipe.runtimeInstancePath===undefined?doc.statements:body)[recipe.sourceStatementIndex];
    return statement?.kind==="transformation"&&statement.construction==="move"&&statement.stageName===null&&statement.targets.length===1&&statement.attrs.length===2&&
      /^\([+-]?\d+,[+-]?\d+\)$/.test(statement.attrs.find(attr=>attr.key==="from")?.value??"")&&
      /^\([+-]?\d+,[+-]?\d+\)$/.test(statement.attrs.find(attr=>attr.key==="to")?.value??"");
  });
  const ordinary=recipes.every(recipe=>ordinaryDirectLineTranslationRecipe(recipe,owner));
  const directSegment=bodyStatement?.kind==="element"&&bodyStatement.type==="line"&&bodyStatement.construction==="segment";
  // This is an explicit test-only product admission witness, not a compiled
  // receipt. All facts come from the actual canonical compiler.
  const literalSegment=directSegment&&bodyStatement.attrs.every(attr=>/^\([+-]?\d+,[+-]?\d+\)$/.test(attr.value));
  expect(literalSegment&&literalAuthored&&ordinary&&providerRecipes.length<=1&&callerRecipes.length<=1).toBe(false);
  if(mode==="providerTwo")expect(providerRecipes).toHaveLength(2);
  if(mode==="nonsegment")expect(directSegment).toBe(false);
  if(mode==="providerDynamic"||mode==="rootDynamic")expect(literalAuthored).toBe(false);
  if(mode==="rotation"||mode==="coupled"||mode==="endpoint")expect(ordinary).toBe(false);
});

it.each([false,true].flatMap(imported=>[false,true].flatMap(providerMove=>[false,true].map(callerMove=>({imported,providerMove,callerMove})))))(
  "#2203/#2215 S0-L direct public line publication ($imported $providerMove $callerMove)",async({imported,providerMove,callerMove})=>{
  const provider=["nui 1","export module M(){","  line L=segment(start:(0,0),end:(10,0))",
    "  line BeforeInternal=from(source:L)","  const k:number=1",
    ...(providerMove?["  move L(from:(0,0),to:(5,6))"]:[]),"  line Internal=from(source:L)","  export {L}","}"];
  const tail=["instance I=lib::M()","instance J=lib::M()","line Prior=from(source:I.L)",
    ...(callerMove?["move I.L(from:(0,0),to:(10,20))"]:[]),
    "line Later=from(source:I.L)","line Other=from(source:J.L)","move Prior(from:(0,0),to:(100,50))"];
  const lines=imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M()","M()"))];
  const source=lines.join("\n"),root={kind:"root-current" as const,sourceRevision:49,normalizedSource:source,
    documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,
      savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-line"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,context=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(context!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,
    sourceRevision:root.sourceRevision,moduleRuntimeContext:context}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
  const sem=doc.moduleSemanticAnalysis!,mat=doc.moduleMaterialization!,rt=doc.moduleGeometryRuntime!,map=doc.statementMap!,
    recipes=doc.runtimeTransformationRecipes??[],typed=doc.typedDependencyGraph!;
  const sourceIndex=(name:string)=>doc.statements.findIndex(s=>s.name===name),sid=(name:string)=>map.statementIdByStatementIndex!.get(sourceIndex(name))!;
  const body=imported?graph!.nodes.get(dep)!.artifact.parsed.statements:doc.statements;
  const bodyIndex=body.findIndex(s=>s.name==="L"),bodyId=imported?graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(bodyIndex)!:map.statementIdByStatementIndex!.get(bodyIndex)!;
  const instance=(name:string)=>{
    const path=context?context.runtimePathForInstance([],sem.instancesByStatementId.get(sid(name))!):[sid(name)];
    const id=materializedRuntimeElementId("moduleInstance",path),owner=materializedRuntimeElementId("moduleBody",[...path,bodyId]);
    expect(mat.originByRuntimeElementId.get(id)).toMatchObject({kind:"moduleInstance",sourceStatementId:sid(name)});
    expect(mat.instanceBaseGeometrySnapshots.find(snapshot=>snapshot.instanceId===id)?.descendantIds).toContain(owner);
    expect(mat.originByRuntimeElementId.get(owner)).toMatchObject({kind:"moduleBody",sourceStatementId:bodyId});
    expect(rt.compiledLineExport!(path,"L")).toMatchObject({elementId:owner,exported:{kind:"geometry",name:"L",exportedStatementId:bodyId,sourceSlot:{shorthand:true}}});
    return {path,id,owner};
  };
  const I=instance("I"),J=instance("J"),samePath=(a:readonly string[]|undefined,b:readonly string[])=>!!a&&a.length===b.length&&a.every((v,i)=>v===b[i]);
  expect(I.owner).not.toBe(J.owner);expect(I.id).not.toBe(J.id);
  const geometry=(dx:number,dy:number)=>[dx,dy,dx+10,dy] as const;
  const x=providerMove?5:0,y=providerMove?6:0;
  const rows=[
    {name:"Prior",instance:I,instanceName:"I",dx:x,dy:y,destinationDx:100,destinationDy:50},
    {name:"Later",instance:I,instanceName:"I",dx:x+(callerMove?10:0),dy:y+(callerMove?20:0),destinationDx:0,destinationDy:0},
    {name:"Other",instance:J,instanceName:"J",dx:x,dy:y,destinationDx:0,destinationDy:0},
  ].map(row=>{
    const index=sourceIndex(row.name),id=map.elementIdByStatementIndex.get(index)!;
    const site=sem.rootGeometryReferencesByStatementId.get(sid(row.name))?.filter(s=>s.parameterKey==="source"&&!s.runtimeOnly);
    expect(site).toHaveLength(1);expect(site![0]!.reference.target).toMatchObject({kind:"deferredModuleExport",
      instanceStatementId:sid(row.instanceName),exportName:"L",expectedGeometryKind:"line",expectedInterfaceType:"line"});
    if(imported)expect(site![0]!.reference.target).toMatchObject({instanceIdentity:{documentId:root.documentId,localIdentity:sid(row.instanceName)},exportedIdentity:{documentId:dep,localIdentity:bodyId}});
    const statement=doc.statements[index]!,logical=doc.spans.logicalStatementByRangeFrom.get(statement.documentRange.from)!;
    const physical=physicalSpanForLogicalRange(doc.spans.sourceMap,logical,site![0]!.span);
    expect(physical?.segments).toHaveLength(1);
    const span=physical!.segments[0]!;
    expect(source.slice(span.from,span.to)).toBe(row.instanceName+".L");
    const textLine=lines.findIndex(line=>line.startsWith("line "+row.name+"=")),character=lines[textLine]!.indexOf(row.instanceName+".L")+row.instanceName.length+1;
    for(const offset of [0,1]){
      const caret={line:textLine,character:character+offset};
      const selected=(imported?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult:queryDslMaterializedGeometryOperandEvaluationResult)(doc,caret);
      const sourceMutated=providerMove||(callerMove&&row.instance===I);
      if(sourceMutated)expect(selected).toBeNull();
      else expect(selected).toMatchObject({elementId:id,source:{kind:"moduleDrawable",elementId:row.instance.owner,instanceId:row.instance.id,stagePath:["final"]}});
      expect(queryDslGraphMaterializedModulePointOperandEvaluationResult(doc,caret)).toBeNull();
    }
    const receipt=rt.geometryInputTargetsByRuntimeElementId.get(id)?.get("source"),sourceReceipt=rt.geometryInputTargetSourcesByRuntimeElementId.get(id)?.get("source");
    expect(receipt).toMatchObject({kind:"drawable",geometryType:"line",elementId:row.instance.owner});expect(sourceReceipt).toEqual(receipt);
    const related=recipes.filter(recipe=>recipe.targets.some(t=>t.ownerId===row.instance.owner&&t.stagePath.length===0&&t.occurrenceIndex===undefined));
    const provider=related.filter(recipe=>samePath(recipe.runtimeInstancePath,row.instance.path));
    const callers=related.filter(recipe=>recipe.runtimeInstancePath===undefined),preceding=callers.filter(recipe=>recipe.sourceStatementIndex<index).at(-1);
    const selected=callers.length?(preceding??provider.at(-1)):undefined;
    const stage=selected?(related.some(recipe=>recipe.id!==selected.id&&recipe.stageName===selected.stageName)?"$recipe-prefix:"+selected.id:selected.stageName!):
      callers.length?"base":"final";
    expect(receipt&&"kind" in receipt&&receipt.kind==="drawable"?receipt.stagePath??["final"]:null).toEqual([stage]);
    const expectedStage=transformationStageKey(row.instance.owner,undefined,[stage]),edges=typed.directByEndpointId.get("element:"+id)??[];
    expect(edges.filter(edge=>edge.kind==="geometry"&&edge.to.kind==="geometry-stage"&&edge.to.ownerId===row.instance.owner))
      .toEqual([expect.objectContaining({requiredness:"required",to:expect.objectContaining({id:expectedStage})})]);
    const finalEdges=typed.directByEndpointId.get("geometry-stage:"+transformationStageKey(row.instance.owner,undefined,["final"]))??[];
    expect(finalEdges.filter(edge=>edge.to.kind==="transformation-recipe").map(edge=>edge.to.id).sort()).toEqual(related.map(recipe=>"recipe:"+recipe.id).sort());
    if(!related.length)expect(finalEdges).toEqual([expect.objectContaining({kind:"geometry",requiredness:"required",to:expect.objectContaining({
      kind:"geometry-stage",ownerId:row.instance.owner,stagePath:["base"],id:transformationStageKey(row.instance.owner,undefined,["base"])})})]);
    if(selected&&stage.startsWith("$recipe-prefix:"))expect(typed.directByEndpointId.get("geometry-stage:"+expectedStage))
      .toEqual([expect.objectContaining({to:expect.objectContaining({kind:"transformation-recipe",id:"recipe:"+selected.id})})]);
    expect(edges.filter(edge=>edge.kind==="geometry"&&edge.to.kind==="module-occurrence"&&edge.to.id==="module-occurrence:"+row.instance.id))
      .toEqual([expect.objectContaining({requiredness:"required",moduleCompletion:"snapshot-reader"})]);
    const caret={line:textLine,character};
    const query=(candidate=doc)=>(imported?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult:queryDslMaterializedGeometryOperandEvaluationResult)(candidate,caret);
    const selectedTarget=query();
    if(selectedTarget&&"source" in selectedTarget){
      const otherOwner=row.instance===I?J.owner:I.owner;
      const sourceMap=rt.geometryInputTargetSourcesByRuntimeElementId;
      expect(query({...doc,moduleGeometryRuntime:{...rt,geometryInputTargetSourcesByRuntimeElementId:new Map(sourceMap).set(id,new Map(sourceMap.get(id)).set("source",
        {...sourceReceipt,kind:"drawable",geometryType:"line",elementId:otherOwner}))}})).toBeNull();
      const finalKey="geometry-stage:"+transformationStageKey(row.instance.owner,undefined,["final"]);
      const baseKey="geometry-stage:"+transformationStageKey(row.instance.owner,undefined,["base"]);
      const noEnumeration=<K,V>(original:ReadonlyMap<K,V>)=>new Proxy(original,{get(m,property){
        if(property==="get"||property==="has")return Reflect.get(m,property,m).bind(m);
        if(property==="size")return m.size;throw Error("unexpected global map scan");
      }});
      expect(query({...doc,runtimeTransformationRecipes:new Proxy(doc.runtimeTransformationRecipes??[],{get(){throw Error("unexpected global recipe census");}}),
        typedDependencyGraph:{...typed,directByEndpointId:noEnumeration(typed.directByEndpointId)}})).toEqual(selectedTarget);

      for(const graphKey of [finalKey,baseKey]){
        const cell=typed.directByEndpointId.get(graphKey)!;
        for(const replacement of [[],[cell[0]!,cell[0]!],[{...cell[0]!,requiredness:"conditional" as const}]]){
          expect(query({...doc,typedDependencyGraph:{...typed,directByEndpointId:new Map(typed.directByEndpointId).set(graphKey,replacement)}})).toBeNull();
        }
      }
    }
    return {...row,id,stage,receipt,selectedTarget:selectedTarget&&"source" in selectedTarget?selectedTarget:null};
  });
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}),wire=buildRustEvaluationInput(doc.document.elements,opts);
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  for(const row of rows)expect(wire.geometryInputTargets?.find(item=>item.elementId===row.id)?.parameters.find(p=>p.parameterKey==="source")?.target).toEqual(row.receipt);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);const r=evaluationPayloadToResult(payload);
      const observed=(v:ReturnType<typeof runtimeGeometryStagePublication>,id:string)=>{
        expect(v).toMatchObject({kind:"line",elementId:id,length:10,startAngleDeg:0,endAngleDeg:180});
        if(v?.kind!=="line")throw Error("missing line");return [v.start.x,v.start.y,v.end.x,v.end.y];
      };
      for(const row of rows){
        for(const id of [row.id,row.instance.owner,row.instance.id]){
          expect(r.evaluatedElementIds?.has(id)).toBe(true);expect(r.effectiveEnabledElementIds?.has(id)).toBe(true);expect(r.conditionInactiveElementIds?.has(id)).toBe(false);
        }
        expect(r.instanceBaseGeometry?.has(row.instance.id)).toBe(true);
        expect(observed(runtimeGeometryStagePublication(r,row.instance.owner,[row.stage]),row.instance.owner)).toEqual(geometry(row.dx,row.dy));
        expect(observed(runtimeGeometryStagePublication(r,row.instance.owner,["final"]),row.instance.owner)).toEqual(
          geometry(x+(callerMove&&row.instance===I?10:0),y+(callerMove&&row.instance===I?20:0)));
        expect(observed(runtimeGeometryStagePublication(r,row.id,["base"]),row.id)).toEqual(geometry(row.dx,row.dy));
        expect(observed(runtimeGeometryStagePublication(r,row.id,["final"]),row.id)).toEqual(geometry(row.dx+row.destinationDx,row.dy+row.destinationDy));
        if(row.selectedTarget){
          expect(materializedLinearOperandEvaluationResultRows(r,row.selectedTarget)?.map(item=>item.value)).toEqual([10,[row.dx,row.dy],[row.dx+10,row.dy],0,180]);
          const absent=new Map(r.instanceBaseGeometry);absent.delete(row.instance.id);
          expect(materializedLinearOperandEvaluationResultRows({...r,instanceBaseGeometry:absent},row.selectedTarget)).toBeNull();
          const sourceAbsent=new Map(r.computedGeometry);sourceAbsent.delete(row.instance.owner);
          expect(materializedLinearOperandEvaluationResultRows({...r,computedGeometry:sourceAbsent},row.selectedTarget)).toBeNull();
          const read=(candidate:typeof r)=>materializedLinearOperandEvaluationResultRows(candidate,row.selectedTarget!);
          for(const missing of [row.id,row.instance.owner,row.instance.id]){
            const evaluated=new Set(r.evaluatedElementIds);evaluated.delete(missing);expect(read({...r,evaluatedElementIds:evaluated})).toBeNull();
            const enabled=new Set(r.effectiveEnabledElementIds);enabled.delete(missing);expect(read({...r,effectiveEnabledElementIds:enabled})).toBeNull();
            const inactive=new Set(r.conditionInactiveElementIds).add(missing);expect(read({...r,conditionInactiveElementIds:inactive})).toBeNull();
          }
          const same=runtimeGeometryStagePublication(r,row.instance.owner,["final"])!;
          const wrongId=new Map(r.computedGeometry).set(row.instance.owner,{...same,elementId:row.instance===I?J.owner:I.owner});
          expect(read({...r,computedGeometry:wrongId})).toBeNull();
          const missingBase=new Map(r.preMutationGeometry);missingBase.delete(row.instance.owner);expect(read({...r,preMutationGeometry:missingBase})).toBeNull();
          const wrongBase=new Map(r.preMutationGeometry);wrongBase.delete(row.id);expect(read({...r,preMutationGeometry:wrongBase})).toBeNull();
          const final=r.computedGeometry.get(row.id);
          if(final?.kind!=="line")throw Error("missing current destination");
          for(const corrupted of [{...final,length:NaN},{...final,start:{...final.start,x:NaN}}])
            expect(read({...r,computedGeometry:new Map(r.computedGeometry).set(row.id,corrupted)})).toBeNull();
          expect(materializedLinearOperandEvaluationResultRows(r,{...row.selectedTarget,role:"argument"})).toBeNull();
          expect(read({...r,errors:[...r.errors,{elementId:row.instance.id,message:"failed instance"} as typeof r.errors[number]]})).toBeNull();

        }
      }
    }
    const limited={...opts,evaluationLimitIndex:0};
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,limited),await rust.evaluateInput(buildRustEvaluationInput(doc.document.elements,limited))]){
      const r=evaluationPayloadToResult(payload);
      for(const row of rows){expect(r.instanceBaseGeometry?.has(row.instance.id)).toBe(false);expect(r.computedGeometry.has(row.id)).toBe(false);}
    }
  }finally{await rust.dispose();}
});

it.each([false,true])("#2203/#2215 S0-L atomic broken direct line provider (saved=%s)",async imported=>{
  const provider=["nui 1","export module M(n:number){","  line L=segment(start:(0,0),end:(10,0))","  point Broken=coordinate(x:1/n,y:4)","  export {L}","}"];
  const tail=["instance Good=lib::M(n:1)","instance Bad=lib::M(n:0)","line GoodRead=from(source:Good.L)","line BadRead=from(source:Bad.L)"];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:50,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-failed"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
  const map=doc.statementMap!,sem=doc.moduleSemanticAnalysis!,mat=doc.moduleMaterialization!;
  const body=imported?graph!.nodes.get(dep)!.artifact.parsed.statements:doc.statements,bodyIndex=body.findIndex(st=>st.name==="L"),
    bodyId=imported?graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(bodyIndex)!:map.statementIdByStatementIndex!.get(bodyIndex)!;
  const rows=["Good","Bad"].map(name=>{
    const index=doc.statements.findIndex(st=>st.name===name),sid=map.statementIdByStatementIndex!.get(index)!;
    const path=ctx?ctx.runtimePathForInstance([],sem.instancesByStatementId.get(sid)!):[sid],instanceId=materializedRuntimeElementId("moduleInstance",path),
      owner=materializedRuntimeElementId("moduleBody",[...path,bodyId]),consumer=map.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name===name+"Read"))!;
    expect(mat.instanceBaseGeometrySnapshots.find(snapshot=>snapshot.instanceId===instanceId)?.descendantIds).toContain(owner);
    return {name,instanceId,owner,consumer};
  });
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}),wire=buildRustEvaluationInput(doc.document.elements,opts);
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors.length).toBeGreaterThan(0);const r=evaluationPayloadToResult(payload);
      const [good,bad]=rows;
      expect(r.instanceBaseGeometry?.has(good!.instanceId)).toBe(true);
      expect(r.computedGeometry.get(good!.owner)).toMatchObject({kind:"line",length:10});
      expect(r.computedGeometry.get(good!.consumer)).toMatchObject({kind:"line",length:10});
      expect(r.instanceBaseGeometry?.has(bad!.instanceId)).toBe(false);
      expect(r.computedGeometry.has(bad!.consumer)).toBe(false);
      expect(r.computedGeometry.has(bad!.owner)).toBe(false);expect(r.preMutationGeometry?.has(bad!.owner)).toBe(false);
      expect(r.evaluatedElementIds?.has(bad!.instanceId)).toBe(true);
    }
  }finally{await rust.dispose();}
});

it.each([false,true])("#2203/#2215 S0-L ordinary provider move versus excluded rotation carrier (saved=%s)",async imported=>{
  const signatures=[];
  for(const angle of [0,90]){
    const provider=["nui 1","export module M(){","  line L=segment(start:(0,0),end:(10,0))",
      "  move L(from:(0,0),to:(5,6),angleDeg:"+angle+")","  export {L}","}"];
    const tail=["instance I=lib::M()","line Read=from(source:I.L)"];
    const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
      [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
    const root={kind:"root-current" as const,sourceRevision:51,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
    const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-rotation"),normalizedSource:provider.join("\n")}})}}):undefined;
    const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
    if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
    const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):fixtureFromSource(source,true).compiled!.doc;
    expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
    const read=doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name==="Read"))!;
    const sourceTarget=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(read)?.get("source");
    if(!sourceTarget||!("kind" in sourceTarget)||sourceTarget.kind!=="drawable")throw Error("missing exact source");
    expect(sourceTarget.stagePath??["final"]).toEqual(["final"]);
    const owner=sourceTarget.elementId,key=transformationStageKey(owner,undefined,["final"]),edges=doc.typedDependencyGraph!.directByEndpointId.get("geometry-stage:"+key)!;
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({kind:"geometry",requiredness:"required",to:{kind:"transformation-recipe",name:"move",ownerId:owner}});
    const endpoint=edges[0]!.to;if(endpoint.kind!=="transformation-recipe")throw Error("missing actual recipe producer");
    const recipe=doc.runtimeTransformationRecipes!.find(item=>"recipe:"+item.id===endpoint.id)!;
    expect(recipe.operation).toMatchObject({kind:"move",angleDeg:angle,scale:1,mirrorX:false});
    expect(recipe.targets).toHaveLength(1);expect(recipe.targets[0]!.ownerId).toBe(owner);
    // Shape and source clock are genuine facts but the endpoint contains no
    // operation/recipe array index. Both legal provider-only routes look the
    // same through this bounded final-stage edge (IDs normalized for roots).
    signatures.push({edgeKeys:Object.keys(edges[0]!).sort(),endpointKeys:Object.keys(endpoint).sort(),name:endpoint.name,
      sourceIndex:endpoint.statementIndex,stage:sourceTarget.stagePath??["final"]});
    const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}),wire=buildRustEvaluationInput(doc.document.elements,opts);
    expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
    const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
    try{
      for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
        expect(payload.errors).toEqual([]);const r=evaluationPayloadToResult(payload);
        const line=runtimeGeometryStagePublication(r,read,["base"]);expect(line?.kind).toBe("line");if(line?.kind!=="line")throw Error("no actual line");
        expect(line.start.x).toBeCloseTo(5);expect(line.start.y).toBeCloseTo(6);
        expect(line.end.x).toBeCloseTo(angle===0?15:5);expect(line.end.y).toBeCloseTo(angle===0?6:16);
      }
    }finally{await rust.dispose();}
  }
  expect(signatures[0]).toEqual(signatures[1]);
});

it.each([false,true].flatMap(imported=>[false,true].map(named=>({imported,named}))))(
  "#2203/#2215 S0-L parameterized direct segment anchors ($imported $named)",async({imported,named})=>{
  const provider=["nui 1","export module M(n:number){",
    ...(named?["  point A=coordinate(x:0,y:0)","  point B=coordinate(x:n,y:4)","  line Rail=segment(start:A,end:B)"]:
      ["  line Rail=segment(start:(0,0),end:((n+2)-2, +(2*2)))"]),"  export {Rail}","}"];
  const tail=["instance I=lib::M(n:3)","instance J=lib::M(n:8)","line First=from(source:I.Rail)","line Second=from(source:J.Rail)","move First(from:(0,0),to:(20,30))"];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:52,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-param-line"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual compiler");
  const map=doc.statementMap!,sem=doc.moduleSemanticAnalysis!,runtime=doc.moduleGeometryRuntime!,typed=doc.typedDependencyGraph!;
  const body=imported?graph!.nodes.get(dep)!.artifact.parsed.statements:doc.statements,bodyIndex=body.findIndex(st=>st.name==="Rail"),
    bodyId=imported?graph!.nodes.get(dep)!.artifact.statementIdByStatementIndex.get(bodyIndex)!:map.statementIdByStatementIndex!.get(bodyIndex)!;
  const rows=[["I","First",3,20,30],["J","Second",8,0,0]].map(([name,consumerName,n,dx,dy])=>{
    const index=doc.statements.findIndex(st=>st.name===name),sid=map.statementIdByStatementIndex!.get(index)!;
    const path=ctx?ctx.runtimePathForInstance([],sem.instancesByStatementId.get(sid)!):[sid],instanceId=materializedRuntimeElementId("moduleInstance",path),
      owner=materializedRuntimeElementId("moduleBody",[...path,bodyId]),consumer=map.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name===consumerName))!;
    expect(runtime.compiledLineExport!(path,"Rail")).toMatchObject({elementId:owner,exported:{kind:"geometry",name:"Rail",exportedStatementId:bodyId,sourceSlot:{shorthand:true}}});
    const receipt=runtime.geometryInputTargetsByRuntimeElementId.get(consumer)?.get("source");
    expect(receipt).toMatchObject({kind:"drawable",geometryType:"line",elementId:owner});
    expect(runtime.geometryInputTargetSourcesByRuntimeElementId.get(consumer)?.get("source")).toEqual(receipt);
    expect(typed.directByEndpointId.get("geometry-stage:"+transformationStageKey(owner,undefined,["final"]))).toEqual([
      expect.objectContaining({kind:"geometry",requiredness:"required",to:expect.objectContaining({kind:"geometry-stage",ownerId:owner,stagePath:["base"]})})]);
    const row=source.split("\n").findIndex(line=>line.startsWith("line "+consumerName+"=")),char=source.split("\n")[row]!.indexOf(".Rail")+1;
    const query=imported?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult:queryDslMaterializedGeometryOperandEvaluationResult;
    for(const offset of [0,1,4])expect(query(doc,{line:row,character:char+offset})).toMatchObject({elementId:consumer,source:{kind:"moduleDrawable",elementId:owner,instanceId,stagePath:["final"]}});
    const selected=query(doc,{line:row,character:char});if(!selected||!("source" in selected))throw Error("missing selected line");
    return {instanceId,owner,consumer,n:Number(n),dx:Number(dx),dy:Number(dy),selected};
  });
  expect(rows[0]!.owner).not.toBe(rows[1]!.owner);
  const opts=buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}),wire=buildRustEvaluationInput(doc.document.elements,opts);
  expect(canUseRustEvaluationForElements(doc.document.elements,opts)).toBe(true);
  const binary=inject("rustStdioParityBinaryPath" as never) as unknown;if(typeof binary!=="string"||!isAbsolute(binary))throw Error("missing immutable Rust stdio");
  const rust=createRustStdioParityClient(process.cwd(),{prebuiltBinaryPath:binary});
  try{
    for(const payload of [evaluateElementsReferencePayload(doc.document.elements,opts),await rust.evaluateInput(wire)]){
      expect(payload.errors).toEqual([]);const r=evaluationPayloadToResult(payload);
      for(const row of rows){
        expect(r.instanceBaseGeometry?.has(row.instanceId)).toBe(true);
        for(const [id,stage,dx,dy] of [[row.owner,"base",0,0],[row.owner,"final",0,0],[row.consumer,"base",0,0],[row.consumer,"final",row.dx,row.dy]] as const){
          const line=runtimeGeometryStagePublication(r,id,[stage]);expect(line).toMatchObject({kind:"line",elementId:id,start:{x:dx,y:dy},end:{x:row.n+dx,y:4+dy}});
          if(line?.kind!=="line")throw Error("missing actual line");
          expect(line.length).toBeCloseTo(Math.hypot(row.n,4));const angle=Math.atan2(4,row.n)*180/Math.PI;
          expect(line.startAngleDeg).toBeCloseTo(angle);expect(line.endAngleDeg).toBeCloseTo(angle+180);
        }
        const displayed=materializedLinearOperandEvaluationResultRows(r,row.selected);
        expect(displayed?.map(v=>v.field)).toEqual(["length","start","end","startAngleDeg","endAngleDeg"]);
        expect(displayed?.[0]?.value).toBeCloseTo(Math.hypot(row.n,4));
        expect(displayed?.[1]?.value).toEqual([0,0]);expect(displayed?.[2]?.value).toEqual([row.n,4]);
        expect(displayed?.[3]?.value).toBeCloseTo(Math.atan2(4,row.n)*180/Math.PI);
        expect(displayed?.[4]?.value).toBeCloseTo(Math.atan2(4,row.n)*180/Math.PI+180);
      }
    }
  }finally{await rust.dispose();}
});

it.each([false,true].flatMap(imported=>["coupled","endpoint"].map(mode=>({imported,mode}))))(
  "#2203/#2215 S0-L root recipe exclusion ($imported $mode)",async({imported,mode})=>{
  const provider=["nui 1","export module M(){","  line Rail=segment(start:(0,0),end:(10,0))","  export {Rail}","}"];
  const tail=["instance I=lib::M()","instance J=lib::M()",mode==="coupled"?
    "move [I.Rail,J.Rail](from:(0,0),to:(10,20))":"extend J.Rail#end(to:(20,0))","line Read=from(source:J.Rail)"];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:53,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-recipe-exclude"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual legal exclusion");
  const id=doc.statementMap!.elementIdByStatementIndex.get(doc.statements.findIndex(st=>st.name==="Read"))!;
  const target=doc.moduleGeometryRuntime!.geometryInputTargetsByRuntimeElementId.get(id)?.get("source");
  if(!target||!("kind" in target)||target.kind!=="drawable")throw Error("missing actual exported source");
  const owner=target.elementId,graphReceipt=doc.typedDependencyGraph!.directByEndpointId.get("geometry-stage:"+transformationStageKey(owner,undefined,["final"]))!;
  const recipe=doc.runtimeTransformationRecipes!.find(recipe=>recipe.targets.some(t=>t.ownerId===owner))!;
  expect(recipe.targets.find(t=>t.ownerId===owner)?.stagePath).toEqual([]);
  if(mode==="coupled"){expect(recipe.targets).toHaveLength(2);expect(recipe.targets[0]!.ownerId).not.toBe(owner);}
  else expect(recipe.targets.find(t=>t.ownerId===owner)?.endpointKey).toBe("end");
  expect(graphReceipt).toContainEqual(expect.objectContaining({kind:"geometry",requiredness:"required",
    to:expect.objectContaining({kind:"transformation-recipe",id:"recipe:"+recipe.id,ownerId:recipe.targets[0]!.ownerId})}));
  const row=source.split("\n").findIndex(line=>line.startsWith("line Read=")),character=source.split("\n")[row]!.indexOf(".Rail")+1;
  expect((imported?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult:queryDslMaterializedGeometryOperandEvaluationResult)(doc,{line:row,character})).toBeNull();
});

it.each([false,true].flatMap(imported=>["polar","derived","immutable","offsetAnchor","renamed","namespace","calcOnly","forward","numericBuiltin","nestedNumericBuiltin"].map(mode=>({imported,mode}))))(
  "#2203/#2215 S1-L actual excluded direct member ($imported $mode)",async({imported,mode})=>{
  const body=mode==="polar"?["  line Rail=polar(start:(0,0),angle:0,length:10)"]:
    mode==="derived"?["  line Base=segment(start:(0,0),end:(5,0))","  line Rail=segment(start:Base#start,end:(10,0))"]:
    mode==="immutable"?["  const A:point=coordinate(x:0,y:0)","  line Rail=segment(start:A,end:(10,0))"]:
    mode==="offsetAnchor"?["  point Base=coordinate(x:0,y:0)","  point A=offset(from:Base,dx:1,dy:2)","  line Rail=segment(start:A,end:(10,0))"]:
    mode==="renamed"?["  line Orig=segment(start:(0,0),end:(10,0))"]:
    mode==="numericBuiltin"?["  line Rail=segment(start:(0,0),end:(abs(n),4))"]:
    mode==="nestedNumericBuiltin"?["  line Rail=segment(start:(0,0),end:(1+abs(n),4))"]:["  line Rail=segment(start:(0,0),end:(10,0))"];
  const builtin=mode==="numericBuiltin"||mode==="nestedNumericBuiltin";
  const provider=["nui 1",builtin?"export module M(n:number){":"export module M(){",...body,mode==="renamed"?"  export {Rail:Orig}":"  export {Rail}","}"];
  const instance=mode==="calcOnly"?"const instance I=lib::M()":builtin?"instance I=lib::M(n:3)":"instance I=lib::M()",read="line Read=from(source:I.Rail)";
  const tail=mode==="namespace"?[instance,"namespace N {","  "+read,"}"]:mode==="forward"?[read,instance]:[instance,read];
  const source=(imported?["nui 1",'import "./provider.nui" as lib',...tail]:
    [...provider.map(line=>line.replace("export module","module")),...tail.map(line=>line.replace("lib::M","M"))]).join("\n");
  const root={kind:"root-current" as const,sourceRevision:54,normalizedSource:source,documentId:documentIdFromHost("file:///proof/root.nui")},dep=documentIdFromHost("file:///proof/provider.nui");
  const graph=imported?await buildMultiDocumentImportGraph({root,declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",documentId:dep,savedSourceFingerprint:savedSourceFingerprintFromHost("fixture2203-2215-excluded"),normalizedSource:provider.join("\n")}})}}):undefined;
  const artifact=graph?.nodes.get(root.documentId)?.artifact,ctx=graph?createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)):undefined;
  if(graph){expect(graph.valid).toBe(true);expect(ctx!.valid).toBe(true);}
  const doc=artifact?compileDslDocument(source,{preparsed:artifact.parsed,assignedStatementIds:artifact.statementIdByStatementIndex,sourceRevision:root.sourceRevision,moduleRuntimeContext:ctx}):fixtureFromSource(source,true).compiled!.doc;
  expect(doc.diagnostics.filter(d=>d.severity==="error")).toEqual([]);if(!isLastGoodDslDocument(doc))throw Error("missing actual legal excluded source");
  const row=source.split("\n").findIndex(line=>line.includes(read)),char=source.split("\n")[row]!.indexOf(".Rail")+1;
  expect((imported?queryDslGraphMaterializedModuleGeometryOperandEvaluationResult:queryDslMaterializedGeometryOperandEvaluationResult)(doc,{line:row,character:char})).toBeNull();
});

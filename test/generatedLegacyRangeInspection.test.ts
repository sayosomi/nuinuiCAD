import { expect, inject, it, vi } from "vitest";
import { queryDslGeneratedLegacyRangeTarget, prepareSelectedGeneratedLegacyCoordinateExcerpt } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { generatedLegacyRangeSelectorFor, type GeneratedLegacyRangeInspection } from "../src/geometry/generatedLegacyRangeInspection";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

it.each(["generic", "ordered"] as const)("#2152 retires the selected generated template after %s completion", (executionMode) => {
  for (const lateFailure of [false, true]) {
    const p = "  point P = coordinate(x: offset + i + 4, y: offset + i)";
    const same = "  point Same = coordinate(x: offset + i + 4, y: offset + i)";
    const ordered = executionMode === "ordered";
    const ordering = ordered ? ["for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
      "  next unrelated = unrelated + 1", "}"] : [];
    const source = ["nui 1", "const offset: number = -12", ...ordering,
      "for i in range(min: 0, max: 1, step: 1) {", ...(ordered ? ["  const localWitness: number = i"] : []), p, same,
      ...(lateFailure ? ["  point Broken = coordinate(x: 1 / 0, y: 0)"] : []), "}"].join("\n");
    const fixture = fixtureFromSource(source, true);
    const doc = fixture.compiled!.doc;
    const options = optionsFor(fixture);
    expect(!!options.bindingVersions?.requiresExecutionOrdering).toBe(ordered);
    for (const [line, character, snippet, expectedValues] of [
      [3, p.indexOf("+"), "offset + i", [-12, -11]],
      [4, same.indexOf("+"), "offset + i", [-12, -11]],
      [3, p.indexOf("offset"), "offset", [-12, -12]],
      [4, same.indexOf("+ i") + 2, "i", [0, 1]]
    ] as const) {
      const target = queryDslGeneratedLegacyRangeTarget(doc, { line: line + ordering.length + Number(ordered), character })!;
      expect(target.executionMode).toBe(executionMode);
      expect(target.source.key).toBe("x");
      const selector = generatedLegacyRangeSelectorFor(doc, target)!;
      const input = buildRustEvaluationInput(fixture.elements, { ...options, generatedLegacyRangeSelector: selector });
      expect(input.inspectionSelector).toEqual({ mode: "generatedLegacyRange", selector });
      expect(!!input.bindingVersions).toBe(ordered);
      expect(generatedLegacyRangeSelectorFor(doc, { ...target, executionMode: ordered ? "generic" : "ordered" })).toBeUndefined();
      expect(buildRustEvaluationInput(fixture.elements, { ...options, generatedLegacyRangeSelector: {
        ...selector, executionMode: ordered ? "generic" : "ordered"
      } }).inspectionSelector).toBeUndefined();
      expect(options.numericBindingEntries?.find(entry => entry.elementId === target.source.elementId && entry.parameterKey === "x"))
        .toMatchObject({ references: expect.any(Array) });
      expect(options.numericBindingEntries?.find(entry => entry.elementId === target.source.elementId && entry.parameterKey === "x")?.typedExpression).toBeUndefined();
      const results: Parameters<GeneratedLegacyRangeInspection["complete"]>[0][] = [];
      const evaluated = evaluateElementsReferencePayload(fixture.elements, {
        ...options, generatedLegacyRangeInspection: { target, complete: result => results.push(result) }
      });
      expect(evaluated).toEqual(evaluateElementsReferencePayload(fixture.elements, options));
      expect(results).toHaveLength(1);
      expect(results[0]!.target).toEqual(target);
      if (lateFailure) expect(results[0]!.rows).toEqual([]);
      else {
        const map = doc.spans.sourceMap;
        expect(results[0]!.rows.map(({ ordinal, binder, coordinate, value, generatedElementId, span }) => ({
          ordinal, binder, coordinate, value,
          actual: evaluated.forGroupGeneratedRows?.find(row => row.generatedElementId === generatedElementId)?.templateElementId,
          excerpt: prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, {
            sourceRevision: map.sourceRevision, normalizedSource: map.source
          }, target.source)?.(span)?.expression
        }))).toEqual([
          { ordinal: 0, binder: 0, coordinate: -8, value: expectedValues[0], actual: target.source.elementId, excerpt: snippet },
          { ordinal: 1, binder: 1, coordinate: -7, value: expectedValues[1], actual: target.source.elementId, excerpt: snippet }
        ]);
      }
    }
  }
});

it("#2152 refuses wrapped and carry range sites, and a mismatched terminal identity", () => {
  const p = "  point P = coordinate(x: offset + i + 4, y: 0)";
  const header = "for i in range(min: 0, max: 1, step: 1) {";
  const prefix = ["nui 1", "const offset: number = -12"];
  for (const lines of [
    [header, "  namespace Wrapped {", p.replace(/^ {2}/, "    "), "  }", "}"],
    ["for i in range(min: 0, max: 1, step: 1) carry n: number = 0 {", "  next n = n + 1", p, "}"]
  ]) {
    const sourceLines = [...prefix, ...lines];
    const fixture = fixtureFromSource(sourceLines.join("\n"), true);
    const line = sourceLines.findIndex(row => row.includes("point P"));
    expect(queryDslGeneratedLegacyRangeTarget(fixture.compiled!.doc, {
      line, character: sourceLines[line]!.indexOf("+")
    })).toBeNull();
  }
  const globallyOrdered = fixtureFromSource([...prefix,
    "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
    "  next unrelated = unrelated + 1", "}", header, p, "}"
  ].join("\n"), true);
  expect(optionsFor(globallyOrdered).bindingVersions?.requiresExecutionOrdering).toBe(true);
  expect(queryDslGeneratedLegacyRangeTarget(globallyOrdered.compiled!.doc, {
    line: 6, character: p.indexOf("+")
  })).toBeNull();
  const fixture = fixtureFromSource([...prefix, header, p, "}"].join("\n"), true);
  const target = queryDslGeneratedLegacyRangeTarget(fixture.compiled!.doc, { line: 3, character: p.indexOf("+") })!;
  const opts = optionsFor(fixture);
  const baseline = evaluateElementsReferencePayload(fixture.elements, opts);
  for (const altered of [
    { ...target, scopeId: "for:some-other-owner" },
    { ...target, templateStatementId: "different-template" },
    { ...target, source: { ...target.source, sourceRevision: target.source.sourceRevision + 1 } }
  ]) {
    expect(evaluateElementsReferencePayload(fixture.elements, {
      ...opts, generatedLegacyRangeInspection: { target: altered, complete: () => { throw Error("unexpected result"); } }
    })).toEqual(baseline);
  }
});

it.each(["generic", "ordered"] as const)("#2152 generated arithmetic in %s matches actual Rust", async executionMode => {
  const binary = inject("rustStdioParityBinaryPath" as never) as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const ordered = executionMode === "ordered";
    const prefix = ["nui 1", "const offset: number = -12", ...(ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {", "  next unrelated = unrelated + 1", "}"
    ] : []), "for i in range(min: 0, max: 1, step: 1) {", ...(ordered ? ["  const localWitness: number = i"] : [])];
    for (const [expression, token, excerpt, expected] of [
      ["offset * i + 4", "*", "offset * i", [0, -12]],
      ["offset / (i+1)", "/", "offset / (i+1)", [-12, -6]],
      ["offset + -i", "-i", "-i", [0, -1]],
      ["offset + -i", "offset", "offset", [-12, -12]]
    ] as const) {
      const row = `  point P = coordinate(x: ${expression}, y: 0)`;
      const fixture = fixtureFromSource([...prefix, row, "}"].join("\n"), true);
      const doc = fixture.compiled!.doc;
      const target = queryDslGeneratedLegacyRangeTarget(doc, { line: prefix.length, character: row.indexOf(token) })!;
      expect(target).not.toBeNull();
      const selector = generatedLegacyRangeSelectorFor(doc, target)!;
      const opts = optionsFor(fixture);
      const rows: Parameters<GeneratedLegacyRangeInspection["complete"]>[0]["rows"][number][] = [];
      evaluateElementsReferencePayload(fixture.elements, { ...opts, generatedLegacyRangeInspection: {
        target, complete: result => rows.push(...result.rows)
      } });
      const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...opts, generatedLegacyRangeSelector: selector }));
      expect(native.errors).toEqual([]);
      const { generatedLegacyRangeInspectionResult, ...nativeNormal } = native;
      expect(nativeNormal).toEqual(await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts)));
      const nativeRows = generatedLegacyRangeInspectionResult?.rows;
      const values = (items: readonly { value: number }[] | undefined) => items?.map(item => item.value === 0 ? 0 : item.value);
      expect.soft(values(rows), `TS ${expression}: ${token}`).toEqual(expected);
      expect.soft(values(nativeRows), `Rust ${expression}: ${token}`).toEqual(expected);
      const map = doc.spans.sourceMap;
      const read = prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, {
        sourceRevision: map.sourceRevision, normalizedSource: map.source
      }, target.source);
      expect.soft(rows.map(item => read?.(item.span)?.expression)).toEqual([excerpt, excerpt]);
      expect.soft(nativeRows?.map(item => read?.(item.span)?.expression)).toEqual([excerpt, excerpt]);
    }
    const row = "  point P = coordinate(x: offset * i + 4, y: 0)";
    const failed = fixtureFromSource([...prefix, row, "  point Broken = coordinate(x: 1 / 0, y: 0)", "}"].join("\n"), true);
    const failedDoc = failed.compiled!.doc;
    const target = queryDslGeneratedLegacyRangeTarget(failedDoc, { line: prefix.length, character: row.indexOf("*") })!;
    const opts = optionsFor(failed);
    const selector = generatedLegacyRangeSelectorFor(failedDoc, target)!;
    const { generatedLegacyRangeInspectionResult, ...failedPayload } =
      await rust.evaluateInput(buildRustEvaluationInput(failed.elements, { ...opts, generatedLegacyRangeSelector: selector }));
    expect(failedPayload.errors.length).toBeGreaterThan(0);
    expect(generatedLegacyRangeInspectionResult?.rows).toEqual([]);
    expect(failedPayload).toEqual(await rust.evaluateInput(buildRustEvaluationInput(failed.elements, opts)));
  } finally { await rust.dispose(); }
});

it.each(["generic", "ordered"] as const)("#2152 selects the actual binder when normalized geometry IDs contain i (%s)", async executionMode => {
  const ordered = executionMode === "ordered";
  const prefix = ["nui 1", "// 縫い代🧵", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 0, y: 3)",
    "const offset: number = -12", ...(ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {", "  next unrelated = unrelated + 1", "}"
    ] : []), "for i in range(min: 0, max: 1, step: 1) {", ...(ordered ? ["  const localWitness: number = i"] : [])];
  const row = "  point P = coordinate(x: distance(A, B) + offset + i, y: i - offset)";
  const clock = vi.spyOn(Date, "now").mockReturnValue(parseInt("mxsikdti", 36));
  let fixture: ReturnType<typeof fixtureFromSource>;
  try { fixture = fixtureFromSource([...prefix, row, "}"].join("\r\n"), true); } finally { clock.mockRestore(); }
  const doc = fixture.compiled!.doc;
  const opts = optionsFor(fixture);
  const template = fixture.elements.find(element => element.name === "P")!;
  const x = opts.numericBindingEntries?.find(entry => entry.elementId === template.id && entry.parameterKey === "x");
  expect(x?.typedExpression).toBeUndefined();
  expect(x?.expression).toContain("freePoint-mxsikdti-");
  expect(x?.references.map(reference => reference.name)).toEqual(["offset", "i"]);
  expect(x?.references[1]?.expressionStart).toBe(x!.expression.length - 1);
  const binary = inject("rustStdioParityBinaryPath" as never) as string;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const baseline = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, opts));
    expect(baseline.errors).toEqual([]);
    for (const [character, excerpt, expected] of [
      [row.indexOf("+ i"), "distance(A, B) + offset + i", [-9, -8]],
      [row.indexOf("+ i") + 2, "i", [0, 1]]
    ] as const) {
      const target = queryDslGeneratedLegacyRangeTarget(doc, { line: prefix.length, character })!;
      expect(target.executionMode).toBe(executionMode);
      const selector = generatedLegacyRangeSelectorFor(doc, target)!;
      const rows: Parameters<GeneratedLegacyRangeInspection["complete"]>[0]["rows"][number][] = [];
      evaluateElementsReferencePayload(fixture.elements, { ...opts, generatedLegacyRangeInspection: {
        target, complete: result => rows.push(...result.rows)
      } });
      const native = await rust.evaluateInput(buildRustEvaluationInput(fixture.elements, { ...opts, generatedLegacyRangeSelector: selector }));
      const { generatedLegacyRangeInspectionResult: observed, ...ordinary } = native;
      expect(ordinary).toEqual(baseline);
      const map = doc.spans.sourceMap;
      const read = prepareSelectedGeneratedLegacyCoordinateExcerpt(doc, {
        sourceRevision: map.sourceRevision, normalizedSource: map.source
      }, target.source)!;
      for (const captured of [rows, observed?.rows]) {
        expect(captured?.map(item => item.value)).toEqual(expected);
        expect(captured?.map(item => read(item.span)?.expression)).toEqual([excerpt, excerpt]);
      }
    }
  } finally { await rust.dispose(); }
});

it("#2152 refuses duplicate generated authority without modifying ordinary native indexing", async () => {
  const row = "  point P = coordinate(x: offset + i + 4, y: 0)";
  const fixture = fixtureFromSource([
    "nui 1", "const offset: number = -12", "for i in range(min: 0, max: 1, step: 1) {", row, "}"
  ].join("\n"), true);
  const doc = fixture.compiled!.doc;
  const target = queryDslGeneratedLegacyRangeTarget(doc, { line: 3, character: row.indexOf("+") })!;
  const selector = generatedLegacyRangeSelectorFor(doc, target)!;
  const opts = optionsFor(fixture);
  const native = createRustStdioParityClient(process.cwd(), {
    prebuiltBinaryPath: inject("rustStdioParityBinaryPath" as never) as string
  });
  try {
    const input = buildRustEvaluationInput(fixture.elements, opts);
    const template = input.elements.find(element => element.id === selector.templateElementId)!;
    const index = input.sourceStatementIndices!.find(entry => entry.elementId === selector.ownerElementId)!;
    const valid = await native.evaluateInput({ ...input, inspectionSelector: { mode: "generatedLegacyRange", selector } });
    expect(valid.generatedLegacyRangeInspectionResult?.rows).toHaveLength(2);
    for (const malformed of [
      { ...input, elements: [...input.elements, template] },
      { ...input, sourceStatementIndices: [...input.sourceStatementIndices!, index] }
    ]) {
      const result = await native.evaluateInput({ ...malformed, inspectionSelector: { mode: "generatedLegacyRange", selector } });
      expect(result).not.toHaveProperty("generatedLegacyRangeInspectionResult");
      expect(result).toEqual(await native.evaluateInput(malformed));
    }
  } finally { await native.dispose(); }
});

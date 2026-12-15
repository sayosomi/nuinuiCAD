import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { compileDslDocument, createModuleRuntimeContext, geometryValueOccurrenceKey, moduleGeometryInterfaceTypeOfElement, physicalSpanForLogicalRange, queryDslDefinition, readDslEvaluationResult, tokenizeScalarExpression, transformationPrefixName, transformationStageKey } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { queryDslDirectConstructionEvaluationResult, queryDslDrawableNumericLiteralEvaluationResult, queryDslDrawableNumericEvaluationResult, queryDslDrawableEvaluationResult, queryDslEvaluationResult, queryDslLoopEvaluationResult, queryDslPointEvaluationResult, queryDslLocalImmutablePointEvaluationResult, queryDslMaterializedGeometryOperandEvaluationResult, readDslDrawableNumericLiteralInspectionRows, readDslLoopEvaluationResult, readDslScalarInspectionRows, type ScalarInspectionSelector, type ScalarInspectionResult } from "@nuinuicad/nui-language";
import { evaluateElements } from "../src/geometry/evaluate";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput } from "../src/geometry/rustEvaluationInput";
import { computedReferencePathValue } from "../src/geometry/numericExpressionsRuntime";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { directConstructionEvaluationResultRows, drawableEvaluationResultRows, immutablePointEvaluationResultRows, materializedLinearOperandEvaluationResultRows, pointEvaluationResultRows } from "../src/geometry/geometryEvaluationResultPresentation";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";

describe("#2167 explicit scalar inspection through a real saved Module graph", () => {
  it.each([false, true])("reads root and group const values from both actual producers (ordered=%s)", async ordered => {
    const lines = [
      "nui 1", 'import "./parts.nui" as lib',
      ...(ordered ? ["for i in range(min: 0, max: 0, step: 1) carry count: number = 0 {",
        "  next count = count + 1", "}"] : []),
      "const Width: number = 7 + 5", "const Flag: boolean = false", 'const Text: string = "cotton"',
      "group Details {", "  const Depth: number = Width + 1", "}",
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
  ["hidden", "line Edge = segment(start: A, end: B, visible: false)", "Edge#length", 5],
  ["disabled", "line Edge = segment(start: A, end: B, enabled: false)", "Edge#length", null],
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
    "group G {",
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
    "group G {",
    "  point P = coordinate(x: n + 3, y: n * 4)",
    "  point Q = coordinate(x: n + 3, y: n + 3)",
    "  point Opaque = coordinate(x: abs(a - 125), y: n - 2, visible: false)",
    "  point Disabled = coordinate(x: n + 3, y: 0, enabled: false)",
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
  const point = `  point P = coordinate(x: ${x}, y: ${y}, visible: false)`;
  const lines = [
    "nui 1",
    ...(mode === "ordered" ? ["for i in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "group G {", point, `  point Q = coordinate(x: ${x}, y: ${y})`,
    "  point Disabled = coordinate(x: 7, y: 9, enabled: false)", "}"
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
    "group G {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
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
      "  next total = total + 1", "}"] : []), "group G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 3, y: 4)",
    "  point U = coordinate(x: 0, y: 1)", "  line AB = segment(start: A, end: B)",
    "  point C = coordinate(x: offset + AB#length, y: B#x + B#y)",
    "  point K = coordinate(x: offset + distance(A, B), y: distance(AB#start, B))",
    "  point P = polar(from: A, angle: angle(A, U), distance: AB#length)",
    '  text L = label(text: "probe", anchor: A, size: AB#length)',
    "  point Disabled = coordinate(x: 3, y: 4, enabled: false)",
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
      "group G {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 10, y: 0)",
      "  point P = polar(from: A, angle: 90, distance: 5)", "  point Q = between(start: A, end: B, ratio: 0.5)",
      "  point R = between(start: A, end: B, distance: 5)",
      '  text L = label(text: "probe", anchor: A, size: 6, angleDeg: -30)',
      "  point D = between(start: A, end: A, distance: 5)",
      '  text Bad = label(text: "probe", anchor: A, size: 0, angleDeg: -30)',
      "  point Off = polar(from: A, angle: 90, distance: 5, enabled: false)", "}"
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
    "group G {",
    "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 100, y: 40)",
    "  point Ratio = between(start: A, end: B, ratio: 0.25)",
    "  point Same = coordinate(x: 25, y: 10)",
    "  point Polar = polar(from: A, angle: 0, distance: 10)",
    "  point Hidden = coordinate(x: -2.5, y: 0, visible: false)",
    "  point Disabled = coordinate(x: 8, y: 9, enabled: false)",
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
      expect(result.effectiveVisibleElementIds?.has(id("Hidden"))).toBe(false);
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
      `instance Second(visible: false) = ${ctor}(val: 20)`,
      `const Number: number = ${first("answer")} + ${second}`,
      `const Active: boolean = ${first("active")}`, `const Label: string = ${first("label")}`,
      `instance Default = ${ctor}()`, `instance Shorthand = ${ctor}(val)`, `instance Zero = ${ctor}(val: 0)`,
      `instance Off(enabled: false) = ${ctor}(val: 54)`,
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
        expect(payload.effectiveVisibleElementIds).not.toContain(instanceId("Second"));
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
      "instance Only(visible: false) = Outer()",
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
    { call: "instance Only(enabled: false) = M(value: 10)", body: [], limit: undefined },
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
      if (call.includes("enabled: false") && !target) {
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
      "  next total = total + 1", "}", "group Scope {", "  " + declaration, "}"] : [declaration])];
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

describe("#2188 canonical final drawable publications in TypeScript and Rust", () => {
  it("reads all eight concrete non-point kinds by the authored selection identity with no selector", async () => {
    const source = [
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
    const fixtures = [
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
  const authored = [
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
      "group Details {", "  point Twin = from(source: Q, visible: false)",
      "  point Disabled = from(source: Q, enabled: false)", "}"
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
    const disabled = queried("Disabled").elementId;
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
        expect(result.effectiveVisibleElementIds?.has(twin)).toBe(false);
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

  it("keeps source stages, separate destination transformations, and no-value statuses distinct", async () => {
    const lines = ["nui 1", "const Zero: number = 0",
      "line Seed = segment(start: (0,0), end: (10,0))",
      "const Original: line = Seed", "move Seed(from: (0,0), to: (10,0))",
      "const Shifted: line = Seed", "line FinalLine = from(source: Shifted)",
      "path FinalPath = from(source: Shifted, visible: false)",
      "move FinalLine(from: (0,0), to: (20,0))", "move FinalPath(from: (0,0), to: (20,0))",
      "reverse Seed()", "line Twin = from(source: Shifted)", "move Twin(from: (0,0), to: (20,0))",
      "path Earlier = from(source: Original)", "path Disabled = from(source: Original, enabled: false)",
      "group Off(enabled: false) {", "  line DisabledInGroup = from(source: Original)", "}",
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
    const rejected = ["Disabled", "DisabledInGroup", "FailedLine", "FailedPath"].map(query);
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
        expect(result.effectiveVisibleElementIds?.has(b.elementId)).toBe(false);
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
        for (const [i, target] of rejected.entries()) {
          expect(result.computedGeometry.has(target.elementId)).toBe(false);
          expect(drawableEvaluationResultRows(result, target.elementId, target.allowedKinds)).toBeNull();
          if (i >= 2) expect(result.errors.some(error => error.elementId === target.elementId)).toBe(true);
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
      "point Other = from(source: Q, visible: false)",
      "point Disabled = from(source: P, enabled: false)",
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
        expect(result.effectiveVisibleElementIds?.has(other)).toBe(false);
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
      "path ArcPath = from(source: SeedArc)", "line Hidden = from(source: Edge, visible: false)",
      "line Disabled = from(source: Edge, enabled: false)"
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
        expect(result.effectiveVisibleElementIds?.has(id("Hidden"))).toBe(false);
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
        expect(resultRows(result, targetFor(13, "source"))).toBeNull();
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
    const lines = ["nui 1", ...(grouped ? ["group G {", ...contents.map(text => "  " + text), "}"] : contents)];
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
  const lines = ["nui 1", ...(grouped ? ["group G {", ...body.map(text => "  " + text), "}"] : body)];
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
    ["Hidden", "point Hidden = coordinate(x: 3, y: 4, visible: false)"],
    ["Failed", "point Failed = coordinate(x: 1 / Zero, y: 8)"],
    ["Healthy", "point Healthy = coordinate(x: 11, y: 12)"]
  ] as const;
  const body = declarations.map(([, declaration]) => declaration);
  const lines = ["nui 1", "const Zero: number = 0",
    ...(grouped ? ["group G {", ...body.map(row => "  " + row), "}"] : body)];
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
        expect(evaluated.effectiveVisibleElementIds?.has(hidden!.elementId)).toBe(false);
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

describe("#2417 authored reference names", () => {
  it.each([
    {
      scenario: "static name without a dependency on the drawable being evaluated",
      lines: [
        "const Waist: number = 10",
        'text Tag = label(text: nameOf(Tag) + "/" + nameOf(Waist) + "/" + nameOf(Future), anchor: (3, 4), size: 2)',
        "point Future = coordinate(x: 0, y: 0, enabled: false)"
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
        "group Outer {",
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
        "  point Guide = coordinate(x: 0, y: 0, enabled: false)",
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
        "group Outer {",
        "  const Width: number = 10",
        "  group Inner {",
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
  ])("renders $scenario through actual TypeScript and Rust", async ({ lines, expected }) => {
    const source = ["nui 1", ...lines].join("\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled!.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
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
        expect(evaluated.computedGeometry.get(text.id)).toMatchObject({ kind: "text", elementId: text.id, text: expected });
      }
    } finally { await rust.dispose(); }
  }, 60_000);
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
    "  point Guide = coordinate(x: Width, y: 0, enabled: false)",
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
  ["hidden drawable", "[Ink]", false, ", visible: false", "#2a6688/#6f2f00/0/dashed/0.25"],
  ["Layer off", "[Ink]", false, "", "#2a6688/#6f2f00/0/dashed/0.25"],
  ["explicit generated drawable", "[Ink]", true, "", "#2a6688/#6f2f00/0/dashed/0.25"]
])("#2418 S1 reads the five effective Style settings through TypeScript and Rust: %s", async (scenario, selector, indexed, activityArgument, expected) => {
  const receiver = indexed ? "Edge[1]" : "Edge";
  const layerOff = scenario === "Layer off";
  const fixture = fixtureFromSource([
    "nui 1",
    ...(layerOff ? ["layer InkLayer(visible: false)"] : []),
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
    "line Edge = segment(start: (0, 0), end: (20, 0), enabled: false)",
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
    "  group Sample[Wide] {",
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

describe("#1946 S0: current range-loop carriers and real evaluator routes", () => {
  it.each([
    { name: "origin singleton", min: 0, max: 0, step: 1, ordered: false, xs: [12] },
    { name: "nonzero singleton", min: 5, max: 5, step: 1, ordered: false, xs: [17] },
    { name: "stride singleton", min: 5, max: 6, step: 2, ordered: false, xs: [17] },
    { name: "ordinary repeat", min: 0, max: 1, step: 1, ordered: false, xs: [12, 13] },
    { name: "ordered repeat", min: 0, max: 1, step: 1, ordered: true, xs: [12, 13] }
  ])("records the actual selected owner, route and generated points ($name)", async ({
    min, max, step, ordered, xs
  }) => {
    const lines = [
      "nui 1", "const rootOnly: number = 12",
      ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"] : []),
      `for i in range(min: ${min}, max: ${max}, step: ${step}, showGenerated: true) {`,
      "  const v: number = i + 12",
      "  point P = coordinate(x: v, y: 0)",
      "}"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const index = lines.findIndex(line => line.startsWith("for i "));
    const sourceLoopId = doc.statementMap.statementIdByStatementIndex?.get(index);
    const localId = doc.statementMap.statementIdByStatementIndex?.get(index + 1);
    const groupId = doc.statementMap.elementIdByStatementIndex.get(index);
    const templateId = doc.statementMap.elementIdByStatementIndex.get(index + 2);
    if (!sourceLoopId || !localId || !groupId || !templateId) throw new Error("missing authored carriers");
    const binderId = `binding:iteration:${sourceLoopId}`;
    const localBindingId = `binding:${localId}`;
    const binder = doc.bindingAnalysis?.catalog.bindingsById.get(binderId);
    expect(binder).toMatchObject({kind: "iteration", name: "i", statementIndex: index});
    expect(doc.bindingAnalysis?.catalog.bindingsById.get(localBindingId)).toMatchObject({
      kind: "typed", name: "v", statementIndex: index + 1, effectiveScopeId: binder?.effectiveScopeId
    });
    expect(queryDslEvaluationResult(doc, {line: index, character: "for ".length})).toBeNull();
    expect(queryDslEvaluationResult(doc, {line: index + 1, character: "  const ".length})).toBeNull();
    expect(queryDslEvaluationResult(doc, {line: 1, character: "const ".length})).toMatchObject({expression: "12"});

    const options = optionsFor(fixture);
    expect(options.bindingVersions?.requiresExecutionOrdering ?? false).toBe(ordered);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(input).not.toHaveProperty("inspectionSelector");
    if (ordered) {
      expect(input.bindingVersions).toBeDefined();
    } else {
      expect(input.bindingVersions).toBeUndefined();
      expect(input.scalarProgram?.statements.find(entry => entry.bindingId === localBindingId)).toMatchObject({
        scopeId: binder?.effectiveScopeId,
        declaration: {initializer: {kind: "binary", operator: "+", left: {kind: "reference", bindingId: binderId}}}
      });
    }
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
    try {
      const actual = [
        ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rust.evaluateInput(input)]
      ] as const;
      for (const [engine, payload] of actual) {
        expect(payload.errors ?? [], engine).toEqual([]);
        expect(payload, engine).not.toHaveProperty("inspectionResult");
        const points = (payload.forGroupGeneratedRows ?? []).filter(row => row.templateElementId === templateId);
        expect(points.map(row => row.occurrencePath), engine).toEqual(xs.map((_, iterationIndex) => [
          {templateForGroupId: groupId, iterationIndex}
        ]));
        const geometry = evaluationPayloadToResult(payload).computedGeometry;
        expect(points.map(row => geometry.get(row.generatedElementId)), engine)
          .toEqual(xs.map(x => expect.objectContaining({kind: "point", x, y: 0})));
      }
    } finally { await rust.dispose(); }
  }, 60_000);
});

it.each([
  {ordered: false, scalarOnly: false}, {ordered: false, scalarOnly: true},
  {ordered: true, scalarOnly: false}, {ordered: true, scalarOnly: true}
])("#1946 S0 separates binder-only and scalar-only carriers (ordered=$ordered, scalar-only=$scalarOnly)", async ({
  ordered, scalarOnly
}) => {
  const source = ["nui 1",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "for i in range(min: 5, max: 5, step: 1, showGenerated: true) {",
    scalarOnly ? "  const v: number = i + 12" : "  point P = coordinate(x: i, y: 0)",
    "}"
  ];
  const fixture = fixtureFromSource(source.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const forIndex = source.findIndex(line => line.startsWith("for i "));
  const groupId = doc.statementMap.elementIdByStatementIndex.get(forIndex);
  const groupStatementId = doc.statementMap.statementIdByStatementIndex?.get(forIndex);
  const localStatementId = doc.statementMap.statementIdByStatementIndex?.get(forIndex + 1);
  if (!groupId || !groupStatementId || !localStatementId) throw new Error("missing source ownership evidence");
  const localBindingId = `binding:${localStatementId}`;
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  expect(input).not.toHaveProperty("inspectionSelector");
  expect(input.scalarProgram?.statements.map(statement => statement.bindingId)).toEqual(
    ordered ? undefined : scalarOnly ? [localBindingId] : []
  );
  if (ordered) {
    expect(input.bindingVersions?.versions.map(version => version.bindingId)).toEqual(scalarOnly ? [localBindingId] : []);
    expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
    const binderId = `binding:iteration:${groupStatementId}`;
    const scope = doc.bindingAnalysis!.catalog.scopeIndex.scopes.get(`for:${groupStatementId}`);
    expect(scope).toMatchObject({kind: "forGroup", openingStatementIndex: forIndex, exitStatementIndex: forIndex + 2});
    expect(doc.bindingAnalysis!.catalog.bindingsById.get(binderId)).toMatchObject({
      kind: "iteration", name: "i", statementIndex: forIndex, effectiveScopeId: scope!.id
    });
    const selectedOwner = input.bindingVersions?.forGroupOwners.filter(owner =>
      owner.elementId === groupId || owner.ownerStatementId === groupStatementId);
    expect(input.bindingVersions?.forGroupOwners).toEqual(expect.any(Array));
    if (scalarOnly) {
      const owner = options.forGroupMutationOwnerByElementId?.get(groupId);
      expect(owner).toMatchObject({elementId: groupId, ownerStatementId: groupStatementId, scopeId: scope!.id});
      expect(selectedOwner).toEqual([{
        ownerStatementId: groupStatementId, elementId: groupId, scopeId: scope!.id,
        exitSourceOrder: owner!.exitSourceOrder, iterationBindingId: binderId
      }]);
    } else {
      expect(options.forGroupMutationOwnerByElementId?.has(groupId) ?? false).toBe(false);
      expect(selectedOwner).toEqual([]);
    }
  } else {
    expect(input.bindingVersions).toBeUndefined();
  }
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust stdio", await rust.evaluateInput(input)]
    ] as const) {
      expect(payload.errors ?? [], engine).toEqual([]);
      expect(payload, engine).not.toHaveProperty("inspectionResult");
      const rows = payload.forGroupGeneratedRows ?? [];
      if (!scalarOnly) {
        const templateId = doc.statementMap.elementIdByStatementIndex.get(forIndex + 1);
        expect(rows, engine).toMatchObject([{templateElementId: templateId,
          occurrencePath: [{templateForGroupId: groupId, iterationIndex: 0}], variableName: "i", variableValue: 5}]);
        expect(evaluationPayloadToResult(payload).computedGeometry.get(rows[0]!.generatedElementId), engine)
          .toMatchObject({kind: "point", x: 5, y: 0});
        continue;
      }
      expect(rows, engine).toEqual([]);
      expect(payload.computedGeometry, engine).toEqual([]);
      expect((payload.computedScalarBindings ?? []).some(item => item.bindingId === localBindingId), engine).toBe(false);
      if (ordered) {
        expect(payload.computedScalarBindingVersions, engine).toMatchObject([{
          statementId: localStatementId, bindingId: localBindingId, status: "executed",
          evaluation: {status: "ok", value: {kind: "number", value: 17}}
        }]);
      } else expect(payload.computedScalarBindingVersions, engine).toBeUndefined();
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  {name: "scalar only", drawableCount: 0, failedB: false},
  {name: "one drawable", drawableCount: 1, failedB: false},
  {name: "three drawables", drawableCount: 3, failedB: false},
  {name: "independent drawable failure", drawableCount: 3, failedB: true}
])("#1946 S0 verifies ordered producers and the actual body output ($name)", async ({drawableCount, failedB}) => {
  const source = [
    "nui 1",
    "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1", "}",
    "for i in range(min: 0, max: 0, step: 1, showGenerated: true) {",
    "  const a: number = i + 12",
    ...(drawableCount > 0 ? ["  point A = coordinate(x: a, y: 0)"] : []),
    "  const b: number = a * 2",
    ...(drawableCount === 3 ? [
      `  point B = coordinate(x: a, y: ${failedB ? "1 / (a - a)" : "10"})`,
      "  line AB = segment(start: A, end: B)"
    ] : []),
    "  const c: number = b + 1",
    "}"
  ];
  const fixture = fixtureFromSource(source.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const wire = buildRustEvaluationInput(fixture.elements, options);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  expect(wire).not.toHaveProperty("inspectionSelector");
  expect(options.bindingVersions?.requiresExecutionOrdering).toBe(true);
  const ownerIndex = source.findIndex(line => line.startsWith("for i"));
  const owner = doc.statementMap.statementIdByStatementIndex?.get(ownerIndex);
  const groupId = doc.statementMap.elementIdByStatementIndex.get(ownerIndex);
  if (!owner || !groupId) throw new Error("missing loop owner");
  const binderId = `binding:iteration:${owner}`;
  const locals = ([["a", 12], ["b", 24], ["c", 25]] as const).map(([name, expected]) => {
    const sourceIndex = source.findIndex(line => line.startsWith(`  const ${name}:`));
    const statementId = doc.statementMap.statementIdByStatementIndex!.get(sourceIndex)!;
    const bindingId = `binding:${statementId}`;
    const version = options.bindingVersions?.versionsById.get(statementId);
    expect(version).toMatchObject({bindingId, control: {kind: "forGroup", ownerChain: [
      {kind: "forGroup", ownerStatementId: owner}
    ]}});
    expect(wire.bindingVersions?.versions.find(candidate => candidate.bindingId === bindingId))
      .toMatchObject({control: {ownerChain: [{ownerStatementId: owner}]}});
    return {statementId, bindingId, expected, sourceOrder: version?.sourceOrder};
  });
  expect(locals.map(row => row.sourceOrder)).toEqual(locals.map(row => row.sourceOrder).sort((a, b) => a! - b!));
  expect(options.bindingVersions?.versionsById.get(locals[0]!.statementId)?.initializer)
    .toMatchObject({kind: "binary", left: {bindingId: binderId}});
  expect(options.bindingVersions?.versionsById.get(locals[1]!.statementId)?.initializer)
    .toMatchObject({kind: "binary", left: {bindingId: locals[0]!.bindingId}});
  expect(options.bindingVersions?.versionsById.get(locals[2]!.statementId)?.initializer)
    .toMatchObject({kind: "binary", left: {bindingId: locals[1]!.bindingId}});
  const names = drawableCount === 0 ? [] : drawableCount === 1 ? ["A"] : ["A", "B", "AB"];
  const selectedTemplates = names.map(name => doc.statementMap.elementIdByStatementIndex.get(
    source.findIndex(line => line.startsWith(`  point ${name} =`) || line.startsWith(`  line ${name} =`)))!);
  const control = doc.bindingAnalysis!.catalog.scopeIndex.scopes.get(`for:${owner}`);
  expect(control).toMatchObject({kind: "forGroup", openingStatementIndex: ownerIndex, exitStatementIndex: source.length - 1});
  const joined = wire.bindingVersions!.forGroupOwners.filter(entry =>
    entry.ownerStatementId === owner || entry.elementId === groupId);
  const actualOwner = options.forGroupMutationOwnerByElementId!.get(groupId)!;
  expect(joined).toEqual([{
    ownerStatementId: owner, elementId: groupId, scopeId: control!.id, iterationBindingId: binderId,
    exitSourceOrder: actualOwner.exitSourceOrder
  }]);
  const pointOrder = (id: string) => wire.bindingVersions!.elementSourceOrders.find(entry => entry.elementId === id)!.sourceOrder;
  const authoredOrder = [
    pointOrder(groupId), locals[0]!.sourceOrder,
    ...(drawableCount > 0 ? [pointOrder(selectedTemplates[0]!)] : []),
    locals[1]!.sourceOrder, ...selectedTemplates.slice(1).map(pointOrder), locals[2]!.sourceOrder,
    joined[0]!.exitSourceOrder
  ];
  expect(authoredOrder.every(Number.isFinite)).toBe(true);
  for (let index = 1; index < authoredOrder.length; index++) {
    expect(authoredOrder[index]!).toBeGreaterThan(authoredOrder[index - 1]!);
  }
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust stdio", await rust.evaluateInput(wire)]
    ] as const) {
      expect(payload.computedScalarBindingVersions, engine).toEqual(locals.map(({statementId, bindingId, expected}) =>
        expect.objectContaining({statementId, versionId: statementId, bindingId, status: "executed", evaluation: {
          status: "ok", type: {kind: "number"}, value: {kind: "number", value: expected}
        }})));
      const rows = payload.forGroupGeneratedRows ?? [];
      expect(rows.map(row => [row.templateElementId, row.occurrencePath]), engine)
        .toEqual(selectedTemplates.map(template => [template, [{templateForGroupId: groupId, iterationIndex: 0}]]));
      const geometry = evaluationPayloadToResult(payload).computedGeometry;
      if (drawableCount > 0) expect(geometry.get(rows[0]!.generatedElementId), engine).toMatchObject({kind: "point", x: 12, y: 0});
      if (failedB) {
        expect(payload.errors.map(error => error.elementId), engine).toContain(rows[1]!.generatedElementId);
        expect(geometry.get(rows[1]!.generatedElementId), engine).toBeUndefined();
      } else {
        expect(payload.errors, engine).toEqual([]);
        if (drawableCount === 3) {
          expect(geometry.get(rows[1]!.generatedElementId), engine).toMatchObject({kind: "point", x: 12, y: 10});
          expect(geometry.get(rows[2]!.generatedElementId), engine).toMatchObject({kind: "line",
            start: {elementId: rows[0]!.generatedElementId, x: 12, y: 0},
            end: {elementId: rows[1]!.generatedElementId, x: 12, y: 10}});
        }
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([0, 1])("#1946 S0 records nested loop provenance (outer max=%s)", async max => {
  const fixture = fixtureFromSource([
    "nui 1", `for i in range(min: 0, max: ${max}, step: 1, showGenerated: true) {`,
    "  for j in range(min: 5, max: 5, step: 1, showGenerated: true) {",
    "    const v: number = 10 * i + j + 12",
    "    point P = coordinate(x: v, y: 0)",
    "  }", "}"
  ].join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const outer = doc.statementMap.elementIdByStatementIndex.get(1);
  const inner = doc.statementMap.elementIdByStatementIndex.get(2);
  const template = doc.statementMap.elementIdByStatementIndex.get(4);
  if (!outer || !inner || !template) throw new Error("missing source templates");
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(input).not.toHaveProperty("inspectionSelector");
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust stdio", await rust.evaluateInput(input)]
    ] as const) {
      const expectedX = max === 0 ? [17] : [17, 27];
      const rows = payload.forGroupGeneratedRows?.filter(row => row.templateElementId === template) ?? [];
      expect(payload.errors, engine).toEqual([]);
      expect(rows.map(row => row.occurrencePath), engine).toEqual(expectedX.map((_, iterationIndex) => [
        {templateForGroupId: outer, iterationIndex}, {templateForGroupId: inner, iterationIndex: 0}
      ]));
      const geometry = evaluationPayloadToResult(payload).computedGeometry;
      expect(rows.map(row => geometry.get(row.generatedElementId)), engine)
        .toEqual(expectedX.map(x => expect.objectContaining({kind: "point", x, y: 0})));
      expect(payload, engine).not.toHaveProperty("inspectionResult");
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  {name: "number", type: "number", literal: "[42]", drawing: "point P = coordinate(x: v, y: 0)", expected: [{kind: "point", x: 42, y: 0}]},
  {name: "two equal numbers", type: "number", literal: "[42, 42]", drawing: "point P = coordinate(x: v, y: 0)", expected: [
    {kind: "point", x: 42, y: 0}, {kind: "point", x: 42, y: 0}
  ]},
  {name: "empty collection", type: "number", literal: "[]", drawing: "point P = coordinate(x: v, y: 0)", expected: []},
  {name: "false", type: "boolean", literal: "[false]", drawing: "point P = coordinate(x: if (v) { 7 } else { 3 }, y: 0)",
    expected: [{kind: "point", x: 3, y: 0}]},
  {name: "empty string", type: "string", literal: '[""]', drawing: "text T = label(text: v, anchor: (0, 0))",
    expected: [{kind: "text", text: ""}]}
])("#1946 S0 distinguishes the collection member from its generated ordinal ($name)", async ({
  type, literal, drawing, expected
}) => {
  const lines = ["nui 1", `const entries: ${type}[] = ${literal}`, "for item in entries {",
    `  const v: ${type} = item`, `  ${drawing}`, "}"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const groupId = doc.statementMap.elementIdByStatementIndex.get(2);
  const template = doc.statementMap.elementIdByStatementIndex.get(4);
  const sourceOwner = doc.statementMap.statementIdByStatementIndex?.get(2);
  if (!sourceOwner || !groupId || !template) throw new Error("missing selected collection owner");
  const binding = doc.bindingAnalysis?.catalog.bindingsById.get(`binding:iteration:${sourceOwner}`);
  expect(binding).toMatchObject({kind: "iteration", declaredType: {kind: type}, name: "item", statementIndex: 2});
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const input = buildRustEvaluationInput(fixture.elements, options);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust stdio", await rust.evaluateInput(input)]
    ] as const) {
      expect(payload.errors, engine).toEqual([]);
      expect(payload, engine).not.toHaveProperty("inspectionResult");
      const rows = payload.forGroupGeneratedRows ?? [];
      expect(rows.map(row => [row.templateElementId, row.variableValue, row.occurrencePath]), engine)
        .toEqual(expected.map((_, iterationIndex) => [template, iterationIndex, [{templateForGroupId: groupId, iterationIndex}]]));
      const geometry = evaluationPayloadToResult(payload).computedGeometry;
      expect(rows.map(row => geometry.get(row.generatedElementId)), engine).toEqual(expected.map(value => expect.objectContaining(value)));
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#1946 S0 keeps equal-valued iterations and two consumers distinct", async () => {
  const lines = ["nui 1", "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
    "  const v: number = 12", "  point A = coordinate(x: v, y: 0)",
    "  point B = coordinate(x: v, y: 1)", "}"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const doc = fixture.compiled!.doc;
  const group = doc.statementMap.elementIdByStatementIndex.get(1);
  const bindingId = `binding:${doc.statementMap.statementIdByStatementIndex!.get(2)}`;
  const templates = [3, 4].map(index => doc.statementMap.elementIdByStatementIndex.get(index)!);
  const options = optionsFor(fixture);
  const input = buildRustEvaluationInput(fixture.elements, options);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  expect(input.scalarProgram?.statements).toMatchObject([{bindingId,
    declaration: {initializer: {kind: "numberLiteral", value: 12}}}]);
  expect(queryDslEvaluationResult(doc, {line: 2, character: "  const ".length})).toBeNull();
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, payload] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
      ["Rust stdio", await rust.evaluateInput(input)]
    ] as const) {
      expect(payload.errors, engine).toEqual([]);
      expect(payload, engine).not.toHaveProperty("inspectionResult");
      const rows = payload.forGroupGeneratedRows ?? [];
      const geometry = evaluationPayloadToResult(payload).computedGeometry;
      expect(rows.map(r => [r.templateElementId, r.occurrencePath]), engine).toEqual([0, 1].flatMap(iterationIndex =>
        templates.map(template => [template, [{templateForGroupId: group, iterationIndex}]])));
      expect(new Set(rows.map(r => r.generatedElementId)).size, engine).toBe(4);
      expect(rows.map(row => geometry.get(row.generatedElementId)), engine).toEqual([0, 1, 0, 1].map(y =>
        expect.objectContaining({kind: "point", x: 12, y})));
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([false, true])("#1946 S0 rejects a document selector aimed at a loop local (ordered=%s)", async ordered => {
  const source = [
    "nui 1",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "for i in range(min: 5, max: 6, step: 1, showGenerated: true) {",
    "  const v: number = i + 12",
    "  point A = coordinate(x: v, y: 0)",
    "}"
  ];
  const fixture = fixtureFromSource(source.join("\n"), true);
  const doc = fixture.compiled!.doc;
  const index = source.findIndex(line => line.startsWith("  const v:"));
  const statementId = doc.statementMap.statementIdByStatementIndex?.get(index);
  if (!statementId) throw new Error("missing loop declaration");
  const bindingId = `binding:${statementId}`;
  expect(queryDslEvaluationResult(doc, {line: index, character: "  const ".length})).toBeNull();
  const options = optionsFor(fixture);
  const version = options.bindingVersions?.versionsById.get(statementId);
  const ordinary = options.scalarProgram?.statements.find(item => item.bindingId === bindingId);
  const initializer = ordered ? version?.initializer : ordinary?.declaration.initializer;
  const sourceOrder = ordered ? version?.sourceOrder : ordinary?.sourceOrder;
  if (!initializer || sourceOrder === undefined) throw new Error("missing canonical loop initializer");
  const selector: ScalarInspectionSelector = {
    bindingId, sourceOrder, rootSpan: initializer.span, targetSpan: initializer.span, targetPath: [],
    ...(ordered ? {mode: "ordered", versionId: version!.id, statementId} : {mode: "ordinary"})
  };
  const wrongOptions = {...options, inspectionSelector: selector};
  const baseInput = buildRustEvaluationInput(fixture.elements, options);
  const wrongInput = buildRustEvaluationInput(fixture.elements, wrongOptions);
  expect(wrongInput.inspectionSelector).toEqual(selector);
  expect(canUseRustEvaluationForElements(fixture.elements, wrongOptions)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
  const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
  try {
    for (const [engine, baseline, invalid] of [
      ["TS reference", evaluateElementsReferencePayload(fixture.elements, options),
        evaluateElementsReferencePayload(fixture.elements, wrongOptions)],
      ["Rust stdio", await rust.evaluateInput(baseInput), await rust.evaluateInput(wrongInput)]
    ] as const) {
      expect(baseline.errors, engine).toEqual([]);
      expect(baseline.computedGeometry.filter(g => g.kind === "point").map(g => g.x), engine).toEqual([17, 18]);
      const {inspectionResult, ...ordinaryResult} = invalid;
      expect(inspectionResult, engine).toEqual({selector, status: "unavailable", reason: "not-provable"});
      expect(ordinaryResult, engine).toEqual(baseline);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each(["nested shadow", "ordered standalone true", "ordered standalone false"] as const)(
  "#1946 S0 records the runtime control without an inspection selector (%s)", async scenario => {
    const nested = scenario === "nested shadow";
    const active = scenario === "ordered standalone true";
    const lines = nested ? [
      "nui 1", "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {",
      "  for i in range(min: 5, max: 5, step: 1, showGenerated: true) {",
      "    const v: number = i + 12", "    point P = coordinate(x: v, y: 0)",
      "  }", "}"
    ] : [
      "nui 1", "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}", `if (${active}) {`, "  const v: number = 12",
      "  point P = coordinate(x: v, y: 0)", "}"
    ];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled!.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const map = doc.statementMap;
    const options = optionsFor(fixture);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    expect(options.bindingVersions?.requiresExecutionOrdering ?? false).toBe(!nested);
    const owner = map.elementIdByStatementIndex.get(nested ? 1 : 4)!;
    const template = map.elementIdByStatementIndex.get(nested ? 4 : 6)!;
    const inner = nested ? map.elementIdByStatementIndex.get(2)! : undefined;
    if (nested) {
      const innerStatement = map.statementIdByStatementIndex!.get(2)!;
      const outerStatement = map.statementIdByStatementIndex!.get(1)!;
      const local = `binding:${map.statementIdByStatementIndex!.get(3)}`;
      expect(doc.bindingAnalysis!.catalog.bindingsById.get(`binding:iteration:${outerStatement}`))
        .toMatchObject({kind: "iteration", name: "i", statementIndex: 1});
      expect(doc.bindingAnalysis!.catalog.bindingsById.get(`binding:iteration:${innerStatement}`))
        .toMatchObject({kind: "iteration", name: "i", statementIndex: 2});
      expect(input.scalarProgram?.statements.find(statement => statement.bindingId === local))
        .toMatchObject({declaration: {initializer: {kind: "binary", left: {bindingId: `binding:iteration:${innerStatement}`}}}});
    }
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio snapshot");
    const rust = createRustStdioParityClient(process.cwd(), {prebuiltBinaryPath: binary});
    try {
      for (const [engine, payload] of [
        ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rust.evaluateInput(input)]
      ] as const) {
        expect(payload.errors, engine).toEqual([]);
        const output = evaluationPayloadToResult(payload).computedGeometry;
        if (nested) {
          const rows = payload.forGroupGeneratedRows?.filter(row => row.templateElementId === template) ?? [];
          expect(rows.map(row => row.occurrencePath), engine).toEqual([0, 1].map(iterationIndex => [
            {templateForGroupId: owner, iterationIndex}, {templateForGroupId: inner, iterationIndex: 0}
          ]));
          expect(rows.map(row => output.get(row.generatedElementId)), engine).toEqual([0, 1].map(() =>
            expect.objectContaining({kind: "point", x: 17, y: 0})));
        } else {
          expect(payload.conditionEvaluationTraces?.find(trace => trace.elementId === owner)?.trace.finalEvaluation, engine)
            .toMatchObject({status: "ok", value: {kind: "boolean", value: active}});
          if (active) {
            expect(output.get(template), engine).toMatchObject({kind: "point", x: 12, y: 0});
          } else {
            expect(output.get(template), engine).toBeUndefined();
            expect(payload.conditionInactiveElementIds, engine).toContain(template);
          }
        }
      }
    } finally { await rust.dispose(); }
  }, 60_000);

describe("#1946 S1a initial range carrier admission through actual TS and Rust", () => {
  const cases = ([false, true] as const).flatMap(ordered => ([false, true] as const).flatMap(stride =>
    (["binder", "const and point", "scalar only"] as const).map(body => ({ ordered, stride, body }))));

  it.each(cases)("document ordering=$ordered stride=$stride, $body", async ({ ordered, stride, body }) => {
    const lines = [
      "nui 1",
      ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
        "  next total = total + 1", "}"] : []),
      `for i in range(min: 5, max: ${stride ? 6 : 5}, step: ${stride ? 2 : 1}, showGenerated: true) {`,
      ...(body === "binder" ? ["  point P = coordinate(x: i, y: 0)"] : ["  const v: number = i + 12"]),
      ...(body === "const and point" ? ["  point P = coordinate(x: v, y: 0)"] : []),
      "}"
    ];
    const source = lines.join("\n");
    const fixture = fixtureFromSource(source, true);
    expect(fixture.compiled?.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const doc = fixture.compiled!.doc;
    const map = doc.statementMap;
    const index = lines.findIndex(line => line.startsWith("for i "));
    const authored = map.statementIdByStatementIndex?.get(index);
    const loopElementId = map.elementIdByStatementIndex.get(index);
    const loopTemplate = doc.sourceElementsByStatementIndex.get(index);
    if (!authored || !loopElementId || !loopTemplate || loopTemplate.type !== "forGroup") throw new Error("Missing loop source carrier");
    expect(loopTemplate.id).toBe(loopElementId);
    expect(map.statementIndexByStatementId?.get(authored)).toBe(index);
    expect(map.byElementId.get(loopElementId)?.statementIndex).toBe(index);
    const scopeId = `for:${authored}`;
    const catalog = doc.bindingAnalysis!.catalog;
    const scope = catalog.scopeIndex.scopes.get(scopeId);
    const slot = catalog.scopeIndex.forGroupIterationSlots.get(scopeId);
    const binderId = `binding:iteration:${authored}`;
    const binder = catalog.bindingsById.get(binderId);
    expect(slot).toMatchObject({ scopeId, statementIndex: index, name: "i" });
    expect(binder).toMatchObject({ kind: "iteration", effectiveScopeId: scopeId, statementIndex: index, name: "i", declaredType: { kind: "number" } });
    expect(binder?.nameSpan).toEqual(slot?.nameSpan);
    expect(scope).toMatchObject({ kind: "forGroup", parentId: catalog.scopeIndex.rootScopeId, openingStatementIndex: index, exitStatementIndex: lines.length - 1 });
    const sourceLine = doc.spans.sourceMap.statements.find(site => site.range.startLine === index + 1)!;
    const physical = physicalSpanForLogicalRange(doc.spans.sourceMap, sourceLine, slot!.nameSpan!);
    const binderOffset = source.indexOf("for i ") + 4;
    expect(physical?.segments).toEqual([{ from: binderOffset, to: binderOffset + 1 }]);

    const options = optionsFor(fixture);
    expect(options.bindingVersions?.requiresExecutionOrdering ?? false).toBe(ordered);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const input = buildRustEvaluationInput(fixture.elements, options);
    expect(input).not.toHaveProperty("inspectionSelector");
    if (ordered) {
      const carryStatementId = map.statementIdByStatementIndex?.get(1);
      const carryTemplateId = map.elementIdByStatementIndex.get(1);
      expect(carryStatementId).toBeTruthy();
      expect(carryTemplateId).toBeTruthy();
      expect(input.scalarProgram).toBeUndefined();
      expect(input.bindingVersions?.forGroupOwners).toContainEqual(expect.objectContaining({
        ownerStatementId: carryStatementId, elementId: carryTemplateId
      }));
      if (body === "binder") expect(input.bindingVersions!.forGroupOwners.some(candidate => candidate.elementId === loopElementId || candidate.ownerStatementId === authored)).toBe(false);
    } else {
      expect(input.bindingVersions).toBeUndefined();
      expect(input.scalarProgram).toBeDefined();
      if (body === "binder") expect(input.scalarProgram?.statements).toEqual([]);
    }
    const owner = options.forGroupMutationOwnerByElementId?.get(loopElementId);
    expect(Boolean(owner)).toBe(body !== "binder");
    if (owner) expect(owner).toMatchObject({ elementId: loopElementId, ownerStatementId: authored, scopeId });
    // A document can have an owner descriptor without selecting the ordered evaluator.
    const orderedRoute = ordered && owner !== undefined;
    const localStatementId = body === "binder" ? undefined : map.statementIdByStatementIndex?.get(index + 1);
    const localBindingId = localStatementId ? `binding:${localStatementId}` : undefined;
    if (body !== "binder") {
      expect(localStatementId).toBeTruthy();
      expect(catalog.bindingsById.get(localBindingId!)).toMatchObject({ name: "v", kind: "typed", effectiveScopeId: scopeId, statementIndex: index + 1, declaredType: { kind: "number" } });
    }
    const pIndex = lines.findIndex(line => line.startsWith("  point P"));
    const pTemplateId = pIndex < 0 ? undefined : map.elementIdByStatementIndex.get(pIndex);
    if (pIndex >= 0) {
      expect(pTemplateId).toBeTruthy();
      const readBindingId = body === "binder" ? binderId : localBindingId;
      const numeric = options.numericBindingEntries?.find(entry => entry.elementId === pTemplateId && entry.parameterKey === "x");
      expect(numeric?.references).toContainEqual(expect.objectContaining({ bindingId: readBindingId }));
    }
    if (orderedRoute && owner) {
      const version = input.bindingVersions?.versions.find(entry => entry.bindingId === localBindingId);
      expect(version).toMatchObject({
        versionId: localStatementId,
        statementId: localStatementId,
        control: { scopeId, ownerChain: [{ kind: "forGroup", ownerStatementId: authored, scopeId, exitSourceOrder: owner.exitSourceOrder }] },
        initializer: { kind: "binary", left: { kind: "reference", bindingId: binderId } }
      });
      expect(input.bindingVersions?.forGroupOwners.filter(entry => entry.elementId === loopElementId)).toEqual([{
        elementId: loopElementId, ownerStatementId: authored, iterationBindingId: binderId, scopeId, exitSourceOrder: owner.exitSourceOrder
      }]);
      const order = input.bindingVersions?.elementSourceOrders.find(entry => entry.elementId === loopElementId)?.sourceOrder;
      expect(version!.sourceOrder).toBeGreaterThan(order!);
      if (pTemplateId) {
        const pointOrder = input.bindingVersions?.elementSourceOrders.find(entry => entry.elementId === pTemplateId)?.sourceOrder;
        expect(pointOrder).toBeGreaterThan(version!.sourceOrder);
        expect(owner.exitSourceOrder).toBeGreaterThan(pointOrder!);
      } else expect(owner.exitSourceOrder).toBeGreaterThan(version!.sourceOrder);
    } else {
      // The actual fallback ID in TS / Rust is derived from this template, not from a document-mode flag.
      const templateBinderId = `binding:iteration:${loopTemplate.id}`;
      expect.soft(templateBinderId, "Rust generic template-derived binder vs authored Source binder").toBe(binderId);
      expect.soft(owner?.iterationBindingId ?? templateBinderId, "TS generic owner or template binder vs authored Source binder").toBe(binderId);
      if (localBindingId) {
        const scalar = input.scalarProgram?.statements.find(entry => entry.bindingId === localBindingId);
        expect(scalar).toMatchObject({ scopeId, sourceOrder: index + 1, declaration: {
          initializer: { kind: "binary", left: { kind: "reference", bindingId: binderId, type: { kind: "number" } } }
        } });
        const localSourceLine = doc.spans.sourceMap.statements.find(site => site.range.startLine === index + 2)!;
        const initializer = scalar!.declaration.initializer.span;
        const expectedStart = source.indexOf("i + 12");
        expect(physicalSpanForLogicalRange(doc.spans.sourceMap, localSourceLine, initializer)?.segments)
          .toEqual([{ from: expectedStart, to: expectedStart + "i + 12".length }]);
      } else {
        expect(input.scalarProgram?.statements ?? []).toEqual([]);
        expect(input.bindingVersions?.forGroupOwners.some(entry => entry.elementId === loopElementId) ?? false).toBe(false);
      }
    }

    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const [engine, payload] of [
        ["TS reference", evaluateElementsReferencePayload(fixture.elements, options)],
        ["Rust stdio", await rust.evaluateInput(input)]
      ] as const) {
        expect(payload.errors ?? [], engine).toEqual([]);
        expect(payload, engine).not.toHaveProperty("inspectionResult");
        const rows = payload.forGroupGeneratedRows ?? [];
        if (pTemplateId) {
          expect(rows, engine).toMatchObject([{ templateElementId: pTemplateId, variableName: "i", variableValue: 5,
            occurrencePath: [{ templateForGroupId: loopElementId, iterationIndex: 0 }] }]);
          expect(evaluationPayloadToResult(payload).computedGeometry.get(rows[0]!.generatedElementId), engine)
            .toMatchObject({ kind: "point", x: body === "binder" ? 5 : 17, y: 0 });
        } else expect(rows, engine).toEqual([]);
        if (orderedRoute) expect(payload.computedScalarBindingVersions, engine).toMatchObject([{
          statementId: localStatementId, versionId: localStatementId, bindingId: localBindingId, status: "executed",
          evaluation: { status: "ok", value: { kind: "number", value: 17 } }
        }]);
        else if (body === "scalar only") expect(payload.computedScalarBindings?.some(row => row.bindingId === localBindingId) ?? false, engine).toBe(false);
        // No public carrier proves producer start/retry or frame retirement; document output is not that evidence.
      }
    } finally { rust.dispose(); }
  }, 60_000);
});

it.each([
  { max: 5, step: 1, ordered: false },
  { max: 6, step: 2, ordered: true },
  { max: 6, step: 1, ordered: false }
])("#1946 S1b native generic binder ending at $max, step $step, ordered document=$ordered", async ({ max, step, ordered }) => {
  const lines = [
    "nui 1",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    `for i in range(min: 5, max: ${max}, step: ${step}) {`,
    "  point P = coordinate(x: i, y: 0)",
    "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const index = lines.findIndex(line => line.startsWith("for i "));
  const ownerStatementId = doc.statementMap.statementIdByStatementIndex?.get(index);
  const ownerElementId = doc.statementMap.elementIdByStatementIndex.get(index);
  if (!ownerStatementId || !ownerElementId) throw new Error("Missing authored loop identity");
  const scopeId = `for:${ownerStatementId}`;
  const iterationBindingId = `binding:iteration:${ownerElementId}`;
  expect(doc.bindingAnalysis!.catalog.bindingsById.get(iterationBindingId)).toMatchObject({
    kind: "iteration", effectiveScopeId: scopeId
  });
  const selector = {
    kind: "loop-binder", mode: ordered ? "ordered" : "ordinary", route: "generic", ownerStatementId, ownerElementId,
    scopeId, iterationBindingId, bindingId: iterationBindingId
  } as const;
  const input = buildRustEvaluationInput(fixture.elements, optionsFor(fixture));
  expect(Boolean(input.bindingVersions)).toBe(ordered);
  expect(input.bindingVersions?.forGroupOwners.some(owner => owner.elementId === ownerElementId) ?? false).toBe(false);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  try {
    const baseline = await rust.request(input);
    if (!baseline || typeof baseline !== "object" || Array.isArray(baseline)) throw new Error("Missing base native payload");
    expect(baseline).toMatchObject({ errors: [] });
    expect(baseline).not.toHaveProperty("inspectionResult");
    const expected = max === 5 || step === 2 ? {
        selector, status: "ok", value: { kind: "number", value: 5 },
        witness: {
          route: "generic", ownerElementId, instanceElementId: ownerElementId, scopeId, iterationBindingId,
          iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed"
        }
      } : { selector, status: "unavailable", reason: "not-provable" };
    expect(await rust.request({ ...input, inspectionSelector: selector })).toEqual({
      ...baseline, inspectionResult: expected
    });
    const options = optionsFor(fixture);
    const { loopInspectionResult, ...tsOrdinary } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector: selector });
    expect(loopInspectionResult).toEqual(expected);
    expect(tsOrdinary).toEqual(evaluateElements(fixture.elements, options));
    const wrongBinding = { ...selector, iterationBindingId: "not-the-binder", bindingId: "not-the-binder" };
    expect(await rust.request({ ...input, inspectionSelector: wrongBinding })).toEqual({
      ...baseline, inspectionResult: { selector: wrongBinding, status: "unavailable", reason: "not-provable" }
    });
    expect(await rust.request({ ...input, inspectionSelector: { ...selector, targetPath: [] } })).toEqual(baseline);
  } finally { await rust.dispose(); }
}, 60_000);

it.each([
  { consumers: 2, max: 5, expectedValue: 17 },
  { consumers: 0, max: 5, expectedValue: undefined },
  { consumers: 1, max: 6, expectedValue: undefined }
])("#1946 S1b actual generic TS and Rust const with $consumers consumers and range ending at $max",
  async ({ consumers, max, expectedValue }) => {
    const fixture = fixtureFromSource([
      "nui 1",
      `for i in range(min: 5, max: ${max}, step: 1) {`,
      "  const v: number = i + 12",
      ...Array.from({ length: consumers }, (_, index) => `  point P${index} = coordinate(x: v, y: ${index})`),
      "}"
    ].join("\n"), true);
    const doc = fixture.compiled!.doc;
    expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const ownerStatementId = doc.statementMap.statementIdByStatementIndex?.get(1);
    const ownerElementId = doc.statementMap.elementIdByStatementIndex.get(1);
    const statementId = doc.statementMap.statementIdByStatementIndex?.get(2);
    if (!ownerStatementId || !ownerElementId || !statementId) throw new Error("Missing authored identities");
    const scopeId = `for:${ownerStatementId}`;
    const iterationBindingId = `binding:iteration:${ownerElementId}`;
    const bindingId = `binding:${statementId}`;
    const options = optionsFor(fixture);
    const declaration = options.scalarProgram?.statements.find(entry => entry.bindingId === bindingId);
    if (!declaration) throw new Error("Missing actual scalar declaration");
    const selected = declaration.declaration.initializer;
    if (selected.kind !== "binary") throw new Error("Expected selected binary");
    const selector = {
      kind: "loop-const-expression", mode: "ordinary", route: "generic",
      ownerStatementId, ownerElementId, scopeId, iterationBindingId, bindingId, statementId,
      sourceOrder: declaration.sourceOrder, rootSpan: selected.span, targetSpan: selected.span, targetPath: []
    } as const;
    const baseline = evaluateElements(fixture.elements, options);
    expect(baseline.errors).toEqual([]);
    expect(baseline.computedScalarBindings?.has(bindingId)).not.toBe(true);
    const { loopInspectionResult, ...ordinary } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector: selector });
    expect(ordinary).toEqual(baseline);
    const expected = expectedValue === undefined
      ? { selector, status: "unavailable", reason: "not-provable" }
      : {
        selector, status: "ok",
        ownerRoot: { kind: "number", value: expectedValue },
        witness: { route: "generic", ownerElementId, instanceElementId: ownerElementId, scopeId, iterationBindingId,
          iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed",
          producer: { scopeId, bindingId, sourceOrder: declaration.sourceOrder, starts: 1, outcome: "stable" } },
        nodes: [
          { path: [], span: selected.span, value: { kind: "number", value: 17 } },
          { path: [{ role: "left" }], span: selected.left.span, value: { kind: "number", value: 5 } },
          { path: [{ role: "right" }], span: selected.right.span, value: { kind: "number", value: 12 } }
        ]
      };
    expect(loopInspectionResult).toEqual(expected);
    const input = buildRustEvaluationInput(fixture.elements, options);
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
    const rust = new RustEvaluationProcess(binary);
    try {
      const baseline = await rust.request(input);
      if (!baseline || typeof baseline !== "object" || Array.isArray(baseline)) throw new Error("Missing base native payload");
      expect(baseline).not.toHaveProperty("inspectionResult");
      expect(await rust.request({ ...input, inspectionSelector: selector })).toEqual({
        ...baseline, inspectionResult: expected
      });
    } finally { await rust.dispose(); }
  }, 60_000);

it.each([
  { geometry: false, max: 5 },
  { geometry: true, max: 5 },
  { geometry: true, max: 5, failGeometry: true },
  { geometry: true, max: 6 }
])("#1946 S1b ordered TS and Rust prove the selected committed version, geometry=$geometry max=$max fail=$failGeometry",
  async ({ geometry, max, failGeometry }) => {
  const fixture = fixtureFromSource([
    "nui 1",
    "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
    "  next total = total + 1",
    "}",
    `for i in range(min: 5, max: ${max}, step: 1) {`,
    "  const a: number = i + 12",
    ...(geometry ? [failGeometry ? "  point A = coordinate(x: a, y: 1 / (a - a))" : "  point A = coordinate(x: a, y: 0)"] : []),
    "  const b: number = a * 2",
    "  const flag: boolean = false",
    '  const label: string = ""',
    "}"
  ].join("\n"), true);
  const doc = fixture.compiled!.doc;
  expect(doc.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  const options = optionsFor(fixture);
  const ownerElementId = doc.statementMap.elementIdByStatementIndex.get(4);
  const statementId = doc.statementMap.statementIdByStatementIndex?.get(geometry ? 7 : 6);
  const owner = ownerElementId && options.forGroupMutationOwnerByElementId?.get(ownerElementId);
  if (!owner || !ownerElementId || !statementId) throw new Error("Missing compiled owner");
  const { ownerStatementId, scopeId, exitSourceOrder } = owner;
  const iterationBindingId = owner.iterationBindingId ?? `binding:iteration:${ownerStatementId}`;
  const bindingId = `binding:${statementId}`;
  const version = options.bindingVersions?.versions.find(entry => entry.bindingId === bindingId);
  if (!version?.initializer) throw new Error("Missing selected compiled version");
  const selected = version.initializer;
  if (selected.kind !== "binary") throw new Error("Expected selected binary");
  const templateElementId = doc.statementMap.elementIdByStatementIndex.get(6);
  const templateSequence = geometry && templateElementId ? [{
    elementId: templateElementId,
    sourceOrder: options.scalarExecutionPositionByElementId?.get(templateElementId) ?? 6
  }] : [];
  const selector = { kind: "loop-const-expression", mode: "ordered", route: "ordered", ownerStatementId,
    ownerElementId, scopeId, iterationBindingId, exitSourceOrder, templateSequence, bindingId, statementId,
    versionId: version.id, sourceOrder: version.sourceOrder, rootSpan: selected.span,
    targetSpan: selected.span, targetPath: [] } as const;
  const baseline = evaluateElements(fixture.elements, options);
  if (failGeometry) expect(baseline.errors.length).toBeGreaterThan(0);
  else expect(baseline.errors).toEqual([]);
  const { loopInspectionResult, ...ordinary } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector: selector });
  expect(ordinary).toEqual(baseline);
  const expectedValue = max === 5 ? 34 : undefined;
  const expected = expectedValue === undefined
    ? { selector, status: "unavailable", reason: "not-provable" }
    : {
      selector, status: "ok", ownerRoot: { kind: "number", value: expectedValue },
      witness: { route: "ordered", ownerElementId, instanceElementId: ownerElementId, scopeId, iterationBindingId,
        iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed",
        producer: { scopeId, bindingId, sourceOrder: version.sourceOrder, starts: 1, outcome: "committed",
          statementId, versionId: version.id } },
      nodes: [
        { path: [], span: selected.span, value: { kind: "number", value: expectedValue } },
        { path: [{ role: "left" }], span: selected.left.span, value: { kind: "number", value: 17 } },
        { path: [{ role: "right" }], span: selected.right.span, value: { kind: "number", value: 2 } }
      ]
    };
  expect(loopInspectionResult).toEqual(expected);
  const wrongPlan = { ...selector, exitSourceOrder: exitSourceOrder + 1 };
  expect(evaluateElements(fixture.elements, { ...options, loopInspectionSelector: wrongPlan }).loopInspectionResult)
    .toEqual({ selector: wrongPlan, status: "unavailable", reason: "not-provable" });
  const input = buildRustEvaluationInput(fixture.elements, options);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  try {
    const baseline = await rust.request(input);
    if (!baseline || typeof baseline !== "object" || Array.isArray(baseline)) throw new Error("Missing base native payload");
    expect(baseline).not.toHaveProperty("inspectionResult");
    const selectedInput = buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector: selector });
    expect(selectedInput).toEqual({ ...input, inspectionSelector: selector });
    const wire = await rust.request(selectedInput);
    expect(wire).toEqual({ ...baseline, inspectionResult: expected });
    const decoded = evaluationPayloadToResult(wire as Parameters<typeof evaluationPayloadToResult>[0]);
    expect(decoded.loopInspectionResult).toEqual(expected);
    expect(decoded.inspectionResult).toBeUndefined();
    const binder = { kind: "loop-binder", mode: "ordered", route: "ordered", ownerStatementId,
      ownerElementId, scopeId, iterationBindingId, bindingId: iterationBindingId, exitSourceOrder, templateSequence } as const;
    const binderExpected = expectedValue === undefined
      ? { selector: binder, status: "unavailable", reason: "not-provable" }
      : { selector: binder, status: "ok", value: { kind: "number", value: 5 },
          witness: { route: "ordered", ownerElementId, instanceElementId: ownerElementId, scopeId, iterationBindingId,
            iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed" } };
    expect(await rust.request({ ...input, inspectionSelector: binder })).toEqual({
      ...baseline, inspectionResult: binderExpected
    });
    expect(evaluateElements(fixture.elements, { ...options, loopInspectionSelector: binder }).loopInspectionResult)
      .toEqual(binderExpected);
    expect(await rust.request({ ...input, inspectionSelector: wrongPlan })).toEqual({
      ...baseline, inspectionResult: { selector: wrongPlan, status: "unavailable", reason: "not-provable" }
    });
    if (!geometry && max === 5) {
      for (const [index, value] of [[7, { kind: "boolean", value: false }], [8, { kind: "string", value: "" }]] as const) {
        const statementId = doc.statementMap.statementIdByStatementIndex?.get(index);
        const version = statementId && options.bindingVersions?.versionsById.get(statementId);
        if (!statementId || !version || !version.initializer) throw new Error("Missing ordered primitive");
        const name = { ...selector, kind: "loop-const-name", statementId, versionId: version.id,
          sourceOrder: version.sourceOrder, bindingId: version.bindingId,
          rootSpan: version.initializer.span, targetSpan: version.initializer.span } as const;
        const expected = { selector: name, status: "ok", ownerRoot: value,
          witness: { route: "ordered", ownerElementId, instanceElementId: ownerElementId, scopeId, iterationBindingId,
            iterationIndex: 0, rootInvocations: 1, iterationStarts: 1, terminal: "completed",
            producer: { scopeId, bindingId: version.bindingId, sourceOrder: version.sourceOrder, starts: 1,
              outcome: "committed", statementId, versionId: version.id } },
          nodes: [{ path: [], span: version.initializer.span, value }] };
        expect(await rust.request({ ...input, inspectionSelector: name })).toEqual({ ...baseline, inspectionResult: expected });
        expect(evaluateElements(fixture.elements, { ...options, loopInspectionSelector: name }).loopInspectionResult).toEqual(expected);
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it("#1946 loop requests reject failed and unreached producers but retain reached sibling values", async () => {
  const lines = [
    "nui 1", "for i in range(min: 5, max: 5, step: 1) {",
    "  const bad: number = 1 / (i - i)",
    "  const downstream: number = bad + 1",
    "  const seed: number = i + 12",
    "  const good: number = seed",
    "  const guard: boolean = i < 0 and i > 1",
    "  point Bad = coordinate(x: downstream, y: 0)",
    "  point Good = coordinate(x: good, y: if (guard) { 1 } else { 2 })",
    "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const compiled = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const normalTs = evaluateElements(fixture.elements, options);
  expect(normalTs.errors.length).toBeGreaterThan(0);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  const input = buildRustEvaluationInput(fixture.elements, options);
  try {
    const normalRust = await rust.request(input);
    if (!normalRust || typeof normalRust !== "object" || Array.isArray(normalRust)) throw new Error("Missing native baseline");
    expect(normalRust).not.toHaveProperty("inspectionResult");
    for (const [line, token, wanted] of [[2, "bad", undefined], [3, "downstream", undefined], [5, "good", 17],
      [6, ">", undefined], [6, "<", false]] as const) {
      const target = queryDslLoopEvaluationResult(compiled, { line, character: lines[line]!.indexOf(token) });
      if (!target) throw new Error(`Missing Source target: ${token}`);
      const { selector } = target;
      const { loopInspectionResult, ...ordinary } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector: selector });
      const selectedRust = await rust.request(buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector: selector }));
      if (!selectedRust || typeof selectedRust !== "object" || Array.isArray(selectedRust)) throw new Error("Missing selected payload");
      const { inspectionResult, ...ordinaryRust } = selectedRust as Record<string, unknown>;
      expect(ordinary).toEqual(normalTs);
      expect(ordinaryRust).toEqual(normalRust);
      expect(inspectionResult).toEqual(loopInspectionResult);
      if (wanted === undefined) expect(loopInspectionResult).toEqual({ selector, status: "unavailable", reason: "not-provable" });
      else {
        expect(loopInspectionResult).toMatchObject({ selector, status: "ok",
          witness: { producer: { starts: 1, outcome: "stable" } } });
        if (!loopInspectionResult || !("nodes" in loopInspectionResult)) throw new Error("Missing proved rows");
        expect(loopInspectionResult.nodes.map(row => row.value.value)).toEqual(
          token === "good" ? [17] : [false, 5, 0]
        );
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([false, true])("#1946 reads preceding drawable operands and proves each ordered template position (ordered=%s)", async ordered => {
  const lines = [
    "nui 1", "point Seed = coordinate(x: 9, y: 0)",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    "for i in range(min: 5, max: 5, step: 1) {",
    "  const a: number = Seed#x + i", "  point A = coordinate(x: a, y: 0)",
    "  const b: number = a * 2", "  point B = coordinate(x: b / 2, y: 10)",
    "  line AB = segment(start: A, end: B)", "  const c: number = b + a", "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  const compiled = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const ts = evaluateElements(fixture.elements, options);
  expect(ts.errors).toEqual([]);
  const names = ["A", "B", "AB"];
  const templateIds = names.map(name => fixture.elements.find(element => element.name === name)?.id);
  expect(templateIds.every(Boolean)).toBe(true);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  const input = buildRustEvaluationInput(fixture.elements, options);
  try {
    const raw = await rust.request(input);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Missing native baseline");
    const native = evaluationPayloadToResult(raw as Parameters<typeof evaluationPayloadToResult>[0]);
    for (const ordinary of [ts, native]) {
      expect(ordinary.errors).toEqual([]);
      const computed = templateIds.map(id => {
        const row = ordinary.forGroupGeneratedRows?.find(row => row.templateElementId === id);
        return row && ordinary.computedGeometry.get(row.generatedElementId);
      });
      expect(computed).toMatchObject([
        { kind: "point", x: 14, y: 0 }, { kind: "point", x: 14, y: 10 }, { kind: "line", length: 10 }
      ]);
    }
    let orderedSelector: Extract<NonNullable<Parameters<typeof evaluateElements>[1]>["loopInspectionSelector"], { route: "ordered" }> | undefined;
    for (const [name, wanted] of [["a", 14], ["b", 28], ["c", ordered ? 42 : undefined]] as const) {
      const line = lines.findIndex(text => text.startsWith(`  const ${name}:`));
      const target = queryDslLoopEvaluationResult(compiled, { line, character: 8 });
      if (!target) throw new Error("Missing loop Source selector");
      const { selector } = target;
      if (ordered) {
        if (selector.route !== "ordered") throw new Error("Missing real ordered plan");
        expect(selector.templateSequence.map(entry => entry.elementId)).toEqual(templateIds);
        orderedSelector = selector;
      } else expect(selector.route).toBe("generic");
      const { loopInspectionResult: tsCapture, ...tsNormal } = evaluateElements(fixture.elements, {
        ...options, loopInspectionSelector: selector
      });
      expect(tsNormal).toEqual(ts);
      expect(await rust.request(buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector: selector })))
        .toEqual({ ...raw, inspectionResult: tsCapture });
      if (wanted === undefined) expect(tsCapture).toEqual({ selector, status: "unavailable", reason: "not-provable" });
      else {
        expect(tsCapture).toMatchObject({ selector, status: "ok", ownerRoot: { kind: "number", value: wanted } });
        if (name === "a") {
          expect(tsCapture).toMatchObject({ nodes: [
            { path: [], value: { value: 14 } }, { path: [{ role: "left" }], value: { value: 9 } },
            { path: [{ role: "right" }], value: { value: 5 } }
          ] });
        }
      }
    }
    if (orderedSelector) {
      const sequence = orderedSelector.templateSequence;
      const [a, b, c] = sequence;
      const reordered = [{ ...a!, elementId: b!.elementId }, { ...b!, elementId: a!.elementId }, c!];
      for (const templateSequence of [sequence.slice(0, -1), reordered]) {
        const selector = { ...orderedSelector, templateSequence };
        const expected = { selector, status: "unavailable", reason: "not-provable" };
        expect(evaluateElements(fixture.elements, { ...options, loopInspectionSelector: selector }).loopInspectionResult).toEqual(expected);
        expect(await rust.request(buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector: selector })))
          .toEqual({ ...raw, inspectionResult: expected });
      }
    }
  } finally { await rust.dispose(); }
}, 60_000);

describe("#1946 S2a primitive collection producer admission", () => {
  const positives = (["number", "boolean", "string"] as const).flatMap(type =>
    [false, true].flatMap(alias => [false, true]
      // #2441 and #2442 track the pre-existing direct-consumer failures; these are only the positive cells.
      .filter(ordered => alias || (type !== "boolean" && !(type === "string" && ordered)))
      .map(ordered => ({ type, alias, ordered, cardinality: 1 }))));
  const controls = [false, true].flatMap(ordered => [0, 2].map(cardinality =>
    ({ type: "number" as const, alias: true, ordered, cardinality })));
  it.each([...positives, ...controls])("verifies the real typed carrier and generated output ($type, ordered=$ordered, alias=$alias, count=$cardinality)", async ({
    type, alias, ordered, cardinality
  }) => {
    const primitive = { number: 42, boolean: false, string: "" }[type];
    const value = { kind: type, value: primitive };
    const wanted = type === "string" ? { kind: "text", text: "" } :
      { kind: "point", x: type === "boolean" ? 3 : 42, y: 0 };
    const read = alias ? "v" : "item";
    const drawing = type === "string" ? `text P = label(text: ${read}, anchor: (0, 0))` :
      `point P = coordinate(x: ${type === "boolean" ? `if (${read}) { 7 } else { 3 }` : read}, y: 0)`;
    const lines = ["nui 1", ...(ordered ? [
      "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
      "  next unrelated = unrelated + 1", "}"
    ] : []), `const entries: ${type}[] = ${JSON.stringify(Array.from({ length: cardinality }, () => primitive))}`,
    "for item in entries {", ...(alias ? [`  const v: ${type} = item`] : []), `  ${drawing}`, "}"];
    const fixture = fixtureFromSource(lines.join("\n"), true);
    expect(fixture.compiled!.diagnostics).toEqual([]);
    const doc = fixture.compiled!.doc;
    const map = doc.statementMap;
    const index = lines.indexOf("for item in entries {");
    const owner = map.statementIdByStatementIndex?.get(index);
    const groupId = map.elementIdByStatementIndex.get(index);
    const entriesId = map.statementIdByStatementIndex?.get(index - 1);
    const templateId = map.elementIdByStatementIndex.get(index + (alias ? 2 : 1));
    if (!owner || !groupId || !entriesId || !templateId) throw new Error("Missing actual Source IDs");
    expect(map.statementIndexByStatementId?.get(owner)).toBe(index);
    expect(map.byElementId.get(groupId)?.statementIndex).toBe(index);
    const scopeId = `for:${owner}`;
    const binderId = `binding:iteration:${owner}`;
    const options = optionsFor(fixture);
    expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
    const wire = buildRustEvaluationInput(fixture.elements, options);
    expect(wire.elements.find(e => e.id === groupId)).toMatchObject({
      type: "forGroup", variableName: "item", iterationSource: "entries", iterationSourceValueId: entriesId,
      iterationSourceOrder: ordered ? 7 : 1, iterationElementValueType: { kind: type }, iterationElementType: { kind: type }
    });
    expect(wire).not.toHaveProperty("inspectionSelector");
    expect(Boolean(wire.bindingVersions)).toBe(ordered);
    expect(Boolean(wire.scalarProgram)).toBe(!ordered);
    const collections = ordered ? wire.bindingVersions?.collectionValues : wire.scalarProgram?.collectionValues;
    expect(collections?.find(entry => entry.valueId === entriesId)).toEqual({
      kind: "literal", valueId: entriesId,
      members: Array.from({ length: cardinality }, () => ({ kind: "literal", type: { kind: type }, value }))
    });
    const descriptor = options.forGroupMutationOwnerByElementId?.get(groupId);
    const wireOwner = wire.bindingVersions?.forGroupOwners.find(e => e.elementId === groupId);
    expect(Boolean(descriptor)).toBe(alias);
    expect(Boolean(wireOwner)).toBe(ordered && alias);
    const declared = alias ? map.statementIdByStatementIndex?.get(index + 1) : undefined;
    const bindingId = declared ? `binding:${declared}` : undefined;
    if (alias) {
      expect(declared).toBeTruthy();
      const initializer = { kind: "reference", name: "item", bindingId: binderId, type: { kind: type } };
      if (ordered) {
        const v = wire.bindingVersions!.versions.find(e => e.bindingId === bindingId)!;
        expect(wireOwner).toMatchObject({ ownerStatementId: owner, elementId: groupId, iterationBindingId: binderId, scopeId });
        expect(v).toMatchObject({ versionId: declared, statementId: declared, bindingId, scopeId, initializer,
          control: { ownerChain: [{ kind: "forGroup", ownerStatementId: owner, scopeId,
            exitSourceOrder: wireOwner!.exitSourceOrder }] } });
        const orders = wire.bindingVersions!.elementSourceOrders;
        expect(v.sourceOrder).toBeGreaterThan(orders.find(e => e.elementId === groupId)!.sourceOrder);
        const templateOrder = orders.find(e => e.elementId === templateId)!.sourceOrder;
        expect(templateOrder).toBeGreaterThan(v.sourceOrder);
        expect(wireOwner!.exitSourceOrder).toBeGreaterThan(templateOrder);
      } else {
        expect(wire.scalarProgram!.statements.find(e => e.bindingId === bindingId)).toMatchObject({
          scopeId, sourceOrder: index + 1, declaration: { initializer }
        });
      }
    } else {
      expect(binderId).toBe(`binding:iteration:${groupId}`);
    }
    const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing actual Rust snapshot");
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
    try {
      for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluateInput(wire)]) {
        expect(payload.errors).toEqual([]);
        expect(payload).not.toHaveProperty("inspectionResult");
        const rows = payload.forGroupGeneratedRows ?? [];
        expect(rows).toEqual(Array.from({ length: cardinality }, (_, i) => expect.objectContaining({
          templateElementId: templateId, generatedElementId: `${templateId}@${groupId}:${i}`,
          variableName: "item", variableValue: i, occurrencePath: [{ templateForGroupId: groupId, iterationIndex: i }]
        })));
        const actual = evaluationPayloadToResult(payload).computedGeometry;
        expect(rows.map(row => actual.get(row.generatedElementId))).toEqual(
          Array.from({ length: cardinality }, () => expect.objectContaining(wanted)));
        if (wireOwner && cardinality > 0) {
          expect(payload.computedScalarBindingVersions).toContainEqual(expect.objectContaining({
            statementId: declared, versionId: declared, bindingId, status: "executed",
            evaluation: { status: "ok", type: { kind: type }, value }
          }));
        }
        // The observable committed version is not a per-frame start/resume/retirement trace.
      }
    } finally { rust.dispose(); }
  }, 60_000);
});

const inspectedCollectionCases = (["number", "boolean", "string"] as const).flatMap(type =>
  [false, true].flatMap(ordered => (type === "number" ? [false, true] : [true])
    .map(alias => ({ type, ordered, alias }))));
it.each(inspectedCollectionCases)("#1946 S2b returns the prepared $type collection value, not its ordinal (ordered=$ordered, alias=$alias)", async ({ type, ordered, alias }) => {
  const primitive = { number: 42, boolean: false, string: "" }[type];
  const read = { number: "local", boolean: "if (local) { 7 } else { 3 }",
    string: 'if (local == "") { 11 } else { 13 }' }[type];
  const lines = [
    "nui 1",
    ...(ordered ? ["for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {",
      "  next total = total + 1", "}"] : []),
    `const entries: ${type}[] = ${JSON.stringify([primitive])}`,
    "for item in entries {",
    ...(alias ? [`  const local: ${type} = item`] : []),
    `  point P = coordinate(x: ${alias ? read : "item"}, y: 0)`,
    "}"
  ];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const options = optionsFor(fixture);
  expect(canUseRustEvaluationForElements(fixture.elements, options)).toBe(true);
  const ordinaryTs = evaluateElements(fixture.elements, options);
  expect(ordinaryTs.errors).toEqual([]);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  const header = lines.indexOf("for item in entries {");
  const oracle = { kind: type, value: primitive };
  const expectedRoute = ordered && alias ? "ordered" : "generic";
  try {
    const ordinaryRust = await rust.request(buildRustEvaluationInput(fixture.elements, options));
    expect(ordinaryRust).not.toHaveProperty("inspectionResult");
    const selections: Array<readonly [number, string]> = [[header, "item"]];
    if (alias) selections.push([header + 1, "local"], [header + 1, "item"]);
    for (const [line, token] of selections) {
      const target = queryDslLoopEvaluationResult(fixture.compiled!.doc, { line, character: lines[line]!.indexOf(token) });
      expect(target?.selector.route, `Source selection for ${token} at line ${line}`).toBe(expectedRoute);
      if (!target) throw new Error("Missing proved collection target");
      const loopInspectionSelector = target.selector;
      const { loopInspectionResult, ...ts } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector });
      expect(ts).toEqual(ordinaryTs);
      const selected = await rust.request(buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector }));
      if (!selected || typeof selected !== "object" || Array.isArray(selected)) throw new Error("Missing selected native payload");
      const { inspectionResult, ...ordinary } = selected as Record<string, unknown>;
      expect(ordinary).toEqual(ordinaryRust);
      expect(inspectionResult).toEqual(loopInspectionResult);
      expect(loopInspectionResult).toMatchObject({ status: "ok", witness: { iterationIndex: 0, terminal: "completed" },
        ...(line === header ? { value: oracle } : { ownerRoot: oracle }) });
      expect(readDslLoopEvaluationResult(fixture.compiled!.doc, target, loopInspectionResult)?.value).toEqual(oracle);
    }
  } finally { await rust.dispose(); }
}, 60_000);

const collectionRefusalCases = [false, true].flatMap(ordered => [0, 1, 2].map(count => ({ ordered, count })));
it.each(collectionRefusalCases)("#1946 S2b withholds ambiguous/incorrect collection evidence (ordered=$ordered, count=$count)", async ({ ordered, count }) => {
  const lines = ["nui 1", ...(ordered ? [
    "for j in range(min: 0, max: 0, step: 1) carry total: number = 0 {", "  next total = total + 1", "}"
  ] : []), `const entries: number[] = ${JSON.stringify(Array.from({ length: count }, () => 42))}`,
  "for item in entries {", "  const local: number = item", "  point P = coordinate(x: local, y: 0)", "}"];
  const fixture = fixtureFromSource(lines.join("\n"), true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const line = lines.indexOf("for item in entries {");
  const options = optionsFor(fixture);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("Missing immutable Rust stdio snapshot");
  const rust = new RustEvaluationProcess(binary);
  const target = queryDslLoopEvaluationResult(fixture.compiled!.doc, { line, character: 4 });
  if (!target?.selector.collection) throw new Error("Missing the compiler collection identity");
  const { selector } = target;
  const collection = selector.collection;
  const ordinaryTs = evaluateElements(fixture.elements, options);
  expect(ordinaryTs.errors).toEqual([]);
  try {
    const ordinaryRust = await rust.request(buildRustEvaluationInput(fixture.elements, options));
    const deniedSelectors = count !== 1 ? [selector] : [
      { ...selector, collection: { ...collection, valueId: "wrong-collection" } },
      { ...selector, collection: { ...collection, sourceOrder: collection.sourceOrder + 1 } },
      { ...selector, collection: { ...collection, elementType: "string" as const } }
    ];
    for (const loopInspectionSelector of deniedSelectors) {
      const { loopInspectionResult, ...ts } = evaluateElements(fixture.elements, { ...options, loopInspectionSelector });
      const selected = await rust.request(buildRustEvaluationInput(fixture.elements, { ...options, loopInspectionSelector }));
      if (!selected || typeof selected !== "object" || Array.isArray(selected)) throw new Error("Missing selected native payload");
      const { inspectionResult, ...ordinary } = selected as Record<string, unknown>;
      expect(ts).toEqual(ordinaryTs);
      expect(ordinary).toEqual(ordinaryRust);
      const denied = { selector: loopInspectionSelector, status: "unavailable", reason: "not-provable" };
      expect(loopInspectionResult).toEqual(denied);
      expect(inspectionResult).toEqual(denied);
    }
  } finally { await rust.dispose(); }
}, 60_000);

it.each([false, true])("#1946 S3a observes actual nested range identity through canonical Rust stdio and Source rows (ordered=%s)", async ordered => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string" || !isAbsolute(binary)) throw new Error("missing immutable Rust stdio binary");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  const cases = [
    { outerEnd: 10, innerEnd: 5, expression: "outer + inner", succeeds: true },
    { outerEnd: 11, innerEnd: 5, expression: "outer + inner", succeeds: false },
    { outerEnd: 11, innerEnd: 5, expression: "inner + 0", succeeds: false },
    { outerEnd: 10, innerEnd: 6, expression: "outer + inner", succeeds: false },
    { outerEnd: 11, innerEnd: 6, expression: "outer + inner", succeeds: false },
    { outerEnd: 10, innerEnd: 4, expression: "outer + inner", succeeds: false },
    { outerEnd: 10, innerEnd: 5, expression: "1 / (outer - 10)", succeeds: false }
  ];
  try {
    for (const scenario of cases) {
      const prefix = ["nui 1", ...(ordered ? [
        "for j in range(min: 0, max: 0, step: 1) carry unrelated: number = 0 {",
        "  next unrelated = unrelated + 1", "}"
      ] : [])];
      const inner = "  for inner in range(min: 5, max: " + scenario.innerEnd + ", step: 1) {";
      const constant = "    const local: number = " + scenario.expression;
      const f = fixtureFromSource([...prefix, "for outer in range(min: 10, max: " + scenario.outerEnd + ", step: 1) {",
        inner, constant, "    point P = coordinate(x: local, y: 1)", "  }", "}"].join("\n"), true);
      const options = optionsFor(f);
      const compiled = f.compiled!.doc;
      const baseline = await rust.evaluateInput(buildRustEvaluationInput(f.elements, options));
      expect(baseline.inspectionResult).toBeUndefined();
      for (const [line, character, value] of [
        [prefix.length + 1, inner.indexOf("inner"), 5],
        [prefix.length + 2, constant.indexOf("local"), 15],
        [prefix.length + 2, constant.indexOf(scenario.expression.includes("/") ? "/" : "+"), 15],
        ...(scenario.succeeds ? [
          [prefix.length + 2, constant.indexOf("outer"), 10],
          [prefix.length + 2, constant.indexOf("inner"), 5]
        ] : [])
      ]) {
        const target = queryDslLoopEvaluationResult(compiled, { line, character });
        if (!target?.selector.ancestor) throw new Error("missing canonical nested Source target");
        expect(target.selector.route).toBe(ordered ? "ordered" : "generic");
        const loopInspectionSelector = target.selector;
        const input = buildRustEvaluationInput(f.elements, { ...options, loopInspectionSelector });
        expect(input.inspectionSelector).toEqual(loopInspectionSelector);
        const native = await rust.evaluateInput(input);
        const { inspectionResult, ...ordinary } = native;
        expect(ordinary).toEqual(baseline);
        const result = evaluationPayloadToResult(native).loopInspectionResult;
        const reference = evaluateElements(f.elements, { ...options, loopInspectionSelector }).loopInspectionResult;
        expect(result).toEqual(reference);
        if (scenario.succeeds || (scenario.expression.includes("/") && line === prefix.length + 1)) {
          expect(readDslLoopEvaluationResult(compiled, target, result)).toMatchObject({
            value: { kind: "number", value }
          });
          const forged = { ...loopInspectionSelector, ancestor: {
            ...loopInspectionSelector.ancestor, scopeId: "for:wrong"
          } };
          const mismatched = await rust.evaluateInput(buildRustEvaluationInput(f.elements, {
            ...options, loopInspectionSelector: forged
          }));
          const { inspectionResult: rejected, ...forgedOrdinary } = mismatched;
          expect(forgedOrdinary).toEqual(baseline);
          expect(rejected).toEqual({ selector: forged, status: "unavailable", reason: "not-provable" });
        } else {
          expect(inspectionResult).toEqual({ selector: loopInspectionSelector, status: "unavailable", reason: "not-provable" });
          expect(readDslLoopEvaluationResult(compiled, target, result)).toBeNull();
        }
      }
    }
  } finally { await rust.dispose(); }
}, 30_000);

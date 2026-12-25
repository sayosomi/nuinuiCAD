// @vitest-environment node
import "./sparseConversionCases";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, planCoordinateOffsetConversion, planXyOffsetToPolar, type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { proveCoordinateOffsetConversion } from "../src/geometry/coordinateOffsetConversionProof";
import { evaluateElements } from "../src/geometry/evaluate";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw Error("expected exact production Rust stdio");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
});
afterAll(() => rust?.dispose());
const fixture = [
  "nui 1", "const height: number = 8", "point Base = coordinate(x: 10, y: 20)",
  "point Target = coordinate(x: Base#x - 10, y: Base#y + height / 2)",
  "point Dependent = offset(from: Target, dx: 1, dy: 0)", ""
].join("\n");

const plan = (raw: string, direction: CoordinateOffsetDirection, roles: true = true) => {
  const document = compileFreshCanonicalText(raw, roles);
  if (document.status === "fatal") throw Error(JSON.stringify(document.diagnostics));
  const caret = raw.indexOf("point Target") + "point ".length;
  const result = planCoordinateOffsetConversion({
    normalizedSource: raw, sourceRevision: document.doc.spans.sourceMap.sourceRevision
  }, document.doc, caret, caret, direction);
  expect(result.status).toBe("planned");
  if (result.status !== "planned") throw Error(JSON.stringify(result));
  return result.plan;
};

it("proves the root point and its downstream geometry, with changing inputs and a reverse conversion", async () => {
  const forward = plan(fixture, "to-offset");
  const rewritten = forward.candidate.spans.sourceMap.source;
  const reverse = plan(rewritten, "to-coordinate");
  for (const change of [forward, reverse]) {
    let count = 0;
    expect(await proveCoordinateOffsetConversion(change, frame => {
      count += 1;
      return rust.evaluateInput(frame);
    }, () => true)).toBe("proven");
    expect(count).toBe(2);
  }
  for (const [text, x, y] of [[rewritten, 0, 24], [rewritten.replace("x: 10, y: 20", "x: 30, y: 40")
    .replace("height: number = 8", "height: number = 12"), 20, 46]] as const) {
    const compiled = compileFreshCanonicalText(text, true);
    if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
    const prepared = prepareRustEvaluation(compiled.doc.document.elements, buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
    expect([...result!.computedGeometry.values()].find(element => element.name === "Target")).toMatchObject({ x, y });
    expect([...result!.computedGeometry.values()].find(element => element.name === "Dependent")).toMatchObject({ x: x + 1, y });
  }
}, 25_000);

it.each([
  ["point Base = coordinate(x: 10, y: 20)", "Base", 13, 24],
  ["line Base = segment(start: (10, 20), end: (30, 40))", "Base#end", 33, 44],
  ["arc Base = arc(center: (10, 20), radius: 5, start: 0, end: 90)", "Base#center", 13, 24],
  ["const Points: point[] = [(10, 20), (30, 40)]\nconst i: number = 1", "Points[i]", 33, 44],
  [["module Shape() {", "  point Anchor = coordinate(x: 30, y: 40)", "  export { Anchor: Anchor }", "}",
    "instance One = Shape()"].join("\n"), "One.Anchor", 33, 44]
] as const)("round-trips authored XY from %s through the real runtime", async (owner, base, x, y) => {
  const axes = base === "Base#center" ? "Base#centerPoint" : base;
  const text = ["nui 1", owner, `point Target = coordinate(x: ${axes}#x + 3, y: ${axes}#y + 4)`].join("\n");
  const forward = plan(text, "to-offset", true);
  expect(forward.candidate.spans.sourceMap.source).toContain(`offset(from: ${base},`);
  const reverse = plan(forward.candidate.spans.sourceMap.source, "to-coordinate", true);
  expect(reverse.candidate.spans.sourceMap.source).toContain(`${axes}#x + 3`);
  expect(reverse.candidate.spans.sourceMap.source).toContain(`${axes}#y + 4`);
  for (const { candidate } of [forward, reverse]) {
    const options = buildEvaluationOptions({ compiledDocument: candidate, evaluationLimitIndex: undefined });
    const prepared = prepareRustEvaluation(candidate.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const rustResult = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    const tsResult = evaluateElements(candidate.document.elements, options);
    const id = candidate.document.elements.find(element => element.name === "Target")!.id;
    for (const result of [tsResult, rustResult!]) {
      expect(result.errors).toEqual([]);
      expect(result.computedGeometry.get(id)).toMatchObject({ kind: "point", x, y });
    }
  }
});

it("does not exchange an exact indexed dependency for an eager literal point", () => {
  const roles = true;
  const marker = "#";
  const source = ["nui 1", "const Points: point[] = [(10, 20), (30, 40)]",
    `point Target = coordinate(x: Points[1]${marker}x + 3, y: Points[1]${marker}y + 4)`].join("\n");
  const doc = compileFreshCanonicalText(source, roles);
  if (doc.status === "fatal") throw Error(JSON.stringify(doc.diagnostics));
  const caret = source.indexOf("point Target") + "point ".length;
  expect(planCoordinateOffsetConversion({ normalizedSource: source, sourceRevision: doc.doc.spans.sourceMap.sourceRevision },
    doc.doc, caret, caret, "to-offset")).toEqual({ status: "rejected", reason: "proof" });
});

it("cannot authorize a stale plan after the first request", async () => {
  const forward = plan(fixture, "to-offset");
  let count = 0;
  expect(await proveCoordinateOffsetConversion(forward, frame => {
    count++;
    return rust.evaluateInput(frame);
  }, () => count === 0)).toBe("stale");
  expect(count).toBe(1);
});

it.each([
  ["immutable point alias", [
    "const Origin: point = coordinate(x: 10, y: 20)",
    "const Base: point = Origin",
    "point Target = coordinate(x: Base#x + 3, y: Base#y - 4)"
  ], "Base", 13, 16],
  ["line start", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge#start#x + 3, y: Edge#start#y + 4)"
  ], "Edge#start", 13, 24],
  ["arc center", [
    "arc Arc = arc(center: (10, 20), radius: 10, start: 0, end: 90)",
    "point Target = coordinate(x: Arc#centerPoint#x + 3, y: Arc#centerPoint#y + 4)"
  ], "Arc#center", 13, 24],
  ["start after reversal", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "reverse Edge()",
    "point Target = coordinate(x: Edge#start#x + 3, y: Edge#start#y + 4)"
  ], "Edge#start", 33, 44],
  ["start before reversal", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge#start#x + 3, y: Edge#start#y + 4)",
    "reverse Edge()"
  ], "Edge#start", 13, 24],
  ["line end", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge#end#x + 3, y: Edge#end#y + 4)"
  ], "Edge#end", 33, 44]
] as const)("preserves the canonical %s in both directions through Rust", async (_label, rows, anchor, x, y) => {
  const source = ["nui 1", ...rows, "point Dependent = offset(from: Target, dx: 1, dy: 0)"].join("\n");
  const forward = plan(source, "to-offset");
  expect(forward.candidate.spans.sourceMap.source).toContain(`from: ${anchor},`);
  const reverse = plan(forward.candidate.spans.sourceMap.source, "to-coordinate");
  for (const change of [forward, reverse]) {
    expect(await proveCoordinateOffsetConversion(change, input => rust.evaluateInput(input), () => true)).toBe("proven");
    const compiledDocument = change.candidate;
    const options = buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined });
    const prepared = prepareRustEvaluation(compiledDocument.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const out = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect([...out!.computedGeometry.values()].find(g => g.name === "Target")).toMatchObject({ x, y });
    expect([...out!.computedGeometry.values()].find(g => g.name === "Dependent")).toMatchObject({ x: x + 1, y });
  }
});


it.each([
  ["local point", [
    "point Base = coordinate(x: 90, y: 99)",
    "module M(h: number) {",
    "  point Base = coordinate(x: 10, y: 20)",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + h)",
    "  export { Target: Target }",
    "}",
    "instance One = M(h: 4)",
    "instance Two = M(h: 8)"
  ], [[13, 24], [13, 28]]],
  ["Module-local immutable alias", [
    "module M(h: number) {",
    "  const Origin: point = coordinate(x: 10, y: 20)",
    "  const Base: point = Origin",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + h)",
    "  export { Target: Target }",
    "}",
    "instance One = M(h: 4)",
    "instance Two = M(h: 8)"
  ], [[13, 24], [13, 28]]],
  ["authored point inside a statement for", [
    "point P = coordinate(x: 10, y: 20)",
    "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]",
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Target = coordinate(x: Points[each]#x + 3, y: Points[each]#y + 4)",
    "}"
  ], [[13, 24], [33, 44]]],
  ["point parameter", [
    "module M(Base: point, h: number) {",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + h)",
    "  export { Target: Target }",
    "}",
    "instance One = M(Base: (10, 20), h: 4)",
    "instance Two = M(Base: (30, 40), h: 8)"
  ], [[13, 24], [33, 48]]],
  ["point parameter with mixed drawable and immutable callers", [
    "module M(Base: point) {",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + 4)",
    "  export { Target: Target }",
    "}",
    "const First: point = coordinate(x: 10, y: 20)",
    "point Second = coordinate(x: 30, y: 40)",
    "instance One = M(Base: First)",
    "instance Two = M(Base: Second)"
  ], [[13, 24], [33, 44]]],
  ["point parameter with two independent immutable callers", [
    "module M(Base: point) {",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + 4)",
    "  export { Target: Target }",
    "}",
    "const First: point = coordinate(x: 10, y: 20)",
    "const Second: point = coordinate(x: 30, y: 40)",
    "instance One = M(Base: First)",
    "instance Two = M(Base: Second)"
  ], [[13, 24], [33, 44]]],
  ["indexed point collection", [
    "point P = coordinate(x: 10, y: 20)",
    "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]",
    "const i: number = 0",
    "point Target = coordinate(x: Points[i + 1]#x + 3, y: Points[i + 1]#y + 4)"
  ], [[33, 44]]],
  ["indexed generated point", [
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Mark = coordinate(x: 10 + each * 20, y: 20 + each * 20)",
    "}",
    "const i: number = 0",
    "point Target = coordinate(x: Mark[i + 1]#x + 3, y: Mark[i + 1]#y + 4)"
  ], [[33, 44]]],
  ["Module line parameter start", [
    "module M(Edge: line) {",
    "  point Target = coordinate(x: Edge#start#x + 3, y: Edge#start#y + 4)",
    "  export { Target: Target }",
    "}",
    "line First = segment(start: (10, 20), end: (0, 0))",
    "line Second = segment(start: (30, 40), end: (1, 1))",
    "instance One = M(Edge: First)",
    "instance Two = M(Edge: Second)"
  ], [[13, 24], [33, 44]]],
  ["Module exported line start", [
    "module M(Base: point) {",
    "  line Edge = segment(start: Base, end: (1, 1))",
    "  export { Edge: Edge }",
    "}",
    "instance One = M(Base: (30, 40))",
    "point Target = coordinate(x: One.Edge#start#x + 3, y: One.Edge#start#y + 4)"
  ], [[33, 44]]],
  ["Module exported immutable point", [
    "module M() {",
    "  const Anchor: point = coordinate(x: 10, y: 20)",
    "  export { Anchor: Anchor }",
    "}",
    "instance One = M()",
    "point Target = coordinate(x: One.Anchor#x + 3, y: One.Anchor#y + 4)"
  ], [[13, 24]]],
  ["local export", [
    "module M(Base: point) {",
    "  point Anchor = coordinate(x: Base#x, y: Base#y)",
    "  export { Anchor: Anchor }",
    "}",
    "instance One = M(Base: (10, 20))",
    "instance Two = M(Base: (30, 40))",
    "point Target = coordinate(x: Two.Anchor#x + 3, y: Two.Anchor#y + 4)"
  ], [[33, 44]]]
] as const)("retains exact %s geometry for both directions and all instances", async (_label, rows, expected) => {
  const forward = plan(["nui 1", ...rows].join("\n"), "to-offset");
  const reverse = plan(forward.candidate.spans.sourceMap.source, "to-coordinate");
  for (const change of [forward, reverse]) {
    expect(await proveCoordinateOffsetConversion(change, input => rust.evaluateInput(input), () => true)).toBe("proven");
    const compiledDocument = change.candidate;
    const options = buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined });
    const prepared = prepareRustEvaluation(compiledDocument.document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const out = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    const reference = evaluateElements(compiledDocument.document.elements, options);
    for (const evaluation of [out!, reference]) {
      expect(evaluation.errors).toEqual([]);
      const targets = new Set(compiledDocument.moduleMaterialization?.executionStatements
        .filter(row => row.sourceStatementId === change.statementId).map(row => row.runtimeElementId) ?? []);
      const template = compiledDocument.statementMap.elementIdByStatementIndex.get(change.statementIndex);
      if (template) targets.add(template);
      for (const row of evaluation.forGroupGeneratedRows ?? []) {
        if (targets.has(row.templateElementId)) targets.add(row.generatedElementId);
      }
      expect([...evaluation.computedGeometry].flatMap(([id, g]) =>
        targets.has(id) && g.kind === "point" ? [[g.x, g.y]] : []
      ).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual(expected);
    }
  }
});

it("retains the exact point exported by a saved imported Module through both directions", async () => {
  const roles = true;
  const selected = "Second.Anchor";
  const marker = "#";
  const source = [
    "nui 1", 'import "./library.nui" as lib',
    "instance First = lib::Shape(Base: (10, 20))",
    "instance Second = lib::Shape(Base: (30, 40))",
    `point Target = coordinate(x: ${selected}${marker}x + 3, y: ${selected}${marker}y + 4)`
  ].join("\n");
  const library = [
    "nui 1", "export module Shape(Base: point) {",
    `  point Anchor = coordinate(x: Base${marker}x, y: Base${marker}y)`, "  export { Anchor: Anchor }", "}"
  ].join("\n");
  const rootId = documentIdFromHost("/issue2232/root.nui");
  const libraryId = documentIdFromHost("/issue2232/library.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: source, sourceRevision: 1 },
    loader: { async loadSavedDependency() {
      return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: libraryId, normalizedSource: library,
        savedSourceFingerprint: savedSourceFingerprintFromHost("issue2232-library")
      } };
    } },
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: roles
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(rootId)!.artifact;
  let compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
    stagedRootScalarReferenceRoles: roles,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: roles }))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  for (const direction of ["to-offset", "to-coordinate"] as const) {
    const raw = compiled.spans.sourceMap.source;
    const caret = raw.indexOf("point Target") + "point ".length;
    const proposal = planCoordinateOffsetConversion({
      normalizedSource: raw, sourceRevision: compiled.spans.sourceMap.sourceRevision
    }, compiled, caret, caret, direction);
    expect(proposal.status).toBe("planned");
    if (proposal.status !== "planned") throw Error(JSON.stringify(proposal));
    expect(await proveCoordinateOffsetConversion(proposal.plan, input => rust.evaluateInput(input), () => true)).toBe("proven");
    const candidate = proposal.plan.candidate;
    const next = candidate.spans.sourceMap.source;
    expect(next).toContain(direction === "to-offset" ? `offset(from: ${selected},` : `x: ${selected}${marker}x + 3`);
    expect(next.slice(0, next.indexOf("point Target"))).toBe(raw.slice(0, raw.indexOf("point Target")));
    expect(candidate.moduleRuntimeContext?.rootDocumentId).toBe(rootId);
    expect(candidate.moduleRuntimeContext?.graph.nodes.get(libraryId)).toBe(graph.nodes.get(libraryId));
    const prepared = prepareRustEvaluation(candidate.document.elements,
      buildEvaluationOptions({ compiledDocument: candidate, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const out = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
    expect([...out!.computedGeometry.values()].find(g => g.name === "Target")).toMatchObject({ x: 33, y: 44 });
    compiled = candidate;
  }
});

it("does not authorize a selected collection occurrence outside the runtime range", async () => {
  const source = [
    "nui 1", "point P = coordinate(x: 10, y: 20)", "const Points: point[] = [P]", "const i: number = 3",
    "point Target = coordinate(x: Points[i]#x + 3, y: Points[i]#y + 4)"
  ].join("\n");
  const result = compileFreshCanonicalText(source, true);
  if (result.status === "fatal") {
    expect(result.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
    return;
  }
  const caret = source.indexOf("Target");
  const proposal = planCoordinateOffsetConversion({
    normalizedSource: source, sourceRevision: result.doc.spans.sourceMap.sourceRevision
  }, result.doc, caret, caret, "to-offset");
  if (proposal.status === "planned") {
    expect(await proveCoordinateOffsetConversion(proposal.plan, input => rust.evaluateInput(input), () => true)).toBe("runtime-mismatch");
  } else {
    expect(proposal).toEqual({ status: "rejected", reason: "proof" });
  }
});

it.each([
  ["immutable backing", [
    "const Origin: point = coordinate(x: 10, y: 20)", "const Base: point = Origin",
    "point Target = coordinate(x: Base#x + 3, y: Base#y - 4)"
  ], "x: 10, y: 20", "x: 30, y: 40", [[13, 16], [33, 36]]],
  ["typed collection index", [
    "point P = coordinate(x: 10, y: 20)", "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]", "const i: number = 0",
    "point Target = coordinate(x: Points[i]#x + 3, y: Points[i]#y + 4)"
  ], "const i: number = 0", "const i: number = 1", [[13, 24], [33, 44]]],
  ["typed generated index", [
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Mark = coordinate(x: 10 + each * 20, y: 20 + each * 20)", "}",
    "const i: number = 0", "point Target = coordinate(x: Mark[i]#x + 3, y: Mark[i]#y + 4)"
  ], "const i: number = 0", "const i: number = 1", [[13, 24], [33, 44]]]
] as const)("retains live %s changes, not just the value at conversion time", async (_label, rows, from, to, expected) => {
  const source = ["nui 1", ...rows].join("\n");
  const forward = plan(source, "to-offset");
  const reverse = plan(forward.candidate.spans.sourceMap.source, "to-coordinate");
  for (const form of [forward.candidate, reverse.candidate]) {
    for (const [input, answer] of [[form.spans.sourceMap.source, expected[0]],
      [form.spans.sourceMap.source.replace(from, to), expected[1]]] as const) {
      const compiled = compileFreshCanonicalText(input, true);
      if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
      const options = buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined });
      const prepared = prepareRustEvaluation(compiled.doc.document.elements, options);
      expect(prepared.rustEligible).toBe(true);
      const actual = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
      const reference = evaluateElements(compiled.doc.document.elements, options);
      const id = compiled.doc.document.elements.find(element => element.name === "Target")!.id;
      for (const evaluation of [actual!, reference]) {
        expect(evaluation.errors).toEqual([]);
        expect(evaluation.computedGeometry.get(id)).toMatchObject({ x: answer[0], y: answer[1] });
      }
    }
  }
});

const compileLocal = (source: string) => {
  const value = compileFreshCanonicalText(source, true);
  if (value.status === "fatal") throw Error(JSON.stringify(value.diagnostics));
  return value.doc;
};

const compareTargetPoints = async (
  compiledDocument: ReturnType<typeof compileDslDocument>, expected: readonly (readonly number[])[],
  owner?: { documentId: string; statementId: string }
) => {
  if (!compiledDocument.document || !compiledDocument.statementMap) throw Error("missing canonical evaluation input");
  const options = buildEvaluationOptions({ compiledDocument, evaluationLimitIndex: undefined });
  const prepared = prepareRustEvaluation(compiledDocument.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const reference = evaluateElements(compiledDocument.document.elements, options);
  const actual = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
  for (const result of [reference, actual!]) {
    expect(result.errors).toEqual([]);
    const targetIndex = compiledDocument.statements.findIndex(statement => statement.kind === "element" && statement.name === "Target");
    const template = compiledDocument.statementMap.elementIdByStatementIndex.get(targetIndex);
    const ids = new Set<string>();
    if (template) ids.add(template);
    const statementId = compiledDocument.statementMap.statementIdByStatementIndex?.get(targetIndex);
    for (const row of compiledDocument.moduleMaterialization?.executionStatements ?? []) {
      if (owner
        ? row.origin?.sourceDocumentId === owner.documentId && row.sourceStatementId === owner.statementId
        : row.sourceStatementId === statementId) ids.add(row.runtimeElementId);
    }
    for (const row of result.forGroupGeneratedRows ?? []) {
      if (ids.has(row.templateElementId)) ids.add(row.generatedElementId);
    }
    expect([...result.computedGeometry].flatMap(([id, point]) =>
      point.kind === "point" && ids.has(id) ? [[point.x, point.y]] : []
    ).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual(expected);
  }
};

it("refuses unproved bare-axis copying and preserves +0 for an omitted delta after live signed-zero change", async () => {
  const start = ["nui 1", "const v: number = 1", "point Base = coordinate(x: -1 * v, y: 20)"].join("\n");
  const copy = start + "\npoint Target = coordinate(x: Base#x, y: Base#y + 4)";
  const offset = start + "\npoint Target = offset(from: Base, dy: 4)";
  const read = compileLocal(copy);
  const caret = copy.indexOf("Target");
  expect(planCoordinateOffsetConversion({ normalizedSource: copy, sourceRevision: read.spans.sourceMap.sourceRevision },
    read, caret, caret, "to-offset")).toEqual({ status: "rejected", reason: "base" });
  const reverse = plan(offset, "to-coordinate");
  const rewritten = reverse.candidate.spans.sourceMap.source;
  expect(rewritten).toContain("x: Base#x + 0");
  const again = plan(rewritten, "to-offset");
  expect(again.candidate.spans.sourceMap.source).toContain("dx: 0");
  for (const source of [offset, rewritten, again.candidate.spans.sourceMap.source]) {
    await compareTargetPoints(compileLocal(source), [[-1, 24]]);
    await compareTargetPoints(compileLocal(source.replace("number = 1", "number = 0")), [[+0, 24]]);
  }
  await compareTargetPoints(compileLocal(copy.replace("number = 1", "number = 0")), [[-0, 24]]);
});

it.each([
  ["local drawable", "h: number", ["  point Base = coordinate(x: h * 2, y: 20)"],
    "h: 4", "h: 8", "h: 12", [[11, 24], [19, 28]], [[19, 28], [27, 32]]],
  ["point parameter", "Base: point, h: number", [],
    "Base: (10, 20), h: 4", "Base: (30, 40), h: 8", "Base: (50, 60), h: 12",
    [[13, 24], [33, 48]], [[33, 48], [53, 72]]]
] as const)("converts the unused %s definition and follows later caller changes in both forms",
  async (_scope, params, definitions, first, second, changed, expected, afterChange) => {
    const source = ["nui 1", `export module Marker(${params}) {`, ...definitions,
      "  point Target = coordinate(x: Base#x + 3, y: Base#y + h)", "  export { Target: Target }", "}"].join("\n");
    const offset = plan(source, "to-offset");
    const inverse = plan(offset.candidate.spans.sourceMap.source, "to-coordinate");
    for (const form of [offset.candidate, inverse.candidate]) {
      expect(form.moduleMaterialization?.executionStatements ?? []).toHaveLength(0);
      const base = form.spans.sourceMap.source;
      for (const [argument, answer] of [[first, expected], [changed, afterChange]] as const) {
        const spawned = base + `\ninstance One = Marker(${argument})\ninstance Two = Marker(${second})`;
        await compareTargetPoints(compileLocal(spawned), answer);
      }
    }
  });

it.each([
  ["Points", ["point P = coordinate(x: 10, y: 20)", "point Q = coordinate(x: 30, y: 40)", "const Points: point[] = [P, Q]"]],
  ["Mark", ["for each in range(min: 0, max: 1, step: 1) {",
    "  point Mark = coordinate(x: 10 + each * 20, y: 20 + each * 20)", "}"]]
] as const)("retains grouped %s indices bound to the inner same-name loop variable", async (name, rows) => {
  const source = ["nui 1", ...rows, "const i: number = 1", "for i in range(min: 0, max: 1, step: 1) {",
    `  point Target = coordinate(x: ${name}[i]#x + 3, y: ${name}[(i)]#y + 4)`, "}"].join("\n");
  const offset = plan(source, "to-offset");
  const reverse = plan(offset.candidate.spans.sourceMap.source, "to-coordinate");
  for (const change of [offset, reverse]) {
    expect(await proveCoordinateOffsetConversion(change, frame => rust.evaluateInput(frame), () => true)).toBe("proven");
    await compareTargetPoints(change.candidate, [[13, 24], [33, 44]]);
  }
});

const compileSavedGraph = async (file: string, source: string, saved: Readonly<Record<string, string>>) => {
  const id = documentIdFromHost("/issue2232/" + file);
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: id, normalizedSource: source, sourceRevision: 7 },
    loader: { async loadSavedDependency(_importer, relativePath) {
      const filename = relativePath.replace(/^\.\//, "");
      const normalizedSource = saved[filename];
      if (normalizedSource === undefined) throw Error("unexpected file " + filename);
      return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost("/issue2232/" + filename), normalizedSource,
        savedSourceFingerprint: savedSourceFingerprintFromHost(filename + "\n" + normalizedSource)
      } };
    } },
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(id)!.artifact;
  const compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 7,
    stagedRootScalarReferenceRoles: true,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true }))
  });
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  if (!compiled.document || !compiled.statementMap?.statementIdByStatementIndex) throw Error("missing canonical graph");
  return { compiled, graph, id };
};

const planGraph = (compiled: Awaited<ReturnType<typeof compileSavedGraph>>["compiled"], direction: CoordinateOffsetDirection) => {
  const source = compiled.spans.sourceMap.source;
  const caret = source.indexOf("point Target") + "point ".length;
  const snapshot = { normalizedSource: source, sourceRevision: compiled.spans.sourceMap.sourceRevision };
  expect(planCoordinateOffsetConversion({ ...snapshot, sourceRevision: snapshot.sourceRevision + 1 },
    compiled, caret, caret, direction)).toEqual({ status: "rejected", reason: "stale" });
  const result = planCoordinateOffsetConversion(snapshot, compiled, caret, caret, direction);
  expect(result.status).toBe("planned");
  if (result.status !== "planned") throw Error(JSON.stringify(result));
  return result.plan;
};

it("edits the current saved-graph library definition without changing its dependency or public point interface", async () => {
  const basis = ["nui 1", "export module Basis() {", "  point Ref = coordinate(x: 1, y: 2)", "  export { Ref: Ref }", "}"].join("\n");
  const library = ["nui 1", 'import "./basis.nui" as basis', "export module Marker(Base: point, h: number) {",
    "  point Target = coordinate(x: Base#x + 3, y: Base#y + h)", "  export { Target: Target }", "}"].join("\n");
  const { compiled, graph, id } = await compileSavedGraph("library.nui", library, { "basis.nui": basis });
  const f = planGraph(compiled, "to-offset");
  const r = planGraph(f.candidate, "to-coordinate");
  for (const proposal of [f, r]) {
    const next = proposal.candidate;
    const savedId = documentIdFromHost("/issue2232/basis.nui");
    expect(next.moduleRuntimeContext?.graph.nodes.get(savedId)).toBe(graph.nodes.get(savedId));
    expect(next.moduleRuntimeContext?.graph.nodes.get(id)?.publicApi.publicEntriesByName.get("Marker")?.identity)
      .toEqual(graph.nodes.get(id)?.publicApi.publicEntriesByName.get("Marker")?.identity);
    const consumer = ["nui 1", 'import "./library.nui" as lib',
      "instance One = lib::Marker(Base: (10, 20), h: 4)",
      "instance Two = lib::Marker(Base: (30, 40), h: 8)"].join("\n");
    for (const [text, expected] of [[consumer, [[13, 24], [33, 48]]],
      [consumer.replace("(30, 40), h: 8", "(50, 60), h: 12"), [[13, 24], [53, 72]]]] as const) {
      const launched = await compileSavedGraph("consumer.nui", text, {
        "library.nui": next.spans.sourceMap.source, "basis.nui": basis
      });
      const imported = launched.graph.nodes.get(id)!.artifact;
      const targetIndex = imported.parsed.statements.findIndex(statement =>
        statement.kind === "element" && statement.name === "Target");
      const statementId = imported.statementIdByStatementIndex.get(targetIndex);
      if (!statementId) throw Error("missing exact exported authored owner");
      await compareTargetPoints(launched.compiled, expected, { documentId: id, statementId });
    }
  }
});

it("keeps the selected imported caller live in both coordinate forms", async () => {
  const library = ["nui 1", "export module Marker(Base: point) {",
    "  point Anchor = coordinate(x: Base#x, y: Base#y)", "  export { Anchor: Anchor }", "}"].join("\n");
  const root = ["nui 1", 'import "./library.nui" as lib',
    "instance First = lib::Marker(Base: (10, 20))",
    "instance Second = lib::Marker(Base: (30, 40))",
    "point Target = coordinate(x: Second.Anchor#x + 3, y: Second.Anchor#y + 4)"].join("\n");
  const compiled = (await compileSavedGraph("root.nui", root, { "library.nui": library })).compiled;
  const f = planGraph(compiled, "to-offset");
  const r = planGraph(f.candidate, "to-coordinate");
  for (const proposal of [f, r]) {
    const exported = proposal.candidate.spans.sourceMap.source;
    const changed = exported.replace("(30, 40)", "(50, 60)");
    const fresh = (await compileSavedGraph("root.nui", changed, { "library.nui": library })).compiled;
    await compareTargetPoints(fresh, [[53, 64]]);
  }
});

it.each([
  ["Points", ["point P = coordinate(x: 10, y: 20)", "const Points: point[] = [P]"]],
  ["Mark", ["for each in range(min: 0, max: 0, step: 1) {", "  point Mark = coordinate(x: 10, y: 20)", "}"]]
] as const)("refuses unavailable %s occurrences through either production route", async (carrier, rows) => {
  for (const direction of ["to-offset", "to-coordinate"] as const) {
    const anchor = `${carrier}[i]`;
    const point = direction === "to-offset" ? `coordinate(x: ${anchor}#x + 3, y: ${anchor}#y + 4)`
      : `offset(from: ${anchor}, dx: 3, dy: 4)`;
    const source = ["nui 1", ...rows, "const i: number = 3", "point Target = " + point].join("\n");
    const doc = compileLocal(source);
    const caret = source.indexOf("Target");
    const attempt = planCoordinateOffsetConversion({ normalizedSource: source, sourceRevision: doc.spans.sourceMap.sourceRevision },
      doc, caret, caret, direction);
    if (attempt.status === "planned") {
      expect(await proveCoordinateOffsetConversion(attempt.plan, frame => rust.evaluateInput(frame), () => true)).toBe("runtime-mismatch");
    } else {
      expect(attempt).toEqual({ status: "rejected", reason: "proof" });
    }
  }
});

it("keeps the ordinary root literal proof in a current saved graph with unrelated imports and instances", async () => {
  const library = ["nui 1", "export module Basis() {",
    "  point Base = coordinate(x: 90, y: 99)", "  export { Base: Base }", "}"].join("\n");
  const source = [
    "nui 1", 'import "./basis.nui" as lib',
    "module Unused() {", "  point Base = coordinate(x: 80, y: 89)", "}",
    "instance Other = lib::Basis()",
    "point Base = coordinate(x: 10, y: 20)",
    "line Edge = segment(start: (0, 0), end: (20, 10))", "reverse Edge()",
    "point Target = coordinate(x: Base#x, y: Base#y + 4)"
  ].join("\n");
  const original = await compileSavedGraph("root.nui", source, { "basis.nui": library });
  const forward = planGraph(original.compiled, "to-offset");
  expect(forward.candidate.spans.sourceMap.source).toContain("offset(from: Base, dx: 0, dy: 4)");
  const reverse = planGraph(forward.candidate, "to-coordinate");
  for (const change of [forward, reverse]) {
    expect(change.candidate.moduleRuntimeContext?.graph.nodes.get(documentIdFromHost("/issue2232/basis.nui")))
      .toBe(original.graph.nodes.get(documentIdFromHost("/issue2232/basis.nui")));
    expect(await proveCoordinateOffsetConversion(change, input => rust.evaluateInput(input), () => true)).toBe("proven");
    await compareTargetPoints(change.candidate, [[10, 24]]);
  }
  const live = await compileSavedGraph("root.nui",
    source.replace("point Base = coordinate(x: 10, y: 20)", "const v: number = 1\npoint Base = coordinate(x: -1 * v, y: 20)"),
    { "basis.nui": library });
  const raw = live.compiled.spans.sourceMap.source, caret = raw.indexOf("Target");
  expect(planCoordinateOffsetConversion({ normalizedSource: raw, sourceRevision: live.compiled.spans.sourceMap.sourceRevision },
    live.compiled, caret, caret, "to-offset")).toEqual({ status: "rejected", reason: "base" });
});

it("#2640 preserves base movement, downstream curve, and exact authored IDs in TS and Rust", async () => {
  const sourceFor = (baseX: number) => [
    "nui 1", `point B = coordinate(x: ${baseX}, y: 7)`,
    "point Target = offset(from: B, dx: -3, dy: -4)",
    "point End = coordinate(x: 25, y: 15)",
    "curve C = bezier(start: Target, end: End, startAngle: 25, startLength: 12, endAngle: 145, endLength: 8)"
  ].join("\n");
  let movedPolarSource: string | undefined;
  for (const baseX of [2, 12]) {
    const source = sourceFor(baseX);
    const compiled = compileFreshCanonicalText(source, true);
    if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
    const caret = source.indexOf("point Target") + 6;
    const result = planXyOffsetToPolar({ normalizedSource: source, sourceRevision: compiled.doc.spans.sourceMap.sourceRevision },
      compiled.doc, caret, caret);
    if (result.status !== "planned") throw Error(JSON.stringify(result));
    const { plan } = result;
    const proof = await proveCoordinateOffsetConversion(plan, input => rust.evaluateInput(input), () => true);
    expect(proof).toMatchObject({ status: "approximate", original: { x: -3, y: -4 } });
    if (typeof proof === "string") throw Error("Expected an explicit approximation");
    expect([proof.rust, proof.reference].some(p => p.x !== -3 || p.y !== -4)).toBe(true);
    expect(plan.candidate.spans.sourceMap.source).toContain("polar(from: B, angle: -126.86989764584402, distance: 5)");
    if (movedPolarSource) expect(plan.candidate.spans.sourceMap.source).toBe(movedPolarSource);
    else movedPolarSource = plan.candidate.spans.sourceMap.source.replace("x: 2,", "x: 12,");
    expect(plan.candidate.statementMap.statementIdByStatementIndex).toEqual(plan.before.statementMap.statementIdByStatementIndex);
    for (const doc of [plan.before, plan.candidate]) {
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined });
      const prepared = prepareRustEvaluation(doc.document.elements, options);
      expect(prepared.rustEligible).toBe(true);
      const target = doc.document.elements.find(element => element.name === "Target")!;
      const curve = doc.document.elements.find(element => element.name === "C")!;
      for (const result of [evaluateElements(doc.document.elements, options), await evaluatePreparedRust(prepared, rust.evaluateInput)]) {
        expect(result?.errors).toEqual([]);
        const p = result?.computedGeometry.get(target.id);
        const c = result?.computedGeometry.get(curve.id);
        expect(p?.kind).toBe("point");
        expect(c?.kind).toBe("bezierCurve");
        if (p?.kind !== "point" || c?.kind !== "bezierCurve") throw Error("Missing computed geometry");
        expect(p.x).toBeCloseTo(baseX - 3, 12);
        expect(p.y).toBeCloseTo(3, 12);
        expect(c.startPointId).toBe(target.id);
        expect(c.segments[0]?.start.x).toBeCloseTo(baseX - 3, 12);
      }
    }
  }
});

it.each([
  { dx: "1", dy: "0", state: "proven" },
  { dx: "3", dy: "1", state: "proven" },
  { dx: "3", dy: "-1", state: "proven" },
  { dx: "0", dy: "0", state: "proven" },
  { dx: "1", dy: "-0.0000000000000001", state: "either" },
  { dx: "1", dy: "1", state: "approximate" },
  { dx: "-3", dy: "-4", state: "approximate" },
  { dx: "0", dy: "1", state: "approximate" },
  { dx: "0", dy: "-0", state: "signed zero" }
])("#2640 displacement independent of base: $dx, $dy", async ({dx, dy, state}) => {
  const source = ["nui 1", "point B = coordinate(x: 0, y: 2)", `point Target = offset(from: B, dx: ${dx}, dy: ${dy})`].join("\n");
  const compiled = compileFreshCanonicalText(source, true);
  if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
  const caret = source.indexOf("Target");
  const proposal = planXyOffsetToPolar({ normalizedSource: source, sourceRevision: compiled.doc.spans.sourceMap.sourceRevision },
    compiled.doc, caret, caret);
  if (proposal.status !== "planned") throw Error(JSON.stringify(proposal));
  const proof = await proveCoordinateOffsetConversion(proposal.plan, rust.evaluateInput, () => true);
  if (state === "approximate") {
    expect(proof).toMatchObject({status: "approximate", original: {x: Number(dx), y: Number(dy)}});
  } else if (state === "either") {
    expect(proposal.plan.pointPolar!.angle).toBeLessThan(0);
    expect(proof === "proven" || typeof proof === "object").toBe(true);
    if (typeof proof === "object") expect(proof.rust.y).toBeLessThan(0);
    // On the moved base the previously hidden small component remains real.
    const moved = compileFreshCanonicalText(proposal.plan.candidate.spans.sourceMap.source.replace("y: 2", "y: 0"), true);
    if (moved.status === "fatal") throw Error(JSON.stringify(moved.diagnostics));
    await compareTargetPoints(moved.doc, [[1, -1e-16]]);
    const prepared = prepareRustEvaluation(moved.doc.document.elements, buildEvaluationOptions({
      compiledDocument: moved.doc, evaluationLimitIndex: undefined
    }));
    const result = await evaluatePreparedRust(prepared, rust.evaluateInput);
    expect(result.computedGeometry.get(moved.doc.document.elements.find(e => e.name === "Target")!.id))
      .toMatchObject({kind: "point", x: 1, y: expect.any(Number)});
    const movedPoint = result.computedGeometry.get(moved.doc.document.elements.find(e => e.name === "Target")!.id);
    expect(movedPoint?.kind === "point" && movedPoint.y < 0).toBe(true);
  } else if (state === "signed zero") {
    // A transport or evaluator that erases this sign cannot call it exact.
    expect(proposal.plan.candidate.spans.sourceMap.source).toContain("angle: -0");
    expect(proof).toBe("runtime-mismatch");
  } else expect(proof).toBe("proven");
});

it.each(["selected overflow", "dependent point overflow", "dependent line length overflow", "dormant Module"] as const)(
  "#2640 validates finite current geometry: %s", async scenario => {
    const big = "1" + "0".repeat(308);
    const source = ["nui 1", ...(scenario === "dormant Module" ? ["module Unused() {"] : []),
      `point B = coordinate(x: ${scenario === "dependent line length overflow" ? "-" : ""}${big}, y: 0)`,
      `point Target = offset(from: B, dx: ${scenario === "selected overflow" ? big : "1"}, dy: ${scenario.startsWith("dependent") ? 1 : 0})`,
      ...(scenario === "dependent point overflow" ? [`point Dependent = offset(from: Target, dx: ${big}, dy: 0)`] : []),
      ...(scenario === "dependent line length overflow" ?
        [`point Far = coordinate(x: ${big}, y: 0)`, "line Dependent = segment(start: Target, end: Far)"] : []),
      ...(scenario === "dormant Module" ? ["}", "point Other = coordinate(x: 7, y: 9)"] : [])
    ].join("\n");
    const compiled = compileFreshCanonicalText(source, true);
    if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
    expect(compiled.doc.diagnostics).toEqual([]);
    const caret = source.indexOf("Target");
    const proposal = planXyOffsetToPolar({ normalizedSource: source, sourceRevision: compiled.doc.spans.sourceMap.sourceRevision },
      compiled.doc, caret, caret);
    if (proposal.status !== "planned") throw Error(JSON.stringify(proposal));
    const { plan } = proposal;
    if (scenario === "dormant Module") {
      expect(plan.before.moduleMaterialization?.executionStatements.some(row => row.sourceStatementId === plan.statementId) ?? false).toBe(false);
    } else for (const doc of [plan.before, plan.candidate]) {
      const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined });
      const rustResult = await evaluatePreparedRust(prepareRustEvaluation(doc.document.elements, options), rust.evaluateInput);
      expect(rustResult.errors).toEqual([]);
      const target = [...rustResult.computedGeometry.values()].find(p => p.name === "Target");
      const dependent = [...rustResult.computedGeometry.values()].find(p => p.name === "Dependent");
      if (scenario === "selected overflow") expect(target).toMatchObject({ kind: "point", x: null, y: 0 });
      if (scenario === "dependent point overflow") {
        expect(target).toMatchObject({ kind: "point", x: Number(big), y: 1 });
        expect(dependent).toMatchObject({ kind: "point", x: null, y: 1 });
      }
      if (scenario === "dependent line length overflow") {
        expect(target).toMatchObject({ kind: "point", x: -Number(big), y: 1 });
        expect(dependent).toMatchObject({ kind: "line", length: null });
      }
    }
    expect(await proveCoordinateOffsetConversion(plan, rust.evaluateInput, () => true)).toBe(
      scenario === "dormant Module" ? "proven" : "runtime-mismatch"
    );
  }
);

it("#2640 preserves an unchanged unrelated diagnosed error on the exact route", async () => {
  const source = ["nui 1", "point Base = coordinate(x: 0, y: 0)",
    "point Target = offset(from: Base, dx: 1, dy: 0)", "const typo: number = widht"].join("\n");
  const compiled = compileFreshCanonicalText(source, true);
  if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
  const caret = source.indexOf("Target");
  const proposal = planXyOffsetToPolar({ normalizedSource: source, sourceRevision: compiled.doc.spans.sourceMap.sourceRevision },
    compiled.doc, caret, caret);
  if (proposal.status !== "planned") throw Error(JSON.stringify(proposal));
  const diagnostics = (doc: typeof compiled.doc) => [...doc.diagnostics, ...doc.bindingIssueDiagnostics ?? []].map(x => x.code);
  expect(diagnostics(proposal.plan.before)).toEqual(["undefined-binding"]);
  expect(diagnostics(proposal.plan.candidate)).toEqual(["undefined-binding"]);
  expect(await proveCoordinateOffsetConversion(proposal.plan, rust.evaluateInput, () => true)).toBe("proven");
});

it.each(["to-coordinate","to-offset"] as const)("#2918 inverse polar %s independently checks 57 and 90 degrees with base movement",async direction=>{
  for(const angle of [57,90])for(const baseX of [0,9007199254740992]){
    const source=["nui 1",`point Base=coordinate(x: ${baseX},y:0)`,
      `point Target=polar(from: Base, angle: ${angle}, distance: 5)`,
      "point Reader=offset(from:Target,dx:1,dy:2)"].join("\n");
    const changed=plan(source,direction);
    expect(changed.candidate.spans.sourceMap.source).toContain(direction==="to-coordinate"?"Base#x":"from: Base");
    const proof=await proveCoordinateOffsetConversion(changed,rust.evaluateInput,()=>true);
    expect(proof==="proven"||typeof proof==="object").toBe(true);
    const numeric=changed.pointPolar!;
    expect(numeric.x).not.toBe(0);
    if(angle===90)expect(Math.abs(numeric.x)).toBeLessThan(1e-14);
    if(typeof proof!=="string"){
      expect(proof.original.x).not.toBe(0);
      expect(Math.abs(proof.rust.x-proof.original.x)).toBeLessThanOrEqual(1e-8);
      expect(Math.abs(proof.reference.x-(proof.referenceOriginal??proof.original).x)).toBeLessThanOrEqual(1e-8);
    }
    // A huge base can absorb tiny displacement, but the independent
    // displacement proof still has to produce the same classification.
    const small=compileFreshCanonicalText(changed.candidate.spans.sourceMap.source.replace(`x: ${baseX},y:0`,"x: 0,y:0"),true);
    if(small.status==="fatal")throw Error("Expected valid moved base");
    const result=await evaluatePreparedRust(prepareRustEvaluation(small.doc.document.elements,buildEvaluationOptions({
      compiledDocument:small.doc,evaluationLimitIndex:undefined})),rust.evaluateInput);
    const target=[...result.computedGeometry.values()].find(row=>row.name==="Target");
    expect(target).toMatchObject({kind:"point",x:numeric.x,y:numeric.y});
  }
});

it("#2918 rejects a discrete branch change even when an approximate displacement is tiny",async()=>{
  const source=["nui 1","point Base=coordinate(x:0,y:0)","point Target=offset(from:Base,dx:0,dy:5)",
    "const Side: number = if (Target#x > 0) { 1 } else { 0 }",
    "point Reader=coordinate(x:Side,y:0)"].join("\n");
  const changed=plan(source,"to-polar");
  expect(await proveCoordinateOffsetConversion(changed,rust.evaluateInput,()=>true)).toBe("runtime-mismatch");
});

it("#2918 rejects disappearance of a nonzero actual coordinate after addition to a base",async()=>{
  const changed=plan(["nui 1","point Base=coordinate(x:-1.0000000000000002,y:0)",
    "point Target=offset(from:Base,dx:1,dy:1)"].join("\n"),"to-polar");
  const points=[];
  for(const compiled of [changed.before,changed.candidate]){
    const result=await evaluatePreparedRust(prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
      compiledDocument:compiled,evaluationLimitIndex:undefined})),rust.evaluateInput);
    points.push([...result.computedGeometry.values()].find(row=>row.name==="Target"));
  }
  expect(points[0]).toMatchObject({x:-2.220446049250313e-16,y:1});
  expect(points[1]).toMatchObject({x:0,y:1});
  expect(await proveCoordinateOffsetConversion(changed,rust.evaluateInput,()=>true)).toBe("runtime-mismatch");
});

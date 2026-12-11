// @vitest-environment node
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, planCoordinateOffsetConversion, type CoordinateOffsetDirection } from "@nuinuicad/nui-language";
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
  "point Target = coordinate(x: Base.x - 10, y: Base.y + height / 2)",
  "point Dependent = offset(from: Target, dx: 1, dy: 0)", ""
].join("\n");

const plan = (raw: string, direction: CoordinateOffsetDirection) => {
  const document = compileFreshCanonicalText(raw);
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
    const compiled = compileFreshCanonicalText(text);
    if (compiled.status === "fatal") throw Error(JSON.stringify(compiled.diagnostics));
    const prepared = prepareRustEvaluation(compiled.doc.document.elements, buildEvaluationOptions({ compiledDocument: compiled.doc, evaluationLimitIndex: undefined }));
    expect(prepared.rustEligible).toBe(true);
    const result = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
    expect([...result!.computedGeometry.values()].find(element => element.name === "Target")).toMatchObject({ x, y });
    expect([...result!.computedGeometry.values()].find(element => element.name === "Dependent")).toMatchObject({ x: x + 1, y });
  }
}, 25_000);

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
    "point Target = coordinate(x: Base.x + 3, y: Base.y - 4)"
  ], "Base", 13, 16],
  ["line start", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge.startPoint.x + 3, y: Edge.startPoint.y + 4)"
  ], "Edge.start", 13, 24],
  ["arc center", [
    "arc Arc = arc(center: (10, 20), radius: 10, start: 0, end: 90)",
    "point Target = coordinate(x: Arc.centerPoint.x + 3, y: Arc.centerPoint.y + 4)"
  ], "Arc.center", 13, 24],
  ["start after reversal", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "reverse Edge()",
    "point Target = coordinate(x: Edge.startPoint.x + 3, y: Edge.startPoint.y + 4)"
  ], "Edge.start", 33, 44],
  ["start before reversal", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge.startPoint.x + 3, y: Edge.startPoint.y + 4)",
    "reverse Edge()"
  ], "Edge.start", 13, 24],
  ["line end", [
    "line Edge = segment(start: (10, 20), end: (30, 40))",
    "point Target = coordinate(x: Edge.endPoint.x + 3, y: Edge.endPoint.y + 4)"
  ], "Edge.end", 33, 44]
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
    "  export point Target = coordinate(x: Base.x + 3, y: Base.y + h)",
    "}",
    "instance One = M(h: 4)",
    "instance Two = M(h: 8)"
  ], [[13, 24], [13, 28]]],
  ["Module-local immutable alias", [
    "module M(h: number) {",
    "  const Origin: point = coordinate(x: 10, y: 20)",
    "  const Base: point = Origin",
    "  export point Target = coordinate(x: Base.x + 3, y: Base.y + h)",
    "}",
    "instance One = M(h: 4)",
    "instance Two = M(h: 8)"
  ], [[13, 24], [13, 28]]],
  ["authored point inside a statement for", [
    "point P = coordinate(x: 10, y: 20)",
    "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]",
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Target = coordinate(x: Points[each].x + 3, y: Points[each].y + 4)",
    "}"
  ], [[13, 24], [33, 44]]],
  ["point parameter", [
    "module M(Base: point, h: number) {",
    "  export point Target = coordinate(x: Base.x + 3, y: Base.y + h)",
    "}",
    "instance One = M(Base: (10, 20), h: 4)",
    "instance Two = M(Base: (30, 40), h: 8)"
  ], [[13, 24], [33, 48]]],
  ["indexed point collection", [
    "point P = coordinate(x: 10, y: 20)",
    "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]",
    "const i: number = 0",
    "point Target = coordinate(x: Points[i + 1].x + 3, y: Points[i + 1].y + 4)"
  ], [[33, 44]]],
  ["indexed generated point", [
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Mark = coordinate(x: 10 + each * 20, y: 20 + each * 20)",
    "}",
    "const i: number = 0",
    "point Target = coordinate(x: Mark[i + 1].x + 3, y: Mark[i + 1].y + 4)"
  ], [[33, 44]]],
  ["Module line parameter start", [
    "module M(Edge: line) {",
    "  export point Target = coordinate(x: Edge.startPoint.x + 3, y: Edge.startPoint.y + 4)",
    "}",
    "line First = segment(start: (10, 20), end: (0, 0))",
    "line Second = segment(start: (30, 40), end: (1, 1))",
    "instance One = M(Edge: First)",
    "instance Two = M(Edge: Second)"
  ], [[13, 24], [33, 44]]],
  ["Module exported line start", [
    "module M(Base: point) {",
    "  export line Edge = segment(start: Base, end: (1, 1))",
    "}",
    "instance One = M(Base: (30, 40))",
    "point Target = coordinate(x: One::Edge.startPoint.x + 3, y: One::Edge.startPoint.y + 4)"
  ], [[33, 44]]],
  ["Module exported immutable point", [
    "module M() {",
    "  export const Anchor: point = coordinate(x: 10, y: 20)",
    "}",
    "instance One = M()",
    "point Target = coordinate(x: One::Anchor.x + 3, y: One::Anchor.y + 4)"
  ], [[13, 24]]],
  ["local export", [
    "module M(Base: point) {",
    "  export point Anchor = coordinate(x: Base.x, y: Base.y)",
    "}",
    "instance One = M(Base: (10, 20))",
    "instance Two = M(Base: (30, 40))",
    "point Target = coordinate(x: Two::Anchor.x + 3, y: Two::Anchor.y + 4)"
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
  const source = [
    "nui 1", 'import "./library.nui" as lib',
    "instance First = lib::Shape(Base: (10, 20))",
    "instance Second = lib::Shape(Base: (30, 40))",
    "point Target = coordinate(x: Second::Anchor.x + 3, y: Second::Anchor.y + 4)"
  ].join("\n");
  const library = [
    "nui 1", "export module Shape(Base: point) {",
    "  export point Anchor = coordinate(x: Base.x, y: Base.y)", "}"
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
    declarationContributors: [moduleDeclarationContributor]
  });
  expect(graph.valid).toBe(true);
  const artifact = graph.nodes.get(rootId)!.artifact;
  let compiled = compileDslDocument(source, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 1,
    moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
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
    expect(next).toMatch(direction === "to-offset" ? /offset\(\s*from: Second::Anchor/ : /coordinate\(\s*x: Second::Anchor\.x/);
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
    "point Target = coordinate(x: Points[i].x + 3, y: Points[i].y + 4)"
  ].join("\n");
  const result = compileFreshCanonicalText(source);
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
    "point Target = coordinate(x: Base.x + 3, y: Base.y - 4)"
  ], "x: 10, y: 20", "x: 30, y: 40", [[13, 16], [33, 36]]],
  ["typed collection index", [
    "point P = coordinate(x: 10, y: 20)", "point Q = coordinate(x: 30, y: 40)",
    "const Points: point[] = [P, Q]", "const i: number = 0",
    "point Target = coordinate(x: Points[i].x + 3, y: Points[i].y + 4)"
  ], "const i: number = 0", "const i: number = 1", [[13, 24], [33, 44]]],
  ["typed generated index", [
    "for each in range(min: 0, max: 1, step: 1) {",
    "  point Mark = coordinate(x: 10 + each * 20, y: 20 + each * 20)", "}",
    "const i: number = 0", "point Target = coordinate(x: Mark[i].x + 3, y: Mark[i].y + 4)"
  ], "const i: number = 0", "const i: number = 1", [[13, 24], [33, 44]]]
] as const)("retains live %s changes, not just the value at conversion time", async (_label, rows, from, to, expected) => {
  const source = ["nui 1", ...rows].join("\n");
  const forward = plan(source, "to-offset");
  const reverse = plan(forward.candidate.spans.sourceMap.source, "to-coordinate");
  for (const form of [forward.candidate, reverse.candidate]) {
    for (const [input, answer] of [[form.spans.sourceMap.source, expected[0]],
      [form.spans.sourceMap.source.replace(from, to), expected[1]]] as const) {
      const compiled = compileFreshCanonicalText(input);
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

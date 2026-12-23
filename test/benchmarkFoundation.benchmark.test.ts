import { createHash } from "node:crypto";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import {
  BENCHMARK_SCENARIO_IDS,
  BENCHMARK_PROTOCOL,
  REQUIRED_METRICS_BY_SCENARIO
} from "../src/performance/benchmarkContract";
import {
  calculateBenchmarkStatistics,
  type BenchmarkStatistics
} from "../src/performance/benchmarkStatistics";
import {
  assertBenchmarkFixtureManifest,
  parseBenchmarkFixtureManifest
} from "../src/performance/benchmarkFixtureManifest";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference, evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { forGroupGeneratedElementId } from "../src/geometry/forGroupExpansion";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { getDirectParentIds } from "@nuinuicad/nui-language";
import { pointAnchorForElement } from "../src/model/pointAnchors";
import { parseDslReferenceToken, resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import { geometryPropertiesIn, referencesIn } from "@nuinuicad/nui-language";
import {
  assertBenchmarkResult,
  validateBenchmarkResult,
  type BenchmarkResult
} from "../src/performance/benchmarkResultSchema";
import { compareBenchmarkResults } from "../src/performance/benchmarkComparison";
import {
  readBenchmarkResultFile,
  writeBenchmarkResultFile
} from "../scripts/performance/benchmarkResultIo";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { emptyDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import {
  evaluateWithRustFixture,
  normalizeParityPayload
} from "./evaluationParitySupport";

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const samples = (scale = 1): number[] =>
  Array.from({ length: BENCHMARK_PROTOCOL.trials }, (_, index) => (index + 1) * scale);

const metric = (scale = 1): BenchmarkStatistics =>
  calculateBenchmarkStatistics(samples(scale));

const makeResult = (): BenchmarkResult => {
  const scenarios: BenchmarkResult["scenarios"] = {};
  for (const scenarioId of BENCHMARK_SCENARIO_IDS) {
    const metrics: Record<string, BenchmarkStatistics> = {};
    for (const metricId of REQUIRED_METRICS_BY_SCENARIO[scenarioId]) {
      metrics[metricId] = metric();
    }
    scenarios[scenarioId] = { metrics };
  }
  return {
    schemaVersion: 1,
    target: "tauri",
    capturedAt: "2026-08-16T12:00:00.000Z",
    build: {
      gitCommit: "0123456789abcdef0123456789abcdef01234567",
      appVersion: "0.0.0"
    },
    environment: {
      machine: {
        platform: "darwin",
        arch: "arm64",
        osRelease: "25.0.0",
        cpuModel: "Apple M-series",
        logicalCpuCount: 10
      },
      webviewUserAgent: "benchmark-test-webview",
      renderSurface: {
        cssWidthPx: 1200,
        cssHeightPx: 800,
        backingWidthPx: 2400,
        backingHeightPx: 1600,
        devicePixelRatio: 2
      }
    },
    fixture: {
      id: "interactive-medium-v1",
      hash: "sha256:5ce3d10605cd751f50eea0734e6c9a8ed869bba4454644ce0d0cd2de5234ab15"
    },
    protocol: { ...BENCHMARK_PROTOCOL },
    scenarios
  };
};

const cloneResult = (result: BenchmarkResult): BenchmarkResult =>
  JSON.parse(JSON.stringify(result)) as BenchmarkResult;

const resultFilePair = (): { directory: string; baselinePath: string; candidatePath: string } => {
  const directory = mkdtempSync(join(resolve(process.cwd()), "benchmark-foundation-"));
  temporaryDirectories.push(directory);
  return {
    directory,
    baselinePath: join(directory, "tauri.json"),
    candidatePath: join(directory, "vscode.json")
  };
};

const compileBenchmarkFixture = (source: string) =>
  compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source);

const deepChainFixtures = new Set(["dependency-chain-250-v4", "dependency-chain-1000-v4"]);

const interactiveFixtureExpectations = new Map([
  ["interactive-medium-v5", {
    file: "interactive-medium-v5.nui",
    hash: "sha256:019e9c068532894475882723edf13b1cd2cfb10501ad85dc1eac42a295ecb7ad",
    forGroupIterations: 50,
    generatedGeometryPerIteration: 4,
    generatedRows: 200
  }],
  ["interactive-large-v5", {
    file: "interactive-large-v5.nui",
    hash: "sha256:e5eb72e02309dc9f620b83afa91613f3f1c871f15f467b2962204c3ac574b328",
    forGroupIterations: 250,
    generatedGeometryPerIteration: 4,
    generatedRows: 1000
  }]
]);

const historicalInteractiveFixtureHashes = new Map([
  ["interactive-medium-v1.nui", "sha256:564ff5cf6c23b8f31f5c503ffcd242e83d654b9ece7851deb3993770e69004ef"],
  ["interactive-large-v1.nui", "sha256:1a209ecb62666946e05959408df16c3609822190178a55e8cb806f7821a0e247"]
]);

const chainPointName = (index: number) => `P${String(index).padStart(4, "0")}`;

const assertDeepChainFixture = ({
  fixture,
  source,
  compiled
}: {
  fixture: ReturnType<typeof parseBenchmarkFixtureManifest>["fixtures"][number];
  source: string;
  compiled: ReturnType<typeof compileBenchmarkFixture>;
}) => {
  expect(compiled.status).toBe("valid");
  if (compiled.status !== "valid") throw new Error("deep benchmark fixture did not compile");

  const elements = compiled.doc.document.elements;
  const benchmark=compiled.doc.sourceLexicalNamespace?.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Benchmark");
  const load=compiled.doc.sourceLexicalNamespace?.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Load");
  const forGroup=elements.find(element=>element.type==="forGroup"&&compiled.doc.statements[compiled.doc.statementMap.byElementId.get(element.id)!.statementIndex]?.enclosing?.statementIndex===load?.statementIndex);
  const dragPoint = elements.find((element) => element.name === "DragPoint");
  const dragCurve = elements.find((element) => element.name === "DragCurve");
  const chain = elements
    .filter((element) => element.parentGroupId === forGroup?.id && /^P\d{4}$/.test(element.name))
    .sort((left, right) => left.name.localeCompare(right.name));

  expect(benchmark).toBeDefined();
  expect(load).toBeDefined();
  expect(forGroup).toBeDefined();
  expect(dragPoint).toBeDefined();
  expect(dragCurve).toBeDefined();
  expect(chain).toHaveLength(fixture.workload.generatedGeometryPerIteration);
  expect(chain.map((element) => element.name)).toEqual(
    Array.from({ length: fixture.workload.generatedGeometryPerIteration }, (_, index) => chainPointName(index))
  );
  expect(source.match(/^\s+point P\d{4} = offset\(from:/gm)).toHaveLength(
    fixture.workload.generatedGeometryPerIteration
  );
  expect(source).toContain("for i in range(min: 0, max: 0, step: 1) {");

  if (!forGroup || !dragPoint || !dragCurve) throw new Error("deep benchmark fixture anchors are missing");
  const root = chain[0];
  const terminal = chain.at(-1);
  if (!root || !terminal) throw new Error("deep benchmark fixture chain is empty");
  expect(root.type).toBe("offsetPoint");
  expect(pointAnchorForElement(root)).toEqual({ mode: "reference", pointId: dragPoint.id });
  expect(getDirectParentIds(root)).toContain(dragPoint.id);
  expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
    kind: "geometry-property", requiredness: "required",
    from: expect.objectContaining({ kind: "element", id: root.id }),
    to: expect.objectContaining({ kind: "geometry-stage", ownerId: dragCurve.id, stagePath: ["final"] })
  }));

  const rootStatementIndex = compiled.doc.statementMap.byElementId.get(root.id)?.statementIndex;
  const rootDx = rootStatementIndex === undefined
    ? undefined
    : compiled.doc.numericBindings?.get(`${rootStatementIndex}:dx`);
  expect(rootDx).toBeDefined();
  if (!rootDx) throw new Error("deep benchmark root dx binding is missing");
  expect(rootDx.typedExpression).toBeDefined();
  if (!rootDx.typedExpression) throw new Error("deep benchmark root dx typed expression is missing");
  expect(referencesIn(rootDx.typedExpression)).toEqual([
    expect.objectContaining({ name: "benchOffset" })
  ]);
  expect(geometryPropertiesIn(rootDx.typedExpression)).toEqual([
    expect.objectContaining({ elementId: dragCurve.id, property: "length" })
  ]);

  for (const [index, point] of chain.entries()) {
    expect(point.type).toBe("offsetPoint");
    expect(pointAnchorForElement(point)).toEqual({
      mode: "reference",
      pointId: index === 0 ? dragPoint.id : chain[index - 1]!.id
    });
    if (index > 0) expect(getDirectParentIds(point)).toEqual([chain[index - 1]!.id]);
  }

  const namespace=compiled.doc.sourceLexicalNamespace!;
  const terminalIndex=compiled.doc.statementMap.byElementId.get(terminal.id)!.statementIndex;
  const dependentResolution=resolveSourceLexicalPath(namespace,terminalIndex,parseDslReferenceToken(fixture.anchors.dependentElementPath));
  expect(dependentResolution.kind).toBe("resolved");
  if(dependentResolution.kind!=="resolved")throw new Error("deep benchmark terminal path did not resolve");
  expect(compiled.doc.statementMap.elementIdByStatementIndex.get(dependentResolution.declaration.statementIndex)).toBe(terminal.id);

  const evaluationOptions = buildEvaluationOptions({
    compiledDocument: compiled.doc,
    evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex
  });
  expect(canUseRustEvaluationForElements(elements, evaluationOptions)).toBe(true);
  const evaluation = evaluateElementsReference(elements, evaluationOptions);
  expect(evaluation.errors).toEqual([]);
  expect(evaluation.forGroupGeneratedRows).toHaveLength(fixture.workload.generatedGeometryPerIteration);
  const generatedTerminalId = forGroupGeneratedElementId({
    forGroupId: forGroup.id,
    templateElementId: terminal.id,
    iterationIndex: 0
  });
  const terminalGeometry = evaluation.computedGeometry.get(generatedTerminalId);
  expect(terminalGeometry).toMatchObject({ kind: "point" });
  if (terminalGeometry?.kind !== "point") throw new Error("deep benchmark terminal geometry is missing");

  const sourceEdited = compileBenchmarkFixture(source.replace(
    "const benchOffset: number = 6",
    "const benchOffset: number = 7"
  ));
  expect(sourceEdited.status).toBe("valid");
  if (sourceEdited.status !== "valid") throw new Error("source-edit fixture variant did not compile");
  const sourceEditedOptions = buildEvaluationOptions({
    compiledDocument: sourceEdited.doc,
    evaluationLimitIndex: sourceEdited.doc.document.evaluationLimitIndex
  });
  const sourceEditedEvaluation = evaluateElementsReference(sourceEdited.doc.document.elements, sourceEditedOptions);
  const sourceEditedForGroup = sourceEdited.doc.document.elements.find((element) => element.type === "forGroup");
  const sourceEditedTerminal = sourceEdited.doc.document.elements.find((element) => element.name === terminal.name);
  expect(sourceEditedForGroup).toBeDefined();
  expect(sourceEditedTerminal).toBeDefined();
  if (!sourceEditedForGroup || !sourceEditedTerminal) throw new Error("source-edit terminal mapping is missing");
  const sourceEditedGeometry = sourceEditedEvaluation.computedGeometry.get(forGroupGeneratedElementId({
    forGroupId: sourceEditedForGroup.id,
    templateElementId: sourceEditedTerminal.id,
    iterationIndex: 0
  }));
  expect(sourceEditedGeometry).toMatchObject({ kind: "point", x: terminalGeometry.x + 1 });

  const pointDraggedElements = structuredClone(elements);
  const pointDragged = pointDraggedElements.find((element) => element.id === dragPoint.id);
  expect(pointDragged?.type).toBe("freePoint");
  if (pointDragged?.type !== "freePoint") throw new Error("point-drag root is missing");
  pointDragged.x = 12;
  pointDragged.y = 8;
  const pointDraggedEvaluation = evaluateElementsReference(pointDraggedElements, evaluationOptions);
  const pointDraggedGeometry = pointDraggedEvaluation.computedGeometry.get(generatedTerminalId);
  expect(pointDraggedGeometry).toMatchObject({ kind: "point", y: terminalGeometry.y + 8 });

  const curveDraggedElements = structuredClone(elements);
  const curveDragged = curveDraggedElements.find((element) => element.id === dragCurve.id);
  expect(curveDragged?.type).toBe("bezierCurve");
  if (curveDragged?.type !== "bezierCurve") throw new Error("bezier-drag root is missing");
  curveDragged.startHandleLength = 80;
  const curveDraggedEvaluation = evaluateElementsReference(curveDraggedElements, evaluationOptions);
  const curveDraggedGeometry = curveDraggedEvaluation.computedGeometry.get(generatedTerminalId);
  expect(curveDraggedGeometry).toMatchObject({ kind: "point" });
  if (curveDraggedGeometry?.kind !== "point") throw new Error("bezier-drag terminal geometry is missing");
  expect(curveDraggedGeometry.x).not.toBe(terminalGeometry.x);
};

const assertInteractiveFixture = ({
  fixture,
  source,
  compiled
}: {
  fixture: ReturnType<typeof parseBenchmarkFixtureManifest>["fixtures"][number];
  source: string;
  compiled: ReturnType<typeof compileBenchmarkFixture>;
}) => {
  const expected = interactiveFixtureExpectations.get(fixture.id);
  expect(expected).toBeDefined();
  if (!expected) throw new Error(`interactive fixture ${fixture.id} has no expected metadata`);

  expect(fixture.file).toBe(expected.file);
  expect(fixture.hash).toBe(expected.hash);
  expect(fixture.workload).toEqual({
    forGroupIterations: expected.forGroupIterations,
    generatedGeometryPerIteration: expected.generatedGeometryPerIteration
  });
  expect(fixture.anchors).toEqual({
    sourceEdit: { bindingName: "benchOffset", from: "6", to: "7" },
    pointDrag: {
      elementPath: "Benchmark::DragPoint",
      pointerDeltaCssPx: { x: 12, y: 8 }
    },
    bezierHandleDrag: {
      elementPath: "Benchmark::DragCurve",
      handleRole: "start",
      pointerDeltaCssPx: { x: 12, y: -8 }
    },
    dependentElementPath: "Benchmark::DependentOffset"
  });

  expect(compiled.status).toBe("valid");
  if (compiled.status !== "valid") throw new Error("interactive benchmark fixture did not compile");

  expect(source).toContain(`for i in range(min: 0, max: ${expected.forGroupIterations - 1}, step: 1) {`);
  expect(source).toContain("dx: i * 3");
  expect(source).toContain("dy: -(i * 2)");
  expect(source).not.toContain("dx: @i * 3");
  expect(source).not.toContain("dy: -(@i * 2)");
  expect(source).toContain("side: @left");
  expect(source).toContain("side: @right");

  const elements = compiled.doc.document.elements;
  const benchmark=compiled.doc.sourceLexicalNamespace?.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Benchmark");
  const load=compiled.doc.sourceLexicalNamespace?.allDeclarations.find(d=>d.kind==="namespace"&&d.name==="Load");
  const forGroup=elements.find(element=>element.type==="forGroup"&&compiled.doc.statements[compiled.doc.statementMap.byElementId.get(element.id)!.statementIndex]?.enclosing?.statementIndex===load?.statementIndex);
  const benchmarkGeometry = elements
    .filter(element=>compiled.doc.statements[compiled.doc.statementMap.byElementId.get(element.id)!.statementIndex]?.enclosing?.statementIndex===benchmark?.statementIndex);
  expect(benchmark).toBeDefined();
  expect(load).toBeDefined();
  expect(forGroup).toBeDefined();
  expect(benchmarkGeometry.map((element) => element.name)).toEqual([
    "DragPoint",
    "CurveEnd",
    "Baseline",
    "DragCurve",
    "DependentOffset"
  ]);
  if (!forGroup) throw new Error("interactive benchmark forGroup is missing");

  const evaluationFixture = {
    elements,
    evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex,
    compiled
  };
  const evaluationOptions = buildEvaluationOptions({
    compiledDocument: compiled.doc,
    evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex
  });
  expect(canUseRustEvaluationForElements(elements, evaluationOptions)).toBe(true);

  const tsPayload = evaluateElementsReferencePayload(elements, evaluationOptions);
  const ts = evaluationPayloadToResult(tsPayload);
  expect(ts.errors).toEqual([]);
  expect(ts.forGroupGeneratedRows).toHaveLength(expected.generatedRows);
  expect(ts.computedGeometry).toHaveLength(5 + expected.generatedRows);
  expect(new Set(ts.forGroupGeneratedRows?.map((row) => row.generatedElementId)).size).toBe(expected.generatedRows);
  for (const element of benchmarkGeometry) {
    expect(ts.computedGeometry.get(element.id)).toMatchObject({ elementId: element.id });
  }
  for (const row of ts.forGroupGeneratedRows ?? []) {
    expect(row.forGroupId).toBe(forGroup.id);
    expect(ts.computedGeometry.has(row.generatedElementId)).toBe(true);
  }
  for (let iterationIndex = 0; iterationIndex < expected.forGroupIterations; iterationIndex += 1) {
    const rows = (ts.forGroupGeneratedRows ?? []).filter((row) => row.iterationIndex === iterationIndex);
    expect(rows).toHaveLength(expected.generatedGeometryPerIteration);
    expect(rows.map((row) => row.elementType)).toEqual([
      "offsetPoint",
      "offsetPoint",
      "bezierCurve",
      "offsetLine"
    ]);
  }

  const rustPayload = evaluateWithRustFixture(process.cwd(), evaluationFixture);
  const rust = evaluationPayloadToResult(rustPayload);
  expect(rust.errors).toEqual([]);
  expect(rust.forGroupGeneratedRows).toHaveLength(expected.generatedRows);
  expect(rust.computedGeometry).toHaveLength(5 + expected.generatedRows);
  expect(normalizeParityPayload(rustPayload)).toEqual(normalizeParityPayload(tsPayload));
  for (const element of benchmarkGeometry) {
    expect(rust.computedGeometry.get(element.id)).toMatchObject({ elementId: element.id });
  }
  for (const row of rust.forGroupGeneratedRows ?? []) {
    expect(row.forGroupId).toBe(forGroup.id);
    expect(rust.computedGeometry.has(row.generatedElementId)).toBe(true);
  }
};

describe("benchmark foundation statistics", () => {
  it("uses nearest-rank percentiles for 1..21", () => {
    expect(calculateBenchmarkStatistics(samples())).toEqual({
      samples: samples(),
      p50: 11,
      p95: 20,
      max: 21
    });
  });

  it.each([
    ["empty", []],
    ["negative", [-1, 2]],
    ["NaN", [Number.NaN]],
    ["Infinity", [Number.POSITIVE_INFINITY]]
  ])("rejects %s samples", (_label, input) => {
    expect(() => calculateBenchmarkStatistics(input)).toThrow();
  });
});

describe("benchmark result schema", () => {
  it("accepts a valid v1 result", () => {
    expect(() => assertBenchmarkResult(makeResult())).not.toThrow();
  });

  it.each([
    ["wrong schema version", (result: BenchmarkResult) => { result.schemaVersion = 2 as never; }],
    ["invalid target", (result: BenchmarkResult) => { result.target = "other" as never; }],
    ["bad fixture hash", (result: BenchmarkResult) => { result.fixture.hash = "sha256:BAD"; }],
    ["non-finite metric", (result: BenchmarkResult) => { result.scenarios["source-edit-v1"]!.metrics.compileMs!.samples[0] = Number.NaN; }],
    ["sample count differs from trials", (result: BenchmarkResult) => { result.scenarios["source-edit-v1"]!.metrics.compileMs!.samples.pop(); }],
    ["incorrect p50", (result: BenchmarkResult) => { result.scenarios["source-edit-v1"]!.metrics.compileMs!.p50 = 12; }],
    ["incorrect p95", (result: BenchmarkResult) => { result.scenarios["source-edit-v1"]!.metrics.compileMs!.p95 = 19; }],
    ["incorrect max", (result: BenchmarkResult) => { result.scenarios["source-edit-v1"]!.metrics.compileMs!.max = 20; }]
  ])("rejects %s", (_label, mutate) => {
    const result = makeResult();
    mutate(result);
    expect(validateBenchmarkResult(result).length).toBeGreaterThan(0);
  });
});

describe("benchmark result IO", () => {
  it("writes pretty JSON with a trailing newline and round-trips it", () => {
    const { baselinePath } = resultFilePair();
    const result = makeResult();
    writeBenchmarkResultFile(baselinePath, result);
    const raw = readFileSync(baselinePath, "utf8");
    expect(raw).toContain("\n  \"schemaVersion\": 1");
    expect(raw.endsWith("\n")).toBe(true);
    expect(readBenchmarkResultFile(baselinePath)).toEqual(result);
  });
});

describe("benchmark comparison", () => {
  it("compares compatible results and reports candidate/baseline p95 ratio", () => {
    const baseline = makeResult();
    const candidate = cloneResult(baseline);
    candidate.target = "vscode";
    candidate.capturedAt = "2026-08-16T12:01:00.000Z";
    candidate.build.gitCommit = "fedcba9876543210fedcba9876543210fedcba98";
    candidate.environment.webviewUserAgent = "different-webview";
    candidate.scenarios["source-edit-v1"]!.metrics.compileMs = metric(2);
    const comparison = compareBenchmarkResults(baseline, candidate);
    const compared = comparison.scenarios["source-edit-v1"]!.metrics.compileMs!;
    expect(compared.baseline).toEqual(metric());
    expect(compared.candidate).toEqual(metric(2));
    expect(compared.p95Ratio).toBe(2);
  });

  it.each([
    ["fixture id", (result: BenchmarkResult) => { result.fixture.id = "other"; }],
    ["fixture hash", (result: BenchmarkResult) => { result.fixture.hash = "sha256:98957b9071e741cae299c0bfc18d62be3d188690ebc8ca7b658dfddd47eb58af"; }],
    ["protocol", (result: BenchmarkResult) => { result.protocol.trials = 20; for (const scenario of Object.values(result.scenarios)) for (const item of Object.values(scenario.metrics)) { item.samples = samples(); } }],
    ["machine", (result: BenchmarkResult) => { result.environment.machine.arch = "x64"; }],
    ["render surface", (result: BenchmarkResult) => { result.environment.renderSurface.devicePixelRatio = 1; }],
    ["scenario ids", (result: BenchmarkResult) => { result.scenarios.extra = { metrics: {} }; }],
    ["metric ids", (result: BenchmarkResult) => { delete result.scenarios["source-edit-v1"]!.metrics.compileMs; }]
  ])("rejects %s mismatch", (_label, mutate) => {
    const baseline = makeResult();
    const candidate = cloneResult(baseline);
    mutate(candidate);
    expect(() => compareBenchmarkResults(baseline, candidate)).toThrow(/Incompatible|Invalid benchmark result/);
  });

  it("reports n/a when baseline p95 is zero", () => {
    const baseline = makeResult();
    const candidate = cloneResult(baseline);
    const zero = calculateBenchmarkStatistics(Array.from({ length: 21 }, () => 0));
    baseline.scenarios["source-edit-v1"]!.metrics.compileMs = zero;
    candidate.scenarios["source-edit-v1"]!.metrics.compileMs = metric(2);
    expect(compareBenchmarkResults(baseline, candidate).scenarios["source-edit-v1"]!.metrics.compileMs!.p95Ratio).toBe("n/a");
  });
});

describe("benchmark comparison CLI", () => {
  it("prints scenario, metric, p50/p95/max, and p95 ratio", () => {
    const { baselinePath, candidatePath } = resultFilePair();
    const baseline = makeResult();
    const candidate = cloneResult(baseline);
    candidate.target = "vscode";
    candidate.scenarios["source-edit-v1"]!.metrics.compileMs = metric(2);
    writeBenchmarkResultFile(baselinePath, baseline);
    writeBenchmarkResultFile(candidatePath, candidate);
    const run = spawnSync(process.execPath, [
      "node_modules/tsx/dist/cli.mjs",
      "scripts/performance/compare.ts",
      baselinePath,
      candidatePath
    ], { cwd: process.cwd(), encoding: "utf8" });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("scenario source-edit-v1");
    expect(run.stdout).toContain("compileMs");
    expect(run.stdout).toContain("baseline p50=11 p95=20 max=21");
    expect(run.stdout).toContain("candidate p50=22 p95=40 max=42");
    expect(run.stdout).toContain("p95 ratio=2");
  });

  it("returns nonzero for an incompatible pair", () => {
    const { baselinePath, candidatePath } = resultFilePair();
    const baseline = makeResult();
    const candidate = cloneResult(baseline);
    candidate.fixture.id = "other";
    writeBenchmarkResultFile(baselinePath, baseline);
    writeBenchmarkResultFile(candidatePath, candidate);
    const run = spawnSync(process.execPath, [
      "node_modules/tsx/dist/cli.mjs",
      "scripts/performance/compare.ts",
      baselinePath,
      candidatePath
    ], { cwd: process.cwd(), encoding: "utf8" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("fixture.id differs");
  });
});

describe("benchmark fixtures", () => {
  it("validates manifest hashes, anchors, and DSL compilation", () => {
    const manifestPath = resolve(process.cwd(), "performance/fixtures/manifest.json");
    const manifest = parseBenchmarkFixtureManifest(JSON.parse(readFileSync(manifestPath, "utf8")) as unknown);
    expect(() => assertBenchmarkFixtureManifest(manifest)).not.toThrow();
    expect(manifest.fixtures
      .filter((fixture) => fixture.id.startsWith("interactive-"))
      .map((fixture) => fixture.id)).toEqual([
      "interactive-medium-v5",
      "interactive-large-v5"
    ]);

    for (const fixture of manifest.fixtures) {
      const fixturePath = resolve(process.cwd(), "performance/fixtures", fixture.file);
      const source = readFileSync(fixturePath, "utf8");
      const actualHash = createHash("sha256").update(source, "utf8").digest("hex");
      expect(`sha256:${actualHash}`).toBe(fixture.hash);
      expect(source).toContain("benchOffset: number");
      expect(source).toContain("Benchmark::DragPoint");
      expect(source).toContain("Benchmark::DragCurve");
      expect(source).toContain("DependentOffset");
      expect(source).toContain("point");
      expect(source).toContain("line");
      expect(source).toContain("curve");
      expect(source).toContain("offset");
      expect(source).toContain("namespace");
      expect(source).toContain("for i in range");

      const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 });
      const assignedStatementIds = new Map(
        parsed.statements.map((_, index) => [index, `benchmark:statement:${index}`] as const)
      );
      const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds });
      expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(compiled.document).not.toBeNull();
      const elementTypes = new Set(compiled.document!.elements.map((element) => element.type));
      for (const type of ["freePoint", "line", "bezierCurve", "offsetLine", "group", "forGroup"]) {
        expect(elementTypes).toContain(type);
      }
      const max = source.match(/for i in range\(min: 0, max: (\d+), step: 1\)/)?.[1];
      expect(Number(max) + 1).toBe(fixture.workload.forGroupIterations);

      if (deepChainFixtures.has(fixture.id)) {
        assertDeepChainFixture({
          fixture,
          source,
          compiled: compileBenchmarkFixture(source)
        });
      }
    }
  });

  it("preserves historical interactive v1 fixture identities", () => {
    for (const [file, expectedHash] of historicalInteractiveFixtureHashes) {
      const source = readFileSync(resolve(process.cwd(), "performance/fixtures", file), "utf8");
      const actualHash = createHash("sha256").update(source, "utf8").digest("hex");
      expect(`sha256:${actualHash}`).toBe(expectedHash);
    }
  });

  it.each(["interactive-medium-v5", "interactive-large-v5"])(
    "evaluates %s through the TypeScript oracle and production Rust parity boundary",
    (fixtureId) => {
      const manifestPath = resolve(process.cwd(), "performance/fixtures/manifest.json");
      const manifest = parseBenchmarkFixtureManifest(JSON.parse(readFileSync(manifestPath, "utf8")) as unknown);
      const fixture = manifest.fixtures.find((candidate) => candidate.id === fixtureId);
      if (!fixture) throw new Error(`fixture ${fixtureId} is missing`);
      const source = readFileSync(resolve(process.cwd(), "performance/fixtures", fixture.file), "utf8");
      const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 });
      const assignedStatementIds = new Map(
        parsed.statements.map((_, index) => [index, `benchmark:statement:${index}`] as const)
      );
      const productionCompiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds });
      expect(productionCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      expect(productionCompiled.document).not.toBeNull();

      assertInteractiveFixture({
        fixture,
        source,
        compiled: compileBenchmarkFixture(source)
      });
    },
    60_000
  );

  it.each(["dependency-chain-250-v4", "dependency-chain-1000-v4"])(
    "rejects truncated, malformed, and non-adjacent %s chains",
    (fixtureId) => {
      const manifestPath = resolve(process.cwd(), "performance/fixtures/manifest.json");
      const manifest = parseBenchmarkFixtureManifest(JSON.parse(readFileSync(manifestPath, "utf8")) as unknown);
      const fixture = manifest.fixtures.find((candidate) => candidate.id === fixtureId);
      if (!fixture) throw new Error(`fixture ${fixtureId} is missing`);
      const source = readFileSync(resolve(process.cwd(), "performance/fixtures", fixture.file), "utf8");
      const terminalName = chainPointName(fixture.workload.generatedGeometryPerIteration - 1);
      const previousName = chainPointName(fixture.workload.generatedGeometryPerIteration - 2);
      const terminalLine = `    point ${terminalName} = offset(from: ${previousName}, dx: 1, dy: 0, id: ${terminalName})`;

      const truncated = compileBenchmarkFixture(source.replace(`${terminalLine}\n`, ""));
      expect(() => assertDeepChainFixture({ fixture, source, compiled: truncated })).toThrow();

      const wrongTerminalDependency = compileBenchmarkFixture(source.replace(
        terminalLine,
        `    point ${terminalName} = offset(from: P0000, dx: 1, dy: 0, id: ${terminalName})`
      ));
      expect(() => assertDeepChainFixture({ fixture, source, compiled: wrongTerminalDependency })).toThrow();

      const malformed = compileBenchmarkFixture(source.replace(
        `point P0000 = offset(from: Benchmark::DragPoint, dx: benchOffset + (Benchmark::DragCurve#length * 0.01), dy: 0)`,
        `point P0000 = offset(from: Benchmark::DragPoint, dx: benchOffset + (Benchmark::DragCurve#length * 0.01), dy: 0`
      ));
      expect(malformed.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length).toBeGreaterThan(0);
    }
  );
});

import { createHash } from "node:crypto";
import process from "node:process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { createRustStdioParityClient } from "../../test/evaluationParitySupport";
import { prepareRustEvaluation, evaluatePreparedRust } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { projectVscodeMultiDocumentCanvasRuntime } from "../vscode/multiDocumentRuntimeTransport";
import { loadNativeReleaseFixture, NATIVE_RELEASE_FIXTURE_IDS } from "../../scripts/performance/nativeReleaseFixtures";

const fixtureDirectory = resolve("performance/fixtures");

const authoredFixtureSource = (id: typeof NATIVE_RELEASE_FIXTURE_IDS[number], source: string) =>
  id === "interactive-medium-v3" || id === "interactive-large-v3"
    ? source.replace("Benchmark::DragCurve.length", "Benchmark::DragCurve#length")
    : source;

const compileFixture = async (
  fixture: ReturnType<typeof loadNativeReleaseFixture>,
  source = fixture.root.source,
  authored?: true
) => {
  const root = {
    kind: "root-current" as const,
    documentId: documentIdFromHost("file:///fixture/root.nui"),
    normalizedSource: source,
    sourceRevision: 1
  };
  const graph = await buildMultiDocumentImportGraph({
    root,
    stagedAuthoredEndpoint: authored,
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      async loadSavedDependency(importer, path) {
        const file = fixture.files.slice(1).find(({ name }) => `./${name}` === path);
        return importer === root.documentId && file ? {
          status: "loaded",
          snapshot: {
            kind: "dependency-saved",
            documentId: documentIdFromHost(`file:///fixture/${file.name}`),
            savedSourceFingerprint: savedSourceFingerprintFromHost(`sha256:${file.sha256}`),
            normalizedSource: file.source
          }
        } : { status: "failed", reason: "missing" };
      }
    }
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: authored });
  const runtime = createModuleRuntimeContext(graph, semantics);
  expect(graph.valid).toBe(true);
  expect(graph.nodes.size).toBe(fixture.files.length);
  expect(semantics.valid && runtime.valid).toBe(true);
  const artifact = graph.nodes.get(root.documentId)!.artifact;
  const compiled = compileDslDocument(root.normalizedSource, {
    preparsed: artifact.parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: root.sourceRevision,
    moduleRuntimeContext: runtime
  });
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  if (!isLastGoodDslDocument(compiled)) throw new Error("Fixture has no valid compiled document");
  return { graph, compiled };
};

describe("native release capture fixture matrix", () => {
  it.each(NATIVE_RELEASE_FIXTURE_IDS)("compiles %s through the canonical graph", async (id) => {
    const fixture = loadNativeReleaseFixture(fixtureDirectory, id);
    await compileFixture(fixture, authoredFixtureSource(id, fixture.root.source), true);
    if (id === "release-imported-large-v1") {
      expect(fixture.root.source.match(/^instance Panel\d+ = pattern::Panel/gm)).toHaveLength(256);
      expect(fixture.files[1]?.name).toBe("panel-library.nui");
    }
    expect(fixture.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(loadNativeReleaseFixture(fixtureDirectory, id).hash).toBe(fixture.hash);
  });
});

const prebuiltReleaseBinary = process.env.NUINUICAD_RUST_EVALUATION_BINARY;

it.skipIf(!prebuiltReleaseBinary).each(NATIVE_RELEASE_FIXTURE_IDS)(
  "checks the %s geometry oracle with persistent Rust stdio (not release latency)", async (id) => {
    const fixture = loadNativeReleaseFixture(fixtureDirectory, id);
    const source = authoredFixtureSource(id, fixture.root.source);
    const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuiltReleaseBinary! });
    const evaluate = async (text: string) => {
      const { graph, compiled } = await compileFixture(fixture, text, true);
      const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 1 });
      if (fixture.files.length > 1) expect(runtime).toMatchObject({ graphRevision: 1 });
      const prepared = runtime?.preparedRustEvaluation ?? prepareRustEvaluation(
        compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
      );
      expect(prepared.rustEligible).toBe(true);
      const result = await evaluatePreparedRust(prepared, rust.evaluateInput);
      expect(result.errors).toEqual([]);
      return (name: string) => [...result.computedGeometry.values()].find(geometry => geometry.name === name);
    };
    try {
      const baseline = await evaluate(source);
      expect(baseline("DragPoint")).toMatchObject({ kind: "point", x: 0, y: 0 });
      expect(baseline("CurveEnd")).toMatchObject({ kind: "point", x: 120, y: 40 });

      const coordinate = await evaluate(source.replace("x: 0,\n    y: 0", "x: 7,\n    y: -5"));
      expect(coordinate("DragPoint")).toMatchObject({ kind: "point", x: 7, y: -5 });
      expect(coordinate("CurveEnd")).toMatchObject({ kind: "point", x: 127, y: 35 });

      const offset = await evaluate(source.replace("dx: 120,\n    dy: 40", "dx: 127,\n    dy: 35"));
      expect(offset("DragPoint")).toMatchObject({ kind: "point", x: 0, y: 0 });
      expect(offset("CurveEnd")).toMatchObject({ kind: "point", x: 127, y: 35 });

      const bezier = await evaluate(source.replace("startAngle: 25,\n    startLength: 45", "startAngle: 0,\n    startLength: 50"));
      const curve = bezier("DragCurve");
      if (curve?.kind !== "bezierCurve") throw new Error("Missing Rust Bézier result");
      expect(curve.segments[0]?.control1).toEqual({ x: 50, y: 0 });
    } finally {
      rust.dispose();
    }
  }, 20_000
);

const matrixSourceHash = (text: string) => createHash("sha256").update(text).digest("hex");

const matrixEnabled = Boolean(prebuiltReleaseBinary && process.env.NUINUICAD_RELEASE_MATRIX === "1");
type Sample = { phase: "warmup" | "measured"; trial: number; graphCompileMs: number; rustPreparationMs: number; rustStdioMs: number; elements: number };
it.skipIf(!matrixEnabled).each(NATIVE_RELEASE_FIXTURE_IDS)("captures the %s GUI-free graph/Rust matrix", async id => {
  const fixture = loadNativeReleaseFixture(fixtureDirectory, id);
  const source = fixture.root.source;
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: prebuiltReleaseBinary! });
  try {
    for (const scenario of ["coordinate", "offset", "bezier"] as const) {
      const text = scenario === "coordinate" ? source.replace("x: 0,\n    y: 0", "x: 7,\n    y: -5")
        : scenario === "offset" ? source.replace("dx: 120,\n    dy: 40", "dx: 127,\n    dy: 35")
        : source.replace("startAngle: 25,\n    startLength: 45", "startAngle: 0,\n    startLength: 50");
      expect(text).not.toBe(source);
      const samples: Sample[] = [];
      for (let iteration = 0; iteration < 26; iteration++) {
        const start = performance.now();
        const { graph, compiled } = await compileFixture(fixture, text);
        const compiledAt = performance.now();
        const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled, graphRevision: 1 });
        const prepared = runtime?.preparedRustEvaluation ?? prepareRustEvaluation(
          compiled.document.elements, buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: undefined })
        );
        const submittedAt = performance.now();
        const payload = await rust.evaluateInput(prepared.input);
        const returnedAt = performance.now();
        expect(payload.errors).toEqual([]);
        expect(prepared.rustEligible).toBe(true);
        const get = (name: string) => payload.computedGeometry.find(g => g.name === name);
        if (scenario === "coordinate") {
          expect(get("DragPoint")).toMatchObject({ kind: "point", x: 7, y: -5 });
          expect(get("CurveEnd")).toMatchObject({ kind: "point", x: 127, y: 35 });
        } else if (scenario === "offset") {
          expect(get("DragPoint")).toMatchObject({ kind: "point", x: 0, y: 0 });
          expect(get("CurveEnd")).toMatchObject({ kind: "point", x: 127, y: 35 });
        } else {
          expect(get("DragCurve")).toMatchObject({ kind: "bezierCurve", segments: [expect.objectContaining({ control1: { x: 50, y: 0 } })] });
        }
        samples.push({
          phase: iteration < 5 ? "warmup" : "measured", trial: iteration < 5 ? iteration + 1 : iteration - 4,
          graphCompileMs: compiledAt - start, rustPreparationMs: submittedAt - compiledAt,
          rustStdioMs: returnedAt - submittedAt, elements: prepared.input.elements.length
        });
      }
      console.info("NATIVE_RELEASE_MATRIX", JSON.stringify({
        method: "gui-free-fresh-graph-persistent-rust", scenario, fixture: id, fixtureHash: fixture.hash,
        sourceSha256: matrixSourceHash(text), samples
      }));
    }
  } finally { rust.dispose(); }
}, 300_000);

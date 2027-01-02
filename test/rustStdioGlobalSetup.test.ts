import { dirname, relative, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { TestProject, TestSpecification } from "vitest/node";
import { createRustStdioGlobalSetup } from "./rustStdioGlobalSetup";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetFile = (path: string) => resolve(repositoryRoot, path);
const outputPreviewFile = targetFile("src/vscode/OutputPreviewApp.test.tsx");
const existingTargetFiles = [
  targetFile("test/rootConstPointRust.integration.test.ts"),
  targetFile("test/vscodeGraphForwarding.integration.test.tsx"),
  targetFile("vscode-extension/src/multiDocumentHost.test.ts"),
  targetFile("src/model/referencePickCandidateScopes.test.ts"),
  targetFile("src/node/rustLabelPreview.integration.test.ts")
];
const constReaderTargetFile=targetFile("test/constReaderRust.integration.test.ts");
const migratedTargetFiles = [
  constReaderTargetFile,
  targetFile("test/geometryValueScalarSelectorRust.integration.test.ts"),
  targetFile("src/dsl/issue2983OptionalBinder.test.ts"),
  targetFile("test/moduleDemandRust.integration.test.ts"),
  targetFile("test/moduleDemandQueryRust.integration.test.ts"),
  targetFile("test/sourcePositionReferences.integration.test.ts"),
  targetFile("test/moduleQualifiedGeometryPropertyRust.integration.test.ts"),
  targetFile("test/issue1649ConstExtend.integration.test.ts"),
  targetFile("test/issue1410HighOrderLineAngleRust.integration.test.ts"),
  targetFile("test/moduleCollectionCarryRust.integration.test.ts"),
  targetFile("test/moduleOptionalPointIterationRust.integration.test.ts"),
  targetFile("test/issue1412LineAngleInteractionRust.integration.test.ts"),
  targetFile("test/issue1415ScalarMetamorphicRust.integration.test.ts"),
  targetFile("test/issue1417ControlFlowMetamorphicRust.integration.test.ts"),
  targetFile("test/issue1419EvaluatorBoundaryCalibrationRust.integration.test.ts"),
  targetFile("test/issue1421EvaluatorStrategyRust.integration.test.ts"),
  targetFile("test/issue1421SensitivityRust.integration.test.ts"),
  targetFile("test/issue1423EvaluatorStrategyRust.integration.test.ts"),
  targetFile("test/issue1426MutationSensitiveRust.integration.test.ts"),
  targetFile("test/issue1428TargetedStage7Rust.integration.test.ts"),
  targetFile("test/issue1515PatternEvaluation.integration.test.ts"),
  targetFile("src/output/outputCore.issue1458.test.ts"),
  targetFile("src/output/outputCore.issue1509.integration.test.ts"),
  targetFile("src/output/outputCore.issue1748.integration.test.ts"),
  targetFile("test/issue1493ModuleEvaluation.integration.test.ts"),
  targetFile("test/scalarInspectionRust.integration.test.ts"),
  targetFile("test/issue1947SingleCarryPhaseInspection.integration.test.ts"),
  targetFile("test/issue3353GeometryCarryDirectIteration.integration.test.ts"),
  targetFile("test/drawablePropertyInspectionRust.integration.test.ts"),
  targetFile("test/issue2151RawTextOperatorInspection.integration.test.ts"),
  targetFile("test/issue1948OutputNumericInspection.integration.test.ts"),
  targetFile("test/issue3205OptionalRecordText.integration.test.ts"),
  targetFile("test/issue3344OptionalRecordOrdinaryAccess.integration.test.ts"),
  targetFile("test/issue3395NestedRecordFrame.integration.test.ts"),
  targetFile("test/issue3392RecordGeometryMatch.integration.test.ts"),
  targetFile("test/issue3401RequiredRecordNone.integration.test.ts"),
  targetFile("test/issue3401OptionalRecordReference.integration.test.ts"),
  targetFile("test/issue2094DynamicVisibleRust.integration.test.ts"),
  targetFile("test/issue3206ConditionalFramePreparation.integration.test.ts"),
  targetFile("mcp-server/test/documentEvaluation.test.ts")
];
const allTargetFiles = [...existingTargetFiles, outputPreviewFile, ...migratedTargetFiles];
const binaryKey = "rustStdioParityBinaryPath";
const stdioBinaryName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
const fixtureTargetFiles = [
  targetFile("test/arithmeticOperatorNumericRuntimeRust.integration.test.ts"),
  targetFile("test/recordScalarNumericFallbackRust.integration.test.ts"),
  targetFile("test/geometryValueForRust.integration.test.ts"),
  targetFile("src/geometry/authoredGeometryReferenceResolution.test.ts"),
  targetFile("src/dsl/moduleScalarRuntime.integration.test.ts"),
  targetFile("src/dsl/moduleMaterialization.test.ts"),
  targetFile("src/geometry/geometryValueConstruction.integration.test.ts"),
  targetFile("src/geometry/textTemplateEvaluationIntegration.test.ts"),
  targetFile("src/document/inlineModulePlanner.test.ts")
];
const namedKnotTargetFile = targetFile("src/dsl/bezierNamedKnots.integration.test.ts");
const fixtureBinaryKey = "rustFixtureParityBinaryPath";
const fixtureBinaryName = process.platform === "win32" ? "evaluate_fixture.exe" : "evaluate_fixture";
const mixedTargetFiles = [...allTargetFiles, ...fixtureTargetFiles, namedKnotTargetFile];
const stdioSnapshot = (generation: number) => ({
  directory: `/tmp/nuinuicad-rust-snapshot-generation-${generation}`,
  binary: `/tmp/nuinuicad-rust-snapshot-generation-${generation}/${stdioBinaryName}`
});
const fixtureSnapshot = (generation: number) => ({
  directory: `/tmp/nuinuicad-fixture-snapshot-generation-${generation}`,
  binary: `/tmp/nuinuicad-fixture-snapshot-generation-${generation}/${fixtureBinaryName}`
});

type RerunHandler = (specifications: TestSpecification[]) => Promise<void>;

const specificationsFor = (files: string[]): TestSpecification[] =>
  files.map(moduleId => ({ moduleId }) as TestSpecification);

const createProject = (files: string[], watch = false) => {
  const provided: Array<[unknown, unknown]> = [];
  let rerunHandler: RerunHandler | undefined;
  const config = { root: repositoryRoot, watch, watchTriggerPatterns: [] as Array<{
    pattern: RegExp;
    testsToRun: () => string[];
  }> };
  const project = {
    vitest: {
      filenamePattern: undefined,
      config,
      getRelevantTestSpecifications: vi.fn(async () => specificationsFor(files))
    },
    provide: vi.fn((key: unknown, value: unknown) => { provided.push([key, value]); }),
    onTestsRerun: vi.fn((callback: RerunHandler) => { rerunHandler = callback; })
  } as unknown as TestProject;
  return {
    project,
    config,
    provided,
    get rerunHandler() { return rerunHandler; }
  };
};

const createDependencies = (stdioSnapshotCount = 1, fixtureSnapshotCount = stdioSnapshotCount) => {
  const stdioSnapshots = Array.from({ length: stdioSnapshotCount }, (_, index) => stdioSnapshot(index + 1));
  const fixtureSnapshots = Array.from({ length: fixtureSnapshotCount }, (_, index) => fixtureSnapshot(index + 1));
  const liveSnapshots = new Set<string>();
  let failingSnapshotArtifact: unknown;
  let activeBuilds = 0;
  let maximumConcurrentBuilds = 0;
  const runCargoBuild = vi.fn(async (artifact?: unknown) => {
    if (artifact !== undefined && artifact !== "stdio" && artifact !== "fixture") {
      throw new Error(`Unexpected Rust artifact: ${String(artifact)}`);
    }
    activeBuilds += 1;
    maximumConcurrentBuilds = Math.max(maximumConcurrentBuilds, activeBuilds);
    await Promise.resolve();
    activeBuilds -= 1;
    return { stdout: "", stderr: "" };
  });
  const createSnapshot = vi.fn((artifact?: unknown) => {
    if (artifact === failingSnapshotArtifact) {
      failingSnapshotArtifact = undefined;
      throw new Error(`Injected ${String(artifact)} snapshot publication failure`);
    }
    const snapshot = artifact === "fixture" ? fixtureSnapshots.shift() : stdioSnapshots.shift();
    if (!snapshot) throw new Error(`No ${String(artifact ?? "stdio")} test snapshot remains`);
    liveSnapshots.add(snapshot.directory);
    return snapshot;
  });
  const removeSnapshot = vi.fn((directory: string, options: { recursive: true; force: true }) => {
    if (directory.length === 0 || !options.recursive || !options.force) {
      throw new Error("Snapshot cleanup must be recursive and forced");
    }
    liveSnapshots.delete(directory);
  });
  return {
    runCargoBuild,
    createSnapshot,
    removeSnapshot,
    liveSnapshots,
    failSnapshotPublication(artifact: unknown) { failingSnapshotArtifact = artifact; },
    get maximumConcurrentBuilds() { return maximumConcurrentBuilds; }
  };
};

describe("Rust stdio global prebuild selection", () => {
  it.each([outputPreviewFile, targetFile("src/vscode/VSCodeApp.test.tsx"), targetFile("src/vscode/VSCodeDrawingCanvas.test.tsx"), targetFile("test/authoredFromMoveOrder.integration.test.ts"), targetFile("test/printCalibrationPdf.integration.test.ts"), targetFile("src/vscode/canvasMixedPolarDrag.test.ts")])(
    "selects the Canvas/Output Preview Rust suite by its exact test-file identity: %s", async (file) => {
      const dependencies = createDependencies();
      const { project, provided } = createProject([file]);

      const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

      expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
      expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1])
        .toBe(stdioSnapshot(1).binary);
      cleanup?.();
    }
  );

  it.each([
    targetFile("vscode-extension/src/extension.test.ts"),
    targetFile("vscode-extension/src/extensionSourceCommands.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePick.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickConstruction.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickOrdinaryConstruction.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickMeasurementConstruction.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickModuleConstruction.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickAuthoringConstruction.test.ts"),
    targetFile("vscode-extension/src/extensionReferencePickSewing.test.ts"),
    targetFile("vscode-extension/src/extensionMutation.test.ts"),
    targetFile("vscode-extension/src/referencePickCommandFeature.test.ts")
  ])("prebuilds and provides stdio when changed tests select only %s", async (file) => {
    const dependencies = createDependencies();
    const { project, provided } = createProject([file]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    try {
      expect(dependencies.runCargoBuild).toHaveBeenCalledExactlyOnceWith("stdio");
      expect(provided).toEqual([[binaryKey, ""], [binaryKey, stdioSnapshot(1).binary]]);
    } finally {
      cleanup?.();
    }
  });

  it.each(existingTargetFiles)("keeps existing Rust stdio suite selection for %s", async file => {
    const dependencies = createDependencies();
    const { project } = createProject([file]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
    cleanup?.();
  });

  it.each(migratedTargetFiles)("selects each migrated Rust stdio suite by its exact test-file identity: %s", async file => {
    const dependencies = createDependencies();
    const { project, provided } = createProject([file]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
    expect(dependencies.createSnapshot).toHaveBeenCalledTimes(1);
    expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1])
      .toBe(stdioSnapshot(1).binary);
    cleanup?.();
  });

  it.each([
    targetFile("src/vscode/OutputPreviewApp.test.tsx.backup"),
    targetFile("src/vscode/OutputPreviewApp.tsx"),
    ...migratedTargetFiles.map(file => `${file}.backup`)
  ])("does not select an unrelated or similarly named test file: %s", async file => {
    const dependencies = createDependencies();
    const { project } = createProject([file]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
    expect(dependencies.createSnapshot).not.toHaveBeenCalled();
    expect(project.provide).not.toHaveBeenCalled();
    expect(cleanup).toBeUndefined();
  });

  it("keeps #1509 compile-only selection free of native setup", async () => {
    vi.stubEnv("ISSUE1509_VALIDATE_ONLY", "1");
    try {
      const dependencies = createDependencies();
      const { project } = createProject([targetFile("src/output/outputCore.issue1509.integration.test.ts")]);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(project);
      expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(project.provide).not.toHaveBeenCalled();
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("uses one global prebuild for the combined selected suites", async () => {
    const dependencies = createDependencies();
    const { project, provided } = createProject(allTargetFiles);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
    expect(dependencies.createSnapshot).toHaveBeenCalledTimes(1);
    expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1])
      .toBe(stdioSnapshot(1).binary);
    cleanup?.();
  });

  const conditionalFixtureRuntimeFiles = [
    targetFile("test/extractDeclarationRuntime.test.ts"),
    targetFile("test/extractIntervalRuntime.test.ts"),
    targetFile("test/transformCopyDeclarationRuntime.test.ts"),
    targetFile("test/tangentAngleRuntime.test.ts"),
    targetFile("test/pathDistanceRuntime.test.ts")
  ];

  const conditionalBothFile = targetFile("test/evaluationParity.test.ts");
  const conditionalStdioFile = targetFile("test/issue1701ExtractMoveConst.test.ts");
  it.each([undefined, "0"] as const)("does not prepare conditional stdio or mixed parity files with parity=%j", async flag => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", flag);
    try {
      const dependencies = createDependencies();
      const harness = createProject([conditionalBothFile, conditionalStdioFile], true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(harness.provided).toEqual([]);
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    [[conditionalStdioFile], ["stdio"]],
    [[conditionalBothFile], ["stdio", "fixture"]],
    [[conditionalBothFile, conditionalStdioFile, targetFile("test/pathDistanceRuntime.test.ts")], ["stdio", "fixture"]],
    [[conditionalBothFile + ".backup", conditionalStdioFile + ".backup"], []]
  ] as const)("prepares exact conditional targets once per generation: %j", async (files, artifacts) => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", "1");
    try {
      const dependencies = createDependencies(2);
      const harness = createProject([...files], true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      const calls = artifacts.map(artifact => [artifact]);
      expect(dependencies.runCargoBuild.mock.calls).toEqual(calls);
      expect(dependencies.createSnapshot.mock.calls).toEqual(calls);
      if (!artifacts.length) {
        expect(harness.provided).toEqual([]);
        expect(cleanup).toBeUndefined();
        return;
      }
      expect(harness.provided.filter(([, value]) => value !== "")).toEqual([
        [binaryKey, stdioSnapshot(1).binary],
        ...(artifacts.some(artifact => artifact === "fixture") ? [[fixtureBinaryKey, fixtureSnapshot(1).binary]] : [])
      ]);
      await harness.rerunHandler!(specificationsFor([...files]));
      expect(dependencies.runCargoBuild.mock.calls).toEqual([...calls, ...calls]);
      expect(dependencies.createSnapshot.mock.calls).toEqual([...calls, ...calls]);
      expect(dependencies.maximumConcurrentBuilds).toBe(1);
      cleanup?.();
      expect(dependencies.liveSnapshots.size).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(conditionalFixtureRuntimeFiles.flatMap(file => ([undefined, "0"] as const).map(flag => [file, flag] as const)))(
    "does no Rust setup for the exact conditional fixture suite %s with parity=%j", async (file, flag) => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", flag);
    try {
      const dependencies = createDependencies();
      const harness = createProject([file], true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(harness.provided).toEqual([]);
      expect(harness.rerunHandler).toBeUndefined();
      expect(harness.config.watchTriggerPatterns).toEqual([]);
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(conditionalFixtureRuntimeFiles)("does not select a similarly named conditional fixture suite %s", async file => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", "1");
    try {
      const dependencies = createDependencies();
      const harness = createProject([file + ".backup"], true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(harness.provided).toEqual([]);
      expect(cleanup).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(conditionalFixtureRuntimeFiles)("prepares only one immutable fixture for %s per selected parity watch generation", async file => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", "1");
    try {
      const dependencies = createDependencies(2);
      const harness = createProject([file], true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      expect(dependencies.runCargoBuild.mock.calls).toEqual([["fixture"]]);
      expect(harness.provided).toEqual([[fixtureBinaryKey, ""], [fixtureBinaryKey, fixtureSnapshot(1).binary]]);
      expect(harness.config.watchTriggerPatterns.flatMap(trigger => trigger.testsToRun()))
        .toContain(relative(repositoryRoot, file).replace(/\\/g, "/"));

      await harness.rerunHandler!(specificationsFor([file + ".backup"]));
      expect(dependencies.runCargoBuild.mock.calls).toEqual([["fixture"]]);
      await harness.rerunHandler!(specificationsFor([file]));
      expect(dependencies.runCargoBuild.mock.calls).toEqual([["fixture"], ["fixture"]]);
      expect(dependencies.createSnapshot.mock.calls).toEqual([["fixture"], ["fixture"]]);
      expect(harness.provided.slice(-2)).toEqual([[fixtureBinaryKey, ""], [fixtureBinaryKey, fixtureSnapshot(2).binary]]);
      expect(dependencies.removeSnapshot).not.toHaveBeenCalled();
      cleanup?.();
      expect(dependencies.liveSnapshots.size).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([undefined, "1"])("keeps mixed fixture and stdio preparation shared with conditional parity=%j", async flag => {
    vi.stubEnv("VITE_RUN_RUST_PARITY", flag);
    try {
      const dependencies = createDependencies(2);
      const both = [...conditionalFixtureRuntimeFiles, fixtureTargetFiles[0]!, existingTargetFiles[0]!];
      const harness = createProject(both, true);
      const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
      expect(dependencies.runCargoBuild.mock.calls).toEqual([["stdio"], ["fixture"]]);
      expect(harness.provided).toEqual([
        [binaryKey, ""], [fixtureBinaryKey, ""],
        [binaryKey, stdioSnapshot(1).binary], [fixtureBinaryKey, fixtureSnapshot(1).binary]
      ]);
      await harness.rerunHandler!(specificationsFor(both));
      expect(dependencies.runCargoBuild.mock.calls).toEqual([["stdio"], ["fixture"], ["stdio"], ["fixture"]]);
      expect(dependencies.maximumConcurrentBuilds).toBe(1);
      cleanup?.();
      expect(dependencies.liveSnapshots.size).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each(fixtureTargetFiles)("selects the single-shot fixture suite by exact file identity: %s", async file => {
    const dependencies = createDependencies();
    const { project, provided } = createProject([file]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
    expect(dependencies.runCargoBuild).toHaveBeenCalledWith("fixture");
    expect(dependencies.createSnapshot).toHaveBeenCalledTimes(1);
    expect(dependencies.createSnapshot).toHaveBeenCalledWith("fixture");
    expect(provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1])
      .toBe(fixtureSnapshot(1).binary);
    expect(provided.some(([key]) => key === binaryKey)).toBe(false);
    cleanup?.();
  });

  it.each([...fixtureTargetFiles, namedKnotTargetFile].map(file => `${file}.backup`))(
    "does not select an unrelated or similarly named fixture test: %s",
    async file => {
      const dependencies = createDependencies();
      const { project } = createProject([file]);

      const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

      expect(dependencies.runCargoBuild).not.toHaveBeenCalled();
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(project.provide).not.toHaveBeenCalled();
      expect(cleanup).toBeUndefined();
    }
  );

  it("builds both immutable artifacts for the exact named Bezier knot suite", async () => {
    const dependencies = createDependencies();
    const { project, provided } = createProject([namedKnotTargetFile]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
    expect(dependencies.createSnapshot.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
    expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe(stdioSnapshot(1).binary);
    expect(provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe(fixtureSnapshot(1).binary);
    cleanup?.();
  });

  it("builds both selected artifacts once and sequentially in the shared setup queue", async () => {
    const dependencies = createDependencies();
    const { project, provided } = createProject(mixedTargetFiles);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
    expect(dependencies.maximumConcurrentBuilds).toBe(1);
    expect(dependencies.createSnapshot.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
    expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1])
      .toBe(stdioSnapshot(1).binary);
    expect(provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1])
      .toBe(fixtureSnapshot(1).binary);
    cleanup?.();
  });

  it("invalidates all selected keys before mixed builds and removes the first snapshot when the second Cargo build fails", async () => {
    const dependencies = createDependencies();
    const { project, provided } = createProject(mixedTargetFiles);
    const buildStartPaths: unknown[][] = [];
    dependencies.runCargoBuild.mockImplementation(async artifact => {
      buildStartPaths.push([
        provided.filter(([key]) => key === binaryKey).at(-1)?.[1],
        provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]
      ]);
      if (artifact === "fixture") {
        throw Object.assign(new Error("fixture Cargo stopped"), {
          code: 101,
          stdout: "",
          stderr: "fixture Cargo diagnostic"
        });
      }
      return { stdout: "", stderr: "" };
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/Rust evaluate_fixture Cargo build failed.*exit code 101/);

      expect(buildStartPaths).toEqual([["", ""], ["", ""]]);
      expect(dependencies.createSnapshot.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio"]);
      expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory))
        .toEqual([stdioSnapshot(1).directory]);
      for (const key of [binaryKey, fixtureBinaryKey]) {
        const values = provided.filter(([providedKey]) => providedKey === key).map(([, value]) => value);
        expect(values.length).toBeGreaterThan(0);
        expect(values.every(value => value === "")).toBe(true);
      }
      expect(dependencies.liveSnapshots.size).toBe(0);
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("evaluate_fixture Cargo build failed"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("leaves both keys invalid and no snapshots when the first mixed Cargo build fails", async () => {
    const dependencies = createDependencies();
    dependencies.runCargoBuild.mockRejectedValueOnce(Object.assign(new Error("stdio Cargo stopped"), {
      code: 101,
      stdout: "",
      stderr: "stdio Cargo diagnostic"
    }));
    const { project, provided } = createProject(mixedTargetFiles);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/Rust evaluation_stdio Cargo build failed.*exit code 101/);

      expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio"]);
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      for (const key of [binaryKey, fixtureBinaryKey]) {
        const values = provided.filter(([providedKey]) => providedKey === key).map(([, value]) => value);
        expect(values.length).toBeGreaterThan(0);
        expect(values.every(value => value === "")).toBe(true);
      }
      expect(dependencies.liveSnapshots.size).toBe(0);
      expect(dependencies.removeSnapshot).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("evaluation_stdio Cargo build failed"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("cleans the staged first snapshot and invalidates both keys when the second mixed snapshot fails", async () => {
    const dependencies = createDependencies();
    dependencies.failSnapshotPublication("fixture");
    const { project, provided } = createProject(mixedTargetFiles);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/Rust evaluate_fixture build succeeded.*snapshot could not be published/);

      expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
      expect(dependencies.createSnapshot.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture"]);
      expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory))
        .toEqual([stdioSnapshot(1).directory]);
      for (const key of [binaryKey, fixtureBinaryKey]) {
        const values = provided.filter(([providedKey]) => providedKey === key).map(([, value]) => value);
        expect(values.length).toBeGreaterThan(0);
        expect(values.every(value => value === "")).toBe(true);
      }
      expect(dependencies.liveSnapshots.size).toBe(0);
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("fixture build succeeded"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("retains both successful mixed watch generations until teardown", async () => {
    const dependencies = createDependencies(2, 2);
    const harness = createProject(mixedTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);

    await harness.rerunHandler!(specificationsFor(mixedTargetFiles));

    expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact))
      .toEqual(["stdio", "fixture", "stdio", "fixture"]);
    expect(dependencies.liveSnapshots).toEqual(new Set([
      stdioSnapshot(1).directory,
      fixtureSnapshot(1).directory,
      stdioSnapshot(2).directory,
      fixtureSnapshot(2).directory
    ]));
    expect(dependencies.removeSnapshot).not.toHaveBeenCalled();

    cleanup?.();

    expect(dependencies.liveSnapshots.size).toBe(0);
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      stdioSnapshot(1).directory,
      fixtureSnapshot(1).directory,
      stdioSnapshot(2).directory,
      fixtureSnapshot(2).directory
    ]);
  });

  it("keeps prior mixed snapshots but invalidates both keys when the first watch Cargo build fails", async () => {
    const dependencies = createDependencies(2, 2);
    const harness = createProject(mixedTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const firstStdioPath = harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1];
    const firstFixturePath = harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1];
    dependencies.runCargoBuild.mockRejectedValueOnce(Object.assign(new Error("stdio watch Cargo stopped"), {
      code: 101,
      stdout: "",
      stderr: "stdio watch diagnostic"
    }));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(harness.rerunHandler!(specificationsFor(mixedTargetFiles)))
        .rejects.toThrow(/Rust evaluation_stdio Cargo build failed.*exit code 101/);

      expect(harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe("");
      expect(harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe("");
      expect(dependencies.liveSnapshots).toEqual(new Set([stdioSnapshot(1).directory, fixtureSnapshot(1).directory]));
      expect(dependencies.removeSnapshot).not.toHaveBeenCalled();
    } finally {
      errorLog.mockRestore();
    }

    expect(firstStdioPath).toBe(stdioSnapshot(1).binary);
    expect(firstFixturePath).toBe(fixtureSnapshot(1).binary);
    cleanup?.();
    expect(dependencies.liveSnapshots.size).toBe(0);
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      stdioSnapshot(1).directory,
      fixtureSnapshot(1).directory
    ]);
  });

  it("cleans the staged stdio snapshot and retains prior mixed snapshots when fixture watch Cargo fails", async () => {
    const dependencies = createDependencies(2, 2);
    const harness = createProject(mixedTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    dependencies.runCargoBuild
      .mockResolvedValueOnce({ stdout: "", stderr: "" })
      .mockRejectedValueOnce(Object.assign(new Error("fixture watch Cargo stopped"), {
        code: 101,
        stdout: "",
        stderr: "fixture watch diagnostic"
      }));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(harness.rerunHandler!(specificationsFor(mixedTargetFiles)))
        .rejects.toThrow(/Rust evaluate_fixture Cargo build failed.*exit code 101/);

      expect(harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe("");
      expect(harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe("");
      expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory))
        .toEqual([stdioSnapshot(2).directory]);
      expect(dependencies.liveSnapshots).toEqual(new Set([stdioSnapshot(1).directory, fixtureSnapshot(1).directory]));
    } finally {
      errorLog.mockRestore();
    }

    cleanup?.();
    expect(dependencies.liveSnapshots.size).toBe(0);
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      stdioSnapshot(2).directory,
      stdioSnapshot(1).directory,
      fixtureSnapshot(1).directory
    ]);
  });

  it("cleans the staged stdio snapshot when fixture snapshot publication fails during watch refresh", async () => {
    const dependencies = createDependencies(2, 2);
    const harness = createProject(mixedTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    dependencies.failSnapshotPublication("fixture");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(harness.rerunHandler!(specificationsFor(mixedTargetFiles)))
        .rejects.toThrow(/Rust evaluate_fixture build succeeded.*snapshot could not be published/);

      expect(harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe("");
      expect(harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe("");
      expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory))
        .toEqual([stdioSnapshot(2).directory]);
      expect(dependencies.liveSnapshots).toEqual(new Set([stdioSnapshot(1).directory, fixtureSnapshot(1).directory]));
    } finally {
      errorLog.mockRestore();
    }

    cleanup?.();
    expect(dependencies.liveSnapshots.size).toBe(0);
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      stdioSnapshot(2).directory,
      stdioSnapshot(1).directory,
      fixtureSnapshot(1).directory
    ]);
  });

  it("does not invalidate an unselected fixture key during a stdio-only watch refresh", async () => {
    const dependencies = createDependencies(2, 1);
    const harness = createProject(mixedTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);

    await harness.rerunHandler!(specificationsFor([allTargetFiles[0]!]));

    expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["stdio", "fixture", "stdio"]);
    expect(harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1])
      .toBe(fixtureSnapshot(1).binary);
    cleanup?.();
    expect(dependencies.liveSnapshots.size).toBe(0);
  });

  it("reuses the published snapshot identity and cleans up every run generation", async () => {
    const dependencies = createDependencies(2);
    const harness = createProject(allTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const firstPath = harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1];
    expect(firstPath).toBe(stdioSnapshot(1).binary);

    const rerunHandler = harness.rerunHandler;
    expect(rerunHandler).toBeTypeOf("function");
    await rerunHandler!(specificationsFor(allTargetFiles));
    const publishedPaths = harness.provided.filter(([key, value]) => key === binaryKey && typeof value === "string" && value.length > 0)
      .map(([, value]) => value);
    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(2);
    expect(publishedPaths).toEqual([
      stdioSnapshot(1).binary,
      stdioSnapshot(2).binary
    ]);

    cleanup?.();
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      stdioSnapshot(1).directory,
      stdioSnapshot(2).directory
    ]);
  });

  it("rebuilds once when a Rust source watch trigger invalidates the selected run", async () => {
    const dependencies = createDependencies(2);
    const harness = createProject(allTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const trigger = harness.config.watchTriggerPatterns[0]!;
    const rustSource = targetFile("rust-evaluator/src/evaluator.rs").replace(/\\/g, "/");
    const cargoLock = targetFile("rust-evaluator/Cargo.lock").replace(/\\/g, "/");
    expect(trigger.pattern.test(rustSource)).toBe(true);
    expect(trigger.pattern.test(cargoLock)).toBe(true);
    expect(trigger.pattern.test(targetFile("docs/ARCHITECTURE.md").replace(/\\/g, "/"))).toBe(false);
    expect(trigger.testsToRun()).toEqual(allTargetFiles.map(file => relative(repositoryRoot, file).replace(/\\/g, "/")));

    const rerunHandler = harness.rerunHandler;
    expect(rerunHandler).toBeTypeOf("function");
    await rerunHandler!(specificationsFor(allTargetFiles));

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(2);
    expect(dependencies.createSnapshot).toHaveBeenCalledTimes(2);
    cleanup?.();
    expect(dependencies.removeSnapshot).toHaveBeenCalledTimes(2);
  });

  it("refreshes only the fixture artifact for example changes and preserves old snapshots until teardown", async () => {
    const dependencies = createDependencies(1, 2);
    const onlyFixture = targetFile("test/geometryValueForRust.integration.test.ts");
    const harness = createProject([onlyFixture], true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const firstPath = harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1];
    expect(firstPath).toBe(fixtureSnapshot(1).binary);

    const fixtureTrigger = harness.config.watchTriggerPatterns.find(trigger =>
      trigger.pattern.test(targetFile("rust-evaluator/examples/evaluate_fixture.rs").replace(/\\/g, "/"))
    );
    expect(fixtureTrigger).toBeDefined();
    expect(fixtureTrigger?.testsToRun()).toEqual([relative(repositoryRoot, onlyFixture).replace(/\\/g, "/")]);
    const commonTrigger = harness.config.watchTriggerPatterns.find(trigger =>
      trigger.pattern.test(targetFile("rust-evaluator/Cargo.toml").replace(/\\/g, "/"))
    );
    expect(commonTrigger).toBeDefined();
    for (const changedRustInput of [
      "rust-evaluator/Cargo.toml",
      "rust-evaluator/Cargo.lock",
      "rust-evaluator/build.rs",
      "rust-evaluator/src/evaluator.rs"
    ]) {
      expect(commonTrigger?.pattern.test(targetFile(changedRustInput).replace(/\\/g, "/"))).toBe(true);
    }
    expect(fixtureTrigger?.pattern.test(targetFile("rust-evaluator/src/evaluator.rs").replace(/\\/g, "/"))).toBe(false);
    expect(commonTrigger?.testsToRun()).toEqual([relative(repositoryRoot, onlyFixture).replace(/\\/g, "/")]);

    await harness.rerunHandler!(specificationsFor([onlyFixture]));

    expect(dependencies.runCargoBuild.mock.calls.map(([artifact]) => artifact)).toEqual(["fixture", "fixture"]);
    expect(harness.provided.filter(([key, value]) => key === fixtureBinaryKey && typeof value === "string" && value.length > 0)
      .map(([, value]) => value)).toEqual([
      fixtureSnapshot(1).binary,
      fixtureSnapshot(2).binary
    ]);
    expect(dependencies.removeSnapshot).not.toHaveBeenCalled();

    cleanup?.();
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory)).toEqual([
      fixtureSnapshot(1).directory,
      fixtureSnapshot(2).directory
    ]);
  });

  it("clears the previous snapshot before a failed watch-generation rebuild", async () => {
    const dependencies = createDependencies(2);
    const harness = createProject(allTargetFiles, true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const firstPath = harness.provided.filter(([key]) => key === binaryKey).at(-1)?.[1];
    expect(firstPath).toBe(stdioSnapshot(1).binary);
    dependencies.runCargoBuild.mockRejectedValueOnce(Object.assign(new Error("Cargo stopped"), {
      code: 101,
      stdout: "",
      stderr: "Cargo diagnostic"
    }));

    await expect(harness.rerunHandler!(specificationsFor(allTargetFiles)))
      .rejects.toThrow(/Rust evaluation_stdio Cargo build failed.*exit code 101/);

    expect(harness.provided.filter(([key]) => key === binaryKey).map(([, value]) => value))
      .toEqual(["", firstPath, "", ""]);
    expect(dependencies.createSnapshot).toHaveBeenCalledTimes(1);
    cleanup?.();
    expect(dependencies.removeSnapshot.mock.calls.map(([directory]) => directory))
      .toEqual([stdioSnapshot(1).directory]);
  });

  it("preserves a clear failure and empty injection when Cargo prebuild fails", async () => {
    const dependencies = createDependencies();
    const buildError = Object.assign(new Error("Cargo stopped"), {
      code: 101,
      stdout: "",
      stderr: "Cargo diagnostic"
    });
    dependencies.runCargoBuild.mockRejectedValue(buildError);
    const { project, provided } = createProject([outputPreviewFile]);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/Rust evaluation_stdio Cargo build failed.*exit code 101/);
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe("");
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("Cargo build failed"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("preserves a clear failure and empty injection when snapshot publication fails", async () => {
    const dependencies = createDependencies();
    dependencies.createSnapshot.mockImplementation(() => { throw new Error("snapshot publication fault"); });
    const { project, provided } = createProject([outputPreviewFile]);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/executable snapshot could not be published/);
      expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
      expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1]).toBe("");
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("snapshot could not be published"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("clears the fixture provided path when its prebuild fails", async () => {
    const dependencies = createDependencies();
    dependencies.runCargoBuild.mockRejectedValueOnce(Object.assign(new Error("Cargo stopped"), {
      code: 101,
      stdout: "",
      stderr: "fixture Cargo diagnostic"
    }));
    const { project, provided } = createProject([fixtureTargetFiles[0]!]);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/Rust evaluate_fixture Cargo build failed.*exit code 101/);
      expect(provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe("");
      expect(provided.some(([key]) => key === binaryKey)).toBe(false);
      expect(dependencies.createSnapshot).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("evaluate_fixture Cargo build failed"));
    } finally {
      errorLog.mockRestore();
    }
  });

  it("clears the fixture provided path when its snapshot cannot be published", async () => {
    const dependencies = createDependencies();
    dependencies.createSnapshot.mockImplementation(() => { throw new Error("fixture snapshot publication fault"); });
    const { project, provided } = createProject([fixtureTargetFiles[0]!]);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    try {
      await expect(createRustStdioGlobalSetup(dependencies)(project))
        .rejects.toThrow(/evaluate_fixture build succeeded.*snapshot could not be published/);
      expect(dependencies.runCargoBuild).toHaveBeenCalledWith("fixture");
      expect(provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1]).toBe("");
      expect(dependencies.removeSnapshot).not.toHaveBeenCalled();
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining("evaluate_fixture build succeeded"));
    } finally {
      errorLog.mockRestore();
    }
  });
});

it("#3039 the independently enrolled const-reader native receipt suite exists",()=>{
  expect(existsSync(constReaderTargetFile)).toBe(true);
});

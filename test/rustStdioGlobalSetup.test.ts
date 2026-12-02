import { dirname, relative, resolve } from "node:path";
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
  targetFile("vscode-extension/src/multiDocumentHost.test.ts")
];
const migratedTargetFiles = [
  targetFile("test/moduleQualifiedGeometryPropertyRust.integration.test.ts"),
  targetFile("test/issue1649ConstExtend.integration.test.ts"),
  targetFile("test/issue1410HighOrderLineAngleRust.integration.test.ts"),
  targetFile("test/moduleCollectionCarryRust.integration.test.ts")
];
const allTargetFiles = [...existingTargetFiles, outputPreviewFile, ...migratedTargetFiles];
const binaryKey = "rustStdioParityBinaryPath";
const stdioBinaryName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
const fixtureTargetFiles = [
  targetFile("test/arithmeticOperatorNumericRuntimeRust.integration.test.ts"),
  targetFile("test/recordScalarNumericFallbackRust.integration.test.ts"),
  targetFile("test/geometryValueForRust.integration.test.ts"),
  targetFile("src/dsl/bezierNamedKnots.integration.test.ts")
];
const fixtureBinaryKey = "rustFixtureParityBinaryPath";
const fixtureBinaryName = process.platform === "win32" ? "evaluate_fixture.exe" : "evaluate_fixture";
const mixedTargetFiles = [...allTargetFiles, ...fixtureTargetFiles];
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
    const snapshot = artifact === "fixture" ? fixtureSnapshots.shift() : stdioSnapshots.shift();
    if (!snapshot) throw new Error(`No ${String(artifact ?? "stdio")} test snapshot remains`);
    return snapshot;
  });
  const removeSnapshot = vi.fn((directory: string, options: { recursive: true; force: true }) => {
    if (directory.length === 0 || !options.recursive || !options.force) {
      throw new Error("Snapshot cleanup must be recursive and forced");
    }
  });
  return {
    runCargoBuild,
    createSnapshot,
    removeSnapshot,
    get maximumConcurrentBuilds() { return maximumConcurrentBuilds; }
  };
};

describe("Rust stdio global prebuild selection", () => {
  it("selects OutputPreviewApp by its exact test-file identity", async () => {
    const dependencies = createDependencies();
    const { project, provided } = createProject([outputPreviewFile]);

    const cleanup = await createRustStdioGlobalSetup(dependencies)(project);

    expect(dependencies.runCargoBuild).toHaveBeenCalledTimes(1);
    expect(provided.filter(([key]) => key === binaryKey).at(-1)?.[1])
      .toBe(stdioSnapshot(1).binary);
    cleanup?.();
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

  it.each(fixtureTargetFiles.map(file => `${file}.backup`))(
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
    const harness = createProject([fixtureTargetFiles[3]!], true);
    const cleanup = await createRustStdioGlobalSetup(dependencies)(harness.project);
    const firstPath = harness.provided.filter(([key]) => key === fixtureBinaryKey).at(-1)?.[1];
    expect(firstPath).toBe(fixtureSnapshot(1).binary);

    const fixtureTrigger = harness.config.watchTriggerPatterns.find(trigger =>
      trigger.pattern.test(targetFile("rust-evaluator/examples/evaluate_fixture.rs").replace(/\\/g, "/"))
    );
    expect(fixtureTrigger).toBeDefined();
    expect(fixtureTrigger?.testsToRun()).toEqual([relative(repositoryRoot, fixtureTargetFiles[3]!).replace(/\\/g, "/")]);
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
    expect(commonTrigger?.testsToRun()).toEqual([relative(repositoryRoot, fixtureTargetFiles[3]!).replace(/\\/g, "/")]);

    await harness.rerunHandler!(specificationsFor([fixtureTargetFiles[3]!]));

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
      .toEqual(["", firstPath, ""]);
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

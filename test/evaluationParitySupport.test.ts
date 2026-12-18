// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const harness = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  startedBinaryPaths: [] as string[],
  fixtureExecutions: [] as Array<{ file: string; args: string[]; options: Record<string, unknown> }>,
  copiedFiles: [] as Array<{ source: string; destination: string }>,
  writeCargoArtifact: true,
  cargoArtifactPath: null as string | null,
  cargoArtifactFresh: false,
  cargoOutputOverride: null as string | null,
  buildError: null as Error | null
}));

vi.mock("node:child_process", () => ({ execFileSync: harness.execFileSync }));
vi.mock("node:fs", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return {
    ...actual,
    copyFileSync: (...args: Parameters<typeof actual.copyFileSync>) => {
      harness.copiedFiles.push({ source: String(args[0]), destination: String(args[1]) });
      return actual.copyFileSync(...args);
    }
  };
});
vi.mock("../src/node/rustEvaluationProcess", async importOriginal => {
  const actual = await importOriginal<typeof import("../src/node/rustEvaluationProcess")>();
  return {
    ...actual,
    RustEvaluationProcess: class {
      constructor(binaryPath: string) {
        harness.startedBinaryPaths.push(binaryPath);
      }
      request = vi.fn(async () => ({}));
      dispose = vi.fn();
    }
  };
});

import {
  createRustStdioParityClient,
  evaluateWithRustFixture,
  evaluateWithRustOptions,
  fixtureFromSource,
  optionsFor
} from "./evaluationParitySupport";

const targetEnvironmentKey = "CARGO_TARGET_DIR";
const binaryEnvironmentKey = "NUINUICAD_RUST_EVALUATION_BINARY";
const executableName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
const fixtureExecutableName = process.platform === "win32" ? "evaluate_fixture.exe" : "evaluate_fixture";
const environmentKeys = [targetEnvironmentKey, binaryEnvironmentKey] as const;

let temporaryRoot: string;
let repositoryRoot: string;
let workerRoot: string;
let previousCwd: string;
let previousPath: string | undefined;
let previousEnvironment: Partial<Record<(typeof environmentKeys)[number], string | undefined>>;

const writeExecutable = (path: string, mode = 0o755) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "test executable\n");
  chmodSync(path, mode);
  return path;
};

const defaultBinaryPath = () => join(repositoryRoot, "rust-evaluator", "target", "debug", executableName);

const createClient = (options?: Parameters<typeof createRustStdioParityClient>[1]) => {
  const client = createRustStdioParityClient(repositoryRoot, options);
  client.dispose();
  return client;
};

const cargoCall = (index = 0) => {
  const call = harness.execFileSync.mock.calls[index];
  if (!call) throw new Error(`missing Cargo call ${index}`);
  return {
    command: call[0] as string,
    args: call[1] as string[],
    options: call[2] as { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; stdio?: string }
  };
};

beforeEach(() => {
  previousCwd = process.cwd();
  previousPath = process.env.PATH;
  previousEnvironment = Object.fromEntries(environmentKeys.map(key => [key, process.env[key]]));
  temporaryRoot = mkdtempSync(join(tmpdir(), "nuinuicad-parity-helper-test-"));
  repositoryRoot = join(temporaryRoot, "repository");
  workerRoot = join(temporaryRoot, "worker");
  mkdirSync(repositoryRoot, { recursive: true });
  mkdirSync(workerRoot, { recursive: true });
  process.chdir(workerRoot);
  for (const key of environmentKeys) delete process.env[key];

  harness.execFileSync.mockReset();
  harness.startedBinaryPaths.length = 0;
  harness.fixtureExecutions.length = 0;
  harness.copiedFiles.length = 0;
  harness.writeCargoArtifact = true;
  harness.cargoArtifactPath = null;
  harness.cargoArtifactFresh = false;
  harness.cargoOutputOverride = null;
  harness.buildError = null;
  harness.execFileSync.mockImplementation((command: string, args: string[], options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
  } & Record<string, unknown>) => {
    if (command !== "cargo") {
      harness.fixtureExecutions.push({ file: command, args, options });
      return JSON.stringify({});
    }
    if (harness.buildError) throw harness.buildError;
    const targetDirectory = resolve(
      options.cwd ?? repositoryRoot,
      options.env?.[targetEnvironmentKey] ?? process.env[targetEnvironmentKey] ?? join("rust-evaluator", "target")
    );
    const fixtureExample = args.includes("--example") && args.includes("evaluate_fixture");
    const artifactPath = harness.cargoArtifactPath ?? (fixtureExample
        ? join(targetDirectory, "debug", "examples", fixtureExecutableName)
        : join(targetDirectory, "debug", executableName));
    if (harness.writeCargoArtifact) writeExecutable(artifactPath);
    const targetName = fixtureExample ? "evaluate_fixture" : "evaluation_stdio";
    return harness.cargoOutputOverride ?? [
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: targetName, kind: [fixtureExample ? "example" : "bin"] },
        executable: artifactPath,
        fresh: harness.cargoArtifactFresh
      }),
      JSON.stringify({ reason: "build-finished", success: true })
    ].join("\n");
  });
});

afterEach(() => {
  process.chdir(previousCwd);
  if (previousPath === undefined) delete process.env.PATH;
  else process.env.PATH = previousPath;
  for (const key of environmentKeys) {
    const value = previousEnvironment[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(temporaryRoot, { recursive: true, force: true });
});

describe("createRustStdioParityClient executable selection", () => {
  it("uses and validates an explicit prebuilt executable without Cargo or ambient overrides", () => {
    const external = writeExecutable(join(workerRoot, "external", executableName));
    const prebuiltRelativePath = "prebuilt/evaluation_stdio";
    writeExecutable(join(workerRoot, prebuiltRelativePath));
    process.env[targetEnvironmentKey] = "ambient-target";
    process.env[binaryEnvironmentKey] = external;

    createClient({ prebuiltBinaryPath: prebuiltRelativePath });

    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([resolve(process.cwd(), prebuiltRelativePath)]);
  });

  it("rejects a prebuilt executable combined with a target directory before building", () => {
    const prebuilt = writeExecutable(join(workerRoot, "prebuilt", executableName));

    expect(() => createRustStdioParityClient(repositoryRoot, {
      prebuiltBinaryPath: prebuilt,
      targetDirectory: "target"
    } as never)).toThrow(/mutually exclusive/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each(["", "   "]) ("rejects an empty explicit prebuilt path %j", path => {
    expect(() => createRustStdioParityClient(repositoryRoot, { prebuiltBinaryPath: path })).toThrow(/prebuiltBinaryPath/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each(["", "   "]) ("rejects an empty explicit target directory %j", targetDirectory => {
    expect(() => createRustStdioParityClient(repositoryRoot, { targetDirectory })).toThrow(/targetDirectory/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each(["missing/evaluation_stdio", "a-directory"]) ("rejects a missing or non-file prebuilt artifact: %s", relativePath => {
    if (relativePath === "a-directory") mkdirSync(join(workerRoot, relativePath));
    expect(() => createRustStdioParityClient(repositoryRoot, { prebuiltBinaryPath: relativePath })).toThrow(/prebuiltBinaryPath/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it("rejects a non-executable prebuilt artifact", () => {
    const path = writeExecutable(join(workerRoot, "non-executable"), 0o644);

    expect(() => createRustStdioParityClient(repositoryRoot, { prebuiltBinaryPath: path })).toThrow(/executable/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each(["", "   "]) ("rejects an empty external override %j without fallback", value => {
    process.env[binaryEnvironmentKey] = value;

    expect(() => createRustStdioParityClient(repositoryRoot)).toThrow(/NUINUICAD_RUST_EVALUATION_BINARY/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each(["missing/external", "external-directory"]) ("rejects an invalid external override without fallback: %s", relativePath => {
    if (relativePath === "external-directory") mkdirSync(join(workerRoot, relativePath));
    process.env[binaryEnvironmentKey] = relativePath;
    writeExecutable(defaultBinaryPath());

    expect(() => createRustStdioParityClient(repositoryRoot)).toThrow(/NUINUICAD_RUST_EVALUATION_BINARY/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it("resolves an explicit relative target from repoRoot and uses it for both Cargo and spawn", () => {
    const relativeTarget = "isolated/target";
    const expectedTarget = resolve(repositoryRoot, relativeTarget);
    process.env[targetEnvironmentKey] = "ambient-target";
    process.env[binaryEnvironmentKey] = writeExecutable(join(workerRoot, "external", executableName));
    writeExecutable(defaultBinaryPath());

    createClient({ targetDirectory: relativeTarget });

    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(cargoCall().command).toBe("cargo");
    expect(cargoCall().args).toContain("--bin");
    expect(cargoCall().args).toContain("evaluation_stdio");
    expect(cargoCall().options.cwd).toBe(repositoryRoot);
    expect(cargoCall().options.env?.[targetEnvironmentKey]).toBe(expectedTarget);
    expect(harness.startedBinaryPaths).toEqual([join(expectedTarget, "debug", executableName)]);
    expect(harness.startedBinaryPaths[0]).not.toBe(defaultBinaryPath());
  });

  it("uses an explicit absolute target directory unchanged", () => {
    const absoluteTarget = join(temporaryRoot, "absolute-target");

    createClient({ targetDirectory: absoluteTarget });

    expect(cargoCall().options.env?.[targetEnvironmentKey]).toBe(absoluteTarget);
    expect(harness.startedBinaryPaths).toEqual([join(absoluteTarget, "debug", executableName)]);
  });

  it("uses a relative external override from the caller cwd and never falls back to Cargo", () => {
    const relativePath = "external/evaluation_stdio";
    writeExecutable(join(workerRoot, relativePath));
    writeExecutable(defaultBinaryPath());
    process.env[targetEnvironmentKey] = "ambient-target";
    process.env[binaryEnvironmentKey] = relativePath;

    createClient();

    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([resolve(process.cwd(), relativePath)]);
  });

  it.each(["prebuilt", "external"] as const)(
    "resolves a bare %s filename before execution despite a conflicting PATH executable",
    mode => {
      const bareName = executableName;
      writeExecutable(join(workerRoot, bareName));
      const callerExecutable = resolve(process.cwd(), bareName);
      const conflictDirectory = join(temporaryRoot, "conflicting-path");
      const pathExecutable = writeExecutable(join(conflictDirectory, bareName));
      process.env.PATH = `${conflictDirectory}${delimiter}${previousPath ?? ""}`;
      if (mode === "external") process.env[binaryEnvironmentKey] = bareName;

      createClient(mode === "prebuilt" ? { prebuiltBinaryPath: bareName } : undefined);

      expect(harness.execFileSync).not.toHaveBeenCalled();
      expect(harness.startedBinaryPaths).toEqual([callerExecutable]);
      expect(harness.startedBinaryPaths[0]).not.toBe(pathExecutable);
    }
  );

  it("resolves ambient relative Cargo targets from repoRoot, not the worker cwd", () => {
    const relativeTarget = "worker-independent-target";
    const expectedTarget = resolve(repositoryRoot, relativeTarget);
    process.env[targetEnvironmentKey] = relativeTarget;
    writeExecutable(defaultBinaryPath());

    createClient();

    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(cargoCall().options.cwd).toBe(repositoryRoot);
    expect(cargoCall().options.env?.[targetEnvironmentKey]).toBe(expectedTarget);
    expect(harness.startedBinaryPaths).toEqual([join(expectedTarget, "debug", executableName)]);
    expect(harness.startedBinaryPaths[0]).not.toBe(defaultBinaryPath());
  });

  it("supplies the repository default target explicitly when no target is configured", () => {
    createClient();

    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(cargoCall().options.env?.[targetEnvironmentKey]).toBe(join(repositoryRoot, "rust-evaluator", "target"));
    expect(harness.startedBinaryPaths).toEqual([defaultBinaryPath()]);
  });

  it("builds exactly once per local build-mode client", () => {
    createClient();
    createClient();

    expect(harness.execFileSync).toHaveBeenCalledTimes(2);
    expect(harness.startedBinaryPaths).toHaveLength(2);
  });

  it("fails before spawning when the selected build target has no executable, even if default is stale", () => {
    harness.writeCargoArtifact = false;
    writeExecutable(defaultBinaryPath());

    expect(() => createRustStdioParityClient(repositoryRoot, { targetDirectory: "new-target" }))
      .toThrow(/Cargo output|evaluation_stdio/);
    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it("rejects a stale expected executable when Cargo reports its executable at a different path", () => {
    const targetDirectory = join(temporaryRoot, "requested-target");
    const expectedBinary = writeExecutable(join(targetDirectory, "debug", executableName));
    const reportedBinary = writeExecutable(join(temporaryRoot, "actual-cargo-output", executableName));
    harness.cargoArtifactPath = reportedBinary;

    expect(() => createRustStdioParityClient(repositoryRoot, { targetDirectory }))
      .toThrow(/Cargo artifact identity mismatch/);
    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(cargoCall().args).toContain("--message-format=json-render-diagnostics");
    expect(harness.startedBinaryPaths).toEqual([]);
    expect(expectedBinary).not.toBe(reportedBinary);
  });

  it.each([
    ["missing", JSON.stringify({ reason: "build-finished", success: true })],
    ["missing executable path", JSON.stringify({
      reason: "compiler-artifact",
      target: { name: "evaluation_stdio", kind: ["bin"] },
      fresh: false
    })],
    ["ambiguous", [
      JSON.stringify({ reason: "compiler-artifact", target: { name: "evaluation_stdio", kind: ["bin"] }, executable: "/tmp/first/evaluation_stdio", fresh: true }),
      JSON.stringify({ reason: "compiler-artifact", target: { name: "evaluation_stdio", kind: ["bin"] }, executable: "/tmp/second/evaluation_stdio", fresh: false })
    ].join("\n")]
  ])("rejects %s Cargo executable artifact evidence despite a stale expected file", (caseKind, output) => {
    expect(["missing", "missing executable path", "ambiguous"]).toContain(caseKind);
    harness.cargoOutputOverride = output;
    writeExecutable(defaultBinaryPath());

    expect(() => createRustStdioParityClient(repositoryRoot, { targetDirectory: "target-with-stale-executable" }))
      .toThrow(/Cargo executable artifact/);
    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it.each([true, false])("accepts the exact host-debug artifact identity when Cargo reports fresh=%s", fresh => {
    harness.cargoArtifactFresh = fresh;
    const targetDirectory = join(temporaryRoot, "identity-target");

    createClient({ targetDirectory });

    expect(cargoCall().args).toContain("--message-format=json-render-diagnostics");
    expect(harness.startedBinaryPaths).toEqual([join(targetDirectory, "debug", executableName)]);
  });

  it("propagates Cargo build failures before constructing a Rust process", () => {
    harness.buildError = new Error("Cargo build failed deliberately");

    expect(() => createRustStdioParityClient(repositoryRoot, { targetDirectory: "failed-target" }))
      .toThrow("Cargo build failed deliberately");
    expect(harness.execFileSync).toHaveBeenCalledTimes(1);
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it("rejects invalid option objects before building", () => {
    expect(() => createRustStdioParityClient(repositoryRoot, null as never)).toThrow(/options/);
    expect(() => createRustStdioParityClient(repositoryRoot, [] as never)).toThrow(/options/);
    expect(harness.execFileSync).not.toHaveBeenCalled();
    expect(harness.startedBinaryPaths).toEqual([]);
  });

  it("executes an explicit fixture snapshot directly for each synchronous evaluation", () => {
    const fixture = fixtureFromSource("nui 1\npoint P = coordinate(x: 2, y: 3)");
    const prebuiltBinaryPath = writeExecutable(join(workerRoot, "fixture-snapshot", "evaluate_fixture"));

    expect(evaluateWithRustFixture(repositoryRoot, fixture, { prebuiltBinaryPath })).toEqual({});
    expect(evaluateWithRustOptions(repositoryRoot, fixture.elements, optionsFor(fixture), { prebuiltBinaryPath })).toEqual({});

    expect(harness.execFileSync).toHaveBeenCalledTimes(2);
    expect(harness.fixtureExecutions.map(call => call.file)).toEqual([prebuiltBinaryPath, prebuiltBinaryPath]);
    expect(harness.fixtureExecutions.map(call => call.args)).toEqual([[], []]);
    expect(harness.fixtureExecutions.map(call => call.options)).toEqual([
      expect.objectContaining({
        encoding: "utf8",
        timeout: 15_000,
        killSignal: "SIGKILL",
        maxBuffer: 64 * 1024 * 1024
      }),
      expect.objectContaining({
        encoding: "utf8",
        timeout: 15_000,
        killSignal: "SIGKILL",
        maxBuffer: 64 * 1024 * 1024
      })
    ]);
    expect(JSON.parse(harness.fixtureExecutions[0]!.options.input as string).elements)
      .toEqual(JSON.parse(JSON.stringify(fixture.elements)));
    expect(harness.copiedFiles).toEqual([]);
  });

  it("does not forward ambient child diagnostic settings to an untraced invocation", () => {
    const fixture = fixtureFromSource("nui 1\npoint P = coordinate(x: 2, y: 3)");
    const prebuiltBinaryPath = writeExecutable(join(workerRoot, "fixture-snapshot", "evaluate_fixture"));
    const dirKey = "NUINUICAD_PARITY_CHILD_TRACE_DIR";
    const idKey = "NUINUICAD_PARITY_CHILD_TRACE_ID";
    const previousDirectory = process.env[dirKey], previousId = process.env[idKey];
    try {
      process.env[dirKey] = workerRoot;
      process.env[idKey] = "child-1-1";
      expect(evaluateWithRustFixture(repositoryRoot, fixture, { prebuiltBinaryPath })).toEqual({});
      const env = harness.fixtureExecutions[0]!.options.env as NodeJS.ProcessEnv;
      expect(env).not.toHaveProperty(dirKey);
      expect(env).not.toHaveProperty(idKey);
      expect(process.env[dirKey]).toBe(workerRoot);
      expect(process.env[idKey]).toBe("child-1-1");
    } finally {
      if (previousDirectory === undefined) delete process.env[dirKey];
      else process.env[dirKey] = previousDirectory;
      if (previousId === undefined) delete process.env[idKey];
      else process.env[idKey] = previousId;
    }
  });

  it("resolves a bare single-shot prebuilt filename before execution despite a conflicting PATH executable", () => {
    const bareName = fixtureExecutableName;
    writeExecutable(join(workerRoot, bareName));
    const callerExecutable = resolve(process.cwd(), bareName);
    const conflictDirectory = join(temporaryRoot, "fixture-conflicting-path");
    const pathExecutable = writeExecutable(join(conflictDirectory, bareName));
    process.env.PATH = `${conflictDirectory}${delimiter}${previousPath ?? ""}`;
    const fixture = fixtureFromSource("nui 1\npoint P = coordinate(x: 2, y: 3)");

    expect(evaluateWithRustFixture(repositoryRoot, fixture, { prebuiltBinaryPath: bareName })).toEqual({});
    expect(evaluateWithRustOptions(repositoryRoot, fixture.elements, optionsFor(fixture), {
      prebuiltBinaryPath: bareName
    })).toEqual({});

    expect(harness.execFileSync).toHaveBeenCalledTimes(2);
    expect(harness.fixtureExecutions.map(({ file }) => file)).toEqual([callerExecutable, callerExecutable]);
    expect(harness.fixtureExecutions.every(({ file }) => file !== pathExecutable)).toBe(true);
    expect(harness.copiedFiles).toEqual([]);
  });

  it.each(["", "   ", "missing/evaluate_fixture", "fixture-directory", "non-executable"])(
    "fails closed for an invalid explicit fixture snapshot: %s",
    path => {
      if (path === "fixture-directory") mkdirSync(join(workerRoot, path));
      if (path === "non-executable") writeExecutable(join(workerRoot, path), 0o644);
      writeExecutable(join(repositoryRoot, "rust-evaluator", "target", "debug", "examples", "evaluate_fixture"));
      const fixture = fixtureFromSource("nui 1");

      expect(() => evaluateWithRustOptions(repositoryRoot, fixture.elements, optionsFor(fixture), {
        prebuiltBinaryPath: path
      })).toThrow(/prebuiltBinaryPath/);
      expect(harness.execFileSync).not.toHaveBeenCalled();
      expect(harness.fixtureExecutions).toEqual([]);
      expect(harness.copiedFiles).toEqual([]);
    }
  );

  it("preserves legacy build-and-copy execution when no fixture snapshot is provided", () => {
    const fixture = fixtureFromSource("nui 1\npoint P = coordinate(x: 2, y: 3)");

    expect(evaluateWithRustFixture(repositoryRoot, fixture)).toEqual({});

    expect(harness.execFileSync).toHaveBeenCalledTimes(2);
    expect(cargoCall().args).toContain("--example");
    expect(cargoCall().args).toContain("evaluate_fixture");
    expect(harness.copiedFiles).toHaveLength(1);
    expect(harness.fixtureExecutions).toHaveLength(1);
    expect(harness.fixtureExecutions[0]!.file).toContain("nuinuicad-fixture-parity-");
  });
});

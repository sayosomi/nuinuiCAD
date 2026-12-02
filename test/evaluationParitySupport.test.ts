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
import { join, resolve } from "node:path";

const harness = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  startedBinaryPaths: [] as string[],
  writeCargoArtifact: true,
  buildError: null as Error | null
}));

vi.mock("node:child_process", () => ({ execFileSync: harness.execFileSync }));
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

import { createRustStdioParityClient } from "./evaluationParitySupport";

const targetEnvironmentKey = "CARGO_TARGET_DIR";
const binaryEnvironmentKey = "NUINUICAD_RUST_EVALUATION_BINARY";
const executableName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
const environmentKeys = [targetEnvironmentKey, binaryEnvironmentKey] as const;

let temporaryRoot: string;
let repositoryRoot: string;
let workerRoot: string;
let previousCwd: string;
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
  harness.writeCargoArtifact = true;
  harness.buildError = null;
  harness.execFileSync.mockImplementation((command: string, args: string[], options: {
    cwd: string;
    env?: NodeJS.ProcessEnv;
  }) => {
    if (command !== "cargo") throw new Error(`unexpected command ${command}`);
    if (harness.buildError) throw harness.buildError;
    const targetDirectory = resolve(
      options.cwd,
      options.env?.[targetEnvironmentKey] ?? join("rust-evaluator", "target")
    );
    if (harness.writeCargoArtifact) writeExecutable(join(targetDirectory, "debug", executableName));
    return Buffer.alloc(0);
  });
});

afterEach(() => {
  process.chdir(previousCwd);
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
    expect(harness.startedBinaryPaths).toEqual([prebuiltRelativePath]);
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
    expect(harness.startedBinaryPaths).toEqual([relativePath]);
  });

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
});

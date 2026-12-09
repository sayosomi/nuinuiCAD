import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import process from "node:process";
import {
  assertBenchmarkFixtureManifest,
  type BenchmarkFixtureManifest,
  type BenchmarkFixtureManifestEntry
} from "../../src/performance/benchmarkFixtureManifest";
import {
  assertBenchmarkResult,
  type BenchmarkMachine,
  type BenchmarkRenderSurface,
  type BenchmarkResult
} from "../../src/performance/benchmarkResultSchema";
import { NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX } from "../../src/performance/nativeCanvasReleaseScope";
import { assembleNativeReleaseResult, type NativeReleaseCaptureInput } from "../../src/performance/nativeCanvasReleaseResult";
import { loadNativeReleaseFixture, NATIVE_RELEASE_FIXTURE_IDS, type NativeReleaseFixtureId } from "./nativeReleaseFixtures";
import { readBenchmarkResultFile, writeBenchmarkResultFile } from "./benchmarkResultIo";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const defaultManifestPath = resolve(repositoryRoot, "performance/fixtures/manifest.json");
export const CAPTURE_VSCODE_COMPLETION_TIMEOUT_MS = 10 * 60_000;
export const CAPTURE_VSCODE_SHUTDOWN_TIMEOUT_MS = 10_000;

export const createVscodeTempDirectory = (platform: NodeJS.Platform = process.platform): string =>
  mkdtempSync(join(platform === "darwin" ? "/tmp" : os.tmpdir(), platform === "darwin" ? "nvc-" : "nuinuicad-vscode-capture-"));

export type CaptureVscodeOptions = {
  fixtureId: string;
  baselinePath?: string;
  nativeRelease?: true;
  smoke?: true;
  outputPath: string;
  manifestPath?: string;
  repositoryPath?: string;
  extensionPath?: string;
};

export type VscodeBenchmarkCaptureConfig = {
  runId: string;
  fixtureId: string;
  fixtureHash: string;
  fixtureSource: string;
  fixture: BenchmarkFixtureManifestEntry;
  resultPath: string;
  build: {
    gitCommit: string;
    appVersion: string;
    machine: BenchmarkMachine;
  };
  expectedRenderSurface?: BenchmarkRenderSurface;
  nativeRelease?: {
    fixturePath: string;
    smoke: boolean;
    fileSha256: Readonly<Record<string, string>>;
    rustBinarySha256: string;
  };
};

export type VscodeLaunchHandle = {
  exit: Promise<number>;
  terminate: () => void;
};

export type CaptureVscodeDependencies = {
  readFile: (path: string) => string;
  fileExists: (path: string) => boolean;
  hashSource: (source: string) => string;
  getGitCommit: (repositoryPath: string) => string;
  getMachine: () => BenchmarkMachine;
  getExtensionVersion: (extensionPath: string) => string;
  createRunId: () => string;
  createTempDirectory: () => string;
  writeFile: (path: string, content: string) => void;
  buildExtension: (repositoryPath: string) => void;
  buildRust: (repositoryPath: string) => void;
  launchVscode: (
    config: VscodeBenchmarkCaptureConfig,
    repositoryPath: string,
    extensionPath: string,
    fixturePath: string,
    rustBinaryPath: string
  ) => VscodeLaunchHandle;
  readResult: typeof readBenchmarkResultFile;
  writeResult: typeof writeBenchmarkResultFile;
  removeTempDirectory: (path: string) => void;
};

const defaultDependencies = (): CaptureVscodeDependencies => ({
  readFile: (path) => readFileSync(path, "utf8"),
  fileExists: (path) => existsSync(path),
  hashSource: (source) => `sha256:${createHash("sha256").update(source, "utf8").digest("hex")}`,
  getGitCommit: (repositoryPath) => execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryPath, encoding: "utf8" }).trim(),
  getMachine: () => {
    const cpus = os.cpus();
    return {
      platform: process.platform,
      arch: process.arch,
      osRelease: os.release(),
      cpuModel: cpus[0]?.model || "unknown",
      logicalCpuCount: Math.max(1, cpus.length)
    };
  },
  getExtensionVersion: (extensionPath) => (JSON.parse(readFileSync(join(extensionPath, "package.json"), "utf8")) as { version: string }).version,
  createRunId: () => randomUUID(),
  createTempDirectory: () => createVscodeTempDirectory(),
  writeFile: (path, content) => writeFileSync(path, content, "utf8"),
  buildExtension: (repositoryPath) => execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "build:vscode"], { cwd: repositoryPath, stdio: "inherit" }),
  buildRust: (repositoryPath) => execFileSync("cargo", ["build", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], { cwd: repositoryPath, stdio: "inherit" }),
  launchVscode: (config, repositoryPath, extensionPath, fixturePath, rustBinaryPath) => launchVscode(config, repositoryPath, extensionPath, fixturePath, rustBinaryPath),
  readResult: readBenchmarkResultFile,
  writeResult: writeBenchmarkResultFile,
  removeTempDirectory: (path) => rmSync(path, { recursive: true, force: true })
});

export const launchVscode = (
  config: VscodeBenchmarkCaptureConfig,
  repositoryPath: string,
  extensionPath: string,
  fixturePath: string,
  rustBinaryPath: string,
  spawnProcess: typeof spawn = spawn
): VscodeLaunchHandle => {
  const command = process.env.NUINUICAD_VSCODE_CLI ?? "code";
  const userDataPath = resolve(config.resultPath, "..", "user-data");
  const extensionsPath = resolve(config.resultPath, "..", "extensions");
  mkdirSync(userDataPath, { recursive: true });
  mkdirSync(extensionsPath, { recursive: true });
  if (config.nativeRelease) mkdirSync(join(userDataPath, "User", "globalStorage"), { recursive: true });
  const child = spawnProcess(command, [
    "--new-window",
    ...(config.nativeRelease ? ["--wait"] : []),
    "--user-data-dir", userDataPath,
    "--extensions-dir", extensionsPath,
    `--extensionDevelopmentPath=${extensionPath}`,
    "--skip-welcome",
    "--skip-sessions-welcome",
    "--skip-release-notes",
    "--disable-workspace-trust",
    fixturePath
  ], {
    cwd: repositoryPath,
    env: {
      ...process.env,
      NUINUICAD_VSCODE_BENCHMARK_CONFIG: JSON.stringify(config),
      NUINUICAD_RUST_EVALUATION_BINARY: rustBinaryPath
    },
    stdio: "inherit",
    ...(config.nativeRelease && process.platform !== "win32" ? { detached: true } : {})
  });
  const exit = new Promise<number>((resolveExit, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolveExit(code ?? 1));
  });
  return {
    exit,
    terminate: () => {
      if (config.nativeRelease && process.platform !== "win32" && child.pid) {
        try { process.kill(-child.pid, "SIGTERM"); } catch { /* may already have exited */ }
      }
      child.kill();
    }
  };
};

export const parseCaptureVscodeArgs = (argv: readonly string[]): CaptureVscodeOptions => {
  let fixtureId: string | undefined;
  let baselinePath: string | undefined;
  let outputPath: string | undefined;
  let nativeRelease = false;
  let smoke = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--fixture") fixtureId = argv[++index];
    else if (argument === "--baseline") baselinePath = argv[++index];
    else if (argument === "--output") outputPath = argv[++index];
    else if (argument === "--native-release") nativeRelease = true;
    else if (argument === "--smoke") smoke = true;
    else throw new Error(`Unknown capture option: ${argument}`);
  }
  if (!fixtureId) throw new Error("Missing required --fixture <fixture-id>");
  if (!outputPath) throw new Error("Missing required --output <path>");
  if (nativeRelease && baselinePath) throw new Error("--native-release has a separate result format; --baseline is not supported");
  if (smoke && !nativeRelease) throw new Error("--smoke must be combined with --native-release");
  return {
    fixtureId,
    outputPath,
    ...(baselinePath ? { baselinePath } : {}),
    ...(nativeRelease ? { nativeRelease: true } as const : {}),
    ...(smoke ? { smoke: true } as const : {})
  };
};

const manifestEntryFor = (manifest: BenchmarkFixtureManifest, fixtureId: string): BenchmarkFixtureManifestEntry => {
  const entry = manifest.fixtures.find((fixture) => fixture.id === fixtureId);
  if (!entry) throw new Error(`Unknown benchmark fixture: ${fixtureId}`);
  return entry;
};

const sameMachine = (left: BenchmarkMachine, right: BenchmarkMachine): boolean =>
  left.platform === right.platform &&
  left.arch === right.arch &&
  left.osRelease === right.osRelease &&
  left.cpuModel === right.cpuModel &&
  left.logicalCpuCount === right.logicalCpuCount;

const renderSurfaceIsCoherent = (surface: BenchmarkRenderSurface): boolean =>
  surface.backingWidthPx === Math.round(surface.cssWidthPx * surface.devicePixelRatio) &&
  surface.backingHeightPx === Math.round(surface.cssHeightPx * surface.devicePixelRatio);

export const assertVscodeBaseline = (baseline: BenchmarkResult, machine: BenchmarkMachine): BenchmarkRenderSurface => {
  if (baseline.target !== "tauri" && baseline.target !== "vscode") {
    throw new Error(`VS Code benchmark reference must target "tauri" or "vscode", received "${baseline.target}"`);
  }
  if (!sameMachine(baseline.environment.machine, machine)) {
    throw new Error(`VS Code benchmark reference machine mismatch: baseline=${JSON.stringify(baseline.environment.machine)}, actual=${JSON.stringify(machine)}`);
  }
  if (!renderSurfaceIsCoherent(baseline.environment.renderSurface)) {
    throw new Error(`VS Code benchmark reference render surface is incoherent: ${JSON.stringify(baseline.environment.renderSurface)}`);
  }
  return baseline.environment.renderSurface;
};

export const assertVscodeResultIdentity = (
  result: BenchmarkResult,
  expected: { fixtureId: string; fixtureHash: string; gitCommit: string }
): void => {
  if (result.target !== "vscode") throw new Error(`Benchmark result target mismatch: expected "vscode", received "${result.target}"`);
  if (result.fixture.id !== expected.fixtureId) throw new Error(`Benchmark result fixture.id mismatch: expected "${expected.fixtureId}", received "${result.fixture.id}"`);
  if (result.fixture.hash !== expected.fixtureHash) throw new Error(`Benchmark result fixture.hash mismatch: expected "${expected.fixtureHash}", received "${result.fixture.hash}"`);
  if (result.build.gitCommit !== expected.gitCommit) throw new Error(`Benchmark result build.gitCommit mismatch: expected "${expected.gitCommit}", received "${result.build.gitCommit}"`);
};

export const captureVscode = async (
  options: CaptureVscodeOptions,
  dependencyOverrides: Partial<CaptureVscodeDependencies> = {}
): Promise<void> => {
  const dependencies = { ...defaultDependencies(), ...dependencyOverrides };
  const manifestPath = options.manifestPath ?? defaultManifestPath;
  const repositoryPath = options.repositoryPath ?? repositoryRoot;
  const extensionPath = options.extensionPath ?? resolve(repositoryPath, "vscode-extension");
  const manifest = JSON.parse(dependencies.readFile(manifestPath)) as unknown;
  assertBenchmarkFixtureManifest(manifest);
  const fixture = manifestEntryFor(manifest, options.fixtureId);
  const fixtureSourcePath = resolve(dirname(manifestPath), fixture.file);
  const fixtureSource = dependencies.readFile(fixtureSourcePath);
  const actualHash = dependencies.hashSource(fixtureSource);
  if (actualHash !== fixture.hash) throw new Error(`Fixture hash mismatch for ${fixture.id}: expected ${fixture.hash}, received ${actualHash}`);
  const machine = dependencies.getMachine();
  const expectedRenderSurface = options.baselinePath
    ? assertVscodeBaseline(dependencies.readResult(options.baselinePath), machine)
    : undefined;
  const gitCommit = dependencies.getGitCommit(repositoryPath);
  if (!/^[0-9a-f]{40}$/i.test(gitCommit)) throw new Error(`gitCommit must be a full 40-character SHA: ${gitCommit}`);
  const tempDirectory = dependencies.createTempDirectory();
  const runId = dependencies.createRunId();
  const resultPath = join(tempDirectory, `${runId}.json`);
  const fixturePath = join(tempDirectory, `${fixture.id}.nui`);
  const extensionVersion = dependencies.getExtensionVersion(extensionPath);
  const config: VscodeBenchmarkCaptureConfig = {
    runId,
    fixtureId: fixture.id,
    fixtureHash: fixture.hash,
    fixtureSource,
    fixture,
    resultPath,
    build: { gitCommit, appVersion: extensionVersion, machine },
    ...(expectedRenderSurface ? { expectedRenderSurface } : {})
  };
  dependencies.writeFile(fixturePath, fixtureSource);
  const rustBinaryPath = resolve(repositoryPath, "rust-evaluator", "target", "debug", process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");

  try {
    dependencies.buildExtension(repositoryPath);
    dependencies.buildRust(repositoryPath);
    const launch = dependencies.launchVscode(config, repositoryPath, extensionPath, fixturePath, rustBinaryPath);
    const deadline = Date.now() + CAPTURE_VSCODE_COMPLETION_TIMEOUT_MS;
    while (!dependencies.fileExists(resultPath) && !dependencies.fileExists(`${resultPath}.error.json`)) {
      if (Date.now() >= deadline) {
        launch.terminate();
        throw new Error("VS Code benchmark did not report completion before timeout");
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
    }
    launch.terminate();
    if (dependencies.fileExists(`${resultPath}.error.json`)) throw new Error(`VS Code benchmark failed: ${dependencies.readFile(`${resultPath}.error.json`)}`);
    const result = dependencies.readResult(resultPath);
    assertVscodeResultIdentity(result, { fixtureId: fixture.id, fixtureHash: fixture.hash, gitCommit });
    assertBenchmarkResult(result);
    dependencies.writeResult(options.outputPath, result);
    await Promise.race([launch.exit, new Promise((resolveDelay) => setTimeout(resolveDelay, CAPTURE_VSCODE_SHUTDOWN_TIMEOUT_MS))]);
  } finally {
    dependencies.removeTempDirectory(tempDirectory);
  }
};

const captureNativeRelease = async (options: CaptureVscodeOptions): Promise<void> => {
  const repositoryPath = options.repositoryPath ?? repositoryRoot;
  const extensionPath = options.extensionPath ?? resolve(repositoryPath, "vscode-extension");
  if (!NATIVE_RELEASE_FIXTURE_IDS.includes(options.fixtureId as NativeReleaseFixtureId)) {
    throw new Error(`Unknown native release fixture: ${options.fixtureId}`);
  }
  const requestedOutput = resolve(options.outputPath);
  const outputPath = join(realpathSync(dirname(requestedOutput)), basename(requestedOutput));
  const relativeOutput = relative(realpathSync(repositoryPath), outputPath);
  if (!isAbsolute(relativeOutput) && relativeOutput !== ".." && !relativeOutput.startsWith(`..${sep}`)) {
    throw new Error("Native release capture output must be outside the product checkout");
  }
  if (execFileSync("git", ["status", "--porcelain=v1"], { cwd: repositoryPath, encoding: "utf8" }).trim()) {
    throw new Error("Native release evidence requires a clean checkout");
  }
  const deps = defaultDependencies();
  const gitCommit = deps.getGitCommit(repositoryPath);
  const fixtureDirectory = resolve(repositoryPath, "performance/fixtures");
  const fixture = loadNativeReleaseFixture(fixtureDirectory, options.fixtureId as NativeReleaseFixtureId);
  // Native capture does not use the v1 actions. This read preserves the shared
  // config shape; original scenarios and their fixture hashes are untouched.
  const manifest = JSON.parse(readFileSync(resolve(fixtureDirectory, "manifest.json"), "utf8")) as unknown;
  assertBenchmarkFixtureManifest(manifest);
  const legacyFixture = manifestEntryFor(manifest, "interactive-medium-v3");
  const scratch = mkdtempSync(join(os.tmpdir(), NATIVE_CANVAS_RELEASE_SANDBOX_PREFIX));
  let launch: VscodeLaunchHandle | undefined;
  try {
    const runId = deps.createRunId();
    const resultPath = join(scratch, "result.json");
    const fixturePath = join(scratch, fixture.root.name);
    for (const file of fixture.files) writeFileSync(join(scratch, file.name), file.source, { encoding: "utf8", flag: "wx" });
    deps.buildExtension(repositoryPath);
    const target = join(scratch, "rust-target");
    execFileSync("cargo", ["build", "--release", "--target-dir", target, "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], {
      cwd: repositoryPath, stdio: "inherit"
    });
    const binary = join(target, "release", process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio");
    const rustBinarySha256 = createHash("sha256").update(readFileSync(binary)).digest("hex");
    const fileSha256 = Object.fromEntries(fixture.files.map(file => [file.name, file.sha256]));
    const build = { gitCommit, appVersion: deps.getExtensionVersion(extensionPath), machine: deps.getMachine() };
    const config: VscodeBenchmarkCaptureConfig = {
      runId, resultPath, fixtureId: fixture.id, fixtureHash: fixture.hash, fixtureSource: fixture.root.source, build,
      fixture: legacyFixture,
      nativeRelease: { fixturePath, smoke: options.smoke === true, fileSha256, rustBinarySha256 }
    };
    launch = launchVscode(config, repositoryPath, extensionPath, fixturePath, binary);
    const stop = launch.exit.then(exit => ({ exit }), error => ({ error }));
    const deadline = Date.now() + CAPTURE_VSCODE_COMPLETION_TIMEOUT_MS;
    while (!existsSync(resultPath) && !existsSync(`${resultPath}.error.json`)) {
      if (Date.now() >= deadline) throw new Error("Native release capture did not complete");
      const done = await Promise.race([stop, new Promise<null>(resolveDelay => setTimeout(() => resolveDelay(null), 100))]);
      if (done && !existsSync(resultPath) && !existsSync(`${resultPath}.error.json`)) {
        throw new Error("error" in done ? String(done.error) : `Development Host exited before capture (${done.exit})`);
      }
    }
    if (existsSync(`${resultPath}.error.json`)) throw new Error(readFileSync(`${resultPath}.error.json`, "utf8"));
    const result = JSON.parse(readFileSync(resultPath, "utf8")) as NativeReleaseCaptureInput & { schema?: unknown };
    if (result.schema !== "native-canvas-release-v1" || result.runId !== runId ||
        result.execution !== "vscode-development-host" || result.build.gitCommit !== gitCommit ||
        result.fixture.id !== fixture.id || result.fixture.hash !== fixture.hash ||
        result.build.rustBinarySha256 !== rustBinarySha256 || JSON.stringify(result.fixture.fileSha256) !== JSON.stringify(fileSha256)) {
      throw new Error("Native release result does not match the isolated fixture and build");
    }
    if (result.mode !== (options.smoke ? "smoke" : "measurement")) {
      throw new Error("Native release result has the wrong trial mode");
    }
    const evidence = assembleNativeReleaseResult(result);
    writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    if (evidence.resetFailure !== null || evidence.summaries.some(caseResult =>
      caseResult.failed > 0 || caseResult.timedOut > 0 || caseResult.unmeasured > 0)) {
      throw new Error("Native release capture was incomplete; see the saved raw evidence");
    }
  } finally {
    if (launch) {
      launch.terminate();
      await Promise.race([launch.exit.catch(() => undefined), new Promise(resolveDelay => setTimeout(resolveDelay, CAPTURE_VSCODE_SHUTDOWN_TIMEOUT_MS))]);
    }
    rmSync(scratch, { recursive: true, force: true });
  }
};

export const main = async (argv: readonly string[] = process.argv.slice(2)): Promise<void> => {
  const options = parseCaptureVscodeArgs(argv);
  await (options.nativeRelease ? captureNativeRelease(options) : captureVscode(options));
};

if (import.meta.url === `file://${process.argv[1]}`) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

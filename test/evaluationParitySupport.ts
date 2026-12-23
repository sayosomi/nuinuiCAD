import { execFileSync } from "node:child_process";
import { accessSync, constants, copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { CadElement } from "../src/types/geometry";
import { compileCanonicalText, regenerateCanonicalFromModel, type TextCompileResult } from "@nuinuicad/nui-language/document";
import { emptyDocument } from "@nuinuicad/nui-language";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { canUseRustEvaluationForElements } from "../src/geometry/rustEvaluationEligibility";
import { buildRustEvaluationInput, type EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { runtimeScalarDiagnostics } from "../src/scalars/runtimeScalarDiagnostics";
import type { EvaluateElementsOptions } from "../src/geometry/evaluate";
import { measureParity, type ParityTimingSpan } from "./parityTimingTrace";

export type EvaluationFixture = {
  elements: CadElement[];
  evaluationLimitIndex?: number;
  compiled?: TextCompileResult;
};

export const evaluationFixtureDir = (repoRoot: string) => join(repoRoot, "test", "fixtures", "evaluation");

export const parityFixtureNames = (repoRoot: string): string[] =>
  readdirSync(evaluationFixtureDir(repoRoot))
    .filter((name) => name.endsWith(".nui"))
    .sort();

export const isCurrentReleaseFixture = (name: string) => name.startsWith("nui1-") && name.endsWith(".nui");

export const fixtureFromSource = (source: string, stagedRootScalarReferenceRoles?: true, namespaceTransition?: true): EvaluationFixture => {
  const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true, namespaceTransition), source, { stagedRootScalarReferenceRoles });
  if (compiled.status === "fatal") throw new Error(`parity source failed to compile: ${JSON.stringify(compiled.diagnostics)}`);
  const doc = compiled.doc;
  return {
    elements: doc.document.elements,
    evaluationLimitIndex: doc.document.evaluationLimitIndex,
    compiled
  };
};

export const readParityFixture = (repoRoot: string, name: string): EvaluationFixture => {
  const source = readFileSync(join(evaluationFixtureDir(repoRoot), name), "utf8");
  return fixtureFromSource(source, isCurrentReleaseFixture(name) ? true : undefined, isCurrentReleaseFixture(name) ? true : undefined);
};

export const optionsFor = (fixture: EvaluationFixture): EvaluateElementsOptions => {
  if (!fixture.compiled) throw new Error("evaluation fixture has no compiled document");
  return buildEvaluationOptions({
    compiledDocument: fixture.compiled.doc,
    evaluationLimitIndex: fixture.evaluationLimitIndex
  });
};

export const evaluateWithRustFixture = (
  repoRoot: string,
  fixture: EvaluationFixture,
  executionOptions: RustFixtureExecutionOptions = {}
): EvaluationPayload => evaluateWithRustOptions(
  repoRoot,
  fixture.elements,
  optionsFor(fixture),
  executionOptions
);

const builtFixtureExecutables = new Set<string>();

export type RustFixtureExecutionOptions = {
  prebuiltBinaryPath?: string;
  trace?: ParityTimingSpan;
};

const validatePrebuiltFixtureBinary = (path: unknown): string => {
  if (typeof path !== "string" || path.trim().length === 0) {
    throw new Error("prebuiltBinaryPath must be a non-empty executable path");
  }
  const absolutePath = resolve(process.cwd(), path);
  let stats;
  try {
    stats = statSync(absolutePath);
    accessSync(absolutePath, constants.X_OK);
  } catch (error) {
    throw new Error(`prebuiltBinaryPath is missing or not executable: ${absolutePath}`, { cause: error });
  }
  if (!stats.isFile()) throw new Error(`prebuiltBinaryPath is not an executable file: ${absolutePath}`);
  if (process.platform !== "win32" && (stats.mode & 0o111) === 0) {
    throw new Error(`prebuiltBinaryPath is not executable: ${absolutePath}`);
  }
  return absolutePath;
};

export const evaluateWithRustOptions = (
  repoRoot: string,
  elements: CadElement[],
  options: EvaluateElementsOptions,
  executionOptions: RustFixtureExecutionOptions = {}
): EvaluationPayload => {
  const trace = executionOptions.trace;
  const evaluate = (executable: string) => {
    const input = measureParity(trace, "rust-input", () => buildRustEvaluationInput(elements, options));
    const serialized = measureParity(trace, "json-serialize", () => JSON.stringify(input));
    // The child selector is reserved for this invocation, not ambient configuration
    // that another suite or a legacy helper invocation may inherit.
    let env = trace?.childEnv();
    if (!env && (process.env.NUINUICAD_PARITY_CHILD_TRACE_DIR !== undefined ||
        process.env.NUINUICAD_PARITY_CHILD_TRACE_ID !== undefined)) {
      env = { ...process.env };
      delete env.NUINUICAD_PARITY_CHILD_TRACE_DIR;
      delete env.NUINUICAD_PARITY_CHILD_TRACE_ID;
    }
    const output = measureParity(trace, "one-shot-exec", () => {
      try {
        const result = execFileSync(executable, [], {
          encoding: "utf8", input: serialized, maxBuffer: 64 * 1024 * 1024,
          timeout: 15_000, killSignal: "SIGKILL", ...(env ? { env } : {})
        });
        trace?.event("child-exit", "observed", { status: 0, stderr: "unknown" });
        return result;
      } catch (error) {
        if (trace && error && typeof error === "object") {
          const result = error as NodeJS.ErrnoException & { status?: number | null; signal?: string | null; stderr?: string | Buffer };
          trace.event("child-exit", "observed", {
            status: result.status ?? null, signal: result.signal ?? "unknown", code: result.code ?? "unknown",
            stderrBytes: typeof result.stderr === "string" ? Buffer.byteLength(result.stderr) : result.stderr?.length ?? 0
          });
        }
        throw error;
      }
    });
    return measureParity(trace, "json-parse", () => JSON.parse(output) as EvaluationPayload);
  };
  const recordBinary = (route: "legacy" | "prebuilt", executable: string) => {
    if (!trace) return;
    // Metadata only; no read/hash of the executable on the input path.
    try {
      const { size, ino, dev, mtimeMs } = statSync(executable);
      trace.event("binary", "observed", { route, path: executable, size, ino, dev, mtimeMs });
    } catch { trace.event("binary", "unknown", { route, path: executable }); }
  };
  if (executionOptions.prebuiltBinaryPath !== undefined) {
    const executable = measureParity(trace, "binary-validate", () => validatePrebuiltFixtureBinary(executionOptions.prebuiltBinaryPath));
    recordBinary("prebuilt", executable);
    return evaluate(executable);
  }

  const cargoManifest = join(repoRoot, "rust-evaluator", "Cargo.toml");
  const targetPath = resolve(repoRoot, process.env.CARGO_TARGET_DIR ?? "rust-evaluator/target");
  const executableName = process.platform === "win32" ? "evaluate_fixture.exe" : "evaluate_fixture";
  const cargoExecutable = join(targetPath, "debug", "examples", executableName);
  const buildExample = (reason: "initial" | "enoent") => measureParity(trace, `cargo-build-${reason}`, () => {
    execFileSync("cargo", ["build", "--quiet", "--manifest-path", cargoManifest, "--example", "evaluate_fixture"], {
      cwd: repoRoot, timeout: 120_000, stdio: "inherit"
    });
    builtFixtureExecutables.add(cargoExecutable);
  });
  if (!builtFixtureExecutables.has(cargoExecutable)) buildExample("initial");

  const directory = measureParity(trace, "snapshot-create", () => mkdtempSync(join(tmpdir(), "nuinuicad-fixture-parity-")));
  const snapshot = join(directory, executableName);
  const copy = () => measureParity(trace, "snapshot-copy", () =>
    copyFileSync(cargoExecutable, snapshot, constants.COPYFILE_FICLONE));
  try {
    try { copy(); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      // Another worker's Cargo build can briefly replace the shared link.
      buildExample("enoent");
      copy();
    }
    recordBinary("legacy", snapshot);
    return evaluate(snapshot);
  } finally {
    measureParity(trace, "snapshot-cleanup", () => rmSync(directory, { recursive: true, force: true }));
  }
};

type CargoCompilerArtifact = {
  reason?: unknown;
  target?: { name?: unknown; kind?: unknown };
  executable?: unknown;
};

const cargoExecutableArtifactPath = (
  stdout: string,
  repoRoot: string,
  binaryName: string,
  expectedBinaryPath: string
) => {
  const artifacts: CargoCompilerArtifact[] = [];
  for (const [index, line] of stdout.split(/\r?\n/).entries()) {
    if (line.trim().length === 0) continue;
    let message: CargoCompilerArtifact;
    try {
      message = JSON.parse(line) as CargoCompilerArtifact;
    } catch (error) {
      throw new Error(
        `Cargo build output was not structured JSON at line ${index + 1}; cannot verify ${binaryName} artifact identity`,
        { cause: error }
      );
    }
    if (message.reason !== "compiler-artifact") continue;
    if (message.target?.name !== binaryName) continue;
    if (!Array.isArray(message.target.kind) || !message.target.kind.includes("bin")) continue;
    artifacts.push(message);
  }

  if (artifacts.length !== 1) {
    const detail = artifacts.length === 0 ? "missing" : `ambiguous (${artifacts.length} matching artifacts)`;
    throw new Error(`Cargo executable artifact evidence for ${binaryName} is ${detail}`);
  }

  const reportedPath = artifacts[0]?.executable;
  if (typeof reportedPath !== "string" || reportedPath.length === 0) {
    throw new Error(`Cargo executable artifact evidence for ${binaryName} has no executable path`);
  }
  const actualBinaryPath = resolve(repoRoot, reportedPath);
  if (actualBinaryPath !== expectedBinaryPath) {
    throw new Error(
      `Cargo artifact identity mismatch for ${binaryName}: Cargo reported ${actualBinaryPath}, expected ${expectedBinaryPath}`
    );
  }
  return actualBinaryPath;
};

/** Issue regressions that must cross the production persistent Node→Rust stdio boundary. */
export const createRustStdioParityClient = (
  repoRoot: string,
  options:
    | { prebuiltBinaryPath: string; targetDirectory?: never }
    | { targetDirectory: string; prebuiltBinaryPath?: never }
    | { targetDirectory?: undefined; prebuiltBinaryPath?: undefined } = {}
) => {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Rust stdio options must be an object");
  }
  if (options.prebuiltBinaryPath !== undefined && options.targetDirectory !== undefined) {
    throw new Error("prebuiltBinaryPath and targetDirectory are mutually exclusive");
  }

  const callerCwd = process.cwd();
  const cargoManifest = join(repoRoot, "rust-evaluator", "Cargo.toml");
  const binaryName = process.platform === "win32" ? "evaluation_stdio.exe" : "evaluation_stdio";
  const validateExecutable = (path: unknown, source: string): string => {
    if (typeof path !== "string" || path.trim().length === 0) {
      throw new Error(`${source} must be a non-empty executable path`);
    }
    const absolutePath = resolve(callerCwd, path);
    let stats;
    try {
      stats = statSync(absolutePath);
      accessSync(absolutePath, constants.X_OK);
    } catch (error) {
      throw new Error(`${source} is missing or not executable: ${absolutePath}`, { cause: error });
    }
    if (!stats.isFile()) throw new Error(`${source} is not an executable file: ${absolutePath}`);
    if (process.platform !== "win32" && (stats.mode & 0o111) === 0) {
      throw new Error(`${source} is not executable: ${absolutePath}`);
    }
    return absolutePath;
  };
  const resolveTargetDirectory = (path: unknown): string => {
    if (typeof path !== "string" || path.trim().length === 0) {
      throw new Error("targetDirectory must be a non-empty path");
    }
    return resolve(repoRoot, path);
  };
  const buildLocalExecutable = (targetDirectory: string) => {
    const expectedBinaryPath = join(targetDirectory, "debug", binaryName);
    const cargoOutput = execFileSync(
      "cargo",
      [
        "build",
        "--quiet",
        "--message-format=json-render-diagnostics",
        "--manifest-path",
        cargoManifest,
        "--bin",
        "evaluation_stdio"
      ],
      {
        cwd: repoRoot,
        encoding: "utf8",
        stdio: ["inherit", "pipe", "inherit"],
        env: { ...process.env, CARGO_TARGET_DIR: targetDirectory },
        timeout: 120_000,
        maxBuffer: 64 * 1024 * 1024
      }
    );
    const reportedBinaryPath = cargoExecutableArtifactPath(
      cargoOutput,
      repoRoot,
      "evaluation_stdio",
      expectedBinaryPath
    );
    return validateExecutable(reportedBinaryPath, "Rust evaluation_stdio Cargo output");
  };

  let binaryPath: string;
  if (options.prebuiltBinaryPath !== undefined) {
    binaryPath = validateExecutable(options.prebuiltBinaryPath, "prebuiltBinaryPath");
  } else if (options.targetDirectory !== undefined) {
    const targetDirectory = resolveTargetDirectory(options.targetDirectory);
    binaryPath = buildLocalExecutable(targetDirectory);
  } else if (process.env.NUINUICAD_RUST_EVALUATION_BINARY !== undefined) {
    binaryPath = validateExecutable(
      process.env.NUINUICAD_RUST_EVALUATION_BINARY,
      "NUINUICAD_RUST_EVALUATION_BINARY"
    );
  } else {
    const configuredTarget = process.env.CARGO_TARGET_DIR ?? join("rust-evaluator", "target");
    const targetDirectory = resolveTargetDirectory(configuredTarget);
    binaryPath = buildLocalExecutable(targetDirectory);
  }
  const rustProcess = new RustEvaluationProcess(binaryPath);
  const evaluateInput = async (input: EvaluateDocumentInput): Promise<EvaluationPayload> => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        rustProcess.request(input) as Promise<EvaluationPayload>,
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => {
            reject(new Error("Rust parity stdio request exceeded 15 seconds"));
            rustProcess.dispose();
          }, 15_000);
        })
      ]);
    } finally {
      clearTimeout(timeout);
    }
  };
  return {
    evaluate: (elements: CadElement[], options: EvaluateElementsOptions) => evaluateInput(buildRustEvaluationInput(elements, options)),
    evaluateInput,
    dispose: () => rustProcess.dispose()
  };
};

export const evaluateWithRustStdioOptions = async (
  repoRoot: string,
  elements: CadElement[],
  options: EvaluateElementsOptions
): Promise<EvaluationPayload> => {
  const rustStdio = createRustStdioParityClient(repoRoot);
  try {
    return await rustStdio.evaluate(elements, options);
  } finally {
    rustStdio.dispose();
  }
};

export const normalizeParityPayload = (value: unknown): unknown => {
  if (typeof value === "number") {
    const normalized = Math.round(value * 1e7) / 1e7;
    return Object.is(normalized, -0) ? 0 : normalized;
  }
  if (Array.isArray(value)) return value.map(normalizeParityPayload);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, nested]) => nested !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => {
          const normalized = normalizeParityPayload(nested);
          if (key !== "computedScalarBindingVersions" || !Array.isArray(normalized)) {
            return [key, normalized];
          }
          return [key, [...normalized].sort((left, right) =>
            String((left as { versionId?: unknown }).versionId ?? "")
              .localeCompare(String((right as { versionId?: unknown }).versionId ?? ""))
          )];
        })
    );
  }
  return value;
};

export const isRustEligibleFixture = (fixture: EvaluationFixture) =>
  canUseRustEvaluationForElements(fixture.elements, optionsFor(fixture));

export const runtimeDiagnosticsFor = (fixture: EvaluationFixture, payload: EvaluationPayload) => {
  const doc = fixture.compiled?.doc;
  if (!doc?.bindingAnalysis || !doc.statementMap) return [];
  return runtimeScalarDiagnostics({
    computedScalarBindings: evaluationPayloadToResult(payload).computedScalarBindings,
    bindingAnalysis: doc.bindingAnalysis,
    statements: doc.statements,
    spans: doc.spans,
    elementIdByStatementIndex: doc.statementMap.elementIdByStatementIndex,
    propertySourcesByOccurrenceKey: doc.propertyBindings ?? new Map(),
    occurrenceKeysByBindingId: doc.occurrenceKeysByBindingId ?? new Map(),
    elements: fixture.elements,
    freshness: { isSourceDirty: false, isEvaluationStale: false }
  });
};

/** Test-only inspection of a captured reference's canonical initializer chain.
 * Follow compiler-authored occurrences, preserving the selected owner/prefix;
 * never evaluate geometry or resolve a source name here. */
export const capturedReferenceTarget = (
  fixture: ReturnType<typeof fixtureFromSource>,
  target: Record<string, unknown>,
  seen: ReadonlySet<string> = new Set()
): Record<string, unknown> => {
  if (target.kind !== "geometryValue" || !target.occurrence) return target;
  const occurrence = target.occurrence as { sourceStatementId: string; instancePath: readonly string[] };
  const key = JSON.stringify(occurrence);
  if (seen.has(key)) throw new Error("cyclic captured reference in test evidence");
  const entry = optionsFor(fixture).geometryValueProgram?.find(candidate =>
    candidate.occurrence.sourceStatementId === occurrence.sourceStatementId &&
    JSON.stringify(candidate.occurrence.instancePath) === JSON.stringify(occurrence.instancePath));
  if (entry?.construction.kind !== "reference") throw new Error("expected a canonical captured reference initializer");
  const source = capturedReferenceTarget(fixture, entry.construction.target as unknown as Record<string, unknown>, new Set([...seen, key]));
  return { ...source, ...(target.geometryType ? { geometryType: target.geometryType } : {}),
    ...(target.pointKey ? { pointKey: target.pointKey } : {}) };
};

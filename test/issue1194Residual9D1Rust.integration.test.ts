import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { posix, join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess, resolveRustEvaluationBinaryPath } from "../src/node/rustEvaluationProcess";
import type { ResidualCell } from "./fixtures/issue1194-d1/residual-model";
import cumulativeRegistry from "./fixtures/issue1194-d1/residual9-input-registry.json";
import authoredCases from "./fixtures/issue1194-d1/residual9-cases.json";
import eighthCases from "./fixtures/issue1194-d1/residual8-cases.json";
import seventhCases from "./fixtures/issue1194-d1/residual7-cases.json";
type Cell = ResidualCell & { deferred?: string };
const cells = authoredCases.map(row => {
  if (!("reuse" in row)) return row;
  const source = (row.slice === 7 ? seventhCases : eighthCases).find(c => c.id === row.reuse);
  if (!source) throw new Error(`Unknown frozen source ${row.reuse}`);
  return { ...source, deferred: row.deferred };
}) as Cell[];
import previousRegistry from "./fixtures/issue1194-d1/residual8-input-registry.json";
import initialRegistry from "./fixtures/issue1194-d1/input-registry.json";
import frozen from "./fixtures/issue1194-d1/residual9-freeze.json";
import residualRegistry from "./fixtures/issue1194-d1/residual-input-registry.json";
import { checkPayload } from "./fixtures/issue1194-d1/assertions";
import { checkEighthCompiler as checkCompiler } from "./fixtures/issue1194-d1/residual8-assertions";
const reductions: Cell[] = [];
import { normalizeParityPayload } from "./evaluationParitySupport";
import { canonicalSourceFixture } from "./fixtures/issue1194-d1/canonicalSourceFixture";

const mode = process.env.ISSUE1194_RESIDUAL9_MODE ?? "verify";
const phase = process.env.ISSUE1194_RESIDUAL9_PHASE ?? mode;
const evidence = process.env.ISSUE1194_RESIDUAL9_EVIDENCE;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const bundleHash = (c: Cell) => hash(JSON.stringify([["root.nui", c.source], ...Object.entries(c.saved ?? {}).sort(([a], [b]) => a.localeCompare(b))]));
const json = (v: unknown) => JSON.stringify(v, (_, x) => x instanceof Map ? [...x] : x instanceof Set ? [...x] : x);
const counts = { compiler: 0, setupCompiler: 0, reference: 0, production: 0 };
const productionOwners = [
  "packages/nui-language/src/document/multiDocumentModuleSemantics.ts",
  "packages/nui-language/src/dsl/moduleGeometryRuntime.ts",
  "packages/nui-language/src/dsl/moduleGeometryArrayRuntime.ts",
  "packages/nui-language/src/dsl/dslDocument.ts", "packages/nui-language/src/dsl/geometryArraySemanticAnalysis.ts",
  "packages/nui-language/src/dsl/moduleGeometryRuntimeLowering.ts", "packages/nui-language/src/dsl/moduleScalarExpression.ts",
  "packages/nui-language/src/dsl/moduleSemanticAnalysis.ts", "packages/nui-language/src/dsl/moduleSemanticTypes.ts",
  "packages/nui-language/src/dsl/recordSemanticAnalysis.ts", "packages/nui-language/src/scalars/moduleScalarRuntime.ts",
  "packages/nui-language/src/scalars/recordScalarLowering.ts",
  "packages/nui-language/src/dsl/geometryArrayExpression.ts", "packages/nui-language/src/dsl/geometryArraySemantics.ts",
  "packages/nui-language/src/scalars/scalarExpressionCollection.ts",
  "src/geometry/evaluate.ts", "rust-evaluator/src/evaluation/control_boolean_runtime.rs"
];
const sourceTreeSha256 = hash(json(productionOwners.map(path => [path, hash(readFileSync(path, "utf8"))])));
const runId = `${phase}-${Date.now()}`;
let blank: ReturnType<typeof regenerateCanonicalFromModel>;
let writes: ReturnType<typeof vi.spyOn> | undefined;
let watchdog: ReturnType<typeof setTimeout> | undefined;
const results: Record<string, unknown>[] = [];
const accepted = new Set<string>(cumulativeRegistry.acceptedSha256);
let rust: RustEvaluationProcess | undefined;
let child: ChildProcessWithoutNullStreams | undefined;
let closed: Promise<void> | undefined;
let stopping = false;
const transportRecord = (event: string, details: Record<string, unknown> = {}) => record("lifecycle.ndjson", { event, timestamp: Date.now(), pid: child?.pid, ...details });
let resourceError: Error | undefined;
const record = (file: string, v: Record<string, unknown>) => { if (evidence) appendFileSync(join(evidence, file), json({ runId, phase, sourceTreeSha256, ...v }) + "\n"); };

beforeAll(() => {
  if (evidence) {
    mkdirSync(evidence, { recursive: true });
    try { for (const s of readFileSync(join(evidence, "accepted.sha256"), "utf8").trim().split("\n")) if (s) accepted.add(s); }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; }
    // Persist the complete oracle before invoking any compiler or evaluator.
    writeFileSync(join(evidence, `frozen-${runId}.json`), json([...cells, ...reductions].map(c => ({ ...c, sha256: bundleHash(c) }))));
  }
  expect(new Set([...initialRegistry.acceptedSha256, ...residualRegistry.acceptedSha256]).size).toBe(110);
  for (const sha of [...initialRegistry.acceptedSha256, ...residualRegistry.acceptedSha256]) expect(accepted.has(sha)).toBe(true);
  expect(previousRegistry.acceptedCount).toBe(272);
  for (const sha of previousRegistry.acceptedSha256) expect(accepted.has(sha)).toBe(true);
  expect(accepted.size).toBeGreaterThanOrEqual(cumulativeRegistry.acceptedCount);
  counts.setupCompiler++;
  blank = regenerateCanonicalFromModel(emptyDocument(), 1);
  if (mode === "prevalidate") return;
  execFileSync("cargo", ["build", "--quiet", "--manifest-path", "rust-evaluator/Cargo.toml", "--bin", "evaluation_stdio"], { timeout: 120_000, stdio: "inherit" });
  rust = new RustEvaluationProcess(resolveRustEvaluationBinaryPath(process.cwd()), {
    spawnProcess: ((...args: Parameters<typeof spawn>) => {
      child = spawn(...args) as ChildProcessWithoutNullStreams;
      child.once("spawn", () => transportRecord("spawn"));
      child.once("exit", (code, signal) => transportRecord("exit", { code, signal }));
      closed = new Promise(resolve => {
        child!.once("close", (code, signal) => { transportRecord("close", { code, signal }); if (!stopping) resourceError = new Error(`Rust unexpected close ${code}/${signal}`); resolve(); });
        child!.once("error", e => { resourceError = e; });
      });
      child.stderr.on("data", chunk => record("stderr.ndjson", { data: String(chunk) }));
      child.stdout.on("data", chunk => record("transport.ndjson", { phase: "stdout", data: String(chunk) }));
      const write = child.stdin.write.bind(child.stdin);
      writes = vi.spyOn(child.stdin, "write").mockImplementation(((...args: Parameters<typeof write>) => {
        transportRecord("write", { bytes: Buffer.byteLength(String(args[0])), writable: child!.stdin.writable });
        return write(...args);
      }) as typeof write);
      child.stdin.on("error", (e: NodeJS.ErrnoException) => { if (!stopping || !["EPIPE", "ERR_STREAM_DESTROYED"].includes(e.code ?? "")) resourceError = e; });
      return child;
    }) as typeof spawn
  });
  watchdog = setTimeout(() => { resourceError = new Error("Rust process lifetime exceeded 10 minutes"); rust?.dispose(); }, 600_000);
}, 130_000);

afterAll(async () => {
  stopping = true;
  clearTimeout(watchdog);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    rust?.dispose();
    if (closed) await Promise.race([closed, new Promise<never>((_, reject) => { timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust cleanup timeout")); }, 5_000); })]);
  } finally {
    clearTimeout(timer);
    writes?.mockRestore();
    record("runs.ndjson", { mode, counts, accepted: accepted.size, results, resourceError: resourceError?.message });
    console.info(json({ mode, counts, accepted: accepted.size, results }));
  }
  if (resourceError) throw resourceError;
}, 10_000);

const compile = async (c: Cell) => {
  counts.compiler++;
  if (!c.saved) return { compiled: compileCanonicalText(blank, c.source, { stagedRootScalarReferenceRoles: true }).currentCompiled, graph: undefined, semantics: undefined };
  const rootId = documentIdFromHost("/issue1194/root.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: rootId, normalizedSource: c.source, sourceRevision: 1 },
    loader: { async loadSavedDependency(importer, relative) {
      const path = posix.normalize(posix.join(posix.dirname(importer), relative));
      const text = c.saved![posix.relative("/issue1194", path)];
      return text === undefined ? { status: "failed", reason: "missing" } : { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: documentIdFromHost(path), normalizedSource: text, savedSourceFingerprint: savedSourceFingerprintFromHost(hash(text))
      } };
    } },
    declarationContributors: [moduleDeclarationContributor], stagedAuthoredEndpoint: true
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
  const context = createModuleRuntimeContext(graph, semantics);
  const node = graph.nodes.get(rootId)!;
  return { compiled: compileDslDocument(c.source, { preparsed: node.artifact.parsed, sourceRevision: 1, assignedStatementIds: node.artifact.statementIdByStatementIndex, stagedRootScalarReferenceRoles: true, moduleRuntimeContext: context }), graph, semantics };
};

for (const c of [...cells, ...reductions].filter(c => !process.env.ISSUE1194_RESIDUAL9_IDS || process.env.ISSUE1194_RESIDUAL9_IDS.split(",").includes(c.id))) it.skipIf(mode === "verify" && Boolean(c.deferred))(c.id, async () => {
  if (resourceError) throw resourceError;
  const failures: string[] = [];
  const check = (boundary: string, f: () => void) => { try { f(); } catch (e) { failures.push(`${boundary}: ${String(e)}`); } };
  const sha256 = bundleHash(c);
  expect(frozen.find(row => row.id === c.id)).toEqual({ id: c.id, sha256, expected: c.expected,
    ...(c.expectedIssues ? { expectedIssues: c.expectedIssues } : {}),
    ...(c.expectedNone ? { expectedNone: c.expectedNone } : {}),
    ...(c.expectedCompilerError ? { expectedCompilerError: c.expectedCompilerError } : {}),
    savedDocumentPaths: Object.keys(c.saved ?? {}).sort() });
  let output: Awaited<ReturnType<typeof compile>>;
  const fixture = canonicalSourceFixture(c, bundleHash);
  const canonicalSha256 = bundleHash(fixture);
  try { output = await compile(fixture); }
  catch (e) {
    if (e instanceof RangeError || /out of memory|stack overflow|allocation failed/i.test(String(e))) resourceError = e instanceof Error ? e : new Error(String(e));
    const row = { id: c.id, sha256, canonicalSha256, status: resourceError ? "BLOCKED" : "UNRESOLVED", boundary: "compiler-exception", exception: String(e), stack: e instanceof Error ? e.stack : undefined };
    record("compiler.ndjson", row); results.push(row);
    if (mode === "verify") throw e;
    return;
  }
  const { compiled, graph } = output;
  const diagnostics = [...compiled.diagnostics, ...(compiled.bindingIssueDiagnostics ?? []), ...(output.semantics?.root?.diagnostics ?? [])].filter(d => d.severity === "error");
  const valid = diagnostics.length === 0 && (!graph || graph.valid);
  record("compiler.ndjson", { id: c.id, sha256, canonicalSha256, diagnostics, graph, semantics: output.semantics, compiled });
  if (valid && !c.expectedCompilerError) {
    accepted.add(sha256);
    if (evidence) writeFileSync(join(evidence, "accepted.sha256"), [...accepted].sort().join("\n") + "\n");
  }
  if (c.expectedCompilerError && mode === "verify") expect(valid, c.id).toBe(false);
  if (!valid || !compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    if (c.expectedCompilerError) {
      // The invalid unwrap oracle requires rejection; the diagnostic code is
      // incidental and is retained separately in first-loss evidence.
      if (mode === "verify" && c.expectedCompilerError !== "*") expect(diagnostics.some(d => d.code === c.expectedCompilerError), json(diagnostics)).toBe(true);
      results.push({ id: c.id, sha256, canonicalSha256, status: "CONTRACT_INVALID", diagnostics });
      return;
    }
    const row = { id: c.id, sha256, canonicalSha256, status: "UNRESOLVED", boundary: "compiler", diagnostics, graphValid: graph?.valid };
    results.push(row);
    if (mode === "verify") expect(row, c.id).toMatchObject({ status: "PASS" });
    return;
  }
  if (mode === "prevalidate") { results.push({ id: c.id, sha256, canonicalSha256, status: "PREVALIDATED" }); return; }
  const document = { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion };
  const elements = document.document.elements;
  const options = buildEvaluationOptions({ compiledDocument: document, evaluationLimitIndex: document.document.evaluationLimitIndex });
  const prepared = prepareRustEvaluation(elements, options);
  check("compiler", () => {
    checkCompiler(fixture, document, output.graph, output.semantics);
    if (c.id.startsWith("N9-") || c.id.startsWith("B-min-construct")) {
      const sourceOrders = new Map(document.bindingVersions?.versions.map(version => [version.bindingId, version.sourceOrder]));
      for (const entry of document.geometryValueProgram ?? []) {
        if (!entry.sourceStatementId.includes("record-field-geometry")) continue;
        const visit = (value: unknown): void => {
          if (Array.isArray(value)) { value.forEach(visit); return; }
          if (!value || typeof value !== "object") return;
          const node = value as Record<string, unknown>;
          if (node.kind === "reference" && String(node.bindingId).startsWith("module-record-binding:")) {
            const position = sourceOrders.get(String(node.bindingId));
            expect(position, String(node.bindingId)).toBeDefined();
            expect(entry.sourceExecutionPosition, entry.sourceStatementId).toBeGreaterThan(position!);
          }
          Object.values(node).forEach(visit);
        };
        visit(entry.construction);
      }
    }
  });
  const assertPayload = (payload: EvaluationPayload) => {
    checkPayload(c, document, payload);
    if (c.id === "N9-multifield-lazy") {
      expect(payload.computedGeometryValues?.filter(value => value.occurrence.sourceStatementId.includes("record-field-geometry"))).toHaveLength(2);
    }
  };
  let reference: EvaluationPayload | undefined, production: EvaluationPayload | undefined;
  counts.reference++;
  try { reference = evaluateElementsReferencePayload(elements, options); check("TS", () => assertPayload(reference!)); }
  catch (e) { failures.push(`TS exception: ${String(e)}`); }
  record("raw.ndjson", { id: c.id, sha256, canonicalSha256, phase: "before-rust", wire: prepared.input, rustEligible: prepared.rustEligible, reference, failures });
  if (prepared.rustEligible) {
    counts.production++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      production = await Promise.race([rust!.request(prepared.input), new Promise<never>((_, reject) => { timer = setTimeout(() => { transportRecord("request-timeout", { writableLength: child?.stdin.writableLength, writable: child?.stdin.writable, exitCode: child?.exitCode, killed: child?.killed }); resourceError = new Error("Rust request timeout"); rust?.dispose(); reject(resourceError); }, 10_000); })]) as EvaluationPayload;
      expect(JSON.parse(String(writes!.mock.calls.at(-1)![0])).input).toEqual(JSON.parse(JSON.stringify(prepared.input)));
      check("Rust", () => assertPayload(production!));
      check("TS/Rust parity", () => expect(normalizeParityPayload(production)).toEqual(normalizeParityPayload(reference)));
    } catch (e) { failures.push(`Rust request: ${String(e)}`); }
    finally { clearTimeout(timer); }
  } else failures.push("normal Rust eligibility false");
  record("raw.ndjson", { id: c.id, sha256, canonicalSha256, phase: "after-rust", production, failures });
  results.push({ id: c.id, sha256, canonicalSha256, status: failures.length ? "UNRESOLVED" : "PASS", rustEligible: prepared.rustEligible, failures });
  if (mode === "verify") expect(failures, c.id).toEqual([]);
}, 60_000);

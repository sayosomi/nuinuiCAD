import { sourceCarryBindingIds } from "./sourceCarryIdentitySupport";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { emptyDocument, geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import type { EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import { json } from "./fixtures/issue1419/model";
import { reductions } from "./fixtures/issue-stage7/reductions";
import { campaign } from "./fixtures/issue-stage7/model";
import { checkCompiler, checkGeometry, geometryProof, nameFor } from "./fixtures/issue-stage7/assertions";
import { canonicalRegressionSource, projectDedicatedModuleExportSource } from "./canonicalRegressionSource";

const initial = regenerateCanonicalFromModel(emptyDocument(), 1, true);
// The H1 and H2 cells exercise different carry, owner and fault routes.
// Retain their controls and each source-derived minimum for the seven repairs.
const primaries = campaign();
const ids = process.env.ISSUE1428_IDS?.split(",");
for (const id of ids ?? []) {
  if (![...primaries, ...reductions].some(candidate => candidate.id === id)) {
    throw new Error(`unknown active Stage-7 regression ID: ${id}`);
  }
}
if (process.env.ISSUE1428_MODE !== undefined || process.env.ISSUE1428_EVIDENCE !== undefined) {
  throw new Error("Stage-7 exploration modes require the historical runner; see test/fixtures/issue-stage7/strategy.md");
}

const counts = { compiler: 0, reference: 0, production: 0 };
let rust: RustEvaluationProcess, child: ChildProcessWithoutNullStreams | undefined, closed: Promise<void> | undefined;
let disposing = false, resourceError: Error | undefined, watchdog: ReturnType<typeof setTimeout>;
function compile(c: { source: string }) {
  counts.compiler++;
  return compileCanonicalText(initial, projectDedicatedModuleExportSource(canonicalRegressionSource(c.source)));
}
beforeAll(() => {
  const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binaryPath !== "string" || !binaryPath) {
    throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
  }
  // Proven Stage 5 persistent production process. Install close/error listeners
  // before requests and teardown; consume only explicitly allowed teardown errors.
  rust = new RustEvaluationProcess(binaryPath, {
    spawnProcess: ((...args: Parameters<typeof spawn>) => {
      child = spawn(...args) as ChildProcessWithoutNullStreams;
      closed = new Promise(resolve => {
        child!.once("close", (code, signal) => { if (!disposing) resourceError = new Error(`unexpected Rust close ${code}/${signal}`); resolve(); });
        child!.once("error", error => { resourceError = error; });
      });
      child.stdin.on("error", (error: NodeJS.ErrnoException) => {
        if (!disposing || !["EPIPE", "ERR_STREAM_DESTROYED"].includes(error.code ?? "")) resourceError = error;
      });
      return child;
    }) as typeof spawn
  });
  watchdog = setTimeout(() => { resourceError = new Error("Stage 7 process exceeded 10 minutes"); rust.dispose(); }, 600_000);
}, 130_000);
afterAll(async () => {
  clearTimeout(watchdog); disposing = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { if (closed) timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust teardown exceeded 5 seconds")); }, 5_000); });
    rust?.dispose(); if (closed) await Promise.race([closed, timeout]);
  } finally {
    clearTimeout(timer);
    console.info(`Stage 7 metrics ${JSON.stringify(counts)}`);
  }
  if (resourceError) throw resourceError;
}, 10_000);
async function request(wire: EvaluateDocumentInput):Promise<EvaluationPayload>;
async function request(wire: EvaluateDocumentInput, rejectInvalidCarry: true):Promise<EvaluationPayload|null>;
async function request(wire: EvaluateDocumentInput, rejectInvalidCarry = false) {
  if (resourceError) throw resourceError;
  counts.production++; let timer: ReturnType<typeof setTimeout> | undefined;
  return await Promise.race([rust.request(wire), new Promise<never>((_, reject) => { timer = setTimeout(() => { rust.dispose(); reject(new Error("Rust request exceeded 20 seconds")); }, 20_000); })]).catch(error => {
    if(rejectInvalidCarry && error instanceof Error && error.message==="geometry-input-targets-invalid: geometry collection carry source disagrees with collection owner")return null;
    resourceError = error instanceof Error ? error : new Error(String(error)); throw error;
  }).finally(() => clearTimeout(timer)) as EvaluationPayload|null;
}
for (const c of primaries.filter(candidate => !ids || ids.includes(candidate.id))) it(c.id, async () => {
  if (resourceError) throw resourceError;
  const compiled = compile(c);
  expect(compiled.status, JSON.stringify(compiled.diagnostics)).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
  const elements = compiled.doc.document.elements, options = optionsFor({ compiled, elements }), prepared = prepareRustEvaluation(elements, options);
  const failures: string[] = [];
  const capture = (boundary: string, f: () => void) => { try { f(); } catch (e) { failures.push(`${boundary}: ${String(e)}`); } };
  capture("compiler", () => checkCompiler(c, compiled, prepared.input));
  expect(prepared.rustEligible, "normal production eligibility; no override").toBe(true);
  counts.reference++;
  const reference = evaluateElementsReferencePayload(elements, options);
  const actual = await request(prepared.input);
  for (const [runtime, payload] of [["TS", reference], ["Rust", actual]] as const) {
    capture(runtime, () => {
      evaluationPayloadToResult(payload);
      checkGeometry(c, compiled, payload);
    });
  }
  if (!failures.length && (c.hypothesis === "H2" || (!c.control && c.inner > 0))) {
    const plans = new Map(options.bindingVersions!.immutableForGroups);
    for (const [id, plan] of plans) plans.set(id, { ...plan, geometryCollectionCarries: plan.geometryCollectionCarries?.map(carry => {
      if (c.hypothesis === "H2") return { ...carry, next:carry.initializer };
      const inner = [...plans.values()].flatMap(p=>p.geometryCollectionCarries ?? []).find(v=>sourceCarryBindingIds(compiled.doc,"Inner").has(v.bindingId));
      return sourceCarryBindingIds(compiled.doc,"Outer").has(carry.bindingId) ? { ...carry, next:inner!.initializer } : carry;
    }) });
    const negativeOptions = { ...options, bindingVersions:{ ...options.bindingVersions!, immutableForGroups:plans } };
    const negativePrepared = prepareRustEvaluation(elements, negativeOptions);
    expect(negativePrepared.rustEligible).toBe(true);
    counts.reference++;
    const negativeReference = evaluateElementsReferencePayload(elements, negativeOptions), negativeActual = await request(negativePrepared.input,true);
    const owner = c.hypothesis === "H2" ? "Two::Mark" : `${c.module ? "Live::" : ""}Result0`;
    const selected = (p:EvaluationPayload) => geometryProof(compiled,p).find(g=>g.owner===owner && !g.at)?.shape;
    capture("first-loss sensitivity", () => {
      for (const [runtime, clean, mutated] of [["TS", reference, negativeReference], ["Rust", actual, negativeActual]] as const) {
        const expectedShape = selected(clean);
        expect(expectedShape, `${runtime} clean output for ${owner}`).toBeDefined();
        // Native may now reject the deliberately forged owner before it can
        // produce incorrect geometry. Both outcomes retain sensitivity.
        if(mutated===null){expect(runtime).toBe("Rust");continue;}
        evaluationPayloadToResult(mutated);
        expect(json(selected(mutated)), `${runtime} first-loss contrast for ${owner}`).not.toBe(json(expectedShape));
      }
    });
  }
  if (resourceError) throw resourceError;
  expect(failures, c.id).toEqual([]);
}, 60_000);

for (const c of reductions.filter(candidate => !ids || ids.includes(candidate.id))) it(c.id, async () => {
  if (resourceError) throw resourceError;
  const compiled = compile(c), elements = compiled.doc.document.elements;
  expect(compiled.status).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
  const options = optionsFor({ compiled, elements }), prepared = prepareRustEvaluation(elements, options);
  if (c.id === "R-indexed-line-root") {
    const graph = compiled.doc.typedDependencyGraph!;
    const loop = elements.find(e => e.type === "forGroup")!;
    const program = compiled.doc.geometryValueProgram!;
    const seed = program.find(e => e.sourceStatementIndex === 1)!;
    const pick = program.find(e => e.sourceStatementIndex === 7)!;
    expect(graph.edges.some(e => e.from.kind === "element" && e.from.id === loop.id && e.to.kind === "geometry-value" && e.to.id === geometryValueOccurrenceKey(seed.occurrence))).toBe(true);
    expect(graph.edges.some(e => e.from.kind === "geometry-value" && e.to.kind === "element" && e.to.id === loop.id)).toBe(true);
    expect(seed.executionPosition).toBeLessThan(pick.executionPosition);
  }
  expect(prepared.rustEligible).toBe(true);
  counts.reference++;
  const reference = evaluateElementsReferencePayload(elements, options);
  const actual = await request(prepared.input);
  for (const payload of [reference, actual]) {
    evaluationPayloadToResult(payload);
    if ("fail" in c) {
      expect(payload.errors.map(e => nameFor(compiled, e.elementId))).toEqual(c.fail ? ["Live::Out"] : []);
      expect(payload.computedGeometry.map(g => nameFor(compiled, g.elementId)).sort()).toEqual(c.fail ? ["Survivor"] : ["Live::Out", "Live::Prefix", "Survivor"]);
      continue;
    }
    expect(payload.errors).toEqual([]); expect(payload.geometryValueErrors ?? []).toEqual([]);
    if ("named" in c) {
      const out = payload.computedGeometry.find(g => nameFor(compiled,g.elementId) === "Live::Out")!;
      expect(out).toMatchObject({ kind:"polyline" });
      if (out.kind === "polyline") expect(out.segments.map(s => ({ start:s.start, end:s.end }))).toMatchObject([c.expected]);
      continue;
    }
    expect(payload.computedGeometry).toHaveLength("seedDrawable" in c && c.seedDrawable ? 2 : 1);
    expect(payload.computedGeometry.find(g => nameFor(compiled,g.elementId).endsWith("Out"))).toMatchObject({ kind: "start" in c.expected ? "line" : "point", ...c.expected });
  }
  if (resourceError) throw resourceError;
}, 60_000);

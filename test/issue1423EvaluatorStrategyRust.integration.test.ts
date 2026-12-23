import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import { checkCompiler, checkValues } from "./fixtures/issue1419/assertions";
import { json } from "./fixtures/issue1419/model";
import { campaign } from "./fixtures/issue-stage5/model";
import { independentOracle, view } from "./fixtures/issue-stage5/oracles";
import { canonicalRegressionSource, projectDedicatedModuleExportSource } from "./canonicalRegressionSource";

const initial = regenerateCanonicalFromModel(emptyDocument(), 1, true);
// For E and D, method C repeats method A's source shape, branch/failure
// placement and oracle at another numeric seed. C-stratum transformations
// and every G sensitivity contrast are distinct contracts and stay active.
const cases = campaign().filter(c => c.method !== "C" || (c.stratum !== "E" && c.stratum !== "D"));
const ids = process.env.ISSUE1423_IDS?.split(",");
for (const id of ids ?? []) {
  if (!cases.some(candidate => candidate.id === id)) {
    throw new Error(`unknown active Stage-5 regression ID: ${id}; see test/fixtures/issue-stage5/report.md for historical replay`);
  }
}
if (process.env.ISSUE1423_MODE || process.env.ISSUE1423_EVIDENCE) {
  throw new Error("Stage-5 exploration modes require the historical runner; see test/fixtures/issue-stage5/report.md");
}

const counts = { compiler: 0, reference: 0, production: 0 };
let programs = 0;
let rust: RustEvaluationProcess, child: ChildProcessWithoutNullStreams | undefined, closed: Promise<void> | undefined;
let disposing = false, resourceError: Error | undefined, watchdog: ReturnType<typeof setTimeout>;

beforeAll(() => {
  const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binaryPath !== "string" || !binaryPath) {
    throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
  }
  // Same suite-owned production child; listeners precede writes and close.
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
  watchdog = setTimeout(() => { resourceError = new Error("Stage 5 process exceeded 10 minutes"); rust.dispose(); }, 600_000);
}, 130_000);

afterAll(async () => {
  clearTimeout(watchdog); disposing = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { if (closed) timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust teardown exceeded 5 seconds")); }, 5_000); });
    rust?.dispose(); if (closed) await Promise.race([closed, timeout]);
  } finally {
    clearTimeout(timer);
    console.info(`Stage 5 metrics ${JSON.stringify({ counts, programs })}`);
  }
  if (resourceError) throw resourceError;
}, 10_000);

for (const c of cases.filter(c => !ids || ids.includes(c.id))) it(c.id, async () => {
  if (resourceError) throw resourceError;
  programs++;
  const failures: string[] = [];
  const capture = (boundary: string, f: () => void) => { try { f(); } catch (e) { failures.push(`${boundary}: ${String(e)}`); } };
  const p = c.program;
  expect(c.limits ? c.limits.map(l => ({ ...view(l.expected), instances: l.instances })) : view(p), c.id).toEqual(independentOracle(c));
  counts.compiler++;
  const compiled = compileCanonicalText(initial, projectDedicatedModuleExportSource(canonicalRegressionSource(p.source)));
  expect(compiled.status, c.id).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
  const elements = compiled.doc.document.elements, fixture = { compiled, elements };
  const placements = c.limits ?? [{ placement: "full", through: undefined, expected: p, instances: [] }];
  for (const limit of placements) {
    const index = limit.through ? elements.findIndex(e => e.name === limit.through) + 1 : 0;
    if (limit.through) expect(index).toBeGreaterThan(0);
    const options = optionsFor({ ...fixture, evaluationLimitIndex: c.limits ? index : undefined });
    const prepared = prepareRustEvaluation(elements, options), wire = prepared.input;
    expect(prepared.rustEligible, "normal production host eligibility").toBe(true);
    capture("compiler/payload", () => {
      expect(compiled.doc.bindingAnalysis!.issues).toEqual([]); expect(compiled.doc.typedDependencyGraph!.cycles).toEqual([]);
      if (c.stratum === "C") checkCompiler(p, compiled, wire);
      const binding = (name: string) => compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === name)!.id;
      const rename = (name: string) => c.member === "T" ? `Twin${name}` : name;
      for (const graph of [compiled.doc.typedDependencyGraph!, wire.scalarExpressionPayload!.conditionalDependencyGraph!]) {
        if (c.stratum === "C") for (const [owner, targets] of [["Incoming", ["Total"]], ["Final", ["Final0", "FinalTotal"]]] as const) {
          const id = elements.find(e => e.name === rename(owner))!.id;
          expect(graph.edges.filter(e => e.from.kind === "element" && e.from.id === id && e.to.kind === "binding").map(e => e.to.id).sort(), "exact scalar observer dependency edges").toEqual(targets.map(n => binding(rename(n))).sort());
        }
        if (c.stratum === "D") {
          const chosen = binding(rename("Chosen"));
          const branches = graph.edges.filter(e => e.from.kind === "binding" && e.from.id === chosen);
          const expected = ["Unit", "Zero", "Unit", "Delta"].map(n => ["binding", binding(rename(n)), "conditional"]);
          if (c.method === "B") expected.push(["binding", binding(rename("Side")), "required"]);
          expect(branches.map(e => [e.to.kind, e.to.id, e.requiredness]).sort(), "selected and unselected dependencies retain lazy edges").toEqual(expected.sort());
        }
      }
    });
    const check = (payload: EvaluationPayload) => {
      if (!c.limits) {
        checkValues(p, compiled, payload);
        if (c.stratum === "G") {
          const owned = wire.geometryValueProgram?.filter(v => v.occurrence.instancePath.length > 0 && ["if", "match"].includes(v.construction.kind)) ?? [];
          const values = payload.computedGeometryValues ?? [];
          expect(values).toHaveLength(c.inputs.n ? owned.length : 0);
          for (const entry of owned) if (c.inputs.n) {
            const value = values.find(v => v.occurrence.sourceStatementId === entry.occurrence.sourceStatementId && json(v.occurrence.instancePath) === json(entry.occurrence.instancePath));
            expect(value?.value, "private value retains exact Module frame and final occurrence").toEqual({ kind: "point", x: c.inputs.u + (c.inputs.n - 1) * c.inputs.d + c.inputs.f, y: c.inputs.d });
          }
        }
        return;
      }
      const r = evaluationPayloadToResult(payload), snapshots = compiled.doc.moduleMaterialization!.instanceBaseGeometrySnapshots;
      const name = (id: string) => {
        const element = elements.find(e => e.id === id)!;
        const owner = snapshots.find(s => s.descendantIds.includes(id));
        return owner ? `${elements.find(e => e.id === owner.instanceId)!.name}::${element.name}` : element.name;
      };
      expect([...r.computedGeometry.keys()].map(name).sort(), "exact exports and consumers").toEqual(limit.expected.geometry.map(g => g.name).sort());
      for (const g of limit.expected.geometry) expect([...r.computedGeometry].find(([id]) => name(id) === g.name)?.[1]).toMatchObject({ kind: "point", ...g.value });
      expect(r.errors.map(e => name(e.elementId)).sort(), "atomic failure owner").toEqual([...limit.expected.errors].sort());
      for (const error of r.errors) expect(error.missingDependencyId).toBe("1 / 0");
      expect([...(r.instanceBaseGeometry?.keys() ?? [])].map(name).sort(), "atomic instance presence").toEqual([...limit.instances].sort());
      for (const snapshot of payload.instanceBaseGeometry ?? []) expect(snapshot.geometry.map(g => name(g.elementId)).sort()).toEqual(limit.expected.geometry.filter(g => g.name.startsWith(`${name(snapshot.instanceId)}::`)).map(g => g.name).sort());
      expect(payload.geometryValueErrors ?? [], "no leaked private Module failures").toEqual([]);
    };
    counts.reference++; const reference = evaluateElementsReferencePayload(elements, options);
    capture(`TS/${limit.placement}`, () => check(reference));
    let timer: ReturnType<typeof setTimeout> | undefined;
    counts.production++;
    const actual = await Promise.race([rust.request(wire), new Promise<never>((_, reject) => { timer = setTimeout(() => { rust.dispose(); reject(new Error("Rust request exceeded 20 seconds")); }, 20_000); })]).finally(() => clearTimeout(timer)) as EvaluationPayload;
    capture(`Rust/${limit.placement}`, () => check(actual));
    if (c.stratum === "G") {
      const owned = (wire.geometryValueProgram ?? []).filter(v => v.occurrence.instancePath.length > 0 && ["if", "match"].includes(v.construction.kind));
      capture("G/ownership", () => {
        expect(elements.filter(e => e.type === "moduleInstance")).toHaveLength(1);
        const instance = elements.find(e => e.type === "moduleInstance")!;
        expect(elements.find(e => e.id === instance.parentGroupId)?.type).toBe("forGroup");
        expect(owned).toHaveLength(1);
        for (const entry of owned) expect(entry.lazy, "F04 first-loss owner flag").toBe(true);
      });
      const negative = structuredClone(wire);
      for (const entry of negative.geometryValueProgram ?? []) if (owned.some(v => json(v.occurrence) === json(entry.occurrence))) entry.lazy = false;
      counts.reference++; const negativeReference = evaluateElementsReferencePayload(elements, { ...options, geometryValueProgram: negative.geometryValueProgram });
      counts.production++; const negativeActual = await Promise.race([rust.request(negative), new Promise<never>((_, reject) => { timer = setTimeout(() => { rust.dispose(); reject(new Error("Rust mutation request exceeded 20 seconds")); }, 20_000); })]).finally(() => clearTimeout(timer)) as EvaluationPayload;
      // Score downstream drawable output separately from the private cache's
      // diagnostic side channel. Losing lazy may eagerly diagnose an unexecuted
      // TS frame, so a diagnostic-only zero-loop difference is a false positive
      // for activation, not evidence that a Module occurrence executed.
      const output = (payload: EvaluationPayload) => json({ geometry: payload.computedGeometry, errors: payload.errors });
      const referenceDetected = output(reference) !== output(negativeReference), productionDetected = output(actual) !== output(negativeActual);
      capture("G/sensitivity", () => {
        // Decode both fault-seeded payloads as well as the positive path.
        evaluationPayloadToResult(negativeReference);
        evaluationPayloadToResult(negativeActual);
        if (c.inputs.n) {
          expect(negative.geometryValueProgram?.filter(v => owned.some(o => json(o.occurrence) === json(v.occurrence))).every(v => v.lazy === false)).toBe(true);
          // These frozen positive controls have real exported/consumer outputs;
          // regression in either detector is a failure, never a generic PASS.
          expect(referenceDetected).toBe(true); expect(productionDetected).toBe(true);
          for (const payload of [negativeReference, negativeActual]) {
            expect(payload.computedGeometry).toHaveLength(1);
            expect(payload.computedGeometry[0]).toMatchObject({ kind: "point", x: c.inputs.u + c.inputs.d, y: 0 });
            expect(payload.errors).toHaveLength(c.inputs.n * 2);
          }
        } else {
          expect(referenceDetected).toBe(false); expect(productionDetected).toBe(false);
          for (const payload of [negativeReference, negativeActual]) {
            expect(payload.computedGeometryValues ?? []).toEqual([]);
            expect(payload.forGroupGeneratedRows ?? []).toEqual([]);
          }
        }
      });
    }
  }
  expect(failures, c.id).toEqual([]);
}, 60_000);

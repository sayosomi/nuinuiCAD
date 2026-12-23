import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import { checkCompiler, checkValues, recordsIn } from "./fixtures/issue1419/assertions";
import { json } from "./fixtures/issue1419/model";
import { pair, type Candidate } from "./fixtures/issue-stage4/model";
import { independentOracle } from "./fixtures/issue-stage4/oracles";
import { finalRepairCandidates } from "./fixtures/issue-stage4/finalRepairs";
import { repairCandidates } from "./fixtures/issue-stage4/repairs";
import { canonicalRegressionSource, projectDedicatedModuleExportSource } from "./canonicalRegressionSource";

const initial = regenerateCanonicalFromModel(emptyDocument(), 1, true);
const cases = [
  // Each E case already crosses every limit. E-B-02/03 duplicate the
  // rename/alias mechanisms of E-B-00/01 with different numeric seeds.
  "E-A-00", "E-A-01", "E-B-00", "E-B-01", "E-C-00", "E-C-01",
  // C-B-02/03 own the two/four-iteration mapped carry cases.
  "C-A-00", "C-A-01", "C-B-00", "C-B-01", "C-B-02", "C-B-03", "C-C-00", "C-C-01",
  // D-C-02/03 also change competing-diagnostic order and gate ownership.
  "D-A-00", "D-A-01", "D-B-00", "D-B-01", "D-C-00", "D-C-01", "D-C-02", "D-C-03"
];
const repairs = [...repairCandidates, ...finalRepairCandidates];
const ids = process.env.ISSUE1421_IDS?.split(",");
for (const id of ids ?? []) {
  if (!cases.includes(id) && !repairs.some(candidate => candidate.id === id)) {
    throw new Error(`unknown active Stage-4 regression ID: ${id}; see test/fixtures/issue-stage4/report.md for historical replay`);
  }
}
if (process.env.ISSUE1421_MODE || process.env.ISSUE1421_EVIDENCE) {
  throw new Error("Stage-4 exploration modes require the historical runner; see test/fixtures/issue-stage4/report.md");
}

describe("Issue #1421 evaluator boundary and repaired-defect regressions", () => {
  let rust: RustEvaluationProcess;
  let child: ChildProcessWithoutNullStreams | undefined, closed: Promise<void> | undefined;
  let disposing = false, resourceError: Error | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  const counts = { compiler: 0, reference: 0, production: 0 };
  const started = Date.now();
  let cells = 0;
  beforeAll(() => {
    const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binaryPath !== "string" || !binaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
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
    watchdog = setTimeout(() => { resourceError = new Error("Stage 4 process exceeded 10 minutes"); rust.dispose(); }, 600_000);
  }, 130_000);
  afterAll(async () => {
    clearTimeout(watchdog); disposing = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => { if (closed) timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust teardown exceeded 5 seconds")); }, 5_000); });
      rust?.dispose(); if (closed) await Promise.race([closed, timeout]);
    } finally {
      clearTimeout(timer);
      console.info(`Stage 4 metrics ${JSON.stringify({ counts, elapsedMs: Date.now() - started, cells })}`);
    }
    if (resourceError) throw resourceError;
  }, 10_000);

  function compile(c: Candidate) {
    if (resourceError) throw resourceError;
    counts.compiler++;
    // Only the active authored public Module operand changes. The sealed
    // runtime owner names in the independent oracle remain qualified by ::.
    const source = projectDedicatedModuleExportSource(canonicalRegressionSource(c.program.source))
      .replace(/\b(One|Two|Healthy|Failed)::Mark\b/g, "$1.Mark")
      .replace(/\b(RenamedOne|RenamedTwo|RenamedFailed)::RenamedMark\b/g, "$1.RenamedMark");
    return compileCanonicalText(initial, source);
  }

  function checkIndependentOracle(c: Candidate) {
    const view = (p: Candidate["program"]) => ({
      scalars: p.scalars, geometry: p.geometry, errors: p.errors, diagnosticBindings: p.diagnosticBindings, absent: p.absent
    });
    const expected = c.limits ? c.limits.map(l => ({ ...view(l.expected), instances: l.instances })) : view(c.program);
    expect(expected, `${c.id}/${c.member}: independent closed-form oracle`).toEqual(independentOracle(c));
  }

  async function production(input: Parameters<RustEvaluationProcess["request"]>[0]) {
    if (resourceError) throw resourceError;
    counts.production++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    return await Promise.race([rust.request(input), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { resourceError = new Error("persistent Rust request exceeded 10 seconds"); rust.dispose(); reject(resourceError); }, 10_000);
    })]).finally(() => clearTimeout(timer)) as EvaluationPayload;
  }

  async function evaluate(c: Candidate) {
    const failures: string[] = [];
    let boundary = "compiler";
    const capture = (boundary: string, action: () => void) => { try { action(); } catch (error) { failures.push(`${boundary}: ${String(error)}`); } };
    try {
      const compiled = compile(c);
      expect(compiled.status, JSON.stringify(compiled.diagnostics.map(d => [d.code, compiled.sourceText.split("\n")[d.line - 1]]))).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
      const fixture = { compiled, elements: compiled.doc.document.elements };
      const p = c.program;
      if (cases.includes(c.id) && c.stratum === "E") capture("compiler/authored conditional Fault owners", () => {
        expect(fixture.elements.some(e => /[()]/.test(e.name))).toBe(false);
        expect(fixture.elements.filter(e => e.type === "moduleInstance")).toHaveLength(3);
        const faults = fixture.elements.filter(e => /^(Renamed)?Fault$/.test(e.name));
        expect(faults).toHaveLength(3);
        for (const fault of faults) {
          expect(fault.parentGroupId).toBeDefined();
          expect(fixture.elements.find(e => e.id === fault.parentGroupId)).toMatchObject({ type: "conditionalGroup" });
        }
      });
      const placements = c.limits ?? [{ placement: "full", through: undefined, expected: p, instances: [] }];
      // A final full→zero replay tests persistent-process request isolation.
      const ordered = c.limits?.length === 4 ? [...placements, placements[0], placements[3]] : placements;
      for (const limit of ordered) {
        const through = limit.through ? fixture.elements.findIndex(e => e.name === limit.through) : undefined;
        if (limit.through) expect(through, "limit source owner must exist").toBeGreaterThanOrEqual(0);
        const index = c.limits ? (through === undefined ? 0 : through + 1) : undefined;
        const options = optionsFor({ ...fixture, evaluationLimitIndex: index });
        boundary = "payload-preparation";
        const prepared = prepareRustEvaluation(fixture.elements, options);
        if (c.id === "F6-ordered-dependencies") capture("compiler/canonical-index-dependency", () => {
          const observed = fixture.elements.find(e => e.name === "Observed")!.id;
          const index = compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "Index")!.id;
          expect(prepared.input.scalarExpressionPayload!.conditionalDependencyGraph!.edges.filter(e =>
            e.kind === "numeric-expression" && e.from.kind === "element" && e.from.id === observed && e.to.kind === "binding" && e.to.id === index)).toHaveLength(1);
        });
        expect(prepared.rustEligible, "normal host eligibility; no fabricated parity").toBe(true);
        capture("compiler/payload", () => {
          if (c.stratum === "C") { checkCompiler(p, compiled, prepared.input); return; }
          expect(compiled.doc.bindingAnalysis!.issues).toEqual([]);
          expect(compiled.doc.typedDependencyGraph!.cycles).toEqual([]);
          if (c.id === "P1-reproducer") for (const fault of fixture.elements.filter(e => e.name === "Fault")) {
            expect(compiled.doc.typedDependencyGraph!.edges.some(edge => edge.from.kind === "element" && edge.from.id === fault.id && edge.to.kind === "element" && edge.to.id === fault.parentGroupId && edge.requiredness === "required"), "canonical child waits for its statement condition").toBe(true);
          }
          if (c.id === "P3-reproducer") {
            const parameter = compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "X")!;
            const materialized = compiled.doc.bindingVersions!.versions.find(v => v.bindingId === parameter.id);
            expect(materialized?.sourceOrder, "guarded Module parameter must follow its instance event; catalog rank is not execution order").toBe(2);
          }
          for (const name of Object.keys(p.scalars)) expect(compiled.doc.bindingAnalysis!.catalog.bindings.filter(b => b.name === name), `canonical binding ${name}`).toHaveLength(1);
          const wire = prepared.input;
          const occurrences = new Set(wire.geometryValueProgram?.map(entry => JSON.stringify(entry.occurrence)));
          for (const target of recordsIn(wire).filter(r => r.kind === "geometryValue" && r.occurrence)) {
            if (occurrences.has(JSON.stringify(target.occurrence))) continue;
            expect(c.stratum, "only the declared disabled D owner may omit its program").toBe("D");
            const occurrence = target.occurrence as { instancePath: string[] };
            const owner = wire.moduleMaterialization?.instances.find(i => json(i.instancePath) === json(occurrence.instancePath));
            expect(owner, "missing value has an exact canonical Module owner").toBeDefined();
            let element = wire.elements.find(e => e.id === owner!.instanceId);
            const ancestors = [];
            while (element) { ancestors.push(element); element = wire.elements.find(e => e.id === element!.parentGroupId); }
            expect(ancestors.some(e => e.type === "conditionalGroup" && (e.condition === 0 || wire.conditionExpressions?.some(c => c.elementId === e.id && c.expression.kind === "booleanLiteral" && !c.expression.value))), "direct or ancestor computation gate suppresses this exact Module").toBe(true);
          }
        });
        const check = (payload: EvaluationPayload, runtime: string) => {
          if (!c.limits) {
            checkValues(p, compiled, payload);
            if (c.stratum === "D") expect([...evaluationPayloadToResult(payload).computedGeometry.values()].map(g => g.name).sort(), "exact surviving D output; disabled owners stay absent").toEqual(p.geometry.map(g => g.name).sort());
            return;
          }
          const result = evaluationPayloadToResult(payload);
          const snapshots = compiled.doc.moduleMaterialization!.instanceBaseGeometrySnapshots;
          const name = (id: string) => {
            const element = fixture.elements.find(e => e.id === id)!;
            const owner = snapshots.find(s => s.descendantIds.includes(id));
            return owner ? `${fixture.elements.find(e => e.id === owner.instanceId)!.name}::${element.name}` : element.name;
          };
          const exact = (part: string, action: () => void) => capture(`${runtime}/${limit.placement}/${part}`, action);
          exact("drawable-output", () => {
            expect([...result.computedGeometry.keys()].map(name).sort(), "exact materialized geometry set").toEqual(limit.expected.geometry.map(o => o.name).sort());
            for (const observation of limit.expected.geometry) {
              const entry = [...result.computedGeometry].find(([id]) => name(id) === observation.name);
              expect(entry?.[1]).toMatchObject({ kind: "point", ...observation.value });
            }
          });
          exact("diagnostic-owners", () => {
            expect(result.errors.map(e => name(e.elementId)).sort(), "precise failed owner; dependents suppressed").toEqual([...limit.expected.errors].sort());
            for (const error of result.errors) expect(error.missingDependencyId).toBe("1 / 0");
          });
          exact("instance-snapshots", () => {
            expect([...(result.instanceBaseGeometry?.keys() ?? [])].map(id => name(id)).sort(), "atomic instance snapshots").toEqual([...limit.instances].sort());
            for (const snapshot of payload.instanceBaseGeometry ?? []) {
              const expected = limit.expected.geometry.filter(g => g.name.startsWith(`${name(snapshot.instanceId)}::`));
              expect(snapshot.geometry.map(g => name(g.elementId)).sort(), "complete atomic base snapshot contents").toEqual(expected.map(g => g.name).sort());
              for (const observation of expected) expect(snapshot.geometry.find(g => name(g.elementId) === observation.name)).toMatchObject({ kind: "point", ...observation.value });
            }
          });
          exact("value-diagnostic-owners", () => {
            // nui1's immutable geometry values are source-only, not drawable
            // elements (spec §Immutable single-geometry reference values).
            // The drawable limit does not specify private cache population.
            // Root aliases may report an unavailable export outside the limit;
            // that is distinct from a leaked Module-owned failure diagnostic.
            for (const error of payload.geometryValueErrors ?? []) {
              expect(error.occurrence.instancePath, "no excluded or stale Module-owned value error").toEqual([]);
              const index = [...compiled.doc.statementMap.statementIdByStatementIndex!].find(([, id]) => id === error.occurrence.sourceStatementId)?.[0];
              const statement = index === undefined ? undefined : compiled.doc.statements[index];
              const sourceName = statement && "name" in statement ? statement.name : undefined;
              const aliases = ["One", "Two"].map(instance => c.member === "T" && c.variant % 2 === 0 ? `Renamed${instance}` : instance)
                .filter(instance => !limit.instances.includes(instance)).map(instance => `Export${instance}`);
              expect(c.member === "T" && c.variant % 2 === 1).toBe(true);
              expect(aliases, "exact source-only unavailable alias owner").toContain(sourceName);
              expect(error.message).toBe("Geometry value reference is unavailable at runtime.");
            }
          });
        };
        // A failure in one boundary does not suppress the other runtime.
        counts.reference++;
        try {
          const reference = evaluateElementsReferencePayload(fixture.elements, options);
          capture(`TS/${limit.placement}`, () => check(reference, "TS"));
        } catch (error) { failures.push(`TS/execution/${limit.placement}: ${String(error)}`); }
        try {
          const actual = await production(prepared.input);
          capture(`Rust/${limit.placement}`, () => check(actual, "Rust"));
        } catch (error) { failures.push(`Rust/execution/${limit.placement}: ${String(error)}`); }
      }
    } catch (error) { failures.push(`${boundary}: ${String(error)}`); }
    return failures;
  }

  for (const id of cases.filter(id => !ids || ids.includes(id))) it(id, async () => {
    cells++;
    const candidates = pair(id);
    expect(candidates[0].program.source).not.toBe(candidates[1].program.source);
    for (const candidate of candidates) checkIndependentOracle(candidate);
    const errors = [];
    for (const candidate of candidates) errors.push(...await evaluate(candidate));
    expect(errors, id).toEqual([]);
  }, 60_000);
  for (const candidate of repairs.filter(c => !ids || ids.includes(c.id))) it(candidate.id, async () => {
    cells++;
    expect(await evaluate(candidate), candidate.id).toEqual([]);
  }, 60_000);
});

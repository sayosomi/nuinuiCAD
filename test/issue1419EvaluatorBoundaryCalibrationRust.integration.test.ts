import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildRustEvaluationInput, type EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import historical from "./fixtures/issue1412/adjacent.json";
import regressions from "./fixtures/issue1419/regressions.json";
import { checkCompiler, checkValues } from "./fixtures/issue1419/assertions";
import { blank, configuration, makePair, replaySeed, slotFor, type Program } from "./fixtures/issue1419/model";
import { canonicalRegressionSource, projectDedicatedModuleExportSource } from "./canonicalRegressionSource";

// Preserve exact historical replay seeds, including all six cells known to
// have detected a defect. For other cells keep the distinct shape/count and
// the exercised transformation paths without running their Cartesian product.
const cases = [
  { mechanism: "numeric collection swap", ids: ["R-1-a-00", "R-1-b-01", "R-1-a-02", "R-1-b-03"] },
  { mechanism: "point collection swap", ids: ["R-2-a-00", "R-2-b-01", "R-2-a-02", "R-2-b-03"] },
  { mechanism: "nested scalar carry", ids: ["N-1-b-00", "N-1-a-01", "N-1-b-01", "N-1-b-02", "N-1-a-03"] },
  { mechanism: "nested collection carry", ids: ["N-2-b-00", "N-2-a-01", "N-2-b-02", "N-2-a-03"] },
  { mechanism: "root staged path endpoints", ids: ["G-1-b-00", "G-1-a-01", "G-1-b-02", "G-1-a-03"] },
  { mechanism: "deferred Module staged path endpoints", ids: ["G-2-b-00", "G-2-a-01", "G-2-b-02", "G-2-a-03"] },
  { mechanism: "selected and unselected carry diagnostics", ids: ["D-1-a-00", "D-1-b-01", "D-1-a-02", "D-1-b-03"] },
  { mechanism: "disabled Module, dependent and independent diagnostics", ids: ["D-2-a-00", "D-2-b-00", "D-2-a-01", "D-2-b-01", "D-2-b-02", "D-2-a-03"] }
] as const;

const selected = process.env.ISSUE1419_IDS?.split(",");
const replayPath = process.env.ISSUE1419_PATH;
for (const id of selected ?? []) {
  if (!cases.some(({ ids }) => ids.some(caseId => caseId === id))) {
    throw new Error(`unknown active Stage-3 replay ID: ${id}; see test/fixtures/issue1419/README.md for historical replay`);
  }
}
if (replayPath && selected?.length !== 1) throw new Error("native shrink replay requires exactly one ISSUE1419_IDS ID");
if (process.env.ISSUE1419_WAVE || process.env.ISSUE1419_EVIDENCE) {
  throw new Error("Stage-3 wave/evidence options require the historical runner; see test/fixtures/issue1419/README.md");
}

describe("Issue #1419 evaluator boundary and detector regressions", () => {
  let rust: RustEvaluationProcess;
  let child: ChildProcessWithoutNullStreams | undefined;
  let closed: Promise<void> | undefined;
  let writes: ReturnType<typeof vi.spyOn>;
  let watchdog: ReturnType<typeof setTimeout>;
  let disposing = false;
  let resourceError: Error | undefined;
  const counts = { compiler: 0, reference: 0, production: 0 };
  let cells = 0;
  let passed = 0;
  const started = Date.now();
  const initial = regenerateCanonicalFromModel(emptyDocument(), 1);
  beforeAll(() => {
    const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binaryPath !== "string" || !binaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rust = new RustEvaluationProcess(binaryPath, {
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn(...args) as ChildProcessWithoutNullStreams;
        closed = new Promise(resolve => {
          child!.once("close", (code, signal) => {
            if (!disposing) resourceError = new Error(`unexpected Rust close ${code}/${signal}`);
            resolve();
          });
          child!.once("error", error => { resourceError = error; });
        });
        child.stdin.on("error", (error: NodeJS.ErrnoException) => {
          if (!disposing || !["EPIPE", "ERR_STREAM_DESTROYED"].includes(error.code ?? "")) resourceError = error;
        });
        writes = vi.spyOn(child.stdin, "write");
        return child;
      }) as typeof spawn
    });
    watchdog = setTimeout(() => { resourceError = new Error("Stage 3 process lifetime exceeded 10 minutes"); rust.dispose(); }, 600_000);
  }, 130_000);
  afterAll(async () => {
    clearTimeout(watchdog);
    disposing = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust teardown exceeded 5 seconds")); }, 5_000);
    });
    try { rust?.dispose(); if (closed) await Promise.race([closed, stopped]); }
    finally {
      clearTimeout(timer); writes?.mockRestore();
      console.info(`Stage 3 metrics ${JSON.stringify({ counts, elapsedMs: Date.now() - started, cells, passed })}`);
    }
    if (resourceError) throw resourceError;
  }, 10_000);

  const production = async (input: EvaluateDocumentInput) => {
    if (resourceError) throw resourceError;
    counts.production++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const payload = await Promise.race([
      rust.request(input),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { resourceError = new Error("persistent Rust request timeout"); rust.dispose(); reject(resourceError); }, 10_000); })
    ]).finally(() => clearTimeout(timer)) as EvaluationPayload;
    expect(JSON.parse(String(writes.mock.calls.at(-1)![0])).input).toEqual(JSON.parse(JSON.stringify(input)));
    return payload;
  };

  for (const id of ["X02", "X05", "X07"]) it(`calibration ${id}`, async () => {
    const source = projectDedicatedModuleExportSource(historical.find(c => c.id === id)!.source);
    counts.compiler++;
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1, true), source);
    expect(compiled.status).toBe("valid"); expect(compiled.diagnostics).toEqual([]);
    const fixture = { compiled, elements: compiled.doc.document.elements };
    const options = optionsFor(fixture);
    const prepared = prepareRustEvaluation(fixture.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const resultId = compiled.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === "result")!.id;
    const checkValue = (payload: EvaluationPayload) => {
      const result = evaluationPayloadToResult(payload);
      const value = result.computedScalarBindings!.get(resultId);
      if (value?.status !== "ok" || value.value.kind !== "number" || Math.abs(value.value.value - 16) > 1e-9)
        throw new Error(`${id} independent value oracle: expected 16 degrees; actual ${JSON.stringify(value)}`);
    };
    const check = (payload: EvaluationPayload) => {
      checkValue(payload);
      const result = evaluationPayloadToResult(payload);
      expect(result.errors).toEqual([]); expect(payload.geometryValueErrors ?? []).toEqual([]);
      // Independently: acos(abs(cos(23° - 7°))) = 16°, with 0 < 16 < 90.
      expect(result.computedScalarBindings!.get(resultId)).toMatchObject({ status: "ok", value: { kind: "number", value: expect.closeTo(16, 9) } });
    };
    counts.reference++;
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    check(reference);
    const actual = await production(prepared.input); check(actual);
    const corrupt = structuredClone(prepared.input);
    let negativeOptions: typeof options;
    let boundary: string;
    let assertBoundary: (input: EvaluateDocumentInput) => void;
    if (id === "X02") {
      const a = corrupt.elements.find(e => e.name === "A")!;
      const plans = corrupt.bindingVersions!.immutableForGroups!;
      const childPlan = plans.find(p => p.geometryCarries?.some(c => (c.initializerTarget as { statementId?: string }).statementId === a.id))!;
      expect(childPlan).toBeDefined();
      const childBinding = childPlan.geometryCarries![0].bindingId;
      expect(plans.some(p => p !== childPlan && p.geometryCarries?.some(c => {
        const target = c.nextTarget as { kind?: string; bindingId?: string };
        return target.kind === "geometryCarry" && target.bindingId === childBinding;
      }))).toBe(true);
      assertBoundary = input => {
        if (!input.bindingVersions!.immutableForGroups!.some(p => p.geometryCarries?.some(c => c.bindingId === childBinding)))
          throw new Error("X02 deferred child carry reference has no owning runtime plan");
      };
      boundary = "deferred child carry reference has no owning runtime plan";
      assertBoundary(prepared.input);
      corrupt.bindingVersions!.immutableForGroups = plans.filter(p => p !== childPlan);
      negativeOptions = { ...options, bindingVersions: { ...options.bindingVersions!, immutableForGroups: new Map([...options.bindingVersions!.immutableForGroups!].filter(([owner]) => owner !== childPlan.ownerStatementId)) } };
    } else if (id === "X05") {
      const entry = corrupt.geometryValueProgram!.find(p => p.occurrence.instancePath?.length === 1)!;
      if (entry.construction.kind !== "reference" || entry.construction.target.kind !== "geometryCarry") throw new Error("X05 missing indexed forwarded carry");
      const target = entry.construction.target;
      const binding = target.bindingId;
      expect(corrupt.bindingVersions!.immutableForGroups!.some(p => p.geometryCarries?.some(c => c.bindingId === binding))).toBe(true);
      const occurrence = entry.occurrence;
      assertBoundary = input => {
        const forwarded = input.geometryValueProgram!.find(p => JSON.stringify(p.occurrence) === JSON.stringify(occurrence))!;
        if (forwarded.construction.kind !== "reference" || forwarded.construction.target.kind !== "geometryCarry" || forwarded.construction.target.bindingId !== binding)
          throw new Error("X05 indexed forwarding changed the already-qualified child carry identity");
      };
      boundary = "indexed forwarding changed the already-qualified child carry identity";
      assertBoundary(prepared.input);
      const double = `module-binding:5:carry${entry.occurrence.instancePath!.map(p => `${p.length}:${p}`).join("")}${target.bindingId.length}:${target.bindingId}`;
      entry.construction = { ...entry.construction, target: { ...target, bindingId: double, statementId: double } };
      negativeOptions = { ...options, geometryValueProgram: corrupt.geometryValueProgram };
    } else {
      const graph = corrupt.scalarExpressionPayload!.conditionalDependencyGraph!;
      const loss = graph.edges.filter(e => e.from.kind === "geometry-value" && e.to.kind === "geometry-value");
      expect(loss).toHaveLength(1);
      const dependent = corrupt.geometryValueProgram!.find(p => p.occurrence.instancePath?.length === 1)!;
      const predecessor = corrupt.geometryValueProgram!.find(p => p.occurrence.instancePath?.length === 2)!;
      expect(predecessor.executionPosition).toBeLessThan(dependent.executionPosition);
      expect(Number.isFinite(dependent.sourceExecutionPosition)).toBe(true);
      expect(predecessor.sourceExecutionPosition).toBe(dependent.sourceExecutionPosition);
      // #3281 schedules the caller's source-only value after the preceding
      // Module invocation. These two source-only aliases share that boundary
      // because no intervening caller execution event exists. The real input
      // above must still produce 16 degrees, but graph-edge deletion no longer exposes the
      // old source fence. Keep that adversarial calibration on the cloned
      // input: these are the measured X07 fence positions from the protected
      // base, without changing its typed targets, execution order, or graph.
      predecessor.sourceExecutionPosition = 4.5;
      dependent.sourceExecutionPosition = 2.5;
      expect(predecessor.sourceExecutionPosition!).toBeGreaterThan(dependent.sourceExecutionPosition!);
      expect(dependent.construction).toMatchObject({ kind: "reference", target: { kind: "geometryValue", occurrence: predecessor.occurrence } });
      assertBoundary = input => {
        if (!input.scalarExpressionPayload!.conditionalDependencyGraph!.edges.some(e => e.from.id === loss[0].from.id && e.to.id === loss[0].to.id))
          throw new Error("X07 dependent release no longer waits for its source-fenced predecessor");
      };
      boundary = "dependent release no longer waits for its source-fenced predecessor";
      assertBoundary(prepared.input);
      const fencedOptions = { ...options, geometryValueProgram: corrupt.geometryValueProgram };
      // Same source-fenced input with the edge intact is the positive control.
      // Deleting only the edge below must still fail in both evaluators.
      counts.reference++;
      check(evaluateElementsReferencePayload(fixture.elements, fencedOptions));
      check(await production(corrupt));
      graph.edges = graph.edges.filter(e => !loss.includes(e));
      negativeOptions = { ...fencedOptions, typedDependencyGraph: { ...options.typedDependencyGraph!, edges: graph.edges } };
    }
    expect(() => assertBoundary(corrupt)).toThrow(boundary);
    counts.reference++;
    const negativeReference = evaluateElementsReferencePayload(fixture.elements, negativeOptions);
    const negative = await production(corrupt);
    for (const payload of [negativeReference, negative]) {
      expect(() => checkValue(payload)).toThrow(`${id} independent value oracle: expected 16 degrees`);
      expect(evaluationPayloadToResult(payload).computedScalarBindings!.get(resultId)).toMatchObject({ status: "error", issueCode: "evaluation-geometry-builtin-unavailable" });
      expect(payload.geometryValueErrors).toContainEqual(expect.objectContaining({ message: "Geometry value reference is unavailable at runtime." }));
    }
  }, 20_000);

  const evaluate = async (program: Program, label: string, authored?: true) => {
    if (resourceError) throw resourceError;
    counts.compiler++;
    const compiled = compileCanonicalText(initial, canonicalRegressionSource(program.source),
      authored ? { stagedRootScalarReferenceRoles: authored } : {});
    expect(compiled.status, label).toBe("valid");
    expect(compiled.diagnostics, program.source).toEqual([]);
    const fixture = { compiled, elements: compiled.doc.document.elements };
    const options = optionsFor(fixture), prepared = prepareRustEvaluation(fixture.elements, options);
    if (!prepared.rustEligible) {
      expect(program.paths.some(path => path.includes("staged-path") || path.includes("deferred-Module")), "unexpected Rust ineligibility").toBe(true);
    }
    // Retain the eligibility distinction. Path-valued endpoint inputs use the
    // supported direct stdio input builder, still with real carry plans.
    const input = prepared.rustEligible ? prepared.input : buildRustEvaluationInput(fixture.elements, options);
    const failures: unknown[] = [];
    try { checkCompiler(program, compiled, input); } catch (error) { failures.push(error); }
    counts.reference++;
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    try { checkValues(program, compiled, reference); } catch (error) { failures.push(error); }
    const actual = await production(input);
    try { checkValues(program, compiled, actual); } catch (error) { failures.push(error); }
    if (failures.length) throw failures[0];
  };

  for (const regression of regressions) it(`reduced ${regression.id}`, async () => {
    for (const [kind, source] of [["control", regression.control], ["reproducer", regression.source]]) {
      const program = { ...blank(), source, ...(regression.expected === null ? { geometry: regression.geometry ? [{ name: "Observed", at: [0], value: regression.geometry }] : [], carries: regression.carries ?? ["Points"] } : { scalars: { Result: BigInt(regression.expected) }, carries: regression.carries ?? ["Outer", "Inner"] }), errors: regression.errors ?? [], paths: regression.paths ?? ["reduced-boundary"] };
      if (regression.scalars) program.scalars = Object.fromEntries(Object.entries(regression.scalars).map(([k, v]) => [k, typeof v === "number" ? BigInt(v) : v]));
      if (regression.expected === null) program.templates = ["Observed"];
      if (regression.diagnosticBindings) program.diagnosticBindings = regression.diagnosticBindings;
      if (kind === "reproducer" && regression.valueErrors) program.valueErrors = regression.valueErrors;
      if (regression.id === "F06-Module-version-completion") {
        // Current guard encloses both the inactive instance and its dependent
        // consumer; neither executes. Independent diagnostic/carry oracles stay fixed.
        program.errors = [];
        program.valueErrors = [];
        program.absent = ["Blocked"];
      }
      const authored = /^(?:F04|F05|F06)-/.test(regression.id) ? true : undefined;
      if (authored) {
        // Exactly the two known instance members in these frozen reproducers.
        program.source = canonicalRegressionSource(program.source)
          .replaceAll("Live::Mark", "Live.Mark").replaceAll("Dormant::Mark", "Dormant.Mark");
      }
      await evaluate(program, `${regression.id}-${kind}`, authored);
    }
  });
  for (const { mechanism, ids } of cases) for (const id of ids) {
    if (selected && !selected.includes(id)) continue;
    it(`${id}: ${mechanism}`, async () => {
      cells++;
      const slot = slotFor(id), seed = replaySeed(slot);
      const run = await fc.check(fc.asyncProperty(configuration, async config => {
        const pair = makePair(slot, config);
        expect(pair[0].source).not.toBe(pair[1].source);
        for (const [index, program] of pair.entries()) {
          const authored = slot.suite === "G" || (slot.suite === "D" && slot.shape === 2) ? true : undefined;
          await evaluate(program, `${id}-${index === 0 ? "A" : "B"}`, authored);
          if (program.selectedControl) await evaluate(program.selectedControl, `${id}-${index === 0 ? "A" : "B"}-selected-control`, authored);
        }
      }), { seed, numRuns: 1, ...(replayPath ? { path: replayPath } : {}), interruptAfterTimeLimit: 25_000, markInterruptAsFailure: true });
      if (run.failed) throw new Error(`${id}: fast-check seed=${seed} path=${run.counterexamplePath} shrinks=${run.numShrinks}\n${String(run.errorInstance)}`, { cause: run.errorInstance });
      passed++;
    }, 30_000);
  }
});

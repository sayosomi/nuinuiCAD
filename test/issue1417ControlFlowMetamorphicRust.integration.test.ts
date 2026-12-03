import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import type { EvaluateDocumentInput } from "../src/geometry/rustEvaluationInput";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor, runtimeDiagnosticsFor } from "./evaluationParitySupport";
import { checkCompiler, checkValues, checkError } from "./fixtures/issue1417/assertions";
import { configuration, emit, iterationCount, makePair, oracle, ref, replaySeed, selectedErrorControl, slotFor, ModelRuntimeError, type Program } from "./fixtures/issue1417/model";

// Historical IDs are curated by distinct runtime or lexical mechanisms, not
// by a coverage or seed quota. Their original replay seeds remain stable.
const cases = [
  ["C1-a-02", "if with independent prerequisite reorder"],
  ["C1-c-02", "if with rename in the selected prerequisite"],
  ["C2-b-03", "exhaustive match with an unused declaration"],
  ["C2-c-04", "exhaustive match with rename in the selected arm"],
  ["C1-d-00", "then selected and else poison is lazy"],
  ["C1-d-01", "else selected and then poison is lazy"],
  ["C2-d-00", "left selected and right poison is lazy"],
  ["C2-d-01", "right selected and left poison is lazy"],
  ["V1-a-00", "empty value-for and independent reorder"],
  ["V1-b-01", "singleton value-for with a renamed lexical binder"],
  ["V1-d-02", "two signed values with an unused independent declaration"],
  ["V2-c-00", "empty alias and chained maps without index reads"],
  ["V2-c-02", "two-element alias and ordered intermediate/final maps"],
  ["V2-b-03", "four-element chained maps with separately renamed binders"],
  ["S1-a-01", "inclusive singleton ascending range"],
  ["S1-a-03", "nonunit-step range with several iterations"],
  ["S1-b-02", "two collection iterations with renamed binder and carry"],
  ["S1-d-00", "empty collection retains an aliased initializer"],
  ["S1-d-02", "aliased initializer feeds the first nonempty collection snapshot"],
  ["S2-a-00", "empty collection retains both distinct carry initializers"],
  ["S2-c-01", "singleton range with two carries and an unused binding"],
  ["S2-d-02", "reverse simultaneous next declarations over a collection"],
  ["S2-d-03", "reverse simultaneous next declarations over a stepped range"],
  ["S2-b-03", "rename both escaped carries and their range binder"],
  ["X1-a-03", "signed collection chooses both if arms over multiple iterations"],
  ["X2-b-03", "choice collection reaches both match arms after rename"],
  ["X1-c-02", "if next with alias of a selected prerequisite"],
  ["X2-c-01", "match next with alias of the selected right prerequisite"],
  ["X1-d-00", "empty if loop plus selected-error singleton contrast"],
  ["X2-d-00", "empty choice loop plus selected-error singleton contrast"],
  ["X1-d-02", "positive binder selects then; else poison is lazy"],
  ["X1-d-03", "negative binder selects else; then poison is lazy"],
  ["X2-d-02", "left choice selected; right poison is lazy"],
  ["X2-d-03", "right choice selected; left poison is lazy"]
] as const;

const selected = process.env.ISSUE1417_IDS?.split(",");
const replayPath = process.env.ISSUE1417_PATH;
for (const id of selected ?? []) {
  if (!cases.some(([caseId]) => caseId === id)) {
    throw new Error(`unknown active Stage-2 replay ID: ${id}; see test/fixtures/issue1417/README.md for historical replay`);
  }
}
if (replayPath && selected?.length !== 1) throw new Error("native shrink replay requires exactly one ISSUE1417_IDS ID");

describe("Issue #1417 control-flow metamorphic regression", () => {
  let rust: RustEvaluationProcess;
  let child: ChildProcessWithoutNullStreams | undefined;
  let closed: Promise<void> | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  let disposing = false;
  let closeError: Error | undefined;
  let resourceError: Error | undefined;
  let pairs = 0;
  let passed = 0;
  const counts = { compiler: 0, reference: 0, production: 0 };
  const started = Date.now();
  // Count actual source submissions, not this fixed empty-document setup.
  const initial = regenerateCanonicalFromModel(emptyDocument(), 1);
  beforeAll(() => {
    const binaryPath = inject("rustStdioParityBinaryPath" as never) as unknown;
    if (typeof binaryPath !== "string" || !binaryPath) {
      throw new Error("Vitest did not provide a prebuilt Rust evaluation binary path");
    }
    rust = new RustEvaluationProcess(binaryPath, {
      spawnProcess: ((...args: Parameters<typeof spawn>) => {
        child = spawn(...args) as ChildProcessWithoutNullStreams;
        // Install completion/error listeners BEFORE any request or teardown.
        closed = new Promise(resolve => {
          child!.once("close", (code, signal) => {
            if (!disposing) closeError = new Error(`unexpected Rust close ${code}/${signal}`);
            resolve();
          });
          child!.once("error", error => { closeError = error; });
        });
        child.stdin.on("error", (error: NodeJS.ErrnoException) => {
          if (!disposing || !["EPIPE", "ERR_STREAM_DESTROYED"].includes(error.code ?? "")) closeError = error;
        });
        return child;
      }) as typeof spawn
    });
    // Bound the child lifetime independently of request counts.
    watchdog = setTimeout(() => { resourceError = new Error("Stage-2 Rust process lifetime exceeded 10 minutes"); rust.dispose(); }, 600_000);
  }, 130_000);
  afterAll(async () => {
    clearTimeout(watchdog);
    disposing = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopped = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { child?.kill("SIGKILL"); reject(new Error("Rust teardown exceeded 5 seconds")); }, 5_000);
    });
    try {
      rust?.dispose();
      if (closed) await Promise.race([closed, stopped]);
    } finally {
      clearTimeout(timer);
      console.info(`Stage-2 metrics ${JSON.stringify({ counts, elapsedMs: Date.now() - started, pairs, passed })}`);
    }
    if (closeError) throw closeError;
    if (resourceError) throw resourceError;
  }, 10_000);

  const prepareSource = (source: string) => {
    // Infrastructure failures stop new requests, including native shrinking.
    if (resourceError || closeError) throw resourceError ?? closeError;
    counts.compiler++;
    const compiled = compileCanonicalText(initial, source);
    expect(compiled.diagnostics, source).toEqual([]);
    expect(compiled.status, source).toBe("valid");
    const fixture = { compiled, elements: compiled.doc.document.elements, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex };
    const options = optionsFor(fixture);
    const prepared = prepareRustEvaluation(fixture.elements, options);
    expect(prepared.rustEligible).toBe(true);
    return { fixture, options, prepared };
  };

  const requestProduction = async (input: EvaluateDocumentInput): Promise<EvaluationPayload> => {
    counts.production++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      rust.request(input),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { resourceError = new Error("persistent Rust request timeout"); rust.dispose(); reject(resourceError); }, 10_000); })
    ]).catch(error => { resourceError = error; throw error; }).finally(() => clearTimeout(timer)) as Promise<EvaluationPayload>;
  };

  const evaluate = async (program: Program, errorBinding?: string) => {
    const { fixture, options, prepared } = prepareSource(program.source);
    const { compiled } = fixture;
    const identities = checkCompiler(program, compiled, prepared.input);
    const checkDiagnostics = (payload: EvaluationPayload) => {
      const diagnostics = runtimeDiagnosticsFor(fixture, payload);
      if (!errorBinding) expect(diagnostics).toEqual([]);
      else {
        const bindingId = identities.identities.get(errorBinding)!;
        const binding = compiled.doc.bindingAnalysis!.catalog.bindingsById.get(bindingId)!;
        expect(diagnostics).toContainEqual(expect.objectContaining({
          code: "evaluation-divide-by-zero", bindingId,
          line: compiled.doc.statements[binding.statementIndex].line,
          navigationTarget: { kind: "binding", bindingId }
        }));
        expect(diagnostics.every(d => d.code === "evaluation-divide-by-zero")).toBe(true);
      }
    };
    counts.reference++;
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    if (errorBinding) checkError(program, identities, reference, errorBinding);
    else checkValues(program, identities, reference);
    checkDiagnostics(reference);
    const production = await requestProduction(prepared.input);
    checkDiagnostics(production);
    if (errorBinding) { checkError(program, identities, production, errorBinding); return []; }
    return checkValues(program, identities, production);
  };

  it("anchors simultaneous snapshots to independently hand-calculated transitions", async () => {
    const program = emit({
      roots: [{ name: "p", type: "number", expression: 3 }, { name: "q", type: "number", expression: 11 }, { name: "items", type: "number[]", expression: { kind: "array", members: [2, 5] } }],
      loop: { binder: "tick", source: { collection: "items" }, carries: [
        { name: "total", initial: ref("p"), next: { op: "+", left: ref("otherTotal"), right: ref("tick") } },
        { name: "otherTotal", initial: ref("q"), next: { op: "-", left: ref("total"), right: ref("tick") } }
      ], body: [{ name: "incomingTotal", type: "number", expression: ref("total") }, { name: "incomingOther", type: "number", expression: ref("otherTotal") }] },
      outputs: [{ name: "result", type: "number", expression: ref("total") }, { name: "otherResult", type: "number", expression: ref("otherTotal") }], observations: ["result", "otherResult"]
    });
    expect(oracle(program).trace.map(step => [[...step.incoming.values()], [...step.next.values()]])).toEqual([
      [[3n, 11n], [13n, 1n]], [[13n, 1n], [6n, 8n]]
    ]);
    expect(await evaluate(program)).toEqual([6, 8]);
  });

  it("accepts the minimal historical numeric array reductions", () => {
    for (const member of ["(1)", "-1"]) {
      const source = `nui 1\nconst items: number[] = [${member}]`;
      counts.compiler++;
      const compiled = compileCanonicalText(initial, source);
      expect(compiled.status, source).toBe("valid");
      expect(compiled.diagnostics, source).toEqual([]);
    }
  });

  it.each(["6, -13, 20, -27", "(6), (-13), (20), (-27)"])(
    "evaluates ordered chained maps over direct numeric members [%s] in both runtimes",
    async members => {
      // Hand-calculated from [6, -13, 20, -27], doubling then adding three.
      const observations = [
        ["items", [6, -13, 20, -27]],
        ["mapped", [12, -26, 40, -54]],
        ["chained", [15, -23, 43, -51]]
      ] as const;
      const source = [
        "nui 1",
        `const items: number[] = [${members}]`,
        "const mapped: number[] = for item in items { (item * 2) }",
        "const chained: number[] = for other in mapped { (other + 3) }",
        ...observations.flatMap(([name, values]) => [
          `const ${name}Length: number = ${name}.length`,
          ...values.map((_, index) => `const ${name}At${index}: number = ${name}[${index}]`)
        ])
      ].join("\n");
      const { fixture, options, prepared } = prepareSource(source);
      // The compiler can lower grouped/signed members to a map, not a
      // literal descriptor. Observe both paths by public scalar bindings.
      const bindings = fixture.compiled.doc.bindingAnalysis!.catalog.bindings;
      const check = (payload: EvaluationPayload, runtime: string) => {
        expect(runtimeDiagnosticsFor(fixture, payload), runtime).toEqual([]);
        const result = evaluationPayloadToResult(payload);
        expect(result.errors, runtime).toEqual([]);
        expect(payload.geometryValueErrors ?? [], runtime).toEqual([]);
        const read = (name: string, value: number) => {
          const matches = bindings.filter(binding => binding.name === name);
          expect(matches, `canonical output ${name}`).toHaveLength(1);
          expect(result.computedScalarBindings?.get(matches[0].id), `${runtime}: ${name}`).toEqual({
            status: "ok", type: { kind: "number" }, value: { kind: "number", value }
          });
        };
        for (const [name, values] of observations) {
          read(`${name}Length`, values.length);
          values.forEach((value, index) => read(`${name}At${index}`, value));
        }
      };
      counts.reference++;
      check(evaluateElementsReferencePayload(fixture.elements, options), "TypeScript");
      check(await requestProduction(prepared.input), "production Rust");
    }
  );

  it("evaluates literal, numeric-binding and typed-empty array controls", async () => {
    // Retain the ordinary literal/reference and typed-empty runtime controls.
    for (const value of [1, -1, undefined]) {
      const program = emit({
        roots: [...(value === -1 ? [{ name: "seed", type: "number", expression: -1 }] : []), {
          name: "items", type: "number[]", expression: { kind: "array", members: value === undefined ? [] : [value === -1 ? ref("seed") : value] }
        }],
        outputs: [{ name: "length", type: "number", expression: { kind: "length", source: "items" } }, ...(value === undefined ? [] : [{
          name: "result", type: "number", expression: { kind: "index" as const, source: "items", index: 0 }
        }])], observations: value === undefined ? ["length"] : ["length", "result"]
      });
      expect(await evaluate(program)).toEqual(value === undefined ? [0] : [1, value]);
    }
  });

  // One bounded pair per test; one persistent production child for the run.
  for (const [id, mechanism] of cases.filter(([id]) => !selected || selected.includes(id))) it(`${id}: ${mechanism}`, async () => {
    const slot = slotFor(id), seed = replaySeed(slot);
    pairs++;
    const result = await fc.check(fc.asyncProperty(configuration, async config => {
      const [original, transformed] = makePair(slot, config);
      expect(original.source).not.toBe(transformed.source);
      const a = oracle(original), b = oracle(transformed);
      expect(original.observations.map(name => a.values.get(name))).toEqual(transformed.observations.map(name => b.values.get(name)));
      expect(a.trace.map(step => [step.binder, [...step.incoming.values()], [...step.next.values()], step.branches])).toEqual(b.trace.map(step => [step.binder, [...step.incoming.values()], [...step.next.values()], step.branches]));
      if (original.loop) expect(a.trace).toHaveLength(iterationCount(slot));
      expect(await evaluate(original)).toEqual(await evaluate(transformed));
      if (["C", "X"].includes(slot.suite) && slot.operation === "d") {
        const control = selectedErrorControl(transformed, slot);
        let failure: ModelRuntimeError | undefined;
        try { oracle(control); } catch (error) { if (!(error instanceof ModelRuntimeError)) throw error; failure = error; }
        expect(failure, "selected contrast must fail independently before evaluation").toBeDefined();
        await evaluate(control, failure!.binding);
      }
    }), { seed, numRuns: 1, ...(replayPath ? { path: replayPath } : {}), interruptAfterTimeLimit: 25_000, markInterruptAsFailure: true });
    if (result.failed) throw new Error(`${id}: native fast-check replay seed=${seed} path=${result.counterexamplePath}; shrinks=${result.numShrinks}; model=${JSON.stringify(result.counterexample)}\n${String(result.errorInstance)}`, { cause: result.errorInstance });
    passed++;
  }, 30_000);
});

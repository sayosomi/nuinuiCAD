import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { emptyDocument } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import type { EvaluationPayload } from "../src/geometry/evaluationPayload";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { optionsFor } from "./evaluationParitySupport";
import { checkCompiler, checkValues } from "./fixtures/issue1415/assertions";
import { configuration, makePair, oracle, replaySeed, slotFor, type Program } from "./fixtures/issue1415/model";

// Keep historically replayable inputs distinguished by semantic path, not by
// a cross-product of shapes, transformations, and configurations.
const cases = [
  ["R1-a-00", "shallow forward-reference chain and declaration reorder"],
  ["R1-a-03", "deep chain with mixed operations and declaration reorder"],
  ["R2-a-00", "shallow shared-prerequisite diamond and declaration reorder"],
  ["R2-a-02", "extended fan-out/diamond and declaration reorder"],
  ["R1-b-01", "unused root binding"],
  ["R2-c-04", "rename the branch referenced by the diamond join"],
  ["R1-d-05", "chain with comments, whitespace, and delimited newlines"],
  ["R2-d-08", "diamond with comments, whitespace, and delimited newlines"],
  ["M1-a-01", "single-instance Module-local forward reference and reorder"],
  ["M2-a-03", "reordered inputs, asymmetric instances, locals, and outputs"],
  ["M1-b-03", "unused Module-local binding"],
  ["M1-c-06", "single-instance rename and export reference rewrite"],
  ["M2-c-08", "rename one instance without retargeting its sibling"],
  ["M1-d-02", "single-instance caller-input alias"],
  ["M2-d-04", "separate caller-input aliases for asymmetric instances"],
  ["M2-d-07", "separate exported-value aliases for asymmetric instances"]
] as const;

const selected = process.env.ISSUE1415_IDS?.split(",");
const replayPath = process.env.ISSUE1415_PATH;
for (const id of selected ?? []) {
  if (!cases.some(([caseId]) => caseId === id)) {
    throw new Error(`unknown active Stage-1 replay ID: ${id}; see test/fixtures/issue1415/README.md for historical replay`);
  }
}
if (replayPath && selected?.length !== 1) throw new Error("native shrink replay requires exactly one ISSUE1415_IDS ID");

describe("Issue #1415 scalar metamorphic regression", () => {
  let rust: RustEvaluationProcess;
  let child: ChildProcessWithoutNullStreams | undefined;
  let closed: Promise<void> | undefined;
  let watchdog: ReturnType<typeof setTimeout>;
  let disposing = false;
  let closeError: Error | undefined;
  let resourceError: Error | undefined;
  const dispositions: { id: string; status: string; seed: number; path?: string | null; shrinks?: number }[] = [];
  const counts = { compiler: 0, reference: 0, production: 0 };
  const started = Date.now();
  // Count actual source submissions, not this fixed empty-document setup.
  const initial = regenerateCanonicalFromModel(emptyDocument(), 1, true);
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
    watchdog = setTimeout(() => { resourceError = new Error("Stage-1 Rust process lifetime exceeded 10 minutes"); rust.dispose(); }, 600_000);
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
      console.info(`Stage-1 metrics ${JSON.stringify({ counts, elapsedMs: Date.now() - started, pairs: dispositions.length, passed: dispositions.filter(d => d.status === "PASS").length })}`);
    }
    if (closeError) throw closeError;
    if (resourceError) throw resourceError;
  }, 10_000);

  const evaluate = async (program: Program) => {
    // Infrastructure failures stop new requests, including native shrinking.
    if (resourceError || closeError) throw resourceError ?? closeError;
    counts.compiler++;
    // Model instances identify the only public member sites changed in the replay.
    // Keep the generator, seeded input, and independent identity map intact.
    const authored = program.module
      ? program.source.replace("  export const value: number = ", "  const value: number = ")
        .replace("\n}\n", "\n  export { value: value }\n}\n")
      : program.source;
    const source = (program.module?.instances ?? []).reduce(
      (text, instance) => text.replaceAll(instance.name + "::value", instance.name + ".value"), authored
    );
    const compiled = compileCanonicalText(initial, source);
    expect(compiled.diagnostics, source).toEqual([]);
    expect(compiled.status, source).toBe("valid");
    const fixture = { compiled, elements: compiled.doc.document.elements, evaluationLimitIndex: compiled.doc.document.evaluationLimitIndex };
    const options = optionsFor(fixture);
    const prepared = prepareRustEvaluation(fixture.elements, options);
    expect(prepared.rustEligible).toBe(true);
    const identities = checkCompiler(program, compiled, prepared.input);
    counts.reference++;
    const reference = evaluateElementsReferencePayload(fixture.elements, options);
    checkValues(program, identities, reference);
    counts.production++;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const production = await Promise.race([
      rust.request(prepared.input),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { resourceError = new Error("persistent Rust request timeout"); rust.dispose(); reject(resourceError); }, 10_000); })
    ]).finally(() => clearTimeout(timer)) as EvaluationPayload;
    return checkValues(program, identities, production);
  };

  it("accepts the historical bare-equals counterexample after #1535", async () => {
    // #1415 correctly rejected this source under the earlier language contract.
    // #1535 deliberately admits it; retain both historical passing controls.
    for (const source of ["nui 1\nconst result: number =\n  (1)", "nui 1\nconst result: number = (1)", "nui 1\nconst result: number = (\n  (1)\n)"]) {
      expect(await evaluate({ source, roots: [{ name: "result", expression: 1 }], observations: ["result"] })).toEqual([1]);
    }
  });

  // One bounded pair per test; one persistent production child for the run.
  for (const [id, mechanism] of cases.filter(([id]) => !selected || selected.includes(id))) it(`${id}: ${mechanism}`, async () => {
    const slot = slotFor(id), seed = replaySeed(slot);
    const result = await fc.check(fc.asyncProperty(configuration, async config => {
      const [original, transformed] = makePair(slot, config);
      expect(original.source).not.toBe(transformed.source);
      expect(original.observations.map(name => oracle(original).get(name))).toEqual(transformed.observations.map(name => oracle(transformed).get(name)));
      if (slot.suite === "M" && slot.shape === 2) expect(oracle(original).get("result")).not.toBe(oracle(original).get("otherResult"));
      expect(await evaluate(original)).toEqual(await evaluate(transformed));
    }), { seed, numRuns: 1, ...(replayPath ? { path: replayPath } : {}), interruptAfterTimeLimit: 25_000, markInterruptAsFailure: true });
    dispositions.push({ id, status: result.failed ? "unresolved" : "PASS", seed, ...(result.failed ? { path: result.counterexamplePath, shrinks: result.numShrinks } : {}) });
    if (result.failed) throw new Error(`${id}: native fast-check replay seed=${seed} path=${result.counterexamplePath}; shrinks=${result.numShrinks}; model=${JSON.stringify(result.counterexample)}\n${String(result.errorInstance)}`, { cause: result.errorInstance });
  }, 30_000);
});

// @vitest-environment node
import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, inject, it } from "vitest";
import { compileCanonicalText, compileFreshCanonicalText, type TextCompileResult } from "@nuinuicad/nui-language/document";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { assertCompiled, assertResult, hash, manifest, runtimeOwners, sourceFor } from "./issue1515PatternSupport";
import assert from "node:assert/strict";

let rust: RustEvaluationProcess;
let closed: Promise<void> | undefined;
let spawns = 0;
let binaryEvidence: { path: string; sha256: string } | undefined;
const observations: unknown[] = [];
const record = (observation: unknown) => {
  if (process.env.ISSUE1515_RECORD) observations.push(observation);
};
// All sealed revisions still verify incremental/fresh compilation. Keep
// end-to-end evaluation at all three shared-width scales (P), all distinct
// edit routes on S, and fatal/last-good recovery also at largest scale (L-R).
const runtimeUnits = new Set(["S-P", "M-P", "L-P", "S-M", "S-C", "S-R", "L-R", "R1", "X1"]);
async function bounded<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => { rust?.dispose(); reject(new Error("#1515 request/close exceeded 15s")); }, 15000);
    })]);
  } finally { clearTimeout(timer); }
}
beforeAll(() => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  assert.ok(typeof binary === "string" && isAbsolute(binary), "Expected an absolute prebuilt Rust evaluation binary path");
  binaryEvidence = { path: binary, sha256: hash(readFileSync(binary)) };
  rust = new RustEvaluationProcess(binary, { spawnProcess: ((...args: Parameters<typeof spawn>) => {
    const child = spawn(...args);
    spawns++;
    closed = new Promise<void>(resolve => { child.once("close", () => resolve()); child.once("error", () => resolve()); });
    return child;
  }) as typeof spawn });
}, 125000);
afterAll(async () => {
  rust?.dispose();
  if (closed) await bounded(closed);
  if (process.env.ISSUE1515_RECORD) writeFileSync(process.env.ISSUE1515_RECORD, JSON.stringify({ spawns, binaryEvidence, observations }, null, 2) + "\n");
  assert.equal(spawns, 1);
});
describe("#1515 frozen pattern source revisions × persistent production Rust", () => {
  it.each(manifest.units)("$id incremental/fresh and selected independent evaluation", async unit => {
    let current: TextCompileResult | undefined;
    for (const cp of unit.checkpoints) {
      const previous = current;
      const source = sourceFor(cp, true);
      current = previous ? compileCanonicalText(previous, source) : compileFreshCanonicalText(source, true);
      const fresh = compileFreshCanonicalText(source, true);
      assertCompiled(current, fresh, cp, unit, previous, true);
      if (cp.invalid) {
        record({ unit: unit.id, file: cp.file, status: "EXPECTED_FATAL_LAST_GOOD_DISTINCT", diagnostics: current.diagnostics });
        continue;
      }
      if (!runtimeUnits.has(unit.id)) {
        record({ unit: unit.id, file: cp.file, disposition: "COMPILE_ONLY" });
        continue;
      }
      for (const [mode, c] of [["incremental", current], ["fresh", fresh]] as const) {
        const options = buildEvaluationOptions({ compiledDocument: c.doc, evaluationLimitIndex: undefined });
        const prepared = prepareRustEvaluation(c.doc.document.elements, options);
        assert.equal(prepared.rustEligible, true);
        const payload = await bounded(rust.request(prepared.input)) as EvaluationPayload;
        // Preserve the actual production evidence before an oracle can throw.
        if (process.env.ISSUE1515_RECORD) record({ unit: unit.id, file: cp.file, mode, sourceSha256: hash(c.sourceText), archivedSourceSha256: cp.sha256,
          sourceRevision: c.currentCompiled.spans.sourceMap.sourceRevision,
          compiledSourceRevision: c.doc.statementMap.sourceRevision,
          owners: [...runtimeOwners(c)], inputSha256: hash(JSON.stringify(prepared.input)), payloadSha256: hash(JSON.stringify(payload)) });
        const evidence = assertResult(c, evaluationPayloadToResult(payload), cp, unit);
        assertResult(c, evaluationPayloadToResult(evaluateElementsReferencePayload(c.doc.document.elements, options)), cp, unit);
        record({ unit: unit.id, file: cp.file, mode, disposition: "PASS", ...evidence });
      }
    }
  }, 120000);
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { compileModule, moduleFixture, type ModuleShape } from "./issue1493ModuleSupport";

let rust: RustEvaluationProcess;
let closed: Promise<void> | undefined;
const requireRustStdioSnapshotPath = (): string => {
  let value: unknown;
  try {
    value = inject("rustStdioParityBinaryPath" as never) as unknown;
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath injection is missing", { cause: error });
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("rustStdioParityBinaryPath must be a non-empty executable file path");
  }
  if (!isAbsolute(value)) {
    throw new Error("rustStdioParityBinaryPath must be an absolute executable file path");
  }
  let stats: ReturnType<typeof statSync>;
  try {
    stats = statSync(value);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath does not point to an executable file", { cause: error });
  }
  if (!stats.isFile() || (stats.mode & 0o111) === 0) {
    throw new Error("rustStdioParityBinaryPath must point to an executable file");
  }
  try {
    accessSync(value, constants.X_OK);
  } catch (error) {
    throw new Error("rustStdioParityBinaryPath must be executable", { cause: error });
  }
  return value;
};
beforeAll(() => {
  const binaryPath = requireRustStdioSnapshotPath();
  rust = new RustEvaluationProcess(binaryPath, {
    spawnProcess: ((...args: Parameters<typeof spawn>) => {
      const child = spawn(...args);
      closed = new Promise<void>((resolve) => { child.once("close", () => resolve()); });
      return child;
    }) as typeof spawn
  });
}, 120_000);
afterAll(async () => { rust?.dispose(); await closed; });

// Keep the semantic shapes at the real TS/Rust boundary. The independent
// materialization/work suite still runs the full 64/128/256/512 matrix.
const evaluationCases = [
  { shape: "M1", count: 2 }, // Separate flat instances with the same local name.
  { shape: "M2", count: 2 }, // Container exclusion and line endpoints within each group.
  { shape: "M3", count: 4 }, // Two outer calls, each with its own nested snapshot.
  { shape: "M-control", count: 2 } // Drawables without Module materialization.
] as const satisfies readonly { shape: ModuleShape; count: number }[];

describe("#1493 authored module geometry in TS and persistent production Rust", () => {
  for (const c of evaluationCases) it(`${c.shape}-${c.count}`, async () => {
    const f = moduleFixture(c.shape, c.count);
    const doc = compileModule(f);
    const options = buildEvaluationOptions({ compiledDocument: doc, evaluationLimitIndex: undefined });
    const prepared = prepareRustEvaluation(doc.document.elements, options);
    assert.equal(prepared.rustEligible, true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const payload = await Promise.race([
        rust.request(prepared.input) as Promise<EvaluationPayload>,
        new Promise<never>((_, reject) => { timer = setTimeout(() => { rust.dispose(); reject(new Error("#1493 Rust request exceeded 15 seconds")); }, 15_000); })
      ]);
      const reference = evaluateElementsReferencePayload(doc.document.elements, options);
      for (const p of [reference, payload]) {
        const result = evaluationPayloadToResult(p);
        assert.deepEqual(result.errors, []);
        assert.deepEqual(result.geometryValueErrors ?? [], []);
        for (const entry of f.entries.filter(e => e.geometry)) {
          const actual = result.computedGeometry.get(entry.id);
          assert.ok(actual, entry.id);
          // Production points/lines may carry additional derived metadata.
          expect(actual).toMatchObject(entry.geometry!);
        }
        for (const snapshot of f.snapshots) {
          const actual = result.instanceBaseGeometry?.get(snapshot.instanceId);
          assert.ok(actual, snapshot.instanceId);
          assert.deepEqual(actual, snapshot.descendantIds.map(id => result.computedGeometry.get(id)));
        }
      }
    } finally { clearTimeout(timer); }
  }, 120_000);
});

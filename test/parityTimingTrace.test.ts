import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { createParityTimingTrace, measureParity, parityTraceChildBytes, summarizeParityTimingTrace } from "./parityTimingTrace";

const directories: string[] = [];
const temporaryTraceDirectory = () => {
  const directory = mkdtempSync(join(tmpdir(), "parity-timing-test-"));
  directories.push(directory);
  return directory;
};
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const enableTrace = (directory: string) => ({ NUINUICAD_PARITY_TRACE_DIR: directory, VITE_RUN_RUST_PARITY: "1" });

it("leaves TS-only and unrelated helper execution unchanged, without creating a trace", () => {
  const directory = temporaryTraceDirectory();
  expect(createParityTimingTrace({ NUINUICAD_PARITY_TRACE_DIR: directory })).toBeUndefined();
  expect(createParityTimingTrace({ VITE_RUN_RUST_PARITY: "1" })).toBeUndefined();
  expect(createParityTimingTrace(enableTrace("relative"))).toBeUndefined();
  const result = { stable: true };
  expect(measureParity(undefined, "compile", () => result)).toBe(result);
  expect(readdirSync(directory)).toEqual([]);
});

it("preserves a known thrown operation, scopes records and reserves one sidecar per input", async () => {
  const directory = temporaryTraceDirectory();
  const trace = createParityTimingTrace(enableTrace(directory))!;
  const original = new Error("private-op-error");
  const outside = trace.input();
  expect(outside).toBeUndefined();
  let childId: string | undefined;
  await expect(trace.runCase("fixture0", "curveSide distance cases", async () => {
    const input = trace.input({ distance: -1, channels: "drawable+pure" })!;
    childId = input.childEnv()?.NUINUICAD_PARITY_CHILD_TRACE_ID;
    expect(input.childEnv()).toBeUndefined();
    input.measure("evaluate", () => { throw original; });
  })).rejects.toBe(original);
  trace.finish();
  expect(childId).toMatch(/^child-[0-9]+-1$/);
  const parent = readdirSync(directory).find(f => f.startsWith("extract-parent-"))!;
  const text = readFileSync(join(directory, parent), "utf8");
  expect(text).not.toContain(original.message);
  expect(text.trim().split("\n").map(line => JSON.parse(line))).toEqual(expect.arrayContaining([
    expect.objectContaining({ caseName: "curveSide distance cases", testOrdinal: 1, state: "start", phase: "case" }),
    expect.objectContaining({ inputOrdinal: 1, distance: -1, channels: "drawable+pure", phase: "evaluate", state: "throw" }),
    expect.objectContaining({ phase: "child-sidecar", state: "reserved", detail: { childId } }),
    expect.objectContaining({ phase: "case", state: "throw", testOrdinal: 1 })
  ]));
  expect(summarizeParityTimingTrace(directory)).toMatchObject({
    status: "incomplete", reasons: expect.arrayContaining(["missing-child-result", "missing-attempt-metadata"]),
    failedCases: 1, reservedChildren: 1, joinedChildren: 0
  });
});

it("joins only the exact reserved child, distinguishes complete failure, and rejects a partial trace", async () => {
  const directory = temporaryTraceDirectory();
  const sha = "1".repeat(40);
  writeFileSync(join(directory, "metadata.json"), JSON.stringify({
    version: 1, checkout: sha, tree: sha, sourceHead: sha, run: "2", attempt: "1"
  }));
  const trace = createParityTimingTrace(enableTrace(directory))!;
  let childId: string | undefined;
  await trace.runCase("fixture1", "near tolerance", async () => {
    const input = trace.input({ distance: 0 })!;
    childId = input.childEnv()?.NUINUICAD_PARITY_CHILD_TRACE_ID;
    input.event("input", "end");
  });
  trace.finish();
  const file = join(directory, `extract-${childId}.jsonl`);
  const line = (id: string, phase: string, state: string, us: number) => JSON.stringify({
    version: 1, clock: "rust-monotonic-us", childId: id, pid: 42, phase, state, us
  }) + "\n";
  writeFileSync(file, line(childId!, "process", "start", 1) + line(childId!, "process", "throw", 2));
  expect(summarizeParityTimingTrace(directory)).toMatchObject({
    status: "complete", reasons: [], reservedChildren: 1, joinedChildren: 1, failedChildren: 1
  });
  writeFileSync(file, line(childId!, "process", "start", 1) + line("child-42-2", "process", "end", 2));
  expect(summarizeParityTimingTrace(directory)).toMatchObject({
    status: "incomplete", reasons: expect.arrayContaining(["unfinished-child", "missing-child-result"])
  });
  writeFileSync(file, line(childId!, "process", "start", 1));
  expect(summarizeParityTimingTrace(directory).reasons).toContain("unfinished-child");
  writeFileSync(file, "x".repeat(parityTraceChildBytes + 1));
  expect(summarizeParityTimingTrace(directory).reasons).toContain("invalid-child-trace");
});

it("does not overwrite a prior collector or issue more than its bounded trace reservations", async () => {
  const directory = temporaryTraceDirectory();
  const trace = createParityTimingTrace(enableTrace(directory))!;
  expect(createParityTimingTrace(enableTrace(directory))).toBeUndefined();
  await trace.runCase("bounded", "bounded", async () => {
    for (let index = 0; index < 128; index++) expect(trace.input()?.childEnv()).toBeDefined();
    expect(trace.input()?.childEnv()).toBeUndefined();
  });
  trace.finish();
  expect(summarizeParityTimingTrace(directory)).toMatchObject({
    status: "incomplete", reservedChildren: 128, reasons: expect.arrayContaining(["collector-reported-incomplete"])
  });
  expect(readdirSync(directory).filter(name => name.startsWith("extract-parent-"))).toHaveLength(1);
});

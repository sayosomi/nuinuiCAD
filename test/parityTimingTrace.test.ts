import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, URL as NodeURL } from "node:url";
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

it("reads actual Vitest case outcomes without replacing the failing runner or JUnit verdict", () => {
  const directory = temporaryTraceDirectory();
  const require = createRequire(import.meta.url);
  const vitest = dirname(require.resolve("vitest/package.json"));
  symlinkSync(dirname(vitest), join(directory, "node_modules"), "junction");
  const reporterPath = join(directory, "parity.xml");
  const probe = join(directory, "probe.test.ts");
  const traceModule = fileURLToPath(new NodeURL("./parityTimingTrace.ts", import.meta.url));
  writeFileSync(probe, [
    'import { afterAll, aroundEach, expect, it } from "vitest";',
    'import { createParityTimingTrace } from ' + JSON.stringify(traceModule) + ';',
    'const trace = createParityTimingTrace()!;',
    'aroundEach((runTest, { task }) => trace.runCase(task.id, task.name, runTest, task));',
    'afterAll(trace.finish);',
    'it("passing control", () => expect(2).toBe(2));',
    'it("failing assertion", () => expect(2).toBe(3));',
    'it("runner timeout", async ({ signal }) => {',
    '  await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));',
    '}, 100);'
  ].join("\n"));
  const result = spawnSync(process.execPath, [
    join(vitest, "vitest.mjs"), "run", "probe.test.ts", "--reporter=junit", "--outputFile", reporterPath
  ], {
    cwd: directory,
    env: { ...process.env, ...enableTrace(directory) },
    encoding: "utf8",
    timeout: 30_000
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(1);
  const report = readFileSync(reporterPath, "utf8");
  expect(report).toMatch(/tests="3" failures="2"/);
  expect(report).toContain('type="AssertionError"');
  expect(report).toContain("Test timed out");
  const parent = readdirSync(directory).find(f => f.startsWith("extract-parent-"))!;
  const outcomes = readFileSync(join(directory, parent), "utf8").trim().split("\n")
    .map(line => JSON.parse(line)).filter(row => row.phase === "case" && row.state !== "start")
    .map(({ caseName, state }) => [caseName, state]);
  expect(outcomes).toEqual([["passing control", "end"], ["failing assertion", "throw"], ["runner timeout", "throw"]]);
  expect(summarizeParityTimingTrace(directory, { cases: 3, inputs: 0, junitPath: reporterPath }))
    .toMatchObject({ startedCases: 3, endedCases: 3, failedCases: 2, junit: "present" });
}, 40_000);

it("requires the expected inputs, ordered phases, and exact child join before calling evidence complete", async () => {
  const directory = temporaryTraceDirectory();
  const sha = "1".repeat(40);
  writeFileSync(join(directory, "metadata.json"), JSON.stringify({
    version: 1, checkout: sha, tree: sha, sourceHead: sha, run: "2", attempt: "1"
  }));
  const trace = createParityTimingTrace(enableTrace(directory))!;
  let childId: string | undefined;
  await trace.runCase("fixture1", "near tolerance", async () => {
    const input = trace.input({ distance: 0 })!;
    for (const phase of ["compile", "options", "compile-diagnostics-assert", "ts-reference-eval", "binary-validate", "rust-input", "json-serialize"]) {
      input.measure(phase, () => 1);
    }
    childId = input.childEnv()?.NUINUICAD_PARITY_CHILD_TRACE_ID;
    for (const phase of ["one-shot-exec", "json-parse", "normalize", "strict-parity-assert", "rust-result-materialize", "ts-result-materialize"]) {
      input.measure(phase, () => 1);
    }
    input.event("fixture-channels", "observed");
    input.event("input", "end");
    input.measure("independent-assertions", () => 1);
  });
  trace.finish();
  const file = join(directory, `extract-${childId}.jsonl`);
  const line = (id: string, phase: string, state: string, us: number) => JSON.stringify({
    version: 1, clock: "rust-monotonic-us", childId: id, pid: 42, phase, state, us
  }) + "\n";
  const events = [
    ["process", "start"], ["read", "start"], ["read", "end"], ["deserialize", "start"], ["deserialize", "end"],
    ["evaluate", "start"], ["evaluate", "end"], ["serialize", "start"], ["serialize", "end"],
    ["stdout", "start"], ["stdout", "end"], ["process", "end"]
  ] as const;
  const full = events.map(([phase, state], index) => line(childId!, phase, state, index)).join("");
  const one = { cases: 1, inputs: 1 };
  writeFileSync(file, full);
  expect(summarizeParityTimingTrace(directory, one)).toMatchObject({
    status: "complete", reasons: [], reservedChildren: 1, joinedChildren: 1, failedChildren: 0
  });
  expect(summarizeParityTimingTrace(directory).reasons).toContain("unfinished-parent");
  expect(summarizeParityTimingTrace(directory, { cases: 1, inputs: 2 }).reasons).toContain("incomplete-input-phases");
  expect(summarizeParityTimingTrace(directory, { ...one, junitPath: join(directory, "missing.xml") }).reasons)
    .toContain("missing-junit");

  const parent = join(directory, readdirSync(directory).find(name => name.startsWith("extract-parent-"))!);
  const parentRows = readFileSync(parent, "utf8");
  writeFileSync(parent, parentRows.split("\n").filter(row => !row.includes('"phase":"json-parse"')).join("\n"));
  expect(summarizeParityTimingTrace(directory, one).reasons).toContain("incomplete-input-phases");
  writeFileSync(parent, parentRows);
  writeFileSync(file, events.filter(([phase]) => phase !== "evaluate")
    .map(([phase, state], index) => line(childId!, phase, state, index)).join(""));
  expect(summarizeParityTimingTrace(directory, one).reasons).toContain("unfinished-child");
  writeFileSync(file, events.slice(0, 6).map(([phase, state], index) => line(childId!, phase, state, index)).join(""));
  expect(summarizeParityTimingTrace(directory, one).reasons).toContain("unfinished-child");
  const thrown = events.slice(0, 4).map(([phase, state], index) => line(childId!, phase, state, index)).join("") +
    line(childId!, "deserialize", "throw", 4) + line(childId!, "process", "throw", 5);
  writeFileSync(file, thrown);
  writeFileSync(parent, parentRows.replace('"phase":"one-shot-exec","state":"end"', '"phase":"one-shot-exec","state":"throw"'));
  const aborted = summarizeParityTimingTrace(directory, one);
  expect(aborted).toMatchObject({ status: "incomplete", joinedChildren: 1, failedChildren: 1 });
  expect(aborted.reasons).not.toContain("unfinished-child");
  expect(aborted.reasons).not.toContain("child-outcome-mismatch");
  writeFileSync(parent, parentRows);
  writeFileSync(file, full.replace(childId!, "child-42-2"));
  expect(summarizeParityTimingTrace(directory, one).reasons).toContain("unfinished-child");
  writeFileSync(file, "x".repeat(parityTraceChildBytes + 1));
  expect(summarizeParityTimingTrace(directory, one).reasons).toContain("invalid-child-trace");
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

import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, closeSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const parentAllowance = 1024 * 1024;
const childCount = 128;
export const parityTraceChildBytes = 4096;
const incompleteReserve = 4096;
const traceMarker = "extract-timing.incomplete";
const workerNumber = (raw: string | undefined) => /^(?:0|[1-9][0-9]{0,7})$/.test(raw ?? "") ? raw : "unknown";
const monotonic = () => Number(process.hrtime.bigint() / 1_000n);
type Detail = Readonly<Record<string, boolean | null | number | string>>;

export type ParityTimingSpan = {
  event(phase: string, state: string, detail?: Detail): void;
  measure<T>(phase: string, run: () => T): T;
  childEnv(): NodeJS.ProcessEnv | undefined;
};

export const measureParity = <T>(trace: ParityTimingSpan | undefined, phase: string, run: () => T): T =>
  trace ? trace.measure(phase, run) : run();

const safeMarker = (directory: string, reason: "ownership" | "limit" | "write") => {
  try {
    const fd = openSync(join(directory, traceMarker), "wx", 0o600);
    try { appendFileSync(fd, `{"version":1,"status":"incomplete","reason":"${reason}"}\n`, "utf8"); }
    finally { closeSync(fd); }
  } catch { /* The collector uses missing evidence as unknown, never PASS. */ }
};

const attempt = (directory: string) => {
  // This one selected suite owns its attempt directory. A second process must
  // not spend another aggregate allowance or overwrite an earlier prefix.
  try { closeSync(openSync(join(directory, "extract-timing.lock"), "wx", 0o600)); }
  catch { safeMarker(directory, "ownership"); return undefined; }
  const worker = workerNumber(process.env.VITEST_WORKER_ID);
  const parentPath = join(directory, `extract-parent-${process.pid}-${worker}.jsonl`);
  try { closeSync(openSync(parentPath, "wx", 0o600)); }
  catch { safeMarker(directory, "write"); return undefined; }
  let bytes = 0, children = 0, cases = 0, stopped = false;
  const record = (fields: object) => {
    if (stopped) return;
    try {
      const line = JSON.stringify({ version: 1, clock: "node-monotonic-us", us: monotonic(),
        pid: process.pid, worker, ...fields }) + "\n";
      const length = Buffer.byteLength(line);
      if (length > incompleteReserve || bytes + length > parentAllowance - incompleteReserve) {
        stopped = true; safeMarker(directory, "limit"); return;
      }
      appendFileSync(parentPath, line, "utf8");
      bytes += length;
    } catch { stopped = true; safeMarker(directory, "write"); }
  };
  record({ phase: "collector", state: "start" });
  const storage = new AsyncLocalStorage<ReturnType<typeof newCase>>();
  function newCase(testId: string, caseName: string) {
    const testOrdinal = ++cases;
    // Vitest names in this suite are fixed case labels, never source strings.
    const labels = { testId: testId.slice(0, 96), caseName: caseName.slice(0, 256), testOrdinal };
    let inputs = 0;
    const event = (phase: string, state: string, detail?: Detail, extra?: object) =>
      record({ ...labels, ...extra, phase, state, detail });
    return {
      event,
      input(detail?: Detail): ParityTimingSpan {
        const inputOrdinal = ++inputs;
        const fixtureKey = `${testOrdinal}:${inputOrdinal}`;
        const scope = {
          inputOrdinal, drawableFixtureId: `${fixtureKey}:drawable`, pureFixtureId: `${fixtureKey}:pure`, ...detail
        };
        let childIssued = false;
        const emit = (phase: string, state: string, extra?: Detail) => event(phase, state, extra, scope);
        emit("input", "start");
        return {
          event: emit,
          measure: <T>(phase: string, run: () => T): T => {
            emit(phase, "start");
            try { const result = run(); emit(phase, "end"); return result; }
            catch (error) { emit(phase, "throw"); throw error; }
          },
          childEnv() {
            if (childIssued || stopped) return undefined;
            if (children >= childCount) { safeMarker(directory, "limit"); return undefined; }
            childIssued = true;
            const childId = `child-${process.pid}-${++children}`;
            emit("child-sidecar", "reserved", { childId });
            return {
              ...process.env, NUINUICAD_PARITY_CHILD_TRACE_DIR: directory,
              NUINUICAD_PARITY_CHILD_TRACE_ID: childId
            };
          }
        };
      }
    };
  }
  return {
    finish: () => record({ phase: "collector", state: "end" }),
    async runCase(testId: string, caseName: string, run: () => Promise<void>,
      runnerTask?: { readonly result?: { readonly state?: string } }) {
      const state = newCase(testId, caseName);
      const startCpu = process.cpuUsage();
      return storage.run(state, async () => {
        state.event("case", "start");
        try {
          await run();
          // Vitest's aroundEach continuation resolves even after a failed assertion.
          // The worker's outcome is diagnostic evidence; JUnit remains authoritative.
          const outcome = runnerTask?.result?.state;
          if (!runnerTask || outcome === "pass") state.event("case", "end");
          else if (outcome === "fail") state.event("case", "throw");
          // A missing, skipped or nonterminal outcome leaves the case incomplete.
        }
        catch (error) { state.event("case", "throw"); throw error; }
        finally {
          const cpu = process.cpuUsage(startCpu);
          state.event("process-cpu", "measured", { userUs: cpu.user, systemUs: cpu.system });
        }
      });
    },
    input: (detail?: Detail) => storage.getStore()?.input(detail)
  };
};

export const createParityTimingTrace = (env: NodeJS.ProcessEnv = process.env) => {
  const directory = env.NUINUICAD_PARITY_TRACE_DIR;
  if (env.VITE_RUN_RUST_PARITY !== "1" || !directory || !isAbsolute(directory)) return undefined;
  try { return attempt(realpathSync(directory)); }
  catch { safeMarker(directory, "write"); return undefined; }
};

const parentFile = /^extract-parent-[0-9]+-(?:[0-9]+|unknown)\.jsonl$/;
const childFile = /^extract-(child-[0-9]{1,10}-[0-9]{1,10})\.jsonl$/;
const childIdentity = /^child-[0-9]{1,10}-[0-9]{1,10}$/;
type Row = { phase: string; state: string; us: number; caseName?: string;
  testId?: string; testOrdinal?: number; inputOrdinal?: number; drawableFixtureId?: string; pureFixtureId?: string;
  childId?: string; distance?: number; detail?: { childId?: string } };
type TraceCoverage = { cases?: number; inputs?: number; junitPath?: string };
const readTrace = (file: string, cap: number) => {
  const stats = lstatSync(file);
  if (!stats.isFile() || stats.size > cap) throw new Error("unreadable bounded trace");
  const source = readFileSync(file, "utf8");
  if (!source.endsWith("\n")) throw new Error("partial record");
  let last = -1;
  return source.trimEnd().split("\n").map(line => {
    const row = JSON.parse(line) as Row & { version?: number; clock?: string };
    if (!row || row.version !== 1 || !Number.isSafeInteger(row.us) || row.us < last ||
        typeof row.phase !== "string" || typeof row.state !== "string") {
      throw new Error("unexpected trace record");
    }
    last = row.us;
    return row;
  });
};

// The production Parity command selects the whole extract suite, not a
// filtered sample. A subset is useful evidence but not full collection.
const normalExtractCoverage = { cases: 46, inputs: 64 };
const nativePhases = ["read", "deserialize", "evaluate", "serialize", "stdout"];

const childOutcome = (rows: Row[], id: string): "end" | "throw" | undefined => {
  const first = rows[0];
  if (rows.some(row => row.childId !== id) || first?.phase !== "process" || first.state !== "start") return;
  let cursor = 1;
  for (const phase of nativePhases) {
    if (rows[cursor]?.phase !== phase || rows[cursor]?.state !== "start") return;
    const terminal = rows[++cursor];
    if (terminal?.phase !== phase) return;
    cursor++;
    if (terminal.state === "throw") {
      return cursor + 1 === rows.length && rows[cursor]?.phase === "process" && rows[cursor]?.state === "throw" ? "throw" : undefined;
    }
    if (terminal.state !== "end") return;
  }
  return cursor + 1 === rows.length && rows[cursor]?.phase === "process" && rows[cursor]?.state === "end" ? "end" : undefined;
};

const hasOrderedInput = (rows: Row[]) => {
  const first = rows[0];
  const phases = ["compile", "options", "compile-diagnostics-assert", "ts-reference-eval", "binary-validate", "rust-input",
    "json-serialize", "one-shot-exec", "json-parse", "normalize", "strict-parity-assert", "rust-result-materialize",
    "ts-result-materialize"];
  if (!first || first.phase !== "input" || first.state !== "start" || !first.drawableFixtureId ||
      !first.pureFixtureId || first.pureFixtureId === first.drawableFixtureId ||
      rows.some(row => row.drawableFixtureId !== first.drawableFixtureId || row.pureFixtureId !== first.pureFixtureId)) return false;
  const ordered = phases.flatMap(phase => [`${phase}:start`, `${phase}:end`]);
  ordered.push("fixture-channels:observed", "input:end", "independent-assertions:start", "independent-assertions:end");
  let progress = 0;
  for (const row of rows) {
    if (`${row.phase}:${row.state}` === ordered[progress]) progress++;
  }
  const reservations = rows.map((row, index) => row.phase === "child-sidecar" && row.state === "reserved" ? index : -1)
    .filter(index => index >= 0);
  return progress === ordered.length && reservations.length === 1 &&
    reservations[0]! < rows.findIndex(row => row.phase === "one-shot-exec" && row.state === "start");
};

export const summarizeParityTimingTrace = (directory: string, coverage: TraceCoverage = {}) => {
  const expected = { cases: coverage.cases ?? normalExtractCoverage.cases, inputs: coverage.inputs ?? normalExtractCoverage.inputs };
  const reasons = new Set<string>();
  const children = new Set<string>();
  const joined = new Set<string>();
  const started = new Map<number, string>();
  const ended = new Set<number>();
  const suiteIds = new Set<string>();
  const inputs = new Map<string, Row[]>();
  const childInputs = new Map<string, string>();
  let failedCases = 0, failedChildren = 0;
  let junit = "not-requested";
  if (coverage.junitPath !== undefined) {
    try {
      const file = lstatSync(coverage.junitPath);
      if (!file.isFile() || !file.size) throw new Error("JUnit unavailable");
      junit = "present";
    } catch { reasons.add("missing-junit"); junit = "missing"; }
  }
  try {
    const entries = readdirSync(directory);
    if (entries.includes(traceMarker)) reasons.add("collector-reported-incomplete");
    if (!entries.includes("metadata.json")) reasons.add("missing-attempt-metadata");
    else {
      try {
        const path = join(directory, "metadata.json");
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > incompleteReserve) throw new Error("invalid metadata");
        const metadata = JSON.parse(readFileSync(path, "utf8"));
        if (metadata?.version !== 1 ||
            ![metadata.checkout, metadata.tree, metadata.sourceHead].every(value => typeof value === "string" && /^[0-9a-f]{40}$/.test(value)) ||
            ![metadata.run, metadata.attempt].every(value => typeof value === "string" && /^[1-9][0-9]*$/.test(value))) {
          reasons.add("invalid-attempt-metadata");
        }
      } catch { reasons.add("invalid-attempt-metadata"); }
    }
    const parentFiles = entries.filter(name => parentFile.test(name));
    let collectorStarted = false, collectorEnded = false;
    if (parentFiles.length !== 1) reasons.add("incorrect-parent-count");
    else {
      try {
        const rows = readTrace(join(directory, parentFiles[0]!), parentAllowance);
        collectorStarted = rows[0]?.phase === "collector" && rows[0].state === "start";
        collectorEnded = rows.at(-1)?.phase === "collector" && rows.at(-1)?.state === "end";
        for (const row of rows) {
          if (row.phase === "case" && typeof row.testOrdinal === "number") {
            const ordinal = row.testOrdinal;
            if (row.state === "start") {
              if (started.has(ordinal) || !row.caseName || !row.testId || suiteIds.has(row.testId)) reasons.add("invalid-case-identity");
              else { started.set(ordinal, row.caseName); suiteIds.add(row.testId); }
            }
            if (row.state === "end" || row.state === "throw") {
              if (ended.has(ordinal) || started.get(ordinal) !== row.caseName) reasons.add("invalid-case-identity");
              ended.add(ordinal);
            }
            if (row.state === "throw") failedCases++;
          }
          if (typeof row.inputOrdinal === "number" && typeof row.testOrdinal === "number") {
            if (!started.has(row.testOrdinal) || ended.has(row.testOrdinal)) reasons.add("invalid-input-scope");
            const key = `${row.testOrdinal}:${row.inputOrdinal}`;
            const items = inputs.get(key) ?? [];
            items.push(row);
            inputs.set(key, items);
          }
          if (row.phase === "child-sidecar" && row.state === "reserved") {
            const id = row.detail?.childId;
            if (!id || !childIdentity.test(id) || children.has(id) || children.size === childCount) {
              reasons.add("invalid-child-reservation");
            } else {
              children.add(id);
              childInputs.set(id, `${row.testOrdinal}:${row.inputOrdinal}`);
            }
          }
        }
      } catch { reasons.add("invalid-parent-trace"); }
    }
    if (!collectorStarted || !collectorEnded || started.size !== expected.cases || ended.size !== expected.cases) {
      reasons.add("unfinished-parent");
    }
    if (inputs.size !== expected.inputs || [...inputs.values()].some(rows => !hasOrderedInput(rows))) {
      reasons.add("incomplete-input-phases");
    }
    if (coverage.cases === undefined && coverage.inputs === undefined) {
      const signCases = new Map<number, Set<number>>();
      for (const rows of inputs.values()) {
        const row = rows[0];
        if (row?.distance === undefined || row.testOrdinal === undefined) continue;
        const distances = signCases.get(row.testOrdinal) ?? new Set<number>();
        distances.add(row.distance);
        signCases.set(row.testOrdinal, distances);
      }
      if (signCases.size !== 9 || [...signCases.values()].some(values =>
        values.size !== 3 || ![-1, 0, 1].every(value => values.has(value)))) reasons.add("missing-signed-cases");
    }
    for (const name of entries) {
      const id = childFile.exec(name)?.[1];
      if (!id) continue;
      if (!children.has(id)) { reasons.add("unexpected-child"); continue; }
      try {
        const rows = readTrace(join(directory, name), parityTraceChildBytes);
        const outcome = childOutcome(rows, id);
        if (!outcome) reasons.add("unfinished-child");
        else {
          joined.add(id);
          if (outcome === "throw") failedChildren++;
          const parentAttempt = inputs.get(childInputs.get(id) ?? "")?.find(row =>
            row.phase === "one-shot-exec" && (row.state === "end" || row.state === "throw"));
          if (parentAttempt?.state !== outcome) reasons.add("child-outcome-mismatch");
        }
      } catch { reasons.add("invalid-child-trace"); }
    }
    if (children.size !== expected.inputs || joined.size !== expected.inputs) reasons.add("missing-child-result");
  } catch { reasons.add("missing-trace-directory"); }
  return { version: 1, status: reasons.size ? "incomplete" : "complete", reasons: [...reasons], junit,
    expected, startedCases: started.size, endedCases: ended.size, inputs: inputs.size, failedCases,
    reservedChildren: children.size, joinedChildren: joined.size, failedChildren };
};

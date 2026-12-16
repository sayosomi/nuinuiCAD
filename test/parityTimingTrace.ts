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
        const scope = { inputOrdinal, ...detail };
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
    async runCase(testId: string, caseName: string, run: () => Promise<void>) {
      const state = newCase(testId, caseName);
      const startCpu = process.cpuUsage();
      return storage.run(state, async () => {
        state.event("case", "start");
        try { await run(); state.event("case", "end"); }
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
  testOrdinal?: number; childId?: string; detail?: { childId?: string } };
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

export const summarizeParityTimingTrace = (directory: string) => {
  const reasons = new Set<string>();
  const children = new Set<string>();
  const joined = new Set<string>();
  const started = new Set<number>();
  const ended = new Set<number>();
  let failedCases = 0, failedChildren = 0;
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
        for (const row of readTrace(join(directory, parentFiles[0]!), parentAllowance)) {
          if (row.phase === "collector") {
            if (row.state === "start") collectorStarted = true;
            if (row.state === "end") collectorEnded = true;
          } else if (row.phase === "case" && typeof row.testOrdinal === "number") {
            if (row.state === "start") started.add(row.testOrdinal);
            if (row.state === "end" || row.state === "throw") ended.add(row.testOrdinal);
            if (row.state === "throw") failedCases++;
          } else if (row.phase === "child-sidecar" && row.state === "reserved") {
            const id = row.detail?.childId;
            if (!id || !childIdentity.test(id) || children.has(id) || children.size === childCount) {
              reasons.add("invalid-child-reservation");
            } else children.add(id);
          }
        }
      } catch { reasons.add("invalid-parent-trace"); }
    }
    if (!collectorStarted || !collectorEnded || started.size === 0 || ![...started].every(item => ended.has(item))) {
      reasons.add("unfinished-parent");
    }
    for (const name of entries) {
      const id = childFile.exec(name)?.[1];
      if (!id) continue;
      if (!children.has(id)) { reasons.add("unexpected-child"); continue; }
      try {
        const rows = readTrace(join(directory, name), parityTraceChildBytes);
        const first = rows[0], last = rows.at(-1);
        if (rows.some(row => row.childId !== id) || first?.phase !== "process" || first.state !== "start" ||
            last?.phase !== "process" || (last.state !== "end" && last.state !== "throw")) {
          reasons.add("unfinished-child");
        } else {
          joined.add(id);
          if (last.state === "throw") failedChildren++;
        }
      } catch { reasons.add("invalid-child-trace"); }
    }
    if (!children.size || children.size !== joined.size) reasons.add("missing-child-result");
  } catch { reasons.add("missing-trace-directory"); }
  return { version: 1, status: reasons.size ? "incomplete" : "complete", reasons: [...reasons],
    startedCases: started.size, endedCases: ended.size, failedCases, reservedChildren: children.size,
    joinedChildren: joined.size, failedChildren };
};

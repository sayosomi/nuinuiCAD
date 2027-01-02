import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { calculateBenchmarkStatistics, type BenchmarkStatistics } from "../../src/performance/benchmarkStatistics";
import type { CanvasOpenPhaseStatus } from "../../src/performance/canvasOpenCapture";
import type { BenchmarkMachine, BenchmarkRenderSurface } from "../../src/performance/benchmarkResultSchema";

// Comparison-only interchange. Capture adapters retain their own raw evidence
// and authoritative frame/transaction checks; this never admits a product frame
// or reimplements the legacy tracker. Digests refer to independently fixed
// synthetic fixtures/oracles, not the output of the capture under comparison.
export const PAIRED_VSCODE_SCHEMA = "paired-vscode-operations-v1" as const;
export const PAIRED_VSCODE_SIDES = ["legacy", "typescript"] as const;
type Side = typeof PAIRED_VSCODE_SIDES[number];
type Phase = "warmup" | "measured";
type InputOutcome = "accepted" | "rejected" | "cancelled";
type Clock = "driver" | "extension-host" | "webview";
type Slot = { side: Side; caseId: string; phase: Phase; index: number };
type SourceExpectation = { beforeGraphSha256: string; afterGraphSha256: string };
export type PairedOperationCase = {
  id: string;
  recipeSha256: string;
  // Normalized named millimetre geometry, independently specified for the
  // case. Do not hash transport rows, runtime implementation IDs or pixels.
  geometrySha256: string;
  hostMode: "independent" | "persistent";
  // Separate cases may be observations in the same predeclared persistent Host.
  hostGroup?: string;
  // Setup/reset observations are required but not part of a timing distribution.
  reportStatistics?: false;
  cycleRole?: "forward" | "reset";
  clock: Clock;
  warmups: number;
  measured: number;
  inputOutcomes: readonly InputOutcome[];
  sourceWrites: number;
  expectsNewFrame: boolean;
  source: Record<Side, SourceExpectation>;
  requiredCounters: Record<Side, readonly Counter[]>;
};
type BuildIdentity = {
  sourceCommitSha:string;
  extensionBundleSha256:string;
  webviewBundleSha256:string;
  runtimeArtifactSha256:string;
  runtimeBuild:"release";
};
type ComparisonCohort =
  | {kind:"same-protected";protectedSha:string}
  | {kind:"same-candidate-smoke";protectedBaseSha:string}
  | {kind:"historical";legacyProtectedSha:string;typescriptProtectedSha:string};
export type PairedOperationManifest = {
  schema: typeof PAIRED_VSCODE_SCHEMA;
  purpose: "smoke" | "measurement";
  cohort: ComparisonCohort;
  build: Record<Side,BuildIdentity>;
  expectedSurface: BenchmarkRenderSurface;
  windowContentSize: Record<Side,readonly [number,number]>;
  fixture: { id: string; equivalenceSha256: string; sourceSha256: Record<Side, string> };
  cases: readonly PairedOperationCase[];
  // Specify the whole sequence before capture; no failed slot may be replaced.
  schedule: readonly Slot[];
};

// Distinct backend counters are intentionally not made semantically equal.
export const PAIRED_COUNTERS = [
  "partEvaluations", "partReuses", "compilerPrograms", "bundles", "workerStarts",
  "wasmCompilations", "wasmInstantiations", "rustFullEvaluations", "nativeConstructions",
  "ipcRequests", "ipcResponses", "ipcBytes", "discardedEvaluations", "staleFramesPublished",
  "legacyHostRustRequestsObserved","legacyHostRustResponsesDispatched","workerTransportRequests","workerTransportResponses",
  "previewArtifactPayloadBytes","previewArtifactReferences","previewArtifactSends"
] as const;
type Counter = typeof PAIRED_COUNTERS[number];
type Milestone = "firstResponse" | "sourceCommit" | "currentRaf";
type Timing = { clock: Clock; input: number } & Record<Milestone, number | null>;
type PhaseDuration = { clock: Clock; status: CanvasOpenPhaseStatus; ms: number | null };
type FinalFrame = {
  token: string;
  current: boolean;
  sourceGraphSha256: string;
  sourceVersion: number;
  geometrySha256: string;
  surface: BenchmarkRenderSurface;
};
type TrialBase = Omit<Slot, "side"> & {
  ordinal: number;
  hostId: string;
  operationId: string;
  rawEvidenceSha256: string;
  recipeSha256: string;
};
export type PairedOperationTrial = TrialBase & (
  | { status: "complete"; inputOutcomes: readonly InputOutcome[]; sourceWrites: number;
      beforeSourceGraphSha256: string; afterSourceGraphSha256: string;
      beforeVersion: number; afterVersion: number; finalFrame: FinalFrame;
      milestones: Timing; counters: Partial<Record<Counter, number | null>>; phases?: Readonly<Record<string, PhaseDuration>> }
  | { status: "failed" | "timeout"; reason: string }
);
export type PairedOperationCapture = {
  schema: typeof PAIRED_VSCODE_SCHEMA;
  side: Side;
  manifestSha256: string;
  fixtureSourceSha256: string;
  fixtureEquivalenceSha256: string;
  sourceCommitSha: string;
  extensionBundleSha256: string;
  webviewBundleSha256: string;
  runtimeArtifactSha256: string;
  runtimeBuild: "release";
  windowContentSize: readonly [number,number];
  environment: {
    machine: BenchmarkMachine;
    // An opaque, run-scoped same-computer label; never export a hardware serial.
    machineKey: string;
    vscodeVersion: string;
    vscodeCommit: string;
    webviewUserAgent: string;
    surface: BenchmarkRenderSurface;
    theme: string;
    settingsSha256: string;
  };
  trials: readonly PairedOperationTrial[];
};

const string = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const hex = (v: unknown, length = 64): v is string => typeof v === "string" && new RegExp(`^[a-f0-9]{${length}}$`).test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const time = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const clock = (v: unknown): v is Clock => v === "driver" || v === "extension-host" || v === "webview";
const outcome = (v: unknown): v is InputOutcome => v === "accepted" || v === "rejected" || v === "cancelled";
const side = (v: unknown): v is Side => v === "legacy" || v === "typescript";
const phase = (v: unknown): v is Phase => v === "warmup" || v === "measured";
const contentSize = (v: unknown): v is readonly[number,number] => Array.isArray(v)&&v.length===2&&v.every(positive);
const surface = (v: unknown): v is BenchmarkRenderSurface => record(v) &&
  ["cssWidthPx", "cssHeightPx", "backingWidthPx", "backingHeightPx", "devicePixelRatio"].every(k => positive(v[k]));
const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (record(value)) return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonicalJson(value[k])).join(",") + "}";
  return JSON.stringify(value);
};
export const pairedManifestSha256 = (manifest: PairedOperationManifest): string =>
  createHash("sha256").update(canonicalJson(manifest)).digest("hex");
const slotKey = (slot: Slot) => JSON.stringify([slot.side, slot.caseId, slot.phase, slot.index]);
const operationKey = (trial: PairedOperationTrial) => JSON.stringify([trial.hostId, trial.operationId]);

function assertManifest(value: unknown): asserts value is PairedOperationManifest {
  assert(record(value) && value.schema === PAIRED_VSCODE_SCHEMA && (value.purpose==="smoke"||value.purpose==="measurement") &&
    surface(value.expectedSurface)&&record(value.windowContentSize)&&contentSize(value.windowContentSize.legacy)&&contentSize(value.windowContentSize.typescript)&&
    record(value.fixture), "Invalid pair manifest");
  assert(record(value.cohort)&&record(value.build),"Missing predeclared comparison cohort/build");
  const build=value.build;
  const validBuild=(b:unknown):b is BuildIdentity=>record(b)&&hex(b.sourceCommitSha,40)&&hex(b.extensionBundleSha256)&&hex(b.webviewBundleSha256)&&hex(b.runtimeArtifactSha256)&&b.runtimeBuild==="release";
  assert(validBuild(build.legacy)&&validBuild(build.typescript),"Invalid predeclared build provenance");
  const cohort=value.cohort;
  if(cohort.kind==="same-protected"){
    assert(hex(cohort.protectedSha,40)&&build.legacy.sourceCommitSha===cohort.protectedSha&&build.typescript.sourceCommitSha===cohort.protectedSha&&
      build.legacy.extensionBundleSha256===build.typescript.extensionBundleSha256,"Same-protected cohort must use the same exact protected source and extension");
  }else if(cohort.kind==="same-candidate-smoke"){
    assert(value.purpose==="smoke"&&hex(cohort.protectedBaseSha,40)&&build.legacy.sourceCommitSha===build.typescript.sourceCommitSha&&
      build.legacy.extensionBundleSha256===build.typescript.extensionBundleSha256,"Candidate cohorts are same-build correctness smoke only");
  }else{
    assert(cohort.kind==="historical"&&hex(cohort.legacyProtectedSha,40)&&hex(cohort.typescriptProtectedSha,40)&&cohort.legacyProtectedSha!==cohort.typescriptProtectedSha&&
      build.legacy.sourceCommitSha===cohort.legacyProtectedSha&&build.typescript.sourceCommitSha===cohort.typescriptProtectedSha,"Historical comparison requires distinct explicit protected revisions");
  }
  const f = value.fixture;
  assert(string(f.id) && hex(f.equivalenceSha256) && record(f.sourceSha256) && PAIRED_VSCODE_SIDES.every(s => hex((f.sourceSha256 as Record<string, unknown>)[s])), "Invalid fixture pairing");
  assert(Array.isArray(value.cases) && value.cases.length > 0 && Array.isArray(value.schedule), "Missing cases/schedule");
  const ids = new Set<string>(), planned = new Set<string>();
  for (const c of value.cases) {
    assert(record(c) && string(c.id) && !ids.has(c.id) && hex(c.recipeSha256) && hex(c.geometrySha256) &&
      (c.hostMode === "independent" || c.hostMode === "persistent") &&
      (c.hostGroup===undefined||c.hostMode==="persistent"&&string(c.hostGroup)) && (c.reportStatistics===undefined||c.reportStatistics===false) &&
      (c.cycleRole===undefined||c.cycleRole==="forward"||c.cycleRole==="reset") && clock(c.clock) && count(c.warmups) && count(c.measured) && c.measured > 0 &&
      Array.isArray(c.inputOutcomes) && c.inputOutcomes.length > 0 && c.inputOutcomes.every(outcome) && count(c.sourceWrites) &&
      typeof c.expectsNewFrame === "boolean" && record(c.source) && record(c.requiredCounters), "Invalid operation case");
    ids.add(c.id);
    for (const s of PAIRED_VSCODE_SIDES) {
      const required=c.requiredCounters[s];
      assert(Array.isArray(required) && required.every(k => PAIRED_COUNTERS.includes(k)) && new Set(required).size === required.length, "Invalid required counter list");
      const source: unknown = c.source[s];
      assert(record(source) && hex(source.beforeGraphSha256) && hex(source.afterGraphSha256), "Invalid expected Source graph");
      if (c.sourceWrites === 0) assert.equal(source.beforeGraphSha256, source.afterGraphSha256, "No-write case changes expected Source");
      for (const p of ["warmup", "measured"] as const)
        for (let index = 0; index < (p === "warmup" ? c.warmups : c.measured); index++)
          planned.add(slotKey({ side: s, caseId: c.id, phase: p, index }));
    }
    assert(c.sourceWrites === 0 || c.expectsNewFrame, "A Source write must specify its latest frame");
  }
  for (const slot of value.schedule) {
    assert(record(slot) && side(slot.side) && string(slot.caseId) && phase(slot.phase) && count(slot.index), "Invalid scheduled slot");
    assert(planned.delete(slotKey(slot as Slot)), "Duplicate or unexpected scheduled slot");
  }
  assert.equal(planned.size, 0, "Schedule omits planned slots");
  const cycleCases=(value.cases as PairedOperationCase[]).filter(c=>c.cycleRole!==undefined);
  if(cycleCases.length){
    const forward=cycleCases.find(c=>c.cycleRole==="forward"),reset=cycleCases.find(c=>c.cycleRole==="reset");
    assert(cycleCases.length===2&&forward&&reset&&forward.hostMode==="persistent"&&forward.hostGroup&&forward.hostGroup===reset.hostGroup&&
      reset.hostMode==="persistent"&&forward.clock==="extension-host"&&reset.clock===forward.clock&&reset.reportStatistics===false&&
      forward.sourceWrites===1&&reset.sourceWrites===1&&forward.warmups===reset.warmups&&forward.measured===reset.measured&&
      PAIRED_VSCODE_SIDES.every(s=>forward.source[s].beforeGraphSha256===reset.source[s].afterGraphSha256&&forward.source[s].afterGraphSha256===reset.source[s].beforeGraphSha256),"Invalid paired forward/reset contract");
    const schedule=value.schedule as Slot[];
    for(const s of PAIRED_VSCODE_SIDES){
      const actual:Slot[]=schedule.filter(slot=>slot.side===s&&(slot.caseId===forward.id||slot.caseId===reset.id));
      const expected:Slot[]=(["warmup","measured"] as const).flatMap((phase):Slot[]=>Array.from({length:phase==="warmup"?forward.warmups:forward.measured},(_,index)=>
        [forward,reset].map(c=>({side:s,caseId:c.id,phase,index}))).flat());
      assert.deepEqual(actual,expected,"Source cycle schedule must alternate exact forward/reset slots");
      const first=schedule.indexOf(actual[0]!);
      assert(first>0&&actual.every((slot,i)=>schedule[first+i]===slot),"No other operations between a Source cohort's forward/reset slots");
      const prior=schedule[first-1]!,setup=(value.cases as PairedOperationCase[]).find(c=>c.id===prior.caseId);
      assert(prior.side===s&&setup?.hostGroup===forward.hostGroup&&setup.cycleRole===undefined&&setup.sourceWrites===0&&
        setup.source[s].afterGraphSha256===forward.source[s].beforeGraphSha256,"Source cohort must start from a predeclared current setup frame in the same Host");
    }
  }
}

function assertCapture(value: unknown, expectedSide: Side, manifest: PairedOperationManifest): asserts value is PairedOperationCapture {
  assert(record(value) && value.schema === PAIRED_VSCODE_SCHEMA && value.side === expectedSide &&
    value.manifestSha256 === pairedManifestSha256(manifest) && value.fixtureSourceSha256 === manifest.fixture.sourceSha256[expectedSide] && value.fixtureEquivalenceSha256 === manifest.fixture.equivalenceSha256 &&
    value.sourceCommitSha===manifest.build[expectedSide].sourceCommitSha&&value.extensionBundleSha256===manifest.build[expectedSide].extensionBundleSha256&&
    value.webviewBundleSha256===manifest.build[expectedSide].webviewBundleSha256&&value.runtimeArtifactSha256===manifest.build[expectedSide].runtimeArtifactSha256&&
    value.runtimeBuild===manifest.build[expectedSide].runtimeBuild&&
    isDeepStrictEqual(value.windowContentSize,manifest.windowContentSize[expectedSide]) &&
    record(value.environment) && Array.isArray(value.trials), "Invalid capture provenance");
  const env = value.environment;
  assert(record(env.machine) && ["platform", "arch", "osRelease", "cpuModel"].every(k => string((env.machine as Record<string, unknown>)[k])) &&
    count(env.machine.logicalCpuCount) && env.machine.logicalCpuCount > 0 && string(env.machineKey) && string(env.vscodeVersion) &&
    hex(env.vscodeCommit, 40) && string(env.webviewUserAgent) && surface(env.surface) && isDeepStrictEqual(env.surface,manifest.expectedSurface) && string(env.theme) && hex(env.settingsSha256),
  "Invalid capture environment");
  const seenSlots = new Set<string>(), seenOps = new Set<string>();
  let previousOrdinal=-1;
  for (const t of value.trials) {
    assert(record(t) && string(t.caseId) && phase(t.phase) && count(t.index) && count(t.ordinal) && string(t.hostId) &&
      string(t.operationId) && hex(t.rawEvidenceSha256) && hex(t.recipeSha256), "Invalid trial identity");
    const key = slotKey({ side: expectedSide, caseId: t.caseId, phase: t.phase, index: t.index });
    const scheduled = manifest.schedule[t.ordinal];
    assert(scheduled && slotKey(scheduled) === key && !seenSlots.has(key) && t.ordinal>previousOrdinal, "Duplicate/out-of-order/unscheduled trial");
    previousOrdinal=t.ordinal;
    assert(manifest.cases.find(c => c.id === t.caseId)?.recipeSha256 === t.recipeSha256, "Operation recipe differs");
    assert(!seenOps.has(operationKey(t as PairedOperationTrial)), "Reused operation identity");
    seenSlots.add(key); seenOps.add(operationKey(t as PairedOperationTrial));
    if (t.status === "failed" || t.status === "timeout") { assert(string(t.reason), "Missing failure evidence"); continue; }
    assert(t.status === "complete" && Array.isArray(t.inputOutcomes) && t.inputOutcomes.every(outcome) && count(t.sourceWrites) &&
      hex(t.beforeSourceGraphSha256) && hex(t.afterSourceGraphSha256) && count(t.beforeVersion) && count(t.afterVersion) &&
      record(t.finalFrame) && string(t.finalFrame.token) && typeof t.finalFrame.current === "boolean" && hex(t.finalFrame.sourceGraphSha256) &&
      count(t.finalFrame.sourceVersion) && hex(t.finalFrame.geometrySha256) && surface(t.finalFrame.surface) &&
      record(t.milestones) && clock(t.milestones.clock) && time(t.milestones.input) && record(t.counters), "Malformed complete trial");
    const input = t.milestones.input;
    for (const metric of ["firstResponse", "sourceCommit", "currentRaf"]) {
      const stamp = t.milestones[metric];
      assert(stamp === null || time(stamp) && stamp >= input, "Invalid process-local timestamp");
    }
    for (const [name, v] of Object.entries(t.counters))
      assert(PAIRED_COUNTERS.includes(name as Counter) && (v === null || count(v)), "Unknown or invalid actual counter");
    if(t.phases!==undefined){
      assert(record(t.phases), "Invalid phase observations");
      for(const [name,p] of Object.entries(t.phases)){
        assert(string(name)&&record(p)&&clock(p.clock)&&
          ["complete","missing","preexisting","unknown","invalid"].includes(p.status as string)&&
          (p.status==="complete"?time(p.ms):p.ms===null),"Malformed phase completeness");
      }
    }
  }
}

type Complete = Extract<PairedOperationTrial, { status: "complete" }>;
function mismatches(t: Complete, c: PairedOperationCase, s: Side, expectedSurface: BenchmarkRenderSurface): string[] {
  const errors: string[] = [];
  if (!isDeepStrictEqual(t.inputOutcomes, c.inputOutcomes)) errors.push("input-outcomes");
  if (t.sourceWrites !== c.sourceWrites || t.afterVersion !== t.beforeVersion + c.sourceWrites ||
      t.beforeSourceGraphSha256 !== c.source[s].beforeGraphSha256 || t.afterSourceGraphSha256 !== c.source[s].afterGraphSha256) errors.push("source-transaction");
  const f = t.finalFrame;
  if (!f.current || f.sourceVersion !== t.afterVersion || f.sourceGraphSha256 !== t.afterSourceGraphSha256) errors.push("stale-frame");
  if (f.geometrySha256 !== c.geometrySha256) errors.push("geometry-oracle");
  if (!isDeepStrictEqual(f.surface, expectedSurface)) errors.push("render-surface");
  const m = t.milestones;
  if (m.clock !== c.clock || m.firstResponse === null ||
      (m.sourceCommit !== null) !== (c.sourceWrites > 0) || (m.currentRaf !== null) !== c.expectsNewFrame ||
      (m.sourceCommit !== null && m.currentRaf !== null && m.currentRaf < m.sourceCommit) ||
      (m.firstResponse !== null && m.currentRaf !== null && m.currentRaf < m.firstResponse)) errors.push("milestones");
  if (t.counters.staleFramesPublished !== undefined && t.counters.staleFramesPublished !== null && t.counters.staleFramesPublished > 0) errors.push("stale-publication");
  if (c.requiredCounters[s].some(k => t.counters[k] === null || t.counters[k] === undefined)) errors.push("required-counter-unavailable");
  return errors;
}
type Distribution = { count: number; missing: number; statistics: BenchmarkStatistics | null };
const distribution = (values: readonly (number | null)[], eligible: boolean): Distribution => {
  const measured = values.filter((v): v is number => v !== null);
  return { count: measured.length, missing: values.length - measured.length, statistics: eligible && measured.length > 0 && measured.length === values.length ? calculateBenchmarkStatistics(measured) : null };
};

export function comparePairedVscodeOperations(manifestInput: unknown, legacyInput: unknown, tsInput: unknown) {
  assertManifest(manifestInput);
  const manifest = manifestInput;
  assertCapture(legacyInput, "legacy", manifest);
  assertCapture(tsInput, "typescript", manifest);
  const captures = { legacy: legacyInput, typescript: tsInput };
  assert(isDeepStrictEqual(legacyInput.environment, tsInput.environment), "Different machines, VS Code build, settings, theme or render surface");
  const cases = manifest.cases.map(c => {
    const results = PAIRED_VSCODE_SIDES.map(s => {
      const capture = captures[s], trials = capture.trials.filter(t => t.caseId === c.id);
      const complete = trials.filter((t): t is Complete => t.status === "complete");
      const measured = complete.filter(t => t.phase === "measured");
      const problems = complete.flatMap(t => {
        const reasons = mismatches(t, c, s, capture.environment.surface);
        return reasons.length ? [{ phase: t.phase, index: t.index, reasons }] : [];
      });
      // A measured current frame cannot be recycled across operations that
      // promised new frames, even if the geometry and source are identical.
      if (c.expectsNewFrame) {
        const seen = new Set<string>();
        for (const t of complete) {
          const key = JSON.stringify([t.hostId, t.finalFrame.token]);
          if (seen.has(key)) problems.push({ phase: t.phase, index: t.index, reasons: ["reused-current-frame"] });
          seen.add(key);
        }
      }
      if(c.cycleRole!==undefined){
        const cycleTrials=capture.trials.filter(t=>manifest.cases.find(other=>other.id===t.caseId)?.cycleRole!==undefined);
        const first=cycleTrials[0];
        const setup=first?capture.trials.find(t=>t.ordinal===first.ordinal-1):undefined;
        let predecessor:Complete|undefined=setup?.status==="complete"?setup:undefined;
        if(!predecessor||mismatches(predecessor,manifest.cases.find(other=>other.id===predecessor!.caseId)!,s,capture.environment.surface).length||first?.status!=="complete"||first.beforeVersion!==predecessor.afterVersion||first.beforeSourceGraphSha256!==predecessor.afterSourceGraphSha256||first.finalFrame.token===predecessor.finalFrame.token)
          problems.push({phase:"measured",index:0,reasons:["source-cycle-setup-predecessor"]});
        // Setup's panel-open timings may use a panel-relative host origin;
        // do not subtract its timestamps from the native-operation clock.
        predecessor=undefined;
        const seenCycleFrames=new Set<string>(setup?.status==="complete"?[setup.finalFrame.token]:[]);
        for(const t of cycleTrials){
          if(t.status!=="complete"){predecessor=undefined;continue}
          if(seenCycleFrames.has(t.finalFrame.token))problems.push({phase:t.phase,index:t.index,reasons:["source-cycle-reused-frame"]});
          seenCycleFrames.add(t.finalFrame.token);
          if(predecessor&&(t.beforeVersion!==predecessor.afterVersion||t.beforeSourceGraphSha256!==predecessor.afterSourceGraphSha256||t.milestones.input<(predecessor.milestones.currentRaf??Infinity)||t.finalFrame.token===predecessor.finalFrame.token)){
            problems.push({phase:t.phase,index:t.index,reasons:["source-cycle-predecessor"]});
          }
          predecessor=t;
        }
        // A missing/failed reset makes the entire forward distribution ineligible,
        // even if every forward row alone would appear valid.
        const cycleCases=manifest.cases.filter(other=>other.cycleRole!==undefined);
        if(cycleTrials.length!==cycleCases.reduce((n,other)=>n+other.warmups+other.measured,0)||cycleTrials.some(t=>t.status!=="complete"||mismatches(t,cycleCases.find(other=>other.id===t.caseId)!,s,capture.environment.surface).length))
          problems.push({phase:"measured",index:0,reasons:["source-cycle-incomplete-or-invalid"]});
      }
      const uniqueHosts = new Set(trials.map(t => t.hostId)).size;
      const reusedColdHost = c.hostMode==="independent" && trials.some(t=>capture.trials.some(other=>other.caseId!==t.caseId&&other.hostId===t.hostId));
      const groupedHosts=c.hostGroup===undefined?undefined:new Set(capture.trials.filter(t=>manifest.cases.find(other=>other.id===t.caseId)?.hostGroup===c.hostGroup).map(t=>t.hostId));
      const invalidHostMode = trials.length > 0 && (c.hostMode === "independent" ? uniqueHosts !== trials.length || reusedColdHost : uniqueHosts !== 1 || groupedHosts!==undefined&&groupedHosts.size!==1);
      const missing = c.warmups + c.measured - trials.length;
      const failed = trials.filter(t => t.status === "failed").length;
      const timedOut = trials.filter(t => t.status === "timeout").length;
      const eligible = !missing && !failed && !timedOut && !problems.length && !invalidHostMode;
      const statistical=eligible&&manifest.purpose==="measurement"&&c.measured>1&&c.reportStatistics!==false; // one warm prime is a raw observation, not a distribution
      const metrics = Object.fromEntries((["firstResponse", "sourceCommit", "currentRaf"] as const).map(metric =>
        [metric, distribution(measured.map(t => t.milestones[metric] === null ? null : t.milestones[metric]! - t.milestones.input), statistical)])) as Record<Milestone, Distribution>;
      const counters = Object.fromEntries(PAIRED_COUNTERS.map(k => [k, distribution(measured.map(t => t.counters[k] ?? null), statistical)])) as Record<Counter, Distribution>;
      const phaseNames=new Set(measured.flatMap(t=>Object.keys(t.phases??{})));
      const phases=Object.fromEntries([...phaseNames].sort().map(name=>{
        const observations=measured.map(t=>t.phases?.[name]);
        const clocks=new Set(observations.flatMap(p=>p?[p.clock]:[]));
        const completeness={complete:0,missing:0,preexisting:0,unknown:0,invalid:0};
        for(const p of observations)completeness[p?.status??"missing"]++;
        return [name,{clock:clocks.size===1?[...clocks][0]:null,completeness,
          distribution:distribution(observations.map(p=>p?.status==="complete"?p.ms:null),statistical&&clocks.size===1)}];
      }));
      const outcomes = { accepted: 0, rejected: 0, cancelled: 0 };
      for (const t of measured) for (const o of t.inputOutcomes) outcomes[o]++;
      return { side: s, eligible, failed, timedOut, missing, invalidHostMode, measuredComplete: measured.length, outcomes, problems, metrics, counters, phases };
    });
    const [legacy, typescript] = results as [typeof results[number], typeof results[number]];
    const comparable = legacy.eligible && typescript.eligible;
    const p95Ratios = Object.fromEntries((["firstResponse", "sourceCommit", "currentRaf"] as const).map(k => {
      const l = legacy.metrics[k].statistics, r = typescript.metrics[k].statistics;
      return [k, comparable && l && r && l.p95 > 0 ? r.p95 / l.p95 : null];
    }));
    return { id: c.id, clock: c.clock, comparable, legacy, typescript, p95Ratios };
  });
  // Keep complete raw input for reproducibility and evidence of refusals,
  // including missing/unsupported measurements; no latency threshold.
  return { schema: PAIRED_VSCODE_SCHEMA, manifest, captures, comparable: cases.every(c => c.comparable), cases };
}

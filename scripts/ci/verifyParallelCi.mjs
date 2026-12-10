import { createHash } from "node:crypto";
import children, { execFileSync, spawnSync } from "node:child_process";
import fs, { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { tmpdir } from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { threadId } from "node:worker_threads";

const policy = {
  rust: ["fmt", "check", "nextest", "doctest", "clippy"],
  full: ["prebuild", "full"],
  lifecycle: ["lifecycle"],
  parity: ["prebuild", "parity"]
};
const required = (a, reason) => { if (!a) throw new Error(reason); };
const get = (path) => JSON.parse(readFileSync(path, "utf8"));
const set = (path, value) => writeFileSync(path, JSON.stringify(value) + "\n", { flag: "wx" });
const command = (name, args) => execFileSync(name, args, { encoding: "utf8" }).trim();
const hash = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const digest = x => /^[a-f0-9]{64}$/.test(x ?? "");
const gitSha = x => /^[a-f0-9]{40}$/.test(x ?? "");
const keys = ["rustStdioParityBinaryPath", "rustFixtureParityBinaryPath"];
const sorted = values => values.map(x => JSON.stringify(x)).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const flags = ["node", "full_node", "vscode", "rust", "parity", "workflow", "unknown"];

export function selectLanes(result, selection) {
  required(result === "success" && flags.every(key => ["true", "false"].includes(selection[key])), "invalid classification");
  const on = key => selection[key] === "true";
  return {
    node: on("node"),
    rust: on("rust"),
    full: on("full_node"),
    lifecycle: on("full_node"),
    parity: on("parity"),
    dsl: on("rust") && on("parity") && !on("node")
  };
}

// This preload is active only for the existing Parity command in the proof run.
// It observes, but does not select, wrap the Rust binaries or forward their I/O.
function observeParityExecutables(log) {
  const worker = () => {
    const id = process.env.VITEST_WORKER_ID, pool = process.env.VITEST_POOL_ID;
    return id && pool ? [process.pid, threadId, id, pool].join(":") : null;
  };
  const workspace = process.cwd();
  const cargoManifest = join(workspace, "rust-evaluator/Cargo.toml");
  const exec = children.execFileSync, spawn = children.spawn;
  const copy = fs.copyFileSync, remove = fs.rmSync;
  const builds = new Map(), copies = new Map(), cache = new Map();
  let sequence = 0;
  const record = row => fs.appendFileSync(log, JSON.stringify(row) + "\n");
  const observed = (owner, fn) => {
    try { return fn(); }
    catch (error) { record({event:"error",owner,error:String(error.message ?? error)}); }
  };
  const idOf = st => [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs].join(":");
  function fingerprint(path, allowCache = false) {
    const fd = fs.openSync(path,"r");
    try {
      const st = fs.fstatSync(fd,{bigint:true}), id = idOf(st);
      required(st.isFile() && (st.mode & 0o111n) !== 0n, "not an executable file");
      const digest = (allowCache && cache.get(id)) || createHash("sha256").update(readFileSync(fd)).digest("hex");
      required(idOf(fs.fstatSync(fd,{bigint:true})) === id && idOf(fs.statSync(path,{bigint:true})) === id,
        "executable changed during observation");
      if (allowCache) cache.set(id,digest);
      return {id,digest};
    } finally { fs.closeSync(fd); }
  }
  const classify = path => typeof path === "string" && (
    path.endsWith("/evaluate_fixture") ? "fixture" : path.endsWith("/evaluation_stdio") ? "stdio" : null);
  const targetPath = (kind, opt) => {
    const cwd = opt?.cwd ?? workspace;
    const env = opt?.env ?? process.env;
    return join(resolve(cwd, env.CARGO_TARGET_DIR ?? "rust-evaluator/target"),"debug",
      kind === "fixture" ? "examples/evaluate_fixture" : "evaluation_stdio");
  };
  function cargoKind(file,args) {
    if (file !== "cargo") return null;
    if (same(args,["build","--quiet","--manifest-path",cargoManifest,"--example","evaluate_fixture"])) return "fixture";
    if (same(args,["build","--quiet","--message-format=json-render-diagnostics","--manifest-path",cargoManifest,"--bin","evaluation_stdio"])) return "stdio";
    return null;
  }
  children.execFileSync = function(file,args,options) {
    const owner = worker();
    const kind = owner && cargoKind(file,args);
    const isFixture = owner && classify(file) === "fixture";
    const proof = isFixture && observed(owner,()=>{
      const copied=copies.get(file), atLaunch=fingerprint(file);
      required(copied && copied.copyIdentity === atLaunch.id && copied.digest === atLaunch.digest,
        "fixture was not the observed unchanged copy");
      copied.launch = atLaunch;
      copied.execution = ++sequence;
      record({event:"launch",owner,kind:"fixture",path:file,source:copied.source,build:copied.build,
        execution:copied.execution,digest:atLaunch.digest});
      return copied;
    });
    const result = Reflect.apply(exec,this,arguments);
    if (kind) observed(owner,()=>{
      const path = targetPath(kind,options);
      if (kind === "stdio") {
        const bins = String(result).trim().split("\n").map(line=>JSON.parse(line)).filter(row=>
          row.reason === "compiler-artifact" && row.target?.name === "evaluation_stdio" && row.target?.kind?.includes("bin"));
        required(bins.length === 1 && bins[0].executable === path,"wrong or ambiguous stdio Cargo artifact");
      }
      const fp = fingerprint(path,true);
      const build = ++sequence;
      builds.set(owner + ":" + path,{build,kind,fp});
      record({event:"build",owner,kind,path,build,digest:fp.digest});
    });
    if (proof) observed(owner,()=>{
      required(same(fingerprint(file,true),proof.launch),"fixture changed during execution");
      record({event:"exec",owner,kind:"fixture",path:file,source:proof.source,build:proof.build,
        execution:proof.execution,digest:proof.launch.digest});
    });
    return result;
  };
  fs.copyFileSync = function(source,path) {
    const owner = worker(), isFixture = owner && classify(path) === "fixture";
    // The real owner retries a transient ENOENT; do not convert it into a proof
    // error unless the source remained unverifiable for a successful copy.
    let before;
    if (isFixture) { try { before=fingerprint(source,true); } catch { /* verify after successful copy */ } }
    const result = Reflect.apply(copy,this,arguments);
    if (isFixture) observed(owner,()=>{
      const built=builds.get(owner + ":" + source), copyIdentity=idOf(fs.statSync(path,{bigint:true}));
      required(built?.kind === "fixture" && before && same(fingerprint(source,true),before) &&
        built.fp.digest === before.digest && !copies.has(path),
        "fixture copy does not match its worker build");
      copies.set(path,{source,build:built.build,copyIdentity,digest:before.digest});
    });
    return result;
  };
  fs.rmSync = function(path) {
    const owner = worker();
    const tracked = owner && typeof path === "string" && copies.get(join(path,"evaluate_fixture"));
    const result = Reflect.apply(remove,this,arguments);
    if (tracked) observed(owner,()=>{
      required(tracked.execution && !existsSync(path),"missing fixture cleanup");
      record({event:"cleanup",owner,execution:tracked.execution});
      copies.delete(join(path,"evaluate_fixture"));
    });
    return result;
  };
  children.spawn = function(file,args,options) {
    const owner = worker(), isStdio = owner && classify(file) === "stdio";
    const proof = isStdio && observed(owner,()=>{
      const built=builds.get(owner + ":" + file), fp=fingerprint(file,true);
      required(built?.kind === "stdio" && same(fp,built.fp),"stdio path no longer matches its Cargo artifact");
      return {built,fp};
    });
    let execution;
    if (proof) observed(owner,()=>{
      execution = ++sequence;
      record({event:"launch",owner,kind:"stdio",path:file,source:file,build:proof.built.build,execution,digest:proof.fp.digest});
    });
    const child = Reflect.apply(spawn,this,arguments);
    if (execution) {
      child.once("spawn",()=>observed(owner,()=>{
        const actual = "/proc/" + child.pid + "/exe";
        required(fs.readlinkSync(actual) === file && same(fingerprint(actual,true),proof.fp),
          "spawned stdio executable did not match the Cargo artifact");
        record({event:"exec",owner,kind:"stdio",path:file,source:file,build:proof.built.build,execution,digest:proof.fp.digest});
      }));
      child.once("close",()=>observed(owner,()=>record({event:"cleanup",owner,execution})));
    }
    return child;
  };
  syncBuiltinESMExports();
}
if (process.env.PARALLEL_PARITY_EXECUTABLE_EVIDENCE) observeParityExecutables(process.env.PARALLEL_PARITY_EXECUTABLE_EVIDENCE);

export function verifyParityExecutions(rows, meta, workerCalls) {
  required(Array.isArray(rows) && rows.length > 0, "missing Parity worker executable evidence");
  const builds = new Map(), launches = new Map(), executions = new Map(), cleanups = new Set(), seenSnapshots = new Set();
  const counts = {fixture:0,stdio:0};
  const key = (row,id) => row.owner + "/" + id;
  const eventId = n => Number.isSafeInteger(n) && n > 0;
  const target = (kind,path) => path === join(meta.workspace,"rust-evaluator/target/debug",
    kind === "fixture" ? "examples/evaluate_fixture" : "evaluation_stdio");
  for (const row of rows) {
    required(row && /^\d+:\d+:\d+:\d+$/.test(row.owner) && ["build","launch","exec","cleanup"].includes(row.event),
      "invalid Parity execution observation");
    if (row.event === "cleanup") {
      const id = key(row,row.execution);
      required(executions.has(id) && !cleanups.has(id),"unmatched/duplicate Parity cleanup");
      cleanups.add(id);
      continue;
    }
    required(["fixture","stdio"].includes(row.kind) && eventId(row.build) && digest(row.digest),"invalid Parity executable identity");
    const buildId = key(row,row.build);
    if (row.event === "build") {
      required(!builds.has(buildId) && !launches.has(buildId) && target(row.kind,row.path),"invalid/duplicate Parity worker build path");
      builds.set(buildId,{row,used:false});
      counts[row.kind]++;
      continue;
    }
    const execId = key(row,row.execution), build = builds.get(buildId);
    required(eventId(row.execution) && row.execution > row.build && !executions.has(execId) && !builds.has(execId) &&
      build?.row.kind === row.kind && row.source === build.row.path && row.digest === build.row.digest,
      "unmatched/duplicate Parity executable or digest");
    const launchIdentity = [row.kind,row.path,row.source,row.build,row.digest];
    if (row.event === "exec") {
      required(same(launches.get(execId),launchIdentity),"Parity launch was not observed or changed");
      build.used = true;
      executions.set(execId,[row.kind,row.kind === "fixture" ? "worker-copy" : "cargo-stdio",row.digest]);
      continue;
    }
    required(!launches.has(execId),"duplicate Parity launch");
    if (row.kind === "fixture") {
      const tmp = dirname(dirname(row.path));
      required([meta.osTemp,"/tmp"].includes(tmp) && /^nuinuicad-fixture-parity-[a-zA-Z0-9]{6}$/.test(basename(dirname(row.path))) &&
        basename(row.path) === "evaluate_fixture" && !seenSnapshots.has(row.path),"wrong/reused Parity fixture snapshot path");
      seenSnapshots.add(row.path);
    } else required(row.path === row.source,"wrong Parity stdio spawn path");
    launches.set(execId,launchIdentity);
  }
  for (const kind of Object.keys(counts)) required(counts[kind] > 0 && counts[kind] === workerCalls[kind],
    "Parity observed worker builds do not match Cargo trace: " + kind);
  required([...builds.values()].every(b=>b.used) && cleanups.size === executions.size && launches.size === executions.size,"missing Parity executable use or lifecycle receipt");
  const result = [...executions.values()];
  required(result.some(x=>x[0]==="fixture") && result.some(x=>x[0]==="stdio"),"missing selected Parity route");
  return sorted(result);
}

export function compareParityExecutableEvidence(a,b,ma,mb,want,did) {
  const counts = calls => {
    const r={fixture:0,stdio:0};
    for(const [worker,target,args] of calls) {
      required(worker,"unexpected setup Cargo during Parity");
      if (target === "unset" && args === "build --quiet --manifest-path <workspace>/rust-evaluator/Cargo.toml --example evaluate_fixture ") r.fixture++;
      else if (target === "<workspace>/rust-evaluator/target" &&
        args === "build --quiet --message-format=json-render-diagnostics --manifest-path <workspace>/rust-evaluator/Cargo.toml --bin evaluation_stdio ") r.stdio++;
      else throw new Error("unexpected Parity worker Cargo build");
    }
    return r;
  };
  const left=verifyParityExecutions(a,ma,counts(want)), right=verifyParityExecutions(b,mb,counts(did));
  required(same(left,right),"Parity executable identity/digest/multiplicity differs");
  return {fixtureExecutions:left.filter(x=>JSON.parse(x)[0]==="fixture").length,
    stdioExecutions:left.filter(x=>JSON.parse(x)[0]==="stdio").length,
    executedDigests:[...new Set(left)].map(x=>JSON.parse(x))};
}

export default class ParallelReporter {
  onInit(context) { this.context = context; }
  onTestRunEnd(modules, errors, reason) {
    const root = process.cwd();
    const provisioned = this.context.projects.flatMap(project => keys.flatMap(key => {
      const path = project.getProvidedContext()[key];
      return path ? [{ key, path, digest: hash(path) }] : [];
    }));
    set(join(process.env.PARALLEL_RECEIPT, "vitest.json"), {
      reason, errors: errors.map(e => String(e.message ?? e)), provisioned,
      modules: modules.map(m => {
        const file = relative(root, m.moduleId);
        required(file && !isAbsolute(file) && !file.startsWith("../"), "invalid Vitest module ID");
        return {
          file, project: m.project.name ?? "", state: m.state(),
          cases: [...m.children.allTests()].map(t => [t.id, t.fullName, t.options.mode ?? null, t.result().state])
        };
      })
    });
  }
}

// A trace only; Cargo is always the original real executable.
function cargoWrapper(directory) {
  const realCargo = command("which", ["cargo"]);
  required(isAbsolute(realCargo), "could not identify original Cargo");
  const cargoTrace = join(directory, "cargo.tsv");
  writeFileSync(cargoTrace, "", { flag: "wx" });
  writeFileSync(join(directory, "cargo"), [
    "#!/usr/bin/env bash",
    "set -eu",
    'printf -v args "%q " "$@"',
    'printf "%s\\t%s\\t%s\\t%s\\n" "${VITEST_WORKER_ID:-none}" "${VITEST_POOL_ID:-none}" "${CARGO_TARGET_DIR:-unset}" "$args" >> "$PARALLEL_CARGO_TRACE"',
    'exec "$PARALLEL_REAL_CARGO" "$@"',
    ""
  ].join("\n"), { flag: "wx", mode: 0o755 });
  return { realCargo, cargoTrace };
}

function collect(phase, executable, args) {
  const part = process.env.PARALLEL_PROOF_PART;
  const proof = process.env.RUNNER_TEMP && join(process.env.RUNNER_TEMP, "parallel-ci-proof");
  const tester = process.env.GITHUB_SHA;
  required((part === "baseline" || part in policy) && proof && executable, "invalid receipt route");
  required([...new Set(Object.values(policy).flat()), "dsl"].includes(phase), "invalid receipt phase");
  const directory = join(proof, phase);
  mkdirSync(proof, { recursive: true });
  mkdirSync(directory); // No stale or overwritten evidence.
  const workspace = process.cwd();
  required(tester === command("git", ["rev-parse", "HEAD"]), "not the exact tested checkout");
  const useVitest = phase === "full" || phase === "parity";
  const traceCargo = useVitest || phase === "prebuild" || phase === "lifecycle";
  const wrapped = traceCargo ? cargoWrapper(directory) : null;
  const receipt = {
    part, phase, tested: tester, tree: command("git", ["rev-parse", "HEAD^{tree}"]),
    head: process.env.PARALLEL_PROOF_HEAD, base: process.env.PARALLEL_PROOF_BASE,
    run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
    image: "ubuntu-24.04", reportedImage: process.env.ImageOS ?? "", os: process.env.RUNNER_OS, arch: process.env.RUNNER_ARCH,
    node: process.version,
    rust: phase === "lifecycle" || phase === "dsl" ? null : command("rustc", ["--version"]),
    nextest: phase === "nextest" ? command("cargo", ["nextest", "--version"]) : null,
    locks: [hash("package-lock.json"), hash("rust-evaluator/Cargo.toml")],
    rustLockBefore: phase !== "lifecycle" && phase !== "dsl" && existsSync("rust-evaluator/Cargo.lock") ? hash("rust-evaluator/Cargo.lock") : null,
    workspace, temp: process.env.RUNNER_TEMP, osTemp: tmpdir(),
    argv: [executable, ...args], start: Date.now()
  };
  const logRequired = phase === "doctest" || phase === "nextest" || phase === "lifecycle";
  const reporterArgs = useVitest
    ? [...args, "--", "--reporter=default", "--reporter=./scripts/ci/verifyParallelCi.mjs"] : args;
  const result = spawnSync(executable, reporterArgs, {
    stdio: logRequired ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: logRequired ? "utf8" : null,
    maxBuffer: 32 * 1024 * 1024,
    env: {
      ...process.env, PARALLEL_RECEIPT: directory,
      ...(phase === "parity" ? {
        PARALLEL_PARITY_EXECUTABLE_EVIDENCE: join(directory,"parity-executables.jsonl"),
        NODE_OPTIONS: [process.env.NODE_OPTIONS, "--import=" + import.meta.url].filter(Boolean).join(" "),
      } : {}),
      ...(wrapped ? {
        PATH: directory + ":" + process.env.PATH,
        PARALLEL_REAL_CARGO: wrapped.realCargo, PARALLEL_CARGO_TRACE: wrapped.cargoTrace,
        // A caller's explicit CARGO choice is not overridden.
      } : {})
    }
  });
  if (logRequired) {
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    writeFileSync(join(directory, "test.log"), (result.stdout ?? "") + "\n" + (result.stderr ?? ""));
  }
  const snapshotReceipt = join(directory, "vitest.json");
  const snapshots = existsSync(snapshotReceipt) ? get(snapshotReceipt).provisioned : [];
  const xmlNames = phase === "lifecycle" ? Array.from({ length: 20 }, (_, i) => "lifecycle-stress-" + (i+1) + ".xml")
    : phase === "nextest" ? ["rust-evaluator.xml"] : useVitest ? [phase === "full" ? "full-node.xml" : "parity.xml"] : [];
  for (const xml of xmlNames) {
    const input = join(receipt.temp, xml);
    if (existsSync(input)) copyFileSync(input, join(directory, xml));
  }
  set(join(directory, "run.json"), { ...receipt, end: Date.now(), status: result.status, signal: result.signal,
    error: result.error?.message ?? null,
    rustLockAfter: phase !== "lifecycle" && phase !== "dsl" && existsSync("rust-evaluator/Cargo.lock") ? hash("rust-evaluator/Cargo.lock") : null,
    cleanup: snapshots.every(snapshot => !existsSync(dirname(snapshot.path))) });
  if (result.error) console.error(result.error.message);
  if (result.status === 0) {
    required(xmlNames.every(n => existsSync(join(directory, n))), "missing exact command JUnit");
    if (useVitest) required(existsSync(snapshotReceipt), "missing Vitest executed receipts");
  }
  process.exitCode = result.status ?? 1;
}

const canonicalRoot = (s, meta) => s.replaceAll(meta.workspace + "/", "<workspace>/")
  .replaceAll(meta.temp + "/", "<runner-temp>/");

function readCargo(path, r) {
  return readFileSync(path, "utf8").split("\n").filter(Boolean).map(line => {
    const [w, p, target, args, extra] = line.split("\t");
    required(w && p && target && args && extra === undefined, "malformed Cargo trace");
    const worker = w !== "none" || p !== "none";
    const arg = canonicalRoot(args, r);
    // Known current-source #1535 invocation; only its mkdtemp nonce is nonsemantic.
    const identity = worker && r.os === "Linux" && /^\/tmp\/nuinuicad-issue1535-rust-[a-zA-Z0-9]{6}$/.test(target) &&
      arg === "build --quiet --message-format=json-render-diagnostics --manifest-path <workspace>/rust-evaluator/Cargo.toml --bin evaluation_stdio "
      ? "/tmp/nuinuicad-issue1535-rust-<mkdtemp>" : canonicalRoot(target, r);
    return [worker, identity, arg];
  });
}

export function compareCargoObservations(want, did, phase) {
  for (const rows of [want, did]) required(Array.isArray(rows) && rows.every(call =>
    call.length === 3 && typeof call[0] === "boolean" && call[1] && call[2]), "malformed Cargo observations");
  for (const worker of [true, false]) {
    const subset = calls => sorted(calls.filter(x => x[0] === worker));
    required(same(subset(want), subset(did)), (worker ? "worker" : "setup") + " Cargo multiset differs: " + phase);
  }
  return {workerCargo: want.filter(x => x[0]).length, setupCargo: want.filter(x => !x[0]).length};
}

export function compareVitestPhase(a,b,ma,mb,phase) {
  const v = compareVitest(get(join(a,"vitest.json")),get(join(b,"vitest.json")),phase);
  if (phase === "full") required(v.snapshots.length === keys.length && keys.every(key=>v.snapshots.some(x=>x[0]===key)),
    "missing selected Full Node real Rust evidence");
  else required(phase === "parity" && v.snapshots.length === 0,"unexpected Parity global setup snapshots");
  const want=readCargo(join(a,"cargo.tsv"),ma), did=readCargo(join(b,"cargo.tsv"),mb);
  const calls=compareCargoObservations(want,did,phase);
  if (phase === "full") {
    required(calls.setupCargo > 0 && calls.workerCargo > 0,"missing Full Node Cargo provenance");
    return {...v,...calls};
  }
  const rows = dir => {
    const path=join(dir,"parity-executables.jsonl");
    required(existsSync(path),"missing Parity worker executable evidence");
    return readFileSync(path,"utf8").trim().split("\n").map(line=>JSON.parse(line));
  };
  return {...v,...calls,...compareParityExecutableEvidence(rows(a),rows(b),ma,mb,want,did)};
}

export function compareVitest(left, right, phase) {
  const observations = [left, right].map(v => {
    required(v.reason === "passed" && Array.isArray(v.errors) && v.errors.length === 0, "Vitest exit/unhandled failure: " + phase);
    required(Array.isArray(v.modules) && v.modules.length > 0, "missing Vitest modules: " + phase);
    const files = new Set();
    const testModules = v.modules.map(m => {
      const id = JSON.stringify([m.project, m.file]);
      required(!files.has(id) && ["passed", "skipped"].includes(m.state) && Array.isArray(m.cases), "duplicate/invalid module");
      files.add(id);
      for (const c of m.cases) required(c[0] && c[1] && ["passed", "skipped"].includes(c[3]), "invalid case status/identity");
      required(m.state === "skipped" || m.cases.length > 0, "empty passed module");
      return [id, m.state, sorted(m.cases)];
    });
    required(v.modules.some(m => m.cases.some(c => c[3] === "passed")), "no completed actual cases");
    const snapshots = v.provisioned.map(s => {
      required(isAbsolute(s.path) && keys.includes(s.key) && digest(s.digest), "invalid executable snapshot");
      return [s.key, s.digest];
    });
    return { modules: sorted(testModules), snapshots: sorted(snapshots), cases: v.modules.reduce((n, m) => n + m.cases.length, 0) };
  });
  required(same(observations[0].modules, observations[1].modules), "Vitest identity/multiplicity/status differs: " + phase);
  required(same(observations[0].snapshots, observations[1].snapshots), "real Rust snapshot differs: " + phase);
  return { modules: observations[0].modules.length, cases: observations[0].cases,
    snapshots: observations[0].snapshots.map(x => JSON.parse(x)) };
}

// Parse existing ordered testcase evidence, including multiplicity and skips.
function xmlCases(path) {
  const text = command("python3", ["-c", `
import json, sys, xml.etree.ElementTree as E
r=E.parse(sys.argv[1])
assert not list(r.iter("failure")) and not list(r.iter("error"))
ts=[(x.attrib.get("classname"),x.attrib["name"],"skipped" if x.find("skipped") is not None else "passed")
    for x in r.iter("testcase")]
assert ts
print(json.dumps(ts))
`, path]);
  return sorted(JSON.parse(text));
}

export function compareReceipts(a, b, expected, lane, phase, template) {
  for (const [r, part] of [[a, "baseline"], [b, lane]]) {
    required(r.part === part && r.phase === phase, "wrong proof lane/step");
    required(gitSha(r.tree) && ["tested", "head", "base", "run", "attempt"].every(k => r[k] === expected[k]), "wrong proof revision/run/attempt");
    required(r.os === "Linux" && r.image === "ubuntu-24.04" && r.arch && r.locks?.length === 2 && r.locks.every(digest), "missing runner/toolchain provenance");
    required(r.status === 0 && r.signal === null && r.error === null && r.cleanup === true, "command failure or missing cleanup: " + phase);
    required(Number.isSafeInteger(r.start) && Number.isSafeInteger(r.end) && r.end >= r.start, "missing phase timing");
    required(same(template, r.argv), "unexpected command argument: " + phase);
    if (["check","nextest","doctest","clippy","prebuild","full","parity"].includes(phase))
      required(digest(r.rustLockAfter), "missing effective Rust lock resolution: " + phase);
  }
  required(["tree", "os", "image", "reportedImage", "arch", "node", "rust", "nextest", "locks", "rustLockAfter"].every(k => same(a[k], b[k])), "different candidate/base environment");
  return { baselineMs: a.end-a.start, candidateMs: b.end-b.start };
}

export function nextestSkipEvidence(log, executedCount) {
  const plain = log.replace(/\x1b\[[0-9;]*m/g, "");
  const summary = plain.match(/Summary\s+\[.*?\]\s+(\d+) tests run: (\d+) passed, (\d+) skipped/);
  required(summary && Number(summary[1]) === executedCount && summary[1] === summary[2], "nextest execution count unproven");
  // The runner emits the same skip rows again in its final-status recap. Only
  // the stream leading up to the actual run summary accounts for each skip once.
  const skipped = [...plain.slice(0, summary.index).matchAll(/^\s*SKIP\s+\[[^\]]*\]\s+\([^)]*\)\s+(.+?)\s*$/gm)].map(m => m[1]);
  required(skipped.length === Number(summary[3]), "nextest skipped-case identities unproven");
  return skipped.sort();
}

export function verifyLifecycleLog(log) {
  required(log.includes("[lifecycle-stress] passed 20/20 iterations") &&
    same([...log.matchAll(/\[lifecycle-stress\] iteration (\d+)\/20/g)].map(m=>Number(m[1])), Array.from({length:20},(_,j)=>j+1)),
  "missing lifecycle iteration");
}

const commands = {
  fmt: ["cargo", "fmt", "--manifest-path", "rust-evaluator/Cargo.toml", "--check"],
  check: ["cargo", "check", "--manifest-path", "rust-evaluator/Cargo.toml"],
  nextest: ["node", "scripts/ci/runNextestWithJunit.mjs", "rust-evaluator.xml", "--manifest-path", "rust-evaluator/Cargo.toml"],
  doctest: ["cargo", "test", "--locked", "--manifest-path", "rust-evaluator/Cargo.toml", "--doc"],
  clippy: ["cargo", "clippy", "--manifest-path", "rust-evaluator/Cargo.toml", "--all-targets", "--", "-D", "warnings"],
  prebuild: ["bash", "-c", 'cargo build --quiet --manifest-path rust-evaluator/Cargo.toml "$@"', "--", "--example", "evaluate_fixture", "--bin", "evaluation_stdio"],
  full: ["npm", "test"],
  lifecycle: ["npm", "run", "test:stress:lifecycle"],
  parity: ["npm", "run", "test:parity"],
  dsl: ["npm", "run", "docs:dsl:check"]
};

function compare(dirs, classifierFile) {
  const classification = get(classifierFile);
  const lanes = selectLanes(classification.result, classification.flags);
  const expected = { tested: process.env.GITHUB_SHA, head: process.env.PARALLEL_PROOF_HEAD,
    base: process.env.PARALLEL_PROOF_BASE, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT };
  required(["tested","head","base"].every(k=>gitSha(expected[k])) && /^[1-9][0-9]*$/.test(expected.run) &&
    /^[1-9][0-9]*$/.test(expected.attempt), "missing expected attempt identity");
  required(lanes.rust && lanes.full && lanes.lifecycle && lanes.parity && dirs.length === 5, "expected all four lanes for Slice 1");
  const [baseline, ...rest] = dirs;
  const metrics = {};
  let tree;
  for (const [i, [lane, phases]] of Object.entries(policy).entries()) {
    for (const p of phases.concat(lane === "parity" && lanes.dsl ? ["dsl"] : [])) {
      const a = join(baseline, p), b = join(rest[i], p);
      const started = get(join(a, "run.json")), ended = get(join(b, "run.json"));
      const timing = compareReceipts(started, ended, expected, lane, p, commands[p]);
      tree ??= started.tree;
      required(tree === started.tree, "cross-phase tree mismatch");
      const item = metrics[lane + ":" + p] = timing;
      if (p === "full" || p === "parity") {
        Object.assign(item,compareVitestPhase(a,b,started,ended,p));
      } else if (p === "prebuild") {
        const want = readCargo(join(a, "cargo.tsv"), started);
        const did = readCargo(join(b, "cargo.tsv"), ended);
        required(want.length === 1 && !want[0][0] && same(want, did), "prebuild trace mismatch");
        item.cargo = did.length;
      } else if (p === "nextest") {
        const sa = xmlCases(join(a, "rust-evaluator.xml")), sb = xmlCases(join(b, "rust-evaluator.xml"));
        required(same(sa, sb), "nextest identity/status mismatch");
        const skipped = [[a, sa], [b, sb]].map(([dir, cases]) =>
          nextestSkipEvidence(readFileSync(join(dir, "test.log"), "utf8"), cases.length));
        required(same(...skipped), "nextest skipped-case identity mismatch");
        item.skipped = skipped[0].length;
        item.cases = sa.length;
      } else if (p === "doctest") {
        const results = dir => {
          const s = readFileSync(join(dir, "test.log"), "utf8");
          const rows = [...s.matchAll(/^test (.*?) \.\.\. (ok|ignored)$/gm)].map(m=>[m[1],m[2]]);
          const end = s.match(/test result: ok\. (\d+) passed; 0 failed; (\d+) ignored/);
          required(end && rows.length === Number(end[1]) + Number(end[2]), "doctest incompleteness");
          return sorted(rows);
        };
        const x = results(a), y = results(b);
        required(same(x, y), "doctest identity/status mismatch");
        item.cases = x.length;
      } else if (p === "lifecycle") {
        verifyLifecycleLog(readFileSync(join(a, "test.log"),"utf8"));
        verifyLifecycleLog(readFileSync(join(b, "test.log"),"utf8"));
        required(readCargo(join(a,"cargo.tsv"), started).length === 0 && readCargo(join(b,"cargo.tsv"), ended).length === 0,
          "unexpected Cargo in lifecycle lane");
        for (let idx=1;idx<=20;idx++) {
          const file = "lifecycle-stress-"+idx+".xml";
          required(same(xmlCases(join(a,file)),xmlCases(join(b,file))), "lifecycle identity/status mismatch at "+idx);
        }
        item.iterations = 20;
      }
    }
  }
  console.log(JSON.stringify({expected, tree, flags:classification.flags, metrics},null,2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [mode, step, ...args] = process.argv.slice(2);
  try {
    if (mode === "collect") collect(step, args[0], args.slice(1));
    else if (mode === "compare") compare(args, step);
    else throw new Error("expected collect or compare");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

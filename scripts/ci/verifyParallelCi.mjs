import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
    workspace, temp: process.env.RUNNER_TEMP,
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
        const v = compareVitest(get(join(a, "vitest.json")), get(join(b, "vitest.json")), p);
        required(v.snapshots.length > 0 && (p !== "full" || keys.every(key=>v.snapshots.some(x=>x[0]===key))), "missing selected real Rust evidence");
        const want = readCargo(join(a, "cargo.tsv"), started);
        const did = readCargo(join(b, "cargo.tsv"), ended);
        const calls = compareCargoObservations(want, did, p);
        required(calls.setupCargo > 0 && (p !== "full" || calls.workerCargo > 0), "expected actual Cargo provenance is absent: " + p);
        Object.assign(item, v, calls);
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

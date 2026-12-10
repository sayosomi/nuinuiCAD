import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const parts = ["baseline", "1", "2", "3"];
const snapshotKeys = ["rustStdioParityBinaryPath", "rustFixtureParityBinaryPath"];
const file = (directory, name) => join(directory, name);
const read = (directory, name) => JSON.parse(readFileSync(file(directory, name), "utf8"));
const write = (directory, name, data) =>
  writeFileSync(file(directory, name), JSON.stringify(data) + "\n", { flag: "wx" });

const requireProof = (condition, message) => {
  if (!condition) throw new Error(message);
};
const nonempty = (value) => typeof value === "string" && value.length > 0;
const finiteMs = (value) => Number.isSafeInteger(value) && value >= 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const command = (name, args) => execFileSync(name, args, { encoding: "utf8" }).trim();
const digest = (value) => createHash("sha256").update(value).digest("hex");
const repoRelative = (root, name) => {
  const path = relative(root, name);
  requireProof(path && !isAbsolute(path) && !path.startsWith("../"), "test outside repository: " + name);
  return path;
};

// Public Vitest reporter API. Unlike the JSON reporter, onTestRunEnd also
// receives unhandled errors. Record actual case IDs rather than the planned
// file list or the counts printed in the console.
export default class FullNodeShardProof {
  onInit(context) {
    this.context = context;
  }

  onTestRunEnd(modules, errors, reason) {
    const root = process.cwd();
    const directory = process.env.NUINUICAD_SHARD_PROOF_DIRECTORY;
    requireProof(nonempty(directory), "missing proof directory");
    const projects = this.context.projects;
    const provisioned = projects.flatMap(project => {
      const provided = project.getProvidedContext();
      return snapshotKeys.flatMap(key => {
        const path = provided[key];
        if (!path) return [];
        const bytes = readFileSync(path);
        return [{ key, path, sha256: digest(bytes) }];
      });
    });
    write(directory, "results.json", {
      shard: this.context.config.shard
        ? { index: this.context.config.shard.index, count: this.context.config.shard.count }
        : null,
      reason,
      errors: errors.map(error => ({ message: error.message ?? String(error), stack: error.stack ?? "" })),
      provisioned,
      modules: modules.map(module => ({
        project: module.project.name ?? "",
        file: repoRelative(root, module.moduleId),
        state: module.state(),
        cases: [...module.children.allTests()].map(test => ({
          id: test.id, name: test.fullName, mode: test.options.mode, state: test.result().state
        }))
      }))
    });
  }
}

function runCapture() {
  const part = process.env.FULL_NODE_PROOF_PART;
  const path = process.env.FULL_NODE_PROOF_DIRECTORY;
  requireProof(parts.includes(part) && nonempty(path), "invalid proof part or destination");
  const directory = resolve(path);
  // A new proof directory is mandatory. A rerun must never inherit old artifacts.
  mkdirSync(directory);
  const workspace = process.cwd();
  const tested = command("git", ["rev-parse", "HEAD"]);
  const workflow = process.env.GITHUB_SHA;
  requireProof(tested === workflow, "checkout is not the workflow tested SHA");
  const realCargo = command("which", ["cargo"]);
  requireProof(isAbsolute(realCargo), "unable to pin the real Cargo executable");
  const trace = file(directory, "cargo.tsv");
  writeFileSync(trace, "", { flag: "wx" });
  writeFileSync(file(directory, "cargo"), [
    "#!/usr/bin/env bash",
    "set -eu",
    'printf -v arguments "%q " "$@"',
    'printf "%s\\t%s\\t%s\\t%s\\n" "${VITEST_WORKER_ID:-none}" "${VITEST_POOL_ID:-none}" "${CARGO_TARGET_DIR:-unset}" "$arguments" >> "$NUINUICAD_SHARD_PROOF_CARGO_TRACE"',
    'exec "$NUINUICAD_SHARD_PROOF_REAL_CARGO" "$@"',
    ""
  ].join("\n"), { flag: "wx", mode: 0o755 });

  const runner = {
    os: process.env.RUNNER_OS, arch: process.env.RUNNER_ARCH, image: process.env.FULL_NODE_PROOF_IMAGE,
    reportedImage: process.env.ImageOS ?? "",
    node: process.version, rust: command("rustc", ["--version"]), cargo: command(realCargo, ["--version"]),
    vitest: read(join(workspace, "node_modules", "vitest"), "package.json").version,
    lock: digest(readFileSync("package-lock.json")),
    performance: process.env.VITE_RUN_PERFORMANCE_GATES ?? "",
    benchmark: process.env.VITE_RUN_BENCHMARK_SUITES ?? "",
    ci: process.env.CI ?? ""
  };
  const startedMs = Date.now();
  const args = ["test", "--", "--reporter=default", "--reporter=./scripts/ci/verifyFullNodeShards.mjs"];
  if (part !== "baseline") args.push("--shard=" + part + "/3");
  const run = spawnSync("npm", args, {
    stdio: "inherit",
    env: {
      ...process.env,
      PATH: directory + ":" + process.env.PATH,
      NUINUICAD_SHARD_PROOF_DIRECTORY: directory,
      NUINUICAD_SHARD_PROOF_CARGO_TRACE: trace,
      NUINUICAD_SHARD_PROOF_REAL_CARGO: realCargo
    }
  });
  const endedMs = Date.now();
  const resultFile = file(directory, "results.json");
  const provided = existsSync(resultFile) ? read(directory, "results.json").provisioned : [];
  const snapshotsRemoved = provided.every(snapshot => !existsSync(snapshot.path));
  write(directory, "run.json", {
    part, tested, tree: command("git", ["rev-parse", "HEAD^{tree}"]),
    head: process.env.FULL_NODE_PROOF_HEAD, base: process.env.FULL_NODE_PROOF_BASE,
    runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT, runner,
    workspace, temp: process.env.RUNNER_TEMP ?? "", startedMs, endedMs,
    status: run.status, signal: run.signal, error: run.error?.message ?? null,
    snapshotsRemoved
  });
  const junit = process.env.VITEST_JUNIT_OUTPUT_FILE;
  if (junit && existsSync(junit)) writeFileSync(file(directory, "run.xml"), readFileSync(junit), { flag: "wx" });
  if (run.error) console.error(run.error.message);
  requireProof(existsSync(resultFile) && snapshotsRemoved && (run.status !== 0 || existsSync(file(directory, "run.xml"))),
    "missing executed test/JUnit evidence or leaked Rust snapshot");
  process.exitCode = run.status ?? 1;
}

const readCargo = (directory, run) => {
  const lines = readFileSync(file(directory, "cargo.tsv"), "utf8").split("\n").filter(Boolean);
  const calls = lines.map(line => {
    const [worker, pool, target, args, extra] = line.split("\t");
    requireProof(nonempty(worker) && nonempty(pool) && nonempty(target) && nonempty(args) && extra === undefined,
      "malformed Cargo evidence: " + run.part);
    const canonical = value => value
      .replaceAll(run.workspace + "/", "<workspace>/")
      .replaceAll(run.temp ? run.temp + "/" : "\u0000", "<runner-temp>/");
    const isWorker = worker !== "none" || pool !== "none";
    const command = canonical(args);
    // The existing #1535 suite allocates one fresh Cargo target with mkdtemp.
    // Normalize only that invocation's nonce, not other targets, commands or counts.
    const targetIdentity = isWorker && run.runner?.os === "Linux" &&
      /^\/tmp\/nuinuicad-issue1535-rust-[a-zA-Z0-9]{6}$/.test(target) &&
      command === "build --quiet --message-format=json-render-diagnostics --manifest-path <workspace>/rust-evaluator/Cargo.toml --bin evaluation_stdio "
      ? "/tmp/nuinuicad-issue1535-rust-<mkdtemp>"
      : canonical(target);
    return { worker: isWorker, call: JSON.stringify([targetIdentity, command]) };
  });
  return calls;
};

export function readProof(directory) {
  const run = read(directory, "run.json");
  const result = read(directory, "results.json");
  const cargo = readCargo(directory, run);
  requireProof(nonempty(readFileSync(file(directory, "run.xml"), "utf8").trim()), "empty JUnit evidence: " + run.part);
  return { run, result, cargo };
}

const sha = (x) => /^[a-f0-9]{40}$/.test(x ?? "");
const integerText = (x) => /^[1-9][0-9]*$/.test(x ?? "");
const moduleKey = item => JSON.stringify([item.project, item.file]);
const increment = (counts, key) => counts.set(key, (counts.get(key) ?? 0) + 1);
const caseKey = test => JSON.stringify([test.id, test.name, test.mode ?? null, test.state]);

function collectModules(result, part) {
  requireProof(Array.isArray(result.modules) && result.modules.length > 0, "empty executed modules: " + part);
  const modules = new Map();
  for (const m of result.modules) {
    requireProof(typeof m.project === "string" && nonempty(m.file) && !isAbsolute(m.file) &&
      !m.file.startsWith("../") && ["passed", "skipped"].includes(m.state) && Array.isArray(m.cases),
    "invalid test module: " + m?.file);
    requireProof(m.state === "skipped" || m.cases.length > 0, "missing cases: " + m.file);
    const key = moduleKey(m);
    requireProof(!modules.has(key), "duplicate file in " + part + ": " + m.file);
    const cases = new Map();
    for (const test of m.cases) {
      requireProof(nonempty(test.id) && nonempty(test.name) && ["passed", "skipped"].includes(test.state),
        "invalid or unfinished test in " + m.file);
      increment(cases, caseKey(test));
    }
    modules.set(key, { state: m.state, cases });
  }
  requireProof([...modules.values()].some(m => m.cases.size > 0), "no executed case evidence: " + part);
  return modules;
}

const diffMultiset = (x, y) => [...new Set([...x.keys(), ...y.keys()])]
  .filter(key => (x.get(key) ?? 0) !== (y.get(key) ?? 0));
const compactCargo = (calls, worker) => {
  const counts = new Map();
  for (const c of calls) {
    requireProof(typeof c.worker === "boolean" && nonempty(c.call), "invalid Cargo record");
    if (c.worker === worker) increment(counts, c.call);
  }
  return counts;
};

export function compareProofs(observations, expected) {
  requireProof(observations.length === parts.length, "exactly four observations required");
  const seen = new Set();
  const normalized = observations.map(({ run, result, cargo }) => {
    requireProof(parts.includes(run.part) && !seen.has(run.part), "wrong or duplicate proof part: " + run.part);
    seen.add(run.part);
    requireProof(sha(run.tested) && sha(run.tree) && sha(run.head) && sha(run.base) &&
      integerText(run.runId) && integerText(run.attempt) &&
      ["runId", "attempt", "tested", "head", "base"].every(key => run[key] === expected[key]),
    "wrong run, attempt, checkout, or PR revision: " + run.part);
    requireProof(run.runner?.os === "Linux" && run.runner.image === "ubuntu-24.04" &&
      ["arch", "node", "rust", "cargo", "vitest", "lock"].every(key => nonempty(run.runner[key])) &&
      run.runner.vitest === "4.1.9", "wrong runner or toolchain evidence: " + run.part);
    requireProof(run.status === 0 && run.signal === null && run.error === null,
      "test process did not succeed: " + run.part);
    requireProof(result.reason === "passed" && Array.isArray(result.errors) && result.errors.length === 0,
      "test-run failure or unhandled errors: " + run.part);
    const expectedShard = run.part === "baseline" ? null : { index: Number(run.part), count: 3 };
    requireProof(same(result.shard, expectedShard), "wrong reported executable shard: " + run.part);
    requireProof(finiteMs(run.startedMs) && finiteMs(run.endedMs) && run.endedMs >= run.startedMs,
      "missing test timing: " + run.part);
    requireProof(run.snapshotsRemoved === true && Array.isArray(result.provisioned) && Array.isArray(cargo),
      "missing runtime provenance: " + run.part);
    const provisioned = new Set(result.provisioned.map(snapshot => {
      requireProof(snapshotKeys.includes(snapshot.key) && isAbsolute(snapshot.path) &&
        /^[a-f0-9]{64}$/.test(snapshot.sha256 ?? ""), "invalid Rust snapshot evidence: " + run.part);
      return snapshot.key;
    }));
    requireProof(snapshotKeys.every(key => provisioned.has(key)), "missing existing Rust preprovisioning: " + run.part);
    return { run, result, cargo, modules: collectModules(result, run.part) };
  });
  const baseline = normalized.find(o => o.run.part === "baseline");
  const shards = normalized.filter(o => o.run.part !== "baseline");
  const union = new Map();
  for (const shard of shards) {
    requireProof(shard.run.tree === baseline.run.tree && same(shard.run.runner, baseline.run.runner),
      "tested trees or runner toolchains differ: " + shard.run.part);
    for (const [key, m] of shard.modules) {
      requireProof(!union.has(key), "file ran in multiple shards: " + key);
      union.set(key, m);
    }
  }
  for (const key of union.keys()) requireProof(baseline.modules.has(key), "unexpected test file: " + key);
  for (const [key, m] of baseline.modules) {
    const actual = union.get(key);
    requireProof(actual, "missing test file: " + key);
    requireProof(actual.state === m.state && diffMultiset(m.cases, actual.cases).length === 0,
      "test identity, multiplicity, or status differs: " + key);
  }
  const baselineWorker = compactCargo(baseline.cargo, true);
  const shardWorker = compactCargo(shards.flatMap(s => s.cargo), true);
  for (const [call, count] of shardWorker) {
    requireProof(count <= (baselineWorker.get(call) ?? 0), "new or increased worker Cargo call: " + call);
  }
  // A missing legacy call is also worth investigating at the experiment gate.
  requireProof(diffMultiset(baselineWorker, shardWorker).length === 0, "worker Cargo call distribution changed");
  return {
    tested: expected.tested, testModules: baseline.modules.size,
    testCases: [...baseline.modules.values()].reduce((n, m) => n + [...m.cases.values()].reduce((a, b) => a + b, 0), 0),
    measurements: normalized.map(({ run, cargo, modules }) => ({
      part: run.part, modules: modules.size, testCommandMs: run.endedMs - run.startedMs,
      workerCargo: cargo.filter(c => c.worker).length, setupCargo: cargo.filter(c => !c.worker).length
    }))
  };
}

function compareCapture(directories) {
  const expected = {
    runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
    tested: process.env.GITHUB_SHA, head: process.env.FULL_NODE_PROOF_HEAD, base: process.env.FULL_NODE_PROOF_BASE
  };
  requireProof(directories.length === parts.length, "exactly four proof directories required");
  const report = compareProofs(directories.map(readProof), expected);
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [mode, ...args] = process.argv.slice(2);
    if (mode === "run" && args.length === 0) runCapture();
    else if (mode === "compare") compareCapture(args);
    else throw new Error("expected run or compare");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareProofs, readProof } from "./verifyFullNodeShards.mjs";

const hex = (c, length = 40) => c.repeat(length);
const expected = { runId: "100", attempt: "2", head: hex("a"), base: hex("b"), tested: hex("c") };
const runtime = {
  os: "Linux", arch: "X64", image: "ubuntu-24.04", reportedImage: "ubuntu24", node: "v24.13.0",
  rust: "rustc 1.90.0", cargo: "cargo 1.90.0", vitest: "4.1.9", lock: hex("d", 64),
  performance: "", benchmark: "", ci: "true"
};
const item = (id, state = "passed") => ({ id, name: "suite > repeated parameter", mode: "run", state });
const observed = [
  { project: "", file: "src/a.test.ts", state: "passed", cases: [item("11"), item("12")] },
  { project: "", file: "src/b.test.ts", state: "passed", cases: [item("21"), item("22", "skipped")] },
  { project: "", file: "test/c.test.ts", state: "passed", cases: [item("31")] },
  { project: "", file: "test/intentional.test.ts", state: "skipped", cases: [] }
];
const worker = (call) => ({ worker: true, call });
const setup = (call) => ({ worker: false, call });
const part = (name, modules, cargo) => ({
  run: {
    ...expected, part: name, tree: hex("e"), runner: runtime,
    workspace: "/work/tree", temp: "/runner/temp",
    startedMs: 100, endedMs: name === "baseline" ? 850 : 550,
    status: 0, signal: null, error: null, snapshotsRemoved: true
  },
  result: {
    shard: name === "baseline" ? null : { index: Number(name), count: 3 },
    reason: "passed", errors: [], modules,
    provisioned: [
      { key: "rustStdioParityBinaryPath", path: "/tmp/immutable-evaluator/evaluation_stdio", sha256: hex("a", 64) },
      { key: "rustFixtureParityBinaryPath", path: "/tmp/immutable-fixture/evaluate_fixture", sha256: hex("b", 64) }
    ]
  },
  cargo
});
const fixture = () => [
  part("baseline", observed, [setup("prebuild"), worker("legacy"), worker("legacy"), worker("other")]),
  part("1", [observed[0]], [setup("prebuild"), worker("legacy")]),
  part("2", [observed[1], observed[3]], [setup("prebuild"), worker("legacy")]),
  part("3", [observed[2]], [setup("prebuild"), worker("other")])
].map(observation => structuredClone(observation));

test("compares actual files and case IDs, including repeated names, skip and existing Cargo", () => {
  const result = compareProofs(fixture(), expected);
  assert.equal(result.testModules, 4);
  assert.equal(result.testCases, 5);
  assert.deepEqual(result.measurements.map(x => [x.part, x.workerCargo, x.setupCargo]), [
    ["baseline", 3, 1], ["1", 1, 1], ["2", 1, 1], ["3", 1, 1]
  ]);
});
for (const [name, modify, pattern] of [
  ["missing observation", x => x.pop(), /exactly four/],
  ["duplicate shard", x => x[3].run.part = "2", /wrong or duplicate/],
  ["wrong shard from reporter", x => x[3].result.shard.index = 2, /wrong reported/],
  ["wrong attempt", x => x[0].run.attempt = "1", /wrong run, attempt/],
  ["wrong tested SHA", x => x[1].run.tested = hex("0"), /wrong run, attempt/],
  ["wrong tested tree", x => x[2].run.tree = hex("0"), /tested trees/],
  ["failed exit", x => x[2].run.status = 1, /process did not succeed/],
  ["unhandled error", x => x[2].result.errors.push({ message: "boom" }), /unhandled/],
  ["empty evidence", x => x[2].result.modules = [], /empty executed/],
  ["missing file", x => x[2].result.modules.pop(), /missing test file/],
  ["unexpected file", x => x[1].result.modules[0].file = "new.test.ts", /unexpected test file/],
  ["duplicate file across shards", x => x[2].result.modules.push(structuredClone(x[1].result.modules[0])), /multiple shards/],
  ["missing repeated-name case", x => x[1].result.modules[0].cases.pop(), /multiplicity/],
  ["duplicate case changes multiplicity", x => x[1].result.modules[0].cases.push(item("12")), /multiplicity/],
  ["unexpected test ID at the same count", x => x[1].result.modules[0].cases[1].id = "99", /identity/],
  ["different case status", x => x[2].result.modules[0].cases[1].state = "passed", /status/],
  ["new worker Cargo call", x => x[2].cargo.push(worker("new")), /new or increased/],
  ["missing worker Cargo call", x => x[2].cargo.pop(), /distribution changed/],
  ["unproven provisioning", x => x[2].result.provisioned.pop(), /missing existing Rust/],
  ["missing teardown", x => x[2].run.snapshotsRemoved = false, /missing runtime provenance/]
]) {
  test("rejects " + name, () => {
    const sample = fixture();
    modify(sample);
    assert.throws(() => compareProofs(sample, expected), pattern);
  });
}

test("fails closed on missing or malformed on-disk evidence and normalizes runner paths", () => {
  const directory = mkdtempSync(join(tmpdir(), "nui-proof-test-"));
  const missing = join(directory, "absent");
  try {
    mkdirSync(missing);
    assert.throws(() => readProof(missing), /ENOENT/);

    const sample = fixture()[0];
    const save = (name, input) => writeFileSync(join(directory, name), input);
    save("run.json", JSON.stringify(sample.run));
    save("results.json", JSON.stringify(sample.result));
    assert.throws(() => readProof(directory), /ENOENT/);
    save("cargo.tsv", "0\t1\t/work/tree/target\tbuild --manifest-path /work/tree/rust-evaluator/Cargo.toml\n");
    assert.throws(() => readProof(directory), /ENOENT/);
    save("run.xml", "<testsuites/>");
    assert.deepEqual(readProof(directory).cargo, [{
      worker: true, call: JSON.stringify(["<workspace>/target", "build --manifest-path <workspace>/rust-evaluator/Cargo.toml"])
    }]);
    save("cargo.tsv", "broken");
    assert.throws(() => readProof(directory), /malformed Cargo evidence/);
    save("results.json", "not-json");
    assert.throws(() => readProof(directory), SyntaxError);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("ignores only the #1535 worker build nonce without conflating other invocations", () => {
  const directory = mkdtempSync(join(tmpdir(), "nui-proof-cargo-"));
  try {
    const [base, first, second, third] = fixture();
    const save = (name, input) => writeFileSync(join(directory, name), input);
    save("run.json", JSON.stringify(base.run));
    save("results.json", JSON.stringify(base.result));
    save("run.xml", "<testsuites/>");
    const build = "build --quiet --message-format=json-render-diagnostics --manifest-path /work/tree/rust-evaluator/Cargo.toml --bin evaluation_stdio ";
    const path = suffix => "/tmp/nuinuicad-issue1535-rust-" + suffix;
    const row = (target, command = build, worker = "0") => [worker, "none", target, command].join("\t") + "\n";
    const read = rows => {
      save("cargo.tsv", rows);
      return readProof(directory).cargo;
    };
    const reference = read(row(path("8iQ6Rh")));
    const candidate = read(row(path("UgyKM0")));
    assert.deepEqual(candidate, reference);
    assert.notDeepEqual(read(row("/tmp/other-UgyKM0")), reference);
    assert.notDeepEqual(read(row(path("UgyKM0"), build + "--release ")), reference);
    assert.notDeepEqual(read(row(path("UgyKM0"), build, "none")), reference);
    base.cargo = reference;
    first.cargo = second.cargo = [];
    third.cargo = candidate;
    assert.doesNotThrow(() => compareProofs([base, first, second, third], expected));
    third.cargo = read(row(path("UgyKM0")) + row(path("VgyKM0")));
    assert.throws(() => compareProofs([base, first, second, third], expected), /new or increased/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

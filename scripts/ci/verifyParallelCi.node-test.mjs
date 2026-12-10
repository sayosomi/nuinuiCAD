import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
const getJob = (id) => {
  const all = ci.split("\n");
  const start = all.indexOf("  " + id + ":");
  assert.ok(start > 0, "missing real workflow job " + id);
  const end = all.findIndex((x, i) => i > start && /^  [a-z_]+:$/.test(x));
  return all.slice(start, end < 0 ? all.length : end).join("\n");
};
const condition = s => {
  const expr = s.match(/if: \$\{\{ (.*?) \}\}/)?.[1];
  assert.ok(expr, "missing actual workflow condition");
  return expr;
};
const plainFlagNames = ["node","full_node","vscode","rust","parity","workflow","unknown"];
const flagsFrom = mask => Object.fromEntries(plainFlagNames.map((k, i) => [k, String(Boolean(mask & (1 << i)))]));
const context = (flags, result = "success") => ({
  "needs.classification.result": result,
  ...Object.fromEntries(Object.entries(flags).map(([k,v])=>["needs.classification.outputs."+k,v]))
});
const value = (token, vars) => {
  if (/^'[^']*'$/.test(token)) return token.slice(1,-1);
  if (token === "true" || token === "false") return token === "true";
  assert.ok(Object.hasOwn(vars,token), "unknown workflow variable " + token);
  return vars[token];
};
// The candidate route is deliberately a conjunction. Refuse any unsupported
// construct rather than testing a separate implementation of its condition.
const actual = (expr, vars) => expr.split(/\s*&&\s*/).map(s => {
  const m=/^(\S+)\s*(==|!=)\s*(\S+)$/.exec(s);
  assert.ok(m, "unsupported actual workflow condition " + s);
  const left=value(m[1],vars),right=value(m[3],vars);
  return m[2]==="==" ? left===right : left!==right;
}).every(Boolean);

// Mapping of the original Node/serial Rust+parity work, used as the oracle.
// In particular Full Node and Lifecycle were both selected by full_node.
const selection = flags => ({
  node: flags.node === "true",
  rust: flags.rust === "true",
  full: flags.full_node === "true",
  lifecycle: flags.full_node === "true",
  parity: flags.parity === "true"
});
const lanes = Object.keys(selection({}));
const step = (job, name) => {
  const out = getJob(job).split("      - name: " + name + "\n")[1];
  assert.ok(out, `missing step ${job}/${name}`);
  return out.split("\n      - name: ")[0];
};
const runBlock = block => {
  const run = block.split("\n").findIndex(l => l === "        run: |");
  assert.notEqual(run, -1, "missing actual Bash block");
  return block.split("\n").slice(run+1)
    .filter(line => line.length)
    .map(line => { assert.match(line,/^ {10}/); return line.slice(10); }).join("\n");
};

test("real job and step selectors preserve original coverage over all 128 flag sets", () => {
  for (const lane of lanes) {
    const job = getJob(lane);
    assert.match(job,/^    needs: classification$/m);
    assert.match(job,/^    runs-on: ubuntu-24\.04$/m);
    assert.doesNotMatch(job.split("\n    steps:")[0], /\brunner\./);
  }
  for (let n=0; n<128; n++) {
    const flags = flagsFrom(n);
    const want = selection(flags);
    for (const lane of lanes) {
      assert.equal(actual(condition(getJob(lane)),context(flags)),want[lane],lane+" "+n);
      for (const failure of ["failure","skipped","cancelled",""])
        assert.equal(actual(condition(getJob(lane)),context(flags,failure)),false);
    }
    const dsl = actual(condition(step("parity","Check English DSL reference for Rust parity changes")),context(flags));
    assert.equal(Number(want.node) + Number(want.parity && dsl),
      Number(want.node || (want.rust && want.parity)), "DSL coverage "+n);
    for (const stepName of ["Changed Node tests","Filesystem-backed binding resolution invariant"])
      assert.equal(actual(condition(step("node",stepName)),context(flags)),!want.full);
    assert.equal(actual(condition(step("node","Build VS Code extension")),context(flags)),flags.vscode==="true");
  }
});

const aggregate = step("ci","Check required CI results");
const bindingRows = [...aggregate.matchAll(/^          ([A-Z_]+): \$\{\{ (\S+) \}\}$/gm)];
const expectedNames = ["CLASSIFICATION_RESULT", ...plainFlagNames.map(k=>"CLASSIFICATION_"+k.toUpperCase()), ...lanes.map(k=>k.toUpperCase()+"_RESULT")];
function runActualAggregate(flags, results, classification = "success") {
  const expressions = {
    ...context(flags,classification),
    ...Object.fromEntries(lanes.map(lane=>["needs."+lane+".result",results[lane]]))
  };
  const env = Object.fromEntries(bindingRows.map(([,name,expr])=>[name,expressions[expr]??""]));
  const proc = spawnSync("bash",["-c",runBlock(aggregate)],{env,encoding:"utf8"});
  assert.ifError(proc.error);
  assert.ok([0,1].includes(proc.status),proc.stderr);
  return proc.status === 0;
}

test("the single always-on CI aggregate directly needs and binds all five actual lane results", () => {
  const job = getJob("ci");
  assert.equal((ci.match(/^    name: CI$/gm)??[]).length,1);
  assert.equal(condition(job),"always()");
  assert.deepEqual(job.match(/^    needs:\n((?:      - [a-z_]+\n)+)/m)[1].trim().split("\n").map(x=>x.trim().slice(2)),
    ["classification",...lanes]);
  assert.deepEqual(bindingRows.map(x=>x[1]),expectedNames);
  assert.deepEqual(bindingRows.map(x=>x[2]),["needs.classification.result",
    ...plainFlagNames.map(k=>"needs.classification.outputs."+k), ...lanes.map(k=>"needs."+k+".result")]);
  assert.doesNotMatch(aggregate,/^        (?:if|continue-on-error):/m);
});

test("actual CI aggregation accepts the base-policy pass matrix and rejects dropping any required lane", () => {
  for (let n=0; n<128; n++) {
    const flags = flagsFrom(n);
    const required = selection(flags);
    const results = Object.fromEntries(lanes.map(lane=>[lane,required[lane]?"success":"skipped"]));
    assert.equal(runActualAggregate(flags,results),true,"matrix "+n);
    for (const lane of lanes)
      assert.equal(runActualAggregate(flags,{...results,[lane]:required[lane]?"skipped":"success"}),!required[lane],lane+" "+n);
  }
});

test("actual CI aggregation fails closed on required/optional results and malformed/failed classification", () => {
  const good = Object.fromEntries(lanes.map(lane=>[lane,"success"]));
  for (const mask of [0,127]) for (const lane of lanes) {
    for (const bad of ["failure","cancelled","unknown","", undefined])
      assert.equal(runActualAggregate(flagsFrom(mask),{...good,[lane]:bad}),false,lane+" "+bad);
  }
  for (const key of plainFlagNames)
    for (const bad of ["",undefined,"TRUE","0","unexpected"])
      assert.equal(runActualAggregate({...flagsFrom(127),[key]:bad},good),false,key);
  for (const bad of ["failure","cancelled","skipped","unknown",""])
    assert.equal(runActualAggregate(flagsFrom(127),good,bad),false);
});

test("required commands, provisioning, and diagnostic paths are preserved on their owner lanes", () => {
  const runs = (job,name,expected) => {
    const block=step(job,name);
    assert.ok(block.split("\n").includes("        run: "+expected));
    assert.doesNotMatch(block,/^        (?:if|continue-on-error):/m);
  };
  const manifest=" --manifest-path rust-evaluator/Cargo.toml";
  runs("rust","Check evaluator Rust formatting","cargo fmt"+manifest+" --check");
  runs("rust","Check evaluator crate","cargo check"+manifest);
  runs("rust","Test evaluator crate","node scripts/ci/runNextestWithJunit.mjs rust-evaluator.xml"+manifest);
  runs("rust","Test evaluator documentation","cargo test --locked"+manifest+" --doc");
  runs("rust","Clippy evaluator crate","cargo clippy"+manifest+" --all-targets -- -D warnings");
  runs("full","Full Node tests","npm test");
  runs("lifecycle","Lifecycle stress tests","npm run test:stress:lifecycle");
  runs("parity","TypeScript/Rust parity","npm run test:parity");
  runs("parity","Prebuild Rust evaluation test binaries",
    "cargo build --quiet"+manifest+" --example evaluate_fixture --bin evaluation_stdio");
  assert.match(step("parity","Check English DSL reference for Rust parity changes"),/^        run: npm run docs:dsl:check$/m);
  const fullSetup=step("full","Prebuild Rust evaluation test binaries");
  assert.match(fullSetup,/^          BUILD_PARITY: \$\{\{ needs\.classification\.outputs\.parity \}\}$/m);
  for (const flag of ["true","false"]) {
    const script="cargo() { printf '%s\\n' \"$@\"; }\n"+runBlock(fullSetup);
    const p=spawnSync("bash",["-c",script],{env:{BUILD_PARITY:flag},encoding:"utf8"});
    assert.equal(p.status,0,p.stderr);
    assert.deepEqual(p.stdout.trim().split("\n"),["build","--quiet","--manifest-path","rust-evaluator/Cargo.toml","--example","evaluate_fixture",
      ...(flag==="true"?["--bin","evaluation_stdio"]:[])]);
  }
  for (const lane of lanes) {
    const job=getJob(lane);
    for (const name of ["Checkout", ...(lane==="rust"?[]:["Setup Node","Install Node dependencies"]),
        ...(["rust","full","parity"].includes(lane)?["Setup Rust"]:[]), ...(lane==="rust"?["Install cargo-nextest"]:[])])
      assert.doesNotMatch(step(lane,name),/^        (?:if|continue-on-error):/m);
    if (lane!=="rust") {
      assert.match(step(lane,"Setup Node"),/^          node-version: 24$/m);
      runs(lane,"Install Node dependencies","npm ci");
      assert.doesNotMatch(job,/Install cargo-nextest/);
    }
    if (lane==="lifecycle") assert.doesNotMatch(job,/Setup Rust|cargo build|build:mcp/);
    assert.doesNotMatch(job,/--shard|build:mcp|NODE_OPTIONS|parallel-ci-proof/);
    const upload=step(lane,"Upload structured test results");
    assert.match(upload,/^        if: always\(\)$/m);
    assert.match(upload,/^        continue-on-error: true$/m);
    assert.ok(upload.includes("name: nuinuicad-ci-test-results-"+lane+"-attempt-${{ github.run_attempt }}"));
    assert.match(upload,/^          if-no-files-found: ignore$/m);
    assert.match(upload,/^          retention-days: 1$/m);
  }
  const reports={rust:"rust-evaluator.xml",full:"full-node.xml",lifecycle:"lifecycle-stress-*.xml",parity:"parity.xml"};
  for (const [lane,report] of Object.entries(reports))
    assert.ok(step(lane,"Upload structured test results").includes("path: ${{ runner.temp }}/"+report));
  assert.match(step("full","Full Node tests"),/VITEST_JUNIT_OUTPUT_FILE: .*\/full-node\.xml/);
  assert.match(step("parity","TypeScript\/Rust parity"),/VITEST_JUNIT_OUTPUT_FILE: .*\/parity\.xml/);
  assert.doesNotMatch(ci,/verifyParallelCi\.mjs|rust_parity|proof_compare|PARALLEL_PROOF/);
});

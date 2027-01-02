import assert from "node:assert/strict";
import test from "node:test";
import { checkoutIdentity, makeManifest, planChanged, sha256, specificationKey, validateManifest } from "./changedNodeManifest.mjs";

const root = "/repo";
const spec = (name, project = "", pool = "forks") => ({ moduleId: root + "/" + name, project: { name: project }, pool });
const files = [spec("a.test.ts"), spec("b.test.ts"), spec("a.test.ts", "other")];
const identity = { run: "10", attempt: "1", tested: "a".repeat(40), tree: "b".repeat(40) };
const mcpSha = "c".repeat(64);
const key = x => specificationKey(root, x);
// Test only the dispatch policy and manifest validation with the known planner
// interface. The actual comparison calls the existing real weighted sequencer.
const planner = (specs, _root, count) => {
  const lanes = Array.from({ length: count }, () => ({ files: [], weightMs: 0, unknown: 0 }));
  specs.forEach((file, i) => { const lane = lanes[i % count]; lane.files.push(file); lane.weightMs += 400000; });
  return lanes;
};
const original = makeManifest(identity, mcpSha, planChanged(files, root, {}, planner));
const alter = change => {
  const manifest = structuredClone(original.manifest);
  change(manifest);
  return { manifest, sha256: sha256(JSON.stringify(manifest)) };
};

test("empty selection explicitly produces no lanes; one file stays one lane", () => {
  const empty = makeManifest(identity, mcpSha, planChanged([], root, {}, planner));
  assert.deepEqual(validateManifest(empty, identity).lanes, []);
  const singleton = makeManifest(identity, mcpSha, planChanged([files[0]], root, {}, planner));
  assert.equal(singleton.manifest.lanes.length, 1);
  assert.deepEqual(singleton.manifest.lanes[0].keys, [key(files[0])]);
});
test("project/pool/path identities remain exact across nonempty lanes", () => {
  assert.equal(original.manifest.lanes.length, 3);
  assert.deepEqual(original.manifest.lanes.flatMap(lane => lane.keys).sort(), files.map(key).sort());
  assert.throws(() => planChanged([files[0], files[0]], root, {}, planner), /duplicate/);
  assert.throws(() => specificationKey(root, { ...files[0], moduleId: "/outside/a.test.ts" }), /invalid/);
});
test("reject stale, wrong digest, missing, duplicate, foreign assignments and empty lane", () => {
  assert.throws(() => validateManifest(original, { ...identity, attempt: "2" }), /foreign/);
  assert.throws(() => validateManifest({ ...original, sha256: "0".repeat(64) }, identity), /digest/);
  assert.throws(() => validateManifest(alter(m => m.lanes.pop()), identity), /assignment/);
  assert.throws(() => validateManifest(alter(m => m.lanes[1].keys = m.lanes[0].keys), identity), /assignment/);
  assert.throws(() => validateManifest(alter(m => m.lanes[1].keys = [key(spec("wrong.test.ts"))]), identity), /assignment/);
  assert.throws(() => validateManifest(alter(m => m.lanes[0].keys = []), identity), /empty/);
});
test("small selected work avoids extra runner; lane count never exceeds four", () => {
  const tiny = (_files, _root, count) => Array.from({ length: count }, (_, i) => ({ files: _files.filter((_, k) => k % count === i), weightMs: 1000, unknown: 0 }));
  assert.equal(planChanged(files, root, {}, tiny).lanes.length, 1);
  const many = Array.from({ length: 12 }, (_, i) => spec(i + ".test.ts"));
  assert.equal(planChanged(many, root, {}, planner).lanes.length, 4);
});

test("production reusable execution has no historical override and fails closed on actual lane results", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const reusable = readFileSync(new URL("../../.github/workflows/changed-node.yml", import.meta.url), "utf8");
  assert.equal(existsSync(new URL("../../.github/workflows/changed-node-comparison.yml", import.meta.url)), false);
  assert.match(reusable, /on:\n  workflow_call:/);
  assert.match(reusable, /fail-fast: false/);
  assert.match(reusable, /test "\$PLAN_RESULT" = success/);
  assert.doesNotMatch(reusable, /NUINUICAD_PICK_NATIVE_ALL_SCOPES|pull_request_target|workflow_dispatch|contents: write|comparison_four|437e8ac3|path: driver/);
  assert.match(reusable, /if-no-files-found: error/);
  const checkouts = reusable.match(/uses: actions\/checkout@/g)?.length;
  assert.equal(reusable.match(/persist-credentials: false/g)?.length, checkouts);
  assert.equal(reusable.match(/fetch-depth: 0/g)?.length, checkouts);
  assert.equal(reusable.match(/test "\$TESTED" = "\$GITHUB_SHA"/g)?.length, 2);
  assert.match(reusable,/if: \$\{\{ steps\.plan\.outputs\.count == '1' \}\}/);
  assert.match(reusable,/needs\.plan\.result == 'success' && fromJSON\(needs\.plan\.outputs\.count \|\| '0'\) > 1/);
  assert.match(reusable,/if: \$\{\{ needs\.plan\.outputs\.count != '0' \}\}/);
  const block = reusable.split("      - name: Fail closed on plan or assigned lane failure\n")[1].split("\n      - name: ")[0];
  const run = block.split("        run: |\n")[1].split("\n").filter(Boolean).map(line => line.slice(10)).join("\n");
  for (const count of ["0","1","2","3","4","5","6","","invalid"]) for (const plan of ["success","failure","cancelled","skipped",""]) for (const lanes of ["success","failure","cancelled","skipped",""]) {
    const expected = plan === "success" && ((["0","1"].includes(count) && lanes === "skipped") || (["2","3","4"].includes(count) && lanes === "success"));
    const actual = spawnSync("bash",["-c",run],{env:{COUNT:count,PLAN_RESULT:plan,LANES_RESULT:lanes}});
    assert.equal(actual.status === 0,expected,`${count}/${plan}/${lanes}`);
  }
});

test("actual Git checkout binds PR parents and push ancestry; no missing event or mismatched head", async () => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const dir = mkdtempSync(join(tmpdir(), "changed-identity-test-"));
  const git = (...args) => execFileSync("git",args,{cwd:dir,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  try {
    git("init","-b","main"); git("config","user.name","Fixture"); git("config","user.email","fixture@example.invalid");
    mkdirSync(join(dir,"scripts/ci"),{recursive:true});
    for (const name of ["vite.config.ts","package.json","package-lock.json","scripts/ci/full-node-shard-weights.json","scripts/ci/weightedFullNodeSequencer.ts"]) writeFileSync(join(dir,name),"fixture");
    git("add",".");git("commit","-m","base"); const base=git("rev-parse","HEAD");
    git("checkout","-b","side");writeFileSync(join(dir,"side"),"side");git("add",".");git("commit","-m","side");const head=git("rev-parse","HEAD");
    git("checkout","main");git("merge","--no-ff","side","-m","merge");const tested=git("rev-parse","HEAD");
    const expected={base,head,tested,driver:tested};
    assert.equal(checkoutIdentity(dir,dir,expected,"1","1","pull_request").event,"pull_request");
    assert.throws(() => checkoutIdentity(dir,dir,{...expected,head:tested},"1","1","pull_request"), /PR test merge/);
    assert.throws(() => checkoutIdentity(dir,dir,expected,"1","1","push"), /push head/);
    assert.equal(checkoutIdentity(dir,dir,{...expected,head:tested},"1","1","push").event,"push");
    assert.throws(() => checkoutIdentity(dir,dir,{...expected,head:tested},"1","1","workflow_dispatch"), /unsupported/);
    git("checkout","--orphan","foreign");git("rm","-rf",".");writeFileSync(join(dir,"other"),"foreign");git("add",".");git("commit","-m","foreign");const foreign=git("rev-parse","HEAD");git("checkout","main");
    assert.throws(() => checkoutIdentity(dir,dir,{...expected,base:foreign,head:tested},"1","1","push"));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

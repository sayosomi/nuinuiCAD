import assert from "node:assert/strict";
import test from "node:test";
import { comparisonFour, makeManifest, planChanged, sha256, specificationKey, validateManifest } from "./changedNodeManifest.mjs";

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
test("small selected work avoids extra runner; lane count never exceeds six", () => {
  const tiny = (_files, _root, count) => Array.from({ length: count }, (_, i) => ({ files: _files.filter((_, k) => k % count === i), weightMs: 1000, unknown: 0 }));
  assert.equal(planChanged(files, root, {}, tiny).lanes.length, 1);
  const many = Array.from({ length: 12 }, (_, i) => spec(i + ".test.ts"));
  assert.equal(planChanged(many, root, {}, planner).lanes.length, 6);
});

test("temporary comparison trigger and actual reusable execution remain narrow", async () => {
  const { readFileSync } = await import("node:fs");
  const comparison = readFileSync(new URL("../../.github/workflows/changed-node-comparison.yml", import.meta.url), "utf8");
  const reusable = readFileSync(new URL("../../.github/workflows/changed-node.yml", import.meta.url), "utf8");
  assert.match(comparison, /on:\n  pull_request:\n    branches: \[main\]/);
  assert.doesNotMatch(comparison, /workflow_dispatch|pull_request_target|secrets\.|secrets: inherit|contents: write/);
  const guard = "github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.head.ref == 'dot/3839-changed-sharding'";
  assert.equal(comparison.split(guard).length - 1, 3);
  assert.match(comparison, /uses: \.\/\.github\/workflows\/changed-node\.yml/);
  assert.doesNotMatch(comparison, /npm test -- --changed|matrix\.route|Download old serial receipt/);
  assert.match(comparison, /comparison_four: true/);
  assert.match(comparison, /verifyChangedNode\.py comparison-four /);
  assert.equal(comparison.match(/npm test -- test\/bindingResolutionPublicSurface\.test\.ts/g).length, 1);
  assert.match(comparison, /npm test -- test\/bindingResolutionPublicSurface\.test\.ts/);
  assert.match(reusable, /on:\n  workflow_call:/);
  assert.match(reusable, /fail-fast: false/);
  assert.match(reusable, /test "\$PLAN_RESULT" = success/);
  assert.doesNotMatch(reusable, /NUINUICAD_PICK_NATIVE_ALL_SCOPES|pull_request_target|workflow_dispatch|contents: write/);
  assert.match(reusable, /if-no-files-found: error/);
  for (const yaml of [comparison, reusable]) {
    const checkouts = yaml.match(/uses: actions\/checkout@/g)?.length;
    assert.equal(yaml.match(/persist-credentials: false/g)?.length, checkouts);
  }
});


test("temporary force-four rejects all but pinned same-repository comparison; selection unchanged", async () => {
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "changed-four-test-"));
  try {
    const historical = {base:"1888e94a0dfa692a168281a8f95d2f61e8a2883c", head:"7134717a5a6e80c00b1f018803cff2a45859652b", tested:"437e8ac32d003b439136eefed42ce73560ccba46", tree:"11749f6b4e94b6f40c2902d17a2dd9960d15080c"};
    historical.parents = [historical.base, historical.head];
    const repo = "sayosomi/nuinuiCAD", path = join(dir, "event.json");
    const event = {pull_request:{head:{repo:{full_name:repo}, ref:"dot/3839-changed-sharding"}, base:{repo:{full_name:repo}, ref:"main"}}};
    const env = {COMPARISON_FOUR:"true", GITHUB_EVENT_NAME:"pull_request", GITHUB_REPOSITORY:repo, GITHUB_EVENT_PATH:path};
    writeFileSync(path, JSON.stringify(event));
    assert.equal(comparisonFour(historical, env), true);
    assert.equal(comparisonFour(historical, {COMPARISON_FOUR:"false"}), false);
    for (const alternate of [{...env,GITHUB_EVENT_NAME:"push"},{...env,GITHUB_REPOSITORY:"foreign/repo"},{...env,COMPARISON_FOUR:"6"}]) assert.throws(() => comparisonFour(historical, alternate));
    assert.throws(() => comparisonFour({...historical,tree:"wrong"},env), /historical/);
    for (const [side, field, value] of [["head","ref","foreign"],["base","ref","other"],["head","repo",{full_name:"fork/repo"}],["base","repo",{full_name:"fork/repo"}]]) {
      const bad = structuredClone(event); bad.pull_request[side][field] = value;
      writeFileSync(path,JSON.stringify(bad)); assert.throws(() => comparisonFour(historical,env), /foreign/);
    }
    const many = Array.from({length:40},(_,i)=>spec(i+".test.ts"));
    const forced = planChanged(many,root,{},planner,true), ordinary = planChanged(many,root,{},planner);
    assert.equal(forced.lanes.length,4); assert.equal(ordinary.lanes.length,6);
    assert.deepEqual(forced.selected,ordinary.selected);
    assert.deepEqual(forced.lanes.flatMap(l=>l.keys).sort(),forced.selected);
    assert.throws(() => planChanged(files,root,{},planner,true), /roster size/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

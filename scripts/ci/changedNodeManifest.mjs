import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const ordered = rows => [...rows].sort();
const sha = /^[0-9a-f]{40}$/;
const digest = /^[0-9a-f]{64}$/;
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const fileSha = (root, name) => sha256(readFileSync(resolve(root, name)));

export function checkoutIdentity(root, driver, expected, run, attempt) {
  for (const key of ["base", "head", "tested", "driver"]) assert.match(expected[key], sha, "invalid exact commit");
  assert.match(run, /^[1-9][0-9]*$/, "invalid run");
  assert.match(attempt, /^[1-9][0-9]*$/, "invalid attempt");
  for (const directory of [root, driver]) assert.equal(git(directory, "status", "--porcelain"), "", "dirty checkout");
  const tested = git(root, "rev-parse", "HEAD");
  assert.equal(tested, expected.tested, "wrong tested checkout");
  assert.equal(git(driver, "rev-parse", "HEAD"), expected.driver, "wrong driver checkout");
  for (const commit of [expected.base, expected.head]) assert.equal(git(root, "rev-parse", commit + "^{commit}"), commit);
  const parents = git(root, "show", "-s", "--format=%P", tested).split(" ").filter(Boolean);
  if (expected.head !== tested) assert.deepEqual(parents, [expected.base, expected.head], "not the exact PR test merge");
  return {
    run, attempt, base: expected.base, head: expected.head, tested,
    tree: git(root, "rev-parse", "HEAD^{tree}"), parents,
    driver: expected.driver, driverTree: git(driver, "rev-parse", "HEAD^{tree}"),
    config: fileSha(root, "vite.config.ts"), package: fileSha(root, "package.json"),
    lock: fileSha(root, "package-lock.json"), weights: fileSha(root, "scripts/ci/full-node-shard-weights.json"),
    planner: fileSha(root, "scripts/ci/weightedFullNodeSequencer.ts")
  };
}

function validateKey(key) {
  assert.equal(typeof key, "string");
  const row = JSON.parse(key);
  assert(Array.isArray(row) && row.length === 3);
  const [project, pool, path] = row;
  assert(typeof project === "string" && typeof pool === "string" && pool && typeof path === "string");
  assert(path && !isAbsolute(path) && !path.includes("\\") && !path.split("/").some(p => !p || p === "." || p === ".."), "invalid specification path");
  assert.equal(JSON.stringify(row), key, "noncanonical specification identity");
}

export function specificationKey(root, spec) {
  const key = JSON.stringify([spec.project.name, spec.pool, relative(root, spec.moduleId).split(sep).join("/")]);
  validateKey(key);
  return key;
}

function validateRoster(keys) {
  assert(Array.isArray(keys), "missing specification roster");
  keys.forEach(validateKey);
  assert.equal(new Set(keys).size, keys.length, "duplicate specification");
  assert.deepEqual(keys, ordered(keys), "noncanonical roster order");
}

// #3838 measured setup: checkout through npm ci ~61s, changed command through
// native snapshot ~76s; 1581.029 suite-seconds / 604.94 Vitest wall-seconds is
// ~2.61 suite-seconds per wall-second. Rounded-up scheduling budget ~359s in
// suite-weight units. The canonical historical max weights for 1..6 lanes are
// 2152.507, 1076.293, 717.546, 538.162, 430.624 and 402.485s. Thus a budget
// <=402.485 chooses six on that cohort; 450/600/800 would choose five/four/three.
// Tiny work stays one lane. This is a scheduling hint only: no selected file
// may be admitted or omitted by weight, and actual runner wall/cost must decide
// deployment, not this numerical model.
const startupBudgetSuiteMs = 359000;
// Temporary Stage A2: only a pinned, same-repo PR may force the measured four-lane cohort.
// Remove this input/guard before ordinary CI activation.
export function comparisonFour(identity, env) {
  if (env.COMPARISON_FOUR === undefined || env.COMPARISON_FOUR === "false") return false;
  assert.equal(env.COMPARISON_FOUR, "true", "invalid comparison-only input");
  assert.equal(env.GITHUB_EVENT_NAME, "pull_request", "not comparison PR event");
  assert.equal(env.GITHUB_REPOSITORY, "sayosomi/nuinuiCAD", "not canonical comparison repository");
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")).pull_request;
  assert.equal(event.head.repo.full_name, env.GITHUB_REPOSITORY, "foreign comparison repository");
  assert.equal(event.base.repo.full_name, env.GITHUB_REPOSITORY, "foreign comparison target");
  assert.equal(event.head.ref, "dot/3839-changed-sharding", "foreign comparison branch");
  assert.equal(event.base.ref, "main", "foreign comparison target branch");
  assert.deepEqual([identity.base, identity.head, identity.tested, identity.tree, identity.parents], [
    "1888e94a0dfa692a168281a8f95d2f61e8a2883c", "7134717a5a6e80c00b1f018803cff2a45859652b",
    "437e8ac32d003b439136eefed42ce73560ccba46", "11749f6b4e94b6f40c2902d17a2dd9960d15080c",
    ["1888e94a0dfa692a168281a8f95d2f61e8a2883c", "7134717a5a6e80c00b1f018803cff2a45859652b"]
  ], "wrong historical comparison source");
  return true;
}

export function planChanged(files, root, weightManifest, planner, forceFour = false) {
  const selected = ordered(files.map(file => specificationKey(root, file)));
  validateRoster(selected);
  if (forceFour) assert(files.length === 40, "wrong historical comparison roster size");
  if (!files.length) return { selected, lanes: [] };
  const cap = Math.min(6, files.length);
  const plans = Array.from({ length: cap }, (_, n) => planner(files, root, n + 1, weightManifest));
  const maximum = plan => Math.max(...plan.map(lane => lane.weightMs));
  const target = Math.max(startupBudgetSuiteMs, maximum(plans.at(-1)));
  const chosen = forceFour ? plans[3] : plans.find(plan => maximum(plan) <= target);
  assert(chosen);
  return {
    selected,
    lanes: chosen.map((lane, i) => ({
      index: i + 1, keys: ordered(lane.files.map(file => specificationKey(root, file))),
      weightMs: lane.weightMs, unknown: lane.unknown
    }))
  };
}

export function makeManifest(identity, mcpSha, plan) {
  const manifest = { schema: 1, identity, mcpSha, ...plan };
  const envelope = { manifest, sha256: sha256(JSON.stringify(manifest)) };
  validateManifest(envelope, identity);
  return envelope;
}

export function validateManifest(envelope, identity) {
  assert(envelope && envelope.manifest && digest.test(envelope.sha256), "missing manifest digest");
  const m = envelope.manifest;
  assert.equal(m.schema, 1, "unknown manifest schema");
  assert.equal(envelope.sha256, sha256(JSON.stringify(m)), "manifest digest mismatch");
  assert.deepEqual(m.identity, identity, "foreign manifest identity");
  assert.match(m.mcpSha, digest, "missing MCP bundle identity");
  validateRoster(m.selected);
  assert(Array.isArray(m.lanes) && m.lanes.length <= Math.min(6, m.selected.length), "invalid lane count");
  assert.equal(m.lanes.length === 0, m.selected.length === 0, "empty manifest/assignment mismatch");
  const union = [];
  for (const [i, lane] of m.lanes.entries()) {
    assert.equal(lane.index, i + 1);
    validateRoster(lane.keys);
    assert(lane.keys.length > 0, "empty assigned lane");
    assert(Number.isSafeInteger(lane.weightMs) && lane.weightMs > 0);
    assert(Number.isSafeInteger(lane.unknown) && lane.unknown >= 0 && lane.unknown <= lane.keys.length);
    union.push(...lane.keys);
  }
  assert.deepEqual(ordered(union), m.selected, "missing, duplicate or foreign assignment");
  return m;
}

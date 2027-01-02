import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { checkoutIdentity, comparisonFour, makeManifest, ordered, planChanged, sha256, specificationKey, validateManifest } from "./changedNodeManifest.mjs";

const [mode, driverPath, expectedBase, expectedHead, expectedTested, expectedDriver, manifestDir, laneRaw, resultDir] = process.argv.slice(2);
const root = process.cwd(), driver = resolve(driverPath);
const expected = { base: expectedBase, head: expectedHead, tested: expectedTested, driver: expectedDriver };
const identity = () => checkoutIdentity(root, driver, expected, process.env.GITHUB_RUN_ID, process.env.GITHUB_RUN_ATTEMPT);
assert.notEqual(process.env.NUINUICAD_PICK_NATIVE_ALL_SCOPES, "1", "full-only scope flag on changed route");
const require = createRequire(resolve(root, "package.json"));
const { createVitest } = await import(pathToFileURL(require.resolve("vitest/node")));
const { planWeightedFullNode, readWeightManifest, WeightedFullNodeSequencer } = await import(pathToFileURL(resolve(root, "scripts/ci/weightedFullNodeSequencer.ts")));
const weights = readWeightManifest(JSON.parse(readFileSync(resolve(root, "scripts/ci/full-node-shard-weights.json"), "utf8")));
const bundle = resolve(root, "mcp-server/dist/server.js");
const manifestFile = resolve(manifestDir, "manifest.json");
const source = identity();
const start = performance.now();

if (mode === "plan") {
  // Caller builds the same MCP input that the existing full Node build emits.
  // Freeze exact selection with the old --changed semantics before assigning lanes.
  const forceFour = comparisonFour(source, process.env);
  const ctx = await createVitest("test", { root, run: true, watch: false, changed: source.base, passWithNoTests: true });
  try {
    const specs = await ctx.getRelevantTestSpecifications();
    const envelope = makeManifest(source, sha256(readFileSync(bundle)), planChanged(specs, root, weights, planWeightedFullNode, forceFour));
    assert.deepEqual(identity(), source);
    mkdirSync(manifestDir, { recursive: true });
    writeFileSync(manifestFile, JSON.stringify(envelope, null, 2) + "\n", { flag: "wx" });
    copyFileSync(bundle, resolve(manifestDir, "mcp-server.js"));
    const lanes = envelope.manifest.lanes.map(lane => lane.index);
    const output = "count=" + lanes.length + "\nmatrix=" + JSON.stringify({ lane: lanes }) + "\n";
    assert(process.env.GITHUB_OUTPUT, "missing planner output destination");
    writeFileSync(process.env.GITHUB_OUTPUT, output, { flag: "a" });
    console.log("Changed plan", JSON.stringify({ digest: envelope.sha256, selected: specs.length, lanes, preparationMs: performance.now() - start }));
  } finally { await ctx.close(); }
} else if (mode === "lane") {
  const envelope = JSON.parse(readFileSync(manifestFile, "utf8"));
  const manifest = validateManifest(envelope, source);
  const index = Number(laneRaw);
  assert(Number.isSafeInteger(index) && index >= 1 && index <= manifest.lanes.length, "not an assigned lane");
  const count = manifest.lanes.length, planned = manifest.lanes[index - 1];
  const bundleBytes = readFileSync(resolve(manifestDir, "mcp-server.js"));
  assert.equal(sha256(bundleBytes), manifest.mcpSha, "MCP bundle digest mismatch");
  mkdirSync(resolve(root, "mcp-server/dist"), { recursive: true });
  writeFileSync(bundle, bundleBytes);
  let assignment;
  class CheckedChangedSequencer extends WeightedFullNodeSequencer {
    async shard(files) {
      assert.equal(this.ctx.config.changed, source.base, "wrong actual selection");
      assert.deepEqual(this.ctx.config.shard, { index, count }, "wrong actual shard");
      assert.deepEqual(ordered(files.map(file => specificationKey(root, file))), manifest.selected, "actual changed selection differs");
      assert(!assignment, "repeated shard assignment");
      const assigned = await super.shard(files);
      assignment = ordered(assigned.map(file => specificationKey(root, file)));
      assert.deepEqual(assignment, planned.keys, "actual assignment differs from immutable plan");
      return assigned;
    }
  }
  mkdirSync(resultDir, { recursive: true });
  const junit = resolve(resultDir, "junit.xml");
  process.env.VITEST_JUNIT_OUTPUT_FILE = junit;
  const ctx = await createVitest("test", { root, run: true, watch: false, changed: source.base,
    shard: index + "/" + count, passWithNoTests: false }, { test: { sequence: { sequencer: CheckedChangedSequencer } } });
  try {
    const result = await ctx.start();
    assert(!process.exitCode && assignment && !result.unhandledErrors.length, "changed lane failed or unassigned");
    const modules = result.testModules.map(module => ({
      key: specificationKey(root, module.toTestSpecification()),
      tests: [...module.children.allTests()].map(test => ({ name: test.fullName, state: test.result().state }))
    }));
    assert.deepEqual(ordered(modules.map(module => module.key)), planned.keys, "actual execution roster differs");
    assert(modules.every(module => module.tests.length && module.tests.every(test => ["passed", "skipped"].includes(test.state))), "nonterminal or failed test");
    assert.deepEqual(identity(), source);
    const receipt = { schema: 1, identity: source, manifestSha256: envelope.sha256, index, count, assignment, modules,
      junitSha256: sha256(readFileSync(junit)), elapsedMs: performance.now() - start };
    writeFileSync(resolve(resultDir, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
  } finally { await ctx.close(); }
} else throw Error("Unknown changed-node mode");

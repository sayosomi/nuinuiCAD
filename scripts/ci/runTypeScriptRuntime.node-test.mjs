import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inventory, lanes, validateResult } from './runTypeScriptRuntime.mjs';

test('every actual dedicated suite is registered exactly once with disjoint source-worker shards', () => {
  const census = inventory();
  assert.equal(census['source-worker-large'].length, 1);
  assert(census['source-worker-a'].length > 0 && census['source-worker-b'].length > 0);
  assert.equal(census['reuse-large'].length, 1);
  assert(census['reuse-a'].length > 0 && census['reuse-b'].length > 0);
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const registered = /lane: \[([^\]]+)\]/.exec(workflow)?.[1].split(',').map(name => name.trim());
  assert.deepEqual(registered, Object.keys(lanes));
  assert.match(workflow, /check_lane "TypeScript runtime WASM" "\$CLASSIFICATION_TS_RUNTIME" "\$TS_RUNTIME_BUILD_RESULT"/);
  assert.match(workflow, /check_lane "TypeScript runtime" "\$CLASSIFICATION_TS_RUNTIME" "\$TS_RUNTIME_RESULT"/);
});
const result = (overrides = {}) => ({
  summary: {success:true, counts: {tests:2, passed:2, failed:0, cancelled:0, skipped:0, todo:0}},
  passed: [{name:'one'}, {name:'two'}], expectedNames:['one','two'], exactNames:true, minSites:2,
  ...overrides
});
test('dedicated execution requires a complete positive receipt and rejects skip, failure, omission and duplicate', () => {
  validateResult(result());
  for (const key of ['failed', 'cancelled', 'skipped', 'todo']) {
    const valid = result();
    valid.summary.counts[key] = 1;
    assert.throws(() => validateResult(valid));
  }
  assert.throws(() => validateResult(result({summary: undefined})));
  assert.throws(() => validateResult(result({summary: {success:true, counts:{tests:0,passed:0}}})));
  assert.throws(() => validateResult(result({passed:[{name:'one'}]})));
  assert.throws(() => validateResult(result({passed:[{name:'one'},{name:'one'}]})));
  assert.throws(() => validateResult(result({passed:[{name:'one'},{name:'three'}]})));
});

test('real Node child execution fails closed on a failing, skipped or unselected fixture', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'nuinui-runtime-runner-'));
  try {
    const runner = new URL('./runTypeScriptRuntime.mjs', import.meta.url).href;
    const harness = join(scratch, 'harness.mjs');
    writeFileSync(harness, `import { executeSuite } from ${JSON.stringify(runner)};
await executeSuite(process.argv[2], process.argv[3] ? [process.argv[3]] : undefined);`);
    const fixture = join(scratch, 'fixture.mjs');
    const env = {...process.env};
    delete env.NODE_TEST_CONTEXT;
    function check(body, selected, pass) {
      writeFileSync(fixture, "import test from 'node:test';\n" + body);
      const args = [harness, fixture, ...(selected ? [selected] : [])];
      const child = spawnSync(process.execPath, args, {encoding: 'utf8', env});
      assert.equal(child.error, undefined);
      assert.equal(child.status === 0, pass, child.stdout + child.stderr);
    }
    check("test('positive', () => {});", undefined, true);
    check("test('negative', () => {throw Error('deliberate failure')});", undefined, false);
    check("test('skipped', {skip:true}, () => {});", undefined, false);
    check("test('positive', () => {});", 'not registered', false);
    check("test('positive', () => {}); test.skip('omitted', () => {});", 'positive', false);
    check("test('positive', () => {}); test.todo('omitted');", 'positive', false);
    check("test('positive', () => {}); test.only('omitted', () => {});", 'positive', false);
    check("test('positive', () => {}); const other = test; other('omitted', () => {});", 'positive', false);
    check("test('positive', () => {}); (await import('node:test')).test('omitted', () => {});", 'positive', false);
    check("test('positive', () => {}); (await import('node:' + 'test')).test('omitted', () => {throw Error('hidden failure')});", 'positive', false);
    check("test('positive', () => {}); require('node:' + 'test').test('omitted', () => {});", 'positive', false);
    check("test('positive', () => {}); test('omitted', {skip:true}, () => {});", 'omitted', false);
  } finally {
    rmSync(scratch, {recursive:true, force:true});
  }
});

test('actual final CI aggregate refuses missing, failed or skipped required dedicated jobs', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const gate = workflow.split('      - name: Check required CI results\n')[1];
  assert(gate);
  const script = gate.split('        run: |\n')[1];
  assert(script);
  const env = {...process.env};
  for (const name of ['NODE', 'FULL_NODE', 'VSCODE', 'RUST', 'PARITY', 'WORKFLOW', 'UNKNOWN']) env['CLASSIFICATION_' + name] = 'true';
  for (const name of ['NODE', 'RUST', 'FULL_ONE', 'FULL_TWO', 'FULL_THREE', 'FULL_FOUR', 'FULL_FIVE', 'FULL_SIX', 'LIFECYCLE', 'PARITY']) env[name + '_RESULT'] = 'success';
  // This existing full-Node scenario does not select the changed-only route.
  env.CHANGED_NODE_RESULT = 'skipped';
  env.CLASSIFICATION_RESULT = 'success';
  env.CLASSIFICATION_TS_RUNTIME = 'true';
  env.TS_RUNTIME_BUILD_RESULT = 'success';
  env.TS_RUNTIME_RESULT = 'success';
  function check(overrides, success) {
    const child = spawnSync('bash', ['-c', script], {encoding:'utf8', env:{...env,...overrides}});
    assert.equal(child.error, undefined);
    assert.equal(child.status === 0, success, child.stdout + child.stderr);
  }
  check({}, true);
  check({TS_RUNTIME_RESULT:'skipped'}, false);
  check({TS_RUNTIME_RESULT:'failure'}, false);
  check({TS_RUNTIME_BUILD_RESULT:'cancelled'}, false);
  check({TS_RUNTIME_RESULT:''}, false);
  check({CLASSIFICATION_TS_RUNTIME:''}, false);
  check({CLASSIFICATION_TS_RUNTIME:'false', TS_RUNTIME_BUILD_RESULT:'skipped', TS_RUNTIME_RESULT:'skipped'}, true);
  // The two independently required routes must both succeed when a changed-only
  // Node selection also selects the dedicated TypeScript runtime.
  const changed = {CLASSIFICATION_FULL_NODE:'false', CHANGED_NODE_RESULT:'success'};
  check(changed, true);
  check({...changed, CHANGED_NODE_RESULT:'skipped'}, false);
  check({...changed, CHANGED_NODE_RESULT:''}, false);
  check({...changed, TS_RUNTIME_RESULT:'skipped'}, false);
});

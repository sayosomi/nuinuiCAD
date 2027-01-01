import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const sdk = 'packages/sdk/test/';
const runtime = 'packages/pattern-runtime/test/';
const sourceWorker = runtime + 'source-worker.test.ts';
const largeCase = 'real Worker binds serialized selection to exact source site and actual part or loop occurrence';

// Keep each existing dedicated suite in exactly one group. Partition the
// expensive source-worker file by actual registered names, not line ranges.
export const lanes = {
  native: ['rust-evaluator/tests/direct-geometry-wasm.mjs', sdk + 'hand.test.ts', sdk + 'native-tangent-motion.ts'],
  worker: ['worker.test.ts', 'source-sites.test.ts', 'external-project.node.ts'].map(name => runtime + name),
  reuse: [runtime + 'part-reuse.test.ts'],
  edits: ['point-conversion.node.ts', 'projected-drag.node.ts'].map(name => runtime + name),
  demand: [runtime + 'demand-worker.node.ts'],
  'source-worker-large': [sourceWorker],
  'source-worker-a': [sourceWorker],
  'source-worker-b': [sourceWorker]
};

function sourceFile(file) {
  return ts.createSourceFile(file, readFileSync(resolve(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
}

export function registrationCensus(file) {
  const source = sourceFile(file);
  const imports = source.statements.filter(statement => ts.isImportDeclaration(statement) && statement.moduleSpecifier.text === 'node:test');
  const aliases = new Set();
  for (const declaration of imports) {
    const clause = declaration.importClause;
    if (clause?.name) aliases.add(clause.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        if ((element.propertyName ?? element.name).text === 'test') aliases.add(element.name.text);
      }
    }
  }
  const names = [];
  let sites = 0;
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && aliases.has(node.expression.text)) {
      sites++;
      const name = node.arguments[0];
      if (name && ts.isStringLiteralLike(name) && node.parent.parent === source) names.push(name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { imports: imports.length > 0, names, sites };
}

export function inventory() {
  const discovered = [];
  for (const directory of [sdk, runtime, 'rust-evaluator/tests/']) {
    for (const entry of readdirSync(resolve(root, directory), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.(?:ts|mjs|js|mts|cts|cjs)$/.test(entry.name)) continue;
      const file = relative(root, resolve(entry.parentPath, entry.name));
      if (registrationCensus(file).imports) discovered.push(file);
    }
  }
  const assigned = Object.values(lanes).flat();
  assert.equal(assigned.filter(file => file === sourceWorker).length, 3);
  const unique = [...new Set(assigned)];
  assert.equal(assigned.length - unique.length, 2, 'duplicate suite assignment');
  assert.deepEqual(unique.sort(), discovered.sort(), 'unregistered or missing dedicated node:test suite');
  const { names, sites } = registrationCensus(sourceWorker);
  assert.equal(names.length, sites, 'source-worker sharding requires literal top-level registrations');
  assert.equal(new Set(names).size, sites, 'source-worker requires unique test names');
  assert(names.includes(largeCase), 'large source-worker case missing');
  const rest = names.filter(name => name !== largeCase);
  const partitions = {
    'source-worker-large': [largeCase],
    'source-worker-a': rest.filter((_, index) => index % 2 === 0),
    'source-worker-b': rest.filter((_, index) => index % 2 === 1)
  };
  assert(Object.values(partitions).every(names => names.length > 0));
  assert.deepEqual(Object.values(partitions).flat().sort(), [...names].sort());
  return partitions;
}

export function validateResult({ summary, passed, expectedNames, exactNames, minSites }) {
  assert(summary?.success, 'missing or unsuccessful Node test summary');
  const counts = summary.counts;
  assert(counts.tests > 0 && counts.passed === counts.tests, 'zero or incomplete test execution');
  for (const key of ['failed', 'cancelled', 'skipped', 'todo']) assert.equal(counts[key], 0, key);
  assert.equal(passed.length, counts.passed, 'missing pass event');
  const names = passed.map(test => test.name);
  assert(names.length >= minSites, 'fewer tests than registered call sites');
  for (const name of expectedNames) assert(names.includes(name), 'missing registered test: ' + name);
  if (exactNames) assert.deepEqual([...names].sort(), [...expectedNames].sort(), 'shard execution differs from exact census');
}

export async function executeSuite(file, selected) {
  const census = registrationCensus(file);
  assert(census.sites > 0, 'empty suite: ' + file);
  const tsconfig = file.startsWith(sdk) ? 'packages/sdk/tsconfig.json' : 'packages/pattern-runtime/tsconfig.json';
  process.env.TSX_TSCONFIG_PATH = resolve(root, tsconfig);
  const passed = [];
  let summary;
  let failure;
  const patterns = selected?.map(name => new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
  const started = Date.now();
  for await (const event of run({files: [resolve(root, file)], execArgv: ['--import', 'tsx'], testNamePatterns: patterns})) {
    const data = event.data;
    if (event.type === 'test:stdout' || event.type === 'test:stderr') process.stdout.write(data.message);
    if (event.type === 'test:pass' && data.details.type === 'test') {
      passed.push({ name: data.name, duration_ms: data.details.duration_ms });
      console.log('PASS', file, data.name, data.details.duration_ms);
    }
    if (event.type === 'test:fail') {
      failure = data.details.error;
      console.error('FAIL', file, data.name, failure);
    }
    if (event.type === 'test:summary' && !data.file) summary = data;
  }
  validateResult({ summary, passed, expectedNames: selected ?? census.names, exactNames: !!selected,
    minSites: selected?.length ?? census.sites });
  assert(!failure);
  return { file, elapsed_ms: Date.now() - started, counts: summary.counts, passed };
}

async function main() {
  const [lane, output] = process.argv.slice(2);
  assert(Object.hasOwn(lanes, lane) && output && process.argv.length === 4, 'usage: runTypeScriptRuntime.mjs <lane> <result.json>');
  const partitions = inventory();
  const wasm = realpathSync(process.env.NUI_GEOMETRY_WASM ?? '');
  const bytes = readFileSync(wasm);
  const module = new WebAssembly.Module(bytes);
  assert(WebAssembly.Module.exports(module).some(item => item.name === 'nui_geometry_run' && item.kind === 'function'));
  process.env.NUI_GEOMETRY_WASM = wasm;
  const result = { lane, wasmSha256: createHash('sha256').update(bytes).digest('hex'), node: process.version, suites: [] };
  for (const file of lanes[lane]) result.suites.push(await executeSuite(file, partitions[lane]));
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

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
const reuseFile = runtime + 'part-reuse.test.ts';
const largeCase = 'real Worker binds serialized selection to exact source site and actual part or loop occurrence';
const largeReuseCase = 'real same-revision Worker reuses independent instances, tracks branch and dependency receipts, retires on failure or authority change';

// Keep each existing dedicated suite in exactly one group. Partition the
// expensive source-worker and retained-reuse files by actual registered
// names, not line ranges. Each especially expensive case gets its own lane.
export const lanes = {
  native: ['rust-evaluator/tests/direct-geometry-wasm.mjs', sdk + 'hand.test.ts', sdk + 'native-tangent-motion.ts', runtime + 'physical-output.node.mjs'],
  worker: ['worker.test.ts', 'source-sites.test.ts', 'external-project.node.ts'].map(name => runtime + name),
  'reuse-large': [reuseFile],
  'reuse-a': [reuseFile],
  'reuse-b': [reuseFile],
  edits: ['point-conversion.node.ts', 'projected-drag.node.ts'].map(name => runtime + name),
  demand: [runtime + 'demand-worker.node.ts', runtime + 'formal-output.node.ts', runtime + 'formal-layer-membership-research.node.mjs', runtime + 'formal-layer-intents-research.node.mjs', runtime + 'formal-layer-saved-research.node.mjs'],
  'source-worker-large': [sourceWorker],
  'source-worker-a': [sourceWorker],
  'source-worker-b': [sourceWorker]
};

function sourceFile(file) {
  return ts.createSourceFile(file, readFileSync(resolve(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
}

export function registrationCensus(file, partitioned = false) {
  const source = sourceFile(file);
  const imports = source.statements.filter(statement => ts.isImportDeclaration(statement) && statement.moduleSpecifier.text === 'node:test');
  const aliases = new Set();
  for (const declaration of imports) {
    const clause = declaration.importClause;
    if (partitioned) assert(clause && !clause.isTypeOnly && (!clause.namedBindings || ts.isNamedImports(clause.namedBindings)), 'unsupported node:test import in partitioned suite');
    if (clause?.name) aliases.add(clause.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) {
        if (partitioned) assert.equal((element.propertyName ?? element.name).text, 'test', 'unsupported node:test import in partitioned suite');
        if ((element.propertyName ?? element.name).text === 'test') aliases.add(element.name.text);
      }
    }
  }
  const names = [];
  let sites = 0;
  let nodeTestReference = false;
  function visit(node) {
    if (ts.isStringLiteralLike(node) && node.text === 'node:test') {
      nodeTestReference = true;
      if (partitioned) assert(imports.some(declaration => declaration.moduleSpecifier === node),
        'partitioned suite requires direct node:test imports');
    }
    if (partitioned && ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      assert(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]),
        'partitioned suite requires literal runtime module requests');
    }
    if (partitioned && ts.isIdentifier(node) && aliases.has(node.text)) {
      const parent = node.parent;
      // A test binding must only be imported or called directly. In
      // particular test.skip/only/todo and aliases must not disappear from a
      // name filter before Node can report their outcome.
      const declaration = ts.isImportClause(parent) || ts.isImportSpecifier(parent);
      const call = ts.isCallExpression(parent) && parent.expression === node && !parent.questionDotToken;
      const unrelatedPropertyName = ts.isPropertyAccessExpression(parent) && parent.name === node;
      assert(declaration || call || unrelatedPropertyName, 'unsupported test binding use in partitioned suite: ' + node.getText(source));
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && aliases.has(node.expression.text)) {
      sites++;
      const name = node.arguments[0];
      if (name && ts.isStringLiteralLike(name) && node.parent.parent === source) names.push(name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (partitioned) {
    assert(names.length === sites && sites > 0, 'partitioned suite requires literal top-level registrations');
    assert.equal(new Set(names).size, sites, 'partitioned suite requires unique test names');
  }
  return { imports: nodeTestReference, names, sites };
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
  for (const file of [sourceWorker, reuseFile]) assert.equal(assigned.filter(item => item === file).length, 3);
  const unique = [...new Set(assigned)];
  assert.equal(assigned.length - unique.length, 4, 'duplicate suite assignment');
  assert.deepEqual(unique.sort(), discovered.sort(), 'unregistered or missing dedicated node:test suite');
  const partitions = {};
  for (const [file, large, prefix] of [[sourceWorker, largeCase, 'source-worker'], [reuseFile, largeReuseCase, 'reuse']]) {
    const { names } = registrationCensus(file, true);
    assert(names.includes(large), 'large partition case missing: ' + file);
    const rest = names.filter(name => name !== large);
    const groups = {
      [prefix + '-large']: [large],
      [prefix + '-a']: rest.filter((_, index) => index % 2 === 0),
      [prefix + '-b']: rest.filter((_, index) => index % 2 === 1)
    };
    // The initial alternating reuse split put four slow actual browser
    // scenarios in one lane. Move the independently measured tangent case
    // to the lighter group, without changing any registration or assertion.
    if (prefix === 'reuse') {
      const tangent = 'actual tangentOffset drag proves the native tangent, fixed operands and literal Step across overloads';
      const from = groups['reuse-a'];
      const index = from.indexOf(tangent);
      assert(index >= 0, 'reuse timing split changed; reconcile the actual census');
      groups['reuse-b'].push(...from.splice(index, 1));
    }
    assert(Object.values(groups).every(names => names.length > 0));
    assert.deepEqual(Object.values(groups).flat().sort(), [...names].sort());
    Object.assign(partitions, groups);
  }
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
  const census = registrationCensus(file, selected !== undefined);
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

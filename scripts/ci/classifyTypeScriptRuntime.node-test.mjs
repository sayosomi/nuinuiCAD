import assert from 'node:assert/strict';
import test from 'node:test';
import { requiresTypeScriptRuntime } from './classifyTypeScriptRuntime.mjs';

test('dedicated runtime coverage is required by owner changes, runner changes and unknown diffs', () => {
  for (const path of ['packages/sdk/src/index.ts', 'packages/pattern-runtime/test/source-worker.test.ts',
    'rust-evaluator/src/lib.rs', 'rust-evaluator/tests/direct-geometry-wasm.mjs', 'package-lock.json',
    'tsconfig.json', '.github/workflows/ci.yml', 'scripts/ci/runTypeScriptRuntime.mjs',
    'scripts/ci/classifyTypeScriptRuntime.mjs', 'unrecognized/path.dat']) {
    assert.equal(requiresTypeScriptRuntime([path]), true, path);
  }
  assert.equal(requiresTypeScriptRuntime([]), true);
  assert.equal(requiresTypeScriptRuntime(['/invalid']), true);
  for (const path of ['docs/example.md', 'packages/sdk/README.md', 'src/components/Canvas.tsx',
    'test/some.test.ts', 'scripts/ci/discordReviewReady.node-test.mjs']) {
    assert.equal(requiresTypeScriptRuntime([path]), false, path);
  }
});

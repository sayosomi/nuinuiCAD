import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyChangedPaths } from './classifyChanges.mjs';

// Dedicated runtime depends on the actual SDK, compiler, native evaluator,
// workspace resolution and its CI owner. Unknown input never narrows coverage.
export function requiresTypeScriptRuntime(paths) {
  if (classifyChangedPaths(paths).unknown) return true;
  return paths.some(path => {
    if (path === '.github/workflows/ci.yml' ||
        path === 'scripts/ci/classifyChanges.mjs' ||
        path.startsWith('scripts/ci/classifyTypeScriptRuntime.') ||
        path.startsWith('scripts/ci/runTypeScriptRuntime.')) return true;
    if (['package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json',
      'tsconfig.app.json', 'tsconfig.node.json'].includes(path)) return true;
    if (path.endsWith('.md')) return false;
    return path.startsWith('packages/sdk/') || path.startsWith('packages/pattern-runtime/') ||
      path.startsWith('rust-evaluator/');
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--full')) throw Error('Invalid classifier option');
  const paths = readFileSync(0, 'utf8').split('\0').filter(Boolean);
  console.log('ts_runtime=' + (args.length > 0 || requiresTypeScriptRuntime(paths)));
}

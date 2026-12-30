import { build } from 'esbuild'
import type { Plugin } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import ts from 'typescript'
import { authorized } from './contracts.ts'
import { proveReusableParts } from './reuse-proof.ts'
import type { Entry, ExecutionAuthority, ExecutionIdentity, PreparedPattern } from './contracts.ts'
import { dependencyFingerprint, sourcePath } from './dependencies.ts'
import type { DependencySnapshot, SourceFile } from './dependencies.ts'
export { inspectInstalledDependency } from './dependencies.ts'
export type { SourceFile, DependencySnapshot } from './dependencies.ts'
export type { Entry, ExecutionAuthority, PreparedPattern } from './contracts.ts'

export type PatternSnapshot = Readonly<{ projectId: string; revision: string; files: readonly SourceFile[]; dependencies: readonly DependencySnapshot[] }>

const SDK_FILES = ['binding.ts', 'geometry.ts', 'index.ts', 'development.ts', 'part-reuse.ts']
const MAX_INPUT = 4 * 1024 * 1024
const MAX_BUNDLE = 8 * 1024 * 1024
const WORKER_BOOTSTRAP = `
import { initializeGeometryWasm, runReusableEvaluation } from '@nuinuicad/sdk/development';
self.addEventListener('message', async (event) => {
  const port = event.ports[0];
  if (!port) return;
  const post = port.postMessage.bind(port);
  const close = port.close.bind(port);
  const stringify = JSON.stringify.bind(JSON);
  const persistent = __NUI_REUSABLE__;
  const { wasm, exportName } = event.data;
  let entry;
  let running = false;
  const evaluate = async ({input,maxResultChars,requestId}) => {
    if (running) return;
    running = true;
    try {
      const evaluation = persistent ? runReusableEvaluation(() => entry(input)) : {value:entry(input)};
      // Preserve ordinary JS entry completion in both paths, including
      // promise/thenable assimilation after non-data proof fallback.
      const value = await evaluation.value;
      const json = stringify(value);
      if (typeof json !== 'string' || json.length > maxResultChars) throw new Error('Result is not bounded JSON data');
      post({status:'success',requestId,json,trace:evaluation.trace,reuseFallback:evaluation.fallback});
      if (!persistent) close();
    } catch(error) {
      post({status:'error',requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)});
      close();
    } finally { running=false; }
  };
  try {
    if (self.origin !== 'null') throw new Error('Isolated Worker requires an opaque origin');
    initializeGeometryWasm(await WebAssembly.compile(wasm));
    const author = await import('nui:entry');
    entry = author[exportName];
    if (typeof entry !== 'function') throw new Error('Selected export is not a callable entry');
    if (persistent) port.onmessage = message => evaluate(message.data);
    await evaluate(event.data);
  } catch(error) {
    post({status:'error',requestId:event.data.requestId,diagnostic:String(error instanceof Error?error.message:error).slice(0,4096)});
    close();
  }
}, { once: true });
`

function fileMap(files: readonly SourceFile[]) {
  const result = new Map<string, string>()
  for (const f of files) {
    const key = sourcePath(f.path)
    if (result.has(key)) throw new Error('Duplicate source snapshot path: ' + key)
    if (typeof f.text !== 'string') throw new Error('Module snapshot must be source text')
    result.set(key, f.text)
  }
  return result
}
function resolveRelative(importer: string, specifier: string): string {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) throw new Error('Unsupported module specifier: ' + specifier)
  return sourcePath(posix.normalize(posix.join(posix.dirname(importer), specifier)))
}

function loader(path: string): 'ts' | 'js' {
  if (path.endsWith('.ts') || path.endsWith('.mts')) return 'ts'
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'js'
  throw new Error('Unsupported module file: ' + path)
}

// This development subset accepts literal ES module imports. An unresolved
// computed import would escape static dependency verification, so reject it
// before bundling. The TypeScript parser is used, not source text matching.
function checkSource(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true,
    loader(path) === 'ts' ? ts.ScriptKind.TS : ts.ScriptKind.JS)
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && (node.arguments.length !== 1 || !ts.isStringLiteral(node.arguments[0]!))) {
      throw new Error('Computed imports are not supported in the isolated Worker')
    }
    if (ts.isImportEqualsDeclaration(node) || ts.isExportAssignment(node) && node.isExportEquals) {
      throw new Error('CommonJS author modules are not supported')
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
}

// The host provides all project and dependency snapshots. esbuild performs
// the actual TS/ESM transformation. Its resolver cannot fall through to the
// ambient filesystem, runtime Node modules or unapproved packages.
function identityFor(snapshot: PatternSnapshot, entry: Entry, sources: Map<string, string>): ExecutionIdentity {
  const sourceFingerprint = createHash('sha256').update(JSON.stringify(
    [...sources.entries()].sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))).digest('hex')
  return Object.freeze({
    projectId: snapshot.projectId, revision: snapshot.revision, sourceFingerprint, entry: Object.freeze({ ...entry }),
    dependencies: Object.freeze(snapshot.dependencies.map(d => Object.freeze({
      name: d.name, version: d.version, fingerprint: d.fingerprint,
    }))),
  })
}

export function inspectPatternIdentity(snapshot: PatternSnapshot, entry: Entry): ExecutionIdentity {
  return identityFor(snapshot, entry, fileMap(snapshot.files))
}

export async function preparePattern(snapshot: PatternSnapshot, entry: Entry, authority: ExecutionAuthority,
  options: Readonly<{ forceFresh?: boolean }> = {}): Promise<PreparedPattern> {
  const sources = fileMap(snapshot.files)
  const identity = identityFor(snapshot, entry, sources)
  if (!authorized(authority, identity)) throw new Error('Execution not authorized for this project, revision, entry and dependency set')
  if (!sources.has(entry.file)) throw new Error('Selected source entry is missing')
  const deps = new Map<string, { entry: string; files: Map<string,string> }>()
  let inputBytes = [...sources.values()].reduce((n, t) => n + Buffer.byteLength(t), 0)
  for (const dep of snapshot.dependencies) {
    const files = fileMap(dep.files)
    const sealedFiles = [...files.entries()].map(([path, text]) => ({ path, text }))
    if (deps.has(dep.name) || dependencyFingerprint(dep.name, dep.version, dep.entry, sealedFiles) !== dep.fingerprint) {
      throw new Error('Dependency approval no longer matches installed content')
    }
    if (!files.has(dep.entry)) throw new Error('Dependency entry missing: ' + dep.name)
    inputBytes += [...files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0)
    deps.set(dep.name, { entry: dep.entry, files })
  }
  if (inputBytes > MAX_INPUT) throw new Error('Pattern or dependency snapshot exceeds development limit')
  const certified = !options.forceFresh && deps.size===0 ? proveReusableParts(sources,entry) : undefined
  const sdk = new Map(SDK_FILES.map(file => [file, readFileSync(new URL('../../sdk/src/' + file, import.meta.url), 'utf8')]))
  const plugin: Plugin = {
    name: 'sealed-pattern-modules',
    setup(b) {
      b.onResolve({ filter: /.*/ }, args => {
        try {
          if (args.kind === 'entry-point' && args.path === 'nui:bootstrap') return { path: args.path, namespace: 'bootstrap' }
          if (args.namespace === 'bootstrap') {
            if (args.path === 'nui:entry') return { path: entry.file, namespace: 'pattern' }
            if (args.path === '@nuinuicad/sdk/development') return { path: 'development.ts', namespace: 'sdk' }
          }
          if (args.namespace === 'sdk') {
            const path = resolveRelative(args.importer, args.path)
            if (!sdk.has(path)) throw new Error('Missing SDK module')
            return { path, namespace: 'sdk' }
          }
          if (args.namespace === 'pattern' && args.path === '@nuinuicad/sdk') return { path: 'index.ts', namespace: 'sdk' }
          if (args.namespace === 'pattern' || args.namespace.startsWith('dep:')) {
            if (args.path.startsWith('./') || args.path.startsWith('../')) {
              const path = resolveRelative(args.importer, args.path)
              const files = args.namespace === 'pattern' ? sources : deps.get(args.namespace.slice(4))?.files
              if (!files?.has(path)) throw new Error('Missing or unapproved module: ' + args.path)
              return { path, namespace: args.namespace }
            }
            const dep = deps.get(args.path)
            if (dep) return { path: dep.entry, namespace: 'dep:' + args.path }
            throw new Error('Missing or unapproved dependency: ' + args.path)
          }
          throw new Error('Unapproved import: ' + args.path)
        } catch (error) {
          return { errors: [{ text: String(error instanceof Error ? error.message : error) }] }
        }
      })
      b.onLoad({filter: /.*/}, args => {
        if (args.namespace === 'bootstrap') return { contents: WORKER_BOOTSTRAP.replace('__NUI_REUSABLE__',String(certified!==undefined)), loader: 'js' }
        const files = args.namespace === 'pattern' ? sources : args.namespace === 'sdk' ? sdk : deps.get(args.namespace.slice(4))?.files
        const text = files?.get(args.path)
        if (text === undefined) return { errors: [{ text: 'Missing sealed module' }] }
        try {
          if (args.namespace !== 'sdk') checkSource(args.path, text)
          return { contents: args.namespace==='pattern' ? certified?.get(args.path)??text : text, loader: loader(args.path) }
        } catch (error) {
          return { errors: [{ text: String(error instanceof Error ? error.message : error) }] }
        }
      })
    },
  }
  const result = await build({
    entryPoints: ['nui:bootstrap'], plugins: [plugin], bundle: true, platform: 'browser', format: 'iife',
    target: 'es2022', write: false, logLevel: 'silent', sourcemap: false, metafile: true,
  })
  if (result.warnings.length) throw new Error('Unsupported Worker module: ' + result.warnings.map(w => w.text).join('; '))
  // Independently reconcile the proof against the actual bundled module
  // graph. Any executable input not covered by the certified snapshot or
  // trusted bootstrap/SDK namespace forces an ordinary fresh bundle.
  if (certified) {
    const inputs=Object.keys(result.metafile?.inputs??{})
    const covered=inputs.length>0&&inputs.every(id=>id==='bootstrap:nui:bootstrap'
      ||id.startsWith('sdk:')&&sdk.has(id.slice(4))
      ||id.startsWith('pattern:')&&certified.has(id.slice(8)))
    if(!covered)return preparePattern(snapshot,entry,authority,{forceFresh:true})
  }
  const bundle = result.outputFiles?.[0]?.text
  if (!bundle || Buffer.byteLength(bundle) > MAX_BUNDLE) throw new Error('Worker bundle exceeds development limit')
  return Object.freeze({ ...identity, bundle, ...(certified?{reusable:true as const}:{}) })
}

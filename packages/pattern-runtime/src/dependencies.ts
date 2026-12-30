import { createHash } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, posix } from 'node:path'
import type { DependencyIdentity } from './contracts.ts'

export type SourceFile = Readonly<{ path: string; text: string }>
export type DependencySnapshot = Readonly<DependencyIdentity & { entry: string; files: readonly SourceFile[] }>

export function sourcePath(value: string): string {
  if (!value || value.includes('\\') || value.includes('\0') || posix.isAbsolute(value)
    || posix.normalize(value) !== value || value === '..' || value.startsWith('../') || value === '.') {
    throw new Error('Invalid project-relative module path')
  }
  return value
}

function inside(root: string, filename: string): string {
  const actual = realpathSync(filename)
  const fromRoot = relative(root, actual)
  if (fromRoot.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) || fromRoot === '..' || isAbsolute(fromRoot)) {
    throw new Error('Dependency path leaves its approved installed directory')
  }
  return actual
}

export function sourceFingerprint(sources: ReadonlyMap<string,string>):string {
  return createHash('sha256').update(JSON.stringify(
    [...sources.entries()].sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0))).digest('hex')
}

export function dependencyFingerprint(name: string, version: string, entry: string, files: readonly SourceFile[]): string {
  return createHash('sha256').update(JSON.stringify([name, version, entry,
    files.map(f => [f.path, f.text]).sort((a,b) => a[0]! < b[0]! ? -1 : a[0]! > b[0]! ? 1 : 0)])).digest('hex')
}

// Host-side inspection only. The host selects the supported ESM entry and
// exact installed files before approval. No package is executed, fetched,
// installed, or resolved outside the project lock and installation.
export function inspectInstalledDependency(projectRoot: string, name: string, entry: string, files: readonly string[]): DependencySnapshot {
  if (!/^(?:@[a-zA-Z0-9._-]+\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) throw new Error('Invalid package name')
  const root = realpathSync(projectRoot)
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  const nodeModules = inside(root, join(root, 'node_modules'))
  const packageRoot = inside(nodeModules, join(nodeModules, name))
  const manifest = JSON.parse(readFileSync(inside(packageRoot, join(packageRoot, 'package.json')), 'utf8'))
  if (manifest.name !== name || typeof manifest.version !== 'string'
    || lock.packages?.['node_modules/' + name]?.version !== manifest.version) {
    throw new Error('Installed dependency does not match the project lock: ' + name)
  }
  sourcePath(entry)
  if (new Set(files).size !== files.length || !files.includes(entry)) throw new Error('Dependency entry is not in the selected files')
  const selected = files.map(path => {
    sourcePath(path)
    return Object.freeze({ path, text: readFileSync(inside(packageRoot, resolve(packageRoot, path)), 'utf8') })
  })
  const fingerprint = dependencyFingerprint(name, manifest.version, entry, selected)
  return Object.freeze({ name, version: manifest.version, entry, fingerprint, files: Object.freeze(selected) })
}

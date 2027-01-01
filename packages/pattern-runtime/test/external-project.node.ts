import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { collectCanvasSources, inspectCanvasEntries, inspectInstalledDependency, inspectPatternIdentity, preparePattern } from '../src/compiler.ts'
import type { PatternSnapshot } from '../src/compiler.ts'
import type { Entry } from '../src/contracts.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const wasmPath = process.env.NUI_GEOMETRY_WASM
if (!wasmPath) throw Error('Set NUI_GEOMETRY_WASM')
const wasm = resolve(wasmPath)
const read = (file: string) => readFileSync(file, 'utf8')
const decimalName = 'decimal.js'

const part = `
import { definePart, offset, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'
export const Piece = definePart({
  draw: ({ base, width }: { base: Point; width: number }) => {
    const end = offset(base, width, 0)
    const edge = segment(base, end)
    return { drawing: { outline: { edge } }, refs: { end, length: edge.length } }
  },
})
`
const preview = `
import { canvas, point } from '@nuinuicad/sdk'
import { Piece } from './piece.ts'
export const view = canvas({ draw: () => Piece({base: point(5, 7), width: 12}) })
export const unused = canvas({ draw: () => { throw Error('Unselected Canvas executed') } })
`
const measured = `
import Decimal from 'decimal.js'
import { point } from '@nuinuicad/sdk'
import { Piece } from './piece.ts'
export function measure({ width }: { width: number }) {
  const piece = Piece({base: point(5, 7), width})
  return { x: piece.end.x, y: piece.end.y, length: piece.length, rounded: new Decimal(piece.length).toFixed(2) }
}
export function unused() { throw Error('Unselected execution entry ran') }
`
const authorTypes = `
import { point } from '@nuinuicad/sdk'
import { Piece } from './piece.ts'
const piece = Piece({base: point(5, 7), width: 12})
const length: number = piece.length
void length
// @ts-expect-error private drawing is not in the public result
void piece.outline
// @ts-expect-error wrong part input type
Piece({base: point(5, 7), width: '12'})
// @ts-expect-error host initialization is not in the author API
import { initializeGeometryWasm } from '@nuinuicad/sdk'
// @ts-expect-error source/edit authority is not in the author API
import { traceSourceCall } from '@nuinuicad/sdk'
// @ts-expect-error host Canvas execution is not in the author API
import { runCanvas } from '@nuinuicad/sdk'
`
const host = `
import { readFileSync } from 'node:fs'
import * as author from '@nuinuicad/sdk'
import { initializeGeometryWasm, runCanvas } from '@nuinuicad/sdk/development'
import { view } from './preview.ts'
import { measure } from './measure.ts'
import assert from 'node:assert/strict'
for (const key of ['initializeGeometryWasm','traceSourceCall','runCanvas']) assert.equal(Object.hasOwn(author,key),false)
assert.throws(() => measure({width:12}), /not been initialized/)
initializeGeometryWasm(new WebAssembly.Module(readFileSync(process.argv[2]!)))
const piece = runCanvas(view)
assert.deepEqual(Object.keys(piece).sort(), ['end','length'])
console.log(JSON.stringify([measure({width:12}),measure({width:18})]))
`

function writeProject(dir: string) {
  const modules = join(dir, 'node_modules')
  const sdk = join(modules, '@nuinuicad/sdk')
  mkdirSync(sdk, { recursive: true })
  cpSync(join(root, 'packages/sdk/package.json'), join(sdk, 'package.json'))
  cpSync(join(root, 'packages/sdk/src'), join(sdk, 'src'), { recursive: true })
  cpSync(join(root, 'node_modules', decimalName), join(modules, decimalName), { recursive: true })
  const repoLock = JSON.parse(read(join(root, 'package-lock.json')))
  const dependency = repoLock.packages['node_modules/' + decimalName]
  assert.equal(dependency.version, JSON.parse(read(join(modules, decimalName, 'package.json'))).version)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'synthetic-external-pattern', private: true, type: 'module', dependencies: { [decimalName]: dependency.version } }))
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify({ name: 'synthetic-external-pattern', lockfileVersion: 3, packages: { '': { dependencies: { [decimalName]: dependency.version } }, ['node_modules/' + decimalName]: dependency } }))
  for (const [file, text] of Object.entries({'piece.ts':part,'preview.ts':preview,'measure.ts':measured,'author-types.ts':authorTypes,'host.ts':host})) writeFileSync(join(dir,file), text)
  writeFileSync(join(dir,'tsconfig.json'), JSON.stringify({
    compilerOptions: { target:'ES2023', lib:['ES2023','DOM'], module:'ESNext', moduleResolution:'Bundler',
      allowImportingTsExtensions:true, verbatimModuleSyntax:true, strict:true, noUncheckedIndexedAccess:true,
      exactOptionalPropertyTypes:true, noEmit:true, types:[], skipLibCheck:false },
    files:['piece.ts','preview.ts','measure.ts','author-types.ts'],
  }))
}

test('independent directory: ordinary author types, selected SDK/WASM, separate host and sealed existing dependency', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nui-external-project-'))
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  const server = createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  try {
    writeProject(dir)
    const env = {...process.env, NODE_PATH:'', NODE_OPTIONS:''}
    // Actual compiler, but resolution starts at the independent project's own directory:
    // no paths mapping, workspace symlink, VS Code ambient types or host source in author check.
    const typecheck = spawnSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(dir,'tsconfig.json')],{cwd:dir,env,encoding:'utf8'})
    assert.equal(typecheck.status,0,typecheck.stdout+typecheck.stderr)
    // The private SDK exports TypeScript source, not a published JavaScript package.
    // An ordinary consumer bundler compiles that source in the external project.
    await build({absWorkingDir:dir,entryPoints:['host.ts'],bundle:true,platform:'node',format:'esm',target:'node24',outfile:join(dir,'host.mjs')})
    const direct = spawnSync(process.execPath,['host.mjs',wasm],{cwd:dir,env,encoding:'utf8'})
    assert.equal(direct.status,0,direct.stderr)
    const expected = [{x:17,y:7,length:12,rounded:'12.00'},{x:23,y:7,length:18,rounded:'18.00'}]
    assert.deepEqual(JSON.parse(direct.stdout),expected)

    const dep = inspectInstalledDependency(dir,decimalName,'decimal.mjs',['decimal.mjs'])
    const files = ['piece.ts','measure.ts','preview.ts'].map(path=>({path,text:read(join(dir,path))}))
    const snapshot: PatternSnapshot = {projectId:'external-synthetic',revision:'1',files,dependencies:[dep]}
    const entry: Entry = {file:'measure.ts',exportName:'measure'}
    const authority = {...inspectPatternIdentity(snapshot,entry),trusted:true}
    await assert.rejects(preparePattern(snapshot,entry,{...authority,trusted:false}),/not authorized/)
    await assert.rejects(preparePattern(snapshot,{...entry,exportName:'unused'},authority),/not authorized/)
    const noDeps = {...snapshot,dependencies:[]}
    await assert.rejects(preparePattern(noDeps,entry,{...inspectPatternIdentity(noDeps,entry),trusted:true}),/unapproved dependency/)
    const hostImport = {...snapshot,files:files.map(f=>f.path==='measure.ts'?{...f,text:"import {runCanvas} from '@nuinuicad/sdk/development'; export function measure(){return runCanvas}"}:f)}
    await assert.rejects(preparePattern(hostImport,entry,{...inspectPatternIdentity(hostImport,entry),trusted:true}),/unapproved dependency/)
    const selected = await preparePattern(snapshot,entry,authority)
    const canvasEntry = {file:'preview.ts',exportName:'view'}
    const canvasSnapshot = {...snapshot,files:collectCanvasSources(canvasEntry.file,file=>read(join(dir,file))),dependencies:[]}
    assert.deepEqual(canvasSnapshot.files.map(f=>f.path).sort(),['piece.ts','preview.ts'])
    assert.deepEqual(inspectCanvasEntries(canvasSnapshot,canvasEntry.file),['unused','view'])
    const canvasAuthority = {...inspectPatternIdentity(canvasSnapshot,canvasEntry),trusted:true}
    const selectedCanvas = await preparePattern(canvasSnapshot,canvasEntry,canvasAuthority,{canvasPreview:true})

    const executable = [process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
    if (!executable) throw Error('Sandbox-enabled Chromium required')
    const hostBundle = (await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
    await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
    const address=server.address(); assert.ok(address&&typeof address!=='string')
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage()
    await page.goto('http://127.0.0.1:'+address.port)
    await page.addScriptTag({content:hostBundle})
    const bytes=[...readFileSync(wasm)]
    await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
    for (const [i,width] of [12,18].entries()) {
      const result=await page.evaluate(({pattern,bytes,width})=>window.patternTest.run(pattern,bytes,{width}),{pattern:selected,bytes,width})
      assert.deepEqual(result,{status:'success',value:expected[i]})
    }
    await page.evaluate(a=>window.patternTest.reset(a,5000),canvasAuthority)
    const result=await page.evaluate(({pattern,bytes})=>window.patternTest.run(pattern,bytes,{}),{pattern:selectedCanvas,bytes})
    assert.equal(result.status,'success')
    if(result.status!=='success')throw Error('Selected Canvas did not execute')
    const edge=result.canvasGeometry?.find(g=>g.kind==='segment')
    assert.equal(edge?.kind,'segment')
    if(edge?.kind!=='segment')throw Error('Missing segment')
    assert.deepEqual(edge.start,{x:5,y:7})
    assert.deepEqual(edge.end,{x:17,y:7})
    assert.deepEqual(result.canvasGeometry?.filter(g=>g.kind!=='point').map(g=>g.path),[['outline','edge']])
    const endpoints=result.canvasGeometry?.filter(g=>g.kind==='point')
    assert.equal(endpoints?.length,2)
    assert.deepEqual(endpoints?.map(g=>g.point).sort((a,b)=>a.x-b.x),[{x:5,y:7},{x:17,y:7}])
  } finally {
    await browser?.close()
    if(server.listening)await new Promise<void>(r=>server.close(()=>r()))
    rmSync(dir,{recursive:true,force:true})
  }
})

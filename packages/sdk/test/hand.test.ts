import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, mkdirSync, cpSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import ts from 'typescript'
import { pick, bezier, offset, point, polar, between, segment, polarLine, arc, through, polyline, reverse, join as joinPaths, onLine, distance, angle, spreadAngle, lineDistance, lineAngle, pathDistance, tangentAngle, intersection, commonTangent, tangentOffset, bezierExtremePoint, bezierBulgePoint, extract, split, offsetLine } from '@nuinuicad/sdk'
import { initializeGeometryWasm, inspectBezierEvidence, inspectArcEvidence, canvasGeometry } from '@nuinuicad/sdk/development'
import { drawMeasuredHand } from '../examples/measure.ts'
import { DartMixed, DartNamed, drawMeasuredHandPositional } from '../examples/argumentForms.ts'
import { nativeReference } from './native-reference.ts'
import type { HandCase } from './native-reference.ts'

const path = process.env.NUI_GEOMETRY_WASM
if (!path) throw new Error('Set NUI_GEOMETRY_WASM')
const wasm = resolve(path)
const initial = { x: 24, y: 8, width: 12 }
const cases: readonly HandCase[] = [initial, { x: 48, y: -7, width: 12 }, { ...initial, width: 18 }, initial]
const sdk = fileURLToPath(new URL('../', import.meta.url))
function near(a: unknown, b: unknown) {
  assert.equal(typeof a, 'number')
  assert.equal(typeof b, 'number')
  assert.ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs((a as number) - (b as number)) < 1e-9, `${a} != ${b}`)
}
function record(value: unknown): Record<string, unknown> {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
function xy(a: unknown, b: unknown) {
  const aa = record(a), bb = record(b)
  near(aa.x, bb.x); near(aa.y, bb.y)
}
function comparison(actual: ReturnType<typeof drawMeasuredHand>, evidence: ReturnType<typeof inspectBezierEvidence>, reference: Map<string, unknown>) {
  const hand = actual.hand
  for (const name of ['upper', 'lower', 'tip'] as const) xy(hand[name], reference.get(name))
  const curve = record(reference.get('curve'))
  const baseline = record(reference.get('baseline'))
  const nativeSegments = curve.segments as unknown[]
  assert.equal(nativeSegments.length, 2)
  assert.equal(evidence.segments.length, 2)
  assert.equal(evidence.joins.length, 1)
  xy(evidence.joins[0], reference.get('tip'))
  for (const [i, cubic] of evidence.segments.entries()) {
    const expected = record(nativeSegments[i])
    for (const key of ['start', 'control1', 'control2', 'end'] as const) xy(cubic[key], expected[key])
  }
  xy(hand.curve.start, reference.get('upper'))
  xy(hand.curve.end, reference.get('lower'))
  near(hand.curve.length, curve.length)
  near(hand.curve.startAngleDeg, curve.startTangentAngleDeg)
  near(hand.curve.endAngleDeg, curve.endTangentAngleDeg)
  xy(hand.baseline.start, baseline.start)
  xy(hand.baseline.end, baseline.end)
  near(hand.baseline.length, baseline.length)
  const expectedDistance = (curve.length as number) / 2 + (record(reference.get('upper')).x as number)
  near(actual.distance, expectedDistance)
  near(actual.mark.x, record(reference.get('upper')).x)
  near(actual.mark.y, (record(reference.get('upper')).y as number) + expectedDistance)
}

test('standalone consumer, real WASM, independent native oracle and changed inputs', () => {
  // Importing authored modules alone did not evaluate anything.
  assert.throws(() => point({ x: 1, y: 2 }), /not been initialized/)
  assert.throws(() => drawMeasuredHand(initial), /not been initialized/)
  initializeGeometryWasm(new WebAssembly.Module(readFileSync(wasm)))
  const isolated = mkdtempSync(join(tmpdir(), 'nui-sdk-consumer-'))
  try {
    const isolatedSdk = join(isolated, 'sdk')
    mkdirSync(isolatedSdk)
    cpSync(join(sdk, 'package.json'), join(isolatedSdk, 'package.json'))
    cpSync(join(sdk, 'src'), join(isolatedSdk, 'src'), { recursive: true })
    cpSync(join(sdk, 'examples'), join(isolated, 'examples'), { recursive: true })
    mkdirSync(join(isolated, 'test'))
    cpSync(join(sdk, 'test/consumer.ts'), join(isolated, 'test/consumer.ts'))
    mkdirSync(join(isolated, 'node_modules/@nuinuicad'), { recursive: true })
    symlinkSync('../../sdk', join(isolated, 'node_modules/@nuinuicad/sdk'), 'dir')
    const clean = spawnSync(process.execPath, ['test/consumer.ts', JSON.stringify(cases)], {
      cwd: isolated, env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', NUI_GEOMETRY_WASM: wasm },
      encoding: 'utf8', maxBuffer: 1024 * 1024,
    })
    assert.equal(clean.status, 0, clean.stderr)
    const standalone = JSON.parse(clean.stdout)
    const references = nativeReference(cases)
    const results = cases.map((c, i) => {
      const actual = drawMeasuredHand(c)
      const evidence = inspectBezierEvidence(actual.hand.curve)
      const reference = references[i]
      assert.ok(reference)
      comparison(actual, evidence, reference)
      const positional = drawMeasuredHandPositional(c)
      const positionalEvidence = inspectBezierEvidence(positional.hand.curve)
      comparison(positional, positionalEvidence, reference)
      assert.deepEqual(positional, actual)
      assert.deepEqual(positionalEvidence, evidence)
      // The synthetic dart independently exercises reordered keys/shorthand,
      // option objects, and omission of intermediates. Compare actual controls
      // as well as measurements, not merely the rendered path.
      const origin = point(c.x, c.y)
      const dart = DartNamed({ origin, width: c.width })
      const mixed = DartMixed({ origin, width: c.width })
      assert.deepEqual(mixed, dart)
      assert.deepEqual(inspectBezierEvidence(mixed.curve), inspectBezierEvidence(dart.curve))
      near(mixed.mouth.length, c.width)
      near(mixed.tip.y, c.y - c.width * 2)
      assert.equal(inspectBezierEvidence(mixed.curve).segments.length, 1)
      // JSON drops only the private type brands; compare its actual SDK values.
      assert.deepEqual(JSON.parse(JSON.stringify({ ...actual, evidence })), standalone[i])
      return actual
    })
    const first = results[0]!, moved = results[1]!, wider = results[2]!, again = results[3]!
    near(first.hand.curve.length, moved.hand.curve.length)
    assert.ok(Math.abs(first.hand.curve.length - wider.hand.curve.length) > 0.1)
    near(moved.hand.upper.x - first.hand.upper.x, 24)
    near(moved.hand.upper.y - first.hand.upper.y, -15)
    near(first.hand.baseline.length, 12)
    near(wider.hand.baseline.length, 18)
    assert.notEqual(first.hand.curve, again.hand.curve)
    assert.deepEqual(first, again)

    // Discriminators: compare an intentionally swapped knot to the actual
    // native oracle; stale geometry cannot pass the different notch/width case.
    const curve = bezier({ start: first.hand.upper, startAngle: 150, startLength: 7,
      intermediates: [{ point: first.hand.tip, angle: -80, incoming: 6, outgoing: 4 }],
      end: first.hand.lower, endAngle: -160, endLength: 9 })
    assert.throws(() => comparison({ ...first, hand: { ...first.hand, curve } }, inspectBezierEvidence(curve), references[0]!))
    assert.throws(() => comparison(first, inspectBezierEvidence(first.hand.curve), references[1]!))

    assert.ok(Object.isFrozen(first.hand) && Object.isFrozen(first.hand.curve) && Object.isFrozen(first.hand.upper))
    const retained = JSON.stringify(first)
    assert.throws(() => point({ x: Number.NaN, y: 2 }), /finite/)
    assert.throws(() => point({ x: '1', y: 2 } as unknown as Parameters<typeof point>[0]), /finite/)
    assert.throws(() => point({ x: 1 } as unknown as Parameters<typeof point>[0]), /Missing argument/)
    assert.throws(() => polar({ from: first.hand.upper, angle: 0, distence: 2 } as unknown as Parameters<typeof polar>[0]), /Unknown argument/)
    assert.throws(() => offset({ from: first.hand.curve, dx: 0, dy: 0 } as unknown as Parameters<typeof offset>[0]), /constructed Point/)
    assert.throws(() => offset({ from: point({ x: 1e308, y: 0 }), dx: 1e308, dy: 0 }), /Geometry:/)
    const validBezier = { start: first.hand.upper, startAngle: 150, startLength: 7,
      end: first.hand.lower, endAngle: -160, endLength: 9 }
    assert.throws(() => bezier({ ...validBezier, intermediates: null } as unknown as Parameters<typeof bezier>[0]), /array/)
    assert.throws(() => bezier({ ...validBezier, intermediates: [{ point: first.hand.tip, angle: 0, incoming: NaN, outgoing: 1 }] }), /finite/)
    assert.throws(() => bezier({ ...validBezier, intermediates: [{ point: first.hand.tip, angle: 0, incoming: 1 }] } as unknown as Parameters<typeof bezier>[0]), /Missing argument/)
    assert.equal(inspectBezierEvidence(bezier(validBezier)).segments.length, 1)
    const { start, end, ...options } = validBezier
    assert.deepEqual(bezier(start, end, options), bezier(validBezier))
    assert.deepEqual(inspectBezierEvidence(bezier(start, end, options)), inspectBezierEvidence(bezier(validBezier)))
    assert.deepEqual(point(1, 2), point({ x: 1, y: 2 }))
    assert.deepEqual(polar(start, 90, -4), polar({ from: start, angle: 90, distance: -4 }))
    assert.deepEqual(offset(start, -3, -2), offset({ from: start, dx: -3, dy: -2 }))
    assert.deepEqual(segment(end, start), segment({ end: start, start: end }))
    for (const f of [point, offset, polar, segment, bezier]) assert.equal(f.length, 1)
    // Ordinary JS bypasses TypeScript types. Keep runtime arity/role validation
    // at the same SDK boundary for every public form.
    const invalid = (fn: (...args: never[]) => unknown, args: unknown[], message: RegExp) =>
      assert.throws(() => Reflect.apply(fn, undefined, args), message)
    invalid(point, [1], /named object/)
    invalid(point, [1, 2, 3], /positional arguments/)
    invalid(point, [{ x: 1, y: 2 }, 3], /finite/)
    invalid(point, [Number.NaN, 2], /finite/)
    invalid(offset, [start, 1], /positional arguments/)
    invalid(offset, [first.hand.curve, 0, 0], /constructed Point/)
    invalid(offset, [start, Infinity, 0], /finite/)
    invalid(polar, [start, '90', 5], /finite/)
    invalid(polar, [start, 90, NaN], /finite/)
    invalid(segment, [start, end, start], /positional arguments/)
    invalid(segment, [{ start, end, extra: 1 }], /Unknown argument/)
    invalid(bezier, [start, end], /start, end, and options/)
    invalid(bezier, [start, end, options, 5], /start, end, and options/)
    invalid(bezier, [start, end, { startAngle: 0, startLength: 2, endAngle: 90 }], /Missing argument/)
    invalid(bezier, [start, end, { ...options, end }], /Unknown argument|cannot contain/)
    invalid(bezier, [start, end, { ...options, typo: 5 }], /Unknown argument/)
    invalid(bezier, [start, end, { ...options, intermediates: null }], /array/)
    invalid(bezier, [start, end, { ...options, endLength: NaN }], /finite/)
    const hiddenEndpoint = Object.defineProperty({ ...options }, 'start', { value: start })
    invalid(bezier, [start, end, hiddenEndpoint], /Unknown argument: start/)
    const hiddenWrongKey = Object.defineProperty({ ...options }, 'typo', { value: 3 })
    invalid(bezier, [start, end, hiddenWrongKey], /Unknown argument: typo/)
    const hiddenNamed = Object.defineProperty({ x: 1, y: 2 }, 'typo', { value: 3 })
    invalid(point, [hiddenNamed], /Unknown argument: typo/)
    assert.deepEqual(point(start), start) // SDK-private brand is not an authored argument role
    const hiddenRequired = Object.defineProperty({ ...options }, 'startAngle', { value: options.startAngle, enumerable: false })
    assert.deepEqual(bezier(start, end, hiddenRequired), bezier(start, end, options))
    const degenerate = segment({ start: first.hand.upper, end: first.hand.upper })
    assert.equal(degenerate.length, 0)
    assert.equal(degenerate.startAngleDeg, undefined)
    assert.equal(degenerate.endAngleDeg, undefined)
    assert.deepEqual(drawMeasuredHand(initial), again)
    assert.equal(JSON.stringify(first), retained)
    assert.deepEqual(drawMeasuredHand(cases[1]!), moved)
    assert.throws(() => initializeGeometryWasm(new WebAssembly.Module(readFileSync(wasm))), /already initialized/)
  } finally {
    rmSync(isolated, { recursive: true, force: true })
  }
})

test('actual SDK arcs use Rust exact measurements and typed argument forms',()=>{
  const center=point(0,0)
  const named=arc({center,radius:10}),pos=arc(center,10,0,90),mixed=arc(center,10,{endAngle:90})
  assert.notEqual(named,pos)
  assert.equal(named.center,center)
  assert.deepEqual(named,pos);assert.deepEqual(mixed,named)
  near(named.length,5*Math.PI);near(named.startAngleDeg,90);near(named.endAngleDeg,0)
  near(named.startRadiusAngleDeg,0);near(named.endRadiusAngleDeg,90)
  const cw=arc({center,radius:10,direction:'clockwise'})
  near(cw.sweepAngleDeg,-270);near(cw.length,15*Math.PI)
  near(cw.startAngleDeg,270);near(cw.endAngleDeg,180)
  const zero=arc(center,10,{startAngle:0,endAngle:0,direction:'clockwise'})
  assert.equal(zero.direction,'clockwise');near(zero.length,0);assert.equal(zero.startAngleDeg,undefined)
  const full=arc(center,10,0,360,'clockwise');near(full.sweepAngleDeg,-360);near(full.length,20*Math.PI)
  near(inspectArcEvidence(full).endAngleDeg,360)
  const tiny=arc(center,1e-10);assert.equal(tiny.startAngleDeg,undefined);assert.equal(tiny.startRadiusAngleDeg,undefined)
  const p1=point(10,0),p2=point(0,-10),p3=point(-10,0)
  const circleArc=through({point1:p1,point2:p2,point3:p3})
  assert.deepEqual(circleArc,through(p1,p2,p3,0,90))
  assert.deepEqual(circleArc,through(p1,p2,p3,{endAngle:90}))
  near(circleArc.length,5*Math.PI);xy(circleArc.end,{x:0,y:10})
  assert.throws(()=>arc(center,0),/positive/)
  assert.throws(()=>arc(center,100,1e16,1e16+90),/inconsistent/)
  assert.throws(()=>arc(center,100,1e20,1e20+16384),/inconsistent/)
  assert.throws(()=>arc(point(1e16,1e16),1),/precision/)
  near(arc(center,10,1e308,1e308).length,0)
  assert.throws(()=>through(point(0,0),point(1,0),point(2,0)),/nondegenerate/)
  assert.throws(()=>arc({center:{x:0,y:0} as never,radius:10}),/constructed Point/)
  assert.throws(()=>arc({center,radius:10,direction:'invalid' as never}),/clockwise/)
  near(arc(center,10).length,5*Math.PI)
  let reads=0
  const hiddenOption=Object.defineProperty({},'endAngle',{get(){reads++;return 90},enumerable:false})
  near(arc(center,10,hiddenOption).length,5*Math.PI)
  assert.equal(reads,1,'optional getter is consumed once even if non-enumerable')
  const namedGetter={get center(){reads++;return center},get radius(){reads++;return 10},get startAngle(){reads++;return 0},get direction(){reads++;return 'clockwise' as const}}
  near(arc(namedGetter).length,15*Math.PI);assert.equal(reads,5,'actual named options are consumed exactly once')
  near(arc(center,10,Object.create({endAngle:180})).length,5*Math.PI)

})

test('strict SDK types reject invalid author arguments at the intended lines', () => {
  const configFile = join(sdk, 'tsconfig.json')
  const config = ts.readConfigFile(configFile, ts.sys.readFile)
  assert.equal(config.error, undefined)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, sdk)
  assert.deepEqual(parsed.errors, [])
  const host = ts.createCompilerHost(parsed.options)
  // The three formerly unsupported Named<Path> endpoint operations now
  // have exact positive type assertions. Retain every other old negative
  // and independently check the new discriminated Path author fixture.
  const controls = [
    {file:join(sdk,'test/types.ts'),count:113},
    {file:join(sdk,'test/path-types.ts'),count:14},
  ].map(({file,count})=>{
    const source=readFileSync(file,'utf8')
    const lines=source.split('\n').flatMap((line,i)=>line.includes('// @ts-expect-error ')?[i+2]:[])
    assert.equal(lines.length,count,file)
    return {file,source,lines}
  })
  const expected=controls.flatMap(({file,lines})=>lines.map(line=>JSON.stringify([file,line]))).sort()
  const positive = ts.getPreEmitDiagnostics(ts.createProgram(parsed.fileNames, parsed.options, host))
  assert.deepEqual(positive.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')), [])
  const read = host.readFile.bind(host)
  host.readFile = file => controls.find(control=>control.file===file)?.source.replaceAll('@ts-expect-error','negative-control')??read(file)
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram(parsed.fileNames, parsed.options, host))
  const actual = new Set(diagnostics.map(d => d.file&&d.start!==undefined?
    JSON.stringify([d.file.fileName,d.file.getLineAndCharacterOfPosition(d.start).line+1]):'unexpected diagnostic'))
  assert.deepEqual([...actual].sort(),expected)
})

test('actual TypeScript Language Service reports resolved SDK signature roles, units and option keys', () => {
  const file = join(sdk, 'test/synthetic-signature-author.ts')
  const draftFile = join(sdk, 'test/synthetic-signature-draft.ts')
  const common = `import { point, offset, polar, segment, bezier } from '@nuinuicad/sdk'\n`
  const source = common + `
const start = point(/*PX*/1, /*PY*/2)
const end = offset(/*OF*/start, /*DX*/2, /*DY*/3)
const p = polar(/*PF*/start, /*PA*/90, /*PD*/5)
const l = segment(/*LS*/start, /*LE*/end)
const q = point(/*PN*/{x:1,y:2})
const o = offset(/*ON*/{from:start,dx:2,dy:3})
const r = segment(/*LN*/{end,start})
const s = polar(/*POLARN*/{from:start, /*KANGLE*/angle:90, /*KDIST*/distance:5})
const b = bezier(/*BS*/start, /*BE*/end, /*BO*/{/*BANGLE*/startAngle:0,startLength:1,/*EANGLE*/endAngle:90,endLength:2})
const n = bezier(/*BN*/{start,end,startAngle:0,startLength:1,endAngle:90,endLength:2})
`
  // Incomplete author text gives signature help and contextual key completion
  // without pretending it is a valid executable pattern.
  const draft = common + `const a=point(0,0); const b=point(1,2);
const d=bezier(a,b,{/*EMPTY*/}); const p=polar(a,/*ANGLE_DRAFT*/ );`
  const virtual = new Map([[file, source], [draftFile, draft]])
  const read = (path: string) => virtual.get(path) ?? ts.sys.readFile(path)
  const config = ts.readConfigFile(join(sdk, 'tsconfig.json'), ts.sys.readFile)
  assert.equal(config.error, undefined)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, sdk)
  assert.deepEqual(parsed.errors, [])
  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => parsed.options,
    getScriptFileNames: () => [file, draftFile],
    getScriptVersion: () => '0',
    getScriptSnapshot: path => {
      const value = read(path)
      return value === undefined ? undefined : ts.ScriptSnapshot.fromString(value)
    },
    getCurrentDirectory: () => sdk,
    getDefaultLibFileName: options => ts.getDefaultLibFilePath(options),
    fileExists: path => virtual.has(path) || ts.sys.fileExists(path),
    readFile: read,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: path => ts.sys.realpath?.(path) ?? path,
  }
  const service = ts.createLanguageService(host)
  const position = (path: string, marker: string) => {
    const comment = `/*${marker}*/`
    const pos = virtual.get(path)!.indexOf(comment)
    assert.notEqual(pos, -1)
    return pos + comment.length
  }
  const signature = (path: string, marker: string, active: number, names: readonly string[], type: RegExp, doc: RegExp) => {
    const help = service.getSignatureHelpItems(path, position(path, marker), { triggerReason: { kind: 'invoked' } })
    assert.ok(help, marker)
    assert.equal(help.argumentIndex, active, marker)
    assert.equal(help.items.length, 2, marker)
    const selected = help.items[help.selectedItemIndex]!
    assert.deepEqual(selected.parameters.map(p => p.name), names, marker)
    assert.match(ts.displayPartsToString(selected.parameters[active]!.displayParts), type, marker)
    assert.match(ts.displayPartsToString(selected.parameters[active]!.documentation), doc, marker)
    return selected
  }
  try {
    assert.deepEqual(service.getSemanticDiagnostics(file), [])
    const xy = ['x', 'y'], offsets = ['from', 'dx', 'dy'], polars = ['from', 'angle', 'distance'], ends = ['start', 'end'], curves = ['start', 'end', 'options']
    signature(file, 'PX', 0, xy, /x: number/, /mm.*right/)
    signature(file, 'PY', 1, xy, /y: number/, /mm.*up/)
    signature(file, 'OF', 0, offsets, /from: Point/, /Reference point/)
    signature(file, 'DX', 1, offsets, /dx: number/, /mm.*right/)
    signature(file, 'DY', 2, offsets, /dy: number/, /mm.*up/)
    signature(file, 'PF', 0, polars, /from: Point/, /Reference point/)
    signature(file, 'PA', 1, polars, /angle: number/, /degrees.*counterclockwise/)
    signature(file, 'PD', 2, polars, /distance: number/, /mm/)
    signature(file, 'LS', 0, ends, /start: Point/, /Starting endpoint/)
    signature(file, 'LE', 1, ends, /end: Point/, /Ending endpoint/)
    signature(file, 'BS', 0, curves, /start:.*(?:Point|pointKind)/, /Starting endpoint/)
    signature(file, 'BE', 1, curves, /end:.*(?:Point|pointKind)/, /Ending endpoint/)
    signature(file, 'BO', 2, curves, /options: (?:Checked)?BezierOptions/, /degrees.*mm.*optional/)
    signature(file, 'PN', 0, ['input'], /PointInput/, /mm/)
    signature(file, 'ON', 0, ['input'], /OffsetInput/, /mm/)
    signature(file, 'POLARN', 0, ['input'], /PolarInput/, /direction.*displacement/)
    signature(file, 'LN', 0, ['input'], /SegmentInput/, /endpoints/)
    signature(file, 'BN', 0, ['input'], /BezierInput/, /degrees.*mm/)
    signature(draftFile, 'ANGLE_DRAFT', 1, polars, /angle: number/, /degrees/)
    const quick = (marker: string, property: RegExp, doc: RegExp) => {
      const info = service.getQuickInfoAtPosition(file, position(file, marker) + 1)
      assert.ok(info, marker)
      assert.match(ts.displayPartsToString(info.displayParts), property, marker)
      assert.match(ts.displayPartsToString(info.documentation), doc, marker)
    }
    quick('KANGLE', /angle: number/, /degrees.*counterclockwise/)
    quick('KDIST', /distance: number/, /mm/)
    quick('BANGLE', /startAngle: number/, /degrees.*counterclockwise/)
    quick('EANGLE', /endAngle: number/, /180 degrees opposite/)
    const completions = service.getCompletionsAtPosition(draftFile, position(draftFile, 'EMPTY'), {})
    assert.ok(completions)
    assert.deepEqual(completions.entries.map(entry => entry.name).sort(),
      ['endAngle', 'endLength', 'intermediates', 'startAngle', 'startLength'])
  } finally { service.dispose() }
})

test('actual SDK polyline preserves exact native endpoints and ordered lengths',()=>{
  const a=point(0,0),b=point(3,0),c=point(3,4),points=[a,b,c]
  const open=polyline(points),named=polyline({points}),mixed=polyline(points,{closed:true}),closed=polyline(points,true)
  assert.deepEqual(open,named);assert.deepEqual(mixed,closed)
  assert.equal(open.length,7);assert.equal(open.closed,false);assert.equal(open.startAngleDeg,0);assert.equal(open.endAngleDeg,270)
  assert.equal(closed.length,12);assert.equal(closed.closed,true);assert.deepEqual(closed.start,closed.end)
  assert.equal(polyline([a,a,a],true).startAngleDeg,undefined)
  assert.equal(polyline([a,a,b]).length,3)
  assert.throws(()=>polyline([a]),/Polyline/)
  assert.throws(()=>polyline([a,b],true),/Polyline/)
  assert.throws(()=>polyline([a,point(-1e308,0),point(1e308,0)]),/Polyline/)
  const sparse=[a,b];delete sparse[0];assert.throws(()=>polyline(sparse),/dense/)
  // @ts-expect-error coordinates are not a constructed Point
  assert.throws(()=>polyline([a,{x:3,y:4}]),/constructed Point/)
  // @ts-expect-error closed is boolean
  assert.throws(()=>polyline(points,'yes'),/boolean/)
  // @ts-expect-error mixed form cannot duplicate points
  assert.throws(()=>polyline(points,{points}),/Unknown argument/)
  assert.equal(polyline(points).length,7)
})

test('SDK wire preserves exact finite JS point coordinates and subsequent path inputs',()=>{
  for(const x of [-958924274.6631385,989358246623.3817,-999990206550703.5,-961397491879556800000,Number.MIN_VALUE,-Number.MIN_VALUE,Number.MAX_VALUE,-Number.MAX_VALUE,-0]){
    const p=point(x,x)
    assert.equal(p.x,x);assert.equal(p.y,x)
  }
  const a=point(-958924274.6631385,2.718281828459045),b=point(989358246623.3817,3.141592653589793)
  const line=segment(a,b)
  assert.deepEqual(line.start,a);assert.deepEqual(line.end,b)
  const chain=polyline([a,b,point(0,0)])
  assert.deepEqual(chain.start,a)
  for(let i=0;i<1000;i++){
    const x=(Math.sin(i+1)*1e15)*(10**(i%20-10))
    assert.equal(point(x,0).x,x)
  }
})

test('actual SDK reverses native path kinds, controls, lengths and exact public geometry',()=>{
  const a=point(0,0),b=point(3,4),c=point(10,2)
  const line=segment(a,b),back=reverse(line)
  assert.equal(back.kind,'segment');assert.deepEqual(back.start,line.end);assert.deepEqual(back.end,line.start);assert.equal(back.length,line.length)
  assert.deepEqual(reverse(back).start,line.start);near(back.startAngleDeg,line.endAngleDeg)
  const degenerate=bezier(a,b,{startAngle:0,startLength:0,endAngle:45,endLength:0})
  near(degenerate.startAngleDeg,Math.atan2(4,3)*180/Math.PI);near(degenerate.endAngleDeg,Math.atan2(4,3)*180/Math.PI+180)
  const curve=bezier(a,c,{startAngle:20,startLength:2,intermediates:[{point:b,angle:45,incoming:1,outgoing:3}],endAngle:0,endLength:2})
  const reversed=reverse({path:curve}),old=inspectBezierEvidence(curve),next=inspectBezierEvidence(reversed)
  assert.equal(reversed.kind,'bezier');assert.equal(reversed.length,curve.length);assert.deepEqual(reversed.start,curve.end)
  assert.deepEqual(next.segments,[...old.segments].reverse().map(s=>({start:s.end,control1:s.control2,control2:s.control1,end:s.start})))
  assert.deepEqual(inspectBezierEvidence(reverse(reversed)),old)
  assert.equal(reverse(bezier(a,a,{startAngle:0,startLength:0,endAngle:0,endLength:0})).startAngleDeg,undefined)
  for(const original of [arc(a,10),arc(a,10,{direction:'clockwise',endAngle:360}),arc(a,10,{direction:'clockwise',endAngle:0}),arc(a,10,1e308,1e308)]){
    const r=reverse(original),twice=reverse(r)
    assert.deepEqual(r.start,original.end);assert.deepEqual(r.end,original.start);assert.equal(r.center,original.center)
    assert.equal(r.length,original.length);assert.equal(Math.abs(r.sweepAngleDeg),Math.abs(original.sweepAngleDeg));assert.notEqual(r.direction,original.direction)
    assert.deepEqual(twice.start,original.start);assert.deepEqual(twice.end,original.end);assert.equal(twice.direction,original.direction)
    if(original.startAngleDeg===undefined)assert.equal(r.endAngleDeg,undefined)
    else near(r.endAngleDeg,original.startAngleDeg)
  }
  const boundary=point(9.998955814026944e-10,1.4450823207274258e-11)
  const closed=polyline([a,b,boundary],true),rclosed=reverse(closed)
  assert.equal(rclosed.closed,true);assert.equal(rclosed.length,closed.length);assert.deepEqual(rclosed.start,boundary);assert.deepEqual(rclosed.end,boundary)
  assert.deepEqual(reverse(rclosed).start,closed.start)
  const large=polyline([a,point(1e16,0),point(1e16,1),point(1e16,2)]),rlarge=reverse(large)
  assert.equal(rlarge.length,large.length);assert.equal(rlarge.length,1e16)
  const rendered=canvasGeometry(rlarge,['large'])
  assert.equal(rendered?.kind,'polyline')
  if(rendered?.kind==='polyline'){
    assert.equal(rendered.reverseSum,true);assert.notEqual(rendered.segments.reduce((sum,s)=>sum+s.length,0),rendered.length)
    assert.equal(rendered.segments.reduceRight((sum,s)=>sum+s.length,0),rendered.length)
  }
  assert.equal(canvasGeometry(reverse(rlarge),['large'])?.kind,'polyline')
  assert.throws(()=>reverse({...line}),/Expected/)
  assert.throws(()=>Reflect.apply(reverse,undefined,[line,line]),/Too many reverse arguments/)
  // @ts-expect-error a Point is not a Path
  assert.throws(()=>reverse(a),/Expected|Unknown/)
})


test('actual SDK joins ordered mixed paths and reverses exact native composite geometry',()=>{
  const line=segment(point(-12,0),point(0,0))
  const curve=arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})
  const j=joinPaths([line,curve])
  near(j.length,12+5*Math.PI)
  assert.deepEqual(j.start,line.start);assert.deepEqual(j.end,curve.start)
  assert.deepEqual(joinPaths({paths:[line,curve]}),j)
  assert.deepEqual(joinPaths([reverse(line),curve],{closed:false}),j)
  const c=canvasGeometry(j,['j'])!
  assert.equal(c.kind,'joinedPath')
  if(c.kind!=='joinedPath')throw Error('Expected joined path')
  assert.equal(c.segments[1]?.kind,'arc')
  const backwards=reverse(j)
  assert.equal(backwards.length,j.length);assert.deepEqual(backwards.start,j.end);assert.deepEqual(backwards.end,j.start)
  assert.deepEqual(canvasGeometry(reverse(backwards),['j']),c)
  const tail=bezier(j.end,point(20,20),{startAngle:0,startLength:2,endAngle:90,endLength:3})
  const mixed=joinPaths([j,tail])
  assert.equal(reverse(mixed).length,mixed.length)
  assert.deepEqual(reverse(reverse(mixed)).start,mixed.start)
  const closed=joinPaths([segment(point(0,0),point(3,0)),segment(point(3,0),point(3,4)),segment(point(3,4),point(0,0))],true)
  assert.equal(closed.closed,true);assert.equal(closed.length,12)
  const nearClosed=polyline([point(0,0),point(3,0),point(5e-10,0)],true)
  const joinedNear=joinPaths([nearClosed],true)
  assert.equal(joinedNear.end.x,5e-10)
  assert.equal(reverse(joinedNear).start.x,5e-10)
  const large=joinPaths([segment(point(0,0),point(1e16,0)),segment(point(1e16,0),point(1e16,1)),segment(point(1e16,1),point(1e16,2))])
  const r=canvasGeometry(reverse(large),['large'])
  assert.equal(r?.kind,'joinedPath')
  if(r?.kind==='joinedPath'){assert.equal(r.reverseSum,true);assert.deepEqual(r.segments.map(s=>s.length),[1,1,1e16])}
  assert.throws(()=>joinPaths([]))
  assert.throws(()=>joinPaths([line],true))
  assert.throws(()=>joinPaths([line,segment(point(100,0),point(101,0))]))
  assert.throws(()=>joinPaths([{...line}]))
  assert.throws(()=>Reflect.apply(joinPaths,undefined,[[line],false,true]))
  assert.equal(joinPaths([line]).length,12)
})


test('actual SDK places path stations using native signed distances and ratios',()=>{
  const line=segment(point(0,0),point(10,0))
  for(const [distance,fromStart,fromEnd] of [[-2,-2,12],[0,0,10],[5,5,5],[10,10,0],[12,12,-2]]){
    xy(onLine(line,distance!),{x:fromStart,y:0});xy(onLine(line,distance!,'end'),{x:fromEnd,y:0})
  }
  xy(onLine({path:line,ratio:1.2}),{x:12,y:0})
  xy(onLine(line,{distance:5,from:'end'}),{x:5,y:0})
  const curve=arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})
  const joined=joinPaths([segment(point(-12,0),point(0,0)),curve])
  const station={x:5*Math.SQRT2,y:10-5*Math.SQRT2}
  xy(onLine(joined,12+2.5*Math.PI),station)
  xy(onLine({path:joined,distance:2.5*Math.PI,from:'end'}),station)
  xy(onLine(reverse(joined),2.5*Math.PI),station)
  const direct=arc(point(0,0),10,270,0)
  xy(onLine(direct,{ratio:.5}),{x:5*Math.SQRT2,y:-5*Math.SQRT2})
  const cubic=bezier(point(0,0),point(10,0),{startAngle:0,startLength:3,endAngle:0,endLength:3})
  xy(onLine(cubic,{ratio:.5}),{x:5,y:0})
  const nearClosed=polyline([point(0,0),point(3,0),point(5e-10,0)],true)
  assert.equal(onLine(nearClosed,{ratio:1}).x,5e-10)
  for(const args of [[segment(point(0,0),point(0,0)),0],[line,{distance:5,ratio:.5}],[line,{from:'end'}],[line,1,'bad'],[line,{ratio:1e308}],[{path:{...line},distance:5}],[line,0,'start',1]]){
    assert.throws(()=>Reflect.apply(onLine,undefined,args))
  }
  xy(onLine(line,3),{x:3,y:0})

})

test('native measurements return numbers for ordinary TypeScript calculations',()=>{
  const a=point(0,0), b=point(3,4), c=point(0,-4)
  near(distance(a,b),5);near(distance({point1:a,point2:b}),5)
  near(angle(a,c),270);near(angle({point1:a,point2:b}),53.13010235415598)
  assert.equal(angle(a,a),0);assert.equal(distance(a,a),0)
  const line=segment(a,point(10,0))
  near(pathDistance(line,point(8,0),point(2,0)),6)
  near(pathDistance({path:line,point1:line.start,point2:line.end}),10)
  near(tangentAngle(line,point(4,0)),0);near(tangentAngle({path:reverse(line),point:point(4,0)}),180)
  const arcA=arc(point(0,0),10,270,0)
  const mid=onLine(arcA,{ratio:.5})
  near(pathDistance(arcA,arcA.start,mid),2.5*Math.PI)
  near(tangentAngle(arcA,mid),45);near(tangentAngle(reverse(arcA),mid),225)
  const curve=bezier(a,point(10,0),{startAngle:0,startLength:3,endAngle:0,endLength:3})
  near(pathDistance(curve,curve.start,onLine(curve,{ratio:.5})),5)
  near(tangentAngle(curve,point(5,0)),0)
  const mixed=joinPaths([segment(point(-12,0),a),arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})])
  const station=onLine(mixed,12+2.5*Math.PI)
  near(pathDistance(mixed,mixed.start,station),12+2.5*Math.PI)
  // Native joined tangent certification is intentionally narrower than
  // pathDistance: approximate seam continuity and non-axis arc membership
  // are not exact joint/point proofs.
  assert.throws(()=>tangentAngle(mixed,station),/unsupported-(segments|membership)/)
  assert.throws(()=>tangentAngle(reverse(mixed),station),/unsupported-(segments|membership)/)
  const smooth=joinPaths([segment(point(10,-12),point(10,0)),arc(a,10,0,180)])
  near(tangentAngle(smooth,point(10,0)),90)
  near(tangentAngle(reverse(smooth),point(10,0)),270)
  near(tangentAngle(smooth,point(0,10)),180)
  assert.throws(()=>tangentAngle(smooth,onLine(smooth,12+2.5*Math.PI)),/unsupported-membership/)
  const square=polyline([a,point(10,0),point(10,10),point(0,10)],true)
  near(pathDistance(square,point(0,3),point(2,0)),5)
  near(pathDistance(square,a,a),0)
  assert.throws(()=>tangentAngle(square,point(0,3)),/unsupported-segments/)
  const open=polyline([a,point(10,0),point(10,10)])
  near(tangentAngle(open,point(10,3)),90)
  assert.throws(()=>tangentAngle(square,a),/ambiguous/)
  assert.throws(()=>pathDistance(line,a,point(5,1)),/off-source-point2/)
  assert.throws(()=>pathDistance(line,point(5,1),a),/off-source-point1/)
  assert.throws(()=>tangentAngle(line,point(5,1)),/off-source/)
  assert.throws(()=>tangentAngle(segment(a,a),a),/invalid-source/)
  const cross=polyline([point(-1,-1),point(1,1),point(-1,1),point(1,-1)])
  assert.throws(()=>pathDistance(cross,a,cross.end),/ambiguous-station-point1/)
  assert.throws(()=>distance(point(-1e308,0),point(1e308,0)),/finite/i)
  for(const [fn,args] of [[distance,[a,{x:0,y:0}]],[angle,[a,b,c]],[pathDistance,[{...line},a,b]],[tangentAngle,[{path:line,point:a,extra:1}]]] as const){
    assert.throws(()=>Reflect.apply(fn,undefined,args))
  }
  let reads=0
  near(distance({get point1(){reads++;return a},get point2(){reads++;return b}}),5)
  assert.equal(reads,2)
  xy(polar(a,tangentAngle(arcA,mid),distance(a,b)),{x:5*Math.SQRT1_2,y:5*Math.SQRT1_2})
})

test('actual SDK native intersection order, finite and extended paths, error recovery',()=>{
  const a=point(0,0), b=point(10,0)
  const axis=segment(a,b), vertical=segment(point(5,-5),point(5,5))
  xy(intersection(axis,vertical),{x:5,y:0})
  xy(intersection({line1:axis,line2:vertical}),{x:5,y:0})
  xy(intersection(axis,vertical,{index:0,extensions:false}),{x:5,y:0})
  xy(intersection(axis,segment(point(10,0),point(10,5))),{x:10,y:0})
  const far=segment(point(15,-5),point(15,5))
  assert.throws(()=>intersection(axis,far),/No intersection/)
  xy(intersection(axis,far,0,true),{x:15,y:0})
  xy(intersection(axis,far,{extensions:true}),{x:15,y:0})
  assert.throws(()=>intersection(axis,axis),/same constructed Path/)
  assert.throws(()=>intersection(axis,segment(point(5,0),point(15,0))),/重な/)
  assert.throws(()=>intersection(axis,vertical,1),/unavailable/)
  assert.throws(()=>intersection(axis,vertical,-1),/integer/)
  assert.throws(()=>intersection(axis,vertical,.5),/integer/)
  assert.throws(()=>intersection(axis,vertical,Number.MAX_VALUE),/integer/)
  const circle=arc(a,5,0,360), cut=segment(point(-10,3),point(10,3))
  xy(intersection(circle,cut,0),{x:4,y:3})
  xy(intersection(circle,cut,1),{x:-4,y:3})
  const reversed=reverse(circle)
  xy(intersection(reversed,cut,0),{x:-4,y:3})
  xy(intersection(reversed,cut,1),{x:4,y:3})
  xy(intersection(circle,segment(point(-10,5),point(10,5))),{x:0,y:5})
  assert.throws(()=>intersection(circle,segment(point(-10,5),point(10,5)),1),/unavailable/)
  const curve=bezier(a,b,{startAngle:0,startLength:3,endAngle:0,endLength:3})
  xy(intersection(curve,vertical),{x:5,y:0})
  const poly=polyline([a,point(5,5),b])
  const horizontal=segment(point(-2,2),point(12,2))
  xy(intersection(poly,horizontal,0),{x:2,y:2})
  xy(intersection(poly,horizontal,1),{x:8,y:2})
  const mixed=joinPaths([segment(point(-5,0),a),arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})])
  const at=intersection(mixed,segment(point(5,-2),point(5,10)))
  xy(at,{x:5,y:10-5*Math.sqrt(3)})
  assert.throws(()=>intersection(segment(a,a),vertical))
  assert.throws(()=>Reflect.apply(intersection,undefined,[{...axis},vertical]),/constructed Path/)
  assert.throws(()=>Reflect.apply(intersection,undefined,[axis,vertical,{extensions:'yes'}]),/boolean/)
  let reads=0
  xy(intersection({get line1(){reads++;return axis},get line2(){reads++;return vertical},get index(){reads++;return 0},get extensions(){reads++;return false}}),{x:5,y:0})
  assert.equal(reads,4)
})

test('native common tangent uses underlying circles and required choices',()=>{
  const a=arc(point(0,0),5,{startAngle:180,endAngle:270}), b=arc(point(20,0),5)
  const left=commonTangent(a,b,'external','left')
  xy(left.start,{x:0,y:5});xy(left.end,{x:20,y:5});near(left.length,20)
  const right=commonTangent({first:a,second:b,kind:'external',side:'right'})
  xy(right.start,{x:0,y:-5});xy(right.end,{x:20,y:-5})
  const internal=commonTangent(a,b,{kind:'internal',side:'left'})
  xy(internal.start,{x:2.5,y:2.5*Math.sqrt(3)});xy(internal.end,{x:17.5,y:-2.5*Math.sqrt(3)})
  near(internal.length,Math.sqrt(300))
  const reversed=commonTangent(reverse(a),reverse(b),'external','left')
  xy(reversed.start,left.start);xy(reversed.end,left.end)
  const unequal=commonTangent(a,arc(point(20,0),3),'external','left')
  near((unequal.end.x-unequal.start.x)*unequal.start.x+(unequal.end.y-unequal.start.y)*unequal.start.y,0)
  for(const args of [[a,a,'external','left'],[a,arc(point(0,0),3),'external','left'],[a,arc(point(10,0),5),'internal','left'],[a,arc(point(2,0),5),'internal','left'],[a,segment(point(0,0),point(1,1)),'external','left'],[{...a},b,'external','left'],[a,b,'unknown','left'],[a,b,'external','up'],[a,b,{kind:'external'}]]){
    assert.throws(()=>Reflect.apply(commonTangent,undefined,args))
  }
  xy(commonTangent(a,b,'external','left').start,left.start)
})

test('native tangentOffset has signed angle displacement and physical cubic curvature sides',()=>{
  const a=point(0,0),b=point(10,0),mid=point(5,0),line=segment(a,b)
  xy(tangentOffset(line,mid,3),{x:8,y:0})
  xy(tangentOffset(line,mid,3,90),{x:5,y:3})
  xy(tangentOffset({line,base:mid,distance:-3,angle:90}),{x:5,y:-3})
  xy(tangentOffset(reverse(line),mid,{distance:3,angle:90}),{x:5,y:-3})
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10}),base=point(5,7.5)
  xy(tangentOffset(curve,base,{distance:1,curveSide:'convex'}),{x:5,y:8.5})
  xy(tangentOffset({line:curve,base,distance:1,curveSide:'concave'}),{x:5,y:6.5})
  xy(tangentOffset(reverse(curve),base,{distance:1,curveSide:'convex'}),{x:5,y:8.5})
  xy(tangentOffset(curve,base,{distance:-1,curveSide:'convex'}),{x:5,y:6.5})
  xy(tangentOffset(curve,base,{distance:0,curveSide:'concave'}),base)
  const tail=bezier(b,point(20,0),{startAngle:270,startLength:10,endAngle:90,endLength:10})
  xy(tangentOffset(joinPaths([curve,tail]),base,{distance:1,curveSide:'convex'}),{x:5,y:8.5})
  for(const args of [[line,mid,{distance:1,curveSide:'convex'}],[curve,point(5,9),{distance:0,curveSide:'convex'}],[line,point(5,1),0],[curve,base,{distance:1,angle:0,curveSide:'convex'}],[curve,base,{distance:1,curveSide:'outside'}],[{...line},mid,1],[line,{...mid},1],[joinPaths([line,tail]),mid,{distance:0,curveSide:'concave'}],[segment(a,b),mid,Infinity]]){
    assert.throws(()=>Reflect.apply(tangentOffset,undefined,args))
  }
  xy(tangentOffset(line,point(5,.0009),2),{x:7,y:.0009})
  assert.throws(()=>tangentOffset(line,point(5,.0011),0))
  const quarter=arc(a,5)
  xy(tangentOffset(quarter,point(5,0),2),{x:5,y:2})
  xy(tangentOffset(reverse(quarter),point(5,0),2),{x:5,y:-2})
  const flat=bezier(a,b,{startAngle:0,startLength:3,endAngle:0,endLength:3})
  assert.throws(()=>tangentOffset(flat,mid,{distance:0,curveSide:'convex'}))
  xy(tangentOffset(line,mid,2),{x:7,y:0})
})

test('native Bezier extrema and bulge use exact selected cubic and tie order',()=>{
  const a=point(0,0),b=point(10,0),curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  xy(bezierExtremePoint(curve,90),{x:5,y:7.5})
  xy(bezierExtremePoint({source:curve,direction:450}),{x:5,y:7.5})
  xy(bezierExtremePoint(curve,{direction:-270}),{x:5,y:7.5})
  xy(bezierExtremePoint(curve,0),b)
  xy(bezierExtremePoint(curve,270),a)
  xy(bezierBulgePoint(curve),{x:5,y:7.5})
  xy(bezierBulgePoint({source:reverse(curve)}),{x:5,y:7.5})
  const flat=bezier(a,b,{startAngle:0,startLength:1,endAngle:0,endLength:2})
  xy(bezierBulgePoint(flat,{segmentIndex:0}),{x:37/8,y:0})
  xy(bezierExtremePoint(flat,90),{x:37/8,y:0})
  const sCurve=bezier(a,b,{startAngle:90,startLength:10,endAngle:90,endLength:10})
  const t=(3-Math.sqrt(3))/6
  const x=10*(3*t*t-2*t*t*t),y=5/Math.sqrt(3)
  xy(bezierBulgePoint(sCurve),{x,y})
  xy(bezierBulgePoint(reverse(sCurve)),{x:10-x,y:-y})
  const multiple=bezier(a,point(20,0),{startAngle:0,startLength:1,intermediates:[{point:b,angle:0,incoming:1,outgoing:1}],endAngle:270,endLength:10})
  xy(bezierExtremePoint(multiple,0,1),{x:20,y:0})
  assert.ok(bezierBulgePoint(multiple,1).x>10)
  const huge=bezier(a,point(1e155,0),{startAngle:90,startLength:1e155,endAngle:270,endLength:2e155})
  assert.throws(()=>bezierExtremePoint(huge,90))
  assert.throws(()=>bezierBulgePoint(huge))
  for(const src of [segment(a,b),arc(a,5),joinPaths([curve]),{...curve}])assert.throws(()=>Reflect.apply(bezierBulgePoint,undefined,[{source:src}]))
  for(const index of [-1,.5,2,Number.MAX_VALUE])assert.throws(()=>bezierExtremePoint(curve,90,index))
  assert.throws(()=>bezierExtremePoint(curve,Infinity))
  assert.throws(()=>bezierBulgePoint(bezier(a,a,{startAngle:0,startLength:2,endAngle:0,endLength:2})))
  xy(bezierBulgePoint(curve),{x:5,y:7.5})
})

test('native extract preserves exact directed interval, curve controls and source',()=>{
  const line=segment(point(-8,0),point(0,0))
  const curve=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const source=joinPaths([line,curve]),original=canvasGeometry(source,['source'])
  const cutter=segment(point(6,1),point(6,5)),cut=intersection(source,cutter)
  xy(cut,{x:6,y:3})
  const suffix=extract(source,cut,'end')
  xy(suffix.start,cut);xy(suffix.end,{x:12,y:0})
  const evidence=canvasGeometry(suffix,['suffix'])
  assert.ok(evidence?.kind==='joinedPath');assert.equal(evidence.segments.length,1)
  const cubic=evidence.segments[0]!
  assert.ok(cubic.kind==='bezier');xy(cubic.control1,{x:8,y:3});xy(cubic.control2,{x:10,y:2})
  assert.equal(suffix.extractionStations.left.segmentIndex,1);near(suffix.extractionStations.left.t,.5)
  assert.equal(suffix.extractionStations.right.segmentIndex,1);near(suffix.extractionStations.right.t,1)
  const prefix=extract({source,left:'start',right:cut})
  xy(prefix.start,{x:-8,y:0});xy(prefix.end,cut)
  const reversed=extract(source,'end',cut)
  near(reversed.length,suffix.length);xy(reversed.start,suffix.end);xy(reversed.end,suffix.start)
  const shifted=extract(source,intersection(source,segment(point(8,1),point(8,5))),'end')
  xy(shifted.start,{x:8,y:8/3})
  assert.throws(()=>intersection(source,segment(point(6,-4),point(6,-1))))
  assert.deepEqual(canvasGeometry(source,['source']),original)
  xy(onLine(suffix,{ratio:.5}),onLine(reverse(suffix),{ratio:.5}))
  const closed=polyline([point(0,0),point(10,0),point(10,10),point(0,10)],true)
  const wrap=extract(closed,point(0,5),point(5,0));near(wrap.length,10)
  near(extract(closed,point(5,0),point(0,5)).length,30)
  const circle=arc(point(0,0),5,{startAngle:0,endAngle:360})
  const quarter=extract(circle,'start',point(0,5));near(quarter.length,2.5*Math.PI)
  const part=extract(arc(point(0,0),10),point(5*Math.SQRT2,5*Math.SQRT2),'end');near(part.length,2.5*Math.PI)
  for(const args of [[closed,'start','end'],[source,cut,cut],[source,point(6,9),'end'],[source,'left','end'],[{...source},'start','end'],[source,{...cut},'end'],[polyline([point(0,0),point(5,5),point(10,0),point(5,5),point(15,0)]),point(5,5),'end']]){
    assert.throws(()=>Reflect.apply(extract,undefined,args))
  }
  xy(extract(source,cut,'end').start,cut)
})

test('native split preserves concrete kinds and independently retained near/far shapes',()=>{
  const a=point(0,0),b=point(10,0),line=segment(a,b)
  const pair=split(line,point(4,0)),original=canvasGeometry(line,['line'])
  assert.equal(pair.near.kind,'segment');assert.equal(pair.far.kind,'segment')
  xy(pair.near.start,a);xy(pair.near.end,{x:4,y:0});xy(pair.far.start,pair.near.end);xy(pair.far.end,b)
  near(pair.near.length,4);near(pair.far.length,6)
  assert.notEqual(pair.near,pair.far);assert.notEqual(pair.near.end,pair.far.start)
  assert.ok(Object.isFrozen(pair))
  assert.deepEqual(canvasGeometry(line,['line']),original)
  const quarter=arc(a,10,{startAngle:0,endAngle:90}),mid=point(5*Math.SQRT2,5*Math.SQRT2)
  const arcs=split({source:quarter,at:mid})
  assert.equal(arcs.near.kind,'arc');assert.equal(arcs.far.kind,'arc')
  near(arcs.near.length,2.5*Math.PI);near(arcs.far.length,2.5*Math.PI)
  xy(arcs.near.end,mid);xy(arcs.far.start,mid)
  const rev=split(reverse(quarter),mid)
  near(rev.near.sweepAngleDeg,-45);near(rev.far.sweepAngleDeg,-45)
  const curve=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const cubic=split(curve,point(6,3)),right=inspectBezierEvidence(cubic.far).segments[0]!
  assert.equal(cubic.near.kind,'bezier');assert.equal(cubic.far.kind,'bezier')
  xy(right.start,{x:6,y:3});xy(right.control1,{x:8,y:3});xy(right.control2,{x:10,y:2});xy(right.end,{x:12,y:0})
  xy(bezierBulgePoint(cubic.far),bezierBulgePoint(reverse(cubic.far)))
  const poly=polyline([a,b,point(10,10)])
  const polys=split(poly,point(10,5));assert.equal(polys.near.kind,'polyline');near(polys.near.length,15);near(polys.far.length,5)
  const closed=polyline([a,b,point(10,10),point(0,10)],true)
  const closedPair=split(closed,point(10,5))
  assert.equal(closedPair.near.closed,false);assert.equal(closedPair.far.closed,false);near(closedPair.near.length,15);near(closedPair.far.length,25)
  const full=split(arc(a,5,{startAngle:0,endAngle:360}),point(-5,0))
  near(full.near.sweepAngleDeg,180);near(full.far.sweepAngleDeg,180)
  const joined=joinPaths([segment(point(-8,0),a),curve])
  const joinedPair=split(joined,point(6,3));assert.equal(joinedPair.near.kind,'joinedPath')
  const suffix=canvasGeometry(joinedPair.far,['far']);assert.ok(suffix?.kind==='joinedPath'&&suffix.segments.length===1)
  const seg=suffix.segments[0]!;assert.ok(seg.kind==='bezier');xy(seg.control1,{x:8,y:3});xy(seg.control2,{x:10,y:2})
  for(const args of [[line,point(.0005,0)],[line,point(5,1)],[line,a],[quarter,point(10,0)],[curve,point(6,9)],[{...line},point(4,0)],[line,{x:4,y:0}]]){
    assert.throws(()=>Reflect.apply(split,undefined,args))
  }
  xy(split(line,point(4,0)).near.end,{x:4,y:0})
})

test('native whole-path offset preserves directed sign, concrete kind, warnings and disconnected trimmed pieces',()=>{
  const line=segment(point(0,0),point(50,0))
  const straight=bezier(point(0,0),point(50,0),{startAngle:0,startLength:10,endAngle:0,endLength:20})
  for(const path of [line,straight]){
    const offset=offsetLine([path],3,{side:'right'})
    assert.equal(offset.kind,'offsetLine');near(offset.length,50)
    xy(offset.start,{x:0,y:-3});xy(offset.end,{x:50,y:-3});assert.deepEqual(offset.warnings,[])
    assert.ok(Object.isFrozen(offset)&&Object.isFrozen(offset.warnings))
    const backward=offsetLine({sources:[reverse(path)],distance:3,side:'left'})
    xy(backward.start,offset.end);xy(backward.end,offset.start)
    xy(offsetLine([path],-3,{side:'left'}).start,offset.start)
    xy(onLine(offset,{ratio:.5}),{x:25,y:-3});near(pathDistance(offset,offset.start,offset.end),50)
  }
  const shifted=offsetLine([line],3)
  xy(intersection(shifted,segment(point(15,-10),point(15,0))),{x:15,y:-3})
  assert.throws(()=>intersection(shifted,segment(point(60,-10),point(60,0))))
  xy(intersection(shifted,segment(point(60,-10),point(60,0)),{extensions:true}),{x:60,y:-3})
  near(tangentAngle(shifted,point(25,-3)),0)
  const quarter=arc(point(0,0),10)
  const outer=offsetLine([quarter],3)
  xy(outer.start,{x:13,y:0});xy(outer.end,{x:0,y:13});near(outer.length,13*Math.PI/2)
  const back=offsetLine([reverse(quarter)],3,{side:'left'})
  xy(back.start,outer.end);xy(back.end,outer.start);near(back.length,outer.length)
  const continuation=bezier(quarter.end,point(50,60),{startAngle:30,startLength:20,endAngle:60,endLength:20})
  for(const d of [0.01,1,3,5,8,-3]){
    const mixed=offsetLine([quarter,continuation],d)
    const actual=canvasGeometry(mixed,['miter'])
    assert.ok(actual?.kind==='offsetLine')
    assert.equal(actual.segments[0]!.kind,'arc')
    if(d===3){
      near(mixed.length,79.26070908420937)
      const endpoint=actual.segments[0]!.end
      near(Math.hypot(endpoint.x,endpoint.y),13-0.004784357092608715)
      xy(endpoint,actual.segments[1]!.start)
      const at=onLine(mixed,{ratio:.5});assert.ok(Number.isFinite(at.x)&&Number.isFinite(at.y))
    }
  }
  const corner=offsetLine([line,segment(point(50,0),point(50,30))],3)
  xy(corner.start,{x:0,y:-3});xy(corner.end,{x:53,y:30});near(corner.length,86)
  const rectangle=polyline([point(0,0),point(50,0),point(50,30),point(0,30)],true)
  const allowance=offsetLine([rectangle],3,{closed:true})
  assert.equal(allowance.closed,true);near(allowance.length,184);xy(allowance.start,{x:-3,y:-3});xy(allowance.end,allowance.start)
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const original=canvasGeometry(curve,['original'])
  const trimmed=offsetLine([curve],30,{side:'left'})
  const geometry=canvasGeometry(trimmed,['trimmed'])
  assert.ok(geometry?.kind==='offsetLine');assert.equal(trimmed.warnings.length,1);assert.match(trimmed.warnings[0]!,/トリム/)
  assert.ok(geometry.segments.slice(1).some((s,i)=>Math.hypot(s.start.x-geometry.segments[i]!.end.x,s.start.y-geometry.segments[i]!.end.y)>7))
  const suppressed=offsetLine([curve],30,{side:'left',suppressTrimWarnings:true})
  assert.deepEqual(suppressed.warnings,[]);assert.deepEqual(canvasGeometry(suppressed,['trimmed']),geometry)
  assert.deepEqual(canvasGeometry(curve,['original']),original)
  assert.throws(()=>offsetLine([line,segment(point(60,0),point(70,0))],3))
  assert.throws(()=>offsetLine([quarter],10,{side:'left'}))
  assert.throws(()=>offsetLine([],3))
  assert.throws(()=>offsetLine([{} as typeof line],3))
  assert.throws(()=>offsetLine([line],3,{side:null as never}))
  const reversed=reverse(trimmed)
  assert.equal(reversed.kind,'offsetLine');assert.equal(reversed.length,trimmed.length)
  xy(reversed.start,trimmed.end);xy(reversed.end,trimmed.start)
  assert.deepEqual(reversed.warnings,[])
  const reversedGeometry=canvasGeometry(reversed,['reversed'])
  assert.ok(reversedGeometry?.kind==='offsetLine')
  assert.equal(reversedGeometry.segments.length,geometry.segments.length)
  for(const [i,originalSegment] of geometry.segments.entries()){
    const reversedSegment:(typeof geometry.segments)[number]=reversedGeometry.segments[geometry.segments.length-i-1]!
    assert.equal(reversedSegment.kind,originalSegment.kind)
    assert.equal(reversedSegment.length,originalSegment.length)
    xy(reversedSegment.start,originalSegment.end);xy(reversedSegment.end,originalSegment.start)
    if(originalSegment.kind==='bezier'&&reversedSegment.kind==='bezier'){
      xy(reversedSegment.control1,originalSegment.control2);xy(reversedSegment.control2,originalSegment.control1)
    }
  }
  assert.deepEqual(canvasGeometry(reverse(reversed),['trimmed']),geometry)
  assert.deepEqual(canvasGeometry(reverse(reverse(allowance)),['closed']),canvasGeometry(allowance,['closed']))
  // A trimmed gap cannot be traversed as a continuous interval.
  assert.throws(()=>split(trimmed,trimmed.start))
  assert.throws(()=>extract(trimmed,'start','end'),/invalid-source/);assert.deepEqual(canvasGeometry(joinPaths([trimmed]),['trimmed']),{...geometry,kind:'joinedPath',offsetDerived:true})
  xy(offsetLine([line],0).start,line.start)
})

test('between uses native ratio or signed distance, exact branded points and exclusive options',()=>{
  const a=point(2,3),b=point(8,11)
  xy(between(a,b,{ratio:.5}),{x:5,y:7})
  xy(between({start:a,end:b,ratio:-.5}),{x:-1,y:-1})
  xy(between(a,b,{distance:15}),{x:11,y:15})
  xy(between({start:a,end:b,distance:-5}),{x:-1,y:-1})
  xy(between(a,a,{ratio:2}),a)
  assert.throws(()=>between(a,a,{distance:0}))
  assert.throws(()=>between(point(0,0),point(1e-9,0),{distance:1}))
  for(const args of [[a,b,0.5],[a,b,{}],[a,b,{ratio:.5,distance:1}],[a,b,{ratio:Infinity}],[a,b,{ratio:.5,extra:1}],[{...a},b,{ratio:.5}],[{start:a,end:b,ratio:1,extra:1}]])assert.throws(()=>Reflect.apply(between,undefined,args))
  let reads=0
  const hidden=Object.defineProperty({},'ratio',{get(){reads++;return .5},enumerable:false})
  xy(between(a,b,hidden as {ratio:number}),{x:5,y:7});assert.equal(reads,1)
  const named={get start(){reads++;return a},get end(){reads++;return b},get ratio(){reads++;return .5}}
  xy(between(named),{x:5,y:7});assert.equal(reads,4)
  const out=between(a,b,{ratio:.5});assert.ok(Object.isFrozen(out))
  xy(segment(a,out).end,out)
})

test('polarLine shares the native point and Segment kernel with signed physical length',()=>{
  const a=point(2,3)
  for(const [angle,length] of [[0,12],[90,-4],[450,5],[-30,1],[25,0],[90,1e-10]] as const){
    const line=polarLine(a,angle,length)
    assert.equal(line.kind,'segment')
    assert.deepEqual(line,polarLine({start:a,angle,length}))
    assert.deepEqual(line,segment(a,polar(a,angle,length)))
  }
  for(const args of [[a,90],[a,90,Infinity],[a,'90',5],[{...a},90,5],[{start:a,angle:90,length:5,extra:1}]])assert.throws(()=>Reflect.apply(polarLine,undefined,args))
  xy(polarLine(a,90,-4).end,{x:2,y:-1})
})

test('lineDistance measures the infinite strict line and rejects degenerate or non-line paths',()=>{
  const a=point(0,0),b=point(1,0),p=point(10,3),line=segment(a,b)
  near(lineDistance(p,line),3)
  near(lineDistance({point:p,line:reverse(line)}),3)
  near(lineDistance(polar(a,90,5),polarLine(a,0,10)),5)
  near(lineDistance(point(2,0),segment(a,point(2,2))),Math.SQRT2)
  near(lineDistance(point(7,0),line),0)
  for(const args of [[p,segment(a,a)],[p,segment(a,point(1e-9,0))],[p,polyline([a,b])],[p,arc(a,1)],[p,{...line}],[{...p},line],[{point:p,line,extra:1}]])assert.throws(()=>Reflect.apply(lineDistance,undefined,args))
})

test('lineAngle measures the smaller angle of selected native endpoint tangents',()=>{
  const a=point(0,0),horizontal=segment(a,point(10,0)),curve=arc(a,10,{startAngle:0,endAngle:90})
  near(lineAngle(horizontal,'start',curve,'start'),90)
  near(lineAngle({line1:horizontal,endpoint1:'end',line2:curve,endpoint2:'end'}),0)
  near(lineAngle(curve,'start',horizontal,'end'),90)
  near(lineAngle(reverse(curve),'end',horizontal,'start'),90)
  near(lineAngle(horizontal,'start',polarLine(point(40,20),150,5),'end'),30)
  near(lineAngle(horizontal,'start',horizontal,'end'),0)
  for(const args of [[horizontal,'center',curve,'end'],[a,'start',curve,'end'],[{...horizontal},'start',curve,'end'],[horizontal,'start',segment(a,a),'end'],[horizontal,'start',curve],[{line1:horizontal,endpoint1:'start',line2:curve,endpoint2:'end',extra:true}]])assert.throws(()=>Reflect.apply(lineAngle,undefined,args))
})

test('native offset split retains independent concrete halves and exact public measurement',()=>{
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const root=offsetLine([curve],3)
  const original=canvasGeometry(root,['root']);assert.ok(original?.kind==='offsetLine')
  const first=original.segments[0]!;assert.ok(first.kind==='bezier')
  const cut=point((first.start.x+3*first.control1.x+3*first.control2.x+first.end.x)/8,(first.start.y+3*first.control1.y+3*first.control2.y+first.end.y)/8)
  const pair=split(root,cut),{near:prefix,far:suffix}=pair
  assert.ok(Object.isFrozen(pair)&&Object.isFrozen(prefix)&&Object.isFrozen(suffix))
  assert.notEqual(prefix,suffix);assert.notEqual(prefix.end,suffix.start);xy(prefix.end,suffix.start)
  xy(prefix.start,root.start);xy(suffix.end,root.end);near(prefix.length,36.22995542087885);near(suffix.length,76.99503420414575)
  const farGeometry=canvasGeometry(suffix,['far']);assert.ok(farGeometry?.kind==='offsetLine'&&farGeometry.measurement)
  near(farGeometry.segments.reduce((n,p)=>n+p.length,0),76.99246455062493)
  assert.equal(farGeometry.measurement.contributions.reduce((a,b)=>a+b,0),suffix.length)
  assert.deepEqual(farGeometry.segments.slice(1),original.segments.slice(1))
  assert.deepEqual(canvasGeometry(root,['root']),original)
  near(pathDistance(suffix,suffix.start,suffix.end),suffix.length)
  const reversed=reverse(suffix);assert.equal(reversed.length,suffix.length)
  const reversedGeo=canvasGeometry(reversed,['far']);assert.ok(reversedGeo?.kind==='offsetLine'&&reversedGeo.measurement)
  assert.equal(reversedGeo.measurement.reverseSum,true)
  assert.deepEqual(reversedGeo.measurement.contributions,[...farGeometry.measurement.contributions].reverse())
  assert.deepEqual(canvasGeometry(reverse(reversed),['far']),farGeometry)
  const midpoint=onLine(suffix,{ratio:.5}),again=split(suffix,midpoint)
  xy(again.near.end,again.far.start);xy(again.near.start,suffix.start);xy(again.far.end,suffix.end)
  for(const data of [JSON.stringify(pair),JSON.stringify(farGeometry)])assert.ok(!data.includes('nativeRef')&&!data.includes('"generation"')&&!data.includes('"instance"'))
  assert.throws(()=>split(root,root.start));assert.throws(()=>split(root,root.end));assert.throws(()=>split(root,point(1000,1000)))
  const joinedSuffix=joinPaths([suffix])
  assert.equal(joinedSuffix.length,farGeometry.segments.reduce((n,s)=>n+s.length,0))
  assert.notEqual(joinedSuffix.length,suffix.length)
  near(extract(suffix,'start','end').length,suffix.length)
  const at=onLine(joinedSuffix,{ratio:.5})
  assert.throws(()=>split({...joinedSuffix},at),/constructed Path/)
  assert.equal(split(joinedSuffix,at).far.kind,'joinedPath')

  // Same native fixture and cut as the legacy split oracle above. Every
  // retained primitive and contribution must match the direct offset pair.
  const chain=joinPaths([root]),before=canvasGeometry(chain,[])
  const halves=split({source:chain,at:cut})
  assert.ok(Object.isFrozen(halves)&&halves.near!==halves.far)
  assert.notEqual(halves.near.end,halves.far.start)
  assert.deepEqual(halves.near.end,halves.far.start)
  for(const key of ['near','far'] as const){
    const half=halves[key],direct=canvasGeometry(pair[key],[key])
    assert.ok(direct?.kind==='offsetLine'&&direct.measurement)
    assert.equal(half.kind,'joinedPath');assert.equal(half.closed,false)
    assert.ok(Object.isFrozen(half))
    for(const field of ['measurement','reference','offsetDerived','warnings'])assert.ok(!Object.hasOwn(half,field))
    const row=canvasGeometry(half,[key])
    assert.deepEqual(row,{...direct,kind:'joinedPath',offsetDerived:true})
    assert.deepEqual(onLine(half,{ratio:.5}),onLine(pair[key],{ratio:.5}))
    near(pathDistance(half,half.start,half.end),half.length)
    const back=reverse(half),wire=canvasGeometry(back,[key])
    assert.equal(back.length,half.length)
    assert.ok(wire?.kind==='joinedPath'&&wire.offsetDerived)
    assert.deepEqual(wire.measurement,{reverseSum:true,contributions:[...direct.measurement.contributions].reverse()})
    assert.deepEqual(wire.segments.map(s=>[s.end,s.start,s.length]),direct.segments.map(s=>[s.start,s.end,s.length]).reverse())
    assert.deepEqual(canvasGeometry(reverse(back),[key]),row)
    assert.throws(()=>split({...half},half.start),/constructed Path/)
    near(extract(half,'start','end').length,half.length)
  }
  const repeated=split(halves.far,midpoint)
  assert.deepEqual(repeated.near.end,again.near.end);assert.deepEqual(repeated.far.start,again.far.start)
  assert.equal(repeated.far.length,again.far.length)
  assert.throws(()=>split(chain,chain.start));assert.throws(()=>split(chain,chain.end))
  assert.deepEqual(canvasGeometry(chain,[]),before)
})

test('native offset joins preserve stored primitives and distinguish automatic orientation from reverse',()=>{
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  for(const [side,distance,length,automatic] of [
    ['left',30,94.91516722399469,104.91553724086606],
    ['right',3,113.21845370992855,123.22419557661998],
  ] as const){
    const root=offsetLine([curve],distance,{side}),source=canvasGeometry(root,['out'])
    assert.ok(source?.kind==='offsetLine')
    const single=joinPaths([root]),chain=joinPaths({paths:[single]})
    const expected={...source,kind:'joinedPath',offsetDerived:true}
    near(chain.length,length)
    for(const joined of [single,chain,reverse(reverse(chain))]){
      assert.deepEqual(canvasGeometry(joined,['out']),expected)
      assert.deepEqual(onLine(joined,{ratio:.25}),onLine(root,{ratio:.25}))
      assert.ok(!Object.hasOwn(joined,'offsetDerived')&&!Object.hasOwn(joined,'reference'))
    }
    const lead=segment(point(root.end.x+10,root.end.y),root.end)
    const auto=joinPaths([lead,chain]),flipped=reverse(chain),explicit=joinPaths([lead,flipped])
    near(auto.length,automatic);assert.equal(flipped.length,chain.length);near(explicit.length,10+length)
    assert.notEqual(auto.length,explicit.length)
    assert.deepEqual(canvasGeometry(auto,[]),canvasGeometry(joinPaths([lead,root]),[]))
    xy(auto.end,root.start)
    const tail=segment(root.start,point(root.start.x-10,root.start.y))
    const retried=joinPaths([chain,tail])
    xy(retried.start,root.end);xy(retried.end,tail.end);near(retried.length,automatic)
    assert.throws(()=>joinPaths([chain],true))
    assert.throws(()=>joinPaths([chain,segment(point(900,900),point(910,900))]))
    assert.throws(()=>joinPaths([{...chain}]))
    assert.throws(()=>reverse({...chain}))
    assert.equal(canvasGeometry({...chain,offsetDerived:true},[]),undefined)
    if(side==='left')assert.throws(()=>extract(chain,'start','end'),/invalid-source/)
    else assert.equal(extract(chain,'start','end').kind,'joinedPath')
    const interior=onLine(chain,{ratio:.25})
    assert.throws(()=>split({...chain},interior),/constructed Path/)
    const halves=split(chain,interior)
    assert.deepEqual(halves.near.end,halves.far.start)
    assert.deepEqual(canvasGeometry(chain,['out']),expected)
  }
})

test('native SDK offset split preserves closed, discontinuous and sampled mixed geometry',()=>{
  const geometry=(path:ReturnType<typeof offsetLine>)=>{const value=canvasGeometry(path,['out']);assert.ok(value?.kind==='offsetLine');return value}
  const midpoint=(s:ReturnType<typeof geometry>['segments'][number])=>s.kind==='bezier'?
    point((s.start.x+3*s.control1.x+3*s.control2.x+s.end.x)/8,(s.start.y+3*s.control1.y+3*s.control2.y+s.end.y)/8):
    point((s.start.x+s.end.x)/2,(s.start.y+s.end.y)/2)
  const rectangle=polyline([point(0,0),point(50,0),point(50,30),point(0,30)],true)
  const closed=offsetLine([rectangle],3,{closed:true}),closedGeometry=geometry(closed)
  assert.deepEqual(canvasGeometry(joinPaths([closed],true),['out']),{...closedGeometry,kind:'joinedPath',offsetDerived:true})
  const opened=split(closed,midpoint(closedGeometry.segments[0]!))
  assert.equal(opened.near.closed,false);assert.equal(opened.far.closed,false)
  xy(opened.near.start,closed.start);xy(opened.far.end,closed.end);xy(opened.near.end,opened.far.start)
  const joinedOpened=split(joinPaths([closed],true),midpoint(closedGeometry.segments[0]!))
  for(const key of ['near','far'] as const)assert.deepEqual(canvasGeometry(joinedOpened[key],['out']),{...geometry(opened[key]),kind:'joinedPath',offsetDerived:true})
  assert.deepEqual(geometry(closed),closedGeometry)
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const gapped=offsetLine([curve],30,{side:'left'}),gappedGeometry=geometry(gapped)
  const pair=split(gapped,midpoint(gappedGeometry.segments[0]!)),far=geometry(pair.far)
  assert.deepEqual(far.segments.slice(1),gappedGeometry.segments.slice(1))
  assert.ok(far.segments.slice(1).some((p,i)=>Math.hypot(p.start.x-far.segments[i]!.end.x,p.start.y-far.segments[i]!.end.y)>7))
  const gapHalves=split(joinPaths([gapped]),midpoint(gappedGeometry.segments[0]!))
  assert.deepEqual(canvasGeometry(gapHalves.far,['out']),{...far,kind:'joinedPath',offsetDerived:true})
  assert.deepEqual(geometry(gapped),gappedGeometry)
  const quarter=arc(point(0,0),10),continuation=bezier(quarter.end,point(50,60),{startAngle:30,startLength:20,endAngle:60,endLength:20})
  const mixed=offsetLine([quarter,continuation],3),mixedGeometry=geometry(mixed)
  const joinedMixed=joinPaths([mixed])
  assert.deepEqual(canvasGeometry(joinedMixed,['out']),{...mixedGeometry,kind:'joinedPath',offsetDerived:true})
  assert.deepEqual(canvasGeometry(reverse(reverse(joinedMixed)),['out']),canvasGeometry(joinedMixed,['out']))
  const mixedPair=split(mixed,midpoint(mixedGeometry.segments[1]!)),mixedNear=geometry(mixedPair.near)
  const joinedNear=split(joinedMixed,midpoint(mixedGeometry.segments[1]!)).near
  assert.deepEqual(canvasGeometry(joinedNear,['out']),{...mixedNear,kind:'joinedPath',offsetDerived:true})
  assert.deepEqual(mixedNear.segments[0],mixedGeometry.segments[0])
  near(Math.hypot(mixedNear.segments[0]!.end.x,mixedNear.segments[0]!.end.y),13-0.004784357092608715)
  assert.deepEqual(geometry(reverse(reverse(mixedPair.near))),mixedNear)
  xy(mixedPair.near.end,mixedPair.far.start)
})

test('retained extract preserves the sampled arc alone and native reverse interval measurements',()=>{
  const quarter=arc(point(0,0),10)
  const root=offsetLine([quarter,bezier(quarter.end,point(50,60),{startAngle:30,startLength:20,endAngle:60,endLength:20})],3)
  const original=canvasGeometry(root,[])
  assert.ok(original?.kind==='offsetLine')
  const sampled=original.segments[0]!
  assert.ok(sampled.kind==='arc')
  const junction=point(sampled.end.x,sampled.end.y)
  near(Math.hypot(junction.x,junction.y),13-0.004784357092608715)
  for(const source of [root,joinPaths([root])]){
    const only=extract({source,left:'start',right:junction}),row=canvasGeometry(only,[])
    assert.ok(row?.kind==='joinedPath'&&row.offsetDerived&&row.measurement)
    assert.deepEqual(row.segments,[sampled])
    assert.deepEqual(only.extractionStations.right,{segmentIndex:1,t:0})
    assert.deepEqual(reverse(only).start,junction)
    assert.deepEqual(canvasGeometry(extract(only,'start','end'),[]),row)
    assert.throws(()=>extract(only,'start',junction),/off-source/)
    assert.throws(()=>tangentAngle(only,junction))
    assert.throws(()=>extract({...source},'start','end'),/constructed Path/)
    const whole=extract(source,'start','end'),back=extract(source,'end','start'),explicit=reverse(back)
    assert.ok(whole.length>root.length)
    assert.equal(back.closed,false)
    assert.equal(back.length,whole.length)
    assert.equal(explicit.length,whole.length)
    assert.ok(!Object.hasOwn(explicit,'extractionStations'))
    assert.deepEqual(back.extractionStations,{left:{segmentIndex:1,t:1},right:{segmentIndex:0,t:0}})
    assert.ok(Object.isFrozen(back.extractionStations)&&Object.isFrozen(back.extractionStations.left))
    const a=canvasGeometry(whole,[]),b=canvasGeometry(back,[]),c=canvasGeometry(explicit,[])
    assert.ok(a?.kind==='joinedPath'&&b?.kind==='joinedPath'&&c?.kind==='joinedPath')
    const contributions=a.segments.map(s=>s.length)
    assert.deepEqual(a.measurement,{contributions,reverseSum:false})
    assert.deepEqual(b.measurement,{contributions:[...contributions].reverse(),reverseSum:true})
    assert.deepEqual(c.measurement,a.measurement)
    assert.deepEqual(c.segments.map(s=>s.length),b.segments.map(s=>s.length).reverse())
    assert.equal(joinPaths([back]).length,b.segments.reduce((total,s)=>total+s.length,0))
    for(const field of ['reference','measurement','offsetDerived','source'])assert.ok(!Object.hasOwn(back,field))
    for(const field of ['reference','source','extractionStations'])assert.ok(!Object.hasOwn(b,field))
  }
})

test('retained reverse arc intervals rotate only their presentation start angle',()=>{
  for(const [start,end,direction,display] of [[350,400,'counterclockwise',40],[10,-40,'clockwise',320]] as const){
    const source=offsetLine([arc(point(0,0),10,start,end,direction)],3)
    const back=extract(source,'end','start'),row=canvasGeometry(back,[])
    assert.ok(row?.kind==='joinedPath'&&row.measurement?.reverseSum)
    const arcRow=row.segments[0]!
    assert.ok(arcRow.kind==='arc')
    assert.equal(arcRow.startAngleDeg,display)
    assert.equal(arcRow.sweepAngleDeg,start-end)
    assert.deepEqual(back.start,source.end);assert.deepEqual(back.end,source.start)
    assert.deepEqual(arcRow.start,row.start);assert.deepEqual(arcRow.end,row.end)
    xy(onLine(back,{ratio:.5}),onLine(source,{ratio:.5}))
  }
})

test('offset intervals follow closed seams and reject invalid boundaries',()=>{
  const root=offsetLine([polyline([point(0,0),point(50,0),point(50,30),point(0,30)],true)],3,{closed:true})
  const row=canvasGeometry(root,[])
  assert.ok(row?.kind==='offsetLine')
  const mid=(i:number)=>{const s=row.segments.at(i)!;return point((s.start.x+s.end.x)/2,(s.start.y+s.end.y)/2)}
  for(const source of [root,joinPaths([root],true)]){
    const wrap=extract(source,mid(-1),mid(0)),wire=canvasGeometry(wrap,[])
    assert.deepEqual(wrap.extractionStations,{left:{segmentIndex:row.segments.length-1,t:.5},right:{segmentIndex:0,t:.5}})
    assert.ok(wire?.kind==='joinedPath'&&!wire.closed&&wire.measurement?.reverseSum===false)
    assert.equal(wire.segments.length,2)
    assert.deepEqual(wire.segments[0]!.end,row.end);assert.deepEqual(wire.segments[1]!.start,row.start)
    assert.throws(()=>extract(source,'start','end'),/zero-interval/)
  }
  const base=offsetLine([segment(point(0,0),point(10,0))],2)
  const crossing=joinPaths([base,polyline([point(10,-2),point(5,3),point(5,-7)])])
  assert.throws(()=>extract(crossing,point(5,-2),'end'),/ambiguous-station/)
  assert.throws(()=>extract(base,'start',point(999,999)),/off-source/)
  for(const source of [base,joinPaths([base])]){
    const back=extract(source,'end',point(4,-2))
    assert.equal(pathDistance(back,back.start,back.end),6)
    const cut=onLine(back,{ratio:.5})
    assert.deepEqual(cut,point(7,-2))
    assert.equal(split(back,cut).near.length,3)
  }
})

test('private native reference ownership follows actual live SDK values and abandoned cache graphs',()=>{
  const result=spawnSync(process.execPath,['--expose-gc','--import','tsx',join(sdk,'test/native-path-lifetime.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS native reference ownership/)
})


test('ordinary and retained native custody share one atomic ownership lifetime',()=>{
  const result=spawnSync(process.execPath,['--expose-gc','--import','tsx',join(sdk,'test/native-ordinary-custody.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS mixed native custody/)
})

test('native Point, certified ordinary and retained path transformations',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',join(sdk,'test/native-transform-sdk.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS native transforms/)
})

test('native transforms preserve actual Part and Group graphs',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',join(sdk,'test/native-transform-graph.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS native transform graph/)
})

test('ordinary construction provenance is lazy and verifies actual original SDK arguments',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',join(sdk,'test/native-ordinary-origin.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS lazy authored native construction receipts/)
})

test('corner publishes immutable verified mixed owners and preserves independent lifetimes',()=>{
  const result=spawnSync(process.execPath,['--expose-gc','--import','tsx',join(sdk,'test/native-corner-sdk.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS SDK corner/)
})

test('typed endpoint and edge SDK operations preserve actual native owner and descendant chains',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',join(sdk,'test/native-endpoint-sdk.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS typed SDK endpoint operations/)
})

test('malformed actual native split/reverse receipts fail closed and release supplied unpublished peers',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',resolve(sdk,'test/native-offset-split-validation.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS native split response validation/)
})

test('spreadAngle uses the existing radius/chord degree contract and drives an actual drafting sector',()=>{
  for(const [r,chord,expected] of [[50,50,60],[50,0,0],[50,100,180],[100,20,11.4783409545],[Number.MAX_VALUE,Number.MAX_VALUE,60],[Number.MIN_VALUE,Number.MIN_VALUE,60]] as const){
    near(spreadAngle(r,chord),expected)
    assert.equal(spreadAngle(r,chord),spreadAngle({length:r,spread:chord}))
  }
  const center=point(0,0),a=point(50,0)
  for(const chord of [20,50,80]){
    const central=spreadAngle({length:50,spread:chord})
    const b=polar(center,central,50)
    const sector=arc(center,50,{startAngle:0,endAngle:central})
    near(segment(a,b).length,chord);xy(sector.start,a);xy(sector.end,b)
    near(sector.length,50*central*Math.PI/180)
  }
  for(const inputs of [[0,0],[-100,20],[100,-1],[100,201],[Infinity,1],[100,NaN],[100],[100,20,1],[{length:100,spread:20,extra:0}]]){
    assert.throws(()=>Reflect.apply(spreadAngle,undefined,inputs))
  }
  near(spreadAngle(50,50),60)
})

test('explicit Group membership, returned drawing order and Part reuse with native geometry', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', join(sdk, 'test/native-group.ts')], {
    cwd: resolve(sdk, '../..'), env: { ...process.env, NUI_GEOMETRY_WASM: wasm }, encoding: 'utf8', timeout: 30000,
  })
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr)
  assert.match(result.stdout, /PASS native Group/)
})

test('explicit Part public refs and private drawing with native geometry', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', join(sdk, 'test/native-part-refs.ts')], {
    cwd: resolve(sdk, '../..'), env: { ...process.env, NUI_GEOMETRY_WASM: wasm }, encoding: 'utf8', timeout: 30000,
  })
  assert.equal(result.status, 0, result.stdout + '\n' + result.stderr)
  assert.match(result.stdout, /PASS native explicit Part reference projection/)
})

test('Pick markers cannot create geometry outside the Canvas preview',()=>{
  assert.throws(()=>pick.point(),/Unassigned point/)
  assert.throws(()=>pick.path(),/Unassigned path/)
})

test('existing geometry annotations compare independent authored legacy native and ordinary TS WASM',()=>{
  const result=spawnSync(process.execPath,['--import','tsx',resolve(sdk,'../../scripts/vscode/verifyGeometryAnnotations.ts')],{
    cwd:resolve(sdk,'../..'),env:{...process.env,NUI_GEOMETRY_WASM:wasm},encoding:'utf8',timeout:30000,
  })
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr)
  assert.match(result.stdout,/PASS existing SDK geometry-only annotations/)
})

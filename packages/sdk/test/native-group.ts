import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canvas, definePart, group, point, segment, arc, type Group, type Point, type Path } from '@nuinuicad/sdk'
import { initializeGeometryWasm, runCanvas, runReusableEvaluation, beginSourceEvaluation, endSourceEvaluation, serializeSourceResult, canvasGeometry } from '@nuinuicad/sdk/development'
import { canvasGroupCapture, compactGroupIndex, constructionInvocation, expandGroup, returnedGroupOccurrences, type CanvasGeometry } from '../src/geometry.ts'
import { canvasBodyKeys } from '../../pattern-runtime/src/canvas-geometry.ts'

const artifact = process.env.NUI_GEOMETRY_WASM
if (!artifact) throw Error('Expected actual geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))

function expectMembers(handle: Group, ...expected: (Point | Path)[]) {
  const actual = expandGroup(handle)
  assert.ok(Object.isFrozen(actual))
  assert.equal(actual.length, expected.length)
  expected.forEach((member, i) => assert.equal(actual[i], member))
}

assert.equal(canvasGroupCapture(),undefined)
const a = point(1, 2), b = point(1, 2)
const members = [b, a, b]
const later = group(members)
members.splice(0, members.length, a)
const empty = group([])
expectMembers(empty)
expectMembers(group([later, a, empty, b]), b, a)
assert.ok(Object.isFrozen(later))
assert.equal(JSON.stringify(later), '{}')
let shared = later
for (let i = 0; i < 5000; i++) shared = group([shared, shared])
expectMembers(shared, b, a)

const nestedRecord = { outline: { top: segment(a, b), left: a }, notches: { center: b } }
const fromRecord = group(nestedRecord)
expectMembers(fromRecord, nestedRecord.outline.top, a, b)
expectMembers(group([nestedRecord, group([b]), nestedRecord]), nestedRecord.outline.top, a, b)
const recordAlias = { first: nestedRecord, second: nestedRecord }
expectMembers(group(recordAlias), nestedRecord.outline.top, a, b)
const oldLine = nestedRecord.outline.top
nestedRecord.outline.top = segment(b, point(80, 90))
expectMembers(fromRecord, oldLine, a, b)
const cycle: Record<string, unknown> = {}
cycle.self = cycle
assert.throws(() => group(cycle as never), /cycle/i)
const accessorRecord = Object.defineProperty({a}, 'danger', { enumerable:true, get(){throw new Error('getter read')} })
assert.throws(() => group(accessorRecord as never), /member|property/)
let recordDag: Record<string, unknown> = { leaf: a }
for (let i = 0; i < 80; i++) recordDag = { first: recordDag, second: recordDag }
expectMembers(group(recordDag as never), a)
assert.throws(() => group(Object.create({ inherited: a }) as never), /array or named record/)
const symbolRecord = { a, [Symbol('internal')]: b }
assert.throws(() => group(symbolRecord as never), /member array or named record/)



const helper = point(7, 2), otherHelper = point(7, 2)
const Piece = definePart(({ start, helper }: { start: Point; helper: Point }) => {
  const edge = segment(start, helper)
  const curve = arc(start, 3)
  const outline = group([curve, edge, curve])
  const overlap = group([edge, helper, start])
  return { edge, curve, outline, overlap }
})
const Root = definePart(() => {
  const left = Piece({ start: a, helper }), right = Piece({ start: a, helper: otherHelper })
  return { left, right, combined: group([left.outline, right.outline]), alias: left.edge }
})
const root = Root({})
const { left, right } = root
const outline: Group = left.outline
assert.notEqual(outline, right.outline)
assert.ok(constructionInvocation(left))
assert.equal(constructionInvocation(group([outline])), undefined)
assert.equal(constructionInvocation(outline), constructionInvocation(left))
assert.notEqual(constructionInvocation(left), constructionInvocation(right))
assert.equal(constructionInvocation(right.outline), constructionInvocation(right))
assert.equal(constructionInvocation(root.combined), constructionInvocation(root))
expectMembers(root.combined, left.curve, left.edge, right.curve, right.edge)
expectMembers(group([outline, left.overlap, right.overlap]), left.curve, left.edge, helper, a, right.edge, otherHelper)

let reads = 0
class Lookalike { get start() { reads++; return a } }
for (const invalid of [new Lookalike(), { ...left.edge }, { ...outline }, left, null, 2]) {
  assert.throws(() => group([a, invalid as Group, b]), /member 1/)
}
const accessor = Object.defineProperty([a], 0, { get() { reads++; return a } })
assert.throws(() => group(accessor), /member 0/)
assert.equal(reads, 0)
// @ts-expect-error Nested arrays are not named record leaves.
assert.throws(() => group({ members: [a] }), /member members/)
assert.throws(() => expandGroup({ ...outline }), /constructed Group/)
assert.throws(() => runCanvas(canvas({
  // @ts-expect-error A Group is not a Canvas root.
  draw: () => outline
})), /constructed Part/)
// @ts-expect-error Whole Parts do not define a target expansion.
assert.throws(() => group([left]), /member 0/)

beginSourceEvaluation()
try {
  const observe = (value: object) => {
    const roster: string[][] = []
    const result = serializeSourceResult(value, JSON.stringify, (item, path) => {
      const geometry = canvasGeometry(item, path)
      if (geometry) roster.push([...path])
      return geometry?.kind
    })
    return { roster, json: result.json! }
  }
  const actual = observe(runCanvas(canvas({ draw: () => root })))
  const plain = observe({
    left: { edge: left.edge, curve: left.curve },
    right: { edge: right.edge, curve: right.curve },
    alias: left.edge
  })
  assert.deepEqual(actual.roster, plain.roster)
  assert.deepEqual(actual.roster.filter(path => ['edge', 'curve', 'alias'].includes(path.at(-1)!)), [
    ['left', 'edge'], ['left', 'curve'], ['right', 'edge'], ['right', 'curve'], ['alias']
  ])
  assert.deepEqual(JSON.parse(actual.json).left.outline, {})
} finally { endSourceEvaluation() }

// Observe the forwarded handle before its targets. The helper is private,
// and the center is a drawing only at its explicitly returned Point path.
const Assembly = definePart(() => {
  const first = Piece({ start: a, helper })
  const second = Piece({ start: a, helper: otherHelper })
  const both = group([first.outline, second.outline])
  return {
    forwarded: first.outline, pieces: [first, second] as const, alias: first.edge,
    center: a, combined: group([both, first.outline, first.edge]),
    hidden: group([helper]),
  }
})
beginSourceEvaluation()
try {
  const assembly = Assembly({})
  const [first, second] = assembly.pieces
  const observed: { value: object; path: CanvasGeometry['path'] }[] = []
  const geometry: CanvasGeometry[] = []
  serializeSourceResult(runCanvas(canvas({ draw: () => assembly })), JSON.stringify, (value, path) => {
    observed.push({ value, path })
    const item = canvasGeometry(value, path)
    if (item) geometry.push(item)
    return item?.kind
  })
  const compact = compactGroupIndex(observed, canvasBodyKeys(geometry))
  assert.deepEqual(compact.aliases.map(({ id }) => compact.members(id)), [
    [1, 0], [1, 0], [0], [3, 2], [2], [1, 0, 3, 2, 4], []
  ])
  const occurrences = returnedGroupOccurrences(observed, canvasBodyKeys(geometry))
  assert.deepEqual(occurrences.map(row => [row.path, row.members.map(member => member.path)]), [
    [['forwarded'], [['pieces','0','curve'], ['pieces','0','edge'], ['alias']]],
    [['pieces','0','outline'], [['pieces','0','curve'], ['pieces','0','edge'], ['alias']]],
    [['pieces','0','overlap'], [['pieces','0','edge'], ['alias'], ['center']]],
    [['pieces','1','outline'], [['pieces','1','curve'], ['pieces','1','edge']]],
    [['pieces','1','overlap'], [['pieces','1','edge'], ['center']]],
    [['combined'], [['pieces','0','curve'], ['pieces','0','edge'], ['alias'], ['pieces','1','curve'], ['pieces','1','edge']]],
    [['hidden'], []],
  ])
  assert.deepEqual(occurrences[0]!.concreteMembers?.map(body => body.path), [
    ['pieces','0','curve'], ['pieces','0','edge']
  ])
  assert.deepEqual(occurrences[2]!.concreteMembers?.map(body => body.path), [['pieces','0','edge']])
  assert.deepEqual(occurrences[5]!.concreteMembers?.map(body => body.path), [
    ['pieces','0','curve'], ['pieces','0','edge'], ['pieces','1','curve'], ['pieces','1','edge'], ['alias']
  ])
  assert.equal(occurrences[0]!.group, first.outline)
  assert.equal(occurrences[1]!.group, first.outline)
  assert.equal(occurrences[3]!.group, second.outline)
  assert.equal(constructionInvocation(occurrences[0]!.group), constructionInvocation(first))
  const expected = [first.curve, first.edge, first.edge, second.curve, second.edge]
  expected.forEach((value, index) => assert.equal(occurrences[5]!.members[index]!.value, value))
} finally { endSourceEvaluation() }

// A direct named record and a cross-record Group designate existing drawings
// without exposing a construction-only member or moving a concrete Part.
const NamedPiece=definePart(()=>{
  const a0=point(0,0), b0=point(10,0), d0=point(0,20), helper0=point(99,99)
  const cutting={outline:{top:segment(a0,b0),left:segment(a0,d0)},notches:{center:segment(point(5,0),point(5,2))}}
  return {cutting,selection:group([cutting,{helper:helper0}])}
})
const NamedRoot=definePart(()=>{
  const left0=NamedPiece({}),right0=NamedPiece({})
  return {left:left0,right:right0,combined:group([left0.cutting,right0.cutting,left0.cutting])}
})
beginSourceEvaluation()
try {
  const named=NamedRoot({}),observed:{value:object;path:CanvasGeometry['path']}[]=[],geometry:CanvasGeometry[]=[]
  serializeSourceResult(runCanvas(canvas({draw:()=>named})),JSON.stringify,(value,path)=>{
    observed.push({value,path});const item=canvasGeometry(value,path);if(item)geometry.push(item);return item?.kind
  })
  const bodies=['left','right'].flatMap(side=>[['outline','top'],['outline','left'],['notches','center']].map(parts=>[side,'cutting',...parts]))
  assert.deepEqual(geometry.filter(g=>g.kind!=='point').map(g=>g.path),bodies)
  assert.ok(!geometry.some(g=>g.path.includes('helper')||g.path.includes('selection')||g.path.includes('combined')))
  const rows=returnedGroupOccurrences(observed,canvasBodyKeys(geometry))
  assert.deepEqual(rows.map(row=>[row.path,row.concreteMembers?.map(member=>member.path)]),[[['left','selection'],bodies.slice(0,3)],[['right','selection'],bodies.slice(3)],[['combined'],bodies]])
  assert.notEqual(named.left.cutting.outline.top,named.right.cutting.outline.top)
} finally {endSourceEvaluation()}

// The same input is drawn under two invocations and two aliases of one
// invocation. Forwarding a handle never moves its construction scope.
const SharedPiece = definePart(({ vertex }: { vertex: Point }) => ({
  vertex, equal: point(1, 2), local: group([vertex, helper, vertex])
}))
const outside = group([a])
const Scene = definePart(() => {
  const one = SharedPiece({ vertex: a }), two = SharedPiece({ vertex: a })
  const omitted = SharedPiece({ vertex: a })
  return {
    forwarded: one.local, one, two, again: one, outside,
    nested: group([two.local, one.local, two.local]),
    missing: omitted.local, partial: group([one.local, outside]),
    privateOnly: group([helper])
  }
})
beginSourceEvaluation()
try {
  const scene = Scene({})
  const observed: { value: object; path: CanvasGeometry['path'] }[] = []
  const geometry: CanvasGeometry[] = []
  serializeSourceResult(runCanvas(canvas({ draw: () => scene })), JSON.stringify, (value, path) => {
    observed.push({ value, path })
    const item = canvasGeometry(value, path)
    if (item) geometry.push(item)
    return item?.kind
  })
  const rows = returnedGroupOccurrences(observed, canvasBodyKeys(geometry))
  const firstPaths = [['one', 'vertex'], ['again', 'vertex']]
  const secondPaths = [['two', 'vertex']]
  assert.deepEqual(rows.map(row => [row.path, row.concreteMembers?.map(body => body.path)]), [
    [['forwarded'], firstPaths], [['one', 'local'], firstPaths],
    [['two', 'local'], secondPaths], [['again', 'local'], firstPaths],
    [['outside'], undefined], [['nested'], [...secondPaths, ...firstPaths]],
    [['missing'], undefined], [['partial'], undefined], [['privateOnly'], []]
  ])
  assert.equal(rows[0]!.concreteMembers, rows[3]!.concreteMembers)
  assert.equal(rows[0]!.members, rows[3]!.members)
  const compact = compactGroupIndex(observed, canvasBodyKeys(geometry))
  assert.deepEqual(compact.aliases.map(({ path }) => path), rows.map(row => row.path))
  assert.deepEqual(compact.aliases.map(({ id }) => id), [0, 0, 1, 0, 2, 3, 4, 5, 6])
  assert.deepEqual(compact.aliases.map(({ id }) => compact.members(id)), [
    [0, 4], [0, 4], [2], [0, 4], undefined, [2, 0, 4], undefined, undefined, []
  ])
  expectMembers(scene.nested, a, helper)
} finally { endSourceEvaluation() }

// A row of stitch marks with repeated references to the same selection.
beginSourceEvaluation()
try {
  const marks = Array.from({ length: 200 }, (_, i) => point(i * 3, 0))
  const selection = group([...marks].reverse())
  const references = Array.from({ length: 40 }, () => selection)
  const observed: { value: object; path: CanvasGeometry['path'] }[] = []
  const geometry: CanvasGeometry[] = []
  const capture = canvasGroupCapture()
  assert.ok(capture)
  const StitchRow = definePart(() => ({ marks, references }))
  serializeSourceResult(runCanvas(canvas({ draw: () => StitchRow({}) })), JSON.stringify, (value, path) => {
    capture.observe(value, path)
    observed.push({ value, path })
    const item = canvasGeometry(value, path)
    if (item) geometry.push(item)
    return item?.kind
  })
  const keys = canvasBodyKeys(geometry)
  const compact = compactGroupIndex(observed, keys)
  const lists = compact.aliases.map(({ id }) => compact.members(id))
  assert.equal(lists.length, 40)
  assert.equal(new Set(lists).size, 1)
  const ordinals = lists[0]!
  assert.ok(Object.isFrozen(ordinals))
  assert.deepEqual(ordinals, marks.map((_, i) => 199 - i))
  assert.equal(geometry.length, 200)
  assert.deepEqual(capture.finish(geometry, {}, JSON.stringify), {
    aliases: references.map((_, i) => ({ path: ['references', String(i)], id: 0 })),
    members: [ordinals]
  })
  const roster = geometry.map(item => item.path)
  const rows = returnedGroupOccurrences(observed, keys)
  assert.deepEqual(ordinals.map(i => roster[i]), rows[0]!.concreteMembers!.map(body => body.path))
} finally { endSourceEvaluation() }

// Nested inputs distinguish repeated objects from equal-coordinate vertices.
const Consumer = definePart(({ data }: { data: { selection: Group } }) => ({ count: expandGroup(data.selection).length }))
for (const [selection, count] of [[empty, 0], [group([a, a]), 1], [group([a, b]), 2]] as const) {
  const run = runReusableEvaluation(() => Consumer({ data: { selection } }))
  assert.equal(run.fallback, false)
  assert.equal(run.value.count, count)
}
// A changed producer keeps the same guide coordinates. Only its hidden
// membership edge connects the consumer to this new construction.
const Guide = definePart(({ width }: { width: number }) => ({
  side: segment(point(0, 0), point(width, 0)), origin: point(0, 0)
}))
const measure = (width: number) => runReusableEvaluation(() => {
  const guide = Guide({ width })
  const inner = group([guide.origin])
  return Consumer({ data: { selection: group([inner, inner]) } })
})
const initial = measure(10)
assert.deepEqual(initial.trace[1]?.inputs, [initial.trace[0]?.instance])
assert.deepEqual(measure(10).trace.map(t => t.status), ['reused', 'reused'])
assert.deepEqual(measure(12).trace.map(t => t.status), ['evaluated', 'evaluated'])

const Panel = definePart(({ width, shared }: { width: number; shared: Group }) => {
  const start = point(0, 0)
  const edge = segment(start, point(width, 0)), curve = arc(start, width)
  return { edge, curve, outline: group([edge, curve]), combined: group([shared, shared, edge]) }
})
const panels = (width: number, shared: Group) => runReusableEvaluation(() => ({
  left: Panel({ width, shared }), right: Panel({ width: 30, shared })
}))
const guide = segment(a, helper)
const guides = group([a, guide, b, a])
const cold = panels(20, guides), warm = panels(20, guides), edit = panels(25, guides)
assert.deepEqual(cold.trace.map(t => t.status), ['evaluated', 'evaluated'])
assert.deepEqual(warm.trace.map(t => t.status), ['reused', 'reused'])
assert.deepEqual(edit.trace.map(t => t.status), ['evaluated', 'reused'])
assert.equal(edit.value.right, cold.value.right)
assert.equal(edit.value.left.edge.length, 25)
assert.equal(edit.value.left.curve.radius, 25)
assert.equal(edit.value.right.edge.length, 30)
for (const panel of [warm.value.left, edit.value.left, edit.value.right]) {
  expectMembers(panel.outline, panel.edge, panel.curve)
  expectMembers(panel.combined, a, guide, b, panel.edge)
  assert.equal(constructionInvocation(panel.outline), constructionInvocation(panel))
  const emitted = JSON.parse(JSON.stringify(panel))
  assert.deepEqual(emitted.outline, {})
  assert.deepEqual(emitted.combined, {})
  assert.equal(canvasGeometry(panel.outline, ['outline']), undefined)
}
const replacement = segment(b, helper)
const swapped = panels(25, group([b, replacement, a, b]))
expectMembers(swapped.value.left.combined, b, replacement, a, swapped.value.left.edge)
const Borrow = definePart(({ vertex }: { vertex: Point }) => ({ outline: group([group([vertex])]) }))
runReusableEvaluation(() => Borrow({ vertex: a }))
const current = runReusableEvaluation(() => Borrow({ vertex: b }))
expectMembers(current.value.outline, b)
assert.equal(current.trace[0]?.status, 'evaluated')
const Plain = definePart(() => ({ dot: point(1, 2) }))
assert.equal(runReusableEvaluation(() => Plain({})).trace[0]?.status, 'evaluated')
assert.equal(runReusableEvaluation(() => Plain({})).trace[0]?.status, 'reused')
console.log('PASS native Group')

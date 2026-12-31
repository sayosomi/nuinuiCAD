import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canvas, definePart, group, point, segment, arc, type Group, type Point, type Path } from '@nuinuicad/sdk'
import { initializeGeometryWasm, runCanvas, runReusableEvaluation, beginSourceEvaluation, endSourceEvaluation, serializeSourceResult, canvasGeometry } from '@nuinuicad/sdk/development'
import { constructionInvocation, expandGroup } from '../src/geometry.ts'

const artifact = process.env.NUI_GEOMETRY_WASM
if (!artifact) throw Error('Expected actual geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))

function expectMembers(handle: Group, ...expected: (Point | Path)[]) {
  const actual = expandGroup(handle)
  assert.ok(Object.isFrozen(actual))
  assert.equal(actual.length, expected.length)
  expected.forEach((member, i) => assert.equal(actual[i], member))
}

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
// @ts-expect-error Only the positional array is supported.
assert.throws(() => group({ members: [a] }), /member array/)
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

// Both nested inputs and outputs must decline the existing plain-data proof.
const Consumer = definePart(({ data }: { data: { selection: Group } }) => ({ count: expandGroup(data.selection).length }))
for (const selection of [empty, later]) {
  const run = runReusableEvaluation(() => Consumer({ data: { selection } }))
  assert.equal(run.fallback, true)
  assert.equal(run.value.count, selection === empty ? 0 : 2)
}
const first = runReusableEvaluation(() => Piece({ start: a, helper }))
const next = runReusableEvaluation(() => Piece({ start: a, helper }))
assert.ok(first.fallback && next.fallback)
assert.notEqual(first.value.outline, next.value.outline)
expectMembers(next.value.outline, next.value.curve, next.value.edge)
const Plain = definePart(() => ({ dot: point(1, 2) }))
assert.equal(runReusableEvaluation(() => Plain({})).trace[0]?.status, 'evaluated')
assert.equal(runReusableEvaluation(() => Plain({})).trace[0]?.status, 'reused')
console.log('PASS native Group')

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { arc, canvas, definePart, group, mirrorMove, offsetLine, point, segment, transform, type Group, type Segment } from '@nuinuicad/sdk'
import { beginSourceEvaluation, canvasGeometry, endSourceEvaluation, ensureOrdinaryPathCertificate, initializeGeometryWasm, nativePathReferenceStats, ordinaryPathCertificateStats, runCanvas, runReusableEvaluation, serializeSourceResult } from '@nuinuicad/sdk/development'
import { constructionInvocation, expandGroup } from '../src/geometry.ts'
import { groups } from '../src/part-reuse.ts'

const artifact = process.env.NUI_GEOMETRY_WASM
if (!artifact) throw Error('Expected actual geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))

const from = point(0, 0), options = { from, scale: 2 }
let draws = 0
const Piece = definePart(() => {
  draws++
  const edge = segment(point(1, 2), point(4, 6))
  const outline = group([edge, point(3, 7)])
  return { edge, outline, length: edge.length, details: { count: 3, label: 'front' } }
})
const left = Piece({}), right = Piece({})
const root = definePart(() => ({
  left, right, alias: [left] as const, nested: group([left.outline, right.outline, left.outline])
}))({})
for (const edge of [left.edge, right.edge]) ensureOrdinaryPathCertificate(edge)
const count = () => (ordinaryPathCertificateStats() as { entries: number }).entries
const before = count()
const moved = transform({ nested: root.nested, tip: left.edge.end, outline: left.outline, edge: left.edge, root, left }, options)
assert.equal(count() - before, 2)
type Exact<A, B> = 0 extends (1 & A) ? false : [A, B] extends [B, A] ? true : false
const exact: Exact<typeof moved.left, typeof left> & Exact<typeof moved.edge, Segment> & Exact<typeof moved.outline, Group> = true
void exact
const edge = moved.edge
const outline = moved.outline
const piece = moved.root.left
assert.equal(piece, moved.left)
assert.equal(piece, moved.root.alias[0])
assert.equal(piece.edge, edge)
assert.equal(piece.outline, outline)
assert.equal(moved.tip, edge.end)
assert.equal(moved.nested, moved.root.nested)
assert.equal(groups.get(moved.nested)!.members[0], outline)
assert.equal(groups.get(moved.nested)!.members[1], moved.root.right.outline)
assert.equal(groups.get(moved.nested)!.members[2], outline)
assert.equal(expandGroup(outline)[0], edge)
assert.deepEqual(expandGroup(outline)[1], point(6, 14))
assert.notEqual(piece, left)
assert.notEqual(piece, moved.root.right)
assert.notEqual(edge, moved.root.right.edge)
assert.deepEqual(edge, moved.root.right.edge)
assert.ok(Object.isFrozen(piece) && Object.isFrozen(piece.details) && Object.isFrozen(moved.root.alias))
assert.ok(constructionInvocation(piece))
assert.notEqual(constructionInvocation(piece), constructionInvocation(left))
assert.notEqual(constructionInvocation(piece), constructionInvocation(moved.root.right))
assert.equal(constructionInvocation(outline), constructionInvocation(piece))
assert.equal(constructionInvocation(moved.nested), constructionInvocation(moved.root))
assert.equal(edge.length, 10)
assert.equal(piece.length, 5)
assert.deepEqual(piece.details, { count: 3, label: 'front' })
const mirrored = mirrorMove({ source: moved.root, axisPoint1: from, axisPoint2: point(0, 1) })
assert.deepEqual(mirrored.left.edge.end, point(-8, 12))
assert.equal(mirrored.left, mirrored.alias[0])
assert.equal(expandGroup(mirrored.nested)[0], mirrored.left.edge)
assert.equal(constructionInvocation(mirrored.left.outline), constructionInvocation(mirrored.left))
const direct = transform(left, options)
assert.equal(runCanvas(canvas({ draw: () => direct })), direct)
assert.notEqual(constructionInvocation(direct), constructionInvocation(piece))
const second = transform(left, options)
assert.deepEqual(second, direct)
assert.notEqual(second, direct)
assert.ok(constructionInvocation(second))
assert.notEqual(constructionInvocation(second), constructionInvocation(direct))
assert.notEqual(second.outline, direct.outline)
assert.equal(expandGroup(second.outline)[0], second.edge)
const selected = { edge: left.edge, nested: { tip: left.edge.end, outline: left.outline } }
const firstSelection = transform(selected, options)
const secondSelection = transform(selected, options)
for (const copy of [firstSelection, secondSelection]) {
  assert.equal(copy.edge.end, copy.nested.tip)
  assert.equal(expandGroup(copy.nested.outline)[0], copy.edge)
  assert.deepEqual(copy.edge, direct.edge)
}
const pathA = transform(left.edge, options)
const pathB = transform(left.edge, options)
assert.deepEqual(pathA, pathB)
const edges = [left.edge, direct.edge, second.edge, firstSelection.edge, secondSelection.edge, pathA, pathB]
assert.equal(new Set(edges).size, edges.length)
assert.equal(new Set(edges.map(e => e.end)).size, edges.length)
assert.equal(segment(firstSelection.nested.tip, second.edge.start).length, 10)
// @ts-expect-error A missing selection cannot be copied.
assert.throws(() => transform(undefined, options), /Expected a constructed Point/)
// @ts-expect-error Scalar metadata is not a standalone geometry target.
assert.throws(() => transform({ edge: left.edge, nested: { length: left.length } }, options), /geometry collection member/)
assert.equal(left.edge, selected.edge)
assert.equal(expandGroup(left.outline)[0], left.edge)
assert.deepEqual(left.edge.start, point(1, 2))
assert.deepEqual(left.edge.end, point(4, 6))
assert.equal(left.edge.length, 5)
assert.equal(draws, 2)

const solo = transform(left.outline, options)
assert.notEqual(solo, left.outline)
assert.equal(constructionInvocation(solo), undefined)
assert.deepEqual(expandGroup(solo)[0], edge)
const holder = definePart(() => ({ solo: transform(left.outline, options) }))({})
assert.equal(constructionInvocation(holder.solo), constructionInvocation(holder))
beginSourceEvaluation()
try {
  const paths: string[][] = []
  serializeSourceResult({ direct, solo }, JSON.stringify, (value, path) => {
    const geometry = canvasGeometry(value, path)
    if (geometry) paths.push([...path])
    return geometry?.kind
  })
  assert.deepEqual(paths, [['direct', 'edge'], ['direct', 'edge', 'start'], ['direct', 'edge', 'end']])
} finally { endSourceEvaluation() }
let deep = group([])
for (let i = 0; i < 5000; i++) deep = group([deep, deep])
assert.deepEqual(expandGroup(transform(deep, options)), [])

// An alias outside the Part cannot inherit permission to copy scalar fields.
// @ts-expect-error Ordinary selections contain only geometry, Groups and Parts.
assert.throws(() => transform({ left, details: left.details }, options), /geometry collection member/)

const allowance = transform(offsetLine([segment(point(0, 1), point(10, 1))], 1), options)
const farQuarter = arc(point(1e16, 0), 4, 90, 0, 'clockwise')
ensureOrdinaryPathCertificate(farQuarter)
const batch = definePart(() => ({ allowance, left, hidden: group([farQuarter]) }))({})
const stats = () => [ordinaryPathCertificateStats(), nativePathReferenceStats()]
const baseline = stats()
assert.throws(() => transform(batch, { from, scale: 1.25 }), /arc radius loses precision/)
assert.deepEqual(stats(), baseline)
const recovered = transform(batch, options)
assert.equal(recovered.allowance.length, 40)
assert.equal(recovered.left.edge.length, 10)
assert.deepEqual(expandGroup(recovered.hidden)[0], transform(farQuarter, options))
// Exercise the SDK transaction directly. Compiler eligibility for retained
// author modules is a separate contract from reuse of ordinary Part objects.
const Panel = definePart(({ width }: { width: number }) => {
  const edge = segment(from, point(width, 0))
  return { edge, outline: group([edge, point(9, 9)]) }
})
function drawing(width: number) {
  const left = Panel({ width }), right = Panel({ width: 5 })
  const moved = transform({ left, right, alias: left.edge }, options)
  return { left, right, moved, reflected: mirrorMove(moved, from, point(0, 1)) }
}
const cold = runReusableEvaluation(() => drawing(5))
assert.deepEqual(cold.trace.map(row => row.status), ['evaluated', 'evaluated'])
const changed = runReusableEvaluation(() => drawing(8))
assert.deepEqual(changed.trace.map(row => row.status), ['evaluated', 'reused'])
assert.equal(changed.value.right, cold.value.right)
assert.notEqual(changed.value.left, cold.value.left)
assert.equal(changed.value.reflected.left.edge, changed.value.reflected.alias)
assert.equal(changed.value.reflected.left.edge.end.x, -16)
assert.equal(changed.value.reflected.right.edge.end.x, -10)
assert.deepEqual(changed.value, drawing(8))
console.log('PASS native transform graph')

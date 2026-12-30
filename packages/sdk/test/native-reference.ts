// This oracle speaks the existing native document protocol. It does not import
// the SDK, use its constructed coordinates, or call the direct WASM boundary.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
export type HandCase = Readonly<{ x: number; y: number; width: number }>
const ref = (pointId: string) => ({ mode: 'reference', pointId })
const named = (id: string, element: object) => ({ id, name: id, activity: 'visible', ...element })
function nativeElements({ x, y, width }: HandCase) {
  return [
    named('notch', { type: 'freePoint', x, y }),
    named('upper', { type: 'polarOffsetPoint', fromPoint: ref('notch'), angleDeg: 90, distance: width * 0.5 }),
    named('lower', { type: 'polarOffsetPoint', fromPoint: ref('notch'), angleDeg: -90, distance: width * 0.5 }),
    named('tip', { type: 'offsetPoint', fromPoint: ref('notch'), dx: -18, dy: 2 }),
    named('curve', {
      type: 'bezierCurve', startPoint: ref('upper'), endPoint: ref('lower'),
      startHandleAngleDeg: 150, startHandleLength: 7, endHandleAngleDeg: -160, endHandleLength: 9,
      intermediatePoints: [{ id: 'tip-slot', point: ref('tip'), handleAngleDeg: -80,
        incomingHandleLength: 4, outgoingHandleLength: 6 }],
    }),
    named('baseline', { type: 'line', startPoint: ref('lower'), endPoint: ref('upper') }),
  ]
}
export function nativeReference(cases: readonly HandCase[]): Map<string, unknown>[] {
  const input = cases.map((c, id) => JSON.stringify({ id, input: { elements: nativeElements(c) } })).join('\n') + '\n'
  const root = fileURLToPath(new URL('../../../', import.meta.url))
  const result = spawnSync('cargo', ['run', '--quiet', '--locked', '--manifest-path', 'rust-evaluator/Cargo.toml', '--bin', 'evaluation_stdio'],
    { cwd: root, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.status !== 0) throw new Error('Independent native evaluation failed: ' + result.stderr)
  const lines = result.stdout.trim().split('\n')
  if (lines.length !== cases.length) throw new Error('Wrong native response count')
  return lines.map((line, id) => {
    const response = JSON.parse(line)
    if (response.id !== id || response.error || response.payload?.errors?.length || !Array.isArray(response.payload?.computedGeometry)) {
      throw new Error('Native fixture evaluation did not succeed')
    }
    return new Map(response.payload.computedGeometry.map((g: { elementId: string }) => [g.elementId, g]))
  })
}

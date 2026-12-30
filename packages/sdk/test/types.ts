import { bezier, point, polar, offset, segment } from '@nuinuicad/sdk'
import { Hand } from '../examples/hand.ts'
type Assert<T extends true> = T
type IsNumber<T> = 0 extends (1 & T) ? false : [T, number] extends [number, T] ? true : false
// These compile only, never run. Removing expect-error must yield exactly the
// diagnostic lines verified by hand.test.ts.
export function checkTypes() {
  const a = point({ x: 0, y: 0 })
  const b = point({ x: 12, y: 0 })
  const edge = segment({ start: a, end: b })
  const h = Hand({ notch: a, width: 12 })
  const numericLength: Assert<IsNumber<typeof h.curve.length>> = true
  const numericX: Assert<IsNumber<typeof h.curve.start.x>> = true
  // @ts-expect-error misspelled distance
  polar({ from: a, angle: 90, distence: 4 })
  // @ts-expect-error wrong number type
  polar({ from: a, angle: '90', distance: 4 })
  // @ts-expect-error missing required width
  Hand({ notch: a })
  // @ts-expect-error wrong kind
  Hand({ notch: edge, width: 4 })
  // @ts-expect-error unconstructed structural point
  offset({ from: { x: 1, y: 2 }, dx: 0, dy: 0 })
  // @ts-expect-error missing end length
  bezier({ start: a, startAngle: 0, startLength: 2, end: b, endAngle: 180 })
  // @ts-expect-error wrong knot point kind
  bezier({ start: a, startAngle: 0, startLength: 2, end: b, endAngle: 180, endLength: 2, intermediates: [{ point: edge, angle: 90, incoming: 1, outgoing: 1 }] })
  // @ts-expect-error point must be immutable
  h.upper.x = 1
  // @ts-expect-error path measured length must be immutable
  h.curve.length = 5
  // @ts-expect-error unreturned name is not inferred
  void h.unknown
  return { numericLength, numericX }
}

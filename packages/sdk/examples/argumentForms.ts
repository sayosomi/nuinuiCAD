import { bezier, definePart, offset, point, polar, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'

// Public synthetic examples. This hand intentionally matches the original
// named Hand, including its intermediate knot and numeric measurements.
export const HandPositional = definePart(({ notch, width }: { notch: Point; width: number }) => {
  const upper = polar(notch, 90, width / 2)
  const lower = polar(notch, -90, width / 2)
  const tip = offset(notch, -18, 2)
  const curve = bezier(upper, lower, {
    startAngle: 150, startLength: 7, endAngle: -160, endLength: 9,
    intermediates: [{ point: tip, angle: -80, incoming: 4, outgoing: 6 }],
  })
  const baseline = segment(lower, upper)
  return { upper, lower, tip, curve, baseline }
})

export function drawMeasuredHandPositional(input: { x: number; y: number; width: number }) {
  const hand = HandPositional({ notch: point(input.x, input.y), width: input.width })
  const distance = hand.curve.length / 2 + hand.curve.start.x
  const mark = polar(hand.curve.start, 90, distance)
  return { hand, distance, mark }
}

// A small synthetic dart, with no real pattern data. The named version uses
// shorthand and reordered keys; the mixed version uses a separate options
// value with no intermediate knot, and both use ordinary numeric expressions.
export const DartNamed = definePart(({ origin, width }: { origin: Point; width: number }) => {
  const start = offset({ from: origin, dx: -width / 2, dy: 0 })
  const end = offset({ from: origin, dx: width / 2, dy: 0 })
  const tip = polar({ from: origin, angle: -90, distance: width * 2 })
  const leg = segment({ end: tip, start })
  const mouth = segment({ start, end })
  const curve = bezier({ start: tip, end, endLength: 3, endAngle: 90, startAngle: 45, startLength: 2 })
  return { start, end, tip, leg, mouth, curve, length: leg.length + curve.length }
})

export const DartMixed = definePart(({ origin, width }: { origin: Point; width: number }) => {
  const start = offset(origin, -width / 2, 0)
  const end = offset(origin, width / 2, 0)
  const tip = polar(origin, -90, width * 2)
  const leg = segment(start, tip)
  const mouth = segment(start, end)
  const options = { endLength: 3, endAngle: 90, startAngle: 45, startLength: 2 }
  const curve = bezier(tip, end, options)
  return { start, end, tip, leg, mouth, curve, length: leg.length + curve.length }
})

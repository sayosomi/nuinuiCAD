import { bezier, definePart, offset, polar, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'

// Synthetic demonstration, independent of all real-world patterns.
export const Hand = definePart(({ notch, width }: { notch: Point; width: number }) => {
  const upper = polar({ from: notch, angle: 90, distance: width / 2 })
  const lower = polar({ from: notch, angle: -90, distance: width / 2 })
  const tip = offset({ from: notch, dx: -18, dy: 2 })
  const curve = bezier({
    start: upper, startAngle: 150, startLength: 7,
    intermediates: [{ point: tip, angle: -80, incoming: 4, outgoing: 6 }],
    end: lower, endAngle: -160, endLength: 9,
  })
  const baseline = segment({ start: lower, end: upper })
  return { upper, lower, tip, curve, baseline }
})

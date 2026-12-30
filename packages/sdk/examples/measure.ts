import { point, polar } from '@nuinuicad/sdk'
import { Hand } from './hand.ts'

export function drawMeasuredHand(input: { x: number; y: number; width: number }) {
  const hand = Hand({ notch: point({ x: input.x, y: input.y }), width: input.width })
  const curve = hand.curve
  const distance = curve.length / 2 + curve.start.x
  const mark = polar({ from: curve.start, angle: 90, distance })
  return { hand, distance, mark }
}

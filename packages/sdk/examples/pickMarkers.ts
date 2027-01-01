import { canvas, definePart, point, polyline, segment, pathDistance, offset, pick } from '@nuinuicad/sdk'

const Piece = definePart(() => {
  const a = point(0, 0)
  const b = point(20, 0)
  const c = point(0, 20)
  const other = polyline([a, c, b])

  const length = pathDistance(pick.path(), a, pick.point())
  const marker = offset(a, length, -8)
  const edge = segment(a, pick.point())

  return { a, b, c, other, marker, edge }
})
export const drawing = canvas({ draw: () => Piece({}) })

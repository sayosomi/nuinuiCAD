import { construct, finite, objectRecord, requireGeometryWasm } from './binding.ts'
import { allocatePartDefinition, evaluateReusablePart, markPartValue } from './part-reuse.ts'

const pointKind: unique symbol = Symbol('point')
const partKind: unique symbol = Symbol('part')
export type Point = Readonly<{ x: number; y: number; [pointKind]: true }>
export type Path = Readonly<{
  start: Point
  end: Point
  length: number
  // Measured directions from the native tangent convention. A degenerate
  // segment has no direction, not a fabricated zero.
  startAngleDeg: number | undefined
  endAngleDeg: number | undefined
  kind: 'segment' | 'bezier'
}>
export type Segment = Path & Readonly<{ kind: 'segment' }>
export type Bezier = Path & Readonly<{ kind: 'bezier' }>
export type Knot = Readonly<{ point: Point; angle: number; incoming: number; outgoing: number }>
export type BezierInput = Readonly<{
  start: Point
  startAngle: number
  startLength: number
  intermediates?: readonly Knot[]
  end: Point
  endAngle: number
  endLength: number
}>
export type Part<O extends object> = Readonly<O> & Readonly<{ [partKind]: true }>

const points = new WeakSet<object>()
function makePoint(x: unknown, y: unknown): Point {
  const p = Object.freeze({ x: finite(x, 'x'), y: finite(y, 'y'), [pointKind]: true as const })
  points.add(p)
  return markPartValue(p)
}
function tuple(p: unknown): [number, number] {
  if (typeof p !== 'object' || p === null || !points.has(p)) {
    throw new TypeError('Expected a constructed Point')
  }
  const point = p as Point
  return [point.x, point.y]
}
function pointFromPair(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2) throw new Error('Invalid WASM coordinate pair')
  return makePoint(value[0], value[1])
}
function pointResult(value: unknown): Point {
  return pointFromPair(objectRecord(value, ['point']).point)
}
function direction(value: unknown): number | undefined {
  return value === null ? undefined : finite(value, 'tangent direction')
}
function pathResult<K extends Path['kind']>(kind: K, value: Record<string, unknown>) {
  return markPartValue(Object.freeze({
    kind,
    start: pointFromPair(value.start),
    end: pointFromPair(value.end),
    length: finite(value.length, 'length'),
    startAngleDeg: direction(value.startTangentAngle),
    endAngleDeg: direction(value.endTangentAngle),
  }))
}

export function point(input: Readonly<{ x: number; y: number }>): Point {
  const o = objectRecord(input, ['x', 'y'])
  return pointResult(construct('point', { x: finite(o.x, 'x'), y: finite(o.y, 'y') }))
}
export function offset(input: Readonly<{ from: Point; dx: number; dy: number }>): Point {
  const o = objectRecord(input, ['from', 'dx', 'dy'])
  return pointResult(construct('offset', { from: tuple(o.from), dx: finite(o.dx, 'dx'), dy: finite(o.dy, 'dy') }))
}
export function polar(input: Readonly<{ from: Point; angle: number; distance: number }>): Point {
  const o = objectRecord(input, ['from', 'angle', 'distance'])
  return pointResult(construct('polar', { from: tuple(o.from), angle: finite(o.angle, 'angle'), distance: finite(o.distance, 'distance') }))
}
const pathFields = ['start', 'end', 'length', 'startAngle', 'endAngle', 'startTangentAngle', 'endTangentAngle'] as const
export function segment(input: Readonly<{ start: Point; end: Point }>): Segment {
  const o = objectRecord(input, ['start', 'end'])
  return pathResult('segment', objectRecord(construct('segment', { start: tuple(o.start), end: tuple(o.end) }), pathFields))
}

type Cubic = Readonly<{ start: Point; control1: Point; control2: Point; end: Point }>
type BezierEvidence = Readonly<{ joins: readonly Point[]; segments: readonly Cubic[] }>
const bezierEvidence = new WeakMap<Bezier, BezierEvidence>()
function objectPoint(value: unknown): Point {
  const o = objectRecord(value, ['x', 'y'])
  return makePoint(o.x, o.y)
}

export function bezier(input: BezierInput): Bezier {
  const o = objectRecord(input, ['start', 'startAngle', 'startLength', 'end', 'endAngle', 'endLength'], ['intermediates'])
  const knots = Object.hasOwn(o, 'intermediates') ? o.intermediates : []
  if (!Array.isArray(knots)) throw new TypeError('Expected an array of intermediate knots')
  const intermediates = Array.from(knots, (k: unknown) => {
    const knot = objectRecord(k, ['point', 'angle', 'incoming', 'outgoing'])
    return { point: tuple(knot.point), angle: finite(knot.angle, 'angle'),
      incoming: finite(knot.incoming, 'incoming'), outgoing: finite(knot.outgoing, 'outgoing') }
  })
  const result = objectRecord(construct('bezier', {
    start: tuple(o.start), startAngle: finite(o.startAngle, 'startAngle'), startLength: finite(o.startLength, 'startLength'),
    intermediates, end: tuple(o.end), endAngle: finite(o.endAngle, 'endAngle'), endLength: finite(o.endLength, 'endLength'),
  }), [...pathFields, 'joins', 'segments'])
  if (!Array.isArray(result.joins) || !Array.isArray(result.segments)) throw new Error('Invalid WASM Bezier result')
  const joins = Object.freeze(result.joins.map(pointFromPair))
  const segments = Object.freeze(result.segments.map((s: unknown) => {
    const c = objectRecord(s, ['start', 'control1', 'control2', 'end'])
    return Object.freeze({ start: objectPoint(c.start), control1: objectPoint(c.control1),
      control2: objectPoint(c.control2), end: objectPoint(c.end) })
  }))
  if (joins.length !== intermediates.length || segments.length !== joins.length + 1) {
    throw new Error('Invalid WASM Bezier topology')
  }
  const curve = pathResult('bezier', result)
  bezierEvidence.set(curve, Object.freeze({ joins, segments }))
  return curve
}

// Only the development entry re-exports test evidence, not drafting code.
export function inspectBezierEvidence(curve: Bezier): BezierEvidence {
  const evidence = bezierEvidence.get(curve)
  if (!evidence) throw new TypeError('Expected a constructed Bezier')
  return evidence
}

export function definePart<I extends object, O extends object>(draw: (input: I) => O): (input: I) => Part<O> {
  if (typeof draw !== 'function') throw new TypeError('Expected a part definition function')
  const definition = allocatePartDefinition()
  return (input: I, site: string | undefined = undefined) => {
    requireGeometryWasm()
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new TypeError('Expected named part input')
    return evaluateReusablePart(definition, site, input, () => {
      const result = draw(input)
      if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new TypeError('Expected named part result')
      return Object.freeze({ ...result, [partKind]: true as const })
    })
  }
}

# Development-only TypeScript geometry SDK

Use ordinary TypeScript imports and inferred named part results. Construction
functions accept both short positional arguments and named objects. Mixed
required arguments and options are available for Beziers, arcs and polylines. All forms use the same SDK
validation and synchronous native operation; they are not distinct geometry
commands.

## Picking references on Canvas

Open [pickMarkers.ts](examples/pickMarkers.ts) in a trusted workspace with
the matching SDK. Run **Open Canvas**. In your own file import `pick` from
`@nuinuicad/sdk` alongside your geometry functions.

```ts
const length = pathDistance(pick.path(), a, pick.point())
const marker = offset(a, length, -8)
const edge = segment(a, pick.point())
```

Place the caret inside a framed marker or select the entire marker.
Press **Option+Enter** on macOS or **Alt+Enter** on other platforms.
Click a highlighted shape on Canvas. If several overlap, choose one at
the click. Press **Enter** to confirm, or **Esc** to cancel. In the
example choose the path `other` and the endpoint `c` in either order.
The dependent point appears immediately. The separate segment can still
wait for its own endpoint. Each confirmation replaces one marker. Save,
reopen or undo individual choices and continue from any remaining marker.

Use direct SDK arguments in a local `const` inside a `definePart` drawing
body and return explicit drawing members. While a call waits, choose
named, already initialized geometry with a unique binding. The preview
withholds pending declarations and their dependents. A callback part
that returns unfinished members must be a local top-level constant called directly by
`canvas({ draw: () => Piece({}) })`. For shared parts use an explicit
private `drawing` and keep the public `refs` complete. Use distinct,
explicit properties in each record enclosing a pending member. Getters,
spreads and computed keys there can hide a missing member or expose a
different shape. The preview rejects those records before drawing.

You can select the endpoint in `bezier(a, pick.point(), opts)` or
`between(a, pick.point(), opts)` when `opts` is a local plain data
object used only as SDK options. Its fields stay untouched. Intermediate
knots in that record may reference directly constructed SDK points.
Record aliases, potentially observable reads in nested calls, conditions,
callbacks, arbitrary functions and unverified property reads such as
author getters cannot be safely suspended. Ordinary execution outside
the preview fails on an unassigned marker. Empty
arguments in old snippets are ordinary incomplete TypeScript and do not
have this persistence.

## Private drawings and public references

The explicit `drawing` record selects actual geometry for Canvas. A named
record can also organize numeric or other ordinary data, but a selected
explicit drawing member containing a non-drawable scalar is an error at its
actual member path. Keep calculation-only data outside the selected drawing
or publish supported values through `refs`. Existing certified Layer
metadata remains available; it is not a new geometry kind. This rule does
not change the legacy plain `definePart(input => ({ ... }))` return shape.

Use the object form of `definePart` to choose which names callers can use.

```ts
const Panel = definePart({
  draw: ({ width }: { width: number }) => {
    const top = segment(point(0, 0), point(width, 0))
    const side = segment(top.end, point(width, 40))
    return {
      drawing: { outline: { top, side }, cutting: group([top, side]) },
      refs: { joint: top.end, seam: { edge: top, length: top.length } },
    }
  },
})
const panel = Panel({ width: 30 })
const view = canvas({ draw: () => panel })
```

Canvas draws both edges under `outline`. The caller can use `panel.joint`
and `panel.seam.edge` directly. These refer to the original SDK objects.
The drawing record, Group and private names stay inside the SDK. Omit
`refs` to expose no names. Public records can nest and contain constructed
Points, Paths and finite numbers.

Returning a Part draws its drawing once per returned occurrence. Publishing
a reference adds no drawing. Transforming a whole Part moves its drawn and
public geometric objects once, including non-drawing attachment points.
Public aliases retain the corresponding transformed object, and numeric
snapshots stay unchanged. Transforming an individual geometry does not move
its sibling references. Ordinary execution serializes public refs; only a
Canvas projects the private drawing.

The callback form `definePart(input => result)` retains its existing behavior.
Even fields named `drawing` and `refs` are ordinary public result fields there.

## Explicit groups

Inside a Part, use `const outline = group([edge, curve])` and
`return { edge, curve, outline }` to expose `piece.outline` as an opaque
`Group`. Only explicit geometry returns draw. A Group can include constructed
points, paths and other Groups, including helpers you never return. Nested
membership keeps the first occurrence of each actual object in input order.
A Group may also select a nonempty ordinary named record of constructed
Points, Paths or Groups, with nested named records. For example:

```ts
const cutting = {
  outline: { top: segment(a, b), left: segment(a, d) },
  notches: { center: segment(e, f) }
}
const selection = group(cutting)
return { cutting, selection }
```

To select several named records together, use `group([cutting, marks])`.
Names and geometry stay at their original returned paths; a Group is still
non-drawing, even if it contains an otherwise private helper. The record
is snapshotted as membership at Group creation; shared record aliases are
visited once. `group([])` remains the explicit empty Group. Empty records,
whole Parts, nested arrays within records, unsupported leaves, accessors,
cycles and oversized target graphs are rejected. This does not yet certify
new source editing authority for nested record fields or change external
Part reference visibility. Ordinary certified Part reuse follows nested
membership and requires the same live objects for borrowed members.
Recreating a borrowed Group can therefore cause its consumer to redraw.

## Geometry constructors

| Construction | Positional / mixed | Named |
| --- | --- | --- |
| Point | `point(x, y)` | `point({ x, y })` |
| Offset | `offset(from, dx, dy)` | `offset({ from, dx, dy })` |
| Polar | `polar(from, angle, distance)` | `polar({ from, angle, distance })` |
| Point between endpoints | `between(start, end, { ratio: 0.5 })` | `between({ start, end, distance: 12 })` |
| Segment | `segment(start, end)` | `segment({ start, end })` |
| Polar line | `polarLine(start, angle, length)` | `polarLine({ start, angle, length })` |
| Bezier | `bezier(start, end, { startAngle, startLength, endAngle, endLength })` | `bezier({ start, end, startAngle, startLength, endAngle, endLength })` |
| Arc | `arc(center, radius, { startAngle, endAngle, direction })` | `arc({ center, radius, startAngle, endAngle, direction })` |
| Three-point circle arc | `through(point1, point2, point3, { startAngle, endAngle })` | `through({ point1, point2, point3, startAngle, endAngle })` |
| Polyline | `polyline([a, b, c], true)` or `polyline([a, b, c], { closed: true })` | `polyline({ points: [a, b, c], closed: true })` |
| Join paths | `join([a, b], true)` or `join([a, b], { closed: true })` | `join({ paths: [a, b], closed: true })` |
| Point on path | `onLine(path, 12)` or `onLine(path, { ratio: 0.5, from: 'end' })` | `onLine({ path, distance: 12, from: 'start' })` |
| Distance (mm) | `distance(a, b)` | `distance({ point1: a, point2: b })` |
| Infinite-line distance (mm) | `lineDistance(p, line)` | `lineDistance({ point: p, line })` |
| Direction (degrees) | `angle(a, b)` | `angle({ point1: a, point2: b })` |
| Path distance (mm) | `pathDistance(path, a, b)` | `pathDistance({ path, point1: a, point2: b })` |
| Angle between chosen endpoints (degrees, 0–90) | `lineAngle(a, 'start', b, 'end')` | `lineAngle({ line1: a, endpoint1: 'start', line2: b, endpoint2: 'end' })` |
| Forward tangent (degrees) | `tangentAngle(path, a)` | `tangentAngle({ path, point: a })` |
| Split path | `split(source, cut)` | `split({ source, at: cut })` |
| Extract interval | `extract(source, 'start', cut)` | `extract({ source, left: cut, right: 'end' })` |
| Bézier extreme | `bezierExtremePoint(source, 90, 0)` | `bezierExtremePoint({ source, direction: 90, segmentIndex: 0 })` |
| Bézier bulge | `bezierBulgePoint(source, 0)` | `bezierBulgePoint({ source, segmentIndex: 0 })` |
| Tangent offset point | `tangentOffset(line, base, 3, 90)` | `tangentOffset({ line, base, distance: 3, curveSide: 'convex' })` |
| Common tangent | `commonTangent(first, second, 'external', 'left')` | `commonTangent({ first, second, kind: 'external', side: 'left' })` |
| Intersection | `intersection(line1, line2, { index: 0, extensions: false })` | `intersection({ line1, line2, index: 0, extensions: false })` |
| Transform one point or path | `transform(source, { from, to, angle, scale, mirrorX })` | `transform({ source, from, to, angle, scale, mirrorX })` |
| Reflect across a line | `mirrorMove(source, axisPoint1, axisPoint2)` | `mirrorMove({ source, axisPoint1, axisPoint2 })` |
| Reverse path | `reverse(path)` | `reverse({ path })` |

Intersection returns a point selected by native traversal order (first path,
then second path). Its zero-based index defaults to 0 and extension rays
are disabled by default. No intersection, overlap, same actual Path or
unavailable index produce an error; no speculative coordinate is returned.

Measurements return plain numbers for TypeScript arithmetic. Path distance uses
the shorter route on closed paths. Path measurements require points with a
unique native station (with the existing native tolerance); ambiguous or
off-path locations and degenerate geometry fail rather than guessing.
Forward tangent on multi-segment paths additionally requires the existing
native exact station/direction proof; unsupported joins, curved interior
stations without that proof, and closed-path non-seam stations are rejected.
Coincident points give zero for distance and direction. Numeric const values use the existing binding display; actual measurement-call
results and operands can be inspected, and Point/Path argument slots (occupied or uniquely identified draft blanks)
can use Canvas reference pick when their actual consuming occurrences are
proven. A number is not a rendered geometry or a reference target.

`numeric(value, { step?, min?, max? })` adds optional Source Step metadata
without changing the number used by geometry or arithmetic:

```ts
import { numeric, point } from '@nuinuicad/sdk'

const width = numeric(20, { step: 0.5, min: 0, max: 50 })
const tip = point(numeric(10, { step: 2 }), width)
```

The first argument and supplied options must be finite numeric literals for
the CAD Source Step editor to recognize them. Supply at least one option;
`step` defaults to 1 and must be positive, and `min` must not exceed `max`.
Source Step edits only the first argument. At a bound an outward Step makes
no edit; an inward Step from outside the interval reaches the nearest bound.
Ordinary numbers retain the VS Code standard in-place Step behavior, and a
key received while that standard command is still processing is refused,
not queued or replayed. Bounds do not clamp ordinary evaluation or geometry
dragging; the wrapper is always numerically identical to its first argument.

Named keys need not follow declaration order; TypeScript shorthand and aliases
work normally (`segment({ start: upper, end: lower })`). Optional
`intermediates` may be omitted in either Bezier form. Do not repeat endpoints
inside mixed options. All coordinates, offsets, distances and handle lengths
use mm; angles use degrees counterclockwise from +X with +Y up. Polar angle
and distance are both ordinary numbers: TypeScript cannot diagnose swapping
two valid numbers, so signature help and named arguments communicate their
roles. Polylines are open by default and connect points in the specified
order; open paths require at least two points, closed paths at least three.
Repeated vertices are permitted and contribute zero length. A closed path
returns to its start; the native geometry tolerance avoids a redundant
closing edge for coincident endpoints. Reverse changes the traversal direction
without rebuilding the path, preserving its native length and concrete type.
Join preserves the authored path order, reversing members when needed to connect their actual endpoints. It never inserts closing edges; a requested closed join must already connect within the native tolerance. Join returns a distinct, measurable composite Path, including exact line, Bezier and arc primitives.
`between` places a point along the directed start-to-end vector using exactly one ratio or signed distance (mm). Negative values and ratios outside [0, 1] extrapolate. A ratio may use coincident endpoints; distance requires a nonzero native direction.
`onLine` places a point by signed distance (mm) or ratio of path length from the chosen endpoint (default start). Outside the interval it uses the existing native endpoint extension; unusable paths fail rather than fabricating a point.
Reverse exchanges the endpoints of open paths and reverses the edge order of closed
paths. Arc direction is reversed, including zero-sweep arcs. Bézier directions
follow the native inward tangent rule, including degenerate endpoint handles. See the original `examples/hand.ts`, `examples/measure.ts` and the
comparison `examples/argumentForms.ts`.
The workspace package is private and is not a production execution entry.

A development host explicitly initializes one real Rust WebAssembly module
via `initializeGeometryWasm(module)` from `@nuinuicad/sdk/development`.
Author code imports only `@nuinuicad/sdk`; construction calls are synchronous
thereafter. Coordinates use mm, Y-up and degrees. Path measurements are plain
numbers; measured angles follow the native inward tangent convention and a
zero-length segment has unavailable directions. Points and paths are
immutable; no legacy source or original document is evaluated by the SDK.

Run in a checkout with the locked project dependencies installed and a
task-owned absolute Cargo target directory. Add the wasm32 target to the
active Rust toolchain if needed.

```sh
export CARGO_TARGET_DIR=/absolute/task/target
cargo rustc --locked --manifest-path rust-evaluator/Cargo.toml --lib --release --target wasm32-unknown-unknown --crate-type cdylib
export NUI_GEOMETRY_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"
node --test rust-evaluator/tests/direct-geometry-wasm.mjs
./node_modules/.bin/tsc -p packages/sdk/tsconfig.json --noEmit
TSX_TSCONFIG_PATH=packages/sdk/tsconfig.json node --import tsx --test packages/sdk/test/hand.test.ts packages/sdk/test/native-tangent-motion.ts
```

The native tangent-motion test also checks that ordinary calls and curve-side offsets keep their existing results while inspected angle-mode offsets retrieve the native tangent in the same call. These WASM-backed Node tests are run with the explicit command above, not the ordinary Vitest shards.

The SDK tests also compare positional/named/mixed hand and dart geometry, validate incorrect author arguments, and check the actual TypeScript Language Service resolved signatures, active arguments, parameter documentation and mixed option completions. The native comparison runs the synthetic consumer in an isolated directory containing
only the SDK, examples and explicitly initialized WASM (no legacy compiler
or native process). Separately, Cargo runs the existing native evaluator as
the comparison oracle for endpoints, join, controls, tangents and lengths.
The independent oracle requires the same locked native dependencies; tests
are run with Node's test runner rather than the browser-facing Vitest suite.

## Explicit Canvas preview

`canvas({ draw: () => Hand({ notch: point(24, 8), width: 12 }) })` declares a lazy preview of a constructed part. Export the declaration by name and open the source's Canvas in the trusted VS Code extension. It is an opaque declaration, not a command that executes another preview or outputs a file. See the [runtime verification](../pattern-runtime/README.md#selected-vs-code-canvas-preview-3542).

Common tangent requires two actual arc paths, including reversed and through arcs. It uses the underlying circles rather than their selected sweeps. Choose both `kind` (`external` or `internal`) and `side` (`left` or `right`); impossible or degenerate tangents are errors.

Tangent offset accepts signed distance and relative tangent angle (default 0) or a mutually exclusive cubic curvature side (convex/concave). Curvature mode uses the existing native projection and is valid only for eligible cubic paths, including all-cubic joined paths.

Bezier feature points require an actual computed cubic Bezier path, not an arbitrary joined path. Segment indices are zero-based and default to 0; extrema use Y-up degrees, and bulge uses unsigned chord deviation. Native candidate selection and tie order are preserved. Unrepresentable native candidate arithmetic is rejected rather than treated as an absent stationary point.

Non-destructive extract returns a new open joined path and its native source `extractionStations` (segmentIndex and parameter t). Boundaries are genuine Point values or the literals `start` and `end`. On an open path, swapping bounds reverses the retained interval; on a closed path the interval follows the source forward across its seam when necessary. Ambiguous/off-source boundaries and zero intervals fail. Two independent extracts can partition a path without mutating its source.

`split` returns a frozen pair `{near, far}` without mutating its source, preserving the concrete native line, arc, cubic, polyline or joined path kind. The existing native split projection and near-endpoint refusal apply. Both halves and their endpoints have distinct source identities; select an individual half to reveal its actual split call, copy a reference, pick it into a compatible argument, or inspect its result. The split itself has a single source and cut-point argument; selecting both results without a specific half is ambiguous.

### Whole-path offset

Use `offsetLine([outline], 3, { side: 'right' })` or
`offsetLine({ sources: [outline], distance: 3, side: 'right' })`.
The default side is directed right, not a global outside; signed distances
are millimeters. `closed` and `suppressTrimWarnings` default to false.
The result has native `offsetLine` kind, physical endpoints, measured length
and frozen native trimming warnings. Suppressing warnings does not change
geometry. Disconnected trimmed portions remain disconnected. Normal Canvas
evaluations show actual native warnings even for nonreturned offsets.
Native station, measurement and intersection readers use the real path.
Offset results support reference Pick/Copy, Reveal/F12 and calculation inspection.
`reverse` preserves the offset kind, stored native length, exact primitive controls
and gaps without refitting or issuing a new trim warning. Direct offset splits retain
the native measurements of each half. Joining offsets preserves internal gaps
and sums stored primitive lengths in output order. Automatic orientation can
remeasure reversed cubics, so an explicit `reverse` before joining can produce
a different length. Offset-derived joins can be joined again or reversed.
Splits and interval extracts on offsets and their joins require native retention.
Extraction rejects gapped sources and preserves sampled endpoints. Its length
uses the native interval measurement, which can differ from the sum of stored
primitive lengths after reversal. An explicit `reverse` preserves that length
and returns a joined path without source stations. For a raw reversal of a retained offset,
`extract` and `extendTrim` request a native reference on first use. Each
reversal must match the verified native path and warnings exactly. If raw
arc normalization changes a start angle, even by rounding or a full turn,
the request fails and the original geometry remains unchanged.

### Common path types

Use `Path` for a value that may be any supported path kind, and `Point` for
a point. Concrete constructor results still infer their concrete types.
`Path.length` is the geometric path length in mm, not the number of
segments or named members. Use `Named<Path>` for a string-keyed record of
paths and `Named<number>` for ordinary numeric values. `Object.keys(cutting).length`
counts the names in a record; an unknown key may be undefined under strict
TypeScript checking. Measurements remain plain `number` values (mm for
lengths and degrees for angles), without mandatory unit wrapper types.
Ordinary TypeScript can narrow a `Path` by `kind` when a kind-specific
property is needed (for example, `path.kind === 'arc'` exposes `radius`).
The explicit `EndpointPath` roster currently contains all six supported
path kinds. Value-dependent restrictions, such as a closed or ambiguous
polyline, remain native runtime diagnostics.

### Open polyline endpoint processing

`extendTrim(polylinePath, 'end', target)` and `edge(polylinePath, 'end',
otherPath, 'start')` accept an open `Polyline` and return a new `Polyline`
without changing its input or converting it into a joined path. Shortening
removes only the portion between the selected endpoint and a unique target
station; extension follows that endpoint's outward straight tangent. Retained
vertices stay in traversal order. Adjacent coincident vertices share one
station; distinct repeated stations, overlapping intersections, closed paths,
zero-length results and targets off the path or outward tangent are errors.
The private selected-computation experiment additionally requires independent
ordered input-vertex proof. Direct polyline constructions, previously proved
endpoint results, their open reversals, and independently verified single-path
open transforms have that proof when their consumed options have independently
checked authored inputs (literal or local immutable aliases to literal
Point coordinates, ordered polyline vertices, angle/scale, mirror and
endpoint choices). Only exact retained vertex-run endpoint results may
become a later grounded prerequisite; projected/extended results are
terminal. Dynamic inputs without that proof, split, edge and aggregate-transformed
polylines are not admitted as new private transformed endpoint prerequisites,
even if displayed. Ordinary SDK/native endpoint processing is unaffected.

### Single-target transformations

Each call returns a fresh point or path of the same concrete kind and leaves
the source unchanged. For example, `transform(seam, { from: pivot, angle: 90 })`
rotates a seam about the pivot. With `to`, the anchor moves from `from` to `to`
first. About that destination (default `from`), the operation optionally flips
the X displacement (`mirrorX`), applies a positive scale, then rotates in
degrees. Defaults are `false`, `1` and `0`. Use `mirrorMove` for reflection
across the line through two distinct axis points.

With a current Canvas, use Show Evaluation Result on the call or its bound
name for the result, or on an explicit argument for its evaluated value.
Select the intended Canvas occurrence when a call runs more than once.
Scale is unitless. Omitted settings and fields inside an opaque options
expression have no individual source slots.

#### Joined and offset paths

Both forms of `transform` and `mirrorMove` accept ordinary `JoinedPath` values.
The fresh join preserves traversal and closure, with lengths measured again
by native geometry. Extraction stations belong to the source only.
Both forms also accept genuine SDK `OffsetPath` values, including unmeasured
raw offsets and their reversals. Raw inputs pass the usual native offset
validation and stay unretained. Measured or exact offsets and offset-derived
`JoinedPath` values require their live native references. Each result keeps
its concrete kind and requires fresh native retention. Native remeasurement
uses 32 steps per cubic, so even identity can change the length of a raw
offset. Construction warnings stay on the original offset.

### Transforming collections, Parts and Groups

`transform([a, edge, a], { from: origin, to: destination })` returns a new readonly array in the input order. Each actual geometry object is transformed once in that call, so the two occurrences of `a` refer to the same result. Distinct, equal-coordinate geometries stay distinct. Both positional and named forms of `transform` and `mirrorMove` accept a nonempty direct geometry array; readonly tuples preserve the individual element types. A selected endpoint or arc center with a single selected owning path follows that transformed path. Multiple selected owners of the same projected Point are not yet supported. Plain named geometry records and nested arrays can be transformed together, preserving their field names, order and repeated container identities.

Both operations also accept actual Parts and Groups. In `transform({ piece, edge: piece.edge, outline: piece.outline }, options)`, the fresh Part shares its transformed edge and Group with the corresponding fields of the result. A transformed Group stays opaque and draws nothing by itself. Return the geometry you want to draw explicitly.

Scalar fields inside a Part are snapshots. Scaling by two doubles a segment’s `piece.edge.length` in the result and leaves a separately returned `piece.length` unchanged. Plain selections outside a Part remain geometry-only.

A traced collection transform has one call site and occurrence. Each distinct transformed geometry keeps its own source relationship. Returning the same edge under several names gives it several drawing paths that lead to the same producer. A derived Part retains its original construction frames and the sequence of transforms without running its definition again. Aggregate members support source navigation, inspection and reference Copy/Pick through their actual typed result bindings. Picking a member as an input to a supported downstream operation is distinct from editing the aggregate transform itself: member-specific edits of the aggregate call are not defined.

Separate calls produce independent copies, even with identical destinations. For example:

```ts
const first = transform(piece, { from: origin, to: destination })
const second = transform(piece, { from: origin, to: destination })
const bridge = segment(second.edge.end, first.edge.start)
return { piece, first, second, bridge }
```

The original is unchanged; `first` and `second` can be selected and referenced separately, including coincident endpoints. An alias such as `const alias = first` instead refers to the same result. Re-evaluating after changing the original parameter updates dependent copies; changing just one destination leaves other copies' geometry unaffected.

### Ordinary Canvas presentation

A Style is a named, reusable TypeScript value. Apply it to a named drawing
record or an individual returned occurrence without listing its members again:

```ts
import { canvas, definePart, point, segment, style, type Style } from '@nuinuicad/sdk'
const cuttingStyle: Style = { color: '#cc3311', widthPx: 2 }
const helperStyle: Style = { color: 'muted', lineType: 'dashed' }
const Drawing = definePart(() => {
  const edge = segment(point(0, 0), point(10, 0))
  const cutting = { top: edge, side: segment(point(10, 0), point(10, 10)) }
  style(cutting, cuttingStyle)
  return { cutting, helper: style(edge, helperStyle) }
})
export const view = canvas({ draw: () => Drawing({}) })
```

The source compiler verifies the actual returned occurrence. `style` preserves
its geometry object and normal reference identity; here the separately returned
`helper` receives its own presentation. A standalone application to an object
returned at several ambiguous aliases is rejected rather than styling all of
those aliases accidentally. The ordinary Canvas supports this bounded named
record, Part, Group and leaf path; unproved dynamic/escaping selectors, mixed record targets containing Group handles,
styled transformed Part propagation are not certified by this ordinary-stage contract.
`visible: false` hides only this drawing occurrence in the Canvas; an explicit
caller Style may restore it with `visible: true`. Construction and canonical
body membership are unchanged. Source Reveal can temporarily display a hidden
emitted shape without making it normally selectable or changing Style. The
internal selective evaluator has a separate bounded literal-only revision
contract; the normal VS Code Canvas does not yet use that private mode.

### Named Layers

The checked local Canvas compiler admits direct immutable declarations
`layer("cutting")` and transparent `inLayer(target, handle)` applications:

```typescript
const Panel = definePart(() => {
  const cutting = {
    top: segment(point(0, 0), point(40, 0)),
    side: segment(point(40, 0), point(40, 30))
  }
  const cuttingLayer = layer("cutting")
  return {
    cutting: inLayer(style(cutting, { widthPx: 2 }), cuttingLayer),
    layers: { cutting: cuttingLayer }
  }
})
```

The exact same named record, Part, body or Group is used for both Layer and
Style; no extra drawing occurrence is introduced. A Layer handle is opaque,
not a geometry value. Repeated declarations inside independent Parts have
different concrete identity even with the same name. A needed handle can be
published explicitly in `refs` of an explicit Part. `defaultLayer` is the
existing builtin identity, not a redeclarable name. Initially all Layers are
shown; visibility is Canvas view state rather than an authored Layer option.
The current supported path is a literal-name immutable declaration and an
application at the statically certified returned target. Dynamic Layer
declarations and unproven transformed owners are refused rather than guessed.
This stage supplies canonical membership and view/output-target projection;
the registered Layer panel and formal output encoders are separate stages.

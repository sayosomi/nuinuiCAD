# Builtins

The generated catalog below is the source of truth for builtin function names,
scalar constant spellings, signatures, calling styles, parameter types, and
return types. The sections after it describe what each argument means, its
units, and its runtime restrictions. Positional and named-only calling styles are distinct;
`spreadAngle`, `pathDistance`, and `tangentAngle` are named-only; other listed builtins are
positional.

<!-- dsl-ref:generated:start builtins -->
<!-- This region is generated from packages/nui-language/src/scalars/builtinFunctions.ts and packages/nui-language/src/scalars/builtinConstants.ts. -->
| Builtin | Signatures | Reference identity |
| --- | --- | --- |
<!-- dsl-ref:builtin:abs -->
| `abs` | abs(number) -> number | `dsl-ref:builtin:abs` |
<!-- dsl-ref:builtin:min -->
| `min` | min(number, number) -> number | `dsl-ref:builtin:min` |
<!-- dsl-ref:builtin:max -->
| `max` | max(number, number) -> number | `dsl-ref:builtin:max` |
<!-- dsl-ref:builtin:sqrt -->
| `sqrt` | sqrt(number) -> number | `dsl-ref:builtin:sqrt` |
<!-- dsl-ref:builtin:round -->
| `round` | round(number) -> number \| round(number, number) -> number | `dsl-ref:builtin:round` |
<!-- dsl-ref:builtin:floor -->
| `floor` | floor(number) -> number \| floor(number, number) -> number | `dsl-ref:builtin:floor` |
<!-- dsl-ref:builtin:ceil -->
| `ceil` | ceil(number) -> number \| ceil(number, number) -> number | `dsl-ref:builtin:ceil` |
<!-- dsl-ref:builtin:roundTo -->
| `roundTo` | roundTo(number, number) -> number | `dsl-ref:builtin:roundTo` |
<!-- dsl-ref:builtin:isClose -->
| `isClose` | isClose(number, number, number) -> boolean | `dsl-ref:builtin:isClose` |
<!-- dsl-ref:builtin:sin -->
| `sin` | sin(number) -> number | `dsl-ref:builtin:sin` |
<!-- dsl-ref:builtin:cos -->
| `cos` | cos(number) -> number | `dsl-ref:builtin:cos` |
<!-- dsl-ref:builtin:tan -->
| `tan` | tan(number) -> number | `dsl-ref:builtin:tan` |
<!-- dsl-ref:builtin:asin -->
| `asin` | asin(number) -> number | `dsl-ref:builtin:asin` |
<!-- dsl-ref:builtin:acos -->
| `acos` | acos(number) -> number | `dsl-ref:builtin:acos` |
<!-- dsl-ref:builtin:atan -->
| `atan` | atan(number) -> number | `dsl-ref:builtin:atan` |
<!-- dsl-ref:builtin:atan2 -->
| `atan2` | atan2(number, number) -> number | `dsl-ref:builtin:atan2` |
<!-- dsl-ref:builtin:spreadAngle -->
| `spreadAngle` | spreadAngle(length: number, spread: number) -> number | `dsl-ref:builtin:spreadAngle` |
<!-- dsl-ref:builtin:string -->
| `string` | string(choice(...)) -> string | `dsl-ref:builtin:string` |
<!-- dsl-ref:builtin:nameOf -->
| `nameOf` | nameOf(ref) -> string | `dsl-ref:builtin:nameOf` |
<!-- dsl-ref:builtin:sourceName -->
| `sourceName` | sourceName(ref) -> string? | `dsl-ref:builtin:sourceName` |
<!-- dsl-ref:builtin:distance -->
| `distance` | distance(point, point) -> number | `dsl-ref:builtin:distance` |
<!-- dsl-ref:builtin:angle -->
| `angle` | angle(point, point) -> number | `dsl-ref:builtin:angle` |
<!-- dsl-ref:builtin:pathDistance -->
| `pathDistance` | pathDistance(path: path, point1: point, point2: point) -> number | `dsl-ref:builtin:pathDistance` |
<!-- dsl-ref:builtin:tangentAngle -->
| `tangentAngle` | tangentAngle(path: path, point: point) -> number | `dsl-ref:builtin:tangentAngle` |
<!-- dsl-ref:builtin:lineDistance -->
| `lineDistance` | lineDistance(point, line) -> number | `dsl-ref:builtin:lineDistance` |
<!-- dsl-ref:builtin:lineAngle -->
| `lineAngle` | lineAngle(endpoint, endpoint) -> number | `dsl-ref:builtin:lineAngle` |

### Scalar constants

| Constant | Type | Value | Reference identity |
| --- | --- | --- | --- |
<!-- dsl-ref:builtin-constant:pi -->
| `pi` | number | 3.141592653589793 | `dsl-ref:builtin-constant:pi` |
<!-- dsl-ref:generated:end builtins -->

`pi` is the canonical lowercase numeric constant. It is a number literal in
expressions and evaluates to the binary64 value `3.141592653589793`. `PI` is
not an alias, `pi()` is not a function call, and `pi` cannot be declared as a
user binding.

## Declaration names and value sources

`nameOf(ref)` returns the last name of the resolved declaration, parameter,
or public slot as a string. It does not evaluate the referenced value or
create an evaluation dependency. A named drawable can be disabled and still
have a name. A string containing a name is not a reference.

For a direct required string field of a file-scope or static namespace
`const` record, `sourceName(Colors.ink) ?? ""` reads the selected initializer's
source name instead of its string value. For `ink: Palette.DMC300`, the name
is `"DMC300"`. An omitted field using the default `ink: string = Palette.DMC300`
in a file-scope record in the same file also reads that name. A literal or
calculation in the field has no name.

`sourceName(ref)` returns an optional string. A named scalar initialized by a
literal gives its own name; a simple alias follows the original binding.
A Module parameter follows the supplied argument, or its default only when
the argument is omitted. Passing an anonymous literal or generally computing
a value does not give it a name. Reading a public slot returns its public
name, never the private backing name. An explicitly authored numeric
construction input can be inspected with `Arc#input#radius`; it is not the
computed radius of the geometry. Absent provenance is `none`; an invalid
reference or failed evaluation is still an error.

```text
const Width: number = 10
const Alias: number = Width
const Caption: string = nameOf(Alias) + ": " + (sourceName(Alias) ?? "unnamed")
```

## Scalar arithmetic

**Description:** `abs`, `min`, `max`, and `sqrt` operate on finite numbers and
return numbers. `sqrt` rejects a negative input. Invalid arguments and
non-finite results are evaluation errors; there is no numeric coercion.

**Parameters:** `min` and `max` compare their two values. `sqrt` takes one
value. `abs` returns the non-negative magnitude of its value.

**Example:**

```text
const magnitude: number = abs(-12)
const lower: number = min(magnitude, 20)
const root: number = sqrt(lower)
```

## Rounding and comparison

**Description:** `round`, `floor`, and `ceil` take an optional integer decimal
digit position. With no second argument they operate at the unit position.
`round` uses an away-from-zero midpoint rule, so `round(1.5)` is `2` and
`round(-1.5)` is `-2`. `roundTo(value, step)` rounds to a positive step, using
the same away-from-zero midpoint rule. `isClose(a, b, tolerance)` returns
whether `abs(a - b) <= tolerance`.

**Parameters and errors:** The precision argument must be an integer; `step`
must be positive; and `tolerance` must be non-negative. Finite inputs are
required and non-finite results are evaluation errors.

## Trigonometry

**Description:** `sin`, `cos`, and `tan` take degree inputs. `asin`, `acos`,
and `atan` return degree outputs. `asin` and `acos` accept only `[-1, 1]`.
`tan` reports an evaluation error for an exact odd multiple of `90` degrees.

`atan2(y, x)` returns a normalized degree in `0 <= result < 360`: right is
`0`, up is `90`, left is `180`, and down is `270`. `atan2(0, 0)` returns `0`.
Non-finite inputs are invalid and non-finite results are evaluation errors.

Named-only builtins may use a leading dot to reference an earlier explicitly
supplied nonoptional numeric argument in that call. For example,
`spreadAngle(length: 100, spread: .length * 0.1)` supplies a spread of
10. This does not give `pathDistance` or `tangentAngle` any eligible slots:
those parameters are not numeric. Positional calls do not admit local argument references.

## `spreadAngle`

**Description:** `spreadAngle(length: ..., spread: ...)` returns the central
angle subtended by a chord. `spread` is a chord length, not an arc length. The
result is `2 * asin(spread / (2 * length))` in degrees.

**Parameters:** `length` must be positive and `spread` must satisfy
`0 <= spread <= 2 * length`. The result is in `0..180` degrees; the endpoints
map to `0` and `180`. Arguments are named-only, may be supplied in either
order, and are evaluated using the canonical `length`, then `spread` order.
Invalid or non-finite arguments are evaluation errors.

## Choices and geometry measurements

`string(choiceValue)` is the explicit choice-to-string conversion. It returns
the selected canonical option token exactly as stored by the choice type. A
number, boolean, string, or context-free bare choice literal is not accepted.
Choice types remain nominal by option identity and order; see
[Types](types.md).

The measurement builtins use the geometry interfaces described in
[Types](types.md):

- `distance(first, second)` returns the Euclidean distance between two points
  in millimetres.
- `angle(first, second)` returns the directed point-to-point angle in degrees,
  normalized to `0 <= result < 360`. Identical points return `0`.
- `lineDistance(point, line)` returns the perpendicular distance to the
  infinite extension of a strict line, not the finite segment. A line whose
  length is at most `1e-9` mm is invalid.
- `lineAngle(first, second)` requires two explicit geometry endpoints such as
  `lineAngle(CurveA#end, CurveB#start)`. It returns the directionless
  smaller angle between their endpoint tangents, in the inclusive range
  `0..90` degrees. Line and path geometry are supported. Reversing either
  tangent or swapping the arguments does not change the result. An endpoint
  without a finite, nonzero tangent is invalid.

Each operand keeps its selected prefix and occurrence through immutable aliases,
carry snapshots, indexed geometry collections, and nested Module exports.
Collection selectors read the current typed numeric binding; a conditional
`next` reads only its selected branch from the iteration-start carry snapshot.

## `pathDistance`

`pathDistance(path: Route, point1: B, point2: C)` measures the length along
the selected evaluated route in millimetres. It accepts `path` and compatible
`line` values, and two typed points. Arguments are named-only and may appear in
any order. It measures the route, so a quarter-circle of radius 10 returns
`5 * pi`, rather than its chord length.

Open routes return the same interval length in either point order. Closed
routes return the shorter of the two intervals: a 70 mm interval around a
100 mm perimeter returns 30 mm. Coincident points at a unique station return
zero. Adjacent shared endpoints and the usual closed seam count as one station.

All evaluated line, arc, cubic Bezier, polyline, offset, join and extract results
are supported, including the prefix captured before later transformations.
Point origin does not matter: coordinates from `onLine`, `intersection`, knots,
endpoints, explicit points, Modules or typed collections follow the same rules.
Curve measurements use the existing geometric length precision independently
of Canvas display sampling.

A point outside the path's 0.001 mm station tolerance produces an evaluation
error identifying `point1` or `point2`. A self-crossing or retraced coordinate
with several traversal positions is ambiguous and produces an error; it is
never silently projected or assigned to one branch. Disabled, failed,
non-finite or degenerate inputs also fail explicitly. Choose an on-path point
with a unique position, or repair the referenced geometry.

<!-- dsl-example: compile-success -->
```nui
nui 1
line Route = segment(start: (0, 0), end: (100, 0))
point B = onLine(from: Route, distance: 20)
point C = coordinate(x: 70, y: 0)
const along: number = pathDistance(path: Route, point1: B, point2: C)
point Result = coordinate(x: along, y: 0)
```

`along` is 50 mm. Executable open/closed/Bezier examples and Human verification
steps are in [the pathDistance fixture](../../testing/path-distance/README.md).

## `tangentAngle`

`tangentAngle(path: Edge, point: Notch)` returns the forward tangent angle
of the evaluated Path in Y-up degrees, from 0 inclusive to 360 exclusive.
For a straight segment, this is the direction from its start to its end,
including when the point is an endpoint. Reversing the path reverses the
tangent by 180 degrees at the same location.

The point must match one location on the evaluated path. In addition to a
single straight segment, circular arc, or regular cubic Bézier, the function
supports exact vertices and segment interiors on open straight polylines,
exact endpoints and joins on the supported line/arc and arc/arc pairs, and
axial arc interiors on a line/arc pair. The exact closing seam is supported on
closed straight polylines or closed pairs of arcs. At a supported outer
endpoint the direction is still forward, not always toward the inside.

A smooth, exact join involving a cubic can also be queried where its passage
and tangent direction can be proved. For two cubics or an arc and a
cubic, the matching direction must be horizontal or vertical. An open line
and cubic can also return the cubic's interior tangent if that point can be
certified on the cubic and the line does not give another candidate. The
[language specification](../../nui1/spec.md) gives the full scope. The
function rejects corners, folds, multiple passages and merely nearby points
rather than choosing a direction. At a stationary point of a single open
cubic, the first nonzero higher derivative can establish a direction if the
location and derivative order are exact. Endpoints use the one available
side; an interior fold with opposite directions is rejected. At a shared
endpoint of an open two-segment path, a stationary cubic can likewise supply
its forward one-sided tangent if the two directions match exactly. This
does not extend to other stationary positions on multi-segment paths.

```text
line Edge = segment(start: (0, 0), end: (10, 10))
point Notch = coordinate(x: 5, y: 5)
const direction: number = tangentAngle(path: Edge, point: Notch)
```

## Where calls are valid

Scalar-only builtins can be used in typed declarations, `next` expressions,
conditions, text-template holes, scalar properties, and scalar module
expressions. Geometry measurement builtins can be called directly in typed
declaration initializers, `next` right-hand sides, and module scalar
expressions, and numeric arguments of point, line, path, curve, and arc
constructions. Arithmetic around a call is allowed, including coordinate
components and Bezier intermediate handle values. For example:

<!-- dsl-example: compile-success -->
```nui
nui 1
point Corner = coordinate(x: 0, y: 0)
point B = coordinate(x: 30, y: 40)
point P = between(start: Corner, end: B, distance: distance(Corner, B) / 3 + 5)
```

`P` is `(13, 52/3)` mm. Geometry operands keep their typed reference,
endpoint, transformation-prefix, and Module identities. Their dependencies
are evaluated before the construction, independently of unrelated source
positions. Invalid or unavailable geometry and dependency cycles remain errors.

To use a measurement in a scalar
property, a text hole, or a layout/output numeric field, first assign it to a
typed `number` and reference that binding.

<!-- dsl-example: compile-success -->
```nui
nui 1
const seam: number = 5
const rounded: number = round(seam, 1)
const closeEnough: boolean = isClose(seam, 5, 0.5)
const side: choice(left, right) = @right
const sideText: string = string(side)
const turn: number = atan2(1, 0)
const chordAngle: number = spreadAngle(length: 20, spread: 10)
```

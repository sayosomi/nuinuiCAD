# Declarations

## Label a geometry const with a Layer

A singular `point`, `line`, or `path` const can carry a source Layer reference
between its type and initializer. Arrays and optional types cannot.

<!-- dsl-example: compile-success -->
```nui
nui 1
layer guide
layer finished
const Anchor: point in guide = coordinate(x: 3, y: 4)
line Edge in finished = segment(start: (0, 0), end: Anchor)
```

`Anchor` is still an immutable, non-drawable value. Canvas toggles and SVG/print
filtering use the concrete drawable's own Layer (`finished` for `Edge`), not the
const's Source-only selection. `in default` is also valid.

## Keep Style selectors on a geometry const

A singular `point`, `line`, or `path` const may retain an ordered list of
Styles after its type and before its optional Layer clause. The selectors
resolve just like drawable Style selectors, but are kept only in Source.

<!-- dsl-example: compile-success -->
```nui
nui 1
style Guide {
  width: 2px,
}
style Accent {
  color: accent,
}
layer Ink
const Anchor: point[Guide, Accent] in Ink = coordinate(x: 3, y: 4)
line Edge = segment(start: (0, 0), end: Anchor)
```

The const is not drawn. `Edge` uses its own Style and Layer; it does not
inherit either selection from `Anchor`. Arrays, optional types, and other
const types do not accept a Style list.

## Extract named path intervals

`extract` keeps its source path and creates independent named drawable
intervals. For example:

<!-- dsl-example: compile-success -->
```nui
nui 1
layer draft
layer finished
line L in draft = segment(start: (0, 0), end: (100, 0))
line Guide in draft = segment(start: (40, 0), end: (70, 0))
extract E in finished(
  source: L,
  parts: [
    lower: start..Guide#start,
    upper: Guide#start..end,
  ],
)
move E.upper(from: (0, 0), to: (0, 20))
```

Use `E.lower` and `E.upper` to reference the parts. `E` itself has no
drawable geometry, and the original `L` remains independently visible and
exportable. Use Canvas layer toggles to hide drafting geometry while editing;
choose explicit output layers in SVG/Print separately.

Sources may be straight lines, arcs, cubic Beziers, offsets, polylines,
joined paths, or typed path captures. Boundaries are `start`, `end`, or explicit
point references, including named points and derived endpoints such as
`Guide#start` and `Guide#end`. Bare `start` and `end` still name the extract
source's own endpoints. Referenced points must lie uniquely on the captured source
(within 0.001 mm). Ambiguous repeated coordinates, off-path points, invalid
or non-finite geometry, and zero intervals produce diagnostics.

On an open path, swapping the boundaries reverses the same interval. On a
closed path, each part follows the captured traversal forward, crossing the
seam if necessary. Swapping the points selects the complementary interval;
to reverse the same interval, apply `reverse` to the part. On a closed path,
`start` and `end` name the same seam station, so `start..end` is a zero interval,
not a full loop. Parts are open and keep exact line, arc, and cubic geometry.

The source is captured at the extract declaration's transformation prefix;
later transformations of the original or one part leave the other owners
independent. Changes to original construction parameters reevaluate the parts.
Part names are local to the extract namespace, including inside Modules and
loops. A head may use `[Style]`, `in layer`, `enabled`, and `visible`; each part
may use `[Style]` and `in layer` before `:`. Style properties cascade from
group to head to part. Source Style/visibility/layer are not inherited. Layer
precedence is part, head, then built-in `default`.

One invalid boundary retains a part-specific diagnostic and healthy siblings.
An export checks the selected dependency closure, so an invalid unselected part
does not block an unrelated healthy layer or placement. Layout group placement
uses each part's actual enclosing group; the source can be placed separately.

In Source, write Extract declarations directly or use VS Code's built-in
**Insert Snippet** command with a snippet that you configure in your profile
`nui.json` or workspace `.vscode/*.code-snippets` file; see [VS Code snippets](syntax.md#vs-code-snippets).
Completion, definition, references, F2 rename and independent Reference Pick
slots cover the source and both boundaries, including an unfinished right
boundary. Canvas selection can show an editing-only dashed original-source
helper and existing Bezier handles; these helpers are omitted from output.
Save/reopen preserves the authored text.

## Unassigned geometry references

In an ordinary drawing declaration at file scope or inside a Group, use
`<?>` as the complete value of a named argument that takes one geometry
reference (a point, line, path, or endpoint). For example,
`point Cross = intersection(line1: <?>, line2: <?>)` leaves both arguments
to fill in. Select either marker in Source and use Reference Pick to replace
it with a compatible Canvas reference. You can fill the markers in either
order; each confirmed pick changes only that argument.

A file-scope `text Note = label(text: "Note", anchor: <?>, size: 3)`
can leave its anchor point for Reference Pick. A quoted `<?>` remains
ordinary text. In a file-scope label interpolation such as
`text Note = label(text: "${<?>#length}", anchor: A, size: 3)`,
Reference Pick fills only the receiver, leaving `#length` unchanged.
The receiver must support path length. The anchor and receiver can both
be unassigned, including in an unnamed label. Fill either first; the label
does not appear in the current drawing until both are complete.

A marker can also occupy one item of a named geometry-reference list, as in
`line Edge = polyline(points: [<?>, Corner, <?>])`. In a Bézier construction,
it can occupy the `point` field of a `knot` while its numeric fields remain
ordinary values. Reference Pick from a marker replaces only that item or field,
not the whole list. In a `transformCopy` declaration, a marker can
stand for `startPoint`, `endPoint`, or the value of a named part, not the
part's name. This works in ordinary Groups and in a Module body (also in
Groups inside it) when the current Source proves one direct same-file Example
instance for that Module. The copy's generated parts and their consumers wait
until all marked references have been filled. Other eligible geometry remains in
the editing Canvas; the unfinished copy is not available in formal output.

In a file-scope `extract` declaration, a marker can occupy the common
`source` or one point boundary in a named interval, as in
`extract Border(source: <?>, parts: [Upper: start..<?>, Lower: Cut..end])`.
The source marker holds back every part. Once the source is known, a
missing boundary holds back only its own part and dependents; the other
parts retain their original positions in the list.

In a file containing ordinary root points and straight segments with a single
`extend` stage, `extend <?>(to: <?>)` leaves its target endpoint and destination
point unassigned. Reference Pick at the first marker offers eligible prior
segment endpoints. At the `to` marker it offers independent named points,
including eligible points defined later in the file. Either order works.
The affected segment and dependent geometry are not shown as current until
the stage is complete.

For a single ordinary root `move` or `mirrorMove` stage on straight segments,
a marker may stand in for the target, one target-list item, or either of the
operation's two named point operands. For example, in
`move [Guide, <?>](from: <?>, to: Destination)`, a pick fills only its selected
slot. The other list items keep their order, including repeated targets.

For a single ordinary root `edge [<?>, <?>](index: 0)`, each list item
must be an endpoint of a different eligible segment. After one endpoint is
chosen, the other pick excludes both endpoints of that same segment, not
endpoints of other segments that happen to overlap.

A single `extend` also supports markers inside an ordinary Group. The
segment and destination point must both belong directly to that same
Group. References outside it can still be affected by the operation once
it is complete. A Group in a single ordinary `example` supports the same pick
constraints. The Example remains excluded from formal output.

A direct numeric declaration such as `const Turn: number = angle(<?>, B)`
can leave either point argument unassigned in a file or ordinary Group.
Pick a named point in either order. The unfinished declaration and its
dependent geometry are held back; an independent drawing can still be edited.
At the file root an independent Text label's `${<?>#length}` receiver and
an `angle` point can be picked in either order. Each becomes available when
its own input is complete; output remains unavailable until both are complete.
A direct numeric `pathDistance(path: <?>, point1: A, point2: B)` declaration
also accepts markers in its named path and point arguments. A pick resolves
only that argument; the final pick is rejected if the points cannot be
located on the path. These rules do not apply to nested expressions or to
output. The same direct calls can occupy either the x or the y input of
an ordinary coordinate point (with a literal in its other input). The point
and its dependent geometry wait until all its operands are filled; they
are never drawn at substitute coordinates.

The same marker can be used for required single-geometry arguments in a
Module call resolved in the same file or through a saved import. It also
works in the supported single-geometry and structured slots of a same-file
Module's drawing declaration viewed through a direct Example instance.
Candidate references belong to that defining Module, not a same-named
drawing elsewhere in the Example. From that Module you can also pick a
public geometry export of a saved imported Module invoked directly in its
body, such as `In.Out`. This does not expose private geometry of the imported
Module or instances from another outer placement.

In a file without imports, a single ordinary root segment's point marker can
coexist with either an independent file-scope `angle` operand marker or an
independent root `edge` endpoint marker. Either owner can be completed first.
Only its proved dependents are released; the other marker stays unfilled.
Cross-dependent operations are not admitted by this composition.

A marker means the drawing is incomplete, not that the argument has a default.
While editing, the Canvas shows only geometry proved independent of the
unfilled references. An affected Module export is unavailable during editing;
other proved exports keep their authored slots. The incomplete drawing is not silently exported as
partial output. The marker is neither a numeric value nor a substitute for a whole list.

## Typed values

Typed scalar declarations use an explicit type annotation and initializer:

- `const name: type = expression` creates a read-only scalar, geometry value, nominal record value, or one-dimensional `T[]` collection.
- `const name: point|line|path = reference` creates a read-only, non-drawable
  geometry value. The initializer may be an existing geometry reference or, in
  the implemented pure-value subset, `coordinate(x: ..., y: ...)` for `point`,
  `polar(from: ..., angle: ..., distance: ...)` for `point`,
  `between(start: ..., end: ..., distance: ...)` or `between(start: ..., end: ..., ratio: ...)` for `point`,
  `onLine(from: ..., distance: ...)` or `onLine(from: ..., ratio: ...)` for `point`,
  `intersection(line1: ..., line2: ..., index: ..., extensions: ...)` for `point`,
  `tangentOffset(line: ..., base: ..., angle: ..., curveSide: ..., distance: ...)` for `point`,
  `segment(start: ..., end: ...)` for `line` or `path`, `polar(start: ...,
  angle: ..., length: ...)` for `line` or `path`, and
  `commonTangent(first: ..., second: ..., kind: ..., side: ...)` for `line`
  or `path`, and direct
  `arc(center: ..., radius: ..., start: ..., end: ..., direction: ...)` for
  `path`. `bezierExtremePoint(source: ..., segmentIndex: ..., direction: ...)`
  and `bezierBulgePoint(source: ..., segmentIndex: ...)` are also pure `point`
  initializers. Their source must evaluate to Bezier geometry, including a pure
  `bezier(...)` path value; `segmentIndex` defaults to `0`, extreme direction
  uses normalized degree semantics, and coincident bulge endpoints fail through
  the occurrence-owned geometry-value diagnostic channel. `direction` defaults
  to `@counterclockwise` only for direct `arc`.
  `commonTangent` requires both inputs and both choices: `kind` is `@external`
  or `@internal`, and `side` is `@left` or `@right`. Its inputs must evaluate to
  arcs at runtime, including direct or through pure arc values; failures are
  reported through the occurrence-owned geometry-value diagnostic channel.
  `tangentOffset` angle mode uses a line-like source and defaults `angle` to
  `0` when both modes are omitted. Its `curveSide` mode accepts `@convex` or
  `@concave` for evaluated Bezier curves and nonempty all-cubic Bezier
  `joinedPath` values, including single- and multi-segment `extract` results.
  Empty or mixed paths and `offsetLine` remain unsupported, even when an offset
  contains Bezier data. The base must be on the curve within `0.001 mm`, and
  distance must be nonnegative. Zero distance still validates tangent,
  curvature, and unambiguous joins. Concave points toward the curvature center,
  convex away, independently of extraction or reversed traversal; failures
  remain occurrence-owned.
All declarations are immutable. An immutable declaration may use one postfix optional type suffix. `T?` is a
value of `T` or `none`; `T` is assignable to `T?`, but optional values are not
implicitly unwrapped. `none` requires the declaration's expected optional type:

<!-- dsl-example: syntax-fragment -->
```nui
const note: string? = none
const maybeWidth: number? = 10
```

`T?[]` means optional collection members and `T[]?` means an optional whole
collection. `T??` is rejected, and `none` is reserved from `choice(...)`
options. Module parameters use the same postfix form, such as
`height: number?`; the retired `height?: number` spelling is rejected.

Geometry declarations have their own category-and-construction form and are
described in [Constructions](constructions.md). Records are also `const`-only;
see [Records](records.md). A declaration is visible only after its source
position and only within its lexical scope. Names cannot be used to reorder
evaluation.

`line` aliases can be used where `path` is expected, but a `path` alias cannot
be used where `line` is required.

Collection declarations require an explicit element type and use `const`:
`number[]`, `string[]`, `boolean[]`, `choice(...)[]`, `point[]`, `line[]`,
`path[]`, and arrays of already-valid nominal record values are supported.
Array literals preserve order and duplicates; `[]` uses the declared element
type, and a whole-value `reference` keeps its resolved collection identity.
Nested arrays such as `T[][]` are rejected.

Pure geometry constructions are source values, not drawable declarations. They
do not create an element or drawable identity. `through` is an implemented pure
`path` initializer taking `point1`, `point2`, and `point3`, with optional
`start` and `end` angles defaulting to 0 and 90 degrees and using a
counterclockwise sweep. Duplicate or collinear points fail at runtime through
the occurrence-owned geometry-value diagnostic channel. Direct arc values
continue to expose the common path geometry surface and preserve their
evaluated center, endpoints, radius, directed sweep, and length without a
drawable identity. Pure `bezier(...)` is also a `path` initializer with the
drawable constructor's `start`, `end`, endpoint handle, and optional
intermediate-point arguments. It produces identity-free cubic segments and
remains consumable by existing path-compatible readers. `polyline(...)` is an
implemented pure `path` initializer using the drawable `points` and `closed`
arguments; it preserves authored order and requires at least two open points
or three closed points. Point `offset(...)` is an implemented pure `point`
initializer, and path `offset(...)` is an implemented pure `path` initializer;
both reuse the corresponding drawable offset geometry and preserve the same
defaults and validation. Runtime failures remain owned by the value occurrence
and do not create a drawable identity. `corner` and other deferred
constructions remain unsupported as pure value initializers.
`join(paths: ..., closed: ...)` is also an implemented pure `path` initializer.
Its `paths` argument is `path[]` (with the existing `line[]` to `path[]`
covariance), and it preserves authored order, duplicates, exact source
primitives, and degenerate segments. It first attempts to keep the first path
in authored orientation. Each later path uses its authored start when that
matches the current chain end, or its computed view is reversed when its
authored end matches. If continuity or closure validation fails with at least
two paths, it retries once with the first path reversed and keeps the same
start-first rule for later paths. The first successful attempt wins, preserving
authored-first priority when both work. If both attempts fail, the authored
attempt's continuity or closure error is reported. Dependency, invalid-input,
and unsupported-geometry failures do not trigger a retry. `closed: true`
validates the final-to-first connection without adding a segment. The same
construction creates a drawable `joinedPath` element in a `line` declaration,
with actionable errors for empty lists and discontinuity.

Point `polar(...)` is an identity-free pure point initializer with the same
degree-angle and `distance` semantics and defaults (`angle: 0`, `distance: 0`)
as drawable point `polar`. Line `polar(...)` is an identity-free pure strict
line initializer with the same semantics and defaults (`angle: 0`,
`length: 100`) as drawable line `polar`; its `line` result is also assignable to
`path`. Neither pure form creates a drawable element or identity.

Point `between(...)` and `onLine(...)` are also identity-free pure point
initializers. Each requires exactly one of `distance` or `ratio`; omitting both
or supplying both is invalid. `between` measures distance from `start` toward
`end`, while `onLine` measures from the referenced `start` or `end` endpoint
using the complete line/path geometry. Pure forms do not create a drawable
element, computed drawable entry, or synthetic identity.

Pure `intersection(...)` accepts line-like `line` or `path` inputs and uses
`index: 0` and `extensions: false` when omitted. It returns an identity-free
point; same-source, parallel, unavailable, and out-of-range inputs remain
occurrence-owned geometry-value runtime errors.

Loop-local immutable accumulation uses statement-for `carry` and `next`; see
[Control flow](control-flow.md). A `next` expression is value-producing and
does not introduce a mutable binding or a source-ordered version history.

### Scalar, choice, geometry, and record value-if

Scalar, choice, geometry, and nominal-record declarations may use a
value-producing conditional with a required `else` branch:

<!-- dsl-example: syntax-fragment -->
```nui
const amount: number = if (flag) { 10 } else { 20 }
const side: choice(left, right) =
  if (flag) {
    @left
  } else {
    @right
  }
const selectedPoint: point = if (flag) { origin } else { coordinate(x: 0, y: 0) }
const selectedPair: Pair = if (flag) { Pair(x: 10, label: "left") } else { fallback }
```

The condition must be boolean. Both branches are parsed, resolved, and
typechecked against the declaration's scalar, choice, geometry interface, or
exact nominal record type; `@option` values are resolved using that exact
declared choice type. Record branches must each be a constructor, whole-record
reference, or supported indexed record-collection member of the same nominal
type. At runtime the condition is evaluated first and only the selected branch
is evaluated. Geometry branches may be existing references or implemented
pure geometry constructions. Collection-valued `if` and exhaustive `match` are
supported. An omitted `else` is legal only when the expected declaration type
is optional and contributes ordinary `none`.

### Exhaustive value-match

Scalar, choice, geometry, and nominal-record declarations may also select a
value with an exhaustive
`match` over a concrete `choice(...)` or optional expression:

<!-- dsl-example: syntax-fragment -->
```nui
const amount: number = match size { @small => 5 @large => 10 }
const side: choice(left, right) =
  match size {
    @small => @left
    @large => @right
  }
const selectedPath: path = match side {
  @left => edge
  @right => segment(start: origin, end: (10, 0))
}
const selectedPair: Pair = match side {
  @left => Pair(x: 10, label: "left")
  @right => fallback
}
```

For a concrete `choice(...)` scrutinee, each declared option
must appear exactly once as an `@option` case label: impossible labels, duplicate
labels, and missing labels are deterministic diagnostics. There is no wildcard
or default arm. Every arm result is parsed and typechecked; results may be
`number`, `string`, `boolean`, or `choice(...)` and must share the declaration's
exact type. Choice result literals use `@option` and the declaration's exact
choice type.
At runtime the scrutinee is evaluated first and only the matching arm is
evaluated. Geometry arms must share the declaration's `point`, `line`, or
`path` interface and may contain existing references or implemented pure
constructions. Record arms must share the declared record definition's exact
nominal identity and may use constructors, whole-record references, or
supported indexed record-collection members. Collection match values are
supported recursively. An optional scrutinee instead uses exactly one `none`
arm and one `some <binder>` arm; the binder is branch-local and has the
underlying non-optional type.

### Collection value-if and value-match

An `if` or exhaustive choice/optional `match` may produce a one-dimensional collection
when every branch or arm has the same declared collection type:

<!-- dsl-example: syntax-fragment -->
```nui
const widths: number[] = if (wide) { [20, 30] } else { [10] }
const sideMarks: choice(left, right)[] = match side {
  @left => [@left]
  @right => [@right, @right]
}
```

The selected branch or arm determines `.length` and indexed members. A
conditional collection may feed existing point, line, or path consumers when
its element type is assignable to the required geometry interface. Nominal
record collections preserve their declared record identity and indexed field
consumption. Collection control flow is lazy: the unselected branch or arm is
not evaluated. Nested arrays remain outside the current language surface.

### Collection value-for

An immutable one-dimensional scalar, choice, geometry, or nominal-record
collection can be produced by mapping an existing whole-value collection:

<!-- dsl-example: syntax-fragment -->
```nui
const doubled: number[] =
  for x in values {
    x * 2
  }

const sides: choice(left, right)[] =
  for value in choices {
    @left
  }

const points: point[] = for item in origins { item }
const paths: path[] = for edge in edges { edge }

record Pair(
  x: number,
  label: string,
)
const first: Pair = Pair(x: 1, label: "one")
const pairs: Pair[] = [first]
const shifted: Pair[] = for item in pairs {
  Pair(x: item.x + 10, label: item.label)
}
```

The source must be a collection already declared and visible at this source
position. Scalar and nominal-record collection fields, such as `packet.xs`,
may be used directly as the source. The immutable binder has the source element's exact scalar, choice,
geometry, or nominal-record type and is visible only in the body. The body is
checked against the declared result element type, so scalar kinds may change,
geometry interfaces must be assignable, bare choice literals use the declared
result choice identity and order, and record source/result types must retain
exact nominal identity. Mapping emits one member per source member in authored
order, preserves duplicates, and maps an empty source to an empty result. It is
lazy: `.length` reports source cardinality without evaluating the body, and
indexing evaluates only the requested member or record field.

Whole-value aliases, Module locals, exports, parameters, and per-instance
namespace rules retain the collection identity. This implemented surface does
not support nested arrays, filtering, folding, scanning, or mutable
accumulation. Geometry mapping supports `point[]`,
`line[]`, and `path[]`, including the existing `line[] -> path[]`
assignability; a `path` result is not assignable to `line`.

## Numeric editor metadata

Place the settings immediately after the number, or after its unit in a
Style value: `5(step: 0.5, min: 0, max: 20)`, `1.5px(step: 0.1)`. Each
literal owns its own settings; a type, parameter, or another literal does
not inherit them. Include at least one setting. `step` must be positive
and finite (default 1); `min` and `max` must be finite and ordered. Keys
may appear in any order but may not repeat. These options affect Source
Step only and never round, clamp, or convert runtime values. With no
settings, the ordinary editor step applies.

## Examples

<!-- dsl-example: compile-success -->
```nui
nui 1
const allowance: number = 5
const width: number = 5(step: 0.5, min: 0, max: 20)
const showDetail: boolean = true
const side: choice(left, right) = @right
```


## Set a Layer's Canvas visibility

<!-- dsl-example: compile-success -->
```nui
nui 1
const showGuide: boolean = false
layer Guide(visible: showGuide)
layer default(visible: true)
line Edge in Guide = segment(start: (0, 0), end: (20, 0))
```

A Layer is visible by default. Use a Boolean literal or a resolved Boolean
reference to set its visibility. Only the document root can configure the
built-in `default` Layer. This setting changes the Canvas, not formal output.
When a Canvas control edits a shared Boolean, all its Source consumers update.

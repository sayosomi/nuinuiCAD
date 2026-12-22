# nuinuiCAD DSL Reference

This is the stable, language-neutral landing page for the implemented `nui 1`
DSL. Read the [English DSL Reference](dsl/en/index.md) for the complete
user-facing reference, organized by language concept.

[`docs/nui1/spec.md`](nui1/spec.md) is the normative `nui 1` language contract.
The `.nui` source document is canonical. The English pages describe the
behavior implemented by nuinuiCAD. Repository implementation is authoritative
for actual implementation details.

Lengths and coordinates use millimetres with Y-up drafting coordinates.
Legal declarations are resolved by lexical scope and evaluated through the
compiler's dependency graph. Unrelated source positions do not impose
evaluation order; unavailable or invalid dependencies and dependency cycles
are reported rather than repaired. Same-owner transformation recipe order
remains authored order. Geometry value references select the preceding recipe
prefix at their source use; typed geometry consts retain that capture through
aliases, arrays and Modules. Public transformation stages are not supported.
Ordinary references use bare names. Use `::` for lexical namespaces,
`.` for public Module exports, named generated parts, record fields and
collection members, and `#` for geometry attributes. For example,
`Pattern::Sleeve.edge#length` selects the length of the public edge of a
Module instance inside a Group. Optional member and geometry reads use
`?.` and `?#` respectively. Generated drawable occurrences use an explicit
zero-based suffix such as `Mark[1]` or `Mark[i]`.
Within a range body, `line Copy = from(source: Mark)` can read a line
already evaluated in that same iteration, directly or through a typed line
alias. `Mark[0]` still explicitly selects the first occurrence.
The suffix is an occurrence expression after the resolved source reference, not
part of a qualified path; bare `Mark` is not allowed to silently choose
occurrence zero when multiple loop occurrences are available. In `extract`
intervals, use `Guide#start` or `Guide#end` to use another drawable’s endpoint
as a point boundary. Bare `start` and `end` refer to the extracted source.
Choice values use
`@option`; their names remain unprefixed in `choice(...)` declarations.

A direct record constructor in the file or a single static Group can read a
public Module string const: `const Colors: ColorSet = ColorSet(ink: Palette.Tone)`.
Here `ink` is a required `string` field and `Tone` must be a
public non-optional `string` const of the preceding instance, including a
Module from a current saved import. Fixed-color reads have the additional
restrictions in the Style section.

A Module parameter such as `face: instance faceLib::Face` reads public
geometry from an existing instance of that exact definition; see
[Modules](dsl/en/modules.md#arguments-and-exports).

Use a top-level `example { ... }` block to keep trial geometry and Module
instances in the same Source file. Open the file in the usual Canvas. Put an
import directly inside the example if only the preview needs it. Other files
importing this file, Output Preview, SVG, and PDF skip those example-only imports
and use declarations outside the example.
Directly authored example helpers default to the muted theme color. An
optional header, such as `example [Guide] { ... }`, applies Styles to those
helpers without restyling the Module instances.

## Stepping numeric values in VS Code Source

The Source value-step commands keep the existing custom step and bounds for
supported, explicitly annotated values. Plain numeric literals without authored
step metadata use VS Code’s standard in-place increment or decrement. A value
at its custom bound does not fall back to the standard command. The commands
resolve the selected value only when invoked.

## Print Layout

`place.mirror` accepts bare `false` (the default, ordinary side only), `true`
(mirrored side only), or `both` (ordinary side followed by mirrored side).
With `both`, labels appear only on the ordinary side; other drawables appear on
both sides. See the [Print and SVG reference](dsl/en/output.md) for the full
placement and output behavior.

`svg` と `print` の `layers: [all color]` は、レイアウトに配置した範囲から、
実効レイヤーの Source 名が `color` と完全に一致する図形を選びます。
入れ子の Group や保存済み import の Module の非公開レイヤーにも使えます。
`layers: [color]` は従来どおり、解決された1つのレイヤーだけを選びます。
同じ配置内で複数の指定が同じ図形を選んでも、重複して出力しません。
Canvas のレイヤー表示は正式出力に影響しません。

By default, a label's `anchor` identifies the top-left of its logical text block.
For example, `label(text: "DMC300", anchor: Guide, size: 5, anchorPosition: @topRight)`
places its top-right at `Guide`. The alternatives are `@topLeft`, `@bottomLeft`,
`@topRight`, `@bottomRight`, `@topCenter`, and `@bottomCenter`. They position
the whole block, without changing line alignment. Rotation keeps the chosen
point fixed in Y-up coordinates. Canvas, Output Preview, SVG, and PDF use the same eligible installed fixed-cell
font and shaped cluster advances within one host environment; selection bounds
remain logical. Missing fonts or unsupported clusters are reported. Placement
transforms the baseline and text once. SVG retains editable text with the
explicit local family. PDF embeds only the licensed used-glyph subset and
retains Unicode text, including composed/decomposed cluster spellings.
No font is bundled with the application.
See the normative [nui1 text label layout contract](nui1/spec.md#text-label-layout).

## Layer declarations

A Module can expose a named Layer with `export { layer seam: layer Seam }`.
For the same name, `export { layer Seam }` is equivalent to
`export { layer Seam: layer Seam }`. Ordinary exports can use the same
shorthand: `export { side }` means `export { side: side }`.
A point in a static Group inside a Module's direct `if` then branch can
be exposed as an optional public slot:
`export { annotation?: colored::Label }`. It is a `point?`, present only
for selected branches; `face.annotation?#x ?? 99` reads it safely.
It creates no extra drawable, and an invalid selected point remains an
error. See [Module exports](dsl/en/modules.md#arguments-and-exports).
A const can be declared once in the Module export table, for example
`export { const Ink: string = "#D0FBB2" }`. It is also an ordinary
const inside that Module.
Use `Pieces::A.seam` in a `print` or `svg` `layers` list to select
that Layer on instance `A` only. It does not select another instance or
an outer Layer with the same name. The slot is not an ordinary value or
drawable export.

`layer NAME` declares a source layer at the document root or inside a
`group`, Module, or `example` body. It has no block. Drawables may select one layer
with `in NAME` after an optional `[Style]` selector and before `=`. A group may
select an inherited layer in its header after an optional `[Style]` selector.
A Module instance may select a caller-side Layer after its optional gates and
before `=`:

<!-- dsl-example: compile-success -->
```nui
nui 1
layer seam_layer
layer outline_layer

group Notch in seam_layer {
  line center = segment(start: (0, 0), end: (0, 8))
  line side in outline_layer = segment(start: (0, 8), end: (5, 0))

  group Inner {
    line helper = segment(start: (0, 0), end: (5, 0))
  }
}

module Sleeve() {
  line center = segment(start: (0, 0), end: (0, 8))
  line side = segment(start: (0, 8), end: (5, 0))
  export { center, side }
}
instance SleevePiece(enabled: true, visible: true) in outline_layer = Sleeve()
```

The Group's `center` and `helper` inherit `seam_layer`; its `side` keeps
`outline_layer`. `SleevePiece` assigns its concrete Module-body drawables to
`outline_layer` without caller-side `from(...)` declarations. Nested groups
inherit the nearest explicitly assigned ancestor Group. Effective membership
uses this precedence: a drawable's own explicit `in NAME` (including
`in default`), the nearest explicitly assigned Module instance, the nearest
explicitly assigned ancestor Group, then built-in `default`. An instance
assignment overrides even a more deeply nested Group assignment. An
unannotated root drawable belongs to `default`. `extract` keeps its existing
precedence: explicit part layer, then explicit extract-head layer, then
instance ancestry, then Group ancestry. An unannotated Group or Module instance
forwards the nearest applicable assignment. Existing Group and instance gates
and Styles continue to work with the `in` clause.

Style and layer membership are independent. `in default` is valid; the built-in
Layer cannot be declared as bare `layer default`. At document root,
`layer default(visible: false)` is a visibility setting, not a declaration. Layer names resolve to declaration
identities in their Layer namespace, including forward declarations. Module
bodies do not capture outer layer declarations. An instance's `in NAME` is
resolved in the caller's Layer namespace and changes descendant
presentation membership only. An explicitly assigned Module-body drawable
retains its definition-local Layer identity, even when the caller has a
different Layer with the same name. Repeated instances retain separate runtime
drawable and geometry identities. A singular `point`, `line`, or `path` const
may carry a Source-only `in NAME` clause after its type. This does not make the
const drawable or assign it runtime Layer membership. A drawable using
the value has its own membership. An exported drawable remains a drawable
and can be referenced through the instance.
A singular geometry const can also retain a Source-only Style list between
its type and optional Layer: `const Anchor: point[Guide, Accent] in Ink = ...`.
Its ordered selectors resolve in the ordinary Style namespace. They neither
paint the const nor affect its consumers, evaluation, Canvas, or output.
Array, optional, and non-geometry const types do not accept this list.
Layer membership does not change geometry evaluation or Module argument binding.
`layer NAME(visible: false)` or a resolved Boolean reference controls only its
Canvas visibility default. Canvas toggles affect display in the current panel
only; they do not modify Source, shared Booleans, or Module arguments. To change
the default, edit the declaration in Source. Print and SVG use resolved
Layer identities independently of this display setting. A qualified output selector such
as `Detail::Outline` traverses an ordinary Group and selects its Layer.

The parser spelling is generated from the parser keyword table:

<!-- dsl-ref:generated:start layer-statement -->
<!-- This region is generated from packages/nui-language/src/dsl/dslStatementKeywords.ts. -->
| Parser spelling | Reference identity |
| --- | --- |
<!-- dsl-ref:statement:layer -->
| `layer` | `dsl-ref:statement:layer` |
<!-- dsl-ref:generated:end layer-statement -->

Numeric geometry properties use canonical English source keys and are
target-aware. Points expose x/y; lines, paths, and polylines expose length,
endpoint directions (startAngleDeg and endAngleDeg), and endpoint coordinates;
arcs add radius, signed sweep, radial endpoint angles, and center coordinates;
Beziers add endpoint handle lengths and, for each statically
proven authored intermediate point in current traversal order, x/y plus
incoming/outgoing handle angles and lengths. Intermediate handle values come
from the current evaluated cubic controls; angles are Y-up degrees, lengths
are millimetres, and both angles are unavailable when both handles are zero.
Images expose their origin, dimensions, scale, angle, and pixel/DPI
metadata; text exposes its anchor and font size. Label/text size must be finite
and strictly greater than zero; zero or negative size produces an evaluation
error and no computed Text geometry. startAngleDeg/endAngleDeg
mean endpoint-to-path-interior directions, including for Beziers. The removed
`startHandleAngleDeg` and `endHandleAngleDeg` are not aliases; the old end
handle angle normally differs from `endAngleDeg` by 180 degrees. Construction
arguments are unchanged. In contrast, startRadiusAngleDeg/
endRadiusAngleDeg mean center-to-endpoint directions. startTangentAngleDeg,
endTangentAngleDeg, params.*, and Japanese presentation labels are not authored
nui1 property aliases. See the canonical numeric geometry-property contract in
[nui1/spec.md](nui1/spec.md#canonical-numeric-geometry-properties) for fixed
construction and Module interface rules.

Ordinary declarations, Styles, and Layers may share a name without shadowing
one another. For example, the first `Outline` below names the line, the selector
names the Style, and `in Outline` selects the Layer. The later geometry reference
names the line again.

<!-- dsl-example: compile-success -->
```nui
nui 1
style Outline {
  color: foreground,
}
layer Outline
line Outline[Outline] in Outline = segment(start: (0, 0), end: (30, 0))
line Copy = segment(start: Outline#start, end: (0, -10))
```

## Explicit Module-body geometry references

Inside a Module, `module::Name` selects the ordinary drawable declared
directly in that defining Module. For a point, use
`instance top = Small(base: module::top)` inside a Group to avoid selecting
the same-name instance. To publish it, write `export { top: module::top }`;
outside the Module the reference is still `face.top`. The bare name and
the file-root notation `::top` keep their existing meanings. A compatible
intersection argument can read a body Bézier as `module::head_dart_lower`;
an argument that requires a strict line still rejects that curve. Use this
qualifier for lines and paths in the Module body or static Groups, not in
conditionals or loops. Existing point behavior is unchanged. See the
[Module example](dsl/en/modules.md#definition-and-instance).

The exact lowercase name `module` is reserved. Rename an old declaration
of that name and its uses; it is not migrated automatically.

## Read a geometry reference without drawing a copy

Use `const Origin: point = from(source: Edge#start)` or
`const Guide: path = from(source: Edge)` when later geometry should read the
referenced point or path without adding another drawable to Canvas or export.
The reference reads the source at its own position in the transformation
sequence. The singular `const` syntax accepts only `source`; use a drawable
`point` or `path` declaration if you need a separate selectable copy.

## Source formatting

The VS Code extension provides the standard **Format Document** and **Format
Selection** operations for `.nui` files. The formatter follows the editor's
indentation settings, preserves source tokens and declaration order, and uses
the canonical multiline form for safe multi-argument calls. Save-time formatting
follows VS Code's `editor.formatOnSave` setting. See the [English syntax
reference](dsl/en/syntax.md#source-order-and-formatting) for details.

## Drawing styles

Styles cascade property by property from ancestor Groups and instances to drawables.
Declare them at the root, in a Group, or in a Module. A bare selector resolves
to the nearest Style declaration without crossing a Module boundary; a Group header
uses its parent scope. A named call can use `instance Use[Guide] = Shape()`;
that selector resolves in the caller and supplies presentation to descendants.
Use the same Style selector list for named or anonymous drawables and groups.
Applying a Style to an anonymous declaration does not give it a reference name.
Write one property per line. The last property before the Style's closing brace
may omit its comma, even with blank lines or comments before the brace.
Other properties still require a comma.
Drawing Profiles and legacy Style override blocks are removed from nui1.
An inline `width` accepts a finite non-negative decimal pixel value with the required
`px` suffix. `0px` (also `0.0px`) suppresses ordinary strokes while preserving
the geometry; fill remains independent for eligible closed paths. Omitted width
uses the default `1px`, and a later positive width overrides zero normally.
`fill` accepts `foreground`, `muted`,
`accent`, `info`, `warning`, `error`, a fixed `#RRGGBB`, or `none`; `none`
clears an inherited/effective fill. `fillOpacity` accepts a finite number from
`0` through `1` and is never clamped. Omitted properties contribute no value.
`background` accepts the same paint values as `fill` but applies only to text.
It draws a single padded rectangle behind the whole label, including multiple
lines. The default is none; `background: none` cancels an inherited background.

For contrast-aware labels, use `background: autoContrast("#F2D8BE"),`
or pass a supported string reference such as `Colors.accent`. A backdrop is
drawn only when contrast falls below 4.5:1. Canvas compares against the theme
background; Output Preview, SVG and PDF compare against white. A non-color
string warns and paints the destination's backdrop instead. Use `color`
separately to set the text color.

Share a fixed color using a direct `string` const, or share width and opacity
using direct `number` consts, with no suffix on the const reference.
For `color`, `fill`, and `background`, an instance's public fixed-color const can also be
used as `Palette.EarGreen`. See [Style consts](dsl/en/modifiers.md#share-values-with-consts).
Inside a Module, `fill: tint` also accepts a `tint: string? = none`
parameter or a local `const tint: string?` with a computed value. Each
instance uses its own result: a `#RRGGBB` string paints the path and
`none` clears inherited fill while preserving the outline. Invalid colors
are errors. Other Style properties do not accept this optional form.

Those same paint properties and supplied Module color arguments can read a
fixed-color record field. For example:

<!-- dsl-example: compile-success -->
```nui
nui 1
record ColorSet(ink: string)
const Colors: ColorSet = ColorSet(ink: "#315275")
style LabelInk {
  color: Colors.ink,
}
text Caption[LabelInk] = label(anchor: (0, 0), text: "${Colors.ink}")
```

Declare the record value and use it directly in a Style at file scope or in
a single static Group. A Module call can pass the same visible field to a
Style color parameter from any depth of static Groups under the file. The
required `string` field can use an explicit value or a default from a record
defined at file scope in the same file. For example, use
`record ColorSet(ink: string = Palette.Tone)` and then `ColorSet()` after
declaring the file-scope palette instance. The selected value must be a fixed
hex literal or a public palette const such as `Palette.Tone` from a current
saved import. An explicit value overrides the default; defaults resolve at
the definition and overrides at the call. Expressions and optional or copied
values are not fixed colors. Width and opacity keep their
existing rules.

<!-- dsl-example: compile-success -->
```nui
nui 1
style PatternFill {
  color: foreground,
  fill: accent,
  fillOpacity: 0.25,
}
```

Fill is drawn underneath the stroke of eligible, semantically closed paths
in the construction Canvas, Output Preview, SVG, and print/PDF output. Open
and self-intersecting paths remain unfilled. The Canvas Display ribbon can
hide fills per Canvas without altering Source or output. Normal Canvas
selection can hit the visible filled interior; Reference Pick and measurement
keep their existing target rules.

Immutable single-geometry values use `const name: point|line|path = ...`.
The initializer may be an existing geometry reference or an implemented pure
geometry construction: `coordinate(...)` produces a non-drawable `point`,
`segment(...)` produces a non-drawable `line` and may initialize `path` through
the existing directional `line -> path` assignability rule, and direct
`arc(...)` produces a non-drawable `path`, and `through(...)` produces an
identity-free `arcLine` path value from three point inputs. `through` defaults
`start` and `end` to 0 and 90 degrees and fails duplicate or collinear points
through the occurrence-owned geometry-value diagnostic channel. These remain
source-level immutable geometry values, not drawable elements. Pure `bezier(...)`
also produces an identity-free `bezierCurve` path value using the drawable
constructor's endpoint handles and optional ordered `intermediates` array; its runtime
controls and length are available to existing path-compatible consumers. Pure
`bezierExtremePoint(source: ..., segmentIndex: ..., direction: ...)` and
`bezierBulgePoint(source: ..., segmentIndex: ...)` produce identity-free
`point` values. Their source must evaluate to Bezier geometry, including a pure
Bezier path value; the optional segment index defaults to `0`, extreme direction
uses the existing normalized degree semantics, and a bulge with coincident
segment endpoints fails through the occurrence-owned geometry-value channel.
Pure `intersection(line1: ..., line2: ..., index: ..., extensions: ...)` also
produces an identity-free `point` from line-like geometry. `index` defaults to
`0` and `extensions` to `false`; parallel, unavailable, same-source, and
out-of-range cases fail through the occurrence-owned geometry-value channel.
Pure `commonTangent(first: ..., second: ..., kind: ..., side: ...)` produces a
strict identity-free `line` (also assignable to `path`). Both inputs are
line/path-compatible at the language boundary but must evaluate to arc geometry;
`kind` is `@external` or `@internal` and `side` is `@left` or `@right`. The same
construction accepts drawable arcs and pure direct/through arc values, including
Module and instance flows. Invalid or unavailable tangent solutions fail through
the occurrence-owned geometry-value channel.
Pure `tangentOffset(line: ..., base: ..., angle: ..., curveSide: ..., distance: ...)`
also produces an identity-free `point`. Angle mode accepts line-like geometry
and defaults `angle` to `0` when both modes are omitted; `curveSide` accepts
`@convex` or `@concave` for evaluated Bezier curves and nonempty `joinedPath`
values containing only cubic Bezier segments, including single- and multi-segment
`extract` results and pure values. Mixed or empty paths and `offsetLine`
results remain unsupported, even if an offset contains Bezier data. Negative
distance moves to the opposite physical side, and the base must be on the
curve within `0.001 mm`;
zero distance still validates the tangent, curvature, and unambiguous join.
Concave points toward the curvature center, convex away; extraction and reversed
traversal preserve the physical side.
Failures are occurrence-owned and do not create a drawable identity.
`polyline(...)` also produces an identity-free `polyline` path value using the
drawable constructor's ordered `points` and optional `closed` arguments; open
values require at least two points and closed values at least three. Pure
`join(paths: ..., closed: ...)` produces an identity-free joined `path` value
or a drawable `joinedPath` line element. `paths` accepts a `path[]` value (and
the existing directional `line[]` to `path[]` covariance); authored order and
duplicates are preserved. Each later path must meet the current chain end at
its authored start, or its computed view is reversed when its authored end
matches. The evaluator first tries the first path in authored orientation. If
continuity or closure validation fails and at least two paths were supplied, it
retries once with the first path reversed; later paths keep the same
start-first orientation rule. The first successful candidate wins, preserving
authored-first priority when both work. If both fail, the authored attempt's
continuity or closure error is reported. Dependency, invalid-input, and
unsupported-geometry failures do not trigger a retry. `closed: true` validates
the final-to-first connection without adding a closing segment. Discontinuities
and empty path lists are errors. The joined result preserves source primitives
and exposes the common path length, endpoint, and tangent measurements. Pure
`offset(from: ..., dx: ..., dy: ...)` produces an identity-free `point` using
the drawable point offset semantics, and
`offset(sources: ..., distance: ..., side: ..., closed: ..., suppressTrimWarnings: ...)`
produces an identity-free `path` using the drawable line offset geometry and
validation. Both forms remain consumable by existing geometry readers; runtime
failures are owned by the value occurrence and do not create a drawable
identity.

<!-- dsl-example: syntax-fragment -->
```nui
transformCopy Copied(
  startPoint: (0, 0),
  endPoint: (100, 50),
  angleDeg: 90,
  parts: [shoulder: Shoulder, apex: Apex],
)
```

`Copied.shoulder` is a path and `Copied.apex` is a point. Both are independently
drawable. Use the point directly, for example as a segment endpoint. A list
containing only points is also valid. Each path source keeps its direction, primitives and closedness. The common transform
translates, optionally reflects about the destination vertical, scales, and
then rotates. Omit `endPoint` to transform about `startPoint` without a
translation. Scale defaults to `1` and must be positive. The angle defaults
to `0` and `mirrorX` defaults to `false`. Use named parts for all copies.

`mirrorCopy(axis1: ..., axis2: ..., baseLines: ...)` is a drawable declaration
that owns a live, display-only symmetric preview. Each input line-like source
is reflected independently, preserving segment order, orientation, Bezier
controls, arc radius, and signed sweep. Its stroke and fill come from the
individual source; only paint explicitly set by a Style on the mirror
declaration overrides the source. A path value without a source element uses
the owner's effective Style. Canvas shows stroke only; closed eligible
contours also fill in Output Preview, SVG, and PDF. With Geometry Names
enabled, one
display-only label shows the declaration name at the first visible nonempty
reflected group. The source list accepts individual line-like references and
named `path[]` values. In this argument only, an ordinary Group reference such
as `[Group]` recursively selects line-like descendants. A list can mix groups,
lines and named path arrays in order; a Group is not itself a path array.
Write `Group`, not `@Group`. The evaluated live
reflection appears in Output Preview, SVG, PDF, and printing when its owner is
inside a placed Group and the owner's effective output Layer is selected. The
owner supplies the output layer, and each source group's semantic
visibility is respected when it has a source element identity. Canvas-only
filters do not affect output. A mirror preview cannot be referenced as
geometry or a path value, edited, or used by Reference Pick or geometry
completion. Canvas may select a current visible nonzero-width reflected
stroke solely to jump to its own declaration (F12); its fill and the spaces
between disconnected strokes are not selection targets. `const x: path = mirrorCopy(...)` is rejected.
`corner` and other deferred constructors remain unsupported.

## Print layout and physical overflow

For print page counts, selected and placed geometry uses exact path extrema
without stroke expansion; text retains its existing bounds. The fixed-origin
page grid adds a page only when geometry crosses a usable stride beyond
rounding tolerance `64 * 2^-52 * max(1, abs(value), abs(stride)) mm`. This is
less than `8e-12 mm` at 554 mm, so a real `0.001 mm` crossing still adds a page.
Stroke-inclusive rendered bounds remain unchanged for Output Preview, SVG, and
physical-paper checks.

Output Preview warns when those rendered bounds extend beyond the physical
union of the finalized page grid: `[-overlap, columns * strideX + overlap]` by
`[-overlap, rows * strideY + overlap]`, allowing only rounding-scale tolerance.
Physical-edge contact and geometry within overlap strips do not warn. The PDF
encoder continues to clip each page to its physical paper rectangle.

The reference covers the current implemented language:

- syntax and statement spellings
- scalar, geometry, array, and record types
- expressions, declarations, control flow, and modules
- geometry constructions, parameters, and drawing modifiers
- layouts, print/SVG output, and builtin functions

The English pages contain stable, language-neutral reference identities so
future localized reference trees can reuse the same entries.

Bezier intermediates use comma-delimited named knots:
`intermediates: [knot(point: B, angle: 45, incoming: 20, outgoing: 25)]`.
All four fields are required. `angle` is the outgoing Y-up direction in degrees;
incoming points oppositely, with independent millimetre handle lengths.
The argument may be omitted or set to `[]`. Old colon/semicolon records are
rejected without migration. This applies to drawable curves and pure `path`
values. Public intermediate properties retain 1-based traversal order.

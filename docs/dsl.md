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
Module instance inside a namespace. Optional member and geometry reads use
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
生成図形 `Mark[2].loop.i` で、その個体を生成した実際の反復変数 `i` の
値を参照できます。番号ではなく元の型を持つ値です。ネストした statement-for の
変数名は祖先と重複できません。Module 内の参照は定義内に限られ、公開図形や別名
から反復変数を参照することはできません。
Choice values use
`@option`; their names remain unprefixed in `choice(...)` declarations.

A direct record constructor in the file or a static namespace can read a
public Module string const: `const Colors: ColorSet = ColorSet(ink: Palette.Tone)`.
Here `ink` is a required `string` field and `Tone` must be a
public non-optional `string` const of the preceding instance, including a
Module from a current saved import. Fixed-color reads have the additional
restrictions in the Style section.

A Module parameter such as `face: instance faceLib::Face` reads public
geometry from an existing instance of that exact definition; see
[Modules](dsl/en/modules.md#arguments-and-exports). Use
`const instance` to compute only the exported values actually needed by other
geometry, without drawing or adding the upstream instance to Layers or formal
output. See [Calculation-only instances](dsl/en/modules.md#calculation-only-instances).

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

## Sewing declarations

Use [sewing declarations](dsl/en/output.md#sewing-declarations) to name
finished outlines and marks, refer to shared fabrics, and describe the
pieces, seams and chambers of an assembly. Group pieces that share a
continuous filling space in one chamber. In VS Code, use completion,
Go to Definition, Find All References and Rename Symbol on sewing names.
Use Reference Pick on a value or `<?>` to select a line, point, panel
member or named value. See [picking sewing references](dsl/en/output.md#picking-sewing-references).
Save the source and its imports before running **Export Sewing JSON**.

The [easing example](../examples/sewing-ease.nui) uses `ease: @aIntoB`
to fit the longer front to the back between matching notches. Use
`@bIntoA` to ease the other side or `@stretchShorter` to stretch the
shorter side. [Sewing JSON 0.3](dsl/en/output.md#choosing-how-to-fit-two-edges)
allows the fabric to relax after sewing. Re-export existing `nui 1`
sources for the matching Blender importer.

The [tuck example](../examples/sewing-tuck.nui) folds only the front
of an unfilled pair and fits the finished root across two seams.
See [folding and securing a tuck](dsl/en/output.md#folding-and-securing-a-tuck).

The [diamond dart example](../examples/sewing-diamond.nui) takes in the
front waist while keeping the back and the perimeter unchanged. Name a
closed path in `panel` with `internal: [waist: Waist]` and select it with
`dart Fold(diamond: Front.waist)`. See [straight and curved diamond darts](dsl/en/output.md#diamond-darts).

The [root direction example](../examples/sewing-root-direction.nui)
attaches a prefilled bag by one straight seam. Use `root: Base` for automatic
direction, `root: forward(Base)` to attach the start of the resolved a side
first, or `root: reverse(Base)` to attach its end first.
See [choosing which end of a bag goes first](dsl/en/output.md#choosing-which-end-of-a-bag-goes-first).

The [slit example](../examples/sewing-slit.nui) inserts a flat tab
into a line inside the front piece. The [split bag example](../examples/sewing-split-bag.nui)
joins one prefilled bag to two seams at a notch. Both use
[Blender importer 0.9.0 or later](dsl/en/output.md#interior-slits-and-prefilled-bags-across-two-seams).

The [back hair example](../examples/sewing-back-hair.nui) uses `dart` and
`sew` to shape a single unpressurized piece. Two `insert` declarations
join its roots to the head while `free` leaves the hair tips loose.
See [shaping a single-layer insert](dsl/en/output.md#shaping-a-single-layer-insert).

The [fringe example](../examples/sewing-fringe.nui) centres two curved
roots on marks. The [folded arm example](../examples/sewing-folded-arm.nui)
combines a dartless fringe, an ear across two seams and a prefilled bag
with different upper and lower cuts. See [folding a bag opening](dsl/en/output.md#folding-a-bag-opening).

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
A required single geometry or primitive Module input may be exported directly,
for example `export { print_origin: base }`. No duplicate drawable is created.
The slot is read-only. A directly exported point can serve as a print origin
when it resolves to the exact ordinary named caller point.

Use `Pieces::A.seam` in a `print` or `svg` `layers` list to select
that Layer on instance `A` only. It does not select another instance or
an outer Layer with the same name. The slot is not an ordinary value or
drawable export.

`namespace NAME { ... }` divides lexical names without creating a runtime
container. Use `group Piece = Namespace::*` to select all drawables recursively
(including concrete Module instance geometry), or `group Guides = [A, B]` for
explicit members. A Group can compose other groups and does not create names.

`layer NAME` declares a Layer; `in NAME` directly assigns it to a drawable.
`apply` assigns a Layer and/or Style to a Group selection.

<!-- dsl-example: compile-success -->
```nui
nui 1
layer seam_layer
style Guide {
  width: 2px,
}
namespace Notch {
  line center = segment(start: (0, 0), end: (0, 8))
  namespace Inner {
    line helper = segment(start: (0, 0), end: (5, 0))
  }
}
group NotchGeometry = Notch::*
apply NotchGeometry(layer: seam_layer, style: Guide)
```

At each application level, later specified attributes win, while unspecified
Style properties remain unchanged. Caller-side apply follows the Module
definition and targets only the selected concrete instance. Namespaces never
inherit Layer or Style attributes. The Layers panel changes view visibility,
not Source or formal output. `enabled` and `visible` Source attributes are
retired. A singular immutable point/line/path const may have Source-only
Style and Layer metadata without adding a drawable or transferring attributes
to its consumers.

`place` selects a declared Group or a Module instance. Its origin is an
independent point reference, not a required member of that selection.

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
from the current evaluated cubic controls. A directly constructed geometry
const has the same concrete numeric properties as the drawable construction;
aliases and Module parameters retain their declared interface; direct arc
values also expose the `#center` point in a typed point-reference field.
Angles are Y-up degrees, lengths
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

## Definition-root references

Inside a Module, `::Name` starts from its defining root, not the file or
calling instance. `::nested::Name` traverses namespaces at arbitrary depth.
Outside a Module, the same prefix starts from the file root. The retired
`module::Name` spelling is rejected. A bare name retains ordinary nearest
lexical resolution. Public members remain `instance.member`.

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
the canonical multiline form for safe multi-argument calls. Sewing declarations
also get consistent spacing in section lists, paired marks and color tuples.
Save-time formatting follows VS Code's `editor.formatOnSave` setting. See the [English syntax
reference](dsl/en/syntax.md#source-order-and-formatting) for details.

## Drawing styles

Styles cascade property by property from ancestor Groups and instances to drawables.
Declare them at the root, in a Group, or in a Module. A bare selector resolves
to the nearest Style declaration without crossing a Module boundary; a Group header
uses its parent scope. A named call can use `instance Use[Guide] = Shape()`;
that selector resolves in the caller and supplies presentation to descendants.
Use the same Style selector list for named or anonymous drawables.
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
a static namespace. A Module call can pass the same visible field to a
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
source-level immutable geometry values, not drawable elements. A direct pure
construction also exposes its explicitly supplied number and single-geometry
arguments via the same `#input#argument` syntax as a drawable. For example,
`const Upper: path = polar(start: Tip, angle: 160, length: 10)` can be consumed
through `Upper#input#start` and `Upper#input#angle`. These read the original
argument expressions, not the computed shape; aliases and conditional results
do not fabricate construction inputs. Pure `bezier(...)`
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
is not an implicit namespace selection. A list can mix
lines and named path arrays in order; a Group is not itself a path array.
Write `Group`, not `@Group`. The evaluated live
reflection appears in Output Preview, SVG, PDF, and printing when its owner is
inside a placed Group and the owner's effective output Layer is selected. The
owner supplies the output layer, and each source contour's evaluation is respected when it has a source element identity. Canvas-only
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

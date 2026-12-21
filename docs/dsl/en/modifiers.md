# Styles

## Style properties

`style` defines reusable drawing properties. Properties cascade independently
from outer groups to inner groups and elements, with later assigned Styles
overriding only the properties they provide. Put one property on each line.
A comma is required after every property except the last one before the
Style's closing brace. Blank lines and comments may follow that last property.

The common properties are:

- `visible`: a boolean presentation value.
- `width`: a finite non-negative decimal stroke width in pixels, written with
  the required `px` suffix. `0px` and `0.0px` suppress ordinary strokes while
  preserving geometry; fill remains independent for eligible closed paths.
- `lineType`: `solid`, `dashed`, or `dotted`.
- `color`: a theme role such as `foreground`, or a literal `#RRGGBB`.
- `fill`: a theme role, a literal `#RRGGBB`, or `none`; `none` clears an inherited fill.
- `fillOpacity`: a finite number from `0` through `1`.
- `background`: a theme role, a literal `#RRGGBB`, or `none`. Applies only to
  text labels; omission contributes nothing and `none` clears inherited paint.

The older combined `stroke` syntax is not part of `nui 1`. The normal drawing
defaults are `1px`, `solid`, and `foreground` when no more-specific value
overrides them. An omitted width keeps the `1px` default, and later positive
widths override zero normally. Negative and non-finite values are invalid.
An inline width must use pixels. Legacy `profile` declarations and Profile override
blocks are rejected.

## Scope and instance presentation

Declare a Style at the root, inside a Group, or inside a Module. A bare
selector resolves to the nearest Style declaration, even if it appears later.
Ordinary declarations and Layers with the same name do not shadow a Style.
Style lookup in a Module does not reach the document root. A Group header uses
its parent scope.

A named instance can use Styles after its name, before its options and Layer.
The selector is resolved at the call site and applies to the instance's
descendants without changing what references inside the Module resolve to.

<!-- dsl-example: compile-success -->
```nui
nui 1
style Guide {
  color: muted,
  lineType: dashed,
}
module Shape() {
  style Weight {
    width: 2px,
  }
  line Edge[Weight] = segment(start: (0, 0), end: (10, 0))
}
instance Use[Guide] = Shape()
```

Here the edge uses the caller's color and dashes, and the Module's width.

## Share values with consts

Use bare const names to share the same fixed color, pixel width, or opacity
across Styles. Change the literal once to update every reference.

<!-- dsl-example: compile-success -->
```nui
nui 1
const EarGreen: string = "#238946"
const EarWidth: number = 0
const EarOpacity: number = 0.4

style Ear {
  fill: EarGreen,
  width: EarWidth,
  fillOpacity: EarOpacity,
}
line Pattern [Ear] = polyline(points: [(0, 0), (10, 0), (8, 7)], closed: true)
```

A color, fill, or background const must be initialized to a fixed six-digit hex string,
not a theme-role name. Width and opacity use direct number literals, with
pixels implied for a width const. Neither expressions nor aliases are
accepted. Direct theme roles, `none` paint values, and inline pixel widths are
unchanged.

For `color`, `fill`, and `background`, an instance can provide a palette through its
Module's public export table. The public name can differ from the backing
const. The same syntax works when the Module comes from a saved import.

<!-- dsl-example: compile-success -->
```nui
nui 1
module ThreadPalette() {
  const Green: string = "#238946"
  export { EarGreen: Green }
}
instance Palette = ThreadPalette()
style Ear {
  fill: Palette.EarGreen,
  width: 0px,
}
line Pattern [Ear] = polyline(points: [(0, 0), (10, 0), (8, 7)], closed: true)
```

The palette entry must still back a direct fixed-color string const;
private entries and computed values cannot supply a Style color. A
public palette entry is not allowed for `width` or `fillOpacity`.

## Colors supplied by a Module caller

A Style inside a Module can use that Module's non-optional `string`
parameter for `color`, `fill`, or `background`. Each instance can use a different fixed
six-digit hex color. A caller may pass a quoted hex literal, a direct
fixed-color const, or a valid public palette const. Forwarding is allowed
when the original value is provably one of those fixed colors. An invalid
explicit argument is rejected; it does not select the default.

<!-- dsl-example: compile-success -->
```nui
nui 1
module Patch(tint: string = "#6F2F00") {
  style Cloth {
    fill: tint,
    width: 0px,
  }
  line Edge[Cloth] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)
}
instance Lime = Patch(tint: "#D0FBB2")
instance Brown = Patch()
```

The required-parameter form does not accept computed strings or theme-role
strings. A static Style can also use an optional `string?` parameter or
coalesce two optional parameters of the same Module for `color` or `fill`:

<!-- dsl-example: compile-success -->
```nui
nui 1
module Patch(dark: string?, light: string?) {
  style Cloth {
    color: dark,
    fill: dark ?? light,
    width: 2px,
  }
  line Edge[Cloth] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)
}
instance Lime = Patch(light: "#D0FBB2")
```

For optional paint the caller can pass a computed value. A selected string
must be a six-digit hex color. When the result is `none`, `fill` clears the
fill, but `color` retains the preceding stroke color from the Style cascade.
You still cannot write `color: none` or use these expressions in other fields
such as width or fill opacity.

## Text backgrounds

A text label with a background draws one opaque rectangle behind the full
text block. It follows the label's angle and placement. The rectangle has no
selection target of its own and is independent of the Canvas closed-fill
toggle. Unstyled text and text with `background: none` have no rectangle.

<!-- dsl-example: compile-success -->
```nui
nui 1
style LabelWhite {
  color: #FFFFFF,
  background: #333333,
}
text Note[LabelWhite] = label(text: "前身頃\n縫い代 10 mm", anchor: (10, 10), size: 3)
```

## Inheritance and activity

Multiple Style owners cascade from outer group to inner group to element in
source/list order. Each property merges independently; a later value overrides
only the property it supplies.
A drawable or group does not need a declaration name to use a selector list.
For example, `line [SeamLine] = segment(...)` remains anonymous and cannot
be referenced by name.

Computation and presentation are separate from styling. `enabled: false`
prevents evaluation/materialization; `visible: false` evaluates but is not
drawn. Ancestor gates cannot be overridden by children, and Style `visible`
cannot override a direct or ancestor `visible: false`. See [Control flow](control-flow.md)
and [Expressions](expressions.md).

<!-- dsl-example: compile-success -->
```nui
nui 1
style SeamLine {
  visible: true,
  width: 1px,
  lineType: solid,
  color: foreground,
  fill: none,
  fillOpacity: 1,
}
```

<!-- dsl-example: syntax-fragment -->
```nui
style Name {
  visible: true,
  width: 1px,
  lineType: dashed,
  color: #RRGGBB,
  fill: accent,
  fillOpacity: 0.5,
}
```


For `mirrorCopy` previews, paint is inherited from each reflected source
element. Only paint set by a Style assigned directly to the mirror declaration
overrides it, including explicit `fill: none` or `width: 0px`. A source-less
path value falls back to the mirror owner's effective Style. The Canvas Fill
toggle hides ordinary and reflected fills together without changing the
effective Style, output or relative drawing order. Reflection interiors remain non-selectable.
See the [mirrorCopy reference](constructions.md#mirrorcopy).


### Example helpers

Use `example [Guide, Accent] { ... }` to apply Styles to geometry authored in
the example. Start with the muted theme color, then apply the header Styles
left to right, then the ordinary Group and drawable Styles. Each property
overrides only that property. Geometry authored inside a Module definition
does not inherit the example header or muted default.


## Reading effective Style

Use `Edge#style#color` to read the drawable's effective color. The other
available keys are `fill` (optional), `width` (pixels), `lineType` (choice),
and `fillOpacity`. A fill can have a configured value even when an open path
cannot render a fill. Paint strings are normalized hex colors or semantic
theme roles. For a specific generated drawable or exported Module drawable,
use the same selector after `Edge[0]` or `Instance.Edge` respectively.

Reuse a drawable's effective paint in another Style:

<!-- dsl-example: compile-success -->
```nui
nui 1
const Thread: string = "#6F2F00"
style Ink {
  fill: Thread,
}
line Patch[Ink] = polyline(points: [(0, 0), (20, 0), (20, 20)], closed: true)
style Annotation {
  color: Patch#style#fill ?? "#000000",
}
text Tag[Annotation] = label(text: sourceName(Patch#style#fill) ?? "", anchor: (0, -5), size: 3)
```

`color` needs a paint, so an optional `fill` read needs the fixed hex
fallback shown above. `fill` can use the optional read directly: if the
source has no fill, this clears the destination fill. The fallback only
handles `none`, not missing or disabled references. To label a paint with
the name of its supplier, use `sourceName(Patch#style#fill) ?? ""`.
A literal or cleared fill has no supplier name.

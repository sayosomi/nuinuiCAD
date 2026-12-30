# Output

Output Preview and its PDF and SVG files use formal source. An `example`
block contributes no drawables or layers. When its boundaries can be verified,
errors inside it do not prevent the preview of valid current formal source.

In VS Code, export requires a saved Source with no errors in the full current
document, including any `example` blocks. Warnings alone do not block export.
Unsaved changes can still appear in the preview. To export, click the button
in the visible Output Preview; you do not need to focus the panel first.

## Sewing declarations

A panel names sections of a finished outline. A piece is one cut of
the panel. This pouch uses two cuts of the same panel. Both ends of each
seam correspond by section identity.

<!-- dsl-example: compile-success -->
```nui
nui 1
fabric Cloth(
  weftDeg: 0, weftStiffness: 50, warpStiffness: 60, shearStiffness: 25,
  bend: 0.00003, densityKgM2: 0.3, roughness: 0.86,
)
const Radius: number = 36
const Pressure: number = 180
line Base = segment(start: (-Radius, 0), end: (Radius, 0))
arc Rim = arc(center: (0, 0), radius: Radius, start: 0, end: 180)
panel Pocket(outline: [bottom: Base, top: Rim])
assembly Pouch(fabric: Cloth, front: Front) {
  piece Front(panel: Pocket)
  piece Back(panel: Pocket)
  color Sea(targets: [Front], linearRGB: (0.055, 0.52, 0.45))
  color Sand(targets: [Back], linearRGB: (0.96, 0.68, 0.31))
  sew Bottom(a: [Front.bottom], b: [Back.bottom])
  sew Top(a: [Front.top], b: [Back.top])
  chamber Body(parts: [Front, Back], pressurePa: Pressure)
}
```

The straight seam is 72 mm long and the curved seam is 36π mm long.
The two pieces enclose one chamber at 180 Pa. The material and pressure
values are examples. Change `Radius` or `Pressure` and export again to
try a different size or pressure.

### Picking sewing references

In VS Code, select `<?>` or place the caret on the value to change. Invoke
**Pick from Canvas** (Alt+Enter, Option+Return on macOS).
For example, you can start with this unfinished panel and fill each
reference separately.

<!-- dsl-example: syntax-fragment -->
```nui
panel Pocket(
  outline: [bottom: <?>, top: <?>],
  marks: [middle: <?>],
)
```

Pick a path for an outline section or an internal path,
or a point or path endpoint for a mark
or symmetry axis. When picking a section of a seam, pick the underlying
line. If both cuts use that line, choose the intended cut, for example
`Front.top` or `Back.top`. The same applies to matching marks. Picking
inside `reverse(<?>)` keeps the reversal. Each invocation edits one
item, including in a match pair. Escape cancels the choice.

For named slots the command presents a searchable list. This includes
panels exported by a Module, pieces, seams, fabrics, layers, numeric
constants and choices such as `@stretchShorter`. A Module can expose
a panel without exposing its internal lines. In that case choose the
published panel member by name. Enter a number directly if you do not
want to refer to a constant. Complete all required fields before export.

### Comparing seam lengths in VS Code

With a `.nui` Source editor active, run **nuinuiCAD: Show Seam Lengths**.
Choose the assembly if several are present. Use the arrow keys to move
between seams, Enter to toggle the breakdown, then Tab and Enter to
go to the declaration. The panel updates while you edit. Save changes
to imported files so the dependency graph can refresh.

Compare the two natural lengths and the longer side of each interval.
An extra section does not divide an interval. Only paired `match` marks do.
A seam may have equal totals and still differ between marks. Differences
remain visible even when easing permits them. A dash means the value
could not be determined. The command leaves the source and files untouched.

Try [the highlighted seam example](../../../examples/sewing-highlight.nui).
Choose **Open Canvas** in the list if needed. Turn on **Highlight on Canvas**,
then click a seam or use Up and Down to step through seams and inserts.
On Side.L, match the circle at the start to the other circle. The squares
mark the ends, arrows show travel and triangles mark explicit matches.
Both banks measure 30 mm. The mark 8 mm from the start on Front meets
the mark 22 mm along the original reversed edge on Back.

On Top.L, choose Place.L to see the 12 mm root on the 5–17 mm range.
The distances before and after it on bank a are 5 and 23 mm. These
lengths can include other inserts. The root adds nothing to seam totals.
Use the side selector to isolate a solid or dashed line on overlapping
cuts. The L and R rows trace the same source half. Use **Zoom to target**
to change the view explicitly. Turn off highlighting, press Escape in the
list or close the list to clear the overlay. It also clears during updates.

### Exporting from VS Code

Save the source and its dependencies. With the `.nui` file active in a
text editor, run **nuinuiCAD: Export Sewing JSON** from the Command Palette.
The command exports the whole assembly regardless of the caret or selection.
If several assemblies exist, choose one. With one assembly the save dialog
opens directly. Give the file a `.sewing.json` extension. If the source or
an imported file changes during export, run the command again.

Use a Blender importer that supports sewing JSON `0.3` with the
`newton-style3d-2` profile. Both VS Code and the development command
export this pair for every assembly. For a `0.1` or `0.2` file, open the original
`.nui` and export again. Existing `nui 1` sources still work. Even an
existing `@stretchShorter` seam may finish at a different length because
the fabric now relaxes before inflation.
The file contains the evaluated paths, fabric parameters, seams, chamber
pressures and optional images. No reference to local files is required.
The default mesh pitch is 4 mm. Physical convergence is checked in Blender.

### Folding and securing a tuck

Open the [two-layer example](../../../examples/sewing-tuck.nui). Draft the
full front cut, including the excess. Mark the two creases and the return
on the root and the point where the fold ends on the opposite rim.
The first cut in `unfilled` is the front. Leave both cuts out of `chamber`.

<!-- dsl-example: syntax-fragment -->
```nui
unfilled Ear(parts: [EarFront, EarBack])
tuck Pinch(edge: EarFront.ay, stack: [EarFront.p, EarFront.m, EarFront.q],
  tip: EarFront.t, layTo: EarFront.A, stayMm: 2)
sew Upper(a: [EarFront.ay], b: [EarBack.ay])
sew Lower(a: [EarFront.yc], b: [EarBack.yc])
sew Outside(a: [EarFront.rim], b: [EarBack.rim])
insert Above(root: Upper, into: Left, rangeMm: [EarStart, Crown])
insert Below(root: Lower, into: Jaw, rangeMm: [0, 10])
```

Here `p`, `m` and `q` lie 4, 7 and 10 mm from A on a 14 mm edge.
Bring p and q together and turn m 3 mm toward A. Choose the other
endpoint Y for `layTo` to turn it the other way. The return must fit
inside the edge. The front still uses 24 mm of fabric. Upper now spans
8 mm and Lower spans 10 mm. Y is their shared attachment point. Changing
`stayMm` moves the short stay along the line from m to t without changing
the intake. The fold can move beyond the stay.

Use matching perimeter sections on the two cuts. Insert one straight
root seam or two adjacent straight root seams with zero inset. The
finished lengths must match the host spans. Here `insert.ease` defaults
to `@none`. For a comparison without a tuck, use the back panel for both
pieces and omit `tuck`. Use importer 0.7.0 with JSON 0.3. Contact within
the fold is approximated by retaining layer order.

### Exporting this pouch from a development checkout

Save the example as `pouch.nui`. With the project dependencies installed,
run these commands at the repository root. Use a new destination filename
for each export.

```sh
cargo build --manifest-path rust-evaluator/Cargo.toml --bin evaluation_stdio
node --import tsx scripts/output/exportSewing.ts pouch.nui pouch.sewing.json
```

The development script accepts a single assembly in one file without
imports or example blocks. Use the VS Code command for saved dependencies.
Use a literal or a numeric constant for a sewing field. Put calculations
in the constant declaration. In an imported fabric library, use literal
values for the fabric parameters.

### Panels, seams and filling

To share a material,
move the declaration into another `.nui` file with its own `nui 1` header,
write `export fabric Cloth(...)` there, import the file with
`import "./fabrics.nui" as cloth` and select `fabric: cloth::Cloth`.

Use `outline` for the finished seam lines. Register a notch with
`marks: [center: Notch]` and refer to it as `Front.center`.
A Module can declare a panel beside private lines and publish it with
`export { Pocket }`. Select that panel through an instance with
`piece Front(panel: sample.Pocket)`.

In VS Code, request completion after `Front.` in a seam list to see
outline sections, or in a match pair to see marks. In `Front.top`, use
Go to Definition on `Front` to find the piece, or on `top` to find the
section in its panel. Find All References and Rename Symbol use the same
distinction. Renaming `top` on `Pocket` also updates `Back.top` when
both pieces use that panel. An unrelated panel can keep its own `top`.
The selectors `.L` and `.R` stay in place when you rename the piece.

For a saved import, use `cloth::` to complete exported fabrics and
`sample.` in the `panel` field to complete public panels. Renaming an
exported panel alias changes its callers and keeps the internal name.
A workspace rename needs an up-to-date view of the affected documents.
The texture selector `all Ink` matches layers by name across instances.
Update such selectors explicitly before renaming a matching layer.

For one full front cut from a half outline, supply
`symmetry: [TopPoint, BottomPoint]` on the panel. Inside a single
`bothSides { ... }` block, `Front.top` selects the corresponding half.
Declaring a separate `piece Back` inside the block makes two backs.
Outside, `parts: [Front, Back]` includes all three pieces. A seam can name
the backs individually with `Back.L.center` and `Back.R.center`.

Use `dart(left: …, right: …)` for an exterior dart. Use `insert` with the finished root
and a range or center mark for a flat insert or a separate bag. List the flat
piece's unsewn sections in `free [...]`. Give each bag its own `chamber`.
Use `attach` for an external bag. The compiler infers when to fill the bag
from those connections. Use `color` for a list of pieces and `texture` for
artwork on one side of a piece.

An outline follows one closed ring of straight lines, circular arcs,
cubic Béziers or composite paths. For a symmetric half, list the sections
between the two axis points. Section endpoints must meet. Exterior darts consume
adjacent legs of equal length by default (tolerance 0.001 mm). The two sides
of a seam can have different subdivision points. Only explicit pairs in
`match: [(Front.notch, Back.notch)]` divide the seam into intervals to
compare individually. To specify traversal, write `reverse(Back.top)`
in a section list. This preserves the choice of which side to ease.

An assembly needs at least one seam declared with `sew`.
The main chamber includes the front piece. Seams must connect all the
pieces in a chamber, directly or through other pieces. A dart closes a
fold in one piece and cannot connect it to another. You can use exterior darts on
main chamber pieces and on single-layer inserts.

Except for a folded opening, each prefilled bag uses two cuts with identical outlines,
grain, corresponding sections, travel directions and match stations.
Use one bend value around the perimeter, excluding the root seams of an
inserted bag. The seams of an inserted bag default to zero bend. Ordinary
seams inherit fabric bend. Use `bend` to override either default. For
`insert Mount(root: BaseSeam, into: Top, center: Front.middle)` the
center belongs to side a of Top. The root length supplies the width.
Set `width` in millimeters to override it. The extra hidden depth
`insetMm` defaults to zero. Only a single straight root on a plain cut or a matching pair of
cuts can have a positive inset. Its parallel inset must leave a
single connected root, including at the chosen mesh pitch. If a curved
tip disappears, decrease `pitchMm` or `insetMm`. For a centered insert,
each interval end less than 0.00001 mm from the nearest side-a match or
seam endpoint snaps to it before checking for overlap. An explicit
`rangeMm` stays unchanged. The two choices for `insert.ease` are
`@stretchShorter` (default) and `@none`.
With `ease: @none`, the interval must match the length after the inset
to within 0.001 mm. To attach a closed external bag, pick a segment
endpoint on its first piece and a point strictly inside a main chamber
piece. Use `join: @surfacePoint` and `side: @outside`.
The angle and bend length control its direction at the
attachment. All chambers require a positive `pressurePa`.

### Choosing which end of a bag goes first

The [root direction example](../../../examples/sewing-root-direction.nui)
attaches an asymmetric bag to a 40 mm seam. The bag has two matching
cuts, filled before insertion, and one straight root seam named `Base`.
The root and the body seam run in opposite directions on the drawing.

<!-- dsl-example: syntax-fragment -->
```nui
insert Mount(root: forward(Base), into: Host, rangeMm: [5, 25], ease: @none)
```

Read the endpoints in the resolved sewing direction of side a of `Base`.
Measure the interval along side a of `Host`. A center mark at 15 mm with
`width: 20` gives the same interval.

| Root | At 5 mm in this example | At 25 mm |
| --- | --- | --- |
| `Base` | End | Start |
| `forward(Base)` | Start | End |
| `reverse(Base)` | End | Start |

Automatic direction follows the root when both seams point the same way
and reverses it when they point opposite ways. For perpendicular directions,
choose either explicit form. These choices leave the stitches between the
two cuts and their match marks in place. Reversing both banks of `sew Base`
itself changes which material endpoint counts as the start.

Use `forward` only in the `root` field for a single straight root seam of a
prefilled bag attached to an ordinary body seam. It takes one seam name.
Single layers, two-root bags, folded openings, unfilled pairs, darts and
slits keep their existing forms.

### Choosing how to fit two edges

For each `sew`, choose how to fit the two edges after closing any darts.
The default `toleranceMm` is 0.2 mm.

| `ease` | How the edges meet during sewing |
| --- | --- |
| `@none` or omitted | Check both the total lengths and the lengths between each pair of marks. They must agree within tolerance. |
| `@stretchShorter` | Stretch the shorter side to the longer length in every interval, even within tolerance. |
| `@aIntoB` | Ease the extra length of a evenly into b. |
| `@bIntoA` | Ease the extra length of b evenly into a. |

In the [easing example](../../../examples/sewing-ease.nui), `sew Rim`
pairs a 55 mm front edge (a) with a 50 mm back edge (b) on each side.
The marks are 34 mm and 30 mm from the start. With `ease: @aIntoB`,
the front contributes 4 mm of extra fabric before the mark and 1 mm
after it. Change `FrontMark` to 33 and export again to distribute
3 mm before and 2 mm after. The split at 25 mm is just a section
boundary. The output `matchMm` records only the matched marks.

With `@aIntoB` or `@bIntoA`, an interval needs no easing if the two
lengths agree within tolerance. If the side you are easing is too short
in even one interval, check the reported lengths, the position of each
mark and the chosen side. Swapping a and b requires
switching `@aIntoB` and `@bIntoA` to keep easing the same fabric.

Blender keeps the original pattern lengths. It releases any temporary
length constraint before inflation, keeping the edges and notches joined.
Fabric and thread can settle to a different length as pressure increases.

### Exterior darts and ear roots

In the [unequal dart example](../../../examples/sewing-dart-ease.nui),
`ease: @leftIntoRight` distributes the 32 mm left leg along the 30 mm
right leg. Use `@stretchShorter` to stretch to 32 mm instead. The names
`left` and `right` always refer to the arguments, including in `bothSides`.
Use `@rightIntoLeft` when the right leg has the extra length. Export
rejects a shorter donor beyond tolerance. Omit `ease` or use `@none`
to require equal lengths. These choices apply only to exterior darts.

The [ear example](../../../examples/sewing-dart-insert.nui) places
an 18 mm root at a mark 13 mm along one of two equal 30 mm legs.
The following alternative fixes the same interval even if the mark moves.

<!-- dsl-example: syntax-fragment -->
```nui
insert Mount(root: Ear.E0, into: FoldFront, rangeMm: [4, 22], ease: @none)
```

Measure from the mouth toward the tip on either leg. Use `center`
with optional `width`, or `rangeMm` alone. Use `reverse(Ear.E0)` to
swap endpoints. A main-chamber dart can receive a plain flat piece
with one straight root or the root seam of an identical two-layer
prefilled bag. Leave the legs out of `sew`. Use Blender importer 0.8.0
or later for these dart options.

### One tail across two darts, a folded ear and a slit from the edge

Use Blender importer 0.10.0 or later for these three forms. If an older
importer rejects a file, update the importer and export the source again.

The [tail](../../../examples/sewing-dart-tail.nui) is one flat cut drawn
at its finished size. Divide the 22 mm edge at the notch 10 mm from the
start. Each straight part starts its attachment at a different dart mouth.
The mouths must meet after sewing. Use zero inset and equal lengths.

<!-- dsl-example: syntax-fragment -->
```nui
insert First(root: reverse(Tail.E0), into: FoldFront, rangeMm: [0, 10], ease: @none)
insert Second(root: Tail.E1, into: FoldBack, rangeMm: [0, 12], ease: @none)
```

The [folded ear](../../../examples/sewing-half-fold.nui) keeps both
48 mm cuts of an `unfilled` pair. Give it one straight root without a
tuck. Fold both layers together at 24 mm. The two ends meet at 4 mm
on S0, the middle reaches 28 mm and the tip stays free.

<!-- dsl-example: syntax-fragment -->
```nui
insert Mount(root: Rim0, halfFold: @start, into: S0, rangeMm: [4, 28], ease: @none)
```

Use `@start` to lay the first cut's drawn start on top or `@end` for its
end. Use `reverse(Rim0)` to exchange the ends of the finished attachment.
Neither reflection nor reversal changes which material end lies on top.

In the [edge slit](../../../examples/sewing-boundary-slit.nui), draw
an `internal` line from the rim to a point strictly inside the cut.
Keep the rest of the line clear of the outline. The whole 24 mm slit
closes and its middle 18 mm hold the tab. The perimeter stays intact.

<!-- dsl-example: syntax-fragment -->
```nui
insert Wing(root: Tail.E0, into: Front.Slot, slitStart: @boundary, rangeMm: [3, 21], ease: @none)
```

### Interior slits and prefilled bags across two seams

Use Blender importer 0.9.0 or later with these two examples.

In the [slit example](../../../examples/sewing-slit.nui), name the line
on the panel with `internal: [Slot: Cut]`. Select the cut piece in
`into`. The back uses the same panel and stays intact.

<!-- dsl-example: syntax-fragment -->
```nui
insert Center(root: Tab.root, into: Face.Slot, rangeMm: [5, 15], ease: @none)
```

The entire 20 mm slit closes. Its middle 10 mm hold the tab. Measure
from the start of the drawn line even on a reflected piece. To exchange
the tab ends, write `reverse(Tab.root)`. Use one straight line wholly
inside the piece, a single flat tab with one straight root and zero inset.
Specify `rangeMm` explicitly. To stretch a shorter root to that width,
use `ease: @stretchShorter`. Each slit can hold one insert.

In the [split bag example](../../../examples/sewing-split-bag.nui),
sew the same two cuts together along their whole outline. Split the
root on both cuts at the notch. Give each straight section its own
seam and place the two seams separately.

<!-- dsl-example: syntax-fragment -->
```nui
insert PlaceA(root: RootA, into: West, rangeMm: [22, 25], ease: @none)
insert PlaceB(root: RootB, into: East, rangeMm: [0, 7], ease: @none)
chamber Bag(parts: [Top, Bottom], pressurePa: 80)
```

The last 3 mm of West and the first 7 mm of East meet at the notch.
These two distinct body seams must meet after sewing. The root may be
straight or turn at the notch. Leave `insetMm` at zero on both parts.
Blender fills the bag once and keeps it separate from the main chamber.

### Diamond darts

To take in the waist without splitting the panel, draw one closed path
inside the finished outline. Start at a tip, pass through one waist point,
the opposite tip and the other waist point, then return to the start.
Either direction works. The [complete example](../../../examples/sewing-diamond.nui)
cuts the front and back from the same panel and sews only the front.

<!-- dsl-example: syntax-fragment -->
```nui
line Waist = polyline(points: [TipA, Inner, TipB, Outer], closed: true)
panel Shape(
  symmetry: [Top, Bottom],
  outline: [upper: EdgeTop, side: EdgeSide, lower: EdgeBottom],
  internal: [waist: Waist],
)
```

Inside the assembly, place `dart Fold(diamond: Front.waist)` in
`bothSides` for two mirrored darts. For just one, write
`dart Fold(diamond: Front.L.waist)` outside the block. Pick the path on
the Canvas or complete `Front.` in the `diamond` field. Only internal
paths are eligible. Each cut and side can use the path once. No marks
are required. Leave `left` and `right` out of the same declaration.

For a curved waist, replace the example's `line Waist` with these lines.

<!-- dsl-example: syntax-fragment -->
```nui
curve A = bezier(start: TipA, end: Inner, startAngle: -85, startLength: 9, endAngle: -70, endLength: 9)
curve B = bezier(start: Inner, end: TipB, startAngle: -105, startLength: 12, endAngle: -95, endLength: 12)
curve C = bezier(start: TipB, end: Outer, startAngle: 95, startLength: 12, endAngle: 105, endLength: 12)
curve D = bezier(start: Outer, end: TipA, startAngle: 70, startLength: 9, endAngle: 85, endLength: 9)
line Waist = join(paths: [A, B, C, D], closed: true)
```

Use exactly four straight lines, circular arcs or cubic Béziers. The
four corners must form a convex quadrilateral. Both this quadrilateral
and the sampled opening must have an area above 1e-10 mm². Keep the entire path
inside the outline, clear of itself, other openings and attachment
points. At each tip the two legs must match in length within
`toleranceMm` (default 0.001 mm). The upper pair can be shorter than
the lower pair. To override fabric stiffness at the fold, set `bend`.
If the subdivision limit is exceeded, increase `pitchMm`.

Diamond darts require a main-chamber piece and a Blender importer that
supports `diamond` in sewing JSON 0.3. The importer removes the opening
and stitches the waist points together. It omits the folded fabric bulk.

### Shaping a single-layer insert

Open the [back hair example](../../../examples/sewing-back-hair.nui).
Change `Radius` to scale the head and the roots together, or change
`Length` to adjust the tips. Export the saved file directly to a sewing
JSON file. Use a Blender importer that supports shaped single-layer
inserts. Importer 0.3.0 cannot read this example.

Declare `piece Hair(panel: HairCut)` outside `bothSides` so the symmetric
panel makes one cut. Inside the block, `dart Fold(left: Hair.inner,
right: Hair.outer)` closes one dart on each side and `free` leaves the
tips loose. Outside it, `sew CenterHair(a: [Hair.R.back], b: [Hair.L.back])`
joins the two edges at the centre back. The edges must traverse the outline
in opposite directions. Keep the hair out of all chambers.

Each `insert` takes one named root section. In the example, `RightRoot` runs
from the right temple to the crown. `LeftRoot` continues from the crown
to the left temple. After sewing, those ends must meet on both the hair
and the head. If they miss, check the distances on side a of each seam
and the direction of each root. Shared stations determine the direction
of each root in a chain. An explicit `reverse` must agree with them.

Leave at least one section free. Roots must form one open chain without
gaps, branches or loops. A root may contain lines, arcs, cubic Béziers
or a combination of them. With `center`, the default width follows the
entire path. Use zero `insetMm` for a curved or composite root, multiple
roots, darts or seams on the same cut.

Use Blender importer 0.6.0 for the [fringe](../../../examples/sewing-fringe.nui)
and [folded arm](../../../examples/sewing-folded-arm.nui) examples.
The first closes a central dart. The second joins two curved roots
directly at the crown. Set `facing: @front` on the hair piece to lay it
over the face or `@back` for the back of the head. Leave it out to keep
the default placement. The tips stay free.

On a plain cut, two roots must be adjacent. For a flat ear, split a
straight edge at the notch and insert the two sections into different
seams. In the folded arm example the upper 7 mm ends where the lower
11 mm begins. Change `EarTop` to 9 for an even split. Both ranges
must fit their named seams and meet at the same sewn vertex.

### Folding a bag opening

Use two different cuts for a prefilled arm. Name the folds on the two
cuts with separate self-seams and insert the closed opening once.

<!-- dsl-example: syntax-fragment -->
```nui
sew YFold(a: [Top.ya], b: [reverse(Top.dy)])
sew EFold(a: [reverse(Under.ea)], b: [Under.de])
insert Shoulder(root: [YFold, EFold], into: Jaw, rangeMm: [25, ShoulderEnd], ease: @none)
```

The first seam runs from Y to the two marks a and d. The second runs
from those marks to e. Sew the perimeter so that a meets a and d meets d
across the cuts. The two folds bring a and d together at one station.
The width is the sum of the two fold lengths, which may differ. Use
`root: reverse([YFold, EFold])` to attach e first. Keep the order in
the list. Use equal-length seams throughout the bag, zero inset and a
separate `@beforeInsert` chamber for the two cuts. The importer closes
and inflates the bag before joining it to the main chamber.

### Sewing textures

For example, `texture Art(target: Face, source: Drawing, layers: [all color])`
takes visible paths and fills on layers named color in the specified
geometry set or instance. Select whole sources, layers and paths without
occurrence indices. Write a single unqualified layer name after `all`.
Artwork uses drawing order even when the layers are
listed in separate texture declarations. Each selection must leave some
visible ink inside the unsewn panel.
Use `order: [art::base, art::detail]` to put named root paths on top in
that order. Each piece can carry artwork on one side, `@outside` by
default or `@inside`. Its PNG and mapping use the flat, unsewn panel
in millimeters. Labels and source image files are excluded. The command
currently expects a root file without an `example` block.

## Layouts and placement

`layout` is a named top-level declaration containing direct `place` entries.
Each `place` selects a declared geometry set or an existing Module instance and can set an
origin, position, scale, angle, and
mirror flag. Layouts cannot contain arbitrary geometry declarations. `print`
and `svg` are bodyless output declarations that refer to a layout in the same
legal lexical scope.

The defaults are layout scale `1`, local origin `(0, 0)`, place
scale inherited from the layout, angle `0`, and `mirror: false`. Literal scales
must be finite and positive. Literal angles are normalized to `[0, 360)`.
Drawables retain their effective Layer and Style; see [Styles](modifiers.md).

For `instance bang = Bang()`, write `place bang(at: (10, 20))`.
Use `place bang(origin: bang.base, at: (10, 20))` to align its supported
public point. A directly published required point input also works when it
resolves to the exact ordinary named caller point for that instance. A literal,
immutable value, derived point, or unproved input is not a layout origin.
A geometry set declaration such as `group Pieces = Face::*`
can be placed with an independently resolved origin point:
`place Pieces(origin: Face::Base, at: (10, 20))`. The origin need not be
a member of the selected geometry set and does not add geometry to output.

When you drag a placement in print Output Preview, a nearby geometry vertex
exactly on the competing overlap guide can snap both coordinates rather than
only the coordinate across the guide. At a page corner it must lie on both
finite boundaries. The normal snap radius and Shift axis lock still apply.
If no eligible vertex is on the boundary, the guide still snaps as before.

`place.mirror` accepts the bare values `false`, `true`, and `both`. `false`
emits the ordinary side only and is the default. `true` emits the mirrored side
only. `both` emits all ordinary-side drawables in authored order, followed by
eligible mirrored-side drawables in authored order. Both sides use the same
origin, position, scale, and angle; the mirrored side reflects local X before
rotation. Text labels appear only on the ordinary side, retaining their
ordinary-side position, angle, size, and alignment. Other drawable kinds,
including `mirrorCopy`, appear on both sides. `both` remains one authored
placement and preserves legal overlapping geometry.

## Print and SVG

Print supports paper sizes `a4` and `a3`, orientations `portrait` and
`landscape`, and a required finite,
non-negative `overlap`. Both print and SVG require a nonempty `layers: [layer,
...]` selector. Ordinary selectors resolve to Layer declaration identities. A bare name
uses the Layer namespace, `::Outline` selects a root Layer, and
`Detail::Outline` traverses the namespace `Detail` before selecting its
Layer `Outline`. `default` is selectable explicitly. A drawable is
included only when its source layer is selected, independently of Canvas
visibility. A valid selector that matches no drawable produces an explicit
empty output. Missing, malformed, empty, unresolved, inaccessible, ambiguous,
and non-layer references are source errors. Legacy `profile:` output arguments
are rejected. `overlap` is the retained glue allowance / safe-edge inset in
millimetres. For paper width `W` and height `H`, the usable dimensions are
`W - 2 * overlap` and `H - 2 * overlap`; both must be positive. The page stride
uses those usable dimensions, so overlap reduces the stride and adjacent
sheets physically overlap.

A Module can publish a Layer with `export { layer seam: layer Seam }` or use
`export { layer Seam }` to publish it under its original name. Use the
public name on a specific instance in `layers`, for example
`Pieces::A.seam`. This selects the published Layer for that instance only:
it does not select the same Layer on another instance, or a caller Layer
that shares the name. The same rule applies to instances of saved imported
Modules. A private member, an ordinary value or geometry export, an optional
or indexed selector, or an extra member segment cannot select a Layer.

<!-- dsl-example: compile-success -->
```nui
nui 1
module Piece() {
  layer Seam
  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))
  export { layer seam: layer Seam }
}
namespace Pieces {
  instance A = Piece()
  instance B = Piece()
}
group PieceGeometry = Pieces::*
layout Pattern {
  place PieceGeometry(at: (10, 10))
}
svg FirstPiece(layout: Pattern, layers: [Pieces::A.seam], margin: 2)
```

Use `layers: [all color]` in either SVG or print to select all effective Layers
named exactly `color` inside the Groups or instances placed by that layout. The match is
case-sensitive, includes nested namespaces and Modules (also private
Layers in saved imported Modules), and does not require a public Layer export.
A bare `color` still selects just one resolved declaration. Use a single
unqualified name after `all`; `all default` selects effective default
membership. If nothing in the placed targets matches, the result is empty.
You can mix by-name and individual selectors: overlapping matches do not
repeat a drawable within a placement, and distinct placements remain
distinct. Canvas Layer visibility does not affect the output.

For nonempty print output, positive coordinates of selected, placed output
geometry determine the page count. The page-count extent excludes path stroke
expansion and uses the existing exact line, Bezier, arc, and composite-path
extrema; text keeps its existing text bounds. Stroke-inclusive
`renderedBounds` remain unchanged for rendering, SVG bounds, and physical-paper
containment. The first usable-area origin is always global `(0, 0)` and page
origins never move with the rendered minimum bounds:

```text
strideX = W - 2 * overlap
strideY = H - 2 * overlap
tol(a, b) = 64 * 2^-52 * max(1, abs(a), abs(b)) mm
columns = max(1, ceil((geometryBounds.maxX - tol(geometryBounds.maxX, strideX)) / strideX))
rows    = max(1, ceil((geometryBounds.maxY - tol(geometryBounds.maxY, strideY)) / strideY))
pageOriginX = column * strideX - overlap
pageOriginY = row * strideY - overlap
```

`tol` absorbs only floating-point rounding scale at a computed boundary. At
554 mm it is less than `8e-12 mm`, over 100 million times smaller than a real
`0.001 mm` crossing.

Page indices start at zero and are ordered left-to-right, then bottom-to-top.
The first physical sheet starts at `(-overlap, -overlap)`. For A4 portrait
with 10 mm overlap, the stride is 190 by 277 mm and the second column starts
at `(180, -10)`. Negative coordinates do not add pages in the negative
direction. A nonempty output has at least one page per axis, including when
all selected geometry is negative; empty output still has zero pages.

For nonempty print output, Output Preview warns only when stroke-inclusive
`renderedBounds` exceed the physical union of the finalized page grid beyond
`tol`:

```text
paperMinX = paperMinY = -overlap
paperMaxX = columns * strideX + overlap
paperMaxY = rows * strideY + overlap
```

The warning applies to all four edges. Physical-edge contact and geometry
inside an overlap strip do not warn. It does not block editing, PDF export, or
printing. The PDF output clips to each physical sheet rectangle, and portions
beyond that rectangle may be omitted. Output Preview keeps off-paper geometry
visible for placement correction. The warning clears when rendered bounds
return inside the physical paper union. Inset guides are advisory only.

When overlap is zero, the stride is the full paper size and no joining guides
or labels are emitted. With positive overlap, guides are placed at the inset
safe edges and joining labels appear only where a neighboring page exists.
### Local printer calibration

PDF export offers a choice of no compensation or a named, device-local
printer calibration profile. The **Save A4 calibration PDF** option in the PDF export picker
creates an uncorrected A4 calibration sheet from the bundled pattern. Print
it at **100% / actual size** with fit to page disabled. Choose its 180, 150,
100 or 50 mm square and measure the horizontal and vertical sides from line
center to line center; enter the reference dimension and both measurements
in the profile. You can also enter a custom reference dimension. The two
stored factors are calculated independently, as the reference length
divided by the measured length. Use a different profile
for a different printer, paper or driver setup and measure again.

An explicitly chosen device default is offered first the next time.
Selecting a different profile or no compensation for one PDF does not
change the stored default. Deleting the default returns to standard
export. The standard candidate filename is unchanged. A compensated
candidate appends `__補正-<profile name>` before `.pdf`; the final file
name and location are still chosen in the save dialog.

Compensation applies once in the PDF's page-local drawing coordinates,
including joining guides. It never changes Source, Canvas, Output Preview's
canonical display, SVG, the page grid, paper size or page order. The
physical sheet clip is unchanged; compensated drawing or guide content
near an edge can be clipped, so check the printed sheets and their joins
before using a corrected pattern. The preview is not a simulated printout
of the selected correction.

Print does not accept `margin`.

A text [background](modifiers.md#text-backgrounds) is included in the rendered
extents for SVG and physical print containment. It does not increase the print
page count. The background moves, rotates and scales with its label.

An output with no drawable in the selected layers has zero bounds and no print
pages. It does not select another layer or add geometry.

SVG uses `margin` in millimetres, defaulting to `0`. Its margin affects the SVG
canvas around the rendered bounds; it is independent of print overlap.

<!-- dsl-example: compile-success -->
```nui
nui 1
layer finished
layer markings
namespace Front {
  point A = coordinate(x: 0, y: 0)
}
group FrontGeometry = Front::*
layout Pattern {
  place FrontGeometry(at: (0, 0), angle: 0, mirror: both)
}
print HomeA4(layout: Pattern, layers: [finished, markings], paper: a4, orientation: portrait, overlap: 10)
svg Preview(layout: Pattern, layers: [finished], margin: 5)
```

For a complete sewing-pattern sample with a label and `mirrorCopy`, see
[`examples/output-mirror-both.nui`](../../../examples/output-mirror-both.nui).

<!-- dsl-example: syntax-fragment -->
```nui
layout Name(scale: number) {
  place Group(origin: Namespace::Origin, at: (x, y), angle: 0, mirror: false)
}
```


A Layer's Canvas view visibility only changes the Canvas. Output Preview,
SVG, and PDF still follow the output declaration's Layer selection.

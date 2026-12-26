# Modules

An instance can reuse a previous explicit numeric argument of the same call,
for example `instance use = Sample(width: 100, height: .width * 0.5)`.
The initial `width` expression is resolved in the caller's normal scope and
its dependencies are preserved. A shorthand argument or omitted default
does not supply a call-local name.

Required and optional string parameters can supply a fixed `color` or `fill`
in a static Style inside the Module. See [Colors supplied by a Module caller](modifiers.md#colors-supplied-by-a-module-caller).

## Example instances

Open a Module definition file in the normal Canvas to work on trial instances.
Declare them in one top-level `example` block and edit their inputs in Source.
For preview-only dependencies, put the import directly in that block. The
[paired example files](../../../examples/example-import/a.nui) can open each
other's public Module in Canvas without loading the other file's example.
Download [both files](../../../examples/example-import/b.nui) into one folder.
Directly authored helpers use the muted theme color by default; Module
instance geometry keeps its normal Style. Optionally add a document-scope
Style list to the header, for example `example [Guide] { ... }`, to style
the helpers without changing the instance geometry.

<!-- dsl-example: compile-success -->
```nui
nui 1
export module Seam(width: number) {
  line Edge = segment(start: (0, 0), end: (width, 0))
  export { Edge: Edge }
}
example {
  instance Sample = Seam(width: 60)
}
```

The Canvas draws `Sample` at 60 mm. Importers instantiate `Seam` with their
own arguments. The trial instance is excluded from Output Preview, SVG, and PDF.

Reference Pick uses the Source location where the reference will be written.
Inside `Seam`, pick the displayed edge as `Edge`. Inside the example, pick
the same exported edge as `Sample.Edge`. Inside a Module, a picked input
can refer to the parameter that receives it. If more than one parameter
receives the same geometry, choose the intended parameter.

## Definition and instance

`module` defines a reusable, closed lexical body. `instance` creates a module
occurrence from that definition. A module never implicitly captures an outer
scalar, geometry value, namespace member, or loop binding; anything it needs must
be declared as a parameter. Definitions and instances are resolved in their
legal lexical scopes, and runtime dependencies use the document dependency
graph.

### Calculation-only instances

Use `const instance` when you want exported dimensions, points or paths from
another pattern piece without drawing that piece. It has the same argument,
scope, import, export and read-only instance-parameter rules as `instance`.

<!-- dsl-example: compile-success -->
```nui
nui 1
style Guide {
  width: 1px,
}
layer Draft
module Upper(width: number) {
  line Edge = segment(start: (0, 0), end: (width, 0))
  const Size: number = width
  export { Edge, Size }
}
const instance Previous[Guide] in Draft = Upper(width: 60)
line Current = from(source: Previous.Edge)
```

Only `Current` is drawn. It uses the 60 mm edge. The call does not compute
`Previous.Size` unless another expression reads it. Unused arguments and
defaults also skip evaluation. Syntax, name, type and cycle checks still apply.
If a needed value fails, all exports from that particular call are unavailable.
A separate call is independent.

Both `Guide` and `Draft` must resolve in the caller's scope.
`Previous.Edge#style#width` uses the usual Style inheritance and overrides.
Showing `Draft` does not draw the upstream edge. Use `if` or `for` to control
calls. The instance head accepts neither `enabled` nor `visible`.

For an imported definition, use the same qualified spelling as an ordinary
call, for example `const instance Previous = lib::Upper(width: 60)`.
Passing `Previous` to a parameter of type `instance lib::Upper` requests only
the public geometry that the receiving Module uses. Another definition with
the same name and exports cannot satisfy that parameter.

Calculation-only figures stay out of Layers, Canvas selection and SVG/PDF
output. Source value inspection and Reveal in Canvas can request an omitted
value when the target is unambiguous. The temporary result leaves the normal
drawing and output unchanged.

A namespace inside a Module can use a definition-root reference `::Name`
to avoid a nearer shadow. It works through arbitrarily many namespace segments
without capturing the caller's scope. The old `module::Name` syntax is invalid.

<!-- dsl-example: compile-success -->
```nui
nui 1
module Small(base: point) {
  point Shift = offset(from: base, dx: 5, dy: 0)
}
module Face() {
  point top = coordinate(x: 12, y: 4)
  namespace notch {
    instance top = Small(base: ::top)
  }
  export { top: ::top }
}
instance face = Face()
point Read = offset(from: face.top, dx: 0, dy: 2)
```

Module parameters may use scalar types, `point`, `line`, `path`, record types
(including exported imported types such as `seam::SeamSettings`),
or the immutable one-dimensional collection type `T[]` for any currently valid
non-array element type. The singular geometry interfaces are read-only inside
a module. Collection parameters and locals use the same source semantic owner
for literals and whole-value references; geometry arrays can be forwarded to
the existing list-taking constructions. See [Types](types.md).

Collection parameters, locals, and exports support the read-only numeric
property `.length`. An optional collection parameter must first be resolved
through the general optional-value operations before its length is read.

Collection parameters, locals, and exports can be indexed with the same
zero-based `collection[index]` expression as root collections. The index is a
normal typed number expression, and the result keeps the declared element type
and value identity. Optional collection parameters require optional-value
resolution before indexing. A non-finite, fractional,
negative, or out-of-range index is an evaluation error.

Module parameters use the general optional-value syntax `name: T?`. The older
`name?: T` spelling is rejected. `T?` is an ordinary immutable value of either
`T` or `none`: omission of a parameter without a default produces `none`, an
explicit `none` also produces `none`, and a supplied `T` is assignable to `T?`.
Resolve an optional value with `??`, an optional `match` using `none` and
`some <binder>`, an optional-result `if`, or `?.` where the result family
supports it. A direct use of `T?` where `T` is required is an error.

Defaults remain orthogonal to optionality. Existing default-eligibility rules
are unchanged: optionality does not make geometry, collection, or record
parameters default-eligible. For an eligible optional scalar such as
`height: number? = 10`, omission evaluates the default, explicit `none`
preserves `none`, and an explicit number is used as supplied. Scalar defaults
are evaluated in the module's parameter context and do not capture values from
the module's caller.

## Instance Styles

Place Style selectors before options or an explicit Layer:
`instance Use[Guide] in Finished = Shape()`. Selectors use
the caller's scope. The Module's body can declare its own Styles without
capturing caller Styles of the same name. See [Styles](modifiers.md#scope-and-instance-presentation).

## Arguments and exports

Module arguments are named and may be supplied in any order. A simple relative
reference may use same-name shorthand: `Foo(width)` means `Foo(width: width)`.
Only a single unqualified binding name is allowed in this form. Use explicit
`name: value` form for qualified references, properties, indexes, literals,
choice values such as `@left`, and compound expressions. Positional arguments
are not supported. Unknown, duplicate, missing, or mixed-style arguments are
errors.

A parameter of type `instance Face` reads public geometry from an existing
instance of that exact Module definition. For a qualified definition, write
`face: instance faceLib::Face`; for an instance inside a namespace, pass
`face: Parts::Front`. The caller's instance must be in the same Source, even
when the Module definitions are imported. Another Module with the same
published geometry is not a substitute.

Inside the receiving Module, use `face.Edge` or a geometry operand such as
`face.Edge#start`. The view does not copy geometry or create another instance.
Only published points, lines and paths are available; the view cannot change
them and cannot be stored, forwarded, or made optional.

Module body declarations are private unless listed in its single optional
`export { PublicName: internal::Name }` block. Entries can publish a named drawable
or an eligible named const, including geometry, scalar, Record, and collection values.
A required single `point`, `line`, `path`, `number`, `boolean`, `string`,
`number[]`, `point[]`, or nominal Record with ordinary number fields input can be published directly
under its own name or an explicit alias: `export { print_origin: base }`.
The slot retains the original typed input of each instance, creates no drawable,
and cannot be used to mutate the caller's geometry. Literal and immutable point
inputs remain readable as values. Primitive inputs can be read in ordinary
typed expressions; the public name does not allocate another scalar binding.
Specialized Style colors and Record constructor string slots still require
their own existing const publication proof. Direct Record publication supports
ordinary numeric fields (no computed fields), and direct collection publication
supports indexed reads and length, including an empty collection. Both retain
the input binding and ordered values without introducing another runtime value.
Optional/defaulted inputs and other collection types are not directly publishable.
An internal reference may traverse namespaces in the same Module with `::`.
For a simple unqualified name, `export { Edge }` is shorthand for
`export { Edge: Edge }`. Explicit and shorthand entries can be mixed;
qualified targets still need the explicit mapping. Public names are unique in
their own namespace; a declaration may appear only once.

A conditional point can be exposed as `PublicName?: NamespaceName::PointName`
when the point is inside a static namespace chain in the then branch of a
Module's direct `if`. The slot has type `point?`: each instance receives its
selected point or `none` when the branch is not selected. It creates no
drawable. A bad target or a failing selected point is an error. Use a
guarded geometry property or a typed optional alias.

<!-- dsl-example: compile-success -->
```nui
nui 1
module Piece(enabled: boolean, x: number) {
  point Always = coordinate(x: x, y: 0)
  if (enabled) {
    namespace colored {
      point Label = coordinate(x: x, y: 10)
    }
  }
  export { annotation?: colored::Label, regular: Always }
}
instance A = Piece(enabled: true, x: 10)
instance B = Piece(enabled: false, x: 20)
const OptionalLabel: point? = B.annotation
point ReadA = coordinate(x: A.annotation?#x ?? 99, y: 0)
point ReadB = coordinate(x: OptionalLabel?#x ?? 99, y: 0)
```

The conditional syntax cannot be used for a path, an else branch, a nested
conditional, or a loop. Ordinary `PublicName: InternalTarget`
entries keep their original visibility; invalid entries do not publish a
partial export table.

The right side of an explicit mapping can also be a geometry reference, such
as `Outline::Cut.top`, `Inner.Edge`, `Seam#start`, or `Stitch[index]#end`.
It has the same scope, stage, and `point` / `line` / `path` type as an ordinary
read at the export table. Indexes use the defining instance's evaluated
values. These exports do not add drawables and cannot be used as mutation
targets. An invalid selection does not fall back to another item. Use a typed
`const` to construct a new value or to widen a type explicitly; a scalar
attribute or a whole collection is not a direct geometry reference export.
An absent or empty block publishes nothing. The old `export` declaration prefix
is not used for Module members.

To declare and publish a const without repeating its name, put the declaration
inside the table. It remains in the Module's ordinary body scope. A complete
direct const may be followed by a newline or comma before the next entry;
mapping, shorthand, and Layer entries still require a comma when followed by
another entry.

<!-- dsl-example: compile-success -->
```nui
nui 1
module ThreadPalette() {
  export {
    const Ink: string = "#D0FBB2"
    const Shadow: string = "#6F2F00"
  }
}
instance Palette = ThreadPalette()
```

Renaming only the public or backing name of a direct const moves the
ordinary declaration just before the table and leaves an explicit mapping.
At the declaration the backing name is selected; an external use selects
the public name. The table entry retains its public documentation.

Publish a named Layer with `layer` on both sides of the colon, for example
`export { layer seam: layer Seam }`. Use `export { layer Seam }` when the
internal and public names match. The target resolves only in the Layer
namespace, even if a drawable has the same name; `default` cannot be published.
The public Layer and ordinary namespaces can share a name, such as
`export { Outline: Outline, layer Outline: layer Outline }`. A Layer selector
uses the Layer slot, and a value or drawable reference uses the ordinary slot.
A public Layer slot is not a value or drawable. It is available as an instance
selector in `print` and `svg` layer lists. The left side has its own public
identity; the right side still refers to the original Layer declaration.
Tools at the shared shorthand identifier select the internal declaration.
Renaming a public use or the backing name independently expands that entry
to an explicit mapping and preserves the other identity.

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
group PieceGeometry=Pieces::*
layout Pattern {
  place PieceGeometry(at: (10, 10))
}
svg FirstPiece(layout: Pattern, layers: [Pieces::A.seam], margin: 2)
```

An external reference uses `instance.PublicName`; an exported record field can
then be read with `.`, for example `front.measure.height`. When the instance
is inside a namespace, include that namespace prefix, for example
`Pieces::front.measure.height`; the record retains its original nominal type.
A Module instance may select Styles and a Layer; Source activity options are retired.

An explicit private-member reference reports a visibility diagnostic.
From an external use, Go to Definition opens the public entry’s left side.
Find References and Rename follow the public name at external uses, including
mutation selectors. Internal uses, including the right side of the export
entry, follow the backing declaration instead.

Module locals and exports may use the scalar, choice, geometry, and nominal-record
collection value-for form.
The source collection and the mapped result keep the Module's normal lexical,
privacy, and export rules. Each Module instance remaps the
immutable binder and body references independently, so one instance cannot
observe another instance's mapped members. Root consumers can read an
exported mapped collection's `.length` or index it normally. Nominal-record
maps preserve exact source/result record identity and evaluate each requested
record field lazily within the Module instance. Each instance keeps its own
binder and mapped body state.

Module collection locals and exports may also use collection-valued `if` and
exhaustive choice `match`. Each instance evaluates its own condition or
scrutinee and materializes only the selected collection branch, so `.length`,
indexing, and existing geometry consumers observe the instance-local result.

## Library modules

Use `export module` at the document top level to publish a Module from a `.nui`
library file:

<!-- dsl-example: compile-success -->
```nui
nui 1
export module Panel(width: number = 40) {
}
module Helper() {
}
```

The generic [file-import and cross-file name rules](syntax.md#file-imports-and-cross-file-names)
apply to Module libraries. An ordinary top-level `module` is private to its
defining document. Nested Module definitions are never file declarations, and
`export module` inside a Module body is rejected. Import a library with an alias
and call a public Module by its qualified name:

<!-- dsl-example: syntax-fragment -->
```nui
nui 1
import "./library.nui" as lib
instance front = lib::Panel(width: 60)
```

For a Module library, `export module` is the explicit public API. A file-level
`export lib::Panel` follows the generic re-export rule and preserves the
original public Module identity; it does not create a second Module declaration.
Private, missing, wrong-family, invalid, stale, or cyclic Module dependency
targets fail closed. Imported Module arguments are checked in the caller's
lexical context, while defaults, body names, private helpers, exports, and
nested calls remain owned by the defining document.

## Documentation comments

A `///` documentation group can document the following module definition, the
following parameter inside a module parameter list, or the following public
entry inside a Module's export block. Association is forward. Blank lines and
ordinary `//` or `/* ... */` comments do not break it, but intervening DSL code
or a declaration consumes or terminates the pending association; documentation
never jumps over code. Multiple groups for one declaration are concatenated in
source order. A trailing `///` on a declaration does not attach backward.

`/// @<locale>` starts an explicit locale section. Locale identifiers are
arbitrary supported IDs, not a fixed `en`/`ja` list. Repeated non-empty sections
for the same locale are concatenated in source order; empty sections are
ignored. Payload before the first explicit locale marker does not receive an
inferred locale. Malformed or locale-less documentation metadata is ignored and
does not make an otherwise-valid document fail compilation or evaluation.

The payload is source-semantic Markdown metadata. It does not change runtime
geometry, module arguments, or evaluation behavior.

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
/// @en
/// Creates a **marker** from an origin point.
/// @ja
/// 原点からマーカーを作ります。
module Marker(
  /// @en
  /// The marker origin.
  origin: point,
  /// @ja
  /// 表示用ラベル。
  label: string?
) {
  point InteriorTip = offset(from: origin, dx: 10, dy: 0)
  export {
    /// @en
    /// The exported **tip** point.
    Tip: InteriorTip,
  }
}
instance Front = Marker(origin: A)
```

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
module Marker(origin: point, label: string?) {
  point Tip = offset(from: origin, dx: 10, dy: 0)
  export { Tip: Tip }
}
instance Front = Marker(origin: A)
```

<!-- dsl-example: syntax-fragment -->
```nui
module Name(
  required: type,
  optional: type?,
  defaulted: type = value,
) {
  declaration
  export { PublicName: internalName }
}
```


## Show or hide a Module Layer

Use the Canvas Layers panel to show or hide a concrete Layer of an instance.
View visibility does not change its definition, a peer instance, or the
layers included in SVG and PDF. Formal output can select an exported public
Layer explicitly, independently of Canvas visibility.

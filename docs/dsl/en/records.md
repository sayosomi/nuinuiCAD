# Records

## Syntax

`record` defines an immutable, nominal, source-only value type. A record
definition is top-level and its fields use the shared immutable value types:

```text
record Name(
  field: type,
  optionalAtConstruction: type = initializer,
)
```

## Parameters and fields

For local numeric reuse, `Size(width: 100, height: .width * 0.5)` sets
`height` to 50. Only explicit, earlier, nonoptional numeric fields in that
constructor can be referenced, including when a constructor is chosen by
an `if` or `match` branch. Omitted defaults are not in scope.

Record constructors are named-only. A field has at most one explicit argument.
An explicit value (including `none` for `T?`) takes precedence over its default.
When omitted, the field uses its declared default; without a default, a `T?`
field uses ordinary `none` and any other field is required.

Fields may be scalar or `choice(...)`, `point`, `line`, `path`, a supported
one-dimensional collection such as `number[]`, `point[]`, or `Metadata[]`,
or another named record type. A default uses the same immutable value
expressions as an explicit argument of that type. Its names resolve where the
record was defined, not where the constructor is called. Every default is
statically checked, but only omitted fields select their default at runtime.
Defaults do not make the fields visible to each other as names.

For a file-scope record, a required string default can read a public string
const of a preceding palette instance in the same file, including an instance
of a saved imported Module. For example, define
`record ColorSet(ink: string = Palette.Tone)`, then use `ColorSet()`.
An explicit `ink` overrides it and resolves in the caller's scope.

<!-- dsl-example: compile-success -->
```nui
nui 1
const allowance: number = 7
record SeamSize(wide: number = allowance, narrow: number = 1)
const usual: SeamSize = SeamSize()
const wider: SeamSize = SeamSize(wide: 10)
const narrow: number = wider.narrow
```

A record definition's original defining-document identity is its nominal type
identity: two definitions with the same name and fields are still different types.

## Computed fields

A record body may declare read-only numeric fields with
`const name: number = expression`. They are read like other fields but cannot
be passed to a constructor. Inside these expressions, `self.field` refers to
the current instance. Computed fields may depend on other computed fields
regardless of declaration order; cycles are errors. Other names use the record
definition's scope, including when the type is used from a saved import.

<!-- dsl-example: compile-success -->
```nui
nui 1
record SeamSize(wide: number = 7) {
  const doubleNotch: number = self.notchHeight * 2
  const notchHeight: number = self.wide + 5
}
const usual: SeamSize = SeamSize()
const wider: SeamSize = SeamSize(wide: 10)
const usualHeight: number = usual.notchHeight
const widerDouble: number = wider.doubleNotch
```

## Sharing types between saved documents

A top-level `export record` publishes a type. A plain `record` remains private.

<!-- dsl-example: compile-success -->
```nui
nui 1
export record SeamSettings(width: number, cornerAngle: number)
```

Save that definition in `seam.nui`. In another saved document, qualify both the
type and its constructor with the import alias. Keep value references bare.

<!-- dsl-example: syntax-fragment -->
```nui
nui 1
import "./seam.nui" as seam
const s: seam::SeamSettings = seam::SeamSettings(width: 5, cornerAngle: 45)
const width: number = s.width
```

A facade can write `export seam::SeamSettings`; downstream constructors and
Module arguments still use the original type. Different files' same-shaped
records remain incompatible. Qualified types work in fields, Module parameters,
locals and exports, and legal optional/array forms such as `seam::SeamSettings?`
and `seam::SeamSettings[]`. The existing one-dimensional and optional wrapper
rules apply. Imports use saved dependency contents, and never publish private
or transitive names implicitly. See [Modules](modules.md) for value forwarding.

## Description and access

Record values and nested members are immutable `const` values. Declare one with
a record name and a named-field constructor, or copy an existing whole record
with `name`. Read a field with `.`, and continue member access through nested
records, collection indexing, and geometry properties where those properties
are supported. Export the record from a module when callers need it. A module
parameter or export must use the exact nominal record type; see [Modules](modules.md).

A literal-selected record member in an array-valued field can supply scalar
constructor fields before the resulting record is passed to a Module. This also
applies to imported nominal records and wrappers whose only field is an array.
Renaming a public Module preserves the original identity of its record types.

<!-- dsl-example: compile-success -->
```nui
nui 1
record Pair(
  x: number,
  label: string,
)
const first: Pair = Pair(
  x: 10,
  label: "first",
)
const second: Pair = first
const name: string = first.label
```

Geometry, collection, and nested record fields use the same named constructor
form:

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
point B = coordinate(x: 10, y: 0)
const outline: path = polyline(points: [(0, 0), (10, 0)], closed: false)
const vertices: point[] = [A, B]
record Metadata(label: string)
record Piece(
  outline: path,
  points: point[],
  metadata: Metadata,
)
const piece: Piece = Piece(
  outline: polyline(points: [(0, 0), (10, 0)], closed: false),
  points: vertices,
  metadata: Metadata(label: "front"),
)
const label: string = piece.metadata.label
```

## Value-producing control flow

Record values may use the shared scalar value-producing `if` and exhaustive
`match` forms. The declaration's record type is nominal: every branch or arm
must resolve to the exact same record definition, even when another record has
the same fields.

<!-- dsl-example: compile-success -->
```nui
nui 1
record Pair(
  x: number,
  label: string,
)
const fallback: Pair = Pair(x: 2, label: "right")
const flag: boolean = true
const side: choice(left, right) = @left
const selected: Pair = if (flag) {
  Pair(x: 10, label: "left")
} else {
  fallback
}
const matched: Pair = match side {
  @left => Pair(x: 11, label: "left")
  @right => fallback
}
const x: number = selected.x
```

The condition or scrutinee is checked by the ordinary scalar expression
analyzer. Both record branches are resolved and typechecked, while runtime
evaluates the condition or scrutinee first and evaluates only the selected
record leaf. Record leaves may be constructors, whole-record references, or
supported statically indexed members of a nominal record collection. Optional
values use the same immutable value model, including branch-local
`none`/`some <binder>` matches.

## Collection value-for

Nominal-record collections support the same lazy, value-producing `for` form as
scalar, choice, and geometry collections. The source and result element types
must be exact nominal record identities. The binder has the source record type
and is visible only in the body. A requested result member evaluates only its
corresponding scalar field body.

<!-- dsl-example: compile-success -->
```nui
nui 1
record Pair(
  x: number,
  label: string,
)
const first: Pair = Pair(x: 1, label: "one")
const second: Pair = Pair(x: 2, label: "two")
const pairs: Pair[] = [first, second]
const shifted: Pair[] = for item in pairs { Pair(x: item.x + 10, label: item.label) }
const selected: Pair = shifted[1]
const selectedLabel: string = selected.label
```

The map preserves source order, duplicates, and empty-source cardinality.
Record collection `.length` does not evaluate field bodies, and indexing is
zero-based with the normal runtime bounds checks. Nested arrays remain
unsupported.

A collection-valued field on a selected record can be indexed with the same
zero-based collection rules. The first index selects the record; the second
selects an item from that record's field contents:

<!-- dsl-example: compile-success -->
```nui
nui 1
record Bundle(xs: number[])
const source: Bundle = Bundle(xs: [3, 5])
const values: Bundle[] = [source]
module Read(items: Bundle[]) {
  const mapped: Bundle[] = for item in items { item }
  const first: number = mapped[0].xs[0]
  const second: number = mapped[0].xs[1]
  export { first: first, second: second }
}
instance Use = Read(items: values)
```

## Notes

Record values group immutable data; they do not become geometry elements or a
general-purpose object type. Optional record Module parameters use the same
ordinary `T?` value model as other Module parameters and must be resolved
before a required record value is read.

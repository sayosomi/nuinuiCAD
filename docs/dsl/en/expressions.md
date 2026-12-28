# Expressions

Expressions are typed and checked at the place where they are used. There is
no implicit conversion between numbers, strings, booleans, choices, or
geometry. References resolve in the legal lexical namespace; a reference
outside the scope, or a reference to a disabled or invalid value, is a
diagnostic. Required dependencies are scheduled through the dependency graph.

## Operators

Numeric expressions support `+`, `-`, `*`, `/`, `%`, and `^`. Comparisons are
`<`, `<=`, `>`, and `>=`; equality uses `==` and `!=`. Logical expressions use
`and`, `or`, and `not`. Comparisons and equality require compatible operand
types and return `boolean`; equality does not coerce its operands. With two
`string` operands, `+` concatenates them in order: `"A" + "B"` is `"AB"`.
Mixed number/string operands are a type error, and numeric addition is
unchanged.

Remainder `%` shares multiplicative precedence with `*` and `/`, is
left-associative, and is a remainder rather than a percentage. Exponentiation
`^` is right-associative and binds more tightly than unary signs. Thus
`2 ^ 3 ^ 2` is `512`, `-2 ^ 2` is `-4`, and `-5 % 3` is `-2`.

The coalescing operator `lhs ?? rhs` has the loosest binary precedence. The
left side must have type `T?`; a present value is returned without evaluating
the right side, while `none` evaluates the right side. A right side assignable
to `T` produces `T`. When both sides have the same optional scalar type `T?`,
the result is also `T?`. Optionality is the canonical
immutable value type used by scalar expressions; it is not a Module-only slot
flag.

The reserved `none` literal is legal only in an expected optional type, such as
`const note: string? = none`. It has no independent scalar or choice type and
cannot be authored as a `choice(...)` option. In `==` or `!=`, the other
operand supplies that type when it is an optional scalar. For example,
`color != none` works for `color: string?`, but `none == none` has no type
to use. Repeated optional suffixes such as
`T??` are invalid.

A choice value is written `@option`, while the option names in a
`choice(left, right)` declaration remain unprefixed. Choice `match` arms also
use `@option`; optional `none` and `some <binder>` arms remain unprefixed.

Value-producing `if` expressions may omit `else` only when the expected result
type is optional. The omitted branch is the ordinary `none` value of that type;
a non-optional value-producing `if` still requires an explicit `else`.

An optional value uses an exhaustive `none`/`some <binder>` match:

<!-- dsl-example: compile-success -->
```nui
nui 1
const label: string? = "front"
const text: string = match label { none => "no label" some value => value }
```

The binder is branch-local and has the underlying non-optional type. Optional
matches use the same lazy result families as choice matches, including scalar,
geometry, nominal-record, and one-dimensional collection values.

### Optional member access

Use `?.` for an ordinary Record or collection member, and `?#` for a
geometry property, when the receiver is optional:

<!-- dsl-example: compile-success -->
```nui
nui 1
const present: path = polyline(points: [(0, 0), (10, 0)], closed: false)
const outline: path? = present
const outlineLength: number? = outline?#length
```

For an optional receiver `T?` and an ordinary member result `U`, the result is
`U?`. A `none` receiver produces `none` and does not evaluate the underlying
member read; a present receiver reads the same member or property as ordinary
access. If that result is already optional, propagation is flattened to the
same single `U?` layer. Optional chaining does not unwrap a value for ordinary
`.` or `#` access, and it does not create members that the underlying value does not
already expose. This includes existing nominal record fields, geometry
properties, and collection properties such as `length`; for example,
`piece.outline?#length` first reads the Record field with `.`, then reads
the optional geometry's length with `?#`.

The canonical lowercase numeric constant `pi` is available wherever a number
operand is valid. It follows the ordinary number-literal path; `PI` is not an
alias, `pi()` is not a function call, and `pi` cannot be declared as a user
binding.

Division or remainder by zero, invalid numeric operations, and non-finite
numeric results are evaluation errors. Examples include `0 ^ -1`, a negative
input to `sqrt`, and a non-integral real result such as `(-1) ^ 0.5`.

## References and properties

A bare `name` reads a declaration in the current scope. `Namespace::name`
traverses a lexical namespace, and `lib::name` selects an imported declaration.
`instance.name` reads a Module export, `Copy.Part` selects a named part,
and `value.member` reads an ordinary Record or collection member.
`geometry#property` reads a geometry attribute. Collection values expose the read-only numeric
property `length`; it counts authored members, including duplicates, after
whole-value aliases are resolved. Reads resolve to the selected immutable value
or captured prefix. Hidden geometry remains readable; disabled, failed, or unavailable
geometry is unavailable.

Collection `.length` is also available directly in numeric construction inputs.
For a collection-valued conditional, it reads the current selected branch's
cardinality without evaluating the unselected branch.

Generated drawable occurrences from a `for` statement use an explicit
zero-based occurrence suffix after the resolved source reference:
`Mark[0]` or `Mark[i]`. The bracket expression is a typed numeric scalar;
it must be finite, integral, non-negative, in range, and available at the
reference position. A property follows the occurrence suffix, for example
`Mark[1]#length`. The brackets are not part of a qualified `::` path and are
never recovered from a generated runtime id. A source/template drawable has
one ordered occurrence collection across its materialized loop instances;
nested loops retain their occurrence paths. Bare `Mark` is valid only when
exactly one occurrence is available, so it cannot silently select occurrence
zero when several exist. The same authored occurrence spelling is used for
geometry targets, scalar geometry-property reads, and generated-candidate
insertion.

Use `Mark[2].loop.i` to read the actual iteration binder `i` that generated
the selected drawable, rather than the occurrence number. In nested
statement-for loops, each enclosing named binder is available with its
original value type. Normal Record fields, geometry attributes and optional
access follow the binder's type (for example, `Mark[1].loop.item#x` for a
point binder). The receiver must be the original generated drawable, not an
alias or a public member of another Module instance. Inside a Module, these
references are private to its definition. A bare receiver is legal only for
a unique occurrence; unexecuted occurrences and unavailable values are
reported instead of substituted.

### Point offsets

Use `P + (dx, dy)` to add a coordinate offset, or `P - (dx, dy)` to subtract
both components. The result is a point value, not a new drawable. It follows
the source point if that point changes.

<!-- dsl-example: compile-success -->
```nui
nui 1
point Origin = coordinate(x: 100, y: 50)
const Shift: number = 5
const Shifted: point = Origin + (Shift, -10)
text Label = label(text: "close", anchor: Origin - (10, -10), size: 3)
```

`Shifted` is (105, 40); the label anchor is (90, 60). Offsets use the same
millimetre units and Y-up axes as `offset(from: ..., dx: ..., dy: ...)`.
The two components are numeric expressions, not a standalone tuple.

### Call-local numeric arguments in geometry constructions

A leading dot reuses an earlier, explicitly written numeric argument in the
same drawable or pure geometry construction. The selected signature defines
the eligible arguments. The earlier expression keeps its dependencies;
omitted defaults, forward references, and arguments from another call are
not available. Parenthesized arithmetic keeps the same scope. Each
`knot(...)` has its own scope for `angle`, `incoming`, and `outgoing`.
In a Bezier's direct `intermediates` list, these three fields may also refer
to the parent's `startAngle`, `startLength`, `endAngle`, or `endLength`
when the argument is explicitly supplied once and written before the list.
For example, `incoming: .startLength, outgoing: .incoming` shares the
parent length without copying its value. Each knot sees those same eligible
parent arguments independently; it cannot read a sibling knot's arguments.
Calls nested inside a knot field do not inherit the parent or knot scope.

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 30, y: .x * 2)
point B = offset(from: A, dx: 10, dy: .dx * 2)
```

### Call-local arguments in other named calls

Module instances, record constructors, and named-only builtins can refer to an
earlier explicitly supplied `number` argument in their own call. Use the
leading dot in an expression, such as
`spreadAngle(length: 100, spread: .length * 0.1)`. The written argument order
controls visibility, not the signature order. Shorthand, omitted defaults,
optional or nonnumeric slots, and duplicate labels cannot supply a value.
An inner call does not see a surrounding call's arguments.

### Construction-input members

An accessible geometry declaration exposes supported construction inputs
through a dedicated `input` member namespace. For a geometry-valued input,
the declared interface remains `point`, `line`, or `path`:

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
point B = offset(from: A, dx: 10, dy: 0)
point C = offset(from: B#input#from, dx: 5, dy: 0)
```

An explicitly supplied numeric argument can also be read as a `number`:

<!-- dsl-example: compile-success -->
```nui
nui 1
line Center = segment(start: (0, 0), end: (100, 0))
point Lower = onLine(from: Center#end, distance: 5)
point Upper = onLine(from: Center#end, distance: Lower#input#distance + 28)
```

Here `Upper` uses a distance of 33. Editing the original `distance: 5` to
`distance: 10` changes that to 38, without editing `Upper`. The same rule
works for an authored formula: it is evaluated using the original author's
scope and dependencies. `Lower#input#distance` is not `Lower#distance`, and
does not depend on `Lower` being visible or enabled or on its final geometry.

Write an index to identify a supported generated occurrence, for example
`Mark[0]#input#dx` when `Mark` explicitly supplies `dx`. The owner is resolved
lexically before the argument name is checked. Inside a Module, ordinary
drawable inputs can be used within that Module's scope; exporting the drawable
does not expose its construction inputs to the caller.

`B#input` is incomplete. An unknown argument, an argument of an unsupported
type, and an omitted numeric argument are distinct errors. Boolean, string,
choice, collection, record, transformation, gate, and style inputs are not
reflected, and omitted numeric defaults are never exposed. The usual
dependency and cycle checks still apply. Formatting and source-backed
edits preserve the authored member spelling. In VS Code, hover the numeric
member to see the authored expression or use Go to Definition to find the
argument.

## Geometry and collection properties

Ordinary geometry property reads expose numeric computed properties and
schema-declared choices. The separate [effective Style reads](modifiers.md#reading-effective-style)
can also return strings or an optional fill. A line can expose measurements such as `#length`,
while an arc's `#direction` is a choice whose exact type is documented by the
construction. Bezier intermediate points use 1-based current traversal
indexes: each proven index exposes `#x`, `#y`, `#incomingHandleAngleDeg`,
`#incomingHandleLength`, `#outgoingHandleAngleDeg`, and
`#outgoingHandleLength`. These handle values come from the current evaluated
cubic controls at the join, in Y-up degrees and millimetres; a zero-length
handle uses the opposite finite direction when available, and both angles are
unavailable when both handles are zero. String and boolean element properties
are not general scalar geometry-property reads. A property must also be valid
for the value's interface and available at the read position.

Line and path values, including named `transformCopy` parts, expose
endpoint coordinates as `#start#x`, `#start#y`, `#end#x`, and `#end#y`
alongside `#length`, `#startAngleDeg`, and `#endAngleDeg`.

For every implemented one-dimensional collection type (`number[]`, `string[]`,
`boolean[]`, `choice(...)[]`, `point[]`, `line[]`, `path[]`, and nominal-record
arrays), `.length` is a read-only `number`. Empty literals have length `0`; a
non-empty literal counts every authored member in order, including duplicates.
Whole-value aliases and Module collection parameters/exports preserve the same
cardinality. Optional Module parameters must be resolved through the general
optional-value operations before `.length` is read.

Declared collections also support first-class zero-based indexing:
`collection[index]`. The index is a normal typed numeric expression, so both
`marks[0]` and `marks[index + 1]` are valid. The result has exactly the
collection element type, including nominal record identity. Order, duplicates,
aliases, and pure geometry value identity are preserved; indexing does not
create a drawable element identity, and nested arrays remain unsupported.
Root values, aliases, Module parameters, locals, exports, qualified exports,
and cross-document exports use the same lexical and export rules as
whole collection references. An optional collection parameter needs
optional-value resolution before indexing.

The index must evaluate to a finite integer from `0` through one less than the
collection length. Negative, fractional, non-finite, or out-of-range indexes
are evaluation errors. Runtime validation is authoritative for dynamic
indexes, and never clamps, wraps, coerces, or fabricates a value.

An `if`, exhaustive choice `match`, or exhaustive optional `match` can produce a collection value when all
branches or arms have the same declared one-dimensional collection type. The
selected branch determines `.length` and indexed values; different branches
may have different cardinalities. The condition or scrutinee is evaluated
first, and the unselected branch or arm remains lazy. Collection values keep
their element identity, including geometry assignability and nominal-record
identity.

<!-- dsl-example: compile-success -->
```nui
nui 1
const marks: number[] = [10, 20, 30]
const index: number = 1
const selected: number = marks[index + 1]
```

## Function calls and interpolation

Operators separate identifiers even without whitespace. In a label,
`${n+3}` and `${n + 3}` both add 3 to `n`.

Builtin calls use a bare function name followed by typed expressions in
parentheses. Calls may be nested. Existing builtins are positional except for
the named-only `spreadAngle`; see [Builtins](builtins.md) for signatures and
semantics. Named-only calls may reorder their named arguments, but positional
and named arguments cannot be mixed.

Text templates use `${...}`. A hole may evaluate to a string, number, or
boolean. Booleans render as lowercase `true` or `false` inside a template;
that rendering rule is local to templates and is not a general implicit
conversion. A choice must first be converted with `string(...)`.
Typed boolean holes can compare available geometry properties directly, such
as `${Arc#direction == @clockwise}`; the result renders as `true` or `false`.

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
point B = coordinate(x: 100, y: 0)
line AB = segment(start: A, end: B)
const length: number = AB#length
const twice: number = length * 2
text note = label(text: "length=${length}", anchor: A, size: 3)
```

In a label, an outer concatenation can mix string expressions and quoted
templates. Each direct quoted fragment may have its own interpolation holes.
Ordinary expression precedence and short-circuiting still apply: a present
optional value in `value ?? "A" + "B"` skips the whole fallback. A source break
between fragments inserts nothing into the label; use `\n` for a displayed
new line. Within a label's interpolation hole, the expression may span
multiple source lines, for example:

<!-- dsl-example: compile-success -->
```nui
nui 1
const length: number = 100
const twice: number = length * 2
point A = coordinate(x: 0, y: 0)
text note = label(text: "length=${
  length
  + twice
}", anchor: A, size: 3)
```

Those line breaks only separate expression tokens; they add no displayed
characters. Literal text outside a hole, including ordinary quoted strings,
cannot contain physical source line breaks. Concatenation does not add
interpolation to ordinary `const` strings.

<!-- dsl-example: compile-success -->
```nui
nui 1
const title: string = "Width"
const width: number = 120
text note = label(
  text: title + ": ${width} mm\n" +
        "Front",
  anchor: (0, 0),
  size: 3,
)
```

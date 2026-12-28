# Control flow

Control-flow blocks preserve authored order and introduce lexical scopes. A
`namespace` creates a pure lexical scope, and named members can be
reached through a qualified namespace path such as `Front::Hem`, subject to
the usual lexical rules. `if` and `for` create unnamed
lexical scopes; their children have no user-visible `::` path and follow the
normal block-scope rules. Modules are closed scopes: callers can reach only
public names in the Module’s `export { … }` block, through an instance path such as `front.Hem`.

```text
namespace Front {
  ...
}

if (condition) {
  ...
} else {
  ...
}

for i in range(min: 0, max: 2, step: 1) {
  ...
}
```

The `if` condition is a boolean expression. Its true branch is evaluated when
the condition is true; an `else` branch, when present, is evaluated otherwise.
The branches are separate scopes, and a declaration in one branch is not
available in the other.

The `for` iteration variable is an immutable, body-only `number` binding and is
referenced as `i` in typed expressions. `min`, `max`, and `step` are required
numeric expressions. The range is ascending only: `min` must be less than or
equal to `max`, and `step` must be greater than zero. Values are generated as
`min + n * step` while they are less than or equal to `max`; the final value is
never clamped to `max`, so `max` is included only when the sequence reaches it
exactly. Equal bounds produce one value, and a step larger than the interval
still produces `min` once. Invalid, non-finite, or over-limit ranges are
evaluation diagnostics. The canonical spacing is `range(min: ..., max: ...,
step: ...)`. The variable is not added to the surrounding scope.
Generated drawables use the same effective Layer and evaluated occurrence
rules as other drawables. There is no separate for-display option:
`showGenerated` is not a valid argument.

### Immutable carries

A statement-for may iterate either an ascending range or an existing
one-dimensional collection. Range binders have type `number`; collection
binders have the collection's exact element type, including scalar, choice,
geometry, and nominal-record values:

<!-- dsl-example: compile-success -->
```nui
nui 1
const values: number[] = [1, 2, 3]
for item in values carry total: number = 0 {
  next total = total + item
}
text Result = label(text: "${total}", anchor: none, size: 3)
```

Each `carry name: Type = initializer` is one immutable binding with two
lexical views. Inside an iteration, `name` is the value at that iteration's
start. After the loop, `name` is the final escaped value. The initializer is
also the result for an empty range or collection. Each carry must have exactly
one `next name = expression` in its owning loop. All `next` right-hand sides
are evaluated against the same iteration-start snapshot, so swaps and other
multiple-carry updates are simultaneous:

<!-- dsl-example: syntax-fragment -->
```nui
for i in range(min: 0, max: 1, step: 1)
  carry a: number = 1
  carry b: number = 2 {
  next a = b
  next b = a
}
```

`next` belongs to the nearest statement-for carry scope. An inner loop cannot
target an outer carry directly. Propagate state through an inner carry
initializer and use the inner carry's final escaped value in the outer loop's
own `next` expression. Carry values support the accepted immutable scalar,
choice, geometry, collection, and nominal-record families; geometry properties
materialized during the iteration may feed a `next` expression.

Drawable declarations inside a `for` create ordered runtime occurrences under
their source/template declaration. Use `Name[index]` to address one
occurrence, where `index` is a finite, integral, non-negative numeric
expression; `Name[index]#length` reads the length of a line-like occurrence.
Nested statement-for expansions preserve the complete occurrence path. A bare
`Name` is accepted only when exactly one occurrence is available and otherwise
reports an unavailable/ambiguous occurrence rather than choosing zero.

A nested statement-for may not reuse the name of an enclosing statement-for
binder. Sibling loops may reuse a name, and a separate value-producing for
retains its original lexical rules. To read an iteration's binder from a
generated drawable, use `Name[index].loop.binder`; see
[Expressions](expressions.md).

A geometry collection binder may supply `from(source: item)` inside its
statement-for body. Each iteration materializes the current collection member
as a separate drawable occurrence. For a mapped collection, this is the mapped
geometry, with the map's source order and duplicates preserved.

Containers inherit their ancestors' `enabled`/`visible` gates and Styles. A
disabled container prevents child evaluation and later references; a hidden
container still evaluates children but does not draw them. See [Styles](modifiers.md).

<!-- dsl-example: compile-success -->
```nui
nui 1
const show: boolean = true
namespace Front {
  point A = coordinate(x: 0, y: 0)
}
if (show) {
  point B = coordinate(x: 10, y: 0)
}
for i in range(min: 0, max: 1, step: 1) {
  point Notch = coordinate(x: i * 10, y: 5)
}
```

The following is a non-executable shape for an optional branch.

<!-- dsl-example: syntax-fragment -->
```nui
if (condition) {
  declarations
} else {
  declarations
}
```

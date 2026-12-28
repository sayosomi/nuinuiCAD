# nuinuiCAD DSL Reference

This is the user-facing reference for the implemented `nui 1` language used by
nuinuiCAD. It explains the source language, its deterministic evaluation model,
and the geometry and output declarations that are currently available. The
`.nui` source text is the canonical document representation.

## Language-wide rules

- Lengths and coordinates are expressed in millimetres. Drafting coordinates
  use Y-up: positive Y is upward.
- The first meaningful statement is `nui 1`. Other nui major versions are not
  part of the implemented language.
- Legal declarations are resolved by lexical scope and evaluated through the
  compiler's dependency graph. Unrelated source positions do not impose order;
  missing, unavailable, invalid, and cyclic dependencies remain diagnostics.
- Every element and container has `visible`, `hidden`, or `disabled` activity.
  Visible values evaluate and draw, hidden values evaluate and can be
  referenced but do not draw, and disabled values do not evaluate or become
  available to later references.
- Ordinary references use bare names. Use `::` to traverse lexical namespaces
  (Groups and import aliases), `.` for public Module exports, named generated
  parts, record fields, and collection members, and `#` for geometry
  properties. For example, `Front::Sleeve.hem#length` reads the length of a
  public Module edge. Choice values use `@option`; option names in
  `choice(...)` declarations remain unprefixed.
- Arguments are normally written as `name: value`, separated by commas. A
  trailing comma is accepted in multiline calls. The generated catalogs on
  the construction and builtin pages own exact signatures and parameter
  metadata; the prose around them explains behavior and restrictions.

## Reference map

- [Syntax](syntax.md) — document structure, comments, names, and lexical scope.
- [Types](types.md) — scalar, geometry, array, and record types.
- [Expressions](expressions.md) — literals, operators, references, and
  interpolation.
- [Declarations](declarations.md) — immutable `const` declarations.
- [Constructions](constructions.md) — geometry constructions, transformation
  recipes, and
  their argument behavior.
- [Control flow](control-flow.md) — groups, conditions, ranges, and immutable carries.
- [Modules](modules.md) — module definitions, instances, parameters, and
  exports.
- [Records](records.md) — nominal source-only record values.
- [Styles](modifiers.md) — drawing Styles and property-wise cascade.
- [Output](output.md) — sewing declarations, layouts, print output, and SVG output.
- [Builtins](builtins.md) — scalar and geometry measurement functions.

Reference identities in the linked pages are stable language-neutral metadata.
They are not derived from English headings and can be reused by another
localized reference tree. Generated tables remain machine-owned; edit the
surrounding explanations when the user-facing wording needs improvement.

<!-- dsl-example: compile-success -->
```nui
nui 1
point A = coordinate(x: 0, y: 0)
point B = coordinate(x: 100, y: 0)
line AB = segment(start: A, end: B)
```

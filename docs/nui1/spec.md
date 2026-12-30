# nui1 language specification

## Status and scope

`nui1` is the implemented and final language contract. The production parser,
compiler, source editor, and document format now accept `nui 1` only. This
document is the normative language contract and source of truth for the
completed nui1 migration.

The migration is a destructive replacement. nui1 does not accept ambiguous nui3
compatibility syntax, and the project has no nui3 compatibility parser,
converter, importer, or migration wizard. `docs/dsl.md` documents the
implemented nui1 language.

Each persisted document remains one `.nui` source-text file. Source text is the
durable source of truth, and source edits preserve statement-level identity and
user layout.

## Highest-level principles

The following principles are normative and apply to every nui1 feature:

1. Legal declarations are resolved by lexical ownership independent of unrelated
   source position. Required nodes are evaluated in canonical dependency order;
   dependency cycles are diagnostics. Only same-owner transformation recipe
   order remains authored source order.
2. Ordinary value references use bare lexical names. Choice values use `@option`
   and require a concrete expected or inferable `choice(...)` type.
3. Every value has a type.
4. `{}` creates a lexical scope.
5. `::` traverses a lexical namespace, `.` selects a public or data member,
   and `#` selects a geometry attribute. These roles are not interchangeable.
6. nui1 does not perform implicit dependencies or implicit capture. The compiler
   schedules explicit required dependencies through its canonical dependency
   graph; unrelated source positions do not impose evaluation order.

These rules are language semantics, not formatter preferences or implementation
options.

## Version

The language version is:

```text
nui 1
```

The parser and compiler must not design an ambiguous compatibility grammar that
accepts both nui3 and nui1 spellings. The final supported document format is
nui1, and it is the current production format.

## Logical statements and multiline expressions

The language remains line-oriented. Open parentheses and brackets retain their
existing multiline rules. In a `const` initializer or `next` right-hand side,
parentheses are also optional for these line breaks:

- Immediately after the declaration's `=`.
- Immediately after a binary operator whose left operand is complete.
- Before a binary operator following a complete expression, only when the new
  line's leading horizontal whitespace matches or extends the owning declaration
  line's exact whitespace prefix. Compare spaces and tabs literally, without
  expanding them to virtual columns; compare with the declaration, not the
  preceding continuation line.

The binary operators are `+`, `-`, `*`, `/`, `%`, `^`, `<`, `<=`, `>`, `>=`,
`==`, `!=`, `??`, `and`, and `or`. Word operators require token boundaries.
Leading `+` and `-` following a complete expression are binary operators;
unary operators do not themselves introduce continuation. Existing precedence,
associativity, type legality, lexical scope, and dependency semantics are
unchanged. The expression must have the same meaning as its one-line form.

Trailing `//` comments, intervening ordinary comment-only lines, and closed
`/* ... */` comments do not interrupt continuation when there is no blank
line. Comments remain in authored source, outside expression tokens. A blank
physical line or `///` documentation comment terminates bare continuation;
documentation retains forward attachment to the next eligible target. Existing
open-delimiter and dedicated `if`/`match`/`for` value-flow containment rules take
precedence and are not relaxed.

Independent statement keywords, structural braces, a standalone `=`, an
incomplete operator, or an unknown statement-leading fragment must not be
absorbed into an unfinished right-hand side. Report the incomplete expression
at its own source range and preserve subsequent independent statements for
parsing and recovery. Invalid documents retain the existing fail-closed
compilation/evaluation policy. Physical/logical mapping excludes comments and
synthetic separators from editable source spans; diagnostics, completion,
folding and source-preserving edits use the same logical boundaries.

## Multi-document imports

Each `.nui` source file is an independent ordinary `nui 1` document. Documents
are not concatenated. A file may import another `.nui` document with an
import at the root or directly inside its single anonymous root `example` block:

```text
import "./path/file.nui" as alias
```

Imports require an alias and participate in the importing document's legal
lexical scope. An example import is visible only in that example and its
lexically reachable child scopes. It may shadow a root alias, but does not
participate in root re-exports or Module bodies. Imports are not declarations
inside namespace, control-flow, or Module bodies. An import path is an importer-relative `./...` or `../...` filesystem path that
must end in `.nui`. nui1 does not provide package search, URL imports,
absolute-path imports, or extension inference.

An import alias participates in the ordinary lexical namespace of the importing
document. Value references traverse the alias with `::`:

```text
alias::Name
```

Only the imported document's explicit public API is available through its alias.
Nested imports are supported, but names from a nested dependency are not
transitively visible; each importing document must import a dependency it uses.
A generic file-level re-export uses:

```text
export alias::Name
```

This re-exports the original declaration identity and does not create a second
declaration. nui1 has no rename-style re-export form and no export-all form.
Semantic and source identity across files is document-qualified, so declarations
with the same name in different documents remain distinct.

Imported dependency semantics use saved disk contents as their authority. A
dirty open dependency buffer does not change the importing document. Missing,
unreadable, invalid, stale, or cyclic dependencies fail closed; the importer
does not use last-good imported semantics.

The Rust evaluator does not parse, load, or resolve `.nui` imports. The
TypeScript source-semantic multi-document layer owns this import foundation and
supplies the resolved document-qualified semantics to its consumers.

## Module documentation comments

Module documentation is an optional source-semantic metadata layer for Module
definitions, Module parameters, and exported declarations in the same `.nui`
source file. It does not alter runtime geometry, evaluation, mutation, or
materialization semantics.

### Documentation comment marker

Only `///` has semantic documentation meaning. It is the documentation subset
of the existing `//` line-comment lexer path; no second comment lexer is
introduced.

- `// ...` remains an ordinary non-semantic line comment.
- `/* ... */` remains an ordinary non-semantic block comment.
- `/// ...` is a documentation comment payload line.
- `#` is ordinary source text, not a nui1 comment marker.
- A trailing same-line `///` does not attach backward to the preceding
declaration.

### Locale sections

A documentation block may contain explicit locale sections selected with
`/// @<locale>`:

```nui
/// @ja
/// ポケットを生成する。
///
/// **縫い代**は含まない。
/// @en
/// Creates a pocket.
///
/// Does not include **seam allowance**.
module Pocket(
  /// @ja
  /// ポケットの幅。
  /// @en
  /// Pocket **width**.
  width: number,
) {
  point Reference = coordinate(x: 0, y: 0)
  export {
    /// @ja
    /// 公開された基準点。
    /// @en
    /// Exported **reference point**.
    Public: Reference,
  }
}
```

Locale identifiers are not restricted to `ja` / `en`; VS Code-style values such
as `fr`, `de`, and `pt-br` are preserved as authored. Locale marker lines are
metadata and are not part of the Markdown payload.

For one target:

- repeated non-empty sections for the same locale concatenate in source order;
- empty locale sections are ignored;
- empty `///` payload lines inside a locale section preserve a Markdown blank
  line;
- payload before the first explicit locale marker has no implicit locale;
- malformed or locale-less documentation is treated as absent documentation and
  does not make an otherwise-valid nui1 document invalid.

### Attachment semantics

Documentation attaches forward to the next applicable declaration using the
existing physical source information and semantic identity owners.

- Documentation before a Module definition attaches to that Module definition.
- Documentation inside a Module parameter list attaches to the next parameter.
- Documentation inside a Module export block attaches to the next public entry, not its target declaration.
- Blank lines do not break attachment.
- Ordinary `//` / `/* ... */` comments do not break attachment.
- Multiple documentation groups before one target are combined in source order
  when no real DSL code/declaration intervenes.
- Intervening real DSL code/declaration consumes or breaks the pending
  association; documentation does not skip over real code to reach a later
  target.
- Trailing same-line documentation does not attach backward.

Documentation does not introduce textual `@param` / `@export` tags and does not
create a second Module name registry. Parameter identity remains the existing
semantic parameter slot identity. Export documentation belongs to the defining
Module and its public entry, independently of the internal declaration.

### Locale selection

Current VS Code consumers select one authored documentation variant in this
order:

1. exact current VS Code display locale;
2. `en`, if authored;
3. first authored non-empty locale in source order.

There is no base-language fallback. For example, `pt-br` does not implicitly
match `pt`.

This selection rule applies to user-authored documentation and is distinct from
nuinuiCAD-owned UI localization.

### Scope boundary

Completion and Hover use the defining Module’s documentation. For an imported
or re-exported Module the saved defining source supplies the same metadata;
the importing name does not create or replace documentation.

## References and names

### Ordinary references

An existing named value is referenced by its bare lexical name. Qualified,
absolute, property, optional-member, collection-index, and generated-occurrence
forms keep their existing path and scope semantics:

```text
A
::A
seam
前身頃::肩線
AB#length
写し.縫い線#end
value?.member
points[i]
Mark[1]
move AB(from: (0, 0), to: (10, 0))
line seam in Pattern = from(source: AB)
```

The conceptual reference grammar is a bare lexical path followed by
role-specific selectors:

```text
name
::name
Namespace::Member
lib::ImportedName
Instance.ExportedMember
Generated.NamedPart
record.field
items.length
items[index]
Geometry#attribute
Geometry#indexedAttribute[index]#attribute
Geometry[index]#attribute
optionalRecord?.field
optionalGeometry?#attribute
```

`::` traverses lexical namespaces, such as named namespaces and import aliases. A
leading `::` starts at the current defining root: the file outside a Module, or the innermost defining Module inside it. It never follows the caller or instance name. `.` selects a member of a resolved receiver:
a public Module instance export, a named part of `extract` or
`transformCopy`, a nominal record field, or a collection member such as
`length`. `#` selects a geometry attribute, including a derived point or
explicit construction input. The compiler proves the receiver's type and
identity at every step. `Namespace.Line`, `Instance::Export`, `Record#field`, and
`Line.length` do not fall back to another delimiter.

`?.` is optional ordinary-member access; `?#` is optional geometry access.
They require an optional receiver. A chain such as `R?.outline?#length` or
`L?#start?#x` checks each receiver separately. A `none` receiver does not
require an underlying read; a present value is lifted once and is never
implicitly unwrapped.

`[index]` selects a collection member, or an explicit zero-based occurrence
of a statement-for drawable after its resolved lexical name. For example,
`points[i]#x` reads the x-coordinate of a selected point, and `Mark[1]#length`
reads the second generated occurrence. An occurrence index must be a finite,
integral, non-negative, in-range number available at the reference position.
Geometry attribute indexes keep their own semantics: Bezier intermediate
points are one-based. Internal runtime identifiers do not encode authored
selection authority. A color literal such as `#ff00ff` is recognized only in
its existing value position; a `#` after a receiver is a geometry selector.

A generated drawable occurrence also exposes the immutable value of each
actual lexical statement-for ancestor through `.loop.<binderName>`. For
example, `Mark[2].loop.i` reads the value of `i` in the selected occurrence,
not its ordinal. The same occurrence selection rules apply; bare
`Mark.loop.i` requires a unique occurrence. Nested statement-for binders have
distinct names: redeclaring the name of a still-enclosing statement-for binder
is invalid, even if the inner binder is unused. Sibling loops and value-for
binders retain their normal lexical rules.

The loop member has the binder's exact value type. Ordinary Record member
access (`.`), geometry attributes (`#`), and optional access (`?.`, `?#`)
continue according to that type. The receiver is the actual generated
drawable declaration, not a geometry alias, derived point, or transformation
result. A Module's generated drawable exposes the binder only within its
defining Module, never through an instance's public geometry export. `loop`
is not otherwise a reserved identifier. The member depends on the executed
occurrence and its actual binder value, independently of whether the
drawable's own geometry succeeds. A missing or unexecuted occurrence, or an
unavailable binder value, is an error, not an invented value or `none`.

Every ordinary value reference, including scalar references, geometry
references, derived points, endpoints, and property references, uses this same
bare-name form:

```text
line AB = segment(
  start: A,
  end: B,
)
```

In a value position, a bare identifier is an ordinary lexical reference. It
does not fall back to a choice option according to the expected type; write a
choice value as `@option`. Choice option declarations remain unprefixed inside
`choice(...)`. Quoted identifiers are forbidden: quoting a name does not make
an invalid identifier legal. The exact lowercase identifier `module` is
reserved in authored declaration and binding names, including public names.
Rename an old declaration named `module` explicitly; a document containing
one is invalid rather than being reinterpreted under the new root syntax.
The Module declaration keyword is unchanged. The characters `+ - * / % ^ < > = ! & | ?`
are operator syntax, not authored identifier characters. The words `and`,
`or`, and `not` keep their whole-token meanings. Optional type markers, index syntax, and the existing model ID positions
are separate from these reference selectors. Double-quoted string values, string interpolation,
quoted import paths, and documentation locale markers retain their separate
meanings. Reserved words and names in other non-value grammar positions keep
their defined roles. A missing, disabled, invalid, private, or cyclic reference
is a diagnostic. A legal reference is resolved by lexical scope and dependency
identity rather than by its textual position.

### Construction-input member references

After an accessible drawable geometry owner or a geometry-typed const with an
explicit direct pure construction, `#input` opens the dedicated
construction-input selector. The following `#argument` reads the expression
supplied to that declaration's construction:

```text
Geometry#input#argument
Geometry[index]#input#argument
```

The owner is resolved through the ordinary lexical and Module identity rules
before its construction interface is inspected. `input` alone is incomplete
and is not a value. A const alias, conditional result, or other expression
without its own direct construction has no authored inputs to expose.
The same reflected argument metadata applies to both drawable and direct
const constructions. An exposed argument is either one geometry value of the
declared static interface (`point`, strict `line`, or broad `path`), or one
explicitly supplied `number` construction argument. A `path` input remains
`path` even when its current geometry is more specific. Omitted numeric
arguments do not expose defaults. Boolean, string, choice, collection, record,
transformation, gate, style, Drawing Modifier/Profile, and other
non-construction arguments are not reflected.

An input reference reads the original construction expression in the author's
lexical context, not the owner's resulting geometry, later transformation
stage, final shape, visibility, or enabled state. A numeric input's value
includes the author's scalar and geometry dependencies. Reading an independent
input does not by itself depend on evaluating the owner's geometry. For example,
two drawables can read each other's literal inputs without creating a cycle.
Geometry-valued arguments still use the geometry target boundary, and both
kinds of input use the ordinary dependency graph and cycle diagnostics.

The authored `input` spelling is preserved by formatting and source-backed
edits. Public or materialized Module geometry does not expose private
construction inputs to callers; access remains subject to the lexical owner,
Module instance and applicable generated occurrence. Unknown keys, existing
but unsupported keys, and omitted numeric input values are distinct errors.
An `input` member is not a computed geometry property: `Point#input#dx` does
not define `Point#dx`.

### Effective Style reads

`Geometry#style#property`, `Geometry[index]#style#property`, and
`Instance.PublicGeometry#style#property` read the effective Style of the
resolved drawable. `#style` without a property is incomplete. The closed
property set and defaults are:

| Property | Type | Default |
| --- | --- | --- |
| `color` | `string` | `"foreground"` |
| `fill` | `string?` | `none` |
| `width` | `number` (px) | `1` |
| `lineType` | `choice(solid, dashed, dotted)` | `@solid` |
| `fillOpacity` | `number` | `1` |

The existing drawable Style cascade resolves each property separately.
Paint reads return the normalized fixed hex string or the semantic theme
role, not a theme-dependent RGB result. An explicitly cleared fill is
`none`; an open path still exposes its configured fill. Hiding a drawable
or turning its Layer off does not change these values. An unavailable or
disabled drawable, inaccessible public name, ambiguous occurrence, or pure
geometry value is not a valid Style owner. No visibility property is exposed.
A Style declaration's `color` or `fill` may use an explicit
`#style#color` or `#style#fill` read. `color` requires a nonoptional paint;
coalesce an optional fill with a quoted six-digit hex literal, as in
`color: Patch#style#fill ?? "#000000"`. `fill` also accepts an optional
paint and uses its `none` result to clear the fill. A fallback handles only
an actual `none`, not an unavailable reference.

A static Style in a Module may use its own `string?` parameter directly in
`color` or `fill`, or coalesce two of that Module's `string?` parameters
(e.g. `fill: dark ?? light`). The caller may supply a computed optional
string. Only a selected string is validated as a six-digit hex color.
When the result is `none`, `fill` clears any prior fill, while `color`
does not contribute: the preceding effective stroke color and its supplier
are kept, or the default is used. Other Style properties are unaffected.
This is not an explicit `color: none` spelling or permission to write
general expressions in Style fields.

`sourceName(Geometry#style#property)` reads the authored supplier of the
winning property, not the Style declaration's name. A const or public slot
follows the ordinary `sourceName` rules, including Module forwarding and
defaults. A literal, an anonymous value, or a cleared fill has no name;
a dependent paint transfers the selected property's supplier (and a
fixed-literal fallback has no supplier).

### Scalar geometry-property reads

A resolved geometry property may be used as a scalar expression when its
property is either a known numeric computed property or a public `choice`
parameter in the target element's parameter schema. Choice reads use the exact
`choice(...)` type supplied by that schema, including option identity and order;
there is no choice subtyping or implicit conversion. String, boolean, and other
schema properties are not ordinary scalar geometry-property reads; the
separate `#style#property` namespace has the types listed above.

```text
arc A = arc(center: (0, 0), radius: 20, start: 0, end: 90, direction: @clockwise)
const direction: choice(counterclockwise, clockwise) = A#direction
const isClockwise: boolean = A#direction == @clockwise
arc B = arc(center: (0, 0), radius: 10, start: 0, end: 90, direction: A#direction)
```

The target identity and property are resolved through the lexical namespace and
dependency graph; the geometry prefix is selected at the read's source position.
Hidden elements remain readable, while disabled, invalid, or failed elements are
unavailable and produce the existing dependency diagnostic. The evaluator
requires only the selected dependency path; an unselected lazy branch is not a
required dependency.

### Canonical numeric geometry properties

Numeric geometry-property reads use the following public nui1 vocabulary.
Property keys are authored in English; presentation labels are not aliases.
Each property or derived-point selector uses `#` after a geometry receiver.
Endpoint coordinates use `L#start#x`, `L#start#y`, `L#end#x`, or `L#end#y`.
The old `L.startPoint.x` form and the hybrid `L#startPoint#x` are rejected.
Internal property keys are not Source syntax. `params`, `startTangentAngleDeg`,
and `endTangentAngleDeg` are not public geometry-property paths.

| Static target | Properties |
| --- | --- |
| point | x, y |
| line/path | length, startAngleDeg, endAngleDeg, start#x, start#y, end#x, end#y |
| arc | line/path properties plus radius, sweepAngleDeg, startRadiusAngleDeg, endRadiusAngleDeg, centerPoint#x, centerPoint#y |
| Bezier | line/path properties plus startHandleLength, endHandleLength, and, for each statically proven authored intermediate point n, intermediatePoints[n]#x, intermediatePoints[n]#y, intermediatePoints[n]#incomingHandleAngleDeg, intermediatePoints[n]#incomingHandleLength, intermediatePoints[n]#outgoingHandleAngleDeg, intermediatePoints[n]#outgoingHandleLength |
| polyline | line/path properties |
| joined path | line/path properties |
| image | originPoint#x, originPoint#y, widthMm, heightMm, scale, angleDeg, naturalWidthPx, naturalHeightPx, sourceDpi, targetPixelsPerMm |
| text | anchorPoint#x, anchorPoint#y, fontSize |

segment, polar, and commonTangent produce the line surface. arc, through, and
corner produce the arc surface. bezier produces the Bezier surface; offset,
join, and transformCopy produce the generic path surface. polyline
produces the polyline surface, and join produces the joined path surface. A split preserves a concrete arc or Bezier
surface only when its source target is statically proven; otherwise it exposes
the common path surface. Module point parameters expose x/y, while Module line
and path parameters and exports expose only the common path surface. A directly
constructed geometry const exposes the same concrete numeric properties as its
drawable construction, including the proven authored Bezier intermediate
points. Its declared point/line/path interface still governs assignability;
aliases and other expressions expose their declared interface, not a guessed
concrete runtime kind. The same directly constructed arc value exposes its
`#center` point; generic path and Module path interfaces expose only the
common endpoint selectors `#start` and `#end`.

startAngleDeg is the normalized direction from the start endpoint into the
path, and endAngleDeg is the normalized direction from the end endpoint into
the path. For an arc, startRadiusAngleDeg and endRadiusAngleDeg are the
normalized directions from the center to the corresponding endpoints;
sweepAngleDeg remains signed and preserves meaningful full turns such as 360
and -360. Bezier endpoint handle lengths measure the resulting controls.
For endpoint directions, use `startAngleDeg` and `endAngleDeg`. The removed
`startHandleAngleDeg` and `endHandleAngleDeg` are not aliases. The old end
handle angle pointed toward the endpoint and normally differs by 180 degrees
from the direction into the path. Bezier construction arguments are unchanged.
Intermediate-point indexes are 1-based in the
current path traversal order, and the values are read from the current
evaluated cubic segments: the incoming handle uses the prior segment's
`control2` and the outgoing handle uses the next segment's `control1`, both
measured from the current join. Thus path reversal and other geometry-
preserving transformations expose current traversal geometry rather than
authored intermediate metadata. Handle angles are normalized Y-up directions
in degrees, and handle lengths are millimetres. At a zero-length intermediate
handle, its angle is derived as 180 degrees opposite the other handle's finite
direction. If both intermediate handles have zero length, both angle
properties are unavailable while both length properties remain 0. If a
direction cannot otherwise be determined, the property remains statically
valid but has no current numeric value.

Arc construction arguments retain their construction spelling, including
start: and end:; those arguments are distinct from the public computed
properties startAngleDeg and endAngleDeg.

### Static declaration names and scalar provenance

`nameOf(ref)` returns the terminal name of the statically resolved scalar
constant, Module parameter, named drawable, geometry constant, or public
slot. It does not evaluate the reference and does not add a value dependency.
A named drawable need not have evaluated successfully for its declared name to be known. An inaccessible, ambiguous,
or missing reference is invalid. Literal strings, calculations, collection
indices, optional receivers, record fields, and geometry properties are not
name operands.

`sourceName(ref)` returns `string?`. A named scalar with a direct literal
initializer supplies its own name; a simple alias follows its resolved
binding to the single named origin. A Module parameter follows the supplied
argument in its caller's scope, or its default in the definition scope when
omitted. A public slot is a provenance boundary and names the slot, not its
private backing declaration. An explicitly authored numeric construction
input such as `Arc#input#radius` follows the supplied value's provenance, not
the result of geometry evaluation. An anonymous literal, unselected or
absent value, or general computed expression supplies no name. Invalid or
failed dependencies are errors, not `none`.

For a direct, explicitly initialized, required string field of a `const`
record declared at file scope or in a direct static namespace, `sourceName`
follows that field's authored initializer. A direct public string constant
keeps its public name, and a simple local scalar alias keeps the existing
scalar origin. A literal or calculation in the field has no named origin.
For example, when `Colors.eye_dark` is initialized with `Palette.DMC300`,
`sourceName(Colors.eye_dark) ?? ""` yields `"DMC300"` while the field's own
value remains the palette color. An omitted field with a supported public string
default uses that default's source name from the record definition's scope.
An explicit override instead uses the constructor scope. This does not add
record field support to `nameOf`, or provenance for copied records, nested
fields, or dynamic indices.


## Namespace and scope

Each lexical scope has separate namespaces for ordinary declarations, Styles,
and Layers. Ordinary declarations include scalars, geometry, namespaces, geometry sets, Module
definitions, and Module instances. A Style, a Layer, and an ordinary declaration
may have the same name in one scope. Duplicate or ambiguous declarations in
the same namespace still follow that namespace's existing rules. A nearer
declaration only shadows a name in its own namespace.

Declarations are resolved in their legal lexical scope regardless of source
position. The compiler's canonical dependency graph schedules required nodes;
unrelated source positions do not impose evaluation order. A nearer lexical
declaration owns its name even when written later, while Module, import/export,
conditional, and loop ownership boundaries remain intact. Dependency cycles
are explicit diagnostics containing the involved declaration/stage names and
source locations where available.

The following constructs create scopes:

- `namespace` bodies
- `if` bodies
- `for` bodies
- module definition bodies
- module instance/member containers
- `layout` bodies
- the body of an `example` block

A module body is a closed scope. It cannot implicitly capture an outer scalar,
geometry, layer, namespace member, or control binding. Values needed by a module
must be declared as parameters and passed by the instance. Layer declarations
inside the module body remain owned by that source declaration and are shared
by its runtime occurrences; an instance does not create a new layer identity.

### Example blocks

A document may contain one anonymous top-level `example { ... }` block.
Its header may select Styles declared in the enclosing document scope:
`example [Guide, Other] { ... }`. Apply those Styles in list order, one
property at a time, before ordinary enclosing and drawable Styles.

Drawables authored directly in the example, including inside its namespaces and control blocks, use the `muted` theme color by default instead of
`foreground`. The default width (1 px) and solid line type are unchanged.
An explicit color, including `foreground`, overrides the default. Neither
the example's default color nor its header Styles apply to geometry authored
inside a Module definition, even when an instance is placed in the example.
Explicit instance Styles still contribute; namespaces have no drawing attributes.
Its body may contain ordinary values, drawables, namespaces, geometry sets, layers, instances,
control flow, transformation recipes, and imports directly in the example body.
Keep the version, Module definitions, exports, record type and style definitions, output declarations,
and document-wide settings at their usual locations outside the example.

The example body has an independent lexical scope whose parent is the document
root. It may refer to outer declarations under ordinary lexical rules. Root
declarations and other documents cannot refer to example declarations. Module
bodies continue to receive their inputs through declared parameters.

A transformation recipe inside the example must resolve every target to a
drawable owned by the example. This includes qualified Module members and
generated occurrences. If any target is outside, the entire recipe is invalid.
An independent drawable materialized from an outer value can be transformed.

Direct authoring and direct file evaluation include the example. Saved import
dependencies and formal SVG and print output exclude it, including discovery,
loading and fingerprinting of its example-only imports. Two files may import
each other through their examples, since a saved dependency never explores its
example. Self-import and any cycle in the graph actually traversed are invalid.
Errors confined to
a structurally proven example do not invalidate those consumers. An ambiguous
block boundary blocks formal output and saved import. Both consumers require
valid current source and dependencies for their own compilation.

## Typed values and expressions

Every expression has a static and runtime type. nui1 has these scalar types:

- `number`
- `string`
- `boolean`
- `choice(...)`

Every immutable value type `T` also has one canonical optional form, `T?`.
An optional value is either a value of `T` or the absence value `none`; the
optional wrapper is part of the value type and is not Module-specific metadata.
The underlying type is established by the expected type, so `none` is legal in
`const note: string? = none` but is an error in `const x: number = none`.
`none` is reserved and cannot be authored as a `choice(...)` option. Repeated
optional suffixes such as `T??` are invalid. A `T` is assignable to `T?`, but a
`T?` is never implicitly assignable to `T`.

Optionality composes with the existing one-dimensional collection form without
creating nested arrays: `T?[]` is a collection whose members are optional `T?`
values, while `T[]?` is one optional collection value. The same assignability
rule applies to scalar, geometry, nominal-record, and collection value types.

The initial geometry interface types are `point`, `line`, and `path` (see
[Geometry types](#geometry-types)). There is no implicit type conversion. A
number is not silently converted to a string or boolean, a choice is not silently
converted to a string, and a geometry value is not silently converted to a
different geometry type.

Scalar initializers, `next` right-hand sides, runtime-ready numeric construction
fields, module arguments, conditions, property values, array members, and
`layout`, `place`, `print`, and `svg` numeric fields all use one typed expression surface
model. nui1 does not expose separate historical
`NumericValue`, numeric-expression, or property-binding opt-in language features.

The scalar builtin-constant registry defines one canonical numeric constant:
the exact lowercase spelling `pi`, with type `number` and binary64 value
`3.141592653589793`. A bare `pi` denotes this builtin numeric constant and
cannot name a user binding; declarations named `pi` are forbidden. The scanner
lowers bare `pi` to the ordinary
`numberLiteral` representation, so it uses the existing parser, typechecker,
compiler, and evaluator paths. It is not a lexical binding, resolver entry, or
runtime node. `PI` is not an alias and `pi()` is not a builtin function form.
Because `choice(...)` classifies options through
the shared scalar literal scanner, `pi` is not a valid choice option.

The formal operator set is:

```text
+  -  *  /  %  ^
<  <=  >  >=  ==  !=
??
and
or
not
```

The constraints are:

- `+`, `-`, `*`, and `/` operate on `number` values and produce `number`.
- `number ^ number -> number` and `number % number -> number`.
- `^` is right-associative and binds more tightly than unary `+` and `-`.
  `%` has the same multiplicative precedence as `*` and `/` and is
  left-associative. For example, `2 ^ 3 ^ 2 = 512`, `-2 ^ 2 = -4`,
  `2 ^ -2 = 0.25`, and `20 % 6 % 4 = 2`.
- `%` is remainder, not percent. It follows JavaScript / Rust remainder
  semantics: the result has the dividend's sign (`-5 % 3 = -2`,
  `5 % -3 = 2`, `-5 % -3 = -2`).
- Comparisons operate on compatible values and produce `boolean`.
- Equality and inequality require compatible operand types and produce
  `boolean`; there is no coercive equality.
- `and` and `or` require `boolean` operands and produce `boolean`.
- `not` requires a `boolean` operand and produces `boolean`.
- `lhs ?? rhs` requires `lhs` to have type `T?`, evaluates `rhs` only when
  `lhs` is `none`, and produces `T` when the right side is assignable to `T`.
  For scalar `T`, the right side may instead be of the same optional type
  `T?`; then the result stays `T?`. A present left value is returned without
  evaluating the right side. This does not widen the coalescing rules for
  records, arrays, or geometry or change where a bare `none` can infer a type.
- Optional ordinary-member access uses `?.`; optional geometry access uses
  `?#`. Each requires an optional receiver. If the ordinary read returns
  `U`, the optional read returns `U?`. A `none` receiver does not evaluate
  the read; a present receiver reads the same member or attribute as ordinary
  access and lifts the result once. An already-optional result does not gain
  a second layer. For example, `R?.outline?#length` reads an optional record
  field, then an optional geometry property, and `items?.length` reads the
  length of an optional collection. Ordinary `.` or `#` never unwraps.
- Division by zero and other invalid runtime operations are explicit evaluation
  diagnostics. `5 % 0` produces `evaluation-remainder-by-zero`. A non-finite
  power result such as `(-1) ^ 0.5`, `0 ^ -1`, or `10 ^ 10000` produces
  `evaluation-non-finite-result`.

### Scalar, geometry, and nominal-record value control flow

Scalar, geometry, nominal-record, and collection value expressions may use a
conditional. An `else` branch may be omitted only when the expected result type
is optional; the omitted branch is the ordinary `none` value of that type:

```nui
if (enabled) { leftPoint } else { coordinate(x: 0, y: 0) }
```

The condition is a typed boolean expression. A geometry-valued conditional must
have the declared geometry interface type in each present branch. Each branch may be
an existing legal geometry reference or one of the implemented pure
geometry value constructions. A nominal-record conditional must have the exact
declared record-definition identity in both branches; its leaves may be a
constructor, whole-record reference, or supported statically indexed member of
a record collection. A collection-valued conditional must have the same
  declared one-dimensional collection type in each present branch; each branch is
recursively resolved as a collection expression. Both branches are resolved
and checked at compile time, but runtime evaluates the condition before
evaluating only the selected branch. A non-optional value-producing conditional
still requires an explicit `else`.

A scalar, geometry, or nominal-record value expression may use the following exhaustive
choice-match form:

```nui
match size { @small => 5 @large => 10 }
```

The scrutinee is evaluated as an ordinary typed scalar expression and must
have a concrete `choice(...)` type. The arm list consists of choice option
labels written `@option`, followed by `=>` and one scalar or geometry value
expression. Every option declared by the scrutinee must occur exactly once, in
any authored order.
A label that is not an option, a duplicate label, or a missing option is an
error. Wildcard and default arms are not part of nui1.

All arm result expressions are parsed and typechecked. Scalar results are one
of `number`, `string`, `boolean`, or an exact `choice(...)` type shared by every
arm. A choice result literal uses `@option` and requires that concrete expected
result type; it is not inferred from a global option name.
Geometry results must share the declared `point`, `line`, or `path` interface.
Nominal-record results must share the declared record-definition identity, and
each arm may be a constructor, whole-record reference, or supported statically
indexed member of a record collection. Collection results must share the
declared one-dimensional collection type, and each arm is recursively resolved
as a collection expression. At runtime the scrutinee is evaluated first and
only the arm whose label equals the selected choice value is evaluated.
An optional scrutinee uses the corresponding `none`/`some` form:

```nui
match piece.note {
  none => "no note"
  some note => note
}
```

The scrutinee must have type `T?`, and exactly one `none` arm and one
`some <binder>` arm are required. The binder spelling is authored, is visible
only in its own arm, and has the non-optional type `T`. Optional match uses the
same scalar, geometry, nominal-record, and one-dimensional collection result
families as choice match. Only the selected arm is evaluated at runtime; a
present value is bound without introducing a second absence representation.
The standalone `none` literal is available only in an expected optional value
type. For `==` and `!=`, a known optional scalar on either side provides that
type to a `none` literal on the other side, including a parenthesized literal.
For example, `color != none` is valid for `color: string?`. Neither a
non-optional operand nor another `none` literal provides the needed type.

Named scalar function calls use the following syntax:

```nui
abs(-1)
max(1, 2)
round(length / 2, 1)
max(abs(a), round(b, 2))
```

The call syntax is `functionName(arg1, arg2)`. Its callee is a bare function
name. Zero, one, and multiple arguments are valid syntax, and each argument is
an ordinary typed expression; nested calls are allowed. The parser does not
decide whether the callee names a builtin, so `unknownFunction(10)` is also
syntactically valid. Function resolution, unknown-function diagnostics, arity,
argument types, and return types are determined during the semantic phase.
Future user-defined functions may use this same call syntax, but user-defined
function declarations are not part of the current language surface. Arbitrary
callees, postfix calls, and first-class functions are not part of the current
language surface.

A scalar builtin signature may declare named calling style. Such a signature
uses `name: expression` arguments:

```nui
someFunction(
  second: 2,
  first: 1,
)
```

Named argument order has no semantic meaning. Multiline argument lists may have
a trailing comma. Parameter names, parameter types, and canonical parameter
order are owned by the builtin signature metadata. Positional-only and
named-only signatures are semantically distinct; a call must use the declared
style, and mixed positional/named calls are invalid in nui1 v1. Unknown,
duplicate, or missing named arguments produce diagnostics. The current builtin
catalog uses named-only signatures for `spreadAngle`, `pathDistance`, and `tangentAngle`; other
listed builtins are positional. This syntax does not add named forms to
any other existing builtin. After semantic validation, a valid named call is
lowered to the existing canonical positional `TypedBuiltinArgument[]` runtime
shape; argument names are not part of the runtime payload.

The current builtin catalog is:

| Function | Signature |
| --- | --- |
| `abs` | `abs(number) -> number` |
| `min` | `min(number, number) -> number` |
| `max` | `max(number, number) -> number` |
| `sqrt` | `sqrt(number) -> number` |
| `round` | `round(number) -> number`, `round(number, number) -> number` |
| `floor` | `floor(number) -> number`, `floor(number, number) -> number` |
| `ceil` | `ceil(number) -> number`, `ceil(number, number) -> number` |
| `roundTo` | `roundTo(number, number) -> number` |
| `isClose` | `isClose(number, number, number) -> boolean` |
| `sin` | `sin(number) -> number` |
| `cos` | `cos(number) -> number` |
| `tan` | `tan(number) -> number` |
| `asin` | `asin(number) -> number` |
| `acos` | `acos(number) -> number` |
| `atan` | `atan(number) -> number` |
| `atan2` | `atan2(number, number) -> number` |
| `spreadAngle` | `spreadAngle(length: number, spread: number) -> number` (named-only) |
| `string` | `string(choice(...)) -> string` |
| `distance` | `distance(point, point) -> number` |
| `angle` | `angle(point, point) -> number` |
| `pathDistance` | `pathDistance(path: path, point1: point, point2: point) -> number` (named-only) |
| `tangentAngle` | `tangentAngle(path: path, point: point) -> number` (named-only) |
| `lineDistance` | `lineDistance(point, line) -> number` |
| `lineAngle` | `lineAngle(endpoint, endpoint) -> number` |

The second argument of `round`, `floor`, and `ceil` is the decimal digit
position and must be an integer. `round` uses an away-from-zero midpoint rule
(`round(1.5)` is `2`, and `round(-1.5)` is `-2`). `roundTo` requires a positive
step, and `isClose` requires a non-negative tolerance. Invalid arguments and
non-finite results are explicit evaluation diagnostics; no implicit numeric
conversion is performed.

The trigonometric builtins use degrees as their public angle unit. `sin`,
`cos`, and `tan` take degree inputs. `asin`, `acos`, and `atan` return degree
outputs. `asin` and `acos` accept only inputs in `[-1, 1]`. `tan` reports an
evaluation error for an exact odd multiple of 90 degrees; values that are not
exactly singular are evaluated normally. `atan2` takes arguments in the order
`atan2(y, x)` and returns a degree in `0 <= result < 360`: right is `0°`, up is
`90°`, left is `180°`, and down is `270°`. `atan2(0, 0)` returns `0`.
Non-finite inputs fail with an invalid-argument evaluation error, and
non-finite results fail with a non-finite-result evaluation error. `atan2` and
the existing `angle(point, point)` builtin share the same direction and
normalization rule.

`spreadAngle(length: number, spread: number)` is named-only. `spread` is a chord
length, not an arc length. The result is defined by
`theta = 2 * asin(spread / (2 * length))` and its public unit is degrees. The
domain is `length > 0` and `0 <= spread <= 2 * length`; the result is in the
inclusive range `0..180` degrees. `spread = 0` returns `0`, and
`spread = 2 * length` returns `180`. Invalid or non-finite arguments produce an
evaluation error. Named source order has no meaning; runtime lowering uses the
canonical `[length, spread]` positional order.

`string(choice(...))` is the explicit choice-to-string conversion. Its
parameter is a builtin-only constraint meaning any already-concrete
`choice(...)` type; it is not a new scalar type and does not weaken choice type
identity. The result is the selected choice's canonical option token exactly as
stored in the document/runtime, independent of display labels or locale. The
initial overload accepts choice values only: number, boolean, and string inputs
are type errors. `string(@right)` is also invalid because a context-free choice
literal has no concrete option set for the builtin to infer. No implicit
choice-to-string conversion is introduced.

The geometry measurement builtins use the existing geometry interface types.
`distance` returns the Euclidean distance between two points. `angle` returns
the direction from its first point to its second point in degrees, normalized
to `0 <= angle < 360`: right is `0°`, up is `90°`, left is `180°`, and down is
`270°`. When both points are identical, the result is `0`.

`pathDistance(path: path, point1: point, point2: point)` is named-only and
returns the nonnegative arc length in millimeters between two unique positions
on the selected evaluated path. The `path` interface accepts compatible `line`
values. Open paths return the interval length independently of point order.
Closed paths return the shorter route, `min(d, L - d)`, including equal-length
routes. Identical unique positions return zero.

Coordinates, not construction origin, determine membership: explicit points,
`onLine`, intersections, Bezier knot points, `#start`/`#end`, Module exports and
typed collection members use the same station solver. Adjacent shared endpoints
and the ordinary closed-path seam represent one station. Self-intersections,
backtracking, or repeated traversals that give a coordinate multiple distinct
stations are errors even when the two input points have identical coordinates.
Off-path diagnostics identify `point1` or `point2`; there is no implicit
projection or arbitrary choice of station. Membership uses the established
0.001 mm station tolerance. Invalid, non-finite, disabled, degenerate, or failed
dependencies remain explicit type, dependency, or evaluation errors.

Measurement uses the exact captured evaluated prefix, including move, reverse,
extend, offset, join and extract results. Segment lengths use the established
line, analytic arc (`radius * abs(sweep radians)`) and cubic subinterval length
rules, independent of Canvas rendering samples. Unlike `extract`, which follows
the source traversal on closed paths, `pathDistance` returns the shorter distance. Runtime named arguments lower to
canonical `[path, point1, point2]` geometry arguments through the existing
compiler-resolved dependency graph.

`tangentAngle(path: path, point: point)` returns a directed tangent in Y-up
degrees in `[0, 360)`. Reversal changes it by 180° at the same point. A single
straight segment, circular arc or regular cubic Bézier requires a unique
on-segment position. For an open single cubic with a certified stationary
position, take the first provably nonzero derivative of order k. At the start
use that derivative; at the end use its direction for odd k and the reverse
direction for even k. At an interior point odd k has the same forward direction
on both sides; even k has no single direction. Other passages are ambiguous
before derivative order is considered. Numerical uncertainty does not prove
a stationary point.

For multiple segments, endpoints must be exactly connected. An open straight
polyline supports exact vertices, endpoints and segment interiors. A single
line and non-winding analytic arc support exactly shared seams, outer endpoints
and exact axial arc interiors. Two non-winding analytic arcs support exact
seams and outer endpoints. The closing seam is supported for an explicitly
closed straight polyline or analytic arc pair. A cubic with a line, a cubic
pair, or a non-winding analytic arc with a cubic supports a certified exact
shared seam on an open two-segment path. For a cubic with a zero first
derivative at that seam, use the vector from the start to its first distinct
control point or endpoint, or from the last distinct control point or start
to the end. This gives the forward one-sided direction only after the seam
is certified as one passage. Both segments must agree on the directed tangent
under the existing exact comparison. At a mixed arc seam or a two-cubic seam
the common tangent must have a provable cardinal direction. An open
line–cubic pair also supports a regular cubic interior when the query is
certified at exactly one local parameter and the line cannot provide another
candidate. Other stationary positions on multi-segment paths and unproved
cubic interiors remain unsupported.

An adjoining pair of endpoints at the same coordinate represents one passage
position. Only an explicit closed path joins the last endpoint to the first.
Another passage through the point, a corner, folding back, or an unproved
membership or direction does not produce a fallback angle. A supported outer
endpoint uses the one-sided tangent in the path's forward direction.


`lineDistance` requires the strict `line` interface for its second argument. It
returns the perpendicular distance from the point to the infinite straight
line obtained by extending that line, not the shortest distance to the finite
line segment. For example, the line `(0, 0) -> (1, 0)` and point `(10, 3)`
produce `3`. A zero-length or effectively zero-length line is an error; the
runtime threshold is `length <= 1e-9`.

`lineAngle` accepts only explicit `#start` or `#end` geometry endpoints. Each
endpoint retains its compiler-resolved geometry target, endpoint key, selected
transformation prefix, occurrence, and applicable Module, carry, or collection
identity. Evaluation reads the tangent from the selected final geometry; it
does not substitute a chord for an arc or Bezier, or the source tangent for an
evaluated offset. Lines, arcs, cubic Beziers, and evaluated offset, split, or
reversed paths are supported when the selected endpoint has a unique finite
tangent. Endpoint directions follow the existing `startAngleDeg` and
`endAngleDeg` semantics; direction reversal does not affect their axes. The
endpoints need not coincide. The result is the directionless smaller angle
between the tangent axes in degrees, in the inclusive range `0..90`; parallel
and antiparallel tangents return `0`, perpendicular tangents return `90`, and a
directed difference of `135°` returns `45°`. Invalid or unresolved endpoint
operands produce compiler diagnostics. A value-dependent missing, ambiguous,
unsupported, zero, or non-finite endpoint tangent is an evaluation error, not a
fallback value. This is distinct from `angle(point, point)`, which returns a
directed point-to-point direction normalized to `0..360` degrees.

Scalar-only builtins are available anywhere the shared typed-expression
frontend already supports scalar expressions: typed declarations, `next`
right-hand sides, boolean conditions, scalar property values, text-template
holes, and scalar module arguments/body expressions. Geometry-argument builtins
(`distance`, `angle`, `pathDistance`, `tangentAngle`, `lineDistance`, and `lineAngle`) can be called directly
only where the existing geometry-reference resolution path is available:
typed declaration initializers, `next` right-hand sides, boolean conditions
in root, Example, and Module bodies, module scalar expressions, and numeric
arguments of point, line, path, curve, and arc construction calls (including
coordinate components and Bezier intermediate handle values). Calls may be
composed with numeric arithmetic. Condition and construction operands use
the same typed geometry references, endpoint/prefix identities, and
dependency graph as typed declarations; unrelated source positions do not
impose evaluation order. Conditions preserve the existing short-circuit and
inactive-branch evaluation rules. The same catalog and signatures are used by
source completion.

To use a geometry measurement result in a scalar property, text/image
construction, text-template hole, or layout/output numeric parameter, first assign it to a
typed scalar binding and reference that binding instead, for example
`const measuredAngle: number = lineAngle(LineA#start, LineB#end)` followed by
`measuredAngle`.

This is a typed expression surface for CAD construction, not a general-purpose
programming language.

## Records

Records are immutable, source-only nominal value types for grouping supported
immutable values. A record definition is top-level and uses a named field list:

```nui
record Pair(
  x: number,
  label: string,
)
```

Record fields are named. Each non-optional field is required; an optional field
of type `T?` may be omitted and omission materializes the ordinary `none` value
of that type. Each field uses the shared immutable value
type vocabulary: scalar types (`number`, `string`, `boolean`, and
`choice(...)`), `point`, `line`, `path`, a supported one-dimensional `T[]`
collection whose element type is not an array, one optional wrapper around any
of those, or another named record type.
Record type identity is the original defining-document-qualified definition
identity; two definitions with the same name, field names, and field types in
different documents remain different types. A top-level record is private
unless its definition has the explicit `export` modifier:

```nui
// seam.nui
nui 1
export record SeamSettings(width: number, cornerAngle: number)
```

An importer names the public type and its constructor as `alias::Name`.
Ordinary value references are bare:

```nui
// body.nui
nui 1
import "./seam.nui" as seam
const s: seam::SeamSettings = seam::SeamSettings(width: 5, cornerAngle: 45)
const width: number = s.width
```

A facade may use `export seam::SeamSettings`. Re-export preserves the original
defining-document identity; it does not define a new record. Direct imports,
multiple aliases, and facade imports of that original definition are compatible.
The same resolved identity is retained in record fields, typed values,
constructors, Module parameters/locals/exports, and permitted optional and
one-dimensional array wrappers (`R?`, `R[]`, `R?[]`, `R[]?`). Existing optional
wrapper restrictions still apply. Qualified type names and constructors do not
make private or transitively imported declarations visible. Lexical shadowing,
legal dependency ordering, constructor field checks, saved dependency authority,
and source attribution use their ordinary owners. Nested/exported record
definitions inside a Module or other block remain invalid.
Definitions and values use the same legal lexical scope and dependency graph.
Nested arrays are not part of nui1 v1. A field may declare a default as
`name: T = initializer`, where the initializer is an ordinary immutable value
expression assignable to `T`. Defaults use the original record definition's
lexical scope and existing dependencies, including through a saved import or
facade. They cannot implicitly refer to another field. Every default is
statically checked, even if a particular constructor overrides it; only an
omitted field selects its default for evaluation.

A record may have a body containing read-only computed fields declared as
`const name: number = expression`. Ordinary fields remain in the parentheses.
The field name must be unique across both kinds of field. A computed field
cannot be supplied to a constructor or declare numeric edit metadata.

Within a computed expression, `self.member` resolves an ordinary or computed
member of that instance through the ordinary nominal member rules. A bare
`self` and legacy `@self.member` are not accepted there. Elsewhere `self`
has no special meaning. All other references use the record definition's
lexical scope. Computed fields may refer to later computed declarations;
dependency cycles and invalid members or types are errors. Each instance has
its own computed binding in the existing dependency graph, and whole-record
aliases retain the original value. A read uses the same member syntax as for
any other field.

A record value is declared with `const` and either a named-field constructor or
a whole-record reference:

```nui
const first: Pair = Pair(x: 10, label: "first")
const second: Pair = first
```

Record values may also be produced by the scalar `if` and exhaustive `match`
forms. Conditions and scrutinees use the existing scalar expression owner, and
all branches or arms are statically checked against the declared record's exact
nominal identity:

```nui
const selected: Pair = if (enabled) {
  Pair(x: 10, label: "left")
} else {
  first
}
const matched: Pair = match side {
  @left => Pair(x: 11, label: "left")
  @right => first
}
```

Runtime evaluates the condition or scrutinee before evaluating only the
selected record leaf. A record leaf may be a constructor, a whole-record
reference, or a supported statically indexed member of a record collection.
Record values also support the collection value-producing `for` form described
below when the source and result element types are exact nominal record
identities. Optional record fields and optional result values use the same
immutable value model described above.

Constructors are named-only and each field may be supplied at most once.
An explicit argument wins, including an explicit `none` for `T?`. An omitted
field uses its declared default, otherwise ordinary `none` for `T?`; omitting
a required field without a default is an error. The
constructor name and the declared type must identify the same record definition;
record values are declared with `const`. A record value can be referenced
as a whole with `name` or read through a scalar field such as `first.x`.
Record values do not become scalar runtime values and are not a replacement for
geometry elements.

For a direct record constructor at file scope or in a static namespace, an
explicit required `string` field may read a preceding Module
instance's public non-optional `string` const, for example
`const Colors: ColorSet = ColorSet(ink: Palette.Tone)`. Resolve the receiver
in the constructor's lexical scope and the public backing declaration in its
own Module, including a current saved import. A private, unknown, wrong-type,
or optional backing declaration is not a string argument. Fixed-color Style
reads through these fields have the additional restrictions below.

A required `string` field of a file-scope record may use such a public const
as its default when the palette instance and record definition are in the
same file and the instance precedes the definition. Resolve the instance at
the definition, even when the constructor is inside a namespace with a
different instance of the same name. A constructor override resolves at
the call site. The default is still checked even if every caller overrides it.


Module parameters may use a record type, and Module locals and exports may use
record values. Module record parameters and record values are read-only. A
record value passed to another Module must have the exact nominal type expected
by that parameter. Optional record parameters use the ordinary `T?` value model;
omission without a default and explicit `none` produce `none`, and a required
record read must resolve the optional value first.
Exported record values can be read from an instance with a qualified reference,
for example `front.output.x`.

### Scalar declarations and immutable loop state

The scalar declaration forms are:

```text
const seam: number = 5
for i in range(min: 0, max: 2, step: 1)
  carry angle: number = 90 {
  next angle = angle + 15
}
```

All declarations are immutable and `var`, `let`, and `set` do not exist in
nui1. A statement-for may iterate a range or an existing one-dimensional
collection. Each repeated `carry name: Type = initializer` is an immutable
binding whose inside-iteration view is the iteration-start value and whose
post-loop view is the final escaped value. Every carry has exactly one
`next name = expression`; all next expressions observe one shared snapshot and
commit simultaneously. Empty sources preserve initializers. The collection
binder has the collection element's exact accepted value type. An inner loop
owns only its own carries; outer state propagates through an inner carry
initializer and the inner final value used by the outer `next`.

## Geometry types

The minimum geometry types usable in module and interface signatures are:

- `point`: a point geometry.
- `line`: a geometry that can be treated as one straight line.
- `path`: the broad line-like type that can accept line, arc, bezier, and other
  supported linear geometry.

The module/interface type `line` must not be confused with the existing element
declaration category `line`. The existing direct-construction element categories
remain unchanged:

```text
point
line
curve
arc
text
image
```

`path` is an interface type for accepting broad line-like geometry and is also
the materialization-only drawable declaration category for the
`from(source: ...)` construction. Existing direct `curve`, `arc`, and `line`
construction categories remain unchanged; `path` does not replace or rename
them. A drawable `from(...)` declaration creates a new identity with its own
base/final recipe, gates, style, and Canvas/Output membership while retaining a
live dependency on the source value or captured prefix. Immutable geometry values remain
identity-free until materialized by this construction.

## Element declarations and construction calls

The basic declaration shape remains category, name, and construction:

```text
point A = coordinate(
  x: 0,
  y: 0,
)

line AB = segment(
  start: A,
  end: B,
)
```

The construction call is named-argument-first. In canonical multi-line form,
the final argument has a trailing comma. A single-line call is parseable, but
the Source Editor's canonical formatter emits the stable multi-line shape for a
multi-argument call.

### Named transformed point and path copies

`transformCopy` declares a source-only owner for independently drawable,
named point or path parts. The required `startPoint` is a point reference or coordinate, and
`parts` is a nonempty list of unique named members. Each member takes one
point reference, line-like reference or typed path value in the declaration's lexical scope.
Point and path members may be mixed or used alone.
The same source may be copied under distinct member names.

```nui
transformCopy Copied(
  startPoint: (0, 0),
  endPoint: (100, 50),
  angleDeg: 90,
  parts: [shoulder: Shoulder, apex: Apex],
)
```

The common transform translates by `endPoint - startPoint`, optionally
reflects through the vertical axis at `endPoint`, scales about that point,
then rotates about it in Y-up degrees. If omitted, `endPoint` uses the
evaluated `startPoint` and the translation is zero. An explicit invalid
endpoint remains an error. Scale must be finite and positive and defaults to
`1`. The angle defaults to `0`, and `mirrorX` defaults to `false`.

A point member such as `Copied.apex` is a drawable point usable wherever a point
reference is required. It receives the same transform as a path vertex.
Each path source retains its own directed segment sequence, exact line, arc and
Bezier primitives, and closedness. Part order has no effect on geometry.
The parts remain independent even if their sources touch. The declaration head
allocates no drawable, Group or path value. Reference a member as
`Copied.shoulder`. Use ordinary path consumers or transformations on
individual path members, and use explicit `join` when a single continuous path is
needed. Module exports can materialize a member with `path ... = from(...)`.

Each copy captures the source's transformation prefix at the declaration.
Source parameter edits still propagate through the dependency graph. Later
recipes on a source or member affect its own result. Scope and occurrence
identity follow the named extract member rules in namespaces, Modules, statement
`for` and `if` bodies.

Head and members accept Style and Layer selectors like `extract`. Style
properties on the head contribute to the member, followed by the member's
own selectors. An explicit member Layer takes precedence over an explicit
head Layer, then the applicable instance Layer, then `default`. Direct and
`apply` contributions follow the ordered drawing-attribute rules below.
Source Style and Layer do not transfer with the geometry, and an invalid
source invalidates its member, while an invalid shared argument invalidates
every affected member.

The legacy construction and pure initializer spellings of `transformCopy`
are rejected. Use the named declaration for all transformed copies.

### Non-destructive interval extraction

`extract` declares a source-only owner for independently drawable, named path
intervals. It does not mutate, hide, or consume its source:

```nui
line L = segment(start: (0, 0), end: (100, 0))
point Cut = coordinate(x: 40, y: 0)
extract E(source: L, parts: [lower: start..Cut, upper: Cut..end])
move E.upper(from: (0, 0), to: (0, 20))
```

The declaration head accepts `[Style]` and `in layer`.
Each part accepts its own `[Style]` and `in layer` before its colon. Style
properties cascade from head selectors to part selectors. Source Style and Layer
membership are not inherited. A part belongs to its explicit layer, otherwise the head's
explicit layer, otherwise `default`. The head is neither a drawable nor a
runtime group. `E.lower` denotes the part; a bare `lower` outside the head
does not denote it. Part names must be unique within a head. Ordinary lexical
namespace collision and Module isolation rules apply.

`source` accepts an evaluated line, arc, cubic Bezier, offset, polyline,
or joined path, including open or closed typed path values. It captures the source's preceding
transformation recipe prefix at this declaration. Each part has an independent
runtime owner and subsequent transformations do not affect the captured source
or siblings. Module instances and statement `for`/`if` occurrences preserve
these separate identities, including references to an outer-loop source.

Each boundary is `start`, `end`, or an explicit point reference. Use an authored
point name or a derived endpoint such as `Guide#start` or `Guide#end`; a derived
endpoint keeps the receiver’s ordinary scope and preceding recipe prefix.
The bare forms `start` and `end` name the extract source’s own endpoints.
Points must resolve to exactly one station on the captured source within 0.001 mm. Adjacent
segment endpoints denote one shared station; distinct visits to a repeated
coordinate remain ambiguous. Off-source or ambiguous points, invalid or
non-finite sources, and zero intervals fail deterministically.

On an open path, swapping the two boundaries reverses the same physical
interval. On a closed path, each part follows the captured source forward
from its left boundary until it reaches its right boundary, wrapping across
the seam when needed. Swapping the boundaries selects the complementary
interval; use `reverse` on a part to reverse that same interval. The seam is
one station: `start` and `end` both name it, so `start..end` on a closed path
is a zero interval rather than a whole-path extraction. A source reversal
before capture changes which closed section is selected.

Parts are open and may be disjoint, overlapping, or (for an open source)
cover the whole source. They retain exact line, arc, and cubic segment
representations, including reversed controls and directed arc sweeps.
Sampling is only a display operation.

An invalid boundary has its own part diagnostic and does not turn a healthy
sibling into invalid geometry. Output validates selected parts and their
canonical dependency closures. An invalid excluded part cannot block an
unrelated healthy export; structural/compiler uncertainty still fails closed.
Canvas layer visibility is independent of explicit output layer selection.
Layout placements select the explicit geometry set or actual Module instance,
and multiple placements remain distinct.

Source tooling treats the head and parts as declarations with exact source
ranges: completion, definition, references, rename, and per-slot Reference Pick
use these identities. Source templates provide one middle, two, and three-part
forms. Selecting a part can show a dashed editing-only captured-source helper
and the existing editable Bezier owner's handles. Helpers never enter SVG/PDF.
Saved `.nui` text remains canonical, including comments and authored layout.

### Source layers and drawable membership

`layer NAME` declares a Layer at file root, in a namespace, Module, or example.
Layers have independent lexical identities and a namespace separate from ordinary
values and Styles. The built-in `default` Layer is not redeclared. A Module does
not capture outer Layers implicitly.

The Layers panel controls Canvas-only visibility. Layers are initially shown;
the panel can toggle one concrete Layer or all currently known Layers with the
same declaration name. Separate Module instances retain separate view state.
Canvas visibility does not modify Source, evaluation, or Output Preview, SVG
and PDF membership. The former Source visibility configurations are invalid.

An optional `in LAYER` clause assigns one drawable or Module instance to a
resolved Layer, following its Style selectors and preceding `=`. For example:

```nui
layer Finished
namespace Notch {
  line Center in Finished = segment(start: (0, 0), end: (0, 8))
  line Side = segment(start: (0, 8), end: (5, 0))
}
group Parts = Notch::*
apply Parts(layer: Finished)
```

A namespace has no inherited Layer. `apply` assigns the selected drawable
occurrences; direct and applied attributes obey the ordered rules in
[Geometry selection and attribute application](#geometry-selection-and-attribute-application).

A singular immutable `point`, `line`, or `path` const may also author a
nonempty Style selector list after its type and before any Layer clause:
`const Anchor: point[Guide, Accent] in Ink = coordinate(x: 3, y: 4)`.
Use the same ordered list, lexical Style identities, and diagnostics as a
drawable selector. Arrays, optional values, and other types cannot author
these selectors; `point[]` remains an array type. An omitted list inherits
nothing. The selection is Source-only: it does not make the value drawable,
affect its evaluation or presentation, or propagate to any drawable that uses
the value.

Style selection remains independent from layer membership. A drawable without
`in` belongs to the built-in `default` layer; an explicit `in default` is also
valid. Layer references resolve to declaration identities rather than names
alone. Undefined, inaccessible, ambiguous, duplicate, and non-layer targets
are diagnostics. A nearer Layer shadows an outer Layer. An ordinary
declaration or Style with the same name does not participate in membership lookup.

The clause applies to drawable declarations, including a drawable created by
`from(source: value)`. A singular immutable geometry declaration may instead
carry a Source-only Layer selection: `const NAME: point in LAYER = ...`, with
the same rule for `line` and `path`. The clause follows the type and precedes
the initializer. Existing Layer syntax, lexical identity, diagnostics and
`default` rules apply, including for eligible consts published in a Module export block. Other
types, including optional and array geometry types, do not accept the clause.
An omitted const clause creates no implicit selection. The const remains
non-drawable and has no runtime membership; a drawable that uses the const has
its own independent membership. Every concrete runtime drawable has exactly one
effective membership. Repeated instances keep distinct runtime drawable and
geometry identities, even when their Module-body source declaration is shared.
An instance's Layer resolves in the Layer namespace of the instance caller's lexical scope;
it changes only descendant presentation membership, not geometry construction,
evaluation, or Module argument binding. Module bodies do not capture caller
layers. An explicitly assigned Module-body drawable retains its definition-
local lexical Layer identity, even when the caller has a distinct Layer with
the same name. Nested instances use the nearest applicable explicit instance
assignment. Layer membership and Canvas view visibility do not gate computation. Formal
output filters by the effective lexical Layer independently of Canvas visibility.
Canvas-only toggles never write a Layer setting or Boolean into Source.

### Directed concrete arcs

The concrete `arc(...)` construction accepts the optional named argument
`direction: @counterclockwise | @clockwise`. Omitting `direction` is
semantically identical to the choice literal `@counterclockwise`; canonical
serialization always writes the argument explicitly. At runtime, direction is
represented only by the sign of `ComputedArcLine.sweepAngleDeg`:
counterclockwise uses
`+positiveSweep(start, end)`, while clockwise uses
`-positiveSweep(end, start)`. Equal start and end angles produce zero sweep;
an explicitly authored full turn such as `0 -> 360` produces `+360` or `-360`
according to `direction`.

The direct `arc(...)` radius must resolve to a value greater than zero. A zero
or negative radius produces a deterministic geometry evaluation error and does
not materialize computed geometry, so runtime geometry-property reads for that
arc are unavailable.

`through(...)` and `corner(...)` do not gain a `direction` argument. Save Snapshot
to New File may materialize a non-zero evaluated arc exactly when the directed
sweep recomputed from its start angle, end angle, and sign equals the evaluated
signed sweep; a
positive sweep serializes as `@counterclockwise` and a negative sweep as
`@clockwise`.

The public `direction` property of a concrete arc has the choice type
`choice(counterclockwise, clockwise)`. Its effective choice value follows the
sign of the evaluated sweep: positive is `@counterclockwise`, negative is
`@clockwise`.
For a zero sweep, the effective value falls back to the authored/materialized
direction rather than being inferred from a zero sign.

### Tangent offsets by Bezier curvature side

`tangentOffset` supports the existing tangent-angle mode and a curvature-side
mode for computed cubic Bezier geometry:

```text
point outer = tangentOffset(
  line: curve,
  base: base,
  curveSide: @convex,
  distance: 3,
)
```

`curveSide` is a choice with the options `convex` and `concave`; values use
`@convex` or `@concave`. `angle` and
`curveSide` are mutually exclusive. If neither is supplied, the construction
uses the existing-compatible `angle: 0` mode. Canonical serialization emits
only the active mode's argument: `angle` for angle mode or `curveSide` for
curvature-side mode.

Curvature-side mode accepts an evaluated `bezierCurve`, or a nonempty
`joinedPath` whose every segment has kind `bezier` and represents a cubic
Bezier. Eligibility is determined from evaluated geometry rather than the
authored declaration type. Original, split, trimmed, extended, and reversed
Bezier curves and single- or multi-segment all-cubic `extract` results are
accepted, including forward and reversed traversal. Empty or mixed
`joinedPath` results, lines, arcs, polylines, offset-line results (even when
they contain Bezier segments), and other unsupported geometry are rejected.

The base point is projected using the existing cubic curve projection and must
be within the existing `0.001 mm` on-curve tolerance. For a cubic `B(t)`, with
`T = B'(t)`, `A = B''(t)`, and `speed = |T|`, signed curvature is
`cross(T, A) / speed^3`. The left normal is `(-T.y / speed, T.x / speed)`;
the concave normal is `sign(curvature) * leftNormal`, and the convex normal is
its opposite. This definition preserves the physical side when the path is
reversed. A zero tangent, zero or near-flat curvature, exact inflection,
ambiguous/corner internal join, off-curve base point, invalid `curveSide`
literal is an evaluation error. A signed finite distance produces
`base + distance * N_side`, where `N_side` is the selected unit normal.
Negative distance moves to the opposite physical side. Distance zero remains
valid after these geometry validations pass.

The same `tangentOffset` construction is an implemented identity-free
`point` initializer for `const` geometry values. Its `line` input accepts the
shared line-like `line`/`path` target boundary, its `base` input accepts a
point value or point reference, and omitted `angle`/`curveSide` uses angle `0`.
Curve-side mode uses the same evaluated-geometry eligibility for pure values:
computed Bezier curves and nonempty all-cubic Bezier `joinedPath` values,
including `extract` results and Module local/export/imported occurrences. Pure
failures are reported against the value occurrence and do not create a drawable element or
synthetic `ElementId`; the geometry algorithm and validation semantics remain
aligned with the drawable construction.

### Call-local numeric arguments in named Module, record, and builtin calls

A leading dot can reference an explicitly supplied earlier nonoptional
`number` argument in the same Module instance, record constructor, or
named-only builtin call. The order is the order written in Source, not the
signature order. For example, `Size(width: 100, height: .width * 0.5)`
passes `50` to the `height` field. The referenced argument's typed
expression keeps its dependencies; this is not a snapshot of its current value.

An omitted field or parameter, an implicit default, a Module shorthand
argument, an optional or nonnumeric slot, and a duplicate, self, or later
argument are not valid sources. An explicitly supplied number is eligible
even when its declaration has a default. Each nested call owns only its own
arguments. Parentheses alone do not start a new scope. Positional builtin
calls have no local slots. `pathDistance` and `tangentAngle` have no numeric argument slots;
`spreadAngle(length: 100, spread: .length * 0.1)` supplies a spread of 10.

### Call-local numeric arguments in geometry constructions

A named numeric argument can use a leading dot to refer to a numeric argument
explicitly written earlier in the same geometry construction. For example,
`coordinate(x: 30, y: .x * 2)` produces `(30, 60)`. This works in drawable
constructions and their supported pure geometry value forms, including
inside Modules. The selected construction's signature determines the
available arguments. Omitted defaults, nonnumeric arguments, duplicate
labels, self references, and forward references are not targets.

Arithmetic grouping does not introduce scope. Another call cannot capture
the outer call's arguments. Each `knot(...)` has its own scope, with eligible
`angle`, `incoming`, and `outgoing` arguments; for example,
`knot(point: B, angle: 0, incoming: 8, outgoing: .incoming)`.
A `knot` that is a direct member of a Bezier `intermediates` list can also
use the parent Bezier's explicitly written `startAngle`, `startLength`,
`endAngle`, or `endLength` in its three numeric fields, but only when that
parent argument is unique and written before `intermediates`. For example,
`knot(point: B, angle: 0, incoming: .startLength, outgoing: .incoming)`
reuses the earlier parent length and then the knot's own incoming length.
Another knot cannot supply a target; the parent cannot read a knot's
arguments. An intervening call cannot inherit this scope. This does not
change decimal or member syntax. Transformation calls do not acquire
call-local slots from these rules.

The earlier argument's typed expression is reused with its dependencies.
Source completion offers eligible earlier labels, and Go to Definition goes
to the matching authored label. The labels are fixed and cannot be renamed.

### Bezier intermediate knots

Both `curve Curve = bezier(...)` and `const outline: path = bezier(...)`
accept an optional `intermediates` argument. If present it is an ordered,
comma-delimited array of `knot(...)` elements, including the empty array `[]`:

```nui
point A = coordinate(x: 0, y: 0)
point B = coordinate(x: 40, y: 20)
point C = coordinate(x: 80, y: 10)
point D = coordinate(x: 120, y: 0)
curve Curve = bezier(
  start: A, end: D,
  intermediates: [
    knot(point: B, angle: 45, incoming: 20, outgoing: 25),
    knot(point: C, angle: 60, incoming: 15, outgoing: 30)
  ]
)
```

Every knot requires exactly the four named arguments `point`, `angle`,
`incoming`, and `outgoing`; argument order is unrestricted. `point` uses the
existing point-reference/coordinate rules and dependency resolution. `angle`,
`incoming`, and `outgoing` use ordinary numeric expressions, including scalar,
record, Module and imported references. `angle` points from the anchor toward
its outgoing control in Y-up degrees; its incoming control points in the
opposite direction (180 degrees). Incoming and outgoing lengths are independent
millimetre values. Missing, duplicate, unknown, malformed and mistyped arguments
are errors; no intermediate angle or length is inferred or defaulted.

`knot(...)` exists only as a Bezier `intermediates` element. It is not a general
record type, standalone construction or drawable. Old colon/semicolon records
are rejected with a diagnostic identifying the new form. There is no automatic
migration or compatibility syntax. Repository examples use the new grammar;
user-saved documents are never rewritten automatically.

Within an editing session, uniquely provable knots retain internal identity
across field edits and structural edits. Ambiguous correspondence fails closed;
array position alone cannot redirect a pending operation. No public ID field or
persisted sidecar is part of knot syntax. After save/reopen, public
`Curve#intermediatePoints[n]#*` references still use 1-based evaluated traversal
order; reordering intentionally changes that public index. Internal ID strings
need not survive application restart.

### Bezier direction extreme points

`bezierExtremePoint` creates a point at the maximum projection of one cubic
Bezier segment in a requested direction:

```nui
point 上端 = bezierExtremePoint(
  source: ベジェ線,
  segmentIndex: 0,
  direction: 90,
)
```

`source` is required and must resolve at runtime to computed geometry whose
`kind` is `bezierCurve`. This is a runtime geometry requirement rather than a
check of the source element type, so a Bezier result produced by a normal split,
trim, or extend evaluation is accepted; straight lines, arcs, and offset-line
results are rejected. `segmentIndex` is an optional numeric value with default
`0`, and must resolve to a finite, non-negative integer within the source's
segment range. `direction` is a required finite numeric degree value. Direction
`0` is right, `90` is up, `180` is left, and `270` is down. Negative values and
values above `360` are normalized using the existing degree normalization rule.

For the selected cubic segment `B(t)`, let `V` be the unit vector for
direction. The result maximizes `dot(B(t), V)` over `0 <= t <= 1`. Candidates
are both endpoints and every interior stationary point satisfying
`dot(B'(t), V) = 0`. If candidate scores are equal, the candidate closest to
`t = 0.5` wins; if that distance is also equal, the smaller `t` wins. A flat
projection returns `t = 0.5`. Canonical serialization always writes the
defaulted `segmentIndex`, including when it was omitted from the input.

### Bezier bulge points

`bezierBulgePoint` creates a point at the maximum unsigned bulge of one cubic
Bezier segment relative to the chord through that segment's endpoints:

```nui
point 膨らみ点 = bezierBulgePoint(
  source: ベジェ線,
)
```

`source` is required. `segmentIndex` is an optional numeric value with default
`0`; canonical serialization writes `segmentIndex: 0` when it was omitted.
Exactly one selected cubic segment is evaluated. The value must be finite,
non-negative, integral, and within the source segment range.

For the selected segment `P0, P1, P2, P3`, let `B(t)` be its cubic curve,
`D = P3 - P0`, and `L = |D|`. Interior candidates satisfy
`cross(D, B'(t)) = 0`, where `B'(t)` is quadratic. Candidate scores are the
unsigned perpendicular chord distances
`abs(cross(D, B(t) - P0)) / L`. Thus an S curve compares absolute distances on
both sides of the chord. Endpoints are not added as ordinary candidates. A
flat derivative scalar uses `t = 0.5`; a completely chord-collinear curve
therefore returns its zero-bulge point at parameter `t = 0.5` rather than an
assumed geometric midpoint. Candidate selection uses the common tie-break:
larger score, then closer to `t = 0.5`, then smaller `t`.

If `L <= EPSILON`, the selected segment has a degenerate chord and evaluation
reports a geometry error. The source is accepted based on runtime computed
geometry `kind == "bezierCurve"`, not the declaration type: original Bezier
geometry and Bezier geometry produced by split, trim, or extend are accepted;
other computed kinds such as line, arc, or offset line produce a geometry
error, while missing or disabled sources produce a dependency error.

`bezierExtremePoint(...)` and `bezierBulgePoint(...)` are also supported as
identity-free pure `point` initializers. Their `source` is a resolved geometry
value target and may be either a drawable Bezier curve or a pure `bezier(...)`
path value, including supported Module local, export, and cross-document value
flows. They use the same segment validation, direction normalization, candidate
selection, and degenerate-chord rules described above; pure failures are stored
on the value occurrence and do not allocate a drawable identity.

## Geometry selection and attribute application

A `namespace NAME { ... }` is a pure lexical scope. It can nest at any depth;
`A::B::P` resolves each segment using the same lexical lookup. It has no
drawing identity, evaluation gate, runtime parent or Layer/Style attributes.

A `group` is an ordered geometry set, not a block or scope:

```nui
namespace Face {
  point Base = coordinate(x: 0, y: 0)
  line Edge = segment(start: Base, end: (20, 0))
}
group Piece = Face::*
group Outline = [Face::Edge]
group Together = [Piece, Outline]
```

A wildcard recursively selects authored drawables and Module instances in a
namespace, including the concrete drawables of each selected instance. A set
can contain explicit drawable references, admissible public instance members,
and other sets. It does not select a const or create additional drawables.
Composition preserves the first authored occurrence of each identity, ignores
duplicate occurrences of that identity, allows an empty set and diagnoses
cycles or unresolvable selectors. Concrete repeated and conditional occurrences
are selected through the same evaluated occurrence mapping. A namespace is
not directly placeable and a set is not a lexical reference receiver or a
`path[]` value. Private Module geometry can belong to an instance's set without
becoming externally referenceable.

`apply Piece(layer: Finished, style: OutlineStyle)` changes the Layer and/or
Style of exactly those drawables. It creates no extra geometry or scope.
An omitted attribute leaves the previous attribute intact. Same-level direct
attributes and apply statements are ordered by Source position; the later
assignment wins for its specified Layer or individual Style properties. Unspecified
Style properties retain their earlier values. Module definitions' contributions
are resolved first; caller-side apply affects only the selected instance later,
regardless of import order. Nested instances follow the same rule.

Ordinary `if` and `for` remain the computation controls. Authored `enabled`
and `visible` options, including on drawables, transformations, Module instances,
Layers, and Styles, are retired. A non-drawing geometry const may supply geometry
without adding a drawable. Canvas visibility is a view operation, and selected
Layers govern formal output independently. User-defined values and parameters
with the same names remain ordinary values. Old `group { ... }` blocks and
`module::` are rejected; `nui 1` is the single public grammar.

Invalid dependencies and cycles are diagnostics, not normal valid geometry;
non-executed branches are not required by output merely because an unevaluated
descendant is selected.

## Style declarations and presentation properties

A `style` defines reusable drawing properties. The supported properties are
independent: `width` is a finite non-negative decimal
pixel literal with the required `px` suffix; `lineType` is `solid`, `dashed`, or `dotted`; `color` is a theme role
(`foreground`, `muted`, `accent`, `info`, `warning`, or `error`) or `#RRGGBB`;
`fill` and `background` each accept the same theme roles, `#RRGGBB`, or
`none`; `fillOpacity` is a finite number in the inclusive range `0..1`.
`none` explicitly clears the corresponding inherited paint. Omission contributes
no value. The former compound `stroke:` property is invalid. A Style may
contain only these six properties. Duplicate properties are errors.
Write one property per line, with a comma after each non-final property.
The final property before the Style's own closing brace may omit its comma,
including when blank lines or comments intervene.

`background` affects text labels only. A resolved paint draws one opaque,
borderless rectangle for the full logical text block immediately before that
label's glyphs in Canvas, label Preview, Output Preview, SVG, and print/PDF.
It follows the label transform, uses one quarter of the font size as padding,
and gives lines the conservative width used for natural SVG glyphs. A block
of entirely empty lines is not painted. The default is no background.
This paint is independent of stroke and closed-path fill, has no separate
identity, and does not change selection, references, or geometry.

Only `background` also accepts `autoContrast(foreground)`, with exactly one
positional, non-optional `string` argument. A literal string or a supported
authored string const, public palette value, typed record field, or concrete
Module string parameter follows its normal lexical and instance binding. This
recipe cannot be used as a scalar function or as shape paint. Undefined or
private values, incorrect types, and malformed calls are errors.

With a valid `#RRGGBB` argument, use the WCAG contrast ratio against the
effective opaque Canvas theme backdrop, or against white for Output Preview,
SVG, and print/PDF. At an unrounded ratio of at least 4.5:1, clear the
background (including inherited paint). Otherwise pick the more contrasting
of `#222222` and `#FAFAFA`; if neither reaches 4.5:1, pick the more
contrasting of black and white. Ties favor the first listed alternative.
A resolved string that is not `#RRGGBB` warns on its argument without
blocking output and paints the destination backdrop as a rectangle. Neither
case changes the text color, samples overlapping geometry, or fills the
whole output page.

Legacy `profile` declarations and `for @Profile` Style blocks are rejected by
the parser.

A Style may also use a bare name for `color`, `fill`, `background`, `width`,
or `fillOpacity`. Resolve the name in the existing Source lexical scope of
the Style, regardless of declaration order. For color, fill and background, a const target
must be a `string` const initialized directly to a fixed `"#RRGGBB"` literal.
For width and opacity, the target must be a `number` const initialized
directly to a finite numeric literal. Width uses pixels and must be
non-negative. Opacity must be within `0..1`; values are never clamped.
Write `width: sharedWidth` without a `px` suffix on the const reference.
An inline width still requires `px`. Direct theme roles and `none` retain
their paint meaning even if a const has the same name. Computed const
initializers and aliases are not accepted by this fixed-literal rule. The
Module parameter and optional fill exceptions below are separate.

For `color`, `fill`, and `background` only, a Style may also use an authored
`Instance.PublicConst` reference. Resolve the instance in the Style's
ordinary lexical scope (including namespace qualification), then
resolve exactly one public export slot of that instance's Module, including
a Module from a saved import. The slot may rename its backing declaration;
the backing declaration must still be a `string` const initialized directly
to a fixed `"#RRGGBB"` literal. Private or unknown members, other kinds or
types, optional/indexed/nested member access, and computed or invalid color
values are errors rather than fallback to a default color. Width and
opacity do not accept public const references.

The same three paint properties may read `Colors.ink` from a directly
constructed `const` record in the file or a static namespace. The field must
be a required `string` whose selected value is a direct fixed `"#RRGGBB"`
literal or a public fixed-color const as defined above. For a default of a
file-scope record defined in the same file, resolve the selected initializer
at that definition. Otherwise the explicit value resolves at the
constructor. The Style uses its own ordinary lexical scope. Optional,
computed, copied, indexed, or dynamically scoped values are not fixed-color
sources. Invalid or unavailable values are errors, not fallback
colors. Width and opacity do not accept record fields.


Inside a Module body, a bare `color`, `fill`, or `background` value can also
resolve to a non-optional `string` parameter of that Module. The nearest lexical
binding owns the name; a closer declaration does not fall through to an
outer parameter. Each concrete call must prove a fixed six-digit hex
literal, a direct fixed-color const, or a valid public palette const via
its existing argument, omitted-argument default, or permitted parameter
forwarding. A concrete supplied argument at file scope or inside any number of
nested static Groups rooted at file scope may also read the same fixed-color
record field described above. Defaults use definition scope and only apply to omitted
arguments. Supplied arguments use caller scope. This fixed-color parameter
rule rejects computed or optional strings, theme-role strings, and refused
public values without falling back to the default. Ordinary string parameters
that do not supply a Style keep their usual rules. Materialization uses
each concrete instance's paint without changing source parameter or Style
identity, selector precedence, or drawing geometry.

For `fill` only, a bare name inside a Module or its static Groups may also
resolve to an immutable `string?` parameter or `const` of that same Module.
The nearest lexical binding wins. Use a `const` for a computed value such as
a conditional color choice. Read the value of the concrete instance, including
when the Module comes from a saved import. A present string must be a six-digit
`#RRGGBB` color. `none` explicitly clears inherited fill, without affecting
stroke, and is different from omitting the property. A paint read sees the
same resolved color, and its supplier follows the ordinary `sourceName`
rules. An invalid color or
unavailable value is an error, not `none` and not a fallback to inherited fill.
This exception does not allow direct expressions, mutable or dynamic-loop
bindings, or optional public palette or record field references.

A Style may be declared at the file root, in a namespace or Module. Its
selector resolves to the nearest accessible Style declaration. Same-scope
duplicates are errors, and other declaration families do not shadow a Style.
An optional ordered selector list follows a drawable or instance name (or the
keyword on an anonymous drawable), for example `line [Guide] = segment(...)`
or `instance Use[Guide] in Finished = Shape()`. Style properties merge
independently. A namespace contributes no Style. An instance selector resolves
at the caller and contributes to its descendants; a caller-side `apply` follows
the ordered attribute rules. A Style declaration itself applies nothing.

An explicit width of `0px` (including decimal zero such as `0.0px`) is retained
as the effective width and suppresses ordinary geometry strokes in Canvas,
Output Preview, SVG, and print/PDF. Fill remains independent, so an eligible
closed path can render with fill and no outline. A zero-width element keeps its
geometry, identity, references, measurements, and bounds. Selection and Pick highlights and auxiliary markers remain visible.
Omitted width still uses the `1px` default, and a later positive width overrides
an earlier zero normally. Inline widths without `px`, negative values,
non-finite values, and unsupported units are invalid.

Fill is presentation-only: eligible semantically
closed paths use the resolved fill below their stroke in Output Preview, SVG,
and print/PDF output; open paths, non-fillable targets, and self-intersecting
paths remain unfilled according to the existing evaluation diagnostics. The
construction Canvas also shows eligible fills underneath each path's stroke.
Canvas fills are on by default and can be hidden independently on each Canvas.
Visible fill interiors participate in normal click and hover selection; Reference
Pick and measurement keep their existing target rules. For visible normal
drawables, Canvas follows the same authored and expanded occurrence order as
output: later items cover earlier ones, regardless of geometry kind or
evaluation order. Text and display-only reflections use that order, including
when Canvas fills are hidden. Normal click and hover consider those items from
front to back. Reference images remain beneath the drawing; control points,
selection and other editing overlays remain separate. Canvas and output can
still include different visible items.

## Conditional and iteration control

The formal nui1 conditional form is:

```text
if (condition) {
  ...
}
```

The condition must be a `boolean` typed expression. An `if` body creates a
lexical scope. The nui3 container-name form is not retained; `if (...) as name`
is not part of nui1 v1. Stable identity is tracked by source statement identity,
so an `if` does not require a user-provided name.

The formal iteration form is:

```text
for i in range(min: 0, max: 4, step: 1) {
  ...
}
```

`i` is an immutable `number` binding that exists only in the body scope and is
referenced as `i`. `min`, `max`, and `step` are required numeric expressions.
Statement-for ranges are ascending only: `min <= max` and `step > 0` are
required. The generated values are exactly `min + n * step`, beginning at
`min`, and only values `<= max` are included. The final value is never clamped;
`max` is included only when the sequence reaches it exactly. Thus `min == max`
produces one iteration, and a step larger than `max - min` still produces one
iteration at `min`. The canonical source spelling uses the exact spacing
`range(min: ..., max: ..., step: ...)`. Statement-for has no separate display
option; `showGenerated` is not a valid argument. Generated drawables follow
the ordinary activity, visibility, ancestor, and Layer rules.
Non-finite operands, descending bounds, non-positive steps, and ranges that
would generate more than 1000 values are evaluation diagnostics. A loop does
not create an implicit outer binding. Each drawable declaration in a
statement-for has one deterministic, ordered zero-based occurrence collection
across its materialized instances; nested loops retain each occurrence path.
`Name[index]` addresses one occurrence. Within the same range body, a line
used by `from` without an index (including through a typed line alias) resolves
to its already evaluated occurrence in the current iteration, not a prior
iteration. Outside this frame-local lookup, bare `Name` is valid only when
exactly one occurrence is available and otherwise reports the existing
collection-index-unavailable diagnostic rather than selecting zero.

The iteration source may instead be an existing one-dimensional immutable
collection. Its binder has the collection element's exact accepted value type;
range binders remain `number`. A statement-for may declare repeated immutable
carry clauses between the source and body:

```text
for item in values
  carry total: number = 0
  carry label: string = "" {
  next total = total + item
  next label = label + string(item)
}
```

Each carry has an incoming iteration-start view inside the body and one final
escaped view after the loop. The initializer is the final value for zero
iterations. Every carry has exactly one `next` definition. All next
expressions are evaluated simultaneously from the same incoming carry
snapshot, alongside the iteration binder, immutable body values, and geometry
materialized in that iteration. `next` belongs to the nearest statement-for;
an inner loop cannot target an outer carry directly. Nested propagation uses an
inner carry initializer and the inner final value in the outer `next`.

## Modules

### Definitions and instances

A module definition and a module instance use different keywords:

```text
module Foo(
  base: point,
  seam: number,
) {
  ...
}

instance foo = Foo(
  base: A,
  seam: seam,
)
```

Module definitions are resolved within their definition namespace regardless of
source position. Recursive and mutually recursive module definitions are
forbidden.

Module arguments remain named-only. In a Module instance call only, an
unqualified caller-side binding name may use same-name shorthand:
`Foo(width)` means `Foo(width: width)`. This is named-argument shorthand, not
positional argument syntax. For example:

```text
instance foo = Foo(
  base,
  seam: seam,
)
```

is semantically equivalent to:

```text
instance foo = Foo(
  base: base,
  seam: seam,
)
```

The shorthand is valid only for a simple, one-segment, unqualified
caller-side binding name.
Qualified references, properties, indexes, literals (including `@option`
choice values), and compound expressions require explicit `name: value` form.
Other unlabeled values are not shorthand. Shorthand and explicit named
arguments may be mixed. Duplicate and unknown
shorthand-derived names use the same semantic validation and diagnostics as
explicit named arguments. Defaults, optionality, lexical binding, and type
checking are unchanged. After validation the shorthand is lowered through the
ordinary named Module parameter binding path; no positional or shorthand kind
exists in the runtime payload.

A parameter may be `point`, `line`, `path`, `number`, `string`, `boolean`,
`choice(...)`, a nominal record type, or a one-dimensional `T[]` whose element
type is one of those non-array value types. Singular geometry
parameters are resolved external targets exposed inside the module as read-only
aliases. A singular geometry parameter cannot be a transformation target. Geometry-array
parameters are immutable ordered values; they may be passed as inline literals or
named array references and do not have defaults.

Any scalar, geometry, record, or collection parameter may be optional by writing
`name: type?`. The older `name?: type` spelling is rejected. The parameter value
is the ordinary immutable optional value: omission without a default and
explicit `none` both produce `none`, while a supplied `type` value is assignable
to `type?`. Required consumers must resolve the value explicitly with `??`, an
optional `match` using `none` and `some <binder>`, an optional-result `if`, or
`?.` or `?#` where the result family supports it. There is no implicit optional
unwrapping.

Defaults are orthogonal to optionality. Existing default-eligibility rules are
unchanged: optionality does not make geometry, collection, or record parameters
default-eligible. An eligible optional scalar such as
`height: number? = 10` uses `10` when omitted, preserves `none` for explicit
`none`, and uses a supplied number otherwise. Scalar defaults are evaluated in
the module's parameter context and do not capture values from the module's
caller.

A Module parameter may instead declare a nominal read-only geometry view as
`name: instance ModuleName`, including a qualified definition name such as
`name: instance faceLib::Face`. The argument must resolve to an existing named
instance in the same caller Source. A namespace may qualify its name
(`face: Parts::Front`). The instance's Module definition must be the same
original declaration in the same document as the parameter's type; a
different definition with identical exports is not compatible. The defining
documents may be imported and import aliases do not change nominal identity.

Through the view, `face.Edge` names the producer's published geometry slot
and has its existing `point`, `line`, or `path` interface. It uses the existing
geometry and derived-point operand rules. Neither private members nor scalar,
Layer, Record or collection exports are exposed by the view. The view does
not create or copy an instance, does not allow modification, and cannot be
stored, returned, forwarded as a view, defaulted, made optional, or wrapped in
an array. Generated instances and instances in another Source are not
arguments. Each geometry use follows the same geometry target and instance
failure-atomicity rules as passing that member explicitly.

The existing Module v1 evaluation-limit atomicity is retained: an instance is
evaluated as an atomic module operation within its evaluation limit, and a
failed instance does not leak partially valid materialization as normal output.

### Instance computation and presentation gates

An instance may carry its own direct gates:

```text
instance foo = Foo(
  base: A,
  seam: seam,
)
```

The instance may select a Style and Layer; authored activity options are retired.

A calculation-only call uses `const instance` with the otherwise identical
named Module call syntax:

```text
const instance face[Guide] in Draft = Face(base: A)
line Neck = from(source: face.neck_line)
```

It is permitted in the same declaration positions and lexical scopes as an
ordinary instance, including imported Modules. Its export names, nominal
instance parameter compatibility, public/private access and geometry stage
identity follow the same rules. The Style and Layer references are statically
checked; neither produces drawing or Layer membership for the calculation-only
call. Explicit Style-property reads apply the same inherited and local
overrides as an ordinary call.

Only the actual compiler-resolved demands from public scalar or geometry
members (including uses through a nominal read-only instance argument) are
evaluated, together with their transitive dependencies, selected control-flow
branches, actual collection members, defaults, and nested calls. Multiple
demands on one occurrence are combined. Merely passing an instance or unused
argument does not request its contents. An ordinary independently needed
geometry argument is still evaluated normally. All declarations remain subject
to static syntax, type and cycle checks; unused runtime construction errors
are not evaluated. If any demanded export fails, the whole calculation-only
occurrence is unavailable for that evaluation: no consumer may retain another
successful export from it. Separate independent occurrences remain valid.

Calculation-only geometry is a value, not an ordinary Canvas drawable,
selection target, Layer member or formal output item. Its presence is not
controlled by Layer visibility. Outer geometry constructed from the exported
values follows its own ordinary presentation and output rules. No
`enabled` or `visible` option is introduced; `if` and `for` still govern
evaluation. A current unambiguous Source value inspection or Reveal in Canvas
may request an otherwise omitted value with its dependencies. Its evaluation
and diagnostics are request-local; a Reveal is a temporary non-selectable
overlay and never changes the ordinary Canvas frame or output.


### Definition-root references

A leading `::` starts at the innermost defining Module root when written in
that Module, and at file root otherwise. It does not depend on the caller or
instance name. Use `::top` or `::highlight::upper` at arbitrary namespace depth
to avoid lexical shadowing. The same root resolution applies to eligible typed
values, geometry operands and properties, and public export targets, respecting
each consumer's type, reference, and evaluation-stage rules. A definition cannot
use a leading `::` to bypass its closed scope and reach the file root.

The former `module::Name` syntax is invalid; use the definition-root spelling
`::Name`. An ordinary unqualified reference still resolves to its nearest
accessible declaration.

### Visibility and exports

Module members are private unless listed in the Module’s optional, single
top-level export block. An ordinary entry maps a public identifier to an
existing named drawable, eligible named const or direct `panel` within that
Module. The panel slot makes only its named sections and marks available to
sewing through that instance. An ordinary entry can
also map a public name to a required single input of that Module: a geometry
input (`point`, `line`, or `path`) or a primitive input (`number`,
`boolean`, or `string`), a nominal Record with only ordinary number fields,
or a `number[]` or `point[]` input for ordinary typed reads. The slot retains the actual typed parameter binding
of each instance as a read-only operand and creates no geometry or value
declaration. It grants no mutation rights. Specialized Style and Record
constructor string consumers retain their existing named-const proof. Direct Record reads
retain the nominal field binding and version; indexed collection reads and length
(including empty collections) retain the actual ordered input value. Computed Record
fields, other collection types, optional and defaulted inputs are outside this
direct publication contract. Explicit aliases and bare
shorthand refer to the same parameter while the public slot has its own
identity. A directly published required point input can be a layout origin
when it is proved to be the instance's ordinary named caller point; literal,
immutable, derived or ambiguous origins remain unsupported. The independent
geometry set origin rule and matching receiver for direct instance placement
remain unchanged. A typed
Layer entry maps a public Layer identifier to a named Layer owned by that
Module. Public identifiers are unique within their own namespace.

```text
point 頂点 = tangentOffset(...)
const 実高さ: number = サイド#length
const 輪郭: path[] = [サイド, 裾]

export {
  角: 頂点,
  実高さ,
  輪郭,
}
```

An ordinary entry may use `PublicName: InternalTarget`, or a simple unqualified
identifier as same-name shorthand. `export { Corner }` means
`export { Corner: Corner }`. The two forms can share a block. Qualified
references, properties, indexes, and expressions are not bare entries.
`export { top: ::top }` explicitly selects the owning Module's body
point; this is the same ordinary export as `export { top: top }` when the
two targets resolve to the same declaration. The key on the left names the
public slot; a caller still writes `face.top`. Similarly,
`export { Wire: ::head_dart_lower }` publishes the ordinary curve with
its existing `path` interface; the caller still writes `face.Wire`.

A direct entry `const Name: Type = initializer` declares one ordinary const
in the enclosing Module body and publishes it as if the table contained
`Name: Name`. It creates no additional scope or evaluation. References inside
the Module can use that name before or after the table under the ordinary
const rules. Only declarations that are eligible for an ordinary const export
are eligible here; this form does not permit other declaration kinds or
restore the old `export const` prefix.

A complete direct const entry ends at a top-level newline, a top-level comma,
or the closing brace. Commas and newlines inside types or initializers are
not entry separators. Explicit, shorthand, and typed Layer entries still
require a comma before a following entry. One table can mix all these forms.
A malformed or unclosed table does not publish any partial entry.

A direct const has one physical name but two identities, internal and public.
Source operations at the declaration select the internal const; a member
reference from outside selects the public slot. Renaming one side moves the
ordinary const immediately before its export table and replaces the original
entry with an explicit mapping at the same position. Renaming the public
side yields `New: Old`; renaming the internal side yields `Old: New`. Public
documentation stays with the mapping. The initializer, the other identity,
and unaffected entries are preserved. The Source editor refuses the rename
if it cannot prove the exact declaration and source ranges or preserve the
existing references and applicable saved imports.

The typed form `layer PublicName: layer InternalLayer` publishes a named Layer
declaration owned by the Module. For the same name, `layer Outline` means
`layer Outline: layer Outline`. In an explicit mapping both `layer` keywords
remain required; a keyword on just one side is invalid. A qualified Layer
target requires an explicit mapping. Public Layer and ordinary names are unique
within their own namespaces, and may have the same spelling across them.
The right side selects the Layer namespace; an ordinary entry cannot publish
a Layer. The builtin `default` is not
publishable. This public slot creates no value export or drawable. It is
available only as a Layer selector on an instance in `print` and `svg`.

A relative declaration path such as `Outline::Corner` can traverse ordinary
namespaces owned by the Module. The same declaration cannot be published twice.
Same-name mapping and a trailing comma are allowed. An absent or empty
block publishes nothing.

An explicit conditional point entry uses `PublicName?: NamespaceName::PointName`.
It publishes an immutable optional `point?`, not a drawable. In this form the
first namespace must be directly inside the then branch of an `if` directly
in the Module body. The named point may be in that namespace or additional
static namespaces. All segments must resolve uniquely. This form does not
admit an else branch, another conditional, a loop, another Module's member,
or a path or other non-point geometry. It does not change ordinary export or
general reference visibility.

The public slot is stable in all instances, and the `?` is a marker rather
than part of its name. A selected branch publishes that instance's point; an
unselected branch publishes `none` without evaluating its geometry or
creating another drawable. An invalid reference or a selected point that
fails to evaluate is an error, not `none`. The caller can use
`instanceName.PublicName?#x ?? 99` or bind the member to a `point?` const
and use safe property access on that value. An unguarded property or a
required point alias is not admitted. Conditional entries use the ordinary
public-name namespace and duplicate-target rules, and may share a valid
export block with ordinary entries; a malformed or invalid entry prevents
partial publication. Source tools preserve the separate public identifier,
marker, and internal namespace and point identities.

An explicit ordinary mapping may also publish an existing geometry operand,
such as a generated named part, a public member of a nested instance, an
endpoint, or a selected geometry occurrence. The right side must resolve in
the table's ordinary Module scope and retains the exact `point`, `line`, or
`path` type, source owner, and stage of the equivalent geometry read at that
position. Index expressions evaluate in the defining instance; an invalid
index does not select a different item. A whole collection, a Group, a scalar
attribute, a preview-only drawable, and a construction or compound expression
are not direct geometry exports. To construct a new value or explicitly widen
its type, use a typed `const`. An operand export is read-only: it does not add
a drawable or create another writable alias of an existing drawable.

Callers use the public name, for example `foo.角`. An explicit reference to
a private member gets the dedicated `module-private-member` visibility
diagnostic rather than treating it as a missing name.

The public entry and its internal target have separate source identities.
Go to Definition from an external use lands on the entry’s left side; the
right-side path segments resolve to their internal declarations. Find
References and Rename on a public name use the public slot and its external
uses (including mutation selectors where permitted for named drawables), not
the backing name. Find References and Rename on an internal declaration use
its internal references,
including the relevant right-side export path segment, and never change the
public slot or its external uses. A shorthand identifier has both identities.
At that token, Go to Definition, Find References, Rename, and Hover select the
internal declaration. External references select the public slot. Renaming
only the public name expands `Old` to `New: Old`; renaming only the backing
name expands it to `Old: New`. Layer equivalents preserve both `layer`
keywords in the expanded mapping. Formatting preserves the authored form.
An export entry is not an executable declaration and does not create a new
drawable. A geometry-operand entry reads the existing value through its own
public slot; the slot and the actual geometry owner remain distinct.

The old Module member declaration modifier is not supported. File-level
`export module`, `export record`, and `export alias::Name` are unchanged.

### Immutable single-geometry reference values

Typed declarations may create one immutable geometry value with `const` and an
ordinary reference, a named reference initializer, or a pure-construction initializer:

```text
const origin: point = A
const edge: line = AB
const outline: path = edge
const sameOrigin: point = origin
```

The declared type is retained at every alias boundary. Assignability is
directional: `point` accepts only `point`, `line` accepts only `line`, and
`path` accepts `line` or `path`. A `path` value cannot be assigned to `line`,
and a geometry value cannot be assigned to a scalar or record type. Aliases
follow the ordinary lexical namespace, dependency, module
parameter, and export rules; alias chains are allowed when each step is
assignable.

A singular `const` with declared type `point` or `path` may also write the
reference as its entire initializer: `const origin: point = from(source: AB#start)`
or `const outline: path = from(source: AB)`. The one named `source` argument
must be a compatible geometry reference; a point reference may name a
derived point. Resolution and transformation-prefix selection happen at
the written reference. The initializer neither creates a drawable nor
provides permission to mutate its source. These forms are allowed at file
scope and in static Groups, including Groups inside a Module. They do not
extend `from` to a general pure construction, a geometry argument expression,
or a branch or carry expression. `line`, optional types, and collections do
not use this form, and no drawable metadata is permitted.

The initializer may be an existing bare geometry reference accepted by the
existing geometry resolver, or one of the currently implemented pure
construction forms:

```text
const originPoint: point = coordinate(x: 10, y: 20)
const polarPoint: point = polar(from: originPoint, angle: 90, distance: 20)
const middlePoint: point = between(start: originPoint, end: (30, 20), ratio: 0.5)
const edge: line = segment(start: originPoint, end: (30, 20))
const fromEnd: point = onLine(from: edge#end, distance: 5)
const polarEdge: line = polar(start: polarPoint, angle: 30, length: 100)
const polarPath: path = polarEdge
const outline: path = segment(start: originPoint, end: (30, 20))
const roundedOutline: path = arc(center: originPoint, radius: 10, start: 0, end: 90)
const curvedOutline: path = bezier(
  start: originPoint, end: (30, 20),
  startAngle: 0, startLength: 10, endAngle: 180, endLength: 10
)
const polygon: path = polyline(
  points: [originPoint, (30, 20), (10, 40)], closed: true
)
```

`coordinate` and point `polar` produce `point`; `segment` and line `polar`
produce strict `line`; and direct
`arc` produces broad `path`. The directional `line -> path` interface rule
also permits the `segment` path form. Direct `arc` accepts the same
`center`, `radius`, `start`, `end`, and optional `direction` values as its
drawable construction; `direction` defaults to `@counterclockwise`. A
single-geometry value is `const`-only.
These values are source-level immutable values, not drawable elements and not
scalar runtime values. They do not create a new element, computed drawable
geometry entry, or synthetic `ElementId`; direct arc and pure through values
are stored in the immutable geometry-value store with identity-free center,
endpoint, radius, angle, sweep, tangent, and length fields. Pure `through(...)`
is a `path` construction with `point1`, `point2`, and `point3`, plus optional
`start` and `end` angles defaulting to 0 and 90 degrees; it is counterclockwise.
Duplicate or collinear points fail at runtime through the occurrence-owned
geometry-value diagnostic channel. Geometry consumers resolve these values
through the shared runtime target boundary. Pure `bezier(...)` is also a
`path` construction and accepts the drawable Bezier arguments `start`, `end`,
`startAngle`, `startLength`, `endAngle`, `endLength`, and optional
`intermediates`. It stores identity-free cubic segment geometry and its
computed length, supports multiple intermediate segments, and is consumable by
the existing path-compatible readers. Unavailable or non-finite Bezier inputs
fail through the occurrence-owned geometry-value diagnostic channel; they do
not create a drawable identity. Pure `polyline(...)` is also a `path`
construction and accepts the drawable `points` and `closed` arguments. It
stores ordered identity-free line segments, preserves duplicate points, adds a
closing segment only when needed, and requires at least two open points or
three closed points. Unavailable points and invalid cardinality fail through
the occurrence-owned geometry-value diagnostic channel. `join(paths: ..., closed: ...)`
is an implemented path construction for both drawable `line` declarations and
immutable `path` values. Its required `paths` argument has type `path[]`; the
existing directional covariance also accepts `line[]`. The list is evaluated
in authored order and preserves duplicates. A later path is accepted when its
authored start meets the current chain end; otherwise its computed view is
reversed when its authored end meets. The evaluator first attempts this rule
with the first path in authored orientation. Only when continuity or closure
validation fails, and there are at least two paths, it retries once with the
first path reversed. Later paths still use the authored-start-first rule. The
first successful candidate wins, so authored orientation has priority when
both candidates succeed. If both candidates fail, the authored attempt's
continuity or closure diagnostic is retained. Unavailable dependencies,
invalid sources, and unsupported geometry do not trigger a retry. No route
search, reordering, snapping, connector, trimming, simplification, or
deduplication occurs. Open joins validate adjacent connections; `closed: true`
additionally validates the last-to-first connection and never synthesizes a
closing segment. Empty lists, discontinuities, unavailable dependencies, and
invalid sources fail with an actionable evaluation error. The result retains
each source's exact
primitive order and geometry, including nested joined paths and degenerate
primitives, and exposes the common path length, endpoints, and first/last
usable tangents. For a drawable declaration the persisted element type is
`joinedPath` with `pathIds` and `closed`; for an immutable value the result has
no drawable identity and runtime failures belong to its value occurrence. Point
`between(start: ..., end: ..., distance: ...)` and
`between(start: ..., end: ..., ratio: ...)` are implemented pure `point`
initializers. Exactly one of `distance` and `ratio` is required: distance is
measured from `start` toward `end`, while ratio `0` is `start` and ratio `1` is
`end`, including directed extrapolation outside that interval. A distance
placement cannot evaluate coincident endpoints, while a ratio placement keeps
the drawable coincident-point behavior. `onLine(from: ..., distance: ...)`
and `onLine(from: ..., ratio: ...)` are likewise pure `point` initializers;
they retain the full line/path value and endpoint direction for path-distance
traversal. Exactly one placement mode is required, and unusable or degenerate
line-like geometry fails through the occurrence-owned geometry-value
diagnostic channel. These pure division forms do not allocate a drawable
identity. Point
`intersection(line1: ..., line2: ..., index: ..., extensions: ...)` is also an
implemented pure `point` initializer. Both inputs resolve through the shared
line-like geometry target boundary and may be drawable or immutable `line`/
`path` values, including Module local, export, and cross-document flows. The
`index` defaults to `0` and `extensions` defaults to `false`; the construction
uses the existing deterministic line-intersection ordering and finite-versus-
extended geometry rules. Same-source inputs, parallel or unavailable inputs,
non-intersections, invalid indexes, and out-of-range indexes fail through the
occurrence-owned geometry-value diagnostic channel. Pure intersection values do
not allocate a drawable identity. Point
`offset(from: ..., dx: ..., dy: ...)` is an implemented pure `point`
initializer using the drawable point-offset semantics and defaults.
The point offset expressions `P + (dx, dy)` and `P - (dx, dy)` read the
resolved point `P` and respectively add or subtract the two numeric
components in millimetres. The result is an immutable, identity-free point
value; it does not declare a drawable. Either component can be a numeric
expression, evaluated with the usual precedence and lexical visibility.
The point operand can be a drawable, a point-valued reference, a selected
collection member, or a resolved generated occurrence. The addition and
subtraction forms are equivalent to `offset(from: P, dx: dx, dy: dy)` and
`offset(from: P, dx: -(dx), dy: -(dy))`. Unavailable inputs and non-finite
results follow the existing point offset diagnostics; no zero coordinate
is substituted. The pair syntax is specific to this operator: it does not
add an ordinary tuple, point–point arithmetic, or a scalar conversion.
Point offsets can initialize a `const ...: point` and supply a point input,
including a label anchor or a Module point argument. Point
`polar(from: ..., angle: ..., distance: ...)` is an implemented identity-free
pure `point` initializer using the drawable point-polar geometry and defaults
of `angle: 0` and `distance: 0`. Line
`polar(start: ..., angle: ..., length: ...)` is an implemented identity-free
pure strict-line initializer using the drawable line-polar geometry and
defaults of `angle: 0` and `length: 100`; its strict `line` result participates
in the existing `line -> path` assignability rule. Neither pure polar form
allocates a drawable identity. Line
`commonTangent(first: ..., second: ..., kind: ..., side: ...)` is an implemented
identity-free pure strict `line` initializer and is also assignable to `path`.
The static input boundary accepts `line` or `path` references, but runtime
evaluation requires both inputs to be computed `arcLine` geometry; this includes
drawable arcs and pure `arc(...)` or `through(...)` values. `kind` is required
and accepts `@external` or `@internal`; `side` is required and accepts `@left` or
`@right`. The four choices are evaluated from resolved typed expressions, so the
construction introduces no source-name lookup. Missing, disabled, invalid,
non-arc, coincident, concentric, or otherwise impossible inputs fail through
the occurrence-owned geometry-value diagnostic channel. The same target boundary
preserves Module locals, exports, instances, and cross-document flows. Pure
common-tangent values do not allocate a drawable identity. Path
`offset(sources: ..., distance: ..., side: ..., closed: ..., suppressTrimWarnings: ...)`
is an implemented pure `path` initializer using the drawable line-offset
geometry, ordering, defaults, validation, and trimming behavior. Both pure
forms are identity-free and remain consumable by the existing compatible
geometry readers; runtime failures use the occurrence-owned geometry-value
diagnostic channel. `mirrorCopy` is an authored `line Name = mirrorCopy(axis1: ...,
axis2: ..., baseLines: ...)` display-only declaration. Its valid, distinct
two-point axis reflects every line-like source independently. Each source keeps
its own segment order and orientation; line endpoints, Bezier controls, arc
radius, and signed sweep are reflected without connecting different sources or
adding segments. `baseLines` accepts individual line-like references and named
`path[]` values. The inline list may mix individual paths and named path arrays
in authored order, including repeated references. A geometry set or namespace
is not a `path` or `path[]` value.
The declaration is the single preview owner. Each reflected element takes the
effective stroke and fill of its own source. Paint properties contributed to the mirror declaration by a direct selector
or an applicable `apply` override the source; omitted properties retain the
source paint. An explicit `fill: none`
clears the fill. A source-less path value instead uses the owner's ordinary
effective Style. Separate contours retain
their semantic closedness. Open, non-fillable, and self-intersecting paths
are not filled. A self-intersecting closed contour with requested fill retains
its stroke and reports a fill warning on the mirror declaration.

The Canvas uses the same per-source stroke and fill when Canvas fills are shown.
Each reflected contour is painted separately; a width-zero stroke does not
suppress its fill. Reflections remain display-only, except that a current visible nonzero-width
Canvas stroke may be selected solely to navigate to the mirrorCopy declaration
(F12). Its interior is not a selection target. This applies to root declarations
and same-file Module Examples, not to an imported Module definition.
When Geometry
Names is enabled, one display-only label shows the declaration name at the
start of the first visible nonempty reflected group. Output Preview and
SVG/PDF/print fill eligible closed contours in the existing fill path; a
`width: 0px` stroke is not drawn. The declaration owner must belong to a placed
geometry set or Module instance with a selected output Layer. The source must
evaluate successfully. It does not use the source element's output Layer or
Canvas-only filters. Reflected primitives have no geometry identity and are
unavailable to geometry references, `path` values, transformations, editing,
dragging, Reference Pick, reference copy, or geometry completion. The obsolete pure initializer `const X: path =
mirrorCopy(...)` and references to the preview name are rejected with explicit
Source diagnostics. Source, axis, parameter, Module and selected membership changes follow canonical dependencies; failed evaluation
does not retain an earlier preview or reflected output. `corner` and other
deferred constructions remain unsupported.

The same form is available for root declarations, module locals, and exported
members. Module parameters are declared in the Module signature rather than
with this local `const` alias syntax; a parameter whose interface is `point`,
`line`, or `path` can still be used as a geometry reference on the right-hand
side. An exported alias is referenced through its instance with the ordinary
qualified form, for example `front.outline`.

## Declarative transformation recipes

Drawable geometry retains an authored sequence of transformation recipes:

```text
extend AB#end(to: A)
move [AB, C](from: A, to: B, scale: 1, angleDeg: 0, mirrorX: false)
reverse AB()
```

Every header selector is a bare lexical reference. It selects a drawable owner,
an explicit `#start`/`#end` endpoint for `extend`/`edge`, and optionally a generated
occurrence (`Mark[2]`). Member selectors use `.`, but mutation still requires a writable drawable owner; a readable alias alone does not authorize mutation.
Targets are mutation selectors, not geometry value reads. Coupled selectors
retain authored target order. Bulk and indexed recipes combine in source order
for each occurrence; an unavailable explicit occurrence is an error and an
empty bulk selection is a no-op. No occurrence silently defaults to zero.

For `edge`, a unique point of contact between the finite source paths remains
a single intersection when an auxiliary endpoint tangent extension overlaps
the other finite path from that contact. The connected tangent overlap does
not produce extra roots. Isolated extension intersections remain eligible
and are ordered by distance along the first path, then the second path, then
the intersection coordinates. The index is zero-based. Positive-length
finite overlap, an unrelated extension overlap, or extension overlap without
a finite contact is ambiguous and remains an error. Straight portions with
a representable positive separation remain separate, including small gaps
between overlap intervals; a root-deduplication tolerance is not a topology
tolerance. A connected overlap is classified before deduplicating the
remaining isolated extension roots. The result is invariant under translating
both paths without changing their shape. Both selected
endpoints are changed together; an invalid index or ambiguous intersection
does not change either endpoint. This is the endpoint-mutating edge contract,
not a change to the intersection point or cornerRadius constructions.

Every geometry **value** reference selects exactly the recipe prefix preceding
its source use. This applies to `L`, derived points such as `L#start`, numeric
properties, geometry builtin operands, arrays, and Module arguments. Reads in a
recipe's arguments see the state before that recipe, including when a coupled
operation targets the referenced owner. They never see partially transformed
output. In `move`, `from` is required. If `to` is omitted, its destination is
the same evaluated point as `from`: there is no translation, but scaling,
rotation, and reflection still apply around that pivot.
Conditional control can omit a recipe; later recipes continue from the
unchanged geometry.

A typed geometry `const` permanently captures its initializer's owner,
occurrence and prefix identity. Aliasing, arrays, Module parameters and generated
scopes preserve that identity. It remains parametric: upstream input edits
reevaluate the selected prefix without selecting a later prefix or freezing
coordinates. Moving the initializer in source intentionally changes its
selection. Const geometry values are not drawable. A declaration using
`from(source: saved)` materializes an independent drawable owner with its own
style and transformation chain.

```text
line L = segment(start: (0, 0), end: (100, 0))
const original: line = L
move L(from: (0, 0), to: (10, 0))
const shifted: line = L
reverse L()
const reversedStart: point = L#start
line original_preview = from(source: original)
line shifted_preview = from(source: shifted)
```

Here `original_preview` is `(0,0)→(100,0)`, `shifted_preview` is
`(10,0)→(110,0)`, `reversedStart` is `(110,0)`, and final drawable `L` is
`(110,0)→(10,0)`. The previews have distinct drawable identities.

The compiler's canonical dependency graph still resolves lexical declarations,
legal forward declarations, construction prerequisites, and genuine cycles.
Source position selects a geometry prefix; it does not impose an independent
source-order evaluation schedule. Anonymous internal prefix nodes are not
source symbols or drawable checkpoints.

Public transformation stages are removed. Transformation `as name`, `.base`,
`.final`, named/nested stage reads, stage targets and stage branches are errors.
There is no compatibility parser, migration, Quick Fix or fallback-to-final.
Ordinary geometry properties, `L#input#argument` construction reflection and
`import "./library.nui" as lib` remain valid with their distinct meanings.
Old call-shaped mutation forms remain invalid. Supported recipe forms use the
bare target selectors shown above.

## Text interpolation

Binary `+` concatenates two `string` operands in order, with the same
precedence and left associativity as numeric addition. `number + number` is
unchanged, and mixed string/number operands require an explicit conversion.
A `const` string expression may use concatenation without gaining template
interpolation.

Text interpolation uses `${...}` with a typed expression. Ordinary references
inside a hole use bare names. Operators do not need surrounding spaces:
`${n+3}` means the same addition as `${n + 3}`, not a lookup for a name
spelled `n+3`:

```text
text note = label(
  text: "縫い代 ${seam} mm",
  anchor: A,
  size: 3,
)
```

The root type of a typed interpolation hole must be `string`, `number`, or
`boolean`. A boolean hole is rendered as the lowercase text `true` or `false`.
This is text-template-local presentation behavior, not a general implicit
boolean-to-string conversion in nui1. Direct `choice(...)` interpolation
remains unsupported. A choice can be interpolated only after explicit
conversion, for example `${string(side)}`, whose root result type is `string`.

When the outer expression in `label(text: ...)` is a concatenation, each
direct quoted fragment is a text template. Other operands must produce a
`string` and retain ordinary expression precedence and evaluation. For
example, `fallback ?? "A" + "B"` is `fallback ?? ("A" + "B")`, not
`(fallback ?? "A") + "B"`. Break long source
expressions between operands or within a text interpolation hole. Physical
source newlines are permitted **only within** the typed expression between
`${` and `}` of a label text template; opening, closing, operator, and
parenthesized expression boundaries all use ordinary expression whitespace.
Literal text outside a hole (including ordinary non-template strings) still
cannot contain physical newlines. Source line breaks inside holes, indentation,
and `+` insert no displayed characters; use `\n` or `\r` in a literal
to display a line break. For example:

```text
const seam: number = 7
const title: string = "縫い代"
text note = label(
  text: title + ": ${seam} mm\n" +
        "前身頃",
  anchor: (0, 0),
  size: 3,
)
```

The old `{@name}` interpolation is removed. Ordinary `{` and `}` in text are
literal characters; nui1 does not require a special escape merely to write
literal braces.

## Text label layout

A label's authored `anchor` is a point in Y-up drafting coordinates. The
optional `anchorPosition` argument selects the point of the whole logical text
block placed there. It accepts exactly the choice literals `@topLeft`,
`@bottomLeft`, `@topRight`, `@bottomRight`, `@topCenter`, and `@bottomCenter`.
Omission is equivalent to `@topLeft`. This choice does not change the relative
alignment of lines within the block.

In local coordinates from the logical top-left, the first baseline at font
size `s` has offset `(0, -0.8s)`; later line baselines are each `1.2s` farther
down. With logical width `W` and height `H`, the selected position `h` uses
`x = 0, W/2, W` and `y = 0, -H`. The optional numeric `angleDeg` places a
local point `q` at `anchor + rotate(q - h, angleDeg)` in drafting coordinates. Positive angles are counterclockwise in Y-up coordinates; omission is
equivalent to zero. A supplied angle must resolve to a finite number. No
readability correction changes the authored orientation. The rotated logical
block provides approximate bounds for Canvas selection and fitting; selection
uses the rotated block, not its axis-aligned enclosing rectangle. The label
rotation applies before the existing Output placement transform (including
its mirror, scale, and rotation).
Canvas, Output Preview, SVG, and PDF use the same eligible installed
fixed-cell label face in the current host environment. Its actual shaped
clusters determine horizontal logical advances (half-width 0.5em and
full-width 1em). The face must have affirmative permission for PDF subset
embedding, coverage for the source clusters, and valid cell advances.
An unavailable face or unsupported cluster does not silently qualify through
a proportional or different-face fallback. The host reports unsupported
labels and refuses affected formal outputs. Shapes of supported labels are
not required to coincide across different operating environments.

Lines retain spaces and empty rows; CRLF and CR are treated as line breaks for
layout. The authored source text itself remains unchanged. Placement transforms
apply to the baseline and glyphs exactly once. SVG retains editable text with
the explicit local font family, without embedding font data. PDF retains
searchable/selectable text with the actual used-glyph subset, precise
CID-to-glyph mapping and source Unicode mapping, including composed and
decomposed cluster spellings. No font is distributed with the application.

## Sewing declarations and assembly membership

A root `fabric Name(...)` declares material parameters `weftDeg`,
`weftStiffness`, `warpStiffness`, `shearStiffness`, `bend`, `densityKgM2`
and `roughness`. All seven are required. The file form `export fabric` uses
the saved public API and the ordinary qualified import path.

A `panel Name(outline: [name: path, ...])` belongs at the root or directly
inside a Module. Optional `marks: [name: point, ...]` and
`internal: [name: path, ...]` share one set of unique member names with
the outline sections. Optional `symmetry: [start, end]`
specifies a half outline along the axis between two points. It gives each
section and internal path a left and right occurrence on one piece. Without symmetry the
outline is already complete. A Module can publish a panel by shorthand or
alias. The binding retains the declaring document, declaration identity and
the particular instance. Publication grants no access to private geometry.

A root `assembly Name(fabric: material, front: piece) { ... }` introduces a
lexical scope. A `piece Name(panel: pattern)` selects one panel binding and
inherits the assembly's fabric unless it supplies its own. The assembly
admits `piece`, `sew`, `dart`, `tuck`, `unfilled`, `insert`, `attach`, `free`, `chamber`, `color`
and `texture`. A direct `bothSides { ... }` repeats those statements for L
and R in that scope. It cannot nest. All references use declaration identity
independently of declaration order.

- A repeated piece creates two pieces. Inside a repetition, an unqualified
  reference to a repeated declaration uses the current side. An outside
  reference selects `Name.L` or `Name.R`. An outside list of `parts` or
  `targets` can use `Name` for both. A symmetric nonrepeated piece retains
  one identity, and its half-outline members select a side at the use site.
- Each `sew` accepts nonempty section lists `a` and `b` with one piece per
  list. An explicit `reverse(section)` records traversal direction.
  `match` pairs name marks on the corresponding pieces, in a then b order.
  A `dart` with `left` and `right` consumes two adjacent sections
  on one main-chamber piece or one single-layer insert. The closed dart
  joins the two outer ends of its legs for seam traversal. Every section
  belongs exactly once to a seam, a dart, a single-layer insert root or
  `free [...]`.
  With omitted `ease` or `@none`, require equal leg lengths within
  `toleranceMm` (default 0.001 mm plus the numerical allowance below).
  `@stretchShorter` fits to the longer leg. `@leftIntoRight` and
  `@rightIntoLeft` fit to the receiving leg and reject a designated
  donor shorter by more than tolerance. Preserve natural arc lengths.
  Match mouth to mouth and the common tip to itself. Release temporary
  lengths after stitching while retaining the join. Sewing JSON 0.3
  records `legs` in argument order and optional `ease` without the @
  prefix, independent of reflection and rim traversal.
- Alternatively, `dart Fold(diamond: Front.waist)` selects one internal
  path on one main-chamber piece. `diamond` excludes `left`,
  `right` and `ease`. Internal paths are optional per cut and side. Each occurrence
  can be selected at most once. They cannot serve as sections or marks
  and do not change exterior seam traversal, match stations or chamber
  connectivity. Repetition and side selection follow the section rules,
  with reflection preserving the authored start and traversal order.
- An `insert` joins a single-layer section, a bag's root seam or a folded
  opening to a body seam. The additional targets below have narrower root requirements. Use `reverse(section)`, `reverse(seam)` or
  `reverse([First, Second])` to reverse the attachment.
  For a body seam the center mark belongs to the a side. An explicit `rangeMm`
  excludes both `center` and `width`. An `attach` relates two point marks.
- For a congruent two-cut `@beforeInsert` bag with one straight root seam
  on an ordinary main-chamber `sew`, let P and Q be the start and end of
  the root seam's resolved a side. Let S and T be the lower and higher
  stations of the attachment interval on the host's resolved a side.
  In `insert.root`, `forward(Base)` maps P to S and Q to T
  (`root.reverse: false`), and `reverse(Base)` maps Q to S and P to T
  (`root.reverse: true`). Neither changes seam travel or mark correspondence.
  Bare `Base` uses the dot product of P→Q and S→T in square millimeters.
  An absolute value below 1e-10 requires an explicit direction. Otherwise
  a positive value selects forward and a negative value selects reverse.
  Both explicit choices also apply to perpendicular vectors.
  `forward` is contextual here and accepts exactly one seam reference.
  It does not apply to single layers, split roots, folded openings,
  unfilled pairs or dart and slit targets.
- A main-chamber exterior dart with equal legs within tolerance can
  also receive one straight root of a plain single-layer cut or the
  root seam of a congruent prefilled pair. Use the dart name in `into`.
  Measure from mouth to tip. A center mark on either leg locates the
  middle of the interval by arc length. The width defaults to the root
  length. Check all intervals together on the closed dart. Reversing
  the root only exchanges its endpoints. JSON encodes this target as
  `{"dart":"name"}` in place of a seam name, without an additional seam.
- A plain single-layer cut with one straight root can also use
  `into: Face.Slot`, where `Slot` names an `internal` member of a main
  chamber piece. Only that explicit selection closes the full slit.
  Require one nonzero straight line inside the finished outline,
  disjoint from other selected slits and diamond openings on this cut.
  Use each internal occurrence at most once. Require zero inset and an
  explicit increasing `rangeMm` within the line, measured from its
  authored start. The root runs in its authored direction unless reversed.
  Reflection preserves both endpoint choices. Attach only within the
  given interval. JSON 0.3 emits `into` as an object containing `piece`,
  `slit` (the side-qualified member ID), `start` and `end` (pattern
  coordinates in mm). The slit adds no piece or perimeter section.
  By default both endpoints must be strictly interior. Only
  `slitStart: @boundary` on this form of insert permits and requires
  the authored start to lie on the exterior rim (within 1e-8 mm).
  No other point may touch or cross the rim. Set `into.boundaryStart`
  to true only for this case. The opening shares the seam vertex on
  the adjacent cut. The line ends at its interior tip. An interval end
  within 1e-8 mm of this tip counts as the full distance on this form.
- A single-layer insert belongs to no chamber. Its `sew` pairs disjoint
  section lists on that same piece, traversing its outline in opposite
  directions. Such a seam cannot serve as an insert root or target or
  establish a chamber connection. Two pieces cut from one panel retain
  distinct identities.
- A single-layer insert must retain at least one `free` section. Each
  root is one named outline section with its own `insert` into a main
  chamber seam, exterior dart or slit as described above. Lines, circular arcs, cubic Béziers and connected sequences
  of those primitives use their full path length for the default width
  and the `@none` comparison. Only a single straight line on a plain cut
  with one root can use a positive inset. Otherwise `insetMm` must be zero.
  A cut without darts or self-seams may have one root or two adjacent
  roots. A straight edge split in two requires two distinct host seams
  or two distinct exterior darts. For two darts both roots must be
  single straight lines. Attach each with `@none` and zero inset from
  station zero. The mouths must share one vertex after sewing. In
  outline order the first root ends there and the second begins there.
  Keep each original interval and its own dart reference.
  Each range must fit its own seam. No range extends to the next seam.
  A cut with darts or self-seams may have multiple roots.
  After closing darts and matching seam endpoints, the roots must form
  one open, unbranched chain. Their oriented endpoints must correspond
  one-to-one with the attachment stations, including shared endpoints
  across different target seams. On a chain of multiple roots, shared
  stations determine the traversal of each root. An explicit `reverse`
  must agree with this traversal.
- `unfilled Name(parts: [Front, Back])` groups two distinct unpressurized
  pieces in order. Neither belongs to another pair, a chamber or a
  single-layer insert. Sew each perimeter section to its counterpart on
  the other cut in consistent ring order. Both cuts have the same surface
  density and may have different grain angles. Their corresponding
  finished section lengths and match stations agree within 0.001 mm.
  All seams use `@none` and default to zero bend. Insert one or two
  distinct adjacent seams as a single open chain, each with one straight
  section per bank. The shared-station rule above applies. Inset is zero.
  Each insert uses `@none`, also its default for this pair.
- An untucked pair with one root on one ordinary seam can fold both
  layers together at the midpoint with `insert(..., halfFold: @start)`
  or `@end`. This names the overlying end of the first cut in original
  section order. The second cut follows the seam correspondence.
  Preserve both full lengths L, grain angles and perimeter seams.
  Only the mount uses width L/2. Station s maps to min(s, L − s)
  from the start of the mount. Only an explicit `reverse` on the root
  complements that distance within L/2. Reflection preserves the named
  material end. JSON 0.3 adds `halfFold: {"over":"start"}` or
  `{"over":"end"}` beside `seam` and `reverse` on the root.
  Encode \`over\` in the first cut's exported outline order, exchanging
  start and end when the drawn line is reversed to form the ring.
  This adds no interior stitches.
- An optional `tuck Name(edge: Front.ay, stack: [Front.p, Front.m, Front.q],
  tip: Front.t, layTo: Front.A, stayMm: 2)` references an inserted section
  of the first cut without consuming it. At most one tuck is allowed per
  pair. All five marks belong to that cut. Stations p, m and q are strictly
  interior, increasing in outline order and equally spaced. A names an
  endpoint. With w = m - p, the folded stations of p and q both equal p.
  The folded station of m is p - w toward the start or p + w toward the
  end and must lie strictly inside the finished section. Interpolate
  linearly between these stations, with the beginning unchanged and
  the end shortened by q - p. Apply traversal reversal to the resulting
  distances. Use these distances for matches and insert widths. Reflect
  all marks with the cut. Reflection and reversed travel retain the
  selected material endpoint and front.
  The three fold lines run inside the cut to a common tip on the
  non-root rim. `stayMm` measures a positive distance from m toward
  that tip, strictly less than the distance to it. Only the local stay
  secures the return. The fold tapers to zero at the tip.
- A congruent two-cut prefilled bag may use two distinct adjacent root
  seams. Each joins one straight section on each cut. Each `insert`
  names one of these seams, a distinct main chamber `sew` and an interval
  within that target. Require zero inset. The shared-station rule for
  single layers applies to the open chain on both cuts. Keep the common
  vertex even on a straight edge. A change of direction there preserves
  the original angle in the pattern. Emit both `root.seam` references,
  each with its direction relative to that seam, and a single
  `beforeInsert` chamber. Fill it once before insertion.
- For a folded opening, `root: [First, Second]` names two distinct
  `sew` declarations in order. Each closes two edges on one cut of
  the same two-piece `@beforeInsert` bag, one cut per seam. Both banks of
  First start at the first fold tip. Both banks of Second end at the
  second tip. The remaining endpoints must be distinct on each cut and
  match across the perimeter seams, a to a and b to b. All other seams
  of the bag join the two cuts. All seams of this bag require `@none`.
  The two outlines and grain directions are independent. The assembled
  root has zero inset and length equal to the sum of the two side-a
  lengths. Its intermediate station is the end of First. The attachment
  runs from the first tip to the second unless the whole pair is reversed.
  Ordinary prefilled bags retain the identical-outline and grain rules.
- `chamber` requires `parts` and `pressurePa`. Each pressurized piece
  belongs to one chamber. A single-layer insert is unpressurized. The front piece
  identifies the main chamber (`@afterSewing`), a root seam outside `unfilled` identifies an
  inserted bag (`@beforeInsert`) and an attached piece identifies an
  external bag (`@beforeAttach`). An explicit `fill` must agree. Inserted
  bag seams default to zero bend. An explicit bend takes precedence.
- A `color` selects `targets` and `linearRGB`. A `texture` selects one
  `target`, a `source` and `layers`. Its side defaults to `@outside`.
  `@inside` is also legal. Multiple textures on a piece must agree on side.

These declarations contribute no CAD drawables or print placements.
The source binding phase retains expressions and geometry operands for
evaluation. Successful binding alone does not establish geometric closure,
length compatibility, or export readiness.

### Seam lengths and sewing output

Measure each bank of a `sew` along its oriented finished outline after
closing exterior darts. Exclude the dart legs. Pair the start and end
of the two banks and the explicitly matched marks in traversal order.
Only these pairs divide the seam into intervals. Distances must strictly
increase on both banks. Within each interval, equal fractions of the two
arc lengths correspond. A section boundary alone adds no match.
Recompute the distances from the current geometry at export.

The following rules apply to `sew.ease`. Where a rule uses `toleranceMm`,
the default is 0.2 mm with a numerical allowance of 1e-8 mm.

- `@none` (default) requires the two total lengths and each pair of
  interval lengths to agree within tolerance. It sets no temporary
  sewing length.
- `@stretchShorter` uses the longer bank as the temporary sewing length
  in every interval, even when the difference is within tolerance.
- `@aIntoB` eases the excess of a into b, using b as the sewing length.
  `@bIntoA` eases b into a, using a as the sewing length. Both modes
  leave the sewing length unconstrained in intervals whose lengths agree
  within tolerance. If the bank to ease is shorter by more than the
  tolerance in any interval, export fails
  with the seam, interval, lengths and direction. An excess elsewhere
  cannot cancel the deficit. Reflection and `reverse` preserve the choice
  of bank.

`insert.ease` accepts only `@none` and `@stretchShorter` (default except for `unfilled`).

The common output has `format: "nuinuiCAD.sewing"`, `version: "0.3"`
and `simulation.profile: "newton-style3d-2"`. Each seam retains both
original paths and their traversal directions. `matchMm` contains only
explicit pairs of cumulative distances from the respective starts in mm.
`ease` is the selected name without `@`. There is no 0.1 or 0.2 output mode.
Regenerate older exports from the original `nui 1` source. The importer
must reject any other version or profile combination.

The required `unfilled` and `tucks` objects are keyed by expanded names
and are empty when unused. Each pair has an ordered `pieces` array. Each
tuck identifies `piece`, `section`, three `stack` mark IDs, `tip` and
`layTo` mark IDs, `stayMm`, `intakeMm` and `finishedMm`. The latter two
are derived checks on the original outline, which retains all material.
The pair receives no pressure. Its root seams still use `root.seam`.

A folded opening emits `root.fold` as the ordered pair of seam IDs and
`root.reverse` as the attachment direction. Retain both material outlines
and their marks. After closing the opening, the bag is inflated separately
before insertion and remains a separate chamber. On a shaped single layer,
`piece.facing` selects initial placement relative to the assembly's front.
Omission preserves the default placement. A flat split edge remains flat.

For every mode the simulation retains both natural lengths and keeps
the seam and matched points joined. After sewing, release temporary
length constraints and let the cloth and thread relax before applying
pressure. Keep the constraints released during inflation. The final
length need not equal either bank's original length.

### Internal dart geometry and output

An internal path selected by `dart(diamond: …)` must evaluate to a closed path with four
nondegenerate primitives (lines, circular arcs or cubic Béziers). The
vertices in traversal order are the first tip, one waist point, the
second tip and the other waist point. Both windings are valid. The
vertices must form a strictly convex quadrilateral. The actual boundary
must be simple and lie strictly inside the outline. Both the quadrilateral
and the opening sampled as described below must enclose more than
1e-10 mm² each. Openings on a cut must be disjoint, with no contact or nesting.
An attachment target cannot be on or inside an opening.

Each endpoint gap must be less than 0.00001 mm. Compare lengths of legs
1 and 4 and separately 2 and 3, counting from the authored start. Each
difference must be within `toleranceMm` (default 0.001 mm, with the same
numerical allowance of 1e-8 mm as exterior darts). Both forms inherit
the fabric's `bend` unless overridden. The two tips can be at different
distances from the waist.

Sewing JSON 0.3 emits the piece ID, `toleranceMm`, `bend` and
`diamond: {start, segments}` in place of `legs` for each internal dart.
The four segments retain the outline primitive representation, including
reflected controls, centers and signed sweeps. They count toward the
4,096-segment total. The receiver measures each curved leg with 2,048
equal parameter steps and a straight leg with one. Each length divided
by `pitchMm` must be at most 6,000. For each pair, divide its mean length
by the pitch, round to the nearest integer (ties to even) and use at least
one interval. The sum of both interval counts plus one vertex per opening
must not exceed 6,000 over the assembly.

## Print layout source model

Print layout declarations are ordinary top-level source declarations. `layout`
owns only direct `place` children; `print` and `svg`
are output declarations without bodies. Their ordinary references use the same
bare-name / `::` lexical resolver as geometry and scalar declarations.

```text
layer finished
layer markings

layout 型紙(
  scale: 1,
) {
  place 前身頃(
    origin: 前身頃::基準点,
    at: (0, 0),
    scale: 1,
    angle: 0,
    mirror: false,
  )
}

print 家庭用A4(
  layout: 型紙,
  layers: [finished, markings],
  paper: a4,
  orientation: portrait,
  overlap: 10,
)

svg 型紙SVG(
  layout: 型紙,
  layers: [finished],
  margin: 0,
)
```

A `place` target resolves to a declared geometry set or an existing Module
instance, optionally qualified through namespaces. It does not instantiate a
Module or implicitly place a namespace. A geometry set selects its concrete
drawables through the shared selection query; an instance selects its runtime
subtree. The placement origin is independently resolved as a supported point
reference, including an ordinary point or supported public point of an
instance. It need not be one of the placed drawables. The evaluated point is
used before the placement transform; the origin does not add geometry or
narrow the selection.

When Output Preview moves a placement, an eligible vertex that already wins
the whole-correction distance comparison, including a tie, still wins.
If the print page correction wins, prefer the nearest eligible vertex lying
exactly on every accepted finite page edge. Eligibility still uses the
10 CSS-pixel snap radius and any Shift-locked axis. A single edge may be
refined to a vertex on that edge; a two-edge corner requires the same point
on both edges. If no such vertex exists, keep the page-only correction.
Page edges are finite boundaries of the usable print area, not physical paper
edges or the drawn guide extensions in the overlap margin. This affects only
interactive placement, not the evaluation or export of authored output.

Defaults are `layout.scale = 1`, target-local origin `(0, 0)`, inherited place
scale, `place.angle = 0`, `place.mirror = false`, portrait orientation, and
0 mm SVG margin. Both `print` and `svg` require a nonempty `layers: [layer,
...]` selector. A bare selector resolves in the Layer namespace; `::Outline`
selects a root Layer. In `Detail::Outline`, the prefix traverses an ordinary
container and the terminal name resolves in that scope's Layer namespace.
Ordinary selectors identify Layer declarations, not spelling alone. `default`
is selectable explicitly. In either `svg` or `print`, `all color` instead
matches the exact, case-sensitive source Layer name `color` against each
drawable's effective Layer within each placed geometry set or instance. It includes namespace
and Module Layers, including private Layers in saved imports, without changing
the layout scope or publishing those Layers. Write one unqualified Layer name
after `all`; `all default` matches effective default membership. A bare `all`
is still an ordinary Layer name. A by-name selector is not a reference to a
single declaration. Multiple selectors can match the same drawable, but a
drawable is emitted only once per placement and ordinary/mirrored side.
Separate placements remain independent. Canvas Layer visibility does not
affect this selection.
A public Module Layer selector consists of a concrete instance, optionally
qualified through namespaces, followed by one dot and the public Layer
name (for example `::Pieces::A.seam`). It selects the combination of that
instance's canonical runtime path and the Layer declaration in its defining
document, including saved imported Modules. It never selects a peer instance
or caller Layer with the same spelling. Private and non-Layer members,
optional access, indices, and additional member traversal are not valid
Layer selectors. Paper sizes `a4` and `a3` and orientations `portrait` and `landscape` are dedicated
print syntax and do not use choice-literal spelling. Only
drawables whose source membership is selected are included; Canvas visibility
does not change output selection. A valid selector that matches no drawable
produces an explicit empty output. Missing, malformed, empty, unresolved,
inaccessible, ambiguous, and non-layer references are source errors. Legacy
`profile:` output arguments are rejected. `print.overlap` is required and must
be finite and non-negative. It is the safe-edge inset / retained glue-tab width
for print assembly. The stride uses the paper's usable dimensions:

`place.mirror` accepts only the bare literals `false`, `true`, and `both`.
`false` emits the ordinary side only and is the default; `true` emits the
mirrored side only. `both` emits every ordinary-side drawable in authored
order, followed by the eligible mirrored-side drawables in authored order.
Each side uses the same authored origin, position, scale, and angle, with the
mirrored side reflecting local X before rotation. Text labels are emitted only
on the ordinary side and retain their ordinary-side position, angle, size, and
alignment. Other drawable kinds, including `mirrorCopy`, are emitted on both
sides. The two sides belong to the one authored `place` and do not deduplicate
overlapping geometry.

```text
usableWidth  = W - 2 * overlap
usableHeight = H - 2 * overlap

strideX = usableWidth
strideY = usableHeight
```

When a valid layer selector matches no drawable, output bounds are zero and
print produces no pages; no fallback layer or geometry is added.

Both usable dimensions must be positive. For nonempty print output, positive
coordinates of the selected, placed output geometry determine the page count.
The page-count extent excludes path stroke expansion and uses the existing
exact line, Bezier, arc, and composite-path extrema; text keeps its existing
text bounds. Stroke-inclusive `renderedBounds` remain unchanged for rendering,
SVG bounds, and physical-paper containment. `geometryBounds.minX` and
`geometryBounds.minY` never translate the page grid:

```text
tol(a, b) = 64 * 2^-52 * max(1, abs(a), abs(b)) mm
columns = max(1, ceil((geometryBounds.maxX - tol(geometryBounds.maxX, strideX)) / strideX))
rows    = max(1, ceil((geometryBounds.maxY - tol(geometryBounds.maxY, strideY)) / strideY))

pageOriginX = column * strideX - overlap
pageOriginY = row * strideY - overlap
```

`tol` absorbs only floating-point rounding scale at a computed boundary. At
554 mm it is less than `8e-12 mm`, over 100 million times smaller than a real
`0.001 mm` crossing.

Pages use zero-based column and row indices and remain ordered left-to-right,
then bottom-to-top. The first usable-area origin is always global `(0, 0)`; its
physical sheet origin is `(-overlap, -overlap)`. Later page origins advance by
the corresponding stride. For A4 portrait with 10 mm overlap, the stride is
`(190, 277)` mm, the first physical sheet starts at `(-10, -10)`, and the
second column starts at `(180, -10)`. Negative coordinates never add pages in
the negative direction. A nonempty output has at least one page on each axis,
even when all geometry is negative. Empty output still has zero pages.

For nonempty print output, Output Preview warns only when the
stroke-inclusive `renderedBounds` exceed the physical union of the finalized
page grid beyond `tol`:

```text
paperMinX = paperMinY = -overlap
paperMaxX = columns * strideX + overlap
paperMaxY = rows * strideY + overlap
```

The warning applies to all four edges. Physical-edge contact and geometry
inside an overlap strip do not warn. It is non-blocking: it does not create a
Source diagnostic or evaluation failure and does not disable PDF export. The
PDF encoder clips each page to its physical paper rectangle; geometry outside
that rectangle may be omitted from PDF output. Output Preview continues to show
off-paper geometry for placement correction. The warning clears when the
selected output's rendered bounds return inside the physical paper union.

Adjacent physical sheet rectangles therefore overlap by `2 * overlap` mm;
after one side is trimmed, the retained glue allowance is `overlap` mm.

When `overlap > 0`, every physical page has four inset guide lines:
`left x = overlap`, `right x = W - overlap`, `bottom y = overlap`, and
`top y = H - overlap`. These guides are advisory printer-safety guides only:
geometry may cross them, and they do not clip output or forbid placement. The
corresponding guide lines on adjacent pages coincide in global coordinates.
Joining text labels are present only on page edges with a neighboring page;
outer-edge guides remain unlabeled. When `overlap == 0`, stride is the full
paper width and height and there are no guides or labels. Print declarations do
not accept `margin`; `margin` remains an SVG-only attribute.
Literal scales must be finite and positive. Literal angles are normalized to
`[0, 360)`.

## Numeric literal editing metadata

An authored numeric literal may immediately carry an option suffix, such as
`5(step: 0.5, min: 0, max: 20)`, or `1.5px(step: 0.1)` for a Style width.
The suffix contains one or more of `step`, `min`, and `max`, in any order,
with no repeated or unknown keys. Option values are finite numeric literals,
`step` is strictly positive, and `min` is at most `max`. An omitted step is
one. The suffix applies only to that literal; the evaluator sees the same type,
value, and dependencies as without it. It is not a function or an expression
operator and does not extend the grammar of the owning literal.

Source Step edits the selected number only. A step crossing a bound stops
there; stepping outward at or outside a bound does nothing. From outside the
range an inward step returns to the nearest bound. Without a suffix, a valid
ordinary numeric target follows the host's normal numeric step. The legacy
options on the `number` type and legacy construction step lists are not syntax.
This does not affect the calculation step of `range`.

## Choice literals and arrays

`none` is the one reserved absence literal. It is type-directed and is accepted
only where an expected optional type establishes its underlying value type; it
does not have an unrelated scalar or choice type. Consequently, `none` cannot
be a `choice(...)` option.

In value positions, bare identifiers are ordinary lexical references and never
fall back to choice options based on the expected type. A choice literal is
written `@option` and must have a concrete expected or inferable `choice(...)`
type; option names remain unprefixed in `choice(...)` declarations. The type
must be concrete, so a context-free `@option` cannot be resolved by global
option-name lookup. Typed choice comparisons, function arguments, arrays, and
match arms use the canonical `@option` spelling. The builtin numeric constant
`pi` is not a choice literal.

nui1 implements three first-class immutable single-geometry types (`point`,
`line`, and `path`) and one-dimensional immutable collection types `T[]`.
The element type `T` may be any currently valid non-array value type:
`number`, `string`, `boolean`, `choice(...)`, `point`, `line`, `path`, or an
already-valid nominal record type. Named arrays are `const` only, and the
declaration type annotation is mandatory. Nested arrays such as `T[][]` are
rejected; the type model is intentionally one-dimensional.

Optional suffixes compose with collections by precedence: `T?[]` means each
member has optional type `T?`, whereas `T[]?` means the whole `T[]` value is
optional. `T??` is rejected. These forms use the same canonical assignability
rule as their scalar, geometry, and nominal-record counterparts.

```text
const points: point[] = [A, B]
const strictLines: line[] = [AB]
const paths: path[] = [AB, curve]
const emptyPaths: path[] = []
const copiedPaths: path[] = paths
const numbers: number[] = [1, 2, 3]
const labels: string[] = ["front", "back"]
const sides: choice(left, right)[] = [@left, @right]
const copiedNumbers: number[] = numbers
```

Array literals preserve source order and duplicates exactly. `[]` is valid when
the expected collection type is known. Every member is validated against the
declared element type using the existing scalar, choice, geometry, and nominal
record assignability rules. Geometry arrays accept the normal
qualified/derived/coordinate point forms; `line[]` remains assignable to
`path[]`. Whole-value array references retain their source identity and use the
ordinary lexical/private and export rules; ordinary references use bare names.

Geometry members in `line[]` and `path[]` capture the source-use prefix while
retaining their source `line` or `path` interface. Endpoint references such as
`L#start` are derived points and are valid only in `point[]`. Other geometry
properties and obsolete stage paths are rejected as geometry-array members.

Geometry-array assignability is intentionally narrow: `point[] -> point[]`,
`line[] -> line[]`, `path[] -> path[]`, and `line[] -> path[]` are valid. The
reverse `path[] -> line[]`, point/non-point conversions, and implicit untyped
conversion are invalid.

Module signatures may declare required or optional collection parameters.
They have no defaults under the existing eligibility rules; optionality does not
change those rules. Module bodies may
create local immutable arrays and may publish them through their export block;
private and instance-member visibility rules still apply. Collection
members remain values: pure geometry members are not converted into drawable
identities.

A typed collection declaration may use a value-producing `for` to map an
existing whole-value collection:

```text
const doubled: number[] =
  for x in numbers {
    x * 2
  }
```

This is a mapping form only: it produces exactly one result member for each
source member, in the source collection's authored order, preserving
duplicates. An empty source produces an empty result, and a member body is
evaluated only when that result member is requested. The binder is an
immutable lexical value with the exact source element type, visible only in
the body; it is not a statement-for mutation binding and never leaks into the
surrounding scope. The source is a whole-value collection reference resolved
by the ordinary lexical, alias, Module, privacy, and export
rules. The result remains an immutable one-dimensional `T[]` with its
declared element type, and the body is checked by the existing scalar
expression rules against that result element type. Choice result literals use
`@option` and must match the declared result choice identity and order.

A value-producing `for` can also take the numeric source
`range(min: ..., max: ..., step: ...)`. All three named operands are required
and are evaluated in the surrounding scope, before the immutable numeric
binder is introduced. The sequence uses the statement loop's ascending,
bounded enumeration: the first member is `min`; each successive member adds
`step`, with `max` included only when reached. The operands must be finite,
`step` must be positive, `max` must not be below `min`, and the sequence is
limited to 1000 members. The result can be a scalar or choice collection, or
`point[]`, `line[]`, or `path[]`. It cannot construct nominal record
collections. This source form is not a standalone range expression.

```text
const points: point[] = for i in range(min: 0, max: 4, step: 2) {
  coordinate(x: i * 10, y: 1)
}
line span = segment(start: points[0], end: points[2])
```

The line consumes only the first and third point; the range's middle body
is not evaluated. Reading the collection length does not evaluate any member.

Value-producing collection `for` does not filter, fold, scan, carry, mutate,
or accumulate state. Nested arrays are not introduced. Collection-valued `if` and exhaustive choice `match` select exactly one branch or arm lazily before `.length` or indexing delegates to the existing collection runtime; branches may have different cardinalities and unselected dependencies are not evaluated. The value model uses
this same pure, lazy, one-result-per-input collection shape for geometry
collections as well. Geometry source/result bodies support `point[]`, `line[]`,
and `path[]`, subject to the existing directional assignability rules
(`line[]` may be used where `path[]` is expected, but `path[]` may not be used
where `line[]` is expected). Geometry map members keep occurrence identity
separate from drawable ElementIds, and a selected member is materialized only
at the consuming geometry operation. Nominal-record value-producing collection
`for` uses the same pure, lazy, one-result-per-input shape. Its source and
result element types must be exact nominal record identities; the body is a
record value expression checked against the result identity, and a requested
record member evaluates only the corresponding scalar field body. Optional
match arms and omitted optional-result `else` branches use the same lazy
immutable collection model.

For example:

```text
record Pair(
  x: number,
  label: string,
)
const pairs: Pair[] = [
  Pair(x: 1, label: "one"),
  Pair(x: 2, label: "two"),
]
const shifted: Pair[] = for item in pairs {
  Pair(x: item.x + 10, label: item.label)
}
const selected: Pair = shifted[1]
const selectedX: number = selected.x
```

Existing broad line-list consumers treat their list value as `path[]`. This
includes `offset.sources`; an inline literal and
a named `path[]` value are semantically equivalent at these sites:

```text
const sources: path[] = [肩線, 脇線]
```

`mirrorCopy.baseLines` also accepts individual line-like references and named
`path[]` values. The inline list preserves each explicitly authored path occurrence and order.
A geometry set or namespace is not a path array and cannot be passed to a
geometry-array consumer.

A named array reference remains a named reference in source; canonical
formatting does not flatten it into an inline literal. Transformation target
lists contain bare owner/branch selectors, as specified above, and do not accept a
named `path[]` value. Runtime lowering feeds
the resolved ordered geometry members into the existing geometry-list paths;
scalar and nominal-record collections remain source-semantic values until a
later collection-consumer slice.

Every one-dimensional collection supports the read-only scalar property
`collection.length` with type `number`. Its value is the resolved collection
cardinality: an empty literal is `0`, a literal counts every authored member
including duplicates, and whole-value aliases preserve the target cardinality.
The property is available for root declarations, Module parameters, locals,
and exports wherever the underlying collection reference is valid. Optional
collection parameters must be resolved through the general optional-value
operations before `.length` access. `.length` does not select or materialize a
collection member and does not create a declaration identity.

A declared collection value may also be indexed with a first-class, read-only
`collection[index]` expression. Indexing is zero-based, and `index` is an
ordinary typed numeric expression, so expressions such as `marks[0]` and
`marks[index + 1]` are valid. The result has exactly the declared element
type, including the nominal identity of a record element. Collection order,
duplicates, aliases, and pure geometry value identity are preserved; indexing
does not create a drawable `ElementId`, and nested arrays are not supported.
The form is available for root collections and through the same lexical,
Module-parameter, local, export, qualified, and cross-document paths as a
whole collection reference. An optional Module collection parameter must first
be resolved through the general optional-value operations.

After selecting a nominal record from a record collection, a collection-valued
field can use the same indexing form. For example,
`records[recordIndex].xs[fieldIndex]` first selects the record occurrence and
then indexes the contents of that record's `xs` field. The field index follows
the same numeric type, zero-based bounds, and runtime error rules as any other
collection index; it does not project the field across all records.

The index must evaluate to a finite integer in the inclusive lower bound `0`
and exclusive upper bound `collection.length`. Negative, fractional,
non-finite, and out-of-range indexes are evaluation errors; the runtime never
clamps, wraps, coerces, or fabricates a member. Statically known invalid
indexes may be reported during semantic checking, but runtime validation
remains authoritative for dynamic expressions.

## Canonical formatting

Parser input tolerance and canonical formatting are separate concerns. The
parser may accept a single-line call, but the formatter has one stable output
shape. Canonical multi-line calls include a trailing comma on the final
argument:

```text
line AB = segment(
  start: A,
  end: B,
)
```

The Source Editor is the source of truth. Formatting must preserve statement
identity and must not silently reorder declarations, resolve a formerly broken
reference, or flatten module materialization into source statements.

## Explicitly out of scope for nui1 v1

The following are not part of the initial language:

- user-defined function declarations
- classes
- an object model
- inheritance
- package search, URL imports, absolute-path imports, and extension inference
- module closure or implicit outer capture
- implicit type conversion
- an arbitrary geometry expression system
- a general-purpose collection language

nui1 is a typed, deterministic construction language for sewing pattern drafting,
not a general-purpose programming language.

## Complete example

The following example uses the canonical nui1 spellings. Ordinary references
use bare names and choice literals use `@option`; the module uses the broad
`path` interface type; boolean
logic uses `and`, `or`, and `not`; the module exports declarations directly;
text uses `${...}`; evaluation uses resolved dependencies.

```text
nui 1

const seam: number = 5
for i in range(min: 0, max: 1, step: 1)
  carry angle: number = 90 {
  next angle = angle + 15
}
const mirror: boolean = false
const isDraft: boolean = true
const showDetail: boolean = seam > 0 and (not mirror or isDraft)
const side: choice(left, right) = @left
const sideText: string = string(side)

point A = coordinate(
  x: 0,
  y: 0,
)

point B = coordinate(
  x: 100,
  y: 0,
)

line AB = segment(
  start: A,
  end: B,
)

module Panel(
  base: point,
  seamLine: path,
  seam: number,
) {
  const halfSeam: number = seam / 2

  point top = coordinate(
    x: base#x,
    y: base#y + seam,
  )

  const actualHeight: number = seam + halfSeam

  line outline = segment(
    start: base,
    end: top,
  )

  export {
    top: top,
    actualHeight: actualHeight,
    outline: outline,
  }

  line detail = segment(
    start: base,
    end: seamLine#end,
  )

  if (seam > 0 and not (halfSeam < 0)) {
    text moduleNote = label(
      text: "module seam ${seam} mm",
      anchor: base,
      size: 3,
    )
  }

  for i in range(min: 0, max: 1, step: 1) {
    point notch = coordinate(
      x: base#x + i * 10,
      y: base#y,
    )
  }

  reverse detail ()
}

instance front = Panel(
  base: A,
  seamLine: AB,
  seam: seam,
)

reverse front.outline ()

namespace 前身頃 {
  line stitching = segment(
    start: A,
    end: B,
  )

  if (showDetail) {
    text label = label(
      text: "${string(side)} 前身頃 ${front.actualHeight} mm",
      anchor: A,
      size: 3,
    )
  }

  for i in range(min: 0, max: 2, step: 1) {
    point notch = coordinate(
      x: i * 10,
      y: 0,
    )
  }

  mirrorMove stitching(
    axis1: A,
    axis2: B,
  )
}

group 前身頃図形 = 前身頃::*

layout A4(scale: 1) {
  place 前身頃図形(at: (10, 10), angle: 0, mirror: false)
}

print 家庭用A4(layout: A4, layers: [default], paper: a4, orientation: portrait, overlap: 10)
svg 型紙SVG(layout: A4, layers: [default], margin: 0)
```

The example also demonstrates that the module's `seamLine` is a read-only
external geometry alias, and that
the post-instance transformation targets exported, module-owned geometry.

## nui3 to nui1 mapping

| nui 3 | nui 1 |
| --- | --- |
| `var x = 5` | `const x: number = 5` |
| `from: A` | `from: A` |
| `AB.start` | `AB#start` |
| `module x = Foo(...)` | `instance x = Foo(...)` |
| broad module `line` parameter | `path` |
| `{@foo}` | `${foo}` |
| `if Name (@cond)` | `if (cond)` |
| `for Name (i, ...)` | `for i in range(...)` |
| property binding opt-in | all typed arguments |
| `&&` / `\|\|` / `!` | `and` / `or` / `not` |

This table is a migration contract, not a request to retain a dual grammar.

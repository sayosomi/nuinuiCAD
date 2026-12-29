# Syntax

The implemented language is a line-oriented document language with nested
blocks. Whitespace and line breaks may format calls, so a long construction can
be written across several lines without changing its meaning. Ordinary
comments begin with `//` and continue to the end of the line; block comments
use `/* ... */`. The `#` character does not start a comment.

The first meaningful statement must be `nui 1`; comments and blank lines may
come before it. Names follow the DSL identifier grammar, including non-ASCII
names. Identifiers are always unquoted; quoted identifiers, including names
with spaces, are not valid. Operator characters (`+ - * / % ^ < > = ! & | ?`)
are not part of an authored name. The exact lowercase identifier `module`
is reserved; if an older document declares that name, rename the declaration
and its uses explicitly. `Module` and `modulePoint` are distinct names.
Double-quoted string values and quoted import paths
remain strings. Ordinary references use bare names, with role-specific
selectors after a name:

| Selector | Meaning | Example |
| --- | --- | --- |
| leading `::` | Start at the current defining root (Module or file) | `::head::upper` |
| `::` | Traverse a lexical namespace such as a namespace or an import alias | `Front::Sleeve` |
| `.` | Select a public Module export, named generated part, record field or collection member | `Front::Sleeve.hem`, `Copy.side`, `paths.length` |
| `#` | Read a geometry attribute or derived point | `Line[0]#length`, `Line#start#x` |
| `?.` / `?#` | Perform an ordinary member or geometry read through an optional receiver | `R?.outline?#length` |

`Line[0]` selects a zero-based generated occurrence. A color literal such as
`#ff00ff` is recognized only in a color value position, not after a geometry
receiver. Choice literals use `@option`; declarations such as
`choice(left, right)` leave their option names unprefixed. See
[Expressions](expressions.md) for the rules that make a reference available.

## Lexical namespaces

Ordinary declarations, Styles, and Layers have separate names within the same
lexical scope. A line, Style, and Layer may all be named `Outline`. In
`line Outline[Outline] in Outline`, the brackets select the Style, `in Outline`
selects the Layer, and an ordinary geometry reference selects the line.
Only declarations in the same namespace shadow or collide with one another.

Namespace blocks are lexical only. `group Name = Namespace::*` or an
explicit reference array declares an ordered drawable selection. `apply`
assigns a Layer or Style to a selection. Canvas visibility is a panel setting;
the old Source `enabled` and `visible` attributes and `module::` are rejected.

## Statement spellings

The following table lists the statement words currently recognized by the
language. It is generated from the parser's vocabulary, so it is a spelling
reference rather than a second place to edit parser behavior.

<!-- dsl-ref:generated:start statements -->
<!-- This region is generated from packages/nui-language/src/dsl/dslStatementKeywords.ts. -->
| Parser spelling | Reference identity |
| --- | --- |
<!-- dsl-ref:statement:panel -->
| `panel` | `dsl-ref:statement:panel` |
<!-- dsl-ref:statement:fabric -->
| `fabric` | `dsl-ref:statement:fabric` |
<!-- dsl-ref:statement:assembly -->
| `assembly` | `dsl-ref:statement:assembly` |
<!-- dsl-ref:statement:bothSides -->
| `bothSides` | `dsl-ref:statement:bothSides` |
<!-- dsl-ref:statement:piece -->
| `piece` | `dsl-ref:statement:piece` |
<!-- dsl-ref:statement:sew -->
| `sew` | `dsl-ref:statement:sew` |
<!-- dsl-ref:statement:dart -->
| `dart` | `dsl-ref:statement:dart` |
<!-- dsl-ref:statement:insert -->
| `insert` | `dsl-ref:statement:insert` |
<!-- dsl-ref:statement:free -->
| `free` | `dsl-ref:statement:free` |
<!-- dsl-ref:statement:tuck -->
| `tuck` | `dsl-ref:statement:tuck` |
<!-- dsl-ref:statement:unfilled -->
| `unfilled` | `dsl-ref:statement:unfilled` |
<!-- dsl-ref:statement:chamber -->
| `chamber` | `dsl-ref:statement:chamber` |
<!-- dsl-ref:statement:attach -->
| `attach` | `dsl-ref:statement:attach` |
<!-- dsl-ref:statement:color -->
| `color` | `dsl-ref:statement:color` |
<!-- dsl-ref:statement:texture -->
| `texture` | `dsl-ref:statement:texture` |
<!-- dsl-ref:statement:nui -->
| `nui` | `dsl-ref:statement:nui` |
<!-- dsl-ref:statement:for -->
| `for` | `dsl-ref:statement:for` |
<!-- dsl-ref:statement:place -->
| `place` | `dsl-ref:statement:place` |
<!-- dsl-ref:statement:extract -->
| `extract` | `dsl-ref:statement:extract` |
<!-- dsl-ref:statement:transformCopy -->
| `transformCopy` | `dsl-ref:statement:transformCopy` |
<!-- dsl-ref:statement:layout -->
| `layout` | `dsl-ref:statement:layout` |
<!-- dsl-ref:statement:print -->
| `print` | `dsl-ref:statement:print` |
<!-- dsl-ref:statement:svg -->
| `svg` | `dsl-ref:statement:svg` |
<!-- dsl-ref:statement:if -->
| `if` | `dsl-ref:statement:if` |
<!-- dsl-ref:statement:const -->
| `const` | `dsl-ref:statement:const` |
<!-- dsl-ref:statement:carry -->
| `carry` | `dsl-ref:statement:carry` |
<!-- dsl-ref:statement:next -->
| `next` | `dsl-ref:statement:next` |
<!-- dsl-ref:statement:reverse -->
| `reverse` | `dsl-ref:statement:reverse` |
<!-- dsl-ref:statement:edge -->
| `edge` | `dsl-ref:statement:edge` |
<!-- dsl-ref:statement:extend -->
| `extend` | `dsl-ref:statement:extend` |
<!-- dsl-ref:statement:move -->
| `move` | `dsl-ref:statement:move` |
<!-- dsl-ref:statement:mirrorMove -->
| `mirrorMove` | `dsl-ref:statement:mirrorMove` |
<!-- dsl-ref:statement:point -->
| `point` | `dsl-ref:statement:point` |
<!-- dsl-ref:statement:line -->
| `line` | `dsl-ref:statement:line` |
<!-- dsl-ref:statement:path -->
| `path` | `dsl-ref:statement:path` |
<!-- dsl-ref:statement:curve -->
| `curve` | `dsl-ref:statement:curve` |
<!-- dsl-ref:statement:arc -->
| `arc` | `dsl-ref:statement:arc` |
<!-- dsl-ref:statement:text -->
| `text` | `dsl-ref:statement:text` |
<!-- dsl-ref:statement:image -->
| `image` | `dsl-ref:statement:image` |
<!-- dsl-ref:statement:group -->
| `group` | `dsl-ref:statement:group` |
<!-- dsl-ref:statement:namespace -->
| `namespace` | `dsl-ref:statement:namespace` |
<!-- dsl-ref:statement:apply -->
| `apply` | `dsl-ref:statement:apply` |
<!-- dsl-ref:statement:example -->
| `example` | `dsl-ref:statement:example` |
<!-- dsl-ref:statement:module -->
| `module` | `dsl-ref:statement:module` |
<!-- dsl-ref:statement:record -->
| `record` | `dsl-ref:statement:record` |
<!-- dsl-ref:statement:style -->
| `style` | `dsl-ref:statement:style` |
<!-- dsl-ref:statement:instance -->
| `instance` | `dsl-ref:statement:instance` |
<!-- dsl-ref:statement:import -->
| `import` | `dsl-ref:statement:import` |
<!-- dsl-ref:statement:export -->
| `export` | `dsl-ref:statement:export` |
<!-- dsl-ref:generated:end statements -->

## Document structure

Named geometry declarations use a category, a name, an equals sign, and a
construction. The category determines the value interface exposed to later
expressions; the construction determines how the value is computed:

```text
point Name = coordinate(x: 0, y: 0)
```

Transformation clauses such as `move A (...)` select an existing design object
with a bare owner/branch selector; their targets are part of the clause header,
not ordinary call arguments. A `namespace` has a name and contains declarations; a `group` is a named
selection without a block; `if`, `for`, `module`, and `layout`
introduce their own block rules. Blocks use braces and preserve authored order.
Declarations in the same legal lexical scope are resolved declaratively, so a
reference may name a declaration written later in that scope. Evaluation then
follows the resolved dependency graph; only transformation recipes retain their
authored local order.

`next` is allowed only where a statement-for carry is in scope. Geometry
construction calls and builtin calls use named arguments unless the generated
catalog or the relevant page says otherwise. Named arguments may be reordered;
duplicate, missing, or unknown names are errors.

## File imports and cross-file names

Each `.nui` file is an independent `nui 1` document; imported files are not
concatenated. An import requires an alias and belongs at the file root or
directly inside the single anonymous root example:

<!-- dsl-example: syntax-fragment -->
```nui
nui 1
import "./library.nui" as lib

instance front = lib::Panel(width: 60)
export lib::Panel
```

Import paths are filesystem paths relative to the importing file. They must
start with `./` or `../` and end with `.nui`; package search, URLs, absolute
paths, and extension inference are not supported. Imports are resolved in their
legal lexical scope, so an alias may be referenced before its import statement.
The alias is an ordinary lexical name, and `alias::Name` traverses an imported
public name. A direct example import may shadow a root alias. It is invisible
from the root (including re-exports) and Module definitions. It is not loaded at
all when the file is imported as a dependency or compiled for formal output.

Only the imported document's explicit public API is available through its alias.
The current production foundation supplies that API through top-level exported
Modules; this generic section does not imply support for importing arbitrary
top-level scalar or geometry declarations. Import dependencies may themselves have root imports, but
those names are not transitively visible; import each dependency directly when
it is used. The generic re-export spelling is `export alias::Name`. It
preserves the original declaration identity rather than creating another
declaration. Rename-style re-exports and export-all are not supported.
Declarations in different files retain document-qualified identities even when
their names are the same.

Imported semantics come from the dependency's saved disk contents. A dirty open
dependency buffer does not change an importer. Missing, unreadable, invalid,
stale, or cyclic dependencies fail closed, without using last-good imported
semantics.

## VS Code snippets

nuinuiCAD uses VS Code's standard user snippets. In the Command Palette, run
**Snippets: Configure Snippets** and select `nui` to create or edit the
current profile's `nui.json`. For a workspace, create
`.vscode/pattern.code-snippets`; set each entry's `scope` to `nui` so it is
available in `.nui` files. These files belong to you and are not changed by
extension updates.

Here is a small profile `nui.json` entry:

```json
{
  "Choice and reference": {
    "prefix": "nui-choice-reference",
    "body": [
      "const side: choice(left, right) = @left",
      "const selected: choice(left, right) = side"
    ],
    "description": "Choice literal and ordinary reference"
  }
}
```

For the same entry in a workspace `.code-snippets` file, add `"scope": "nui"`
to the entry. Its expansion uses `@left` for a choice literal and the
bare name `side` for an ordinary reference. Run VS Code's built-in **Insert
Snippet** command from a writable `.nui` editor to choose a configured entry.
Tab moves through its editable placeholders; insertion uses the current caret
or replaces the current selection, even while surrounding source is
incomplete.

Previously copied legacy nuinuiCAD snippets remain user-owned and are not
automatically migrated, replaced, or cleaned up. Update those files manually:
ordinary references use bare names, while choice values and choice match arms
keep the `@option` form. See [VS Code's snippet documentation](https://code.visualstudio.com/docs/editing/userdefinedsnippets)
for the standard snippet syntax and file locations.

## Multiline right-hand-side expressions

A `const` initializer or `next` expression can continue without parentheses
after `=` or a binary operator. These two forms require no additional
indentation. A new line starting with a binary operator continues a completed
expression when its indentation matches or extends the owning declaration's
exact spaces/tabs prefix. Tabs are not converted to columns, and the previous
continuation line is not the indentation baseline.

<!-- dsl-example: compile-success -->
```nui
nui 1
const result: number =
  1 + 2
const leading: number = 1
  + 2
const trailing: number = 1 +
  2
const parenthesized: number =
  (1)
```

The first three results are `3`; `parenthesized` is `1`. The same rules apply
to `next name = expression` inside a legal statement-for carry body. Arithmetic,
comparison/equality, `??`, `and`, and `or` retain their existing types,
precedence, and associativity. Word operators match whole tokens. Leading
`+`/`-` after a completed expression are binary; unary operators do not create
another continuation opportunity.

Ordinary trailing `//`, ordinary comment-only lines, and closed `/* ... */`
comments are preserved and can occur between continued fragments. An empty
line or `///` documentation comment ends bare continuation. An unfinished RHS
is diagnosed without swallowing the next declaration, unknown statement, or
structural boundary. A leading operator with a shorter or different indentation
prefix does not continue a completed expression. Existing multiline
calls/lists and `if`/`match`/`for` value-flow rules remain unchanged. Diagnostics,
completion replacements and source edits refer to real physical source
positions; folding stops at the expression's last physical line.

## Source order and formatting

Blank lines and comments do not create statements. A comma separates call
arguments, and a trailing comma is accepted in a multiline call. Parentheses,
brackets, and braces must balance; strings and comments may contain punctuation
without changing that structure. A reference must resolve in the current legal
lexical scope and its dependency must be available at evaluation time. A hidden
value is available; an invalid or disabled value is not.

In VS Code, the standard **Format Document** and **Format Selection** operations
format `.nui` source using the editor's tab or space and indentation-width
settings. Multi-argument named calls use one argument per line, keep a trailing
comma, and align the closing parenthesis with the call. Nested blocks and
already-multiline arrays are indented to match their nesting. Formatting keeps
authored tokens, declaration order, comments, quoted strings, and intentional
blank lines. A statement with an incomplete call or missing argument value is
left as written while other safe statements can still be formatted. Saving
formats the document only when VS Code's standard `editor.formatOnSave` setting
is enabled.

For [sewing declarations](output.md#sewing-declarations), a short declaration
such as `piece Front(panel: Pocket)` stays on one line. The formatter spaces
section lists such as `outline: [bottom: Base, top: Rim]`, pairs of marks
such as `match: [(Front.tip, Back.tip)]`, and tuples such as
`linearRGB: (0.1, 0.5, 0.2)`. It preserves the order and direction of seams,
including explicit `reverse(...)` calls. Select a complete declaration to
format just that declaration. A partial selection leaves its comments intact.

<!-- dsl-example: compile-success -->
```nui
nui 1
// Comments preserve source layout and do not change evaluation.
point A = coordinate(
  x: 0,
  y: 0,
)
```

The following is a syntax shape rather than an executable document.

<!-- dsl-example: syntax-fragment -->
```nui
category Name = construction(
  required: value,
  optional: value,
)
```

<!-- dsl-example: expected-diagnostic code=missing-declared-type -->
```nui
nui 1
const missing = 5
```

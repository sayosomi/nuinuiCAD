# nuinuiCAD

**nuinuiCAD is a parametric 2D CAD system that treats geometry and patterns as source code.**

> **nuinuiCAD is currently under active development and is not yet ready for general use.**

**TODO: Add a screenshot here.**
<!-- ![nuinuiCAD screenshot](docs/images/nuinuicad-screenshot-placeholder.png) -->

The `.nui` source file is the document itself, not an export format or a secondary representation.

nuinuiCAD is source-first. The GUI is designed to assist source editing, not to hide or replace it.

Geometry is defined by expressions and references, so changes propagate through the document deterministically.

`.nui` documents are source files written in nuinuiCAD's own DSL. The language is designed specifically for constructing and editing 2D geometry parametrically.

nuinuiCAD currently runs as a VS Code extension.

nuinuiCAD grew out of sewing pattern drafting, but its 2D geometry model is not limited to sewing.

## Core capabilities

- Parametric construction of 2D geometry
- Parameters, expressions, and references for reusable, connected geometry
- Direct source editing with the `.nui` DSL
- Canvas preview and editing assistance
- Multiple print layouts with SVG and PDF output

## The `.nui` language

The `.nui` language includes:

- Explicitly typed values
- `const`, mutable `let`, and `set`
- Expressions and geometry references
- `if` / `else` and `for` control flow
- Modules with parameters and exports

**TODO: Add a hand-written .nui example here.**

## VS Code integration

- Theme-aware Canvas that adapts to the active VS Code color theme while preserving drawing contrast
- Editor tooling for `.nui`, including diagnostics, completion, navigation, rename, and reference search
- Bidirectional Source–Canvas navigation, including picking geometry references directly from the Canvas
- Keyboard-driven value stepping directly in `.nui` source

To copy a DSL geometry reference without opening the Canvas, place the caret
on a geometry declaration name or a geometry argument in Source and run
**nuinuiCAD: Copy Geometry Reference from Source** from the Command Palette.
The list separates equivalent spellings in the current Source context from a
whole line or path offered as a different target when the selected reference
is an endpoint.

### Save and undo directly in Canvas

Open Canvas beside Source, or close Source and keep working in Canvas. Both
views share the same document. Use the standard VS Code Save, Undo, and Redo
shortcuts while Canvas has focus. Selecting or deselecting a figure does not
create an Undo entry. A completed point drag creates one document edit. If an
edit is still settling, wait for its completion before retrying a rejected
save or history shortcut. Use native menu or Command Palette save/history
commands only after the edit has settled; those built-in commands cannot be
intercepted safely by a custom text editor.
When Source is closed, Canvas respects filesystem permissions and configured
read-only patterns. VS Code’s temporary, session-only read-only toggle is not
observable through the stable extension API; it is not a Canvas-only edit
restriction. Keep Source visible to use native editor read-only enforcement.

### Create coordinate points from Canvas

Open Canvas and run **nuinuiCAD: Create Coordinate Points** (the Command
Palette, Canvas blank-area context menu, or the assigned shortcut). If the
Source editor for that exact document is visible, the first point is inserted
at its current caret. Otherwise, points are appended to the current document,
including its unsaved changes, without opening or focusing Source.

Additional clicks insert points immediately after the previous point, in
click order. Each successful click is a single native edit. If the Source
version or its visible placement changes incompatibly, creation stops
explicitly rather than inserting at another location.

### Save a Canvas snapshot as a new pattern

Select the editable geometry in Canvas and run **nuinuiCAD: Save Snapshot to
New File** from the Command Palette or the Canvas right-click menu. The current
evaluated coordinates are saved as independent, named primitives in a new
`.nui` file. The suggested name for `face.nui` is `face_snapshot.nui`;
existing or already-open names are skipped with `_2`, `_3`, and so on.
Choose any unused local filename. The original file is never changed, and the
new Source opens without opening its Canvas automatically.

Names are kept where unique; duplicated names use their namespace and Module
instance path, such as `Left_Sleeve_A`. Geometry retains its world coordinates
but not its original dependency relationships or styles. Open the new Canvas
when needed, convert points to Offset constructions and pick the line endpoints
to reconnect only the relationships you want.

## Installation

nuinuiCAD is not yet distributed for general use. Development currently targets the VS Code extension host.

## Development status

Current development work is publicly mirrored in [GitHub Issues](https://github.com/sayosomi/nuinuiCAD/issues).

## Documentation

- [`.nui` DSL Reference](docs/dsl.md)
- [Official `.nui` examples and Canvas screenshots](examples/README.md)

## Development

All production code is written by AI coding agents.

I use ChatGPT as the project coordinator, separately from the coding agents that implement the code.

The human role focuses on product decisions, supervision, and final UI/UX judgment.

## Third-party licenses

Icons from [Lucide](https://lucide.dev/) are used under the ISC License.

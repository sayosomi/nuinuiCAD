# AGENTS.md

## Product and scope

nuinuiCAD is a 2D parametric CAD editor for sewing pattern drafting, not a
general-purpose mechanical CAD system. Prioritize editable patterns, predictable
parametric construction, clear errors, curve/path length measurement,
keyboard-driven editing, and physical-unit SVG/PDF and tiled printing.

Prefer clothing-pattern concepts: pattern lines, curves, dimensions, labels,
notches, seam allowances, grain lines, and printable physical units. Do not
add a generic geometric constraint solver without an explicit product need.
The construction evaluator stays deterministic and declarative; report invalid
dependencies and cycles rather than silently repairing them.

Use millimeters as conceptual units and Y-up drafting coordinates. Rendering
may map millimeters to screen pixels and reverse the screen Y axis, but stored
geometry, evaluation, angles, user-facing coordinates, and physical-unit
export remain in the drafting coordinate system.

## Authority and required reading

This file owns the repository-wide rules. Read the applicable linked policy
before changing or reviewing that area. For overlapping tasks, read all
applicable owners, not every detailed document by default.

| Work | Required detailed owner |
| --- | --- |
| Implementation, verification, or independent review | [Verification](docs/development/VERIFICATION.md) |
| Test design/changes or review of test and quality evidence, including lifecycle, Rust-process and performance cases | [Testing](docs/development/TESTING.md) |
| Command, Source/Canvas operation, availability, invocation, or presentation contracts, implementation, or review | [Commands](docs/development/COMMANDS.md) |
| Architecture investigation or material boundary changes | [Architecture](ARCHITECTURE.md) |
| Language syntax or semantics | [Normative nui1 specification](docs/nui1/spec.md) and [DSL reference](docs/dsl.md) |

Source code describes the current implementation; the specification controls
normative semantics. Follow the current Task contract. A discrepancy does not
authorize changing the specification to match code. Treat it as a defect unless
a newer authoritative product decision supersedes the specification. Resolve
the product contract before implementing if current authorities do not
determine which side is stale.

## Documentation and architecture changes

Keep the [DSL reference](docs/dsl.md) current within the same Task for changes
to user-facing DSL syntax, semantics, constructions, builtins, parameters,
properties, modules, records, or output language, and pass the DSL reference check.
Update the durable policy owner for material product-policy changes. Update
[Architecture](ARCHITECTURE.md) in the same Task when subsystem ownership,
primary entry points, boundaries, or documented data flow materially change.
Do not record internal implementation details or proposed architecture as
current policy or architecture, or duplicate a large architecture or language map.

Task plans, notes, migration plans and checklists are working documents. Before
a Task or Task line is complete, review created, completed and superseded
documents. Delete obsolete Task documents no longer needed for implementation;
Git history is the archive. Keep current sources of truth, durable policy,
user documentation, active specifications, and reusable manual/test fixtures.
Update incoming references when removing a document. Do not delete unrelated
documentation as cleanup.

## TypeScript pattern development

Develop the TypeScript pattern SDK and runtime in this repository alongside
the supported `nui 1` path. Keep existing `.nui` opening, source editing,
evaluation, saving and output working throughout the transition. Any product
entry point for TypeScript execution needs its own explicit contract.

Use ordinary TypeScript for values, types, functions, modules, control flow
and arithmetic. Keep authored TypeScript as the source for that path. CAD
owns construction, measurement, the link between source and editable
geometry, dependency tracking and physical-unit output. Reuse the Rust
geometry core and the VS Code host. Keep the existing TypeScript reference
evaluator in its current role.

Before switching the supported format or retiring `.nui`, verify all of the
following against the latest source:

- Reproduce the sewn reference pattern, including hand-drafted seam allowances,
  notches, embroidery charts and thread numbers, physical-unit PDF and SVG,
  tiled printing and Blender sewing data.
- Preserve independent part editing, dependent updates, reference picking,
  source navigation, keyboard operation and responsive Canvas dragging.
- Replace **every** `.nui` in `nuinui-patterns` and rerun the full inventory,
  including shared modules, examples and expected diagnostic cases. Regenerate
  the comparison baseline from source. Include changes made during migration.
- Migrate and verify existing editor, output and headless workflows.

Any unmigrated or unverified case blocks the switch.

## Evaluation and dependencies

For `nui 1`, evaluation follows the canonical compiler-resolved dependency
graph. Unrelated source positions do not impose evaluation order. Do not
introduce a second resolver or scheduler, and do not reorder authored source
merely to hide dependency problems.

Dependency and evaluation failures should be explicit and actionable. Invalid
geometry must not be presented as ordinary valid geometry.

The Rust evaluation core owns production CAD evaluation semantics. Production
hosts reuse that evaluator through their host boundary. The TypeScript evaluator
remains the reference/parity/test path and compatibility fallback, not a second
production semantics owner.

Development parity or shadow evaluation may compare Rust behavior with the
TypeScript reference. Treat mismatches as implementation bugs unless the current
Task deliberately changes the contract and updates the relevant specification
and tests.

New user-facing evaluation semantics or dependency forms are not production
ready until their Rust behavior and relevant success/error cases are covered by
focused verification.

## Architecture and code organization

The VS Code extension is the production GUI host. Do not introduce another
shipped GUI host or host-specific product semantics without an explicit
architecture Task.

Production hosts and development/test consumers reuse the same canonical
document, compiler, language semantics, and production evaluator through narrow
boundaries. Do not create a second parser, resolver, evaluator, renderer
semantics, or document model merely for one host.

The current supported saved-document language is `nui 1`. Unsupported or
missing versions fail closed. Do not add backward-compatibility, import, or
migration layers unless the current product contract requires them.

The persisted document is one `.nui` DSL text file, and its source text is
canonical. Preserve authored comments, blank lines, and layout. Model- or
command-driven edits use the established source-edit boundary and
statement-level source-preserving patches; do not add a whole-file
reserialization mutation path.

Keep editor-library-specific APIs behind the Source Editor boundary. Other
subsystems communicate through plain application types and narrow editor
interfaces. Native VS Code language providers remain thin host adapters over
host-neutral production language queries rather than owning parallel language
semantics.

Keep shared UI and state logic independent from host-specific APIs. Call
host-specific capabilities through narrow adapters instead of importing host
APIs throughout shared UI code.

Keep geometry computation out of rendering components. Prefer small pure
functions for geometry, dependency, validation, ordering, and parameter access
logic.

Keep cross-language evaluation payloads and result contracts aligned across
TypeScript and Rust, with parity tests where those boundaries change.

Keep changes local to the relevant subsystem. Avoid broad architectural rewrites
unless the requested feature or bug fix genuinely requires them.

### Ownership and locality

Preserve established ownership instead of optimizing only for textual merge
convenience.

- Prefer feature-owned modules, hooks, and pure functions over putting unrelated
  feature logic into shared orchestration when the behavior can be isolated
  without duplicating semantics.
- Do not create or enlarge central switches, registries, or lists merely because
  unrelated features need an easy insertion point. Do not split an intentionally
  centralized source of truth merely to avoid merge conflicts.
- Prefer narrow adapters and additive feature-owned changes over broad edits to
  shared owners when both shapes preserve the same architecture.
- Keep feature-specific tests and fixtures with their semantic owner when they
  can verify behavior independently; use shared tests when the acceptance is
  genuinely cross-cutting.
- Avoid scope-unrelated renames, moves, import reordering, whole-file formatting,
  or cleanup that creates broad diff churn.
- Repeated unrelated edits to the same shared owner are a signal to investigate
  ownership decomposition, not a reason to perform that decomposition inside an
  unrelated Task.

## Rendering and performance

- Canvas and Output Preview responsiveness is as important as correctness.
- Evaluate only the geometry and dependencies needed for display, interaction,
  or output. Do not recompute unrelated parts or modules.
- Track affected dependencies and safely reuse results, analysis, Workers and
  WASM. Avoid redundant full recomputation, initialization, transfer and rendering.
- Prioritize responsive dragging, picking, numeric stepping, zooming, panning
  and continuous point creation. Style or visibility changes alone must not
  recompute geometry.
- Measure real bottlenecks and fix their root causes without compromising
  correctness, reference integrity, Undo/Redo or safety.
- Test small and realistic patterns in the actual VS Code Host. Measure
  input-to-display latency as well as computation time; compare with the old
  or pre-change version under equivalent conditions.
- Remove redundant CI work and waiting without reducing test effectiveness.

The application should remain viable for roughly 1,000 editable geometry
elements, large reference images used as underlays, frequent pan/zoom, and
real-time editing feedback.

User-facing lists, selection tools, visibility controls, and error
navigation must remain usable, scannable, and appropriately searchable or
filterable with three-digit element counts.

Treat large reference images as assets, not ordinary lightweight elements. Undo
history should reference large assets by ID and must not duplicate image data.

## Command baseline and Palette scope

Keyboard operation is first-class. Do not design mouse-only workflows. Dispatch
major operations through the same command implementation from all surfaces.
[Commands](docs/development/COMMANDS.md) owns detailed keyboard, targeting,
localization and invocation rules.

Every new user-facing VS Code command must declare a Palette scope before
implementation. Allowed scopes are exactly:

* `Global`
* `Source`
* `Canvas`
* `Output Preview`
* `Source+Canvas`
* `Source+Output Preview`

Palette scope is part of the implementation contract. For VS Code commands,
`menus.commandPalette[].when` owns broad surface relevance and must not encode
transient target details. For target-contextual commands,
`contributes.commands[].enablement` owns coarse target availability projected
from the canonical current owner. Do not duplicate semantic resolution inside
manifest conditions or context-key projection. Command execution remains
authoritative and must revalidate exact current state. Surface-only commands
should remain available throughout their broad Palette scope and should not gain
target-based enablement.

## Maintaining the rules

Before adding a rule, decide whether it is repository-wide, belongs to an
existing detailed owner, consolidates an existing rule, is temporary migration
guidance, or should be enforced by implementation or tests. Retire obsolete
migration guidance when complete; keep Task history in Git or the Issue. Do not
add another competing policy owner.

## Git / GitHub workflow

Repository work follows this file, applicable repository-local instructions
and skills, the current GitHub Issue and material comments, and the supplied
task instructions. Implementation authority is repository-local and supplied
with the task; do not route it through an external coordinator context.

Before repository mutation, verify the current authoritative remote state and
the freshness of the target being changed. Do not assume a local `main`,
branch, checkout, worktree, or state recorded in an earlier chat or Task is
current.

If expected and actual repository state differ, do not silently recover with
reset, stash, rebase, merge, force-switch, force-push, or redesign. Stop and
fail closed when repository identity, ownership, or expected state cannot be
proven.

Keep repository changes scoped to the current Task and review them against the
exact pushed state. Do not delete, overwrite, reset, or otherwise disturb
unrelated user work.

Follow [Verification's independent review and integration gates](docs/development/VERIFICATION.md#independent-review)
for the current change.

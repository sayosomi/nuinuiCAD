# AGENTS.md

## Product principles

nuinuiCAD is a 2D parametric CAD editor for sewing pattern drafting, not a general-purpose mechanical CAD system.

- Prioritize sewing-pattern features such as pattern lines, notches, seam allowances, grain lines, labels and dimensions; prioritize pattern construction, editable geometry, curve and path measurement, keyboard operation, interactive 2D drafting, and SVG/PDF output with accurate physical dimensions and tiled printing.
- Use millimeters and Y-up coordinates for geometry, evaluation, angles, and user-facing coordinates; screen rendering may convert to pixels.
- Keep construction deterministic and declarative. Do not introduce a generic constraint solver without an explicit product requirement. Report invalid dependencies and cycles rather than silently repairing them; do not present invalid geometry as valid.

## Sources of truth

- `ARCHITECTURE.md`: current architecture and subsystem ownership.
- `docs/nui1/spec.md`: normative language specification.
- `docs/dsl.md`: implemented DSL Reference.
- Source code: actual implementation behavior.
- GitHub Issues: task-specific requirements and acceptance criteria; comments record material decisions and evidence.

Do not change a normative specification merely to match defective implementation. Resolve ambiguity in the intended behavior before changing it.

Update architecture and user documentation for material changes, not incidental implementation details. User-facing DSL changes must keep the DSL Reference consistent and pass `npm run docs:dsl:check`.

Remove obsolete task documents when their work is complete; preserve current specifications and reusable fixtures, and update affected links. Git history is the archive.

## Architecture

- The VS Code extension is the production GUI host. Additional shipped GUI hosts or host-specific product semantics require an explicit architecture decision.
- The canonical compiler-resolved dependency graph determines evaluation order, not source order. Do not introduce a second resolver or scheduler or reorder authored source to hide dependency errors.
- Rust owns production evaluation semantics. TypeScript is the reference, parity, test, and compatibility fallback path. Treat parity mismatches as defects unless the contract is intentionally changed.
- Reuse canonical language, document, evaluation, and rendering semantics across hosts.
- `nui 1` is the supported saved-document language. Missing or unsupported versions fail closed; do not introduce unrequested legacy compatibility or migration.
- The persisted document is one `.nui` DSL text file; its source text is canonical. Preserve comments, blank lines, and layout through established statement-level source-edit operations, not whole-file reserialization.
- Keep editor-specific APIs behind the Source Editor boundary and shared UI/state independent of host-specific APIs through narrow adapters. Native VS Code language providers reuse host-neutral language queries.
- Keep geometry computation separate from rendering. Preserve semantic ownership rather than introducing duplicate implementations or restructuring code solely to avoid merge conflicts.

## Commands and interaction

Keyboard operation is a first-class requirement. Major operations share a command implementation across menus, buttons, shortcuts, and Canvas interactions.

Every new user-facing VS Code command declares one Palette scope before implementation:

- `Global`
- `Source`
- `Canvas`
- `Output Preview`
- `Module Preview`
- `Source+Canvas`
- `Source+Output Preview`
- `Source+Module Preview`

`menus.commandPalette[].when` represents broad surface relevance, not transient target details. `contributes.commands[].enablement` represents coarse target availability from the canonical owner for target-contextual commands. Do not duplicate semantic resolution in these conditions. Command execution validates exact current state. Surface-only commands do not acquire target-based enablement.

Global shortcuts must preserve normal text and number editing. The Inspector is read-only; parameter editing belongs to keyboard-accessible Source and command workflows. Shortcut help derives from application command and shortcut metadata.

## Performance

Support roughly 1,000 editable geometry elements, large reference images, frequent pan/zoom, and real-time editing feedback.

Lists, inspectors, selection, visibility controls, and error navigation must remain usable, scannable, and appropriately searchable or filterable with hundreds of elements.

Treat large images as assets. Undo history references assets by ID rather than duplicating image data.

See `performance/README.md` for benchmark procedures.

## Verification

- Add focused regression tests for changed behavior. Choose verification based on affected ownership and dependency breadth, not diff size. See the development workflow for local/CI verification allocation.
- Documentation-only changes normally require diff review and `git diff --check`.
- Run `npm run test:parity` when evaluation semantics, shared evaluation contracts, payload conversion, or Rust eligibility change. Verify new production semantics and relevant failure cases in Rust.
- For asynchronous lifecycle tests, register relevant listeners before triggering transitions, explicitly handle expected teardown errors, and avoid unsupported event-order assumptions. Repeat race-sensitive tests; every iteration must pass rather than retrying until green.
- Report verification limitations and failures accurately.

## Development resources

Read the relevant resource when needed:

- [Development workflow](docs/development/workflow.md): model selection, local/CI verification, review, E2E decisions, and integration.
- [GitHub Issue conventions](docs/development/github-issues.md): Issue contracts, labels, and completion.
- [Human E2E preparation](.agents/skills/nuinuicad-e2e/SKILL.md): fixtures, dogfood builds, and isolated VS Code launch.

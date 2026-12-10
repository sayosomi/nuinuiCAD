# AGENTS.md

## Purpose

This file is the implementation guide for agents working in this repository.
Keep it focused on durable product and engineering rules, not a roadmap, a
history of implementation details, or a duplicate of current source code.

nuinuiCAD is a 2D parametric CAD editor for sewing pattern drafting. It is not
intended to become a general-purpose mechanical CAD system.

Prioritize:

* sewing pattern drafting workflows
* deterministic parametric construction
* clear dependency and evaluation errors
* editable geometric elements
* curve and path length measurement
* keyboard-driven operation
* interactive 2D drafting and physical-unit output
* SVG/PDF output and tiled physical-unit printing

## Product principles

Prefer clothing-pattern features over generic CAD features: pattern lines,
curves, dimensions, labels, notches, seam allowances, grain lines, and printable
physical units.

Do not introduce a full generic geometric constraint solver unless the product
need is explicit. The core engine should remain a deterministic declarative
construction evaluator. Invalid dependencies and cycles are reported rather than
silently repaired.

Use millimeters as the conceptual unit. Rendering may map millimeters to pixels,
but geometry values remain physical units so export and printing stay
predictable.

Use a Y-up drafting coordinate system: positive Y values go upward and negative
Y values go downward. Screen rendering may convert this to browser pixel
coordinates, but stored geometry, evaluation, angles, and user-facing coordinate
values remain Y-up.

## Source of truth

`ARCHITECTURE.md` is the current repository architecture and navigation index.
`docs/nui1/spec.md` is the normative nui1 language contract. `docs/dsl.md` is
the current user-facing documentation for the implemented DSL. Source code is
authoritative for current implementation details and behavior. `AGENTS.md` owns
durable product and engineering policy.

When a task-specific specification or plan exists, respect that Task contract.
Do not duplicate a large architecture map or detailed language specification in
this file.

User-facing DSL syntax, semantics, constructions, builtins, parameters,
properties, modules, records, or output-language changes must keep the
implemented DSL Reference consistent in the same Task and pass the DSL reference
check.

Keep authority roles distinct. A mismatch between implementation and a normative
specification does not by itself authorize changing the specification to match
the code. Treat the implementation as defective unless a newer authoritative
product decision supersedes the specification. If current authorities do not
uniquely establish which side is stale or wrong, resolve the product contract
before implementation.

If behavior changes at the architectural or product-policy level, update the
appropriate durable document. Do not update durable documents merely to mirror
incidental implementation detail.

## Documentation lifecycle

Task plans, implementation notes, migration plans, and task checklists are
working documents, not permanent current documentation by default.

Before a Task or multi-Task line of work is complete, review documentation
created, completed, or superseded by that work. Delete obsolete plan/task
documents that no longer describe current behavior and are not needed for future
implementation; Git history is the archive.

Keep current sources of truth, durable engineering policy, current user
documentation, active specifications, and reusable manual/test fixtures. When
removing a document, update links and comments that point to it. Do not delete
unrelated documentation as incidental cleanup.

## Architecture impact check

If a change materially alters subsystem ownership, primary entry points,
architecture boundaries, or documented data flow, update `ARCHITECTURE.md` in
the same Task to describe the resulting current architecture.

Do not update `ARCHITECTURE.md` for ordinary internal changes that stay within
the same documented ownership boundary, and never describe future or proposed
architecture as current.

## Evaluation and dependencies

Evaluation follows the canonical compiler-resolved dependency graph. Unrelated
source positions do not impose evaluation order. Do not introduce a second
resolver or scheduler, and do not reorder authored source merely to hide
dependency problems.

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

## Commands, keyboard, and parameters

Keyboard operation is a first-class product requirement. Do not design
mouse-only workflows.

Major operations must be implemented as commands. Buttons, menus, keyboard
shortcuts, command palette entries, and Canvas interactions should dispatch the
same command implementation instead of duplicating business logic in UI
components.

For Source commands and language queries that resolve a semantic target at the
caret, use the canonical owner's proven Source span and the shared Language
Core `dslCaretTarget` relation. Admit the first position, interior and exact
terminal position; prefer an eligible inside hit over a terminal-only hit and
reject unresolved identity ties. This does not change half-open edit or
diagnostic ranges. Do not approximate the target with nearest-token search or
Host offset shifts. State the target unit, selection behavior, fallback and
exceptions in the Issue contract. Keep explicit insertion anchors and document
commands separate. For new or changed targets, independently review and test
start, inside, terminal, outside and ambiguity where applicable; document any
existing contract or Human-approved exception.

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

For features needed only when a user invokes an operation, do not start extra
semantic searches, index or snapshot construction, session acquisition or
synchronization that triggers analysis, compilation, runtime evaluation, trace
collection, or plan generation merely to decide availability, populate UI, or
prefetch. This applies to normal editing, open/save, caret or selection changes,
editor switches, Hover, diagnostics, ordinary Canvas evaluation, Palette and
menu display, and Code Action listing even when the user opens the list
explicitly. Selecting the action, not requesting the list, is the invocation.

Keep existing surface and menu contracts. Use inexpensive existing surface,
context and selection checks, and writability only when the operation writes.
Reuse available canonical exact-current results without triggering new work; a
missing result does not justify starting feature-specific analysis early.
For target-contextual Canvas commands, projecting a cheap proof for the current
selected target from already available, exact-current compiler, evaluation,
selection and presentation results is allowed. This is reuse of existing
results, not permission to start new analysis, compilation, graph construction
or runtime evaluation. It does not change the rules for Source editing, caret
movement or action listing.
Once invoked, resolve and validate the exact target, availability, value or edit
plan through the canonical owner. Preserve identity, revision, cancellation,
stale-result and source-write proof, and safely refuse unproved actions. Do not
introduce another resolver, evaluator or cache owner, or treat stale or last-good
results as current.

Keep necessary automatic diagnostics, normal drawing and Canvas evaluation,
and standard completion, including legitimate reuse of their canonical results.
Changing an existing automatic feature requires its own approved contract. An
exception for early work specific to an invocation-only feature must be
approved in its Issue and identify the concrete user benefit, why a cheaper
alternative is insufficient, the canonical owner and execution path, and
supporting evidence and independent acceptance criteria.

Global shortcuts must not interfere with normal text and number entry. When an
`input`, `textarea`, `select`, or `contenteditable` element is focused,
ordinary typing and editing shortcuts continue to work normally.

Do not restore the retired Inspector or form-style parameter editing.
Parameter editing and other editing workflows must remain available through
keyboard-accessible production surfaces such as the Source Editor and commands.

Do not maintain a hand-written shortcut list in this file. Shortcut help should
come from command and shortcut metadata in the application.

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

### Parallel-friendly change shape

When independent Tasks may be implemented in parallel, preserve established
ownership instead of optimizing only for textual merge convenience.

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

The application should remain viable for roughly 1,000 editable geometry
elements, large reference images used as underlays, frequent pan/zoom, and
real-time editing feedback.

User-facing lists, selection tools, visibility controls, and error
navigation must remain usable, scannable, and appropriately searchable or
filterable with three-digit element counts.

Treat large reference images as assets, not ordinary lightweight elements. Undo
history should reference large assets by ID and must not duplicate image data.

For performance changes, use the same fixture and real production path to
demonstrate the unwanted work on the baseline and its absence on the candidate.
Use separate independent oracles for that absence and for the continued
correctness and safety of normal behavior and any affected explicit operation.
Retain justified work bounds, tolerances, exact call-count assertions, and
required repetitions. Report timings and ratios with their conditions as
supporting evidence, not as a substitute for those oracles. Do not shift the
same work to another owner, event, debounce, or background task, or count stale
results as correct. Do not omit inconvenient cases or failures, weaken tests,
or remove needed behavior to make the measurements look better.

## Testing and quality

Add focused tests for changed behavior where executable behavior changes.

Determine verification breadth from affected ownership and dependency breadth,
not textual diff size. A small change to a shared parser, compiler,
document/runtime boundary, evaluator path, or other reused owner can require
broad regression coverage. A larger isolated change may need only focused tests
when its production path is exercised directly and independent features cannot
realistically regress.

Place each regression at the closest semantic owner that can detect the
failure. Inspect existing tests and fixtures first; reuse or extend them if
they can cover a new behavior, failure mode, or boundary. Distinguish Language
Core syntax, types, dependency and reference resolution, and source semantics
from Rust production evaluation, the TypeScript reference/fallback evaluator,
parity and payload boundaries, host/UI wiring and interactions, and
real-process or IPC behavior. Identical inputs or expected outputs do not make
different implementation paths or contracts redundant. Do not mock away the
production path that owns the behavior under test.

Derive expected results from the specification or independent source, numeric,
or other evidence, not from the implementation being tested. Agreement between
implementations or a round trip alone is not a correctness oracle. Prefer
observable behavior while retaining meaningful internal boundaries and work
bounds. Keep failure evidence, negative controls and base-fail/candidate-pass
evidence where needed to demonstrate the regression. Choose cases for distinct
paths, boundaries and failure modes, not for exhaustive combinations without a
reason. Separate ordinary functional checks from scale-dependent regressions,
performance measurement and exploratory runs. Avoid repeated large fixtures,
compilation, evaluation, processes, or UI setup without losing distinct coverage.

For tests that exercise asynchronous lifecycle boundaries such as sockets,
streams, child processes, timers, abort/teardown, or similar event emitters,
install relevant error, close, and completion listeners before triggering the
transition. Explicitly consume or assert allowed teardown errors rather than
letting expected lifecycle behavior become an unhandled rejection. Do not
encode event ordering that the runtime or API does not guarantee. Timing- or
race-sensitive lifecycle changes require repeated focused verification; every
iteration must pass, and retry-until-green is not acceptable verification.

Tests must not depend on run order, shared mutable state, resource contention,
or incidental timing. Wait for the actual completion condition with a bound,
clean up resources the test owns, and preserve the first failure and its
cause. Use mixed-suite or parallel evidence when the risk warrants it, not a
fixed repeat count or a universal stress gate.

For tests that exercise real Rust processes, use the existing selection-aware
prebuilds, immutable isolated artifacts and shared helpers when they cover the
required stdio or one-shot path. Keep artifact identity tied to the current
source, the intended test selection, and independent test and process
lifetimes. Missing required provisioning must fail explicitly, not fall back
to a stale or ambient binary or an implicit per-test Cargo build. Use separate
build or process management only for a distinct contract, and retain explicit
special modes, actual-build checks, native boundaries, parity and performance
guarantees.

For documentation, comments, or policy-only changes that do not change source
code, configuration, generated artifacts, or runtime behavior,
`git diff --check` and diff review are sufficient. Do not routinely run build,
lint, parity, or Rust suites for such changes unless the Task explicitly
requires them.

### Verification allocation and activation

The allocation below takes effect only after the product and dev-context policy
changes have merged and been verified on authoritative main, and
[dev-context #356](https://github.com/sayosomi/dev-context/issues/356) records
its explicit activation checkpoint. A merge of this file alone does not change
any local verification obligation.

#### Local obligations before activation

For TypeScript, TSX, JavaScript, or executable DSL implementation changes, run
focused tests first. Run `npm run build` when production TypeScript, types, or
bundle/build inputs change. Run `npm run lint` when linted source or lint
configuration changes. Run the full `npm test` suite for broad or cross-cutting
changes, shared parser/compiler/document/runtime infrastructure changes, an
explicit full-regression gate, or a final cutover/regression milestone.

Run `npm run test:parity` when evaluation semantics, evaluation payload
conversion, Rust eligibility, or behavior shared by the TypeScript reference
evaluator and Rust evaluator changes. Do not run it for docs-only, UI-only, or
unrelated source changes.

For Rust changes, run `cargo fmt --check`, `cargo check`, and focused Rust
tests first. Run `cargo test` and
`cargo clippy --all-targets -- -D warnings` for broad Rust changes, shared
evaluation/runtime infrastructure changes, a final regression gate, or when the
Task explicitly requires them.

Run host-specific packaging or native-boundary checks when host configuration,
native command registration, release-build behavior, or an explicit Task gate
requires them.

If a required check cannot be run or fails for an unrelated existing reason,
report that clearly.

#### Pre-push local verification after activation

Before implementation, identify required verification from affected owners and
the Task contract. Assign each gate to local execution or an equivalent required
CI step. Record the command, responsible phase, coverage, and intended
evidence. Do not rewrite an existing Task's explicit commands, execution
environment, repeat count, or measurement conditions through this allocation.

Run focused regressions for the changed behavior and affected owners first,
including focused Rust tests for Rust changes. Keep the independent oracle,
base-fail/candidate-pass evidence where required, and repeated focused checks for
lifecycle and race-sensitive changes. Run any focused build, type, or lint
checks needed for the specific change. Run `git diff --check` and review the
diff. Tie local results to the content being pushed and rerun affected focused
gates after corrections. Report a failed, unavailable, or incomplete required
check distinctly from a pass.

Select the following existing focused gates before push when their triggers
apply. Keep any explicit Task-specific gate.

- **Language Core import boundary.** Run
  `npm test -- test/nuiLanguageHostImportBoundary.test.ts` for new, changed,
  or moved imports or exports in TypeScript or TSX consumers under `src`,
  `test`, `vscode-extension/src`, `mcp-server/src`, `mcp-server/test`, or
  `scripts`. This includes `.ts`, `.tsx`, `.mts`, and `.cts`, type-only
  syntax, inline import types, and literal dynamic imports. Also run it when
  consumer files are added, moved, or deleted, or when a root forwarding shim,
  its resolution path, or a Language Core public entry is affected. Run the
  whole existing boundary test, including its forwarding-shim check; a
  changed-file scan or production-only check is not equivalent.
- **Affected TypeScript projects.** For changes that can affect type checking,
  including typed implementation and tests, inferred values or fixtures,
  annotations, narrowing, APIs, imports/exports, or addition, movement, or
  removal of checked files, identify the existing projects that actually
  compile the affected files or changed public types. Run each applicable
  focused check, not all projects by default:
  - Root app (`src`): `./node_modules/.bin/tsc -p tsconfig.app.json`.
  - Root Node (scripts and Vite inputs):
    `./node_modules/.bin/tsc -p tsconfig.node.json`.
  - Language Core (`packages/nui-language/src`):
    `npm run typecheck:nui-language`.
  Keep the existing strict/no-emit configuration. Follow the existing
  owner-specific verification for MCP, VS Code, and other projects. Do not
  claim type coverage for files a project does not include (for example, parts
  of the root `test/` tree). If an import change has no type-check impact,
  record why no project typecheck was selected.

Do not add these gates to documentation-only or Rust-only changes, or the
typecheck to comments-only or other type-neutral changes. A TypeScript edit
that leaves the import boundary unchanged does not trigger the boundary test.
Reuse focused results for identical tested content; rerun affected checks if
that content changes. These gates supplement, and do not waive or change, the
required CI and independent review below.

Do not duplicate broad checks before push when equivalent, required CI will run
them before merge. Keep explicitly local Task checks, host-specific or native
verification without an equivalent CI step and environment, macOS-specific
failure/performance/parallel-stability evidence, and any gate whose equivalence
is unproven. Human Manual E2E is never replaced by CI.

#### Required pre-merge verification after activation

Keep the same verification triggers and breadth. When equivalent CI coverage
is available, require the following actual checks before merge:

| Required gate | Trigger and equivalent CI coverage |
| --- | --- |
| `npm run build` | Production TypeScript, types, or bundle/build inputs change. Require Node Build. |
| `npm run lint` | Linted source or lint configuration changes. Require Node Lint. |
| Full `npm test` | Broad or cross-cutting change, shared parser/compiler/document/runtime infrastructure, explicit full-regression gate, or final cutover/regression milestone. Require full Node and its existing lifecycle stress step (`full_node`); changed-only tests are not equivalent. |
| `npm run test:parity` | Evaluation semantics, evaluation payload conversion, Rust eligibility, or shared TypeScript-reference/Rust evaluator behavior changes. Require real Rust parity (`parity`); do not add this gate for docs-only, UI-only, or unrelated source changes. |
| Rust formatting and check | Rust changes require the evaluator formatting and check steps (`rust`), in addition to local focused Rust tests. |
| Broad Rust regression and `cargo clippy --all-targets -- -D warnings` | Broad Rust changes, shared evaluation/runtime infrastructure, a final regression gate, or an explicit Task requirement. Require the Rust regression and Clippy steps. Use nextest plus Cargo doctests only for coverage and process semantics proven equivalent under [#1858](https://github.com/sayosomi/nuinuiCAD/issues/1858). Retain explicitly required Cargo tests and unproven process or environment cases. |
| Host-specific packaging, native-boundary, DSL reference, and other explicit gates | Keep the existing triggers, including host configuration changes, native command registration, release-build behavior, and explicit Task gates. Use CI only where its actual step and environment are equivalent; otherwise keep required local execution. |

A topic-branch push does not establish CI; use a PR targeting `main`. When
automatic selection does not cover a required gate, add the needed non-empty
subset of `full-node`, `parity`, and `rust` in an exact-HEAD
`CI-Verification` Git trailer. The trailer only adds coverage; it cannot
select arbitrary commands or the VS Code gate. A Task's verification
requirements, not the trailer or the classifier, determine what must run.
Re-evaluate selection and the needed trailer on each replacement HEAD. Do not
force-push, add unrelated changes, or use empty filler commits to force CI.

Before the ordinary protected merge, verify the independent review on exact
pushed HEAD, the PR base and tested merge commit, and the automatic, requested,
and effective CI selection. Verify every required job and step actually
succeeded for that revision. An intentional skip of an inapplicable gate is
different from a required skip. Aggregate green alone, a required gate that
is pending, missing, skipped, failed or cancelled, identity drift, or unknown
evidence does not authorize merge. Correct coverage gaps through the normal
authorized correction, verification and independent re-review path.

Reassess investigation and migration tests or fixtures when their role ends.
Before consolidation or removal, preserve active consumers, distinct
regressions, independent oracles, explicit retention obligations and necessary
reproduction evidence. Keep immutable provenance for archived evidence without
rewriting Git history. In independent review, verify unique coverage, semantic
ownership, oracle, execution path, stability, cost and what remains covered.
A violation in the changed scope blocks integration; do not require unrelated
cleanup. Counts, coverage percentages, time and storage are not blanket quotas
or acceptance targets; keep justified case-specific tolerances, work bounds
and repeat requirements.

This file is the repository authority for mandatory quality and acceptance
rules. Optional reusable testing skills may help apply them, but no named skill,
model, harness feature or local installation is required.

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

Require an independent review of the exact pushed HEAD before integration. The
implementing agent's own review is not independent review.

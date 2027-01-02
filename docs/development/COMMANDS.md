# Commands, keyboard, and parameters

Follow the repository-wide [AGENTS.md](../../AGENTS.md), which owns the
Palette scope list, manifest condition split, and authoritative execution
rule. This document owns detailed implementation behavior for commands; it
does not replace the current Task contract.

## Shared entry points

Major operations must be implemented as commands. Buttons, menus, keyboard
shortcuts, command palette entries, and Canvas interactions should dispatch the
same command implementation instead of duplicating business logic in UI
components.

Do not require an open Canvas for Source-only commands. Reuse canonical analysis
or evaluation without opening a Canvas. Open or focus the exact Canvas only
for an explicit visual interaction; never choose an ambiguous target.

## Command names and native localization

Keep internal command IDs and canonical/original command titles in English.
VS Code `contributes.commands[].title` may use native manifest NLS: the
English value in `package.nls.json` is canonical/original, and locale-specific
package NLS values are translated presentation.

In non-English locales, preserve native Palette lookup by both localized title
and the original English title alias. Do not create a custom Command Palette or
Quick Pick to show both languages. In English/default locales, use the normal
canonical English title, without duplicating it for localization. Menus, Ribbon
and other surfaces retain their own presentation contracts. Localization alone
must not change IDs, Palette scope, target semantics, or execution semantics.

## Source targets and context menus

Unless the Task explicitly says otherwise, Source Editor context commands use
the current active caret (`activeTextEditor.selection.active`), not the
right-click coordinates. Preserve existing selection-based commands,
provider-argument targets, insertion anchors, document commands, the
`dslCaretTarget` contract, and approved exceptions such as
[#2141](https://github.com/sayosomi/nuinuiCAD/issues/2141).

For the explicit TypeScript Canvas preview (#3543), Reveal uses the active
caret in the compiler-owned call/definition ranges. An exact source range
selected by a current Canvas-to-Source jump can round-trip that same displayed
occurrence; this exception does not treat arbitrary source selections as
occurrence evidence. No ordinary TypeScript definition command is replaced.

For TypeScript Canvas reference Pick (#3544), the active editor's exact SDK
reference argument determines the expected kind and edit range. Option+Enter
opens the Canvas Pick controls. Highlight accessible points or paths there.
A direct click stages one reference. Overlapping hits or multiple expressions
open the shared candidate menu at the click. Arrow keys preview menu rows.
An outside click or Escape dismisses the menu without picking through it.
Outside the menu, Up/Down move among candidates and Left/Right among
expressions. A Space tap stages the current candidate on release. Enter
also stages a menu row. Space-drag pans without changing the staged
reference. Only Enter outside the menu or the Canvas confirmation button
submits the staged reference. Escape or Cancel abandons the pick.
Show that confirmation is in progress immediately in the Canvas controls.
Keep confirmation disabled while checking the proposed edit.

Candidate expressions are compiler-resolved lexical bindings of the actual selected
Worker value, not names inferred from displayed paths or coordinates. Verify
a proposed complete edit in an isolated Worker before the one normal editor
edit; identical shorthand is a no-op. A display retained for an exact emptied
reference slot is provisional Pick data only, never navigation or Copy
authority. Escape, a changed source, an ambiguous occurrence and an
unverified runtime reference must not produce a write. Copy Reference uses
the same scoped binding evidence from the last current source context. An
already consumed exact reference or sequentially initialized stable binding
copies without another evaluation. At an exact SDK reference argument, a
different candidate (such as an array element) may instead be copied only
after one complete isolated proposal proves the selected object's actual
consumption at that argument. Copy never edits the source; a changed
selection, Source revision, active panel or cancellation retires the request.
A generic source location without a unique target has no such proposal
authority. Textual order across functions and final mutable membership do not
establish initialization or use-site identity. The minimal SDK takes Point
references in its geometry functions; whole Path values can be copied from a
stable lexical binding, and the same kind check governs concrete Path slots
as path-consuming SDK functions are introduced.

For an intentional unassigned TypeScript reference use the SDK's
`pick.point()` or `pick.path()` in a matching argument. Highlight only
the resolved marker with theme-aware decorations and identify the current
slot by a stronger border. A caret or the exact marker selection starts
the same Canvas interaction. Register eligible Source files for Pick
when a single visible Canvas tracks them, before focus returns to Source.
Recheck the actual editor and session on invocation. If the preview is still opening, retain only
the invocation for the unchanged source and selection. Never reuse a
candidate from an earlier preview.

A separate plain options variable leaves the independently resolved
positional reference available. It grants no edits inside the options.
Reject a partial drawing when a missing public member could be observed
by another part, when a returned record could expose a fallback through
a getter or shadowed key, or when a suspended expression might invoke an author getter.
Within a supported part the current Canvas includes independent geometry
while multiple definitions wait for references. Confirm one marker per
editor edit, in either order. For a suspended call require an observed
stable lexical reference in the proposed execution. Once the call can
run, require actual consumption and successful evaluation of its released
dependents. Reject a failed proposal with the source intact. The remaining
markers survive cancellation, saving, Undo/Redo and reopening. They need
no predecessor drawing or private history. See the [SDK example and
supported forms](../../packages/sdk/README.md#picking-references-on-canvas).

A freshly inserted ordinary SDK-call statement (including native snippet
placeholder selections contained in one blank value, preserving surrounding
whitespace) may use the previous display only when removing
that statement and its inserted whitespace restores the exact previous
source and lexical container. The compiler resolves all blank roles with
a type-only completion that is never executed. A partial confirmed pick
writes only its exact slot with an ordinary undo step, and retains an
ephemeral ledger only for the expected editor transaction. Tab and cursor
movement alone do not change the source authority. Unrelated edits,
Undo/Redo, changed dependencies and cancellation retire the ledger.
When the last blank is filled, run a complete isolated proposal and verify
every recorded choice against actual consumed SDK identities before the
last editor edit; refusal leaves earlier partial text intact. A previously
evaluated call with multiple erased reference arguments uses that same
draft ledger only when the original argument-value ranges and the omitted
roles exactly reconstruct the retained source. The final proposal must
retain and verify the predecessor's actual consuming roster for every
edited role, not infer it from the newly rendered drawing.


Palette visibility and context-menu visibility are separate surface contracts.
Do not create a context menu entry solely because an operation appears in the
Palette. Preserve the established context and visibility conditions.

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

## Availability and invocation-only work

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

For the TypeScript Open/Reveal shortcut, the workbench resolves the focused
resource before notifying the extension of editor focus changes. Project
already proven eligible entry files and unique current Canvas sessions by
resource, not by the last active editor. Source/dependency changes retire
entry availability; the shortcut must not claim ordinary TypeScript. Open and
Reveal still resolve and revalidate their current source or session at
invocation.

Keep necessary automatic diagnostics, normal drawing and Canvas evaluation,
and standard completion, including legitimate reuse of their canonical results.
Changing an existing automatic feature requires its own approved contract. An
exception for early work specific to an invocation-only feature must be
approved in its Issue and identify the concrete user benefit, why a cheaper
alternative is insufficient, the canonical owner and execution path, and
supporting evidence and independent acceptance criteria.

## Show Evaluation Result presentation

For every successful row of **Show Evaluation Result** (`nuinuiCAD.showEvaluationResult`), use the shared success-only publication boundary, including for newly supported targets and value kinds. Producers supply the value label, undecorated expression or field name, and raw copy value; they do not supply completed Quick Pick items. In the native Quick Pick, keep the existing formatted value as the `label`. Set the `description` to exactly one ASCII `= ` prefix (an equals sign and one space), followed by the existing escaped expression or localized field name. Keep the description even when it repeats the value, as in `false = false`. Accepting a row copies only its existing raw value, never the separator, expression, or field name. Preserve value formatting, precision, escaping, and localization. For a directly selected, proven public Module scalar, the success row may show the first authored line of the same public-slot documentation used by Hover as escaped plain-text `detail`. Use the existing documentation locale fallback. An empty first line or unproven documentation omits the detail; it never changes the selected value or what is copied.

The sole presentation exception is the prefiltered iteration list for multiple verified Module instances when the trimmed query exactly and case-sensitively matches an authored leaf instance name. The shared publication boundary uses that escaped name as the common visible `label` to preserve iteration order in the native Quick Pick. In that mode only, it starts the `description` with the existing formatted value, a space, and the same `= …` equation. The existing instance path and iteration detail remain visible, and accepting a result still copies only its raw value. Unfiltered rows and ordinary value search keep the value-first label and equation-only description.

This is a presentation rule, not a target-admission or row-selection rule. Each target's own contract determines the evaluated value, field names, row count and order, and when optional rows are absent. Do not apply the separator to busy placeholders or no-value, error, unsupported, and Close rows, or to other commands and display surfaces. When adding Show Evaluation Result coverage, verify the exact label, description, and clipboard value through the registered command for the newly supported target.

## Keyboard and parameter editing

Global shortcuts must not interfere with normal text and number entry. When an
`input`, `textarea`, `select`, or `contenteditable` element is focused,
ordinary typing and editing shortcuts continue to work normally.

Do not restore the retired Inspector or form-style parameter editing.
Parameter editing and other editing workflows must remain available through
keyboard-accessible production surfaces such as the Source Editor and commands.

Do not maintain a hand-written shortcut list in repository policy. Use the VS Code
Keyboard Shortcuts editor as the authority for effective bindings: defaults come
from VS Code and the extension manifest, and users can override them in their
VS Code keybindings.

### Plain TypeScript Source numeric Step

An authored, unannotated numeric literal is an ordinary Source editing
target, including Part arguments, non-displayed geometry and scalar
expressions. Use the editor's native in-place next/previous value commands
for such literals. The direct native keyboard route is disjoint from
CAD-owned actions; explicit CAD Palette and Source menu invocation uses
the same native command. Neither a current Canvas nor a unique rendered
geometry occurrence is required. The current document revision determines
the numeric token, not a guessed name, comment or displayed value.

Do not route this edit through the Canvas numeric drag transaction. Its
occurrence-bound certification remains required for geometry-driven writes
and CAD-owned choice operations. Ordinary Source edits schedule the usual
verified preview; coalescing consecutive numeric-only changes changes
scheduling only, never source identity or publication authority. Explicit
custom numeric Step metadata is a separate feature; unsupported metadata
must not silently grant geometry edit authority.

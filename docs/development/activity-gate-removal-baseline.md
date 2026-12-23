# DSL activity-gate removal baseline (#2969 S0)

Current public nui1, protected main `1fd0ae25fcad17eab03d99c716607751881c476b`.
This is paired evidence, not a migration policy or product implementation.
No user pattern was changed. Each pair removes only the marked legacy
attribute/option, retaining the original geometry and ordinary values.
The registered suites are `test/issue2094DynamicVisibleRust.integration.test.ts`
and `test/issue2310LayerVisibilityRust.integration.test.ts`, using both
TypeScript reference and actual Rust evaluation, Canvas visibility/eligibility,
and formal SVG/PDF export through the real Rust output interface.

| Legacy gate | Paired removal on current language | Classification |
|---|---|---|
| Literal true on ordinary drawable | No change to coordinates, visibility or selected formal output in tested case | Equivalent in this specific case |
| Direct false visible, including same-named ordinary scalar | Geometry evaluates and is available as a dependency, but drawing is hidden. Removing gate makes geometry eligible/drawn in Canvas and SVG/PDF. | Non-equivalent |
| Direct false enabled | Geometry is not evaluated and dependent geometry cannot evaluate. Removing gate restores geometry and makes it drawable/output-eligible. | Non-equivalent |
| Disabled invalid drawable | No diagnostic while disabled; removing the gate evaluates the invalid text size and produces a runtime error; independent point survives both. | Non-equivalent; no blind removal |
| Group ancestor gate with explicit child true | Ancestor wins. Visible false preserves computed coordinates with no visible Canvas/output; enabled false suppresses evaluation. Removing only ancestor changes descendants. | Non-equivalent |
| Ancestor gate around conditional and iteration | If condition and iteration range remain ordinary authored control; visible false keeps two evaluated positions but hides both; enabled false suppresses both. | Non-equivalent |
| Style visible false with another retained property | Geometry remains computed and hidden; removing visible restores drawing/output. If visible was the only property, literal removal also creates an invalid empty Style in current grammar. | Non-equivalent; empty-Style handling must be decided |
| Module instance enabled or visible false | Named internal drawable suppressed or hidden respectively. Removal restores evaluation/visibility. Ordinary Module parameters called enabled / visible still drive their authored if conditions and are not gate options. | Non-equivalent; names are not attribute authority |
| Extract/transformCopy head gate | Generated part is unevaluated or evaluated-but-hidden, respectively. Removing head attribute changes the exact part, not its ordinary source declaration. | Non-equivalent |
| Move recipe enabled false | Geometry remains (1,2)→(4,2); removing recipe gate moves it to (11,2)→(14,2). | Non-equivalent; distinct from geometry enable |
| Layer visible false (declaration or layer-all configuration) | Canvas selection changes; evaluated line, selected SVG path, parsed PDF drawing operations and rendered bounds remain equal. User Canvas override may flip display independently. | Canvas non-equivalent; formal output equivalent in these pairs |

The public DSL syntax has no separately authored display option for
statement-for (the specification distinguishes its generated runtime
activity from source construction attributes). Test its descendants and
inherited activity, not invented syntax. Ordinary variables, parameters,
if predicates, and loop ranges remain ordinary language features. No
decision on automatic transformation of non-equivalent gates, storage of
view state, or deletion of an otherwise empty style is made here. Existing
Rust activity tests and registered Host/source-activity/Canvas/transform
and output tests supply complementary baseline evidence; retain their
existing constraints rather than making a second evaluator or scheduler.

The gate-removal implementation still requires the parent contract's
individual re-audit at the integrated baseline; this file is temporary
cutover evidence, not a public-language change.

## Internal transition, after the namespace Source migration

The canonical parser reports the exact old key once on its authored owner.
The internal mode rejects physical source gates before executable or formal
materialization, including saved dependencies. Invalid saved transition
artifacts retain provenance for diagnostics, without traversing or resolving
their failed imports or granting execution. Completion/signature, Step Value,
Layer Source writes, and canonical model/Source reconstruction all consume
the same internal interpretation; valid ordinary controls and same-named
user values remain valid.

Registered Host tests exercise root and saved-graph physical diagnostic spans,
failed formal projection and no native edit/fallback when stepping a retired
value, saved dependency diagnostics on the exact saved source, ordinary
Module argument signature, and actual Rust evaluation of an authored if
with an unrelated namespace. Recovery requires an actual user edit. The
old public comparison fixtures remain in place and retain their different
evaluation/visibility/output effects; no migration equivalence is inferred.
Canvas-only layer display state is separate; its final UI ownership and
actual old gate representation removal remain part of the coordinated
later stages.

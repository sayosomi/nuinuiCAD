# Repository Architecture

## Purpose

This document is the current architecture navigation index for nuinuiCAD.

Use it to answer:

- which subsystem owns a concern;
- which entry points are primary;
- which boundaries must remain shared across hosts;
- how canonical source, compilation, evaluation, rendering, and host adapters connect.

This document is not a roadmap, implementation history, exhaustive source tree,
or feature-by-feature behavior specification. Source code is authoritative when
implementation details differ from this index. Durable product and engineering
policy is routed through [AGENTS.md](AGENTS.md); this index does not own
verification, test, or command rules.

## High-level architecture

The production flow is:

```text
.nui sourceText
  -> VS Code TextDocument
  -> @nuinuicad/nui-language document/compiler surfaces
  -> canonical compilation and semantic products
  -> production evaluation context
  -> Rust production evaluator
  -> EvaluationResult
  -> VS Code Webview surfaces
  -> host-neutral Canvas / Output / Preview presentation
```

Headless MCP reuses the same Language Core and Rust evaluation boundaries without
creating another parser, resolver, evaluator, or document model.

The major architectural boundaries are:

- `.nui` source text is canonical.
- VS Code `TextDocument` is the production source authority.
- Language Core owns parser/compiler/source semantics and remains host-neutral.
- Runtime evaluation is a separate boundary from source compilation.
- Rust owns production CAD evaluation semantics.
- TypeScript evaluation remains the reference/parity/test path.
- Webviews are disposable presentation/runtime mirrors, not source authorities.
- Model-originated edits return through source-preserving text patches.
- Multi-document semantics are graph-backed and document-qualified.
- Host-specific APIs stay behind narrow adapters.

## Architecture map

| Concern | Primary owner / entry points |
| --- | --- |
| Canonical document lifecycle | `packages/nui-language/src/document/canonicalDocument.ts`, `automationDocument.ts`, `src/state/cadDocumentStore.ts` |
| Language Core package | `packages/nui-language/src/` |
| Compilation / source patches | `canonicalDocument.ts`, `statementReconciler.ts`, `textPatch.ts` |
| Lexical / source semantics | `packages/nui-language/src/dsl/`, `packages/nui-language/src/scalars/` |
| Module semantics | `moduleSemantic*`, `moduleMaterialization*`, `moduleRuntimeContext.ts` |
| Multi-document graph | `multiDocumentImportGraph.ts`, `multiDocumentPublicApi.ts`, `multiDocumentLanguageQueries.ts` |
| TypeScript reference evaluation | `src/geometry/evaluate.ts`, `evaluationEngine.ts` |
| Production Rust evaluation | `rust-evaluator/src/evaluation/` |
| Production evaluation lowering | `src/geometry/productionEvaluationContext.ts`, `rustEvaluationRunner.ts` |
| Shared logical text layout | `src/geometry/textLayout.ts` |
| Output planning / encoding | `src/output/outputCore.ts`, `rust-evaluator/src/output/`, `src/output/sewingJson.ts` |
| VS Code production host | `vscode-extension/src/extensionEntry.ts`, `extension.ts` |
| Webview routing | `src/vscode/main.tsx`, `webviewSurfaceRouter.tsx` |
| Canvas rendering | `DrawingCanvas.tsx`, `canvasRenderer.ts`, `CanvasOverlay.tsx` |
| Output Preview | `OutputPreviewApp.tsx`, `outputPreviewFeature.ts` |
| Native language features | `vscode-extension/src/*Provider.ts`, `languageAnalysisSession.ts` |
| Headless MCP | `mcp-server/src/` |
| VS Code observation bridge | `vscodeObservationFeature.ts`, `mcpObservationBridge.ts` |
| Commands / shortcuts | Shared operations in `src/commands/`; native bindings in `vscode-extension/package.json` |
| UI state | `src/state/cadUiStore.ts` |
| Tests / parity | colocated tests, `test/evaluationParitySupport.ts`, Rust evaluator tests |
| Performance foundation | `src/performance/`, `scripts/performance/`, `performance/fixtures/` |

## Canonical document and Language Core

Primary:

- `packages/nui-language/src/document/canonicalDocument.ts`
- `packages/nui-language/src/document/automationDocument.ts`
- `packages/nui-language/src/model/cadDocumentTypes.ts`
- `src/state/cadDocumentStore.ts`

`sourceText` is the only canonical document value.

The document lifecycle intentionally distinguishes:

- current source text;
- current-source diagnostics;
- last successful compiled document;
- the source text represented by that compiled document;
- source lifecycle revision;
- compiled-document lifecycle revision;
- runtime evaluation revisions.

These identities are not interchangeable.

`AutomationDocument` is the host-independent document facade. It owns current
source, current-source diagnostics, last-good compiled state, and document
lifecycle revisions while reusing the canonical parser/compiler pipeline.

Bezier knot identity is reconciled inside the canonical document lifecycle by
`document/bezierKnotReconciliation.ts`, using unique source-field correspondence
and existing statement/source ownership. Compiler passes receive those IDs
before numeric lowering. Bounded in-memory revision snapshots restore knots for
explicit Undo/Redo; ambiguous matches receive fresh IDs and source targeting
fails closed. Saved source carries only the four public knot fields.

`CadDocumentStore` is the application-side adapter used by Webview surfaces. It
adds application notification, preview, history, and UI integration around the
same canonical document model. It is not a second source authority in the VS Code
production host.

The store retains the exact-current compiler product, including fatal authoring
metadata, separately from last-good rendering state. Source queries consume that
product at its actual source revision rather than recompiling last-good text.

Authored/compiled CAD model contracts live in Language Core. Runtime computed
geometry and `EvaluationResult` contracts remain under the runtime/evaluation
boundary.

### Language Core package boundary

Primary:

- `packages/nui-language/src/index.ts`
- `packages/nui-language/src/document-entry.ts`
- `packages/nui-language/src/workspace-entry.ts`

`packages/nui-language` owns host-neutral:

- parsing and compilation;
- source maps and statement identity;
- authored/source model contracts;
- lexical and semantic indexes;
- single-document document lifecycle;
- compile-time scalar, binding, and expression semantics;
- multi-document graph and workspace semantics;
- host-neutral language queries.

The package exposes the supported internal root, document, and workspace entry
points. Runtime computed geometry, Rust payload construction, runtime evaluator
orchestration, filesystem access, URI/version ownership, React, DOM, Canvas, and
VS Code APIs stay outside the package.

`NuiLanguageSession` is the per-document host-neutral facade for current source,
revision proof, diagnostics, and single-document language queries. Runtime
evaluation remains host/runtime-owned and is not part of the ordinary session
surface.

## Compilation and source mutation

Primary:

- `packages/nui-language/src/document/canonicalDocument.ts`
- `packages/nui-language/src/document/statementReconciler.ts`
- `packages/nui-language/src/document/textPatch.ts`
- `packages/nui-language/src/document/moduleModelBridge.ts`

Canonical compilation follows:

```text
sourceText
  -> parseDslSnapshot
  -> reconcileStatements
  -> compileDslDocument
```

The statement reconciler preserves stable statement identity across edits where
the authored structure permits it.

Direct Canvas and MCP compilation include the authored `example` scope.
Saved dependency graphs and formal output compile a projection that excludes
the example only when the parser can prove its boundaries. The projection
preserves authored identities and physical Source ranges. Output Preview
uses its current formal compilation and the graph host revalidates the exact
saved dependency fingerprints before planning or exporting.

Model- or command-originated mutations use the canonical source-edit boundary and
source-preserving line/statement patches. Whole-file reserialization is not the
normal mutation path because comments, blank lines, formatting, and authored
layout remain source-owned.

Stable source identity is the bridge between language semantics, runtime source
ownership, navigation, rename, Canvas commits, and other
source-writing features.

## DSL, lexical resolution, and typed values

### DSL

Primary:

- `packages/nui-language/src/dsl/`
- `packages/nui-language/src/dsl/dslDocument.ts`
- `docs/dsl.md`

The Language Core DSL implementation owns the currently implemented nui1 source
language. `docs/dsl.md` is the implemented user-facing DSL reference.

The compiler publishes authored declarations, semantic products, source
ownership, dependency information, output declarations, Module semantics, and
runtime-lowering inputs used by downstream subsystems.

### Lexical and name resolution

Representative owners:

- `packages/nui-language/src/scalars/lexicalScopeIndex.ts`
- `packages/nui-language/src/dsl/sourceLexicalNamespaceIndex.ts`
- `packages/nui-language/src/dsl/dslSemanticOccurrenceIndex.ts`
- `packages/nui-language/src/dsl/dslDefinitionQuery.ts`
- `packages/nui-language/src/dsl/dslReferencesQuery.ts`
- `packages/nui-language/src/dsl/dslRenameQuery.ts`

Language Core owns lexical visibility, source namespace resolution, semantic
occurrence identity, and source ranges.

Definition, References, Rename, Completion, source stepping, and related language
features reuse these compiler-resolved identities instead of introducing
host-specific parsers or resolvers.

For sewing declarations, `sewingLanguage.ts` projects the lexical bindings
and authored panel member slots into the same semantic occurrence index.
Each outline section, internal path or mark belongs to its panel declaration
across cuts, sides and Module instances. Public slots and fields use the
saved graph's document identity. `sewingCompletion.ts` uses the active operand and these
bindings without evaluating geometry or invoking the exporter.
`sewingReferencePick.ts` projects the same operand spans and lexical
bindings into Reference Pick. Texture choices reuse the Group template
selection and the effective drawable layer projection shared with output
in Language Core. A native Canvas candidate can correspond
to multiple cuts or sides. The Host rechecks the selected spelling at
the same Source slot before editing. An incomplete assembly retains
its diagnostics and withholds output. Its pre-assembly drawing can be
used for an editor-only Canvas projection because sewing contributes
no drawable or runtime dependency.

When a legal lexical rename would capture a reference, the shared Source
rename planner may qualify either an edited or otherwise unchanged reader
using the existing lexical path resolver. Its candidate proof preserves the
complete canonical occurrence set, including exact newly introduced
namespace segments and independent shorthand roles; it never admits an
unproved target or a same-scope collision. The host only applies the proved
workspace edit. Graph-owned import alias tokens are supplied by the same
exact graph projection used for navigation, including re-exports and imported
Record and Module member boundaries. A qualified graph candidate must also
preserve document-qualified ownership and graph-only occurrences; extra
edits are witnessed existing reference ranges, not arbitrary source changes.
The host revalidates saved graph authority before returning an alias edit.

Reveal and geometry reference copy keep their operation-specific admission
and presentation policies separate from authored geometry and runtime
identity. The coverage ledger in `src/dsl/revealCopyRoleLedger.test.ts`
uses the shared authored census plus exhaustive semantic, runtime and placement
axes; a classified migration obligation is not a claim of verified support.
New role classifications and operation-specific proof links must be explicit.

The workspace declaration-facts query joins the current graph's source-owner
proof with the canonical lexical scope index. A declaration's scope chain is
not its materialized runtime ancestry: distinct Module instances can have the
same qualified declaration and different runtime IDs. Runtime containment
queries live in Language Core's `model/containers.ts`; actual Module and
control occurrences use runtime relationships, while geometry-set selection
is computed from lexical declarations and exact occurrence provenance. Layer
projection, attributes and placement consume the resulting identities.
Container membership alone is not a proof that geometry evaluated or is
visible, nor that it is included in a formal output.
The canonical Namespace wildcard atom traversal is also the Namespace's own
ordered membership, and Group, Namespace and Module instance membership share
the same template and evaluated-occurrence projection. A source-only logical
container does not acquire an element ID. A materialized Module-body set can
be partitioned into its real concrete call occurrences; the runtime occurrence
model verifies the actual generated owner rows and ancestry. Presentation
consumers still own Layer, activity, evaluation and selection eligibility.
Canvas Reveal uses those proved membership frames without installing a logical
selection. Its frame and Fit share a current drawable/layer-only projection
with immutable temporary Reveal; normal selected Instances and read-only
logical or generated containers use the same screen-space frame primitive.
Mixed hidden/visible Instance frames replace only their selection-frame
presentation, never their real selection or edit authority.

The single public nui1 grammar uses source-only namespaces without a geometry
or runtime container identity. The lexical index resolves relative names and
definition-root paths identically at any static namespace depth. The saved graph
uses one exact-source artifact cache identity, and no alternate public interpretation.
Source operations preserve that exact interpretation in canonical text
reconciliation, fatal revisions, saved-graph candidates, and private
measurement/Pick projections. Named scope paths and static lexical owners are
shared facts: a namespace does not need a drawable or runtime parent to be
a valid source owner. Completion, reference spelling, Step Value, ordinary
move and coordinate/const conversion, and Pick consume those facts with their
existing operation-specific source-range, dependency, and runtime proofs.
A namespace-only move or const conversion may not implicitly change the
ordered membership of a source-only drawable set. Fresh candidate compilation
checks stable member identities and their selector/composition provenance, not
equal names or coordinates. Static namespace ownership is independent of runtime parent depth.

TypeScript finite Named-object membership is edited through the checked Source
authoring roster, not a Canvas geometry or mutable collection. Existing selected
keys and available declarations share one compiler-owned snapshot receipt.
Source edits preserve retained property text, order and lexical bindings;
removal changes only literal membership, never the underlying declaration.
Public references without a proved reverse-consumer boundary, inline bindings
and ambiguous comment ownership are locked against removal. A nonexported
local Part with only direct opaque SDK Canvas-entry consumers has a closed
local reference boundary; exported Parts and other escapes remain protected. New diagnostics
are compared by mapped source position and identity. The native editor applies
one Undo transaction; neither candidate discovery nor editing opens Canvas.

The same source interpretation reaches the registered Canvas and Output
Preview Source replacement path. Canonical edits, history fallback, and graph-backed
Source editing retain exact source ownership rather than guessing from displayed shapes.
Outline and candidate trees use lexical declaration/scope identities, while
Canvas overlap captions use the actual declared receiver and materialized
instance path. Those captions are display-only: they neither admit private
Module members nor create runtime parents or duplicate set members. Generated
rows retain the evaluator-owned template and ordinal. Mixed polar drag uses
the shared static Source owner and exact lexical scope, retaining its existing
runtime, literal-field and fixed-value proofs independently of nesting depth.

The canonical parser rejects retired authored `enabled`
and `visible` options before materialization. Diagnostics are owned by the
authored AST attribute; inheritance and generated parts do not emit duplicates.
The saved import graph retains an invalid source artifact for exact
diagnostic location but neither traverses it nor creates a usable public
binding through a failed edge. Ordinary user-defined variables, members,
Module arguments, and if/for controls keep their own binding rules. Authoring
projections omit retired option offers and source Layer visibility writes;
canonical model edits and high-level Source reconstructions compile their
candidate with the same interpretation before adoption. A gate's removal
can be non-equivalent, so neither the parser nor an editor performs
automatic deletion. Runtime evaluation/visibility facts and Canvas view state are not themselves
DSL attributes.

Source-only ordered drawable sets are public nui1 declarations.
`dsl/geometrySetSelection.ts` builds membership from canonical declaration and
namespace identities, preserving author order and detecting cycles before
materialization. `dsl/geometrySetRuntimeSelection.ts` joins that plan with the
same Module export, source-owner, runtime containment and generated-occurrence
facts used by the compiler and evaluator. A set does not create a namespace,
drawable or container. Template membership and evaluated drawable occurrence
membership are separate queries; neither owns visibility or output filtering.
Attribute application uses this selection through
`dsl/geometrySetApplyPlan.ts` and `dsl/geometrySetEffectiveAttributes.ts`.
The effective projection orders direct and apply contributions by
definition/caller instance and authored position. It keeps direct source
attributes intact; both evaluator implementations consume the same resolved
Style contribution order, and Canvas/formal output consume the winning Layer
identity and its own document/instance path independently of visibility. One
selection per Group and exact context is reused across applications. Placement
and editor consumers use these canonical queries rather than interpreting the
authored selection again.
The placement compiler distinguishes a source-only set target from a Module
instance target. The independent origin is resolved
as a point, not as a member of the selected set. Output dependency roots use
the template query; SVG, PDF and Output Preview use the exact concrete
occurrence query and the shared Layer/visibility policy. A generated control
container has no drawable row; the evaluator attaches its actual template owner
to a failed invocation. Output uses the reached conditional trace and the forward
occurrence identity constructor shared with generated Canvas selection, retaining
executed failures while excluding non-executed branches without interpreting runtime IDs. Source-facing
placement products are selected by stable statement ID
(`dsl/dslSourceOutputProducts.ts`), not by array position. Model regeneration
cannot invent erased set declarations: Source edits preserve their selection.
Output and Canvas use the same source-derived selections, rather than lexical
names encoded in runtime parents.


### Typed scalar expressions

Primary:

- `packages/nui-language/src/scalars/`

The scalar subsystem owns the typed expression AST, type checking, binding
identity/versioning, dependencies, and runtime-ready expression products.

Runtime-ready expressions are lowered through the common evaluation payload.
Typed scalar semantics are not reconstructed from source text in runtime hosts.

### Immutable geometry values

Language Core also owns compiled immutable geometry-value programs used by Module
and expression semantics.

These values have source declaration identity and dependency order but are not
ordinary drawable `ElementId` entries. Runtime occurrences use their own
occurrence identity. A drawable declaration materializes a value into a distinct
drawable identity through the normal evaluation boundary.

Source Reveal of an immutable geometry value uses the exact compiled
occurrence and the current evaluation's value publication. Its point or path
is projected through the existing Canvas extent and path presentation only;
the temporary overlay does not materialize a drawable, participate in hit
testing, change Layer state, or enter output planning.

The same temporary Canvas presentation can show an exact drawable Reveal target
hidden only by a Canvas Layer gate. Its candidate roster comes from the normal
authored or generated-occurrence resolution; the actual and request-local
unmasked projections compare the same accepted evaluation without changing
Layer settings or selection eligibility. Mixed targets retain ordinary visible
selection and add only the proved hidden pieces to the temporary presentation.
The presentation never grants selection, Pick, edit or output authority.

The `extract` declaration is a source-only virtual namespace. Its named members
use the existing materialized-path owner and compiler-resolved immutable
`extractInterval` program nodes. The TypeScript reference and Rust production
evaluators share that payload and its part-owned failures. Source tools use
the head/member source identities; Canvas editing helpers follow those resolved
captured-prefix targets and remain outside normal drawables and output plans.

## Module semantics and materialization

Representative owners:

- `packages/nui-language/src/dsl/moduleSemantic*`
- `packages/nui-language/src/dsl/moduleMaterialization*`
- `packages/nui-language/src/dsl/moduleRuntimeContext.ts`
- `packages/nui-language/src/scalars/moduleScalarRuntime.ts`

The Module subsystem owns same-document and imported Module semantic analysis,
materialization, source ownership, runtime occurrence identity, and Module-local
scalar/geometry context.

Module calls evaluate arguments in the caller document while defaults, body
declarations, helpers, nested calls, and other definition-owned semantics resolve
against the defining document.

Materialized Module children are runtime products. They are not flattened back
into authored source representation.

Multi-document Module behavior composes the shared import graph, public API,
lexical resolver, and Module semantic analyzer rather than creating a second
Module parser or runtime.

## Multi-document architecture

Primary:

- `packages/nui-language/src/document/multiDocumentImportGraph.ts`
- `packages/nui-language/src/document/multiDocumentPublicApi.ts`
- `packages/nui-language/src/document/multiDocumentModuleSemantics.ts`
- `packages/nui-language/src/document/multiDocumentLanguageQueries.ts`
- `packages/nui-language/src/document/multiDocumentLintDiagnostics.ts`
- `vscode-extension/src/multiDocumentHost.ts`
- `vscode-extension/src/moduleMultiDocumentHost.ts`

### Import graph

`multiDocumentImportGraph.ts` is the host-neutral owner of saved dependency graph
construction.

Hosts provide canonical document identity, saved source snapshots, and loading
lifecycle. Path resolution, filesystem access, file watching, and UI state stay
outside Language Core.

Root documents use their current source snapshot. Imported dependency graph nodes
use saved-source snapshots. Graph construction owns import edges, cycle/error
reporting, artifact reuse, reverse dependency tracking, and root invalidation
coordination. Coordinated builds abandon remaining traversal, cache writes, and
installation when their request or host owner is superseded. A caller that
joins a pending root only consumes the graph for its own captured request.
Standalone graph construction has no active-root lifecycle.

### Canvas Layer visibility

Canvas projects authored visibility defaults and document-qualified Layer
memberships from the current compiler/graph and evaluated scalar values. The
native Canvas panel remembers only temporary view overrides for its own
lifetime, separate from Source, graph evaluation, and output. The current
Canvas view projection combines both for rendering and selection. The native
panel reconciles persisted overrides against the authored Layer defaults of an
accepted current draw. A recreated renderer receives and applies its view only
after that draw is proved current. Toggle requests are view-only per-row changes
and affect display only when acknowledged for that same frame.

### Public API and document-qualified identity

`multiDocumentPublicApi.ts` owns exported declaration catalogs and public/private
visibility across imported documents.

Cross-document semantics preserve the defining document identity. Re-exporting a
declaration does not create a new semantic identity.

`multiDocumentRecordSemantics.ts` contributes record definitions through that
same catalog and binds their nominal types after saved dependency catalogs are
resolved. It reuses the shared record analyzer and lexical namespace; cached
file-local artifacts remain separate from graph-bound semantic results.

Import aliases participate in the ordinary lexical namespace. Imported member
lookup extends the existing resolver through a narrow external namespace
boundary.

### Cross-document language queries

`multiDocumentLanguageQueries.ts` owns graph-backed Definition, References, and
Rename semantics across documents.

These operations use document-qualified semantic identity and exact source proof.
Workspace text search is not a semantic resolver.

Rename planning remains all-or-nothing across the participating documents: each
document owner must prove its edit set against the expected source before the
host creates a workspace edit.

### VS Code multi-document adapter

`vscode-extension/src/multiDocumentHost.ts` owns the production VS Code adapter:

- file-backed document identity;
- saved dependency reads;
- saved-source fingerprinting;
- active root graph lifecycle;
- watcher-driven invalidation;
- current open-document semantic projections for language queries;
- host-side projection into native language features.

`moduleMultiDocumentHost.ts` adds Module-family semantics and runtime projection
on top of that shared graph. It does not own a second graph, cache, resolver,
workspace search, or rename planner.

Webviews receive narrow JSON-safe graph/runtime projections when they need
cross-document runtime presentation. They do not read the filesystem or rebuild
the import graph. Graph-backed Canvas diagnostics use the matching completed
Rust request and the Host's current root compiler snapshot for native source
ranges. The diagnostic sidecar tracks graph changes independently of root
document versions.

## Evaluation architecture

### Production evaluation context

Primary:

- `src/geometry/productionEvaluationContext.ts`
- `src/geometry/rustEvaluationRunner.ts`
- `src/geometry/evaluationTypes.ts`

The production evaluation context lowers the compiled document into runtime
metadata and evaluator options.

It is the shared bridge from compile-time identities, scalar programs,
dependencies, source ownership, Module runtime facts, Drawing Profile state, and
other compiler products into runtime evaluation.

The Rust request boundary is JSON-safe and host-neutral.

### TypeScript reference evaluation

Primary:

- `src/geometry/evaluate.ts`
- `src/geometry/evaluationEngine.ts`
- `src/geometry/evaluationEngineRouting.ts`
- `src/geometry/useEvaluationEngine.ts`
- `src/geometry/rustEvaluationEligibility.ts`

The TypeScript evaluator remains the reference/parity/test implementation.

The typed dependency graph supplies dependency-first runtime order and cycle
facts. Declarative transformation recipes retain authored local order within
their owner while depending on the shared graph for prerequisites.

`evaluationEngine.ts` owns shared evaluator orchestration and parity integration.
`evaluationEngineRouting.ts` shares engine selection, Rust eligibility, comparison,
and fallback policy between live Canvas and transient evaluation requests.
`useEvaluationEngine.ts` owns application-side request/revision/stale-result
lifecycle for local Webview evaluation.

The evaluator produces runtime geometry, activity/error state, immutable value
results, anonymous transformation-prefix results, source-related runtime metadata, and
other shared `EvaluationResult` products consumed by presentation and commands.

Scalar geometry builtin operands can suspend on a selected lazy mapped
occurrence. The TypeScript expression generator and Rust expression work stack
retain the reached branch and evaluated index. Read-only lookup returns an
internal materialization demand with the compiler-lowered occurrence, program
and binder source; the existing mutable evaluation owner services it through
the geometry-value materializer using the canonical schedule's prepared
prerequisites and current frame. Only that occurrence is generated, successful
values use the canonical occurrence cache, and failed demands are bounded.
Compiler-projected control owner IDs refresh frame-local template slots at the
existing statement-for iteration boundary; root values retain their cache.
The carry owner advances the existing captured-generation identity across
re-entry, while copying a captured snapshot preserves its identity.
Resumption does not sweep the collection or replay the selected index.

### Rust production evaluation

Primary:

- `rust-evaluator/src/evaluation/`
- `rust-evaluator/src/bin/evaluation_stdio.rs`
- `src/node/rustEvaluationProcess.ts`

`rust-evaluator` is the production CAD evaluator.

Rust receives the resolved runtime payload prepared by TypeScript/Language Core.
It does not parse `.nui` source or repeat source-name resolution.

The ordinary Rust API remains the host-neutral document evaluation entry. The
stdio binary exposes the persistent process protocol used by production Node
hosts.

A private development-only WASM construction boundary in
`rust-evaluator/src/evaluation/direct_geometry.rs` shares the Rust geometry
kernels with native evaluation. It accepts resolved numeric construction
inputs and returns measured geometry synchronously without a document or host
process. It is not a production TypeScript execution entry point.

The private workspace package `packages/sdk` provides the development-only
`@nuinuicad/sdk` authored construction API. The explicit
`@nuinuicad/sdk/development` entry initializes a real WASM module in the test
host; author calls are then synchronous and pass numeric inputs to Rust.
The package owns immutable JS value representations and request/response
marshalling, not geometry arithmetic, source execution, scheduling or output.
SDK `transform` and `mirrorMove` use the Rust line transform owner for
Points and certified ordinary Segments, Arcs, Beziers, Polylines and JoinedPaths. Path results carry fresh
ordinary certificates. Rust preserves the signed sweep of an Arc and
negates it for orientation-reversing transforms. Beziers retain traversal
order and use the transformed cubic controls and native 32-step length per
cubic. Their certificates preserve the native endpoint handles for later edits.
Polylines retain segment order, duplicate vertices and closed state; native
transformation remeasures forward traversal and retains valid zero segments.
A certified scaled implicit closed seam preserves the actual native segment
roster without widening the raw constructor admission boundary. Ordinary joined
transforms preserve actual mixed primitive order and seams and use the legacy
forward remeasurement. Live retained offsets and offset-derived joins use
the same segmented transform. The existing exact receipt binds the native
source reference and transform to the resulting path and forward measurement.
The native construction boundary can retain actual constructed offset paths
in a bounded, immutable instance-local store. Its private reference carrier is
disjoint from the strictly validated raw geometry carrier; it cannot assert
ancestry for caller-provided geometry. The SDK owns reference lifetime through
actual live Path objects (including module roots and retained part results),
reclaims observed unreachable objects, and disposes the store at terminal
Worker boundaries. An ordinary admitted offset keeps its existing raw
representation when optional retention is full. Native references never form
part of authored values, source receipts, Canvas observations or host messages.
Public length and primitive observations still follow the native result and
the existing deterministic Canvas geometry validator.
Its standalone Node test compares synthetic authoring results with the
existing native document evaluator through a separate test oracle.

The private development package `packages/pattern-runtime` prepares the
explicitly selected TypeScript entry from host-owned, sealed source and
approved installed dependency snapshots. The host owns authorization,
source/revision identity, deadlines, cancellation and acceptance of only the
current result. A separate browser transport runs the bundled author modules
and the real SDK/WASM inside an opaque-origin sandboxed frame's dedicated
Worker, with a restrictive CSP and a data-only result channel. The development transport retains an initialized session only for a
compiler-certified reusable author snapshot, exact current authority, bundle
and WASM bytes. The conservative eligibility check accepts ordinary TS
syntax with proven immutable captures, local computations, SDK calls and
direct part calls; unknown effects or observable reference identity select
fresh isolation. The SDK records part occurrence identity, actual input
values/producer receipts and branch children in a transaction; only successful
current graph results survive. Definition/module changes retire the session
at this milestone. An explicit development source-identity preparation uses
the TypeScript checker over the same sealed local project and actual SDK
overloads to index source spans and definitions. It runs fresh, recording
actual SDK call/part occurrences in the part transaction, separate from
cache eligibility. The normal JSON result serialization associates the
actual emitted SDK object with its output path; it does not rediscover
geometry from coordinates or read author getters again. The host accepts
the sidecar only for the admitted current execution and resolves selection
against the matching source table. For traced Canvas previews the same
serialization records actual returned Part objects, their invocation frames
and emitted containment separately from geometry construction provenance.
For TypeScript Canvas only, the source-site compiler recognizes typed
SDK Pick markers and traces dependencies through local const declarations
and explicit drawing members. It omits the affected constructions from
the temporary Worker bundle. Independent constructions still execute
from the current source. A suspended operand can acquire edit evidence
from a binding observed at its use site. A released construction needs
the usual actual consumption evidence. The Source editor decorates the
compiler's ranges. Neither decoration state nor a prior drawing can
authorize a marker edit. Ordinary SDK execution rejects unassigned values.

For a Pick in complete TypeScript source, the compiler checks the edit
against the proposed Canvas program. The webview runs that program once
in a fresh isolated Worker using the panel's packaged geometry bytes.
The webview holds the verified result and its private presentation and
inspection data for that request only. After the exact next editor change
and successful native write, the Host can admit this same result through
the ordinary current-source check. A different change or missing result
requires a new preview. Recovered blank arguments keep their separate
draft and rebuild path.

An aggregate transform has one invocation with distinct geometry members.
Aliases and path projections resolve through those members during serialization.
Derived Parts retain the original construction frames and each transform
producer, including its actual enclosing frames. They add no callback frames.
Group membership continues to use actual returned objects and structural
containment, including when only some transformed members are drawn.
The private Browser Worker channel pins the actual returned-Part/body manifest
against the exact admitted bundle, WASM, export, input and original reply. Generic transports cannot
mint membership authority. The session independently verifies nearest structural
parents, same-object aliases, current source and complete ordered Canvas geometry.
Canonical body membership excludes synthetic
path projections and remains independent of Host visibility. The drawing root
anchors containment without becoming a selectable Part.
Source edits are minimal, type-checked
patch plans; ambiguous arguments, stale revisions and unmodeled dependency
types do not acquire edit authority. Reuse of source receipts across cached
evaluations is not established in this milestone. Geometry operations
themselves have no host messages. The SDK retains native path-offset trimming
warnings separately from geometry and source authority. Fresh Canvas execution
collects warnings from actual calls, including nonreturned values, in a bounded
current-result sidecar; the display does not turn these into fatal errors.
Transient drag frames do not claim a fresh warning census; the authoritative
normal evaluation refreshes it. It is not an arbitrary Node
execution sandbox. CLI and MCP do not have a TypeScript execution entry.

The internal selective Canvas option in `packages/pattern-runtime` certifies
a local immutable subset with the same checked source program. Its compiler
emits lexical memo closures around original SDK calls. The SDK restores
the owning Part invocation and source frames on each first read. Explicit
public fields and private drawing roots are demanded separately. Only the
selected drawing is projected for ordinary Canvas geometry serialization.
The private Worker reply carries generation-local reads, branch decisions,
producer occurrences, consumed geometry and native dispatch counts. The
session checks this evidence against the current request and compiler sites.
The selective private receipt uses a versioned, canonical bounded DAG wire
encoding of repeated immutable evidence. The private transport validates
shape, indices, canonical order, uniqueness, reachability and expansion
cost before materializing shared frozen rows; existing semantic receipt
validation still owns producer/operand/frame and native-work correctness.
Wire budget is separate from logical traversal cost. The accepted result
is bound to the exact publication, immutable evidence and remaining reply.
Optional bounded Source observations use the same original Program and
already-resolved cells; validated local public member/producer paths and
inspection roles are separate from ordinary Source authority. Display paths
have one canonical output roster, with binding associations reconstructed
from exact occurrences rather than duplicate output rows. The private
read-only navigation and complete Pick proposal proof do not activate the
normal VS Code Source or Canvas editing route. Static potential invocation
uniqueness, not the number of demanded executions, gates those proposals.
Unsupported selective requests fail closed. Named Style applications use
the same verified drawing-occurrence and canonical presentation resolver as
ordinary previews; a private field-only demand does not force an undrawn
Part's Style target or properties. The session publishes a separate current
drawing-style projection, not ordinary returned-Part or Source authority.
For a strictly literal-only Style revision, a compiler equivalence
certificate binds the unchanged reachable geometry program and exact
current artifact. The private session may reuse one previously verified
geometry snapshot, remap current occurrence identity, and publish only the
new presentation without native construction. Other changes and loss of
authority require fresh evaluation or rejection. This exception provides
neither a retained Worker nor general cross-generation dependency reuse,
ordinary source-edit receipts or additional Host command.

The internal TypeScript formal-output preparation boundary is distinct
from Canvas discovery and permits no formal export yet. A trusted host
designation selects an existing input-free explicit Part root; the
compiler checks the original saved local graph and maps that one root
through a compiler-owned private adapter to the same isolated, selective
native drawing evaluator. The designation and original saved identity
remain separate from the adapter execution identity. A private host
preparation seal binds the complete canonical own-data handoff, including
the bundle, selective proof, entry and both identities. The browser owns
the received bytes before hashing and requires the independently issued
current seal before dispatch and throughout execution. Static errors in
the applicable graph, unsaved or changed dependencies, expired trust,
permission or selection, stale execution and cancellation reject
completion. Only the current required drawing can succeed, regardless
of independent unexecuted dynamic failures. The physical plan and
author-facing formal declaration syntax are not defined by this
boundary; no author edit, outputCore plan or export grant is produced.

The #3542 VS Code Canvas surface uses the existing registered `openCanvas`
command for an explicitly selected named SDK `canvas({ draw })` declaration.
Discovery is compiler-only, and the declaration is a lazy opaque identity;
only the selected callback is run in a fresh isolated Worker. The extension
owns the trusted local source snapshot (current buffers and confined literal
relative imports), distinct generation and final publication admission.
An edit invalidates the pending/displayed result before a new execution, and
completed Worker data is not painted until the Host rechecks actual current
source and authority. The TS-only webview uses a sandboxed opaque srcdoc with
the trusted parent nonce and restrictive Worker policy, separate from the
legacy .nui CSP; no privileged Node/Webview execution fallback. The packaged
compiler, SDK source, pinned bundler, TypeScript libs and geometry WASM are
extension-owned, not resolved from the user's project. The renderer consumes
actual SDK identity-tagged emitted coordinates/cubic controls recorded in the
same serialization. Effective Style visibility filters normal rendering and
interaction without changing structural body membership; exact hidden emitted
geometry can use the shared immutable temporary Reveal overlay without gaining
selection or edit authority. A calculation-only direct immutable geometry
binding (or independently verified same-frame immutable alias) can use that
overlay only when the actual SDK constructor and binding each ran once, the
producer's independent native-shape custody and result inspection agree with
the genuine non-emitted bound value, and the current private Worker
publication is accepted. The optional bounded geometry receipt is not an
ordinary SourceOutput, Part membership, Canvas hit region or drawing output;
ambiguous and unsupported scopes remain unavailable, and no geometry is
recomputed to obtain it. It shares the Canvas painter, viewport and hit-testing
without synthesizing a legacy document or enabling legacy edit commands.
 Layer declaration
identity and assignments are independent presentation evidence attached to
the same authenticated body roster, using the existing shared contribution
ordering and effective Layer semantics. The private receipt records actual
declarations, applications and independently observed published handles; a
concrete Layer is not its name. Formal name/identity selection consumes that
membership, with initial all-shown Canvas view baselines and the shared
view-only row/group projection. Registered panel integration and output
encoding are distinct owners.

Unapproved external imports are refused by this initial UI; output, writes
and other execution entries are not enabled. The actual isolated automated
VS Code Extension Host test verifies command, rendering, cancellation,
current-source publication, diagnostics and normal legacy route.

For #3543, the registered Reveal and Canvas F12 commands use the accepted
preview's actual displayed path/occurrence receipts and the sealed source
table. The navigation index is built only on invocation, and groups are
resolved by actual part frame identity rather than names or coordinates.
The host rechecks the source snapshot, generation, selected source range and
panel before admitting a navigation result; a result can name a compiler site
but cannot choose its own file/range. Ordinary TypeScript definition providers
and the legacy .nui route remain separate. No source mutation is involved.

For the #3545 numeric-drag development runtime, a separate compiler-certified
transient Canvas artifact intersects the normal typed argument table with a
static, unique original part call-site chain. The cold traversal must consume
each writable point, offset coordinate, polar angle/distance, or certified
Bézier handle angle/length literal exactly once. It must emit the actual
returned SDK Point or Bézier object at the selected output path. Equal
coordinates cannot establish identity. Direct polar targets also
require the actual consumed origin and signed angle/distance of the selected
ordinary construction. The transient run checks those values at the same SDK
invocation; the fresh proposal checks origin and fixed operands again. A
non-writable operand is not replaced or independently evaluated. Zero fixed
radius admits a literal Step but no angular drag. The VS Code message bridge
preserves the sign of zero for these specific polar and Bézier receipts and numeric values.
Bézier targets identify the exact start, end or indexed incoming/outgoing
control and the real consumed anchor and signed length. The selected curve
and its control topology are rechecked in the transient and fresh ordinary
results, including the other control sharing an intermediate angle. The
remaining fixed operands and unrelated controls retain their values. Global
handle discovery indexes the accepted output, inspection and geometry ledgers
and shares one static proof and per-file hash; it is not a per-pointer check.
Subsequent runs use the same
isolated Worker and skip cache hits along the target's ancestor chain, then
use ordinary producer/input keys for dependent parts. Source-recording
receipts are never cached, replayed, or emitted by the transient artifact.
Only bounded actual geometry, part traces and the polar consumed-value receipt cross the transient channel;
unknown topology, duplicate/missing literal visits, a failed reuse proof,
or revoked authority retire it rather than falling back to full evaluation.
The authoritative ordinary Canvas remains fresh. The Host admits a pointer
gesture only from the current normal preview, verifies a cold baseline
against its actual visible geometry and retains one transient Worker. The
motion scheduler keeps at most one in-flight run and the newest queued
values, with no source edits or author recompilation during motion. Cartesian
and free polar motions share the existing Shift/grid projection; mixed polar
constraints use the shared signed-ray or circle projection and visual guide.
Bézier motion uses the shared legacy baseline-relative signed handle projection
and marker presentation; Shift locks the actual authored angle, including
negative lengths and a zero-length start. Pointer admission requires a writable
length; independently writable angle-only operands remain available for Step.
Release prepares one ordinary proposal from the certified finite literal
spans. The normal proposal must emit identical geometry and the edit-mapped
selected occurrence; only then does the Host perform a single native
workspace transaction. An exact verified source-change receipt retains the
final frame during publication without ordinary navigation authority.
Cancellation, source revision change, ambiguity or rejected verification
retire the gesture and do not edit the source. Formula/reference arguments
are not replaced with literals. Keyboard Step routing remains a separate
integration of the same source-edit proof.

VS Code and Headless MCP each own their process lifecycle but reuse the same
Node client/protocol implementation and Rust evaluator.

For Source edits that preserve geometry, the native process authenticates
the request, payload and optional schedule journal together. Drawable/const
and point conversions use the compiler publication census in
`src/geometry/runtimePublicationCensus.ts`. For dynamic calculation-only
Modules, `nativeModuleDemandCensus.ts` checks the scheduler's committed
selector and branch decisions against the existing Module demand projection
and frame ledger. Range enumeration establishes occurrence identities.
The demand projection determines which occurrences require geometry.
Each conversion still owns its arithmetic and transition checks.

### Runtime source ownership

Runtime-to-source operations use compiler/reconciler-owned source identity and
structured runtime provenance.

Commands such as Snapshot, Canvas edits, and navigation do
not recover source ownership by parsing runtime IDs or searching source text.

## Output architecture

Primary:

- `src/output/outputCore.ts`
- `rust-evaluator/src/output/payload.rs`
- `rust-evaluator/src/output/svg.rs`
- `rust-evaluator/src/output/pdf.rs`
- `vscode-extension/src/outputPreviewFeature.ts`
- `src/vscode/OutputPreviewApp.tsx`

Language Core parses and resolves `layout`, `print`, and `svg` declarations.
The compiled document stores their source models and resolved references, not
active preview UI state.

`outputCore.ts` owns host-neutral output planning:

- selected Drawing Profile application;
- output/layout resolution;
- ordered placements;
- physical-unit page and SVG geometry;
- page tiling and overlap metadata;
- drawable filtering;
- deterministic bounds and presentation data.

Rust owns final SVG/PDF payload validation and encoding. The Rust encoder does
not parse source or resolve source names.

For sewing JSON, Language Core binds assemblies, panel declarations and
Module instances. The Source command in
`vscode-extension/src/sewingExport.ts` selects an assembly and verifies
the current saved root and dependency graph before the save dialog and
before publishing a file. The single-file development CLI uses the same
planner. Both paths use the production Rust evaluator.
The read-only Source panel in `sewingLengthPanel.ts` uses the current
root revision and saved dependency publication. Closing it releases its
listeners and pending timer. Results and declaration navigation belong
to a single document, assembly and update generation. With an incomplete
sewing binding only the current drawing projection and inspection rows are
available. The export planner still requires a complete assembly.
`src/output/sewingMeasurements.ts` owns direction, finished length, marks,
tolerance and easing for both inspection and export. Inspection can retain
known totals and per-row diagnostics without guessing invalid intervals.
`sewingInserts.ts` resolves attachment ranges and root direction for
both owners. `sewingTraces.ts` maps those results back to source sections
through the panel's inverse reflections. Only the selected row travels
to Canvas. The extension checks the live document and dependency snapshot
against the acknowledged drawing frame. The webview gates the read-only
SVG on that same frame and projects it through the current viewport.
Selection and layer overrides remain independent. Only the list's explicit
zoom action fits the viewport.
`src/output/sewingJson.ts` joins results by declaration and instance
identity, builds oriented outlines, resolves rim and internal darts, seams
and chambers, checks directional ease between explicit matches and
produces sewing JSON 0.3 (`newton-style3d-2`) with the original paths.
Artwork shares output
member selection, effective layers, drawing order and style resolution with formal output. The host supplies
the PNG rasterizer only when the selected assembly needs it. Blender owns
meshing, placement, temporary sewing lengths, relaxation and pressure simulation.

`geometry/textLayout.ts` owns logical label baselines, selection and fitting
bounds. The native output font owner resolves a licensed installed fixed-cell
face and shapes labels into a presentation-only text/cluster receipt
independent of the evaluator's geometry. The VS Code host attaches that
receipt to native evaluation results; Canvas and Output Preview use the exact
local face and resolved cluster advances. When a proven Bezier drag changes
only a decimal run, the native independent-cell certificate permits local
projection while retaining the existing nonnumeric clusters and anchor. An
unproved projection is explicitly unavailable. A current Canvas draw awaits
its visible supported label face or an explicit load failure before settling
update feedback. Missing or unprovable fonts,
ambiguous regular-family identities, and clusters do not grant label
presentation or affected output. SVG encodes
editable text with the explicit family and no font bytes. PDF verifies the
same face identity and advances before embedding a used-glyph subset with
CID-to-glyph and source Unicode mapping. Output planning preserves the authored
anchor, baseline, rotation and page geometry, applying the existing local
label protection padding to the verified cell width.

Output Preview presents a physical output plan. For a standalone document, the
Webview builds the plan from its compiled Source mirror. For a document with
imports, the existing graph publication supplies the current root's source
projection to the Webview. The Extension Host builds the plan with that
graph's compiled root and prepared Rust evaluation input. The Extension Host
also owns session lifecycle, save dialogs, target file writing, source
interaction, and stale-session checks.

Output Preview reuses the shared Rust process and canonical document/evaluation
boundaries rather than introducing a separate export evaluator. The formal plan
does not grant export permission: the Host also requires a clean native document
and a current full authored Source result (including the root's examples) with
no compiler or evaluation errors. The Host coalesces that validity check by
document and authoring authority, and revalidates it and the formal graph before
opening the dialog and before writing. The toolbar request belongs to the
visible panel that sent it; native focus chooses a target for the Palette only.

## VS Code production host

Primary:

- `vscode-extension/src/extensionEntry.ts`
- `vscode-extension/src/extension.ts`
- `src/vscode/main.tsx`
- `src/vscode/webviewSurfaceRouter.tsx`
- `src/vscode/vscodeWebviewSession.ts`

### Source authority and Webview mirrors

VS Code `TextDocument` is the production source authority for supported file-backed
`.nui` documents.

Webview document state is a disposable mirror hydrated from the authoritative
TextDocument. It is never treated as the host-side saved/source authority.

Source edits from Webviews cross the host boundary as guarded source patches and
become native TextDocument edits. The normal TextDocument change echo then
rehydrates the Webview mirror.

### Webview surfaces

The production Webview surfaces are:

- Canvas
- Output Preview

`webviewSurfaceRouter.tsx` routes the shared Webview bundle to the correct
surface using explicit surface identity supplied by the Extension Host.

Canvas and Output Preview use the shared URI/surface session registry.

Surfaces may coexist for the same source document while remaining independent
presentation sessions.

### Canvas

Primary:

- `src/vscode/VSCodeApp.tsx`
- `src/vscode/VSCodeDrawingCanvas.tsx`
- `src/components/DrawingCanvas.tsx`
- `vscode-extension/src/canvasImageResources.ts`

Canvas presents the current evaluable runtime and owns interactive selection,
viewport, picking, and host-neutral geometry manipulation through shared Canvas
components.

The Extension Host resolves document-owned local image paths using Language Core
path semantics and publishes Webview URLs with authoritative source snapshots.
Canvas consumes these URLs through its host adapter, pinned with the presented
geometry revision; filesystem grants and URI conversion remain host-owned. Bound
image paths reuse the host runtime evaluation service on the canonical source
snapshot; Webview-supplied evaluation requests cannot authorize file access.

Editor/Canvas navigation is explicit. Cursor movement and Canvas selection are
not implicitly synchronized.

Canvas-origin source mutation crosses the canonical source-patch boundary. The
Webview does not directly replace the authoritative TextDocument.

Cross-document Canvas runtime is supplied by the Extension Host as a prepared
projection. Dependency-owned imported runtime remains presentation-only unless a
command explicitly resolves legal source ownership for a source edit.

The Module semantic graph can supply an evaluation-only compiler context for
a proven isolated root member failure. That context keeps the original
diagnostic and full semantic validity status. Canvas may use the prepared
result, while graph-backed mutation, rename, and output continue to require
full authority.
The Extension Host retains one evaluated shape per proven surviving graph
occurrence while its root Source session stays open. Ordinary local Canvas
tracks the equivalent shapes in its coherent presentation state. The renderer
receives failed occurrences' retained shapes on a separate display path.
Current evaluation remains the sole source for interaction and output geometry.

### Output Preview

Primary:

- `src/vscode/OutputPreviewApp.tsx`
- `vscode-extension/src/outputPreviewFeature.ts`
- `vscode-extension/src/outputPreviewSourceInteractionFeature.ts`

Output Preview is independent from Canvas viewport and selection state. It
renders a resolved physical output plan and delegates native save/source actions
to the Extension Host.

### Native language features

Primary:

- `vscode-extension/src/languageAnalysisSession.ts`
- `completionProvider.ts`
- `signatureHelpProvider.ts`
- `definitionProvider.ts`
- `referenceProvider.ts`
- `documentSymbolProvider.ts`
- `renameProvider.ts`
- `hoverProvider.ts`

Native VS Code language providers are thin host adapters over Language Core
queries and current-document/workspace semantic products.

One activation-owned `openDocumentAnalysisRegistry.ts` shares the
`NuiLanguageSession` and runtime diagnostic sidecar between Source and the
multi-document adapter for each exact open TextDocument object, URI and
lifetime. Matching source does not share a session across different documents.
Passive lookups never compile. Local compiler exceptions make that source
unavailable to both consumers until a genuine edit or a new lifetime.

Imported roots may use a distinct graph-backed semantic view. Saved dependency
artifacts, graph-bound compilation and graph/index retry policy remain under
the multi-document adapter; a graph-only failure does not discard a healthy
local session.

The host owns:

- TextDocument synchronization;
- raw/normalized position conversion;
- VS Code DTO projection;
- native diagnostics collections;
- WorkspaceEdit application;
- cancellation and stale-document checks;
- localization/presentation.

It does not own parallel parser, compiler, lexical, rename, or completion
semantics.

Native geometry Hover is a passive reader. The local Source registry and the
settled graph publisher prepare query views once per current compilation,
including physical ranges and semantic owners. Hover does not sync Source,
resolve saved imports, rebuild an index, or evaluate. A relevant saved-file
observation temporarily suspends settled graph Hover; a confirmed same-byte
observation restores the same view and completed values without rebuilding.

The active Canvas publishes only structured rows and Source owner proofs from a
completed current evaluation. The Extension Host checks the exact panel,
incarnation, Source generation and (for imported runtime) the Host's settled
graph and completed Rust request. Local owners match by authored statement
location, element type and materialized path, not compiler-local IDs. A
revocation removes values during a preview, source change or evaluation
restart. An admission receipt lets a surviving Webview requalify the same
rows after a visibility transition; if the first send was not admitted, it can
deliver those already-built rows under the new Source authority. Without
accepted current values Hover can show only separately
proven Source information. Navigation links are built in the Host and retain
the exact open-document and compilation proof alongside the native text check.

### Source authoring commands

Primary:

- `src/commands/sourceCreationInsertion.ts` (shared source-edit boundary)
- `vscode-extension/src/sourceValueStepCommandFeature.ts`

Source uses VS Code's built-in **Insert Snippet** and **Configure Snippets**
commands for user-managed snippets. Configure a profile `nui.json` or a
workspace `.vscode/*.code-snippets` file with VS Code's standard
**Snippets: Configure Snippets** command, then insert entries with **Insert
Snippet** from a writable `.nui` editor. Workspace snippet entries set
`"scope": "nui"`; profile `nui.json` entries are scoped by their filename.
The extension does not bundle an official snippet collection, copy snippets
into user files, run a first-use setup flow, or provide its own generic
insertion command. Previously copied legacy snippets remain user-owned and
must be updated manually to use current nui syntax.

Geometry and Extract declarations are authored directly in Source or inserted
with VS Code's built-in **Insert Snippet** command using user-managed snippets.
There is no extension-owned Create Geometry picker or template generator.
Output Preview displays and exports outputs declared in Source; when none
exist, its instructions direct the user to add a `print` or `svg` declaration
in Source. Shared source insertion rules used by semantic edits remain
unchanged.

Source value stepping similarly uses a host-neutral edit plan and one guarded
native source edit.

### Reference Pick and coordinate conversion

Primary:

- `vscode-extension/src/referencePickCommandFeature.ts`
- `src/vscode/useVSCodeReferencePickSession.ts`
- `src/commands/coordinatePointConversion.ts`
- `vscode-extension/src/coordinatePointConversionCommandFeature.ts`

These features share the same architectural shape:

- resolve a current Source/runtime target through host-neutral semantics;
- use native or Canvas interaction as presentation;
- keep request/session state explicit and document-scoped;
- apply successful source changes through the canonical source-edit boundary;
- fail closed when the source/session proof becomes stale.

The interaction surface does not become a second semantic owner.

Reference Pick separates Source target proof from Canvas candidate provenance.
Language Core projects geometry input roles from the construction parameter
registry and builtin signatures in `dslGeometryReferenceRole.ts`. Ordinary
filled operands and markers, Module inputs, and the existing whole-measurement
routes share that type classification. The role inventory is checked against
explicit admission and outstanding proof dispositions by
`dslGeometryReferenceCoverage.test.ts`; a new role cannot silently inherit
support. The [registered coverage matrix](docs/testing/reference-pick-coverage.md) records owner/state coverage and explicit proof limits. Source Pick uses the compiler-owned logical source map and exact
statement identity. Whole measurement operands use the same
signature-to-physical-slot projection for a value and a marker; this source
proof alone is not authorization for a runtime occurrence or a native edit.
Direct geometry-valued const constructions derive their exact typed Source
operand roles from the same construction registry and structured list/knot
projection as drawable constructions. This identifies the authored operand
without treating a non-drawable value as a Canvas shape. A pure construction
operand needs a separately proven immutable runtime receipt before the Host
can admit a target-bound edit. Single static pure construction operands
share the occupied construction and unassigned-draft graph pathways. Their
runtime owner is an immutable value-program occurrence instead of a drawable.
All static call paths and native value publications are enumerated from
compiler ownership; dependency traversal starts at that value, and the
occupied or released publication closure is checked against the actual
native frames. Incomplete pure declarations and dependent readers are withheld
only in the editor projection. The same typed Source slot identifies a blank
or marker; completing one of several holes preserves the withheld closure.
Structured pure array/knot operands use the same receiver and release
proof, with exact logical member ordinals. Whole-list and individual-marker
replacement share the typed Source projection, and finishing the last
individual hole verifies its indexed span within the completed list.
An immutable existing list member without a drawable is retained as an
explicit named draft entry (not a hit-test candidate) only by an exact
Host-issued per-member native proof. The current key-based multi-select UI
cannot represent repeated identical authored entries; such a draft fails
closed rather than silently collapsing them.
For a whole published geometry operand, the graph-backed candidate boundary
uses the shared document-qualified Module call-chain proof and the runtime's
canonical public binding. Each forwarding export is verified against the
same terminal drawable; static namespaces do not add runtime hops and no
fixed Module depth is assumed. The particular published stage's complete
native geometry payload must equal the current final drawn payload. Missing,
different-stage, hidden, private, or unrelated owner/instance candidates do
not become selectable by name or coordinate similarity. For a draft, Source
lookup uses the authored scopes while runtime provenance uses only the
matching compiler-projected execution and saved dependency fingerprints.
For an occupied ordinary geometry operand, the immutable old input and
initial Canvas selection have separate proof obligations. Exact authored
parameter/semantic identity, lowered native input, every compiler-owned
receiver occurrence, and the evaluated immutable value publication can
prove the old operand even though it is not a drawable candidate. Only
the exact authored seed can be omitted after that proof; other explicit
seeds retain the existing Canvas candidate validation. This shares the
occupied construction receiver roster, graph freshness, independent native
witness, and final mutation receipt rather than adding a second edit route.
For a whole static scalar measurement, a complete operand and a marker share
the canonical Source slot owner. The incomplete statement and its typed
reader closure use an execution-only graph projection. For static file-root
and Example measurements, a private whole-call compiler witness proves the
source-reader closure and retained graph independently of incomplete binding
analysis. It is not evaluated or published as a candidate. File-root formal
output remains unavailable until completion; Example-only drafts never enter
the formal projection. The same source-anchored candidate generator supplies
typed candidates and precise value-position stages. Positional anonymous
runtime stage keys compare through the compiler's concrete stage producer
identity, not their numeric position. The measurement receipt intersects the feasible tuple over every
authorized runtime occurrence, including derived point selectors, without
using the shape's name or a finite value as identity. The Host rebuilds the
candidate against the exact saved graph, verifies the real Rust lowered
immutable declaration or versioned binding, every operand's runtime identity
and stage, expected scalar result, and required retained or legitimately
released dependency publications before
applying one Source edit. Numeric parameter expressions project their
measurement calls from the same scalar AST and builtin slot roles, including
calls nested in arithmetic. The marker token is recognized by that authoring
projection only, never by the formal scalar evaluator. The typed runtime proof
selects the actual lowered numeric binding by receiver occurrence and schema
parameter key, checks every selected call's operand identities and stages, and
evaluates the full expression from those actual native values. Direct native
publication adapters currently verify coordinate x/y and the Bézier handle
angle fields against both geometry capture and final geometry. The receipt
materializes all compiled receiver numeric inputs (including dependent
unselected expressions) and uses the existing direct construction kernels
with exact retained anchor identities and stages to independently verify both
publications. Static drawless geometry-value anchors use the ordinary
anchor converter and exact compiled/native occurrence, without promoting
the value to a drawable. Agreement between the two native maps, or a selected numeric
field alone, is not sufficient proof. An incomplete
parameter uses the existing exact source and occurrence admission, compares
the retained native frames after a partial edit, and shares the canonical
required release census at completion. The legacy static root coordinate
projection and static Module/unique Example Bézier projection use the canonical
AST slot source, including their supported nested angle, distance or pathDistance
expressions. Their existing candidate-scope restrictions are independent of
the completed tuple and publication proof. Saved-graph occupied parameters
share the measurement tuple candidate and prewrite receipt path. Other
parameter publications (including transformed receivers and unproved
geometry-input sidecar remapping), broader partial candidate/occurrence admission,
collection, dynamic occurrence, and unmigrated legacy reader proofs retain
explicit admission boundaries.
The Source command starts Pick only for a uniquely proven operand. An
unproved insertion position does not open Canvas or cancel an existing
session; ordinary Canvas Copy Reference is the separate canonical reference
acquisition route. That route keeps the shared lexical and materialized
export/occurrence inventory and its own current/stale publication authority.
For generated geometry passed to a Module, the compiler
supplies a binding key and typed occurrence target. Each evaluator resolves
the target at the binding's call position and publishes the selected runtime
drawable identity. Pick joins that proof to the rendered occurrence.

For graph-backed importing roots, the Extension Host builds the Pick session
with the existing exact-current root compile and shared Rust evaluation path.
Only the resolved target, candidates, draft and source/graph provenance cross
the JSON-safe Pick boundary (`referencePickGraphSnapshot.ts`). Canvas checks
that projection against the graph actually being presented; the Source bridge
revalidates the same graph root before native edits, including after focus or
confirmation awaits. Standalone Webview compilation is not Pick semantic
authority for imported instances. An empty imported Module still uses the
graph-backed Canvas presentation even when it contributes no geometry.

`referencePickCandidateProjection.ts` creates isolated Pick artifacts using the
Language Core parser, compiler and reconciler. A single empty extract right
boundary can receive a temporary `end` after the dedicated scoped identity and
ownership proof in `referencePickExtractProjectionProof.ts`; typed dependency
closure excludes the edited extract's synthetic members and their dependents.
Other incomplete targets can use a target-bound omitted-statement artifact
only when the current operand remains proven. An unsuccessful projection does
not fall back to a targetless prefix session. These artifacts never
change saved Source or its history. The Webview evaluates them through the
production evaluation context and existing engine routing. For native authoring,
the Host proves a private recovery graph against the exact original root and
saved dependency fingerprints. The terminal-prefix recovery and temporary
Extract completion use the same receipt and private-frame transport, but
their source transforms are checked separately (exact prefix versus one
parser-owned insertion of `end`). Root-only private recovery materialization
is enabled only for this request, not ordinary Canvas publication. The
temporary source never becomes the edit target: the original range and graph
fence remain authoritative, and the Extract's private generated members and
their dependents cannot become candidates.

The Pick Source bridge accepts only an exact-current target-bound operand
replacement. It revalidates the chosen canonical candidate and Source
document/version/graph immediately before the single native edit. A valid
reference may be written while downstream evaluation has diagnostics; this
does not authorize arbitrary insertion or an incompatible candidate. The
old Browse, clipboard and explicit-edit wire variants are rejection-only,
and a matching old result cancels the outdated overlay. Ordinary Canvas
Copy Reference is independent of this edit authority and never edits Source.

### Rust process ownership

Primary:

- `src/node/rustEvaluationProcess.ts`
- `vscode-extension/src/rustEvaluationProcessOwner.ts`

The Extension Host owns one lazy Rust process owner shared by Canvas, Output
Preview, and export encoding. Native Hover consumes completed Canvas
presentations without acquiring the process.

Panels do not own the Rust process lifecycle.

Headless MCP owns a separate lazy process owner but uses the same client/protocol
implementation.

### Protocol ownership

Primary:

- `src/vscode/protocol.ts`
- feature-owned `*Protocol.ts` modules

Feature-specific message slices stay with their feature owners.
`src/vscode/protocol.ts` remains the aggregate JSON-safe authority for shared
Webview message unions, API shape, and common surface identity.

## Rendering and hit testing

Primary:

- `src/components/canvasHostAdapter.ts`
- `src/components/DrawingCanvas.tsx`
- `src/components/canvasRenderer.ts`
- `src/components/CanvasOverlay.tsx`
- `src/components/DrawingCanvasHitTest.ts`
- `src/components/canvasTheme.ts`

The shared rendering path is:

```text
host surface
  -> CanvasHostAdapter
  -> DrawingCanvas
  -> canvasRenderer + CanvasOverlay
```

`DrawingCanvas` owns host-neutral interaction/render coordination.
`canvasRenderer` owns normal drawing, including text and reflected preview
paint. Canvas and output share authored occurrence ordering in
`authoredDrawingOrder.ts`. Canvas prepares that order from the presented runtime
snapshot; ordinary hit testing reads its reverse while editor-only images,
points, selection and Pick keep their presentation and interaction roles.
`CanvasOverlay` and related helpers own interactive overlay presentation.

Drag/gesture previews are ephemeral. Canonical source changes occur only at the
explicit commit boundary. For a cross-document Canvas gesture that edits a
source-owned Bézier length while preserving its evaluated angle, the Extension
Host owns the hypothetical source/graph compilation and Rust evaluation.
A separate gesture/request receipt delivers the current drawing candidate to
the Canvas renderer; it does not replace the formal evaluation, graph, or
interaction authority. The same source and saved-graph fences govern the
single native editor transaction.

Theme values are resolved by the host presentation layer and passed through a
host-neutral Canvas theme contract.

Cross-document runtime projections may replace the presented runtime for an
importing root, but they do not replace the canonical source/document owner.

## Commands, keyboard, and parameters

Primary:

- `src/commands/`
- `vscode-extension/package.json` for native command contributions and keybindings; `vscode-extension/src/extension.ts` for native registration and routing.
- `packages/nui-language/src/parameters/parameterDefinitions.ts`

Major product operations are command-owned. UI entry points dispatch commands
rather than reimplementing business logic.

VS Code owns native keybindings and editor transactions. The shared command
registry owns operations and their guards, not a second Palette or keymap.

Parameter metadata is Language Core/application metadata and is consumed by
authoring, presentation, and Source Editor features. Mutations stay with their
commands and Source transactions.

## State boundaries

Document state:

- `src/state/cadDocumentStore.ts`

UI state:

- `src/state/cadUiStore.ts`

Canonical document state and ephemeral UI state remain separate.

Preview state, selection, viewport, command interaction state, and other
presentation-only values do not become canonical document data.

The production source authority remains the VS Code TextDocument even when a
Webview maintains mirrored application state. Canvas is a native optional
CustomTextEditorProvider for that same TextDocument; its URI/session/incarnation
registry reuses the Canvas in its existing editor group. A verified drag applies
a normal editor edit or a version-checked WorkspaceEdit to the shared document,
including when no Source tab is visible. VS Code owns save, dirty state, and
Undo/Redo. The Canvas mirrors authoritative document-change reasons, never
reissues generic history commands, and excludes selection-only changes from
native history. While a native edit is unsettled, the exact active Canvas
rejects save/history shortcuts rather than sending them to another editor.
Built-in menu/Palette/programmatic save/history commands remain VS Code-owned
and are used after settlement; pending edits still fail closed on a changed
source version. Hidden WorkspaceEdit verifies local write permissions and
configured readonly patterns before dispatch; unsupported configured glob
forms are conservatively refused. The session-only editor read-only override
is not observable through stable VS Code APIs and is outside the hidden edit
guarantee; visible Source edits still use native TextEditor enforcement.
The TypeScript Canvas uses the same native document-ownership model. Its
custom editor lease is independent of the selected preview renderer: changing
an entry replaces the renderer, not the native tab or document history. A
restored tab has no executable preview until the author explicitly selects a
current entry from Source. An explicit edit targeting another file must first
navigate to that file's own current Canvas; no pending edit is replayed across
owners. Unsettled authoring proofs reject native history shortcuts; idle
continuous point creation does not. Editable webview controls retain the
browser's native text history instead of consuming the shared Source history.
Output Preview retains its separate WebviewPanel lifecycle.

## Headless MCP

Primary:

- `mcp-server/src/server.ts`
- `mcp-server/src/documentSnapshot.ts`
- `mcp-server/src/documentEvaluation.ts`
- `src/node/rustEvaluationProcess.ts`

The repository-owned MCP server is a Node stdio server.

Document inspection/language operations read file-backed `.nui` source through a
fresh snapshot boundary and reuse Language Core semantic products.

Document evaluation lowers an exact compiled snapshot through the same
production evaluation context and Rust runner used by the production
architecture.

The MCP surface returns compact JSON-safe DTOs rather than exposing internal
`EvaluationResult` or compiler objects directly.

Headless MCP does not own VS Code document mutation, Canvas state, or a second
parser/evaluator.

## VS Code attached observation bridge

Primary:

- `vscode-extension/src/vscodeObservationFeature.ts`
- `vscode-extension/src/vscodeObservationState.ts`
- `vscode-extension/src/mcpObservationBridge.ts`
- `src/node/vscodeObservationBridge.ts`
- `mcp-server/src/vscodeObserve.ts`

The attached observation bridge is an optional read-only developer boundary for
observing current VS Code state from MCP tooling.

The Extension Host owns current observation state. The Node bridge owns local
discovery/transport. The MCP tool projects the result into a JSON-safe read-only
surface.

The bridge does not introduce command execution, source mutation, pointer/
keyboard automation, or a second Canvas/evaluation state model.

## VS Code Outline

The standard Outline uses the native DocumentSymbolProvider registered in
`vscode-extension/src/extension.ts` and implemented by
`vscode-extension/src/documentSymbolProvider.ts`. The provider projects
Language Core document symbols for the exact current source, including
hierarchy and navigation ranges.

## Tests and parity

Representative:

- colocated TypeScript tests;
- `test/evaluationParitySupport.ts`;
- `test/fixtures/evaluation/`;
- Rust tests under `rust-evaluator/src/evaluation/`.

Evaluation parity uses the same production lowering boundary before invoking the
Rust evaluator. Test infrastructure should not invent an alternate evaluator
input contract.

Subsystem tests stay near their semantic owner where practical. Cross-cutting
tests cover contracts that span compiler/runtime/host boundaries.

## Performance foundation

Primary:

- `src/performance/`
- `scripts/performance/`
- `performance/fixtures/`

The performance subsystem owns benchmark protocol, result schema, statistics,
instrumentation, capture orchestration, comparison logic, and fixed workloads.

Benchmark state remains separate from canonical application or evaluator state.
Production instrumentation should remain passive outside benchmark capture.

## Core architecture invariants

- `.nui` source text is canonical.
- VS Code `TextDocument` is the production source authority.
- Current source and last-good compiled document have separate lifecycles.
- Source, compile, evaluation, and request revisions are distinct identities.
- Stable statement, declaration, binding, and document-qualified identities are preserved across boundaries.
- Source-writing model operations return through the canonical source-patch boundary.
- Language Core is host-neutral.
- Production evaluation uses the shared Rust evaluator.
- TypeScript evaluation is reference/parity/test.
- Rust consumes resolved runtime payloads and does not repeat source parsing or source-name resolution.
- Multi-document semantics use one graph-backed document-qualified model.
- Webviews are presentation/runtime mirrors, not filesystem/source authorities.
- Host-specific UI and filesystem APIs remain behind adapters.
- Existing semantic owners are reused; do not create parallel parsers, resolvers, runtimes, or state models for one feature or host.

## Maintenance

Update this document in the same Task when current architecture materially changes,
including when:

- subsystem responsibility moves;
- a major subsystem is added or removed;
- a primary entry point changes;
- canonical document or data flow changes;
- evaluation or rendering boundaries change;
- a new architecture-level boundary is introduced;
- an owner listed here is replaced or removed.

Do not update this document for ordinary implementation detail changes that stay
within the same ownership boundary.

Keep this document as a navigation index. Prefer a small set of primary owners
and boundary descriptions over exhaustive file lists or step-by-step feature
behavior.

Do not record:

- issue history;
- migration history that no longer describes current architecture;
- proposed/future architecture as if it were current;
- incidental command labels or UI copy;
- detailed validation sequences that belong in implementation/tests;
- temporary compatibility notes whose only value is historical.

When a section grows into a feature specification, move that detail to the
appropriate implementation/specification owner and leave only the architecture
boundary and primary entry points here.

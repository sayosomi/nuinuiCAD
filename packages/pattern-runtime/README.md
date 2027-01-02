# TypeScript execution and selected Canvas previews

This private workspace package provides the #3539 execution foundation and the #3542 explicitly selected VS Code Canvas preview. It does not enable ordinary TypeScript execution, CLI, MCP or file/output commands.

- The trusted host obtains current source snapshots, selects the source file
  and named callable export, and holds execution authorization for the exact
  project, revision, source fingerprint, entry and approved dependency
  identities. `inspectPatternIdentity` only examines snapshot data; it never
  evaluates author code. Inspection/compilation is not execution permission.
- `inspectInstalledDependency` reads host-selected files from a project-local
  installed package whose version matches the lock. It checks realpath
  confinement and returns a content fingerprint. Approval must come from
  the host's actual trust/approval record, not a value supplied by author code
  or blindly refreshed from a changed snapshot. A missing/changed/unapproved
  dependency fails closed. No install, network lookup or user project script is run.
- `preparePattern` verifies the snapshot against that authority and uses
  esbuild to bundle TS/ESM. The current supported subset is explicit relative
  project/approved package module paths (.ts/.mts/.js/.mjs) and approved package
  entry specifiers, including literal dynamic imports. The host provides
  exact dependency file snapshots; there is no ambient resolver fallback.
  Unsupported CommonJS forms, computed imports and bundler warnings fail
  rather than silently changing behavior.
- `PatternSession` checks the host's **current** authority before launching
  and before accepting or reading a result, owns its request sequence and
  cancellation, and exposes a transport boundary. The trusted host calls
  `authorityChanged()` on changes to revoke invalidated work immediately; the
  read and publish checks are independent backstops. Restoring trust never
  resumes an invalidated operation. The browser transport uses a sandboxed opaque-origin frame and classic
  dedicated Worker, after permission, to execute the ES module bundle and
  real WASM together. A certified unchanged bundle can reuse that session;
  all other author code gets fresh isolation.
  The SDK initializes before the selected author module is evaluated.
  The private message relay transports only one bounded JSON result or
  diagnostic, not filesystem/command requests. No SDK operation crosses it.
- The browser adapter uses an opaque origin, restrictive CSP and browser
  isolation, not a Node Worker or an in-process VM as a security boundary.
  Termination disposes the isolated frame/Worker, and the host ignores stale
  results. This milestone does not promise per-Worker hard memory quotas or
  isolation on other engines or host surfaces. VS Code/headless adapters must
  independently establish equivalent restrictions before enabling execution.
  If the isolation transport is unavailable it fails; there is no permissive
  fallback. This development host does not save files.

## Internal selective Canvas evaluation

A trusted caller can use `preparePattern(snapshot, entry, authority,
{canvasPreview:true, selective:true})` for an explicit named preview. Run the
result through `PatternSession` with the browser transport and a JSON input
such as `{}`. The preview still owns its inputs in source. No author syntax
or Host selection behavior changes.

Module-level Part invocations (including nested record initializers) are not
certified: deferring an eager callback can incorrectly bypass module
initialization order. Invoke Parts inside explicit draw callbacks.

The initial subset covers acyclic local `.ts` modules with direct named
imports, immutable identifier declarations, explicit `definePart({draw})`
and `canvas({draw})` arrow callbacks, named or flat destructured parameters,
literal records, static fields, bounded literal arrays in SDK operands,
scalar expressions and conditional or short-circuit branches. Supported
geometry calls are `point`, `offset`, `polar`, `segment`, `polarLine`,
`between`, `arc`, `through`, `bezier`, `polyline`, `join`, `reverse`,
`onLine`, `tangentOffset`, `intersection`, `offsetLine`, `extract`,
`commonTangent`, `extendTrim`, `split`, `edge`, `corner`, `bezierExtremePoint` and `bezierBulgePoint`,
positional or named. Single Point/Path `transform` and `mirrorMove`
with statically known authored operand roles are also supported.
The scalar measurements `distance`, `angle`, `lineDistance`,
`lineAngle`, `pathDistance`, `tangentAngle` and `spreadAngle` use their separate actual
invocation coordinates. A Part's callback returns a
literal containing `drawing` and optional `refs`. Drawing a child demands
its private drawing. Reading a public field demands that field alone.
A shared initializer runs at most once per lexical invocation. Unused
initializers, including unused invalid geometry, are never validated by
executing them. Unsupported syntax, effects, dynamic access, cycles and
unproven calls fail preparation. Demanded errors abort the generation.

The successful `demand` receipt relates actual source frames, read slots,
branches and consumed Point/Path occurrences in exact operand order to
native work and emitted paths. Scalar results have no geometry identity.
Each authored call has one work row. Its ordered native dispatches include
any required initialization, path certification, verification and presentation.
Terminal store disposal is counted separately. For a raw reversal of a retained
offset, the first `extract` or `extendTrim` that needs custody records one
native reverse and exact verification per missing reversal in its work row.
Aliases share verified references. If the exact path differs from the
published path, evaluation fails without publishing a receipt.

A demanded `split`, `edge` or `corner` runs once per initializer and Part
instance. Its work row covers both paths, their endpoints, and the edge
intersection or corner arc (including its endpoints and center). The SDK
allocates distinct object IDs even for coincident points. Each use and
displayed path must match its actual member, producer and instance. IDs
are local to the generation. Lazy ordinary split certification verifies
both halves together. This may add native proof calls to a later consumer.
Unused author calls stay deferred.

Raw arc splits and reversals share the original center Point. Certified
arc splits, edge results, endpoint trims and certified reversals instead
create fresh centers. Selective evaluation records each generated pair
center after the ordinary triples and extras, with its owning path ID.
The center can be drawn or consumed as a Point. This does not add ordinary
Source projections or change ordinary allocation order. A single-shape
transform or mirror keeps the exact native dispatch and the new path
certificate, with independent generated arc centers. Actual materialized
author operands are witnessed before the SDK records consumed inputs.
Direct local construction operands additionally require their exact
compiler-proved producer and concrete invocation frame. Public refs and
projected operands instead rely on this independently observed private
Worker witness; they are not statically pinned to arbitrary external
paths. The consistency receipt cannot authenticate a hypothetical fully
rewritten payload; generic transports remain inadmissible. Opaque transform options and Group/Part or unproved collection transforms
remain outside this mode. Direct bounded immutable array/record transforms
use a checked authored leaf roster (exact local producer/occurrence and
projection), actual materialized argument and returned object identities,
canonical unique native members in path-before-point execution order,
shared options consumed once and explicit alias/projection ownership.
Retained arc centers follow their original Point producer and actual path
owner; a separate observed drawing-leaf roster checks serialized member
identity and cannot be replaced by same-coordinate members.
A returned local collection may be read by named leaf or bounded literal
array index, or drawn; ordinary lazy local arrays similarly force only the
selected element. Dynamic, optional and out-of-range indexes are not
admitted as valid selective reads;
this does not authorize ordinary Source edits or arbitrary aggregate inputs.
Style and Layer can target a genuine transformed named record with a
closed geometry-only shape, proven by the genuine SDK capture roster
(including hidden Part/Group identities) and the same certified returned
occurrence and member resolver as ordinary drawing. Bounded literal indexed
leaf reads preserve that occurrence. Root arrays, Group/Part mixtures
and unproved target shapes remain outside this aggregate target lane.
A certified transparent Style on a named record, body
or Part in an explicit drawing is projected only when that Part is
actually drawn; style-only input expressions are not forced for an
undrawn imported Part. The authored occurrence order and actual target
identity are checked against a private emitted-part/presentation packet,
using the same ordinary Style resolver and no separate paint semantics.
Only a structurally validated drawing-style projection can be read from
the current session; effective paint values are still validated by the
shared canonical presentation adapter before any display. Ordinary
returned-Part membership and Source authority remain
unavailable. Group targets remain outside this bound.

A bounded selective drawing may also use direct literal-name root and
Part-local Layer declarations and certified `inLayer` applications to named
bodies, records and Parts using a proved root/local handle or builtin default.
Root declarations are metadata in the actual executable module graph;
type-only imports never create a row. Drawn Parts retain their explicit
empty Layer rows; undrawn Parts used only for public geometry do not execute
their private declarations or drawing. Source-certified public drawing
handles have an independently observed publication roster. Metadata
declarations have their own independently checked census, separate from
native construction counts. The current session publishes only a read-only
concrete Layer projection for the same checked drawing, resolved by the
ordinary occurrence membership adapter, never ordinary returned-Part/Source
edit authority. Dynamic unproved handles/publications and Group/Part transforms remain
outside this bound. A literal-only Style revision can
retain an already validated Layer projection only with its current checked
compiler proof sealed to the bundle.

A private selective session may reuse its last verified geometry for a
strictly literal-only Style revision. The type-checked compiler masks only
the exact literal Style operands or immutable named bindings whose every
runtime use is a certified Style operand; all other reachable author text,
SDK bytes, entry and dependency identity must match. A compiler artifact
hash binds this certificate to the actual current bundle, not an authored
cache key. The first result must have been accepted from the real private
Worker and its executed Style values must match the compiler certificate.
The next trusted revision receives a newly mapped presentation-only
publication (`presentationReuse.nativeDispatches === 0`), not the previous
demand receipt or any old Source authority. Exact compiler call ordinals
and independently verified Part frame chains remap paired-path carrier
site/instance metadata to the current source offsets. Layer-bearing revisions
add the exact checked presentation-site proof to the seal, remap Layer
declarations, applications and published handles from the admitted frame
chain, and keep the builtin default identity stable. Geometry, Style and Layer
projection match the fresh ordinary oracle; changing a geometry expression or
Layer declaration/assignment, opaque
or shared style value, artifact, input, WASM, dependency, trust or entry
cannot take this lane. Explicit stop clears its single bounded snapshot.
Full effective paint still goes through the shared canonical adapter.
Other selective executions remain fresh and receipts limited to one
current request; no general cross-generation reuse, Source/Pick or drag
authority, ordinary returned-Part membership or general cross-revision
Layer editing contract. Ordinary Canvas and reusable sessions keep their existing
contracts.

## Verification

With locked project dependencies installed, a task-owned Cargo target and a
sandbox-enabled Chromium executable (set `CHROME_BIN` if not auto-detected):

```sh
export CARGO_TARGET_DIR=/absolute/task/target
cargo rustc --locked --manifest-path rust-evaluator/Cargo.toml --lib --release --target wasm32-unknown-unknown --crate-type cdylib
export NUI_GEOMETRY_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"
./node_modules/.bin/tsc -p packages/pattern-runtime/tsconfig.json --noEmit
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/worker.test.ts
```

The test uses a locally installed, lock-matched calculation library and the
real SDK in an actual Chromium Worker with sandbox enabled, and a synthetic
loopback endpoint to check network denial without contacting external sites.
It includes actual infinite-loop termination (Worker closure observed), stale
result rejection, corrected execution, and one host request/response for both
one and 1,000 geometry operations. These are structural transport measurements,
not Canvas performance claims. The test intentionally runs in Node/Chromium,
not the ordinary jsdom Vitest suite.

## Same-revision part reuse (#3540)

The host/compiler enables reuse only for a conservatively certified reachable
author module graph (all executable import edges, including empty named imports;
reconciled against the actual bundled input graph): literal immutable scalar module captures, named record inputs, local values, ordinary
arithmetic and conditional expressions, statically resolved direct SDK and part calls. Unproven compound module captures, mutable/ambient state, external packages, ordinary helper/indirect calls, identity-observing comparisons between objects, unsupported syntax or
unproven callbacks take the standard fresh Worker path. This is a proof of
eligibility, not an interpreter or a restriction on writing valid ordinary TS
for fresh execution. Author code supplies no cache tags: direct certified part
calls receive internal occurrence coordinates from the original source.

Within a certified, exactly authorized bundle and unchanged owned WASM artifact snapshot, a
Worker can accept another input. The selected entry runs ordinary JS again;
the SDK records each part instance using its parent, static call site and
occurrence, all actual named input values, provenance of constructed objects
and results (including newly produced nested record/array objects, without relabeling borrowed inputs or child producers), and actual child calls. Scalars from JS arithmetic are compared
by value. Only exactly matching, successful data results are reused. A cached result that borrows an input object also requires the same live object at each retained input occurrence; equal data alone cannot substitute an old alias. A changed
branch replaces obsolete children; an exception clears tentative cache and
ends that session. Unsupported data/size proof falls back to ordinary execution
without retention. The complete entry result must also be plain proof data; both entry paths retain ordinary JS await/thenable semantics. The host requalifies current authorization and request
identity before accepting or reading results, and stops on revision, source,
dependency, artifact or trust changes. Module/definition/source edits retire
the whole session for now; cross-revision reuse is deliberately unproven.

Run the additional real Worker test using the same environment:

```sh
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/part-reuse.test.ts
```

It records actual eligible part evaluation/reuse counts against an independent
fresh Worker for every case (including exceptions and cycles); a host-only forced-fresh option also runs the same original source through the ordinary uninstrumented path, including entry completion/thenable semantics, two instances
of the same definition with distinct occurrence identities, independent/shared
changes and changed branches. It also verifies source/dependency/WASM/trust
retirement, unproven identity and data fallback, and separate selected preview.
These are development structural counts, not a drag/Canvas latency claim.

## Source identity and edit ranges (#3541)

A development host can request `preparePattern(..., {sourceIdentity:true})`.
The compiler builds a revision-specific source table from TypeScript's actual
resolved SDK signatures and bindings, using the same sealed local project
and SDK source as bundling. It distinguishes positional, named and mixed
arguments (including shorthand and indexed Bezier knots), original key and
value ranges, reference definitions and computed/opaque expressions. The
source table is not an inlay-hint interpretation.

A local `const cutting = { outline: { top: segment(a,b) } }` may carry an
exact nested reference such as `cutting.outline.top.end` in the ordinary
Canvas source table. The compiler admits bounded geometry-only literal
records in one lexical execution, not arbitrary TypeScript object types.
It rejects mutable writes, record escapes/aliases, computed members, spreads,
getters and delayed callback captures. A genuine SDK Group selection is a
non-mutating consumer. The SDK keeps the exact own descriptor and geometry
identity for the admitted shape and refuses changed records before member
publication; no geometry is cloned or reevaluated. Explicit public Parts
expose immutable nested refs by their own exact authored instance name, not
private drawing names. Existing typed proposal verification remains required
for Pick, and separate selective demand-source authority is not granted.

The requested mode runs fresh, without the reuse proof's data-keying or
fallback re-execution. Compiler-instrumented direct calls record SDK object
identity, the enclosing actual part frames and per-site invocation ordinal
during the same execution. Normal JSON serialization supplies the serialized
selection path; a shared object may appear at multiple paths without becoming
multiple creations. These are the objects actually emitted, not a claim about
an original arbitrary getter or toJSON slot. The receipt does not require
another author traversal, geometry calculation or host message.

`PatternSession.sourceOccurrence(path, expectedEvaluation?)` resolves a
selection only against the accepted current evaluation. A caller retaining a
selection must pass its returned evaluation number when rechecking it.
`selectedArgument` can identify an exact selected value span; `planSourceEdit`
produces a minimal candidate patch only when the current snapshot, role,
original range and resulting TypeScript call agree. For shorthand, the key is
preserved and only the value expression changes. `inspectDraftArgument` and
`planDraftEdit` support a trailing positional argument gap when the actual
overload candidates agree, including a call still missing later arguments.
These APIs plan edits, not writes. The editor must apply them via its normal
current-document edit transaction.

Opaque spreads/options, computed values, unresolved bindings or ambiguous
draft slots do not authorize a write. This milestone's type-aware mode covers
the sealed local project without third-party dependency type graphs; an
unmodeled dependency uses ordinary fresh execution without a source sidecar.
Source receipts are not reused across cached evaluations; normal #3540
execution is unchanged. Source recording limits retire optional provenance,
not the ordinary geometry result. No production editor or drag latency claim
is made.

With the same actual WASM and Chromium setup, run:

```sh
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/source-sites.test.ts packages/pattern-runtime/test/source-worker.test.ts
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/demand-worker.node.ts
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/point-conversion.node.ts
```

The tests compare exact hand-marked TypeScript ranges, local binding
definitions, patch and draft controls, actual serialized part/loop and
shared-object selections against ordinary fresh geometry, and stale result
retirement.

## Selected VS Code Canvas preview (#3542)

Declare a named lazy preview, for example `export const hand = canvas({ draw: () => Hand({ notch: point(24, 8), width: 12 }) })`. Use the existing **Open Canvas** command from the saved TypeScript source in a trusted workspace, and choose one of the named previews if there are several. Reading the source does not execute it, no other drawing callback is run, and ordinary TS/bare part exports are not eligible. A selected preview refreshes from local relative imports and current editor buffers; unapproved external imports are rejected, not installed. Errors and stale/cancelled results cannot remain the currently admitted geometry. Reopen explicitly after permission expiry. This initial Canvas shows selected geometry and supports selection and pan/zoom, not source mutation or formal output.

The extension build packages a trusted compiler with the exact SDK source and its locked compiler/bundler. Dogfood build adds real geometry WASM from the same source revision to the immutable runtime manifest. Existing .nui path/CSP is unchanged. For an automated isolated real Extension Host check (no daily profile or Human Dogfood launch), build the UI, supply the actual native evaluator and locked WASM in the task-owned workspace, and run:

```sh
npm run build:vscode
cp "$NUI_GEOMETRY_WASM" vscode-extension/dist/pattern-runtime/geometry.wasm
NUINUICAD_RUST_EVALUATION_BINARY=/absolute/task/target/debug/evaluation_stdio node scripts/vscode/runTypeScriptCanvasHostTest.mjs
```

Without arguments the runner starts two isolated VS Code sessions in sequence.
The first covers general Canvas interactions and the second covers fresh
reference Pick, including partial edits, cancellation and Undo/Redo. Each
session has its own 90-second watchdog and must pass. An explicit scenario
such as `--path-pick` runs only that scenario.

The test creates synthetic sources, renders the real hand geometry, exercises selection/pan/zoom, dependency edits and recovery, holds a real stale Worker candidate, selects named previews, verifies the opaque Worker cannot access a local test endpoint, exercises timeout/recovery, and confirms the existing .nui command. The test runs only in a disposable synthetic trusted profile. It does not claim user operation-feel or untrusted-workspace execution permission.

### Source and Canvas navigation (#3543)

Use the existing Reveal command from a Source file of one visible selected
preview, and F12 in that Canvas. A unique part invocation reveals only its
actual generated members; a picked individual geometry navigates to its
compiler-owned creating call, including a different local file. The exact
selected range from that navigation can round-trip the same displayed
occurrence. Ordinary caret matching prefers start/interior over an exact
terminal hit, then the most specific eligible compiler range. A repeated
definition or array call without a current disambiguating selection is
refused rather than choosing one arbitrarily. A whole shape is preferred over
its endpoints only within the same occurrence, never over a different visible
occurrence. Hidden, removed, unadmitted or
stale results are not navigation targets. Ordinary TS F12 and .nui commands
remain unchanged; no source edits or execution are initiated by Reveal/F12.

The isolated real Extension Host test also checks separate part calls,
array generation, cross-file navigation and repeated/deleted/stale cases
through the actual registered commands, plus the built-in TS definition
provider.

### Point conversion (#3634, package only)

Call `pointConversionBaseCandidates(table, snapshot, entry, authority, accepted,
selection, to, wasm)` on invocation using one current accepted ordinary Canvas
publication (`PointConversionEvidence`). Use `'offset'` or `'polar'`. Polar needs
the same native module as the proposal. Source takes `{file, selection:{start,end}}`
with a caret, exact identifier, call or identifier-through-call span. Canvas
takes `{outputs: SourceOutput[]}` from the accepted selection. Stale or duplicate
selections fail closed. Inspect `selected` and `skipped` before offering the
common candidates. All selected sites, including skipped sites, are excluded
as bases. An absent result or empty candidates means no conversion.

Keep the original candidate objects in the compiler process while the native
Quick Pick is open. Search by `label` (the lexical `expression`). For a first
action that hands off to visual picking, match the actual `path` and
`occurrence` against current Canvas hits. Keep coincident points separate.
Hidden bases without a path remain searchable by name. Never infer a binding
from a rendered name or choose by coordinates. Cancel by discarding the roster
and proposal. Invalidate both on source, selection, dependency, panel or
accepted generation changes.

1. Pass the retained choice to `planBaseConversion(candidate)`. Keep the original
   plan locally. Evaluate its complete `snapshot` in fresh ordinary Canvas
   isolation before applying any edit.
2. If `requiresConfirmation`, present the indexed native displacement
   `witnesses` for the corresponding `selected` targets. Pass literal true to
   `verifyBaseConversion(plan, freshTable, freshEvidence, confirmed)` only after
   explicit approval. Undefined means no write. Success returns the corresponding
   fresh outputs in target order.
3. Revalidate the pinned editor and session authority and every old text range
   immediately before one editor transaction containing all `edits`. Restore
   selection against the newly accepted publication. The package performs no
   writes, interaction, generation management or Undo handling.

The bounded route requires existing destination imports, direct local const
calls and unique target outputs in one file and invocation frame chain. Static
coordinates allow finite literals, parentheses, unary signs and finite numeric
`+`, `-`, `*`, `/`, `%` expressions matching accepted operands exactly.
Subtraction must round-trip including zero signs. Polar uses Y-up degrees,
zero angle at coincidence and the direct conversion's native tolerance and sign
checks. Approximation additionally requires a private exclusive root Part
returned directly by draw and no target reads outside its direct returned
member. The ordinary lane excludes computed references, aliases as bases,
nested member expressions, repeated occurrences, cross-Part choices and
multi-Part approximation; the separately bounded Part cases below do not
expand those ordinary admissions. The Node WASM fixtures above cover
the package boundary only. Registered commands, search, visual picking and
editor transactions require separate Host evidence.

Absolute base choice and direct conversion both accept a prior local `const`
initialized by an ordinary SDK path call in the same private Part execution.
The `--endpoint-convert` Host runner covers absolute base choice.
For direct conversion, `planPointConversion` accepts `offset(edge.end, dx, dy)`,
`polar(edge.end, angle, distance)` and `point(edge.end.x + dx, edge.end.y + dy)`.
Both axes must use the same binding and the same endpoint (`.start` or `.end`),
even when the endpoints coincide. Imported, computed, nested and split-pair
references are excluded. Existing literal and confirmation rules for polar
conversion apply. Reevaluate the proposed snapshot and pass the fresh sites
and evidence to `verifyPointConversion` before applying the edits.

Direct conversion also accepts an existing relative point dependency such as
`import {origin as A} from "./points.ts"` with `offset(A, 3, 0)`,
`polar(A, 0, 3)` or `point(A.x + 3, A.y + 0)`. The imported module must
directly export a top-level `const` initialized by the SDK `point` constructor.
Both axes must use the same import binding. The compiler preserves its local
spelling and checks the module-scope occurrence in both Canvas publications.
Re-exports, indirect aliases, cycles and imported endpoints are excluded.
This does not add imported top-level Point candidates to absolute base selection.

An existing relative dependency may also be converted once at its authored
site when two or more distinct unconditional calls instantiate one private
same-file child Part under an exclusively owned root. Each target and base
must be directly returned in every statically counted instance. The fresh
proof checks the exact frame and binding roster, every old and new operand,
and all published geometry including downstream station/tangent metadata.
The same authored rewrite is exact for all occurrences; shared approximate
polar, exported or unobserved owners, repeated loop sites and incomplete or
ambiguous publications are excluded.

The shared relative lane additionally accepts a direct typed Point parameter
passed by named property from a prior, distinct, directly published root SDK
Point producer into each statically counted private child invocation. Root
coordinates and caller scalar values must be literal; point/offset operands
may use a direct scalar parameter with different values by caller. The six
exact relative directions cover point/offset/polar; polar displacements must
be identical exact native values, not approximations. The proof checks
parameter and property symbols, every concrete caller/producer/result,
direct downstream offsets, full source/geometry roster and the selected
occurrence before one authored edit. Aliased/inline/unpublished/indirect
inputs, nested/imported/dynamic callers, path parameters and shared absolute
base selection remain held. Actual registered `--shared-relative` Host
checks the second instance navigation/refactor, six directions, complete
unchanged geometry and native Undo/Redo.

Introducing a new relative dependency in that same proved shared owner lane
is limited to one selected directly authored absolute literal point and a
prior directly returned point. All counted occurrences must have the same
finite exact Cartesian displacement (including signed zero) or exactly the
same native polar witness, and the fresh proof preserves all geometry and
source receipts. The selected concrete occurrence controls the base search
and Canvas pick; one authored edit updates all proved instances. Divergent or
approximate instances, cross-module/path base projections and eligible shared
multi-target batches remain excluded. A mixed selection may still skip an
unsupported shared formula and convert the ordinary singleton as before.

Existing relative Source conversion also admits a bare axis only for a prior
same-file direct SDK Point with finite literal coordinates. The zero offset
must preserve the actual signed native coordinate. A local same-block const
identifier alias chain to a prior direct Point retains the authored alias
spelling and exact terminal receipt; shared, changing, imported alias and bare
alias cases remain excluded. Direct arc centers resolve the actual authored
SDK Point input (including named shorthand) via its exact `center` use; a
`through` arc center uses its derived source receipt. Neither uses coordinate
coincidence as identity.

For a private straight-line root with directly published concrete calls of
one prior local or cycle-free direct named imported Part, an existing relative
`second.Anchor` or `second.edge.start/end` expression retains the exact caller
and public member binding in both fresh native publications. Public Point
names `start`, `end` and `center` are distinguished from endpoint projections
using the resolved direct Part invocation; a Path named `start` can itself
have `.end`. All counted sibling output/inspection/use receipts and unchanged
geometry are verified, including direct downstream root offset/line uses.
Approximation additionally requires private exclusive target with no external
reader. Indirect or hidden members, arbitrary nested or split structures,
shared targets and broader unproved module/producer rosters remain excluded.
For one ordinary constant absolute Point, the chooser also offers the
visible directly published Point or ordinary segment/simple Bezier endpoint
of these prior local or saved named-import Part calls. The lexical expression
and concrete published path may differ; the candidate binds both, and the
proposed relative call re-enters the same exact caller/owner proof. One
chooser request reuses the closed owner roster and accepted census across
those candidates; no cross-request cache or shortcut to the fresh proof.
Ordinary multi-target intersection remains unchanged; the bounded qualified
multi-target counterpart is described below. Hidden qualified outputs,
direct imported top-level absolute bases, arbitrary nested/split or indirect
members remain held.
The actual `--qualified-absolute` registered Host exercises Source search
and Canvas endpoint selection, distinct second caller, exact one edit,
unchanged downstream geometry/provider and native Undo/Redo.

Source numeric Step additionally accepts an exact selected finite signed
numeric leaf in an otherwise pure arithmetic Cartesian argument of `point`
or `offset`: numeric literals, parentheses, unary signs and binary +,-,*,/.
A caret or whole leaf may select it; partial/whole compound selections,
reference/call/property or dynamic formulas are held. No formula pointer
drag or inverse solving is introduced. The retained Worker consumes the
actual changed leaf and records the complete evaluated Cartesian operands,
including the offset base. Fresh ordinary receipt checks the exact vector
and result plus complete Canvas geometry. Native continuation waits for
both verified publication and native edit result before dispatching late
keys, restoring the leaf selection without generated parentheses. The
`--expression-step` registered Host verifies arithmetic, sign fusion,
one-edit burst/Undo/Redo, held native receipt/late key, and no write for
nonfinite or cancelling input.

Non-Cartesian arithmetic leaf Step additionally covers certified polar point
angle/distance and ordinary onLine/between distance or ratio. The retained
Worker substitutes only the selected numeric token, checks every authored
arithmetic result and consumes the full final argument, fixed reference
producer and native point/path geometry. The fresh ordinary proposal must
agree with the exact changed leaf, complete evaluated operands and native
geometry. No formula pointer drag or inverse solving, no arbitrary dynamic
formula or shared occurrence, no offset-derived station geometry or
undefined polar angle at a zero-length base. The registered `--expression-step` Host additionally
checks angle, distance, line station and ratio via actual Source key
commands, unchanged other geometry, one edit and Undo/Redo.

The same scoped arithmetic leaf Step now covers explicit tangent angle and
distance, and the four simple single-cubic Bezier endpoint controls. The
retained native Worker proves the fixed tangent producer path and base with
exact tangent direction, or distinct direct endpoint point producers with
all four native control operands and cubic geometry. The fresh proposal
verifies mapped producers, full evaluated operands and complete geometry.
No formula pointer dragging; zero-radius/zero-length angle, dynamic/shared,
intermediate knots, curvature-side distance, split/joined/offset-derived
tangent paths and unproved topology are held. The actual registered Source
Host exercises all six roles and checks one edit, unrelated geometry and
Undo/Redo.

Existing indexed relative Source conversion is additionally supported for
a prior immutable readonly tuple of directly authored distinct Point values
returned under one private root. `Points[i]` and `Points[(i)]` identify the
same immutable index binding; independent equal-valued identifiers do not.
Finite safe integer arithmetic +/− is admitted only with exact static index
identity and valid ordinary TypeScript. For example use `Points[i + 1]!`
when TypeScript requires a non-null assertion; the assertion itself grants
no authority and an out-of-bounds or unproved index is still refused.
Both native publications verify every tuple member, concrete path/binding,
selected input, signed operands, unchanged downstream and complete roster.
Mutable/escaped/aliased or generated collections, dynamic index calls,
shared owners and indexed absolute-base chooser remain held.
The `--indexed-relative` registered Host verifies exact Source conversions,
coincident siblings, subsequent source move of the selected member,
standard assertion syntax, independent-index refusal and native Undo/Redo.

Common-base conversion also permits multiple ordinary constant coordinate
points in one private root to share a prior direct published Part point or
ordinary segment/simple Bezier endpoint. Every target must resolve that same
caller/member/projection at its own lexical position; a later caller cannot
enter the intersection. The request-local native roster and fresh proposal
verify all targets, their operands and downstream results together.
Approximate polar witnesses are retained in selection order and explicitly
confirmed before the one native edit. Shared targets, nested, omitted or
dynamic publications remain held. `--qualified-multi` exercises the physical
Canvas base pick with two selected points, exact second caller endpoint,
unchanged provider/downstream geometry, and one native Undo/Redo.

## Projected fixed-operand motion proof (#3634)

Run the native-only explicit Node Worker fixture with the same locked geometry WASM used by the extension preview:

```sh
NUI_GEOMETRY_WASM=/path/to/geometry.wasm TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/projected-drag.node.ts
```

The twelve fixtures exercise ordinary endpoint and split member/endpoint identities, native station/tangent/curvature-side transient geometry, both curve-side choice overloads with fixed expression distances, fresh accepted source correspondence, coincident and swapped operands, duplicate or missing receipts, repeated invocation refusal, and extracted cubic side selection in both travel directions. The native fixture is intentionally not an ordinary Vitest file. The real Chromium Worker regression in `part-reuse.test.ts` and isolated actual VS Code projected Host scenarios separately exercise normal browser/Host transport.

Run the isolated actual VS Code `--curve-side-step` scenario with `NUI_TS_PROJECTED_OPERANDS_TEST=1` for projected operands; add `NUI_TS_CURVE_CHOICE_TEST=1` to exercise Source-only finite choice keys, Palette, inner selection and native Undo/Redo, otherwise it exercises the actual numeric Palette and Source menu. Run both variants in Dark and Light.

Coordinate point creation accepts an optional current same-file Source caret anchor only for safe whitespace statement boundaries of the existing private direct root block. The plan provides the next exact position after its inserted declaration; a caret in an expression, nested scope or adjacent comment falls back to the existing insertion before the explicit return. The Host advances its shared source authoring history only after the exact native document-change receipt, and restores it on native Undo/Redo. Inline expression returns retain direct property insertion. No new Part ownership is admitted.

### Ordinary presentation occurrence evidence

Style applications have a separate compiler proof and execution census. They
never allocate a geometry source receipt. The actual returned Part and exact
named path must match the runtime target object (or the corresponding explicit
private-drawing snapshot). The host joins each concrete returned alias to that
census and the existing body roster, then projects canonical property winners
through the shared Language Core resolver. Source proposals retain the original
geometry owner. Ordinary numeric previews admit the transparent presentation
operation only within their existing certified drawing proof. Presentation
values do not add geometry sites to that proof. Mixed record targets that contain crossing Group handles are held rather than
partially styled; direct Group applications remain supported. Normal current Canvas paint
consumes the same resolved attributes, including presentation-only visibility.
Hidden emitted geometry is not an ordinary hit, pick, handle or range member.
The existing immutable Reveal overlay can show the current exact hidden
geometry with its name, without changing visibility or the ordinary selection
when the full target is hidden. Esc, a new Reveal and source replacement
retire the overlay. The internal selective and literal-only reuse contracts
above remain separate from ordinary Source authority and the actual Host path.

### Calculation-only temporary Reveal

For current ordinary Canvas evaluations, an immutable direct SDK geometry
binding, or a same-file/same-frame immutable alias verified by its independent
binding inspection, can produce an optional bounded non-emitted Reveal
receipt. The actual constructor and binding rosters must each establish one
execution, their full producer identity must agree, and actual native shape
custody and source result inspection must match the serialized genuine value.
The private browser channel pins the receipt to the exact current publication.
No extra geometry dispatch, ordinary output path, membership, hit, Pick,
copy, drag, or edit authority is created. Ambiguous repeated producers and
unsupported references fail closed. The shared temporary overlay retires on
Escape, selection/display/mode, next Reveal or invalidation; normal Canvas
geometry and Source remain unchanged.

### Concrete Layer membership

The ordinary checked Canvas compiler recognizes direct literal-name
`layer(name)` declarations and `inLayer(target, handle)` transparent
applications, including wrapping a certified Style call. It retains an
actual declaration identity (source site plus concrete execution frame) and
an independently observed handle-publication roster, not a display-name key
or geometry match. Layer applications reuse the existing authenticated named
target/body/Part/Group receipt resolution. Source-order contributions within
one actual owner follow the existing shared presentation precedence; caller
applications are later than the selected instance's internal contributions.
Layer declarations and applications issue no native geometry dispatches.
The canonical projection exposes effective Layer membership and formal
identity/name selectors. Shared Canvas row/group/view overrides are separate
from output membership. The registered shared Layer panel uses the ordinary
checked membership. The internal bounded selective Layer lane above is
not yet connected to ordinary Canvas Source/Pick authority. Layer-bearing ordinary certified numeric
previews keep the existing geometry authority; they do not mint new editing
targets or select non-emitted geometry.

# Reference Pick coverage and boundaries

## TypeScript Canvas marker acceptance for #3544

Use the [unassigned references in `.nui`](../dsl/en/declarations.md#unassigned-geometry-references)
as the interaction baseline. The [command contract](../development/COMMANDS.md)
covers ordinary blanks separately. Use the [SDK example](../../packages/sdk/examples/pickMarkers.ts)
and `node scripts/vscode/runTypeScriptCanvasHostTest.mjs --pick-markers` for
the automated Host path. The source-sites and source-worker tests cover
compiler identity, multiple pending branches and proposed geometry edits.
The full checklist below includes manual interaction checks.

Start with visible points A, B, C, a path through A, C and B, and a
separate editable construction. Add a distance with the path and last
point unassigned, for example `pathDistance(pick.path(), a, pick.point())`.
Include a marker point whose position depends on this distance.

1. Open the incomplete source directly in a fresh Host. With no earlier
   Canvas, the independent points and path render. Change C while the
   distance is incomplete. The path moves with it. The distance and its
   dependent point stay unavailable. No placeholder or stale geometry
   becomes a pick target, a measured value or an export.
2. Start on either marker using a caret or a snippet selection and the
   first Option/Alt+Enter immediately on returning to Source. Check
   that the file is eligible while Canvas has focus, that unrelated files
   stay ineligible and that closing Canvas clears eligibility.
   Prove that the shortcut reaches the extension
   before accepting the first drawing. Verify both orders. Show the target, compatible
   candidates, pointer cursor, hover and provisional selection on Canvas.
   Resolve overlaps at the click location. Confirm only the chosen slot
   with Enter or the Canvas button. Preserve all other source text.
3. After the first confirmation, preview the second choice and cancel.
   The first edit survives. Return to the remaining marker using Tab or
   the mouse and start again. Save, close and reopen with one marker left.
   Repeat after Undo and Redo, including Undo back to both original markers.
   Each restart uses the current source without requiring a previous
   successful draw, a delay or a surviving in-memory selection record.
   During confirmation, verify immediate feedback in the Canvas controls.
   A successful marker edit should use one verification and publish that
   result with no second preview or geometry binary transfer. Hold a
   candidate after the write and edit the source again before admission.
   Release both and check that only the newer drawing is accepted.
4. Pan and zoom while picking. Check the drawing, labels, candidate and
   selected highlights in the same frame and hit-test at the new location.
   Verify both light and dark themes. A pan cannot replace a selection.
5. Change a dependency or remove a candidate during preview. Reject the
   stale confirmation and allow a fresh pick against current geometry.
   Reject an off-path endpoint without losing the first edit. A valid
   final confirmation restores the measured distance and its dependents.
   Verify one Undo per confirmed slot and zero edits on cancellation.
6. Leave two independent segments incomplete and use the first in a
   third incomplete distance. Complete the second segment first and use
   it immediately. Pick the distance endpoint before the first segment
   exists. Only the unavailable segment, the measurement and their
   dependents wait. Once the segment is available, verify the endpoint
   on that path. A conflicting choice must identify the affected argument
   and leave the independent construction and earlier choices intact.
7. Switch between light, dark and both high-contrast themes with the
   same editor open. Check only the SDK markers are framed, the current
   marker has a stronger outline and the hint stays out of source text.
   After confirmation the resolved expression loses its frame. Comments,
   strings, unrelated objects and conventional SDK calls stay unchanged.
8. A parent that reads a missing edge with a fallback coordinate must
   never render the fallback as a candidate. Reject an unproven public
   use, including indexed namespace access, or a suspended getter
   before producing the drawing. Include implicit reads inside nested
   named SDK calls such as `segment(point(coords), pick.point())`. A private
   drawing may omit a member while keeping its public references intact.
   Reject sibling getters and shadowed keys from spreads in the returned
   drawing or any enclosing record before they can expose a substitute.
9. Select the endpoint in `bezier(a, pick.point(), opts)` and
   `between(a, pick.point(), opts)` with plain local options. Check the
   leading, interior and terminal caret positions and the exact selection.
   Only the endpoint changes. The options variable grants no field edits.
   Repeat with a constructed point in the intermediate knots and verify
   that both cubic segments are present after confirmation.

Keep incomplete ordinary TypeScript, unresolved dependencies and genuine
errors distinguishable from intentional markers. Test independent errors,
shadowed names and distinct instances at identical coordinates. Check
actual Host source edits separately from Human PICK-1 interaction acceptance.

## Existing nui 1 coverage

The canonical registry is the source of typed operands, not the snippet
catalog. The independent role ledger in
`packages/nui-language/src/dsl/dslGeometryReferenceCoverage.test.ts`
fails when a registry role is added, omitted, duplicated or changes type.
The registered Host fixtures in
the isolated registered construction, ordinary construction, measurement,
Module, and authoring construction test suites under `vscode-extension/src`
separately enumerate all 38 drawable construction roles. A Source query is
not a native edit proof.

## Sewing declarations

`sewingReferencePick.test.ts` exercises physical operand ranges,
qualified and repeated panel members, and typed name lists.
`extensionReferencePickSewing.test.ts` drives the registered command
with native candidate publication, including an unfinished assembly.
A drawing hit identifies a shape. Selection of a cut or side is a
separate Source decision. Named-only slots use the same graph edit
verification without acquiring a geometry frame. These output fields
have no construction signature and do not change the drawable registry.

## Ordinary drawable slots: native transition authority (#3012 stage 1)

The 33 single ordinary drawable reference roles share the same paired
compiler-owned receiver/impact plan and native transition check. A final
draft release owns its newly published runtime rows through the existing
authored exclusion/receiver contract. The explicit key delta is derived
from the independently checked compiler execution, not from native rows
claiming to be newly released. A partial draft with its owner still omitted
must retain the entire evaluation.

The default local registered fixture matrix covers every ordinary role in root
scope, occupied, final marker release and literal blank release (Stage 2). In
other supported static scopes it retains independent witnesses for point and
line inputs, path values, identity mutation, preview, image and label
publication. The full Node CI lanes enable the complete cross-scope matrix. The
existing full ordinary Source and Host matrices independently cover all
role × scope combinations. A registry/manifest check fails if a role or
runtime ownership/publication witness disappears.

To repeat the full native cross-scope migration audit (all 33 roles ×
occupied/marker/blank × file root, namespace, Example, saved import and Module),
run:

```sh
NUINUICAD_PICK_NATIVE_ALL_SCOPES=1 npx vitest run \
  vscode-extension/src/extensionReferencePickOrdinaryConstruction.test.ts \
  -t '#3012 actual native ordinary'
```

Each actual native case checks candidate selection, fresh process-custody
proof, one precise Source write, evaluation and Undo/Redo. Separate controls
exercise valid partial/occupied/release, incorrect payloads in both frames,
a genuine earlier same-input response and a changed saved dependency.
The full Node CI lanes run the cross-scope matrix through their normal test
sharding; unrelated CI jobs do not repeat it. The manifest preserves the
distinct ownership and publication paths. Structured/multiple references, generated parts, named stages,
measurement/property and other command routes are separate migrations,
not claims of coverage from these ordinary fixtures alone.

## Numeric vacancies and complete measurement execution

Under the native authoring contract (#3022), a current typed reference is
written once even when subsequent geometry evaluation reports a failure.
Candidate authority is the exact current Rust frame; confirmation does not
run a second whole Rust/TypeScript evaluation. Geometry-preserving refactors
retain a separate contract.

Whole empty numeric cells and a single missing final scalar operand in
ordinary drawables, typed numeric constants, generated copy headers and
resolved Module `number` formals are withheld by their exact typed
authored cell (#3019). A cell may span continuation lines, but the inserted
reference leaf is a single contiguous physical edit. A
private compiler-only diagnostic witness checks occupied sibling expressions
and maps diagnostics to their original physical spans. No hypothetical
value, graph edge, or geometry from that witness may authorize selection or
Source writes. Ordinary geometry holes and numeric cells may coexist in the
same or separate owners; the registered native matrix checks both completion
orders, across file, Example, Module and saved dependency scopes. Existing
independent diagnostics remain visible and invalid final writes are refused.

Typed construction and measurement Example candidates are selectable, but
every static executing Module occurrence, including formal file-root calls,
must support the same reference/operand (and typed measurement tuple where
applicable). Formal proof-only rows never become Canvas candidates.
The #3019 controls exclude a point that is valid in one occurrence and fails
in another, while permitting the independent valid point; covered for an
empty scalar formal, a geometry sibling of a numeric vacancy, and an
occupied scalar operand. Numeric `<?>` is not a new supported DSL marker. The registered nested-call matrix checks both scalar
binding and parameter measurements on complete and incomplete sources, with
and without saved dependencies; missing visible and formal witnesses are
separate negative controls.

## Pure geometry owners (#2997)

The 18 pure geometry constructors have 26 roles. The independent physical
Source witness table lives in `dslPureConstructionReferenceSource.test.ts`;
the registered runtime witness tables live in
`vscode-extension/src/extensionMutation.test.ts`. Both are compared with
the canonical inventory. The pure runtime fixture census distinguishes 22
single roles, three list roles, and one knot role.

| Role group | Registered successful input-state matrix | Static owner matrix |
| --- | --- | --- |
| 22 single point/path roles | occupied, marker, blank (66 role/state combinations) | File, Example and Module (198 in total) |
| offset.sources, join.paths, polyline.points | occupied list, whole marker, whole blank, individual marker | File, Example and Module (36 in total) |
| Bézier intermediates point | occupied, marker, blank | File, Example and Module (9 in total) |

The Example and Module fixtures use five nested namespaces, with two real
Module calls. Each successful replacement checks the exact physical edit
range and independent alternate declaration, Rust immutable value, dependent
drawing, single edit, Undo and Redo. The comparison for a Module is by each
native occurrence path rather than taking the first same-name value.
Distinct saved-call positions and proof failures have their own focused
fixtures; repeating their complete Cartesian product for every spelling is
not necessary because the same graph/source/owner and native receipt checks
are shared, independently of construction name.

Separate tests exercise saved dependencies, several independent holes,
partial closure release, drawless old input with and without a drawable
candidate, immutable list rows in the actual mounted Canvas with layer
presentation, comment/ordinal preservation, named arrays, missing/forged
publications, stale dependencies, invalidation by a different Module
occurrence, cancellation, no-op, and real native edit retirement. The
`#2732` matrix additionally covers both intersection keys and values in
root, Example and Module with and without saved dependency (24 cases);
the two Module placements produce distinct actual coordinates; numeric
index and boolean extensions keys/values never identify a line operand. For
`#2607` the cyclic direct/indirect extract descendants are refused but the
legal same-named sibling remains. For `#2609` both multiline edge operands
in each static owner are tested independently.

## Actual public geometry and stages

The drawless old const path (#2909) is a proven immutable input, not a
synthetic Canvas option. Both intersection operands are independently
verified in direct and nested Module bodies with a saved import and two
different placements; the native immutable value's owner, occurrence
path and exact line endpoints are checked before and after edits/Undo/Redo.
For a published path (#2908), the complete
document-qualified call chain and exact public binding must identify a
specific drawable occurrence. The complete Rust publication at the bound
stage must equal the actual current drawn final payload. The registered
suite proves direct and forwarded point/line/path values, multiple levels
(including more than the previous fixed two hops), static namespace
receivers, nested saved documents, nested incomplete/complete Source and
multiple consumer occurrences. A real export between two moves supplies a
different stage from the final drawing and is rejected. Missing or forged
stage data and stale saved imports cannot silently become final geometry.

## Adjacent registered Reveal and Copy Host regressions (#3789)

`vscode-extension/src/extensionMutation.test.ts` retains all four #2056 S1
scenario names and adds `local-with-saved-reads` for the combined local/saved
fixture. Each independent Host scenario has its own original 25-second
case deadline. In the combined fixture, `local-with-saved` covers ordered
declaration, visibility/Layer, occurrence/public selection and cumulative
native receipt counts; `local-with-saved-reads` freshly establishes the
root occurrence wire receipt and covers array, scalar, carry, immutable
value, fallback, stale/held-source and native close/retirement behavior.
The three other S1 scenarios retain the complete original sequence. The
case split does not retire any original semantic oracle.

The #3306 nested public member case separately proves the three concrete
occurrences' Copy Reference, definition and snapshot paths. Its registered
test bridge tracks deliveries in both directions, waits for the current
runtime member's accepted proof and matching webview menu generation, and
drains the cancellation/confirmation transaction. Host eligibility alone
is not a substitute for a consumed proof. Private sibling, stale selection
and stale saved-dependency rejection remain distinct negative oracles.

Both cases retain real Rust execution. Focused local tests are appropriate
for causal diagnosis, but the shared registered Host suite's mixed Full
Node execution is required evidence for #3789; the changed-file Node build
or a green classification alone does not execute those regressions.

## Proof limits, not covered by a successful static fixture

- Repeated occurrences of one reference in a single ordered list require
  a distinct occurrence-based multi-selection UI (#3005). Existing
  `[P,Q,P]` or `[P,Q,::P]` pure lists are safely refused rather than
  shortened by the key-based UI. The physical list member marker remains
  independently editable when applicable.
- A rendered final shape is not a substitute for a different stage's
  geometry. Rendering/selecting alternate stages as a feature is excluded.
- New dynamic/conditional or indexed Source semantics, unsupported
  generated occurrence kinds, arbitrary immutable values as drawables, and
  unsupported multi-document operations must not be inferred from this
  matrix. The canonical ledger has explicit limits for dynamic and
  selector paths.
- Browse removal (#1897), loop-variable reference (#2164), ordinary
  Canvas hit/selection behaviour (#2951), and the original unreproduced
  historical start failure described in #2732 retain their separate scope.

Failures in the Source inventory, registered witness census, or exact native
proof are blockers, not evidence that a new operand is silently supported.

## Demand-driven experiment (#3763)

The synthetic `--selective-read` actual Extension Host scenario enables the
private demand path only through an ExtensionMode.Test command before opening
the panel. It uses the real Canvas mouse and native shortcuts for Copy, F12,
calculation inspection, Reveal, Alt+Enter Pick and Enter confirmation. It
checks the exact native edit, Undo/Redo, a new accepted generation, and a
held real proof invalidated by an unrelated external source edit. Four
constructions are demanded; a fifth unused point is not evaluated.

This is not production enablement or marker/draft acceptance. It deliberately
does not grant the ordinary source-site authority to private reads; numeric
drag, Step, fresh/partial Pick and proposal-dependent Copy remain outside this
experiment. A complete Pick requires both current admitted private sessions
and compiler-proven unique ownership in both versions, followed by the
existing native edit checks. The subsequent display is independently evaluated
for now, not a verified-frame reuse or an old-Canvas latency claim. Run the
scenario on both light and dark themes using the existing locked WASM and
native evaluator, and run the ordinary preview-artifact regression separately.

## Demand-driven Cartesian motion (#3766)

The separate `--selective-motion` ExtensionMode.Test experiment accepts only
one or two direct numeric literals on a statically unique displayed point or
offset. An expression in the other coordinate remains authored and fixed. Both real
Worker publications and the final native source edit are independently
checked. A transient frame cannot become a source, inspection or Pick
authority. Fresh author modules (including imports), demand cells, Source
transactions and definition numbering are activated on every motion frame;
only the sealed Worker and WASM are retained. The existing scheduler holds
one in-flight frame and one latest input, discarding superseded visual results.

The actual Host fixture includes an unused imported part with 256 units
(1,024 native constructions). Move the visible point and named offset with
a diagonal mouse motion, verify only their writable axis moves and three
native constructions run, then confirm exact source edits and Undo/Redo.
Escape and an external edit while the real final proof is held must not write.
Native mouse input, warm frame and release observations are recorded; they
are not a claim about all patterns or old Canvas parity. Both themes run
independently; `NUI_TS_MOTION_SWITCH_THEME=1` with a Dark+ test profile also
switches the same isolated Host Dark→Light→Dark and checks actual canvas
pixels. Theme resolution caches only the exact effective CSS palette, never
the theme name or a timed result. Advanced targets and default production
enablement remain separate acceptance gates; no sandbox restriction is relaxed.

The same accepted drawing now owns the WASM bytes for ordinary and private
numeric gestures; neither preparation nor final verification retransmits
the artifact through the extension host. The motion compiler may reuse
TypeScript Program structure only with the exact compiler-owned current plan,
source, SDK and standard library inputs; the final edited source is parsed
and checked again. The actual private final proof is eligible for publication
only after the exact native document transaction and successful native result.
`NUI_TS_MOTION_HOLD_NATIVE=1` verifies that native success is required even
after the candidate and document event arrive; `NUI_TS_MOTION_REJECT_NATIVE=1`
verifies rejection after observation discards the candidate and performs a
fresh normal preview. Browser tests also reject wrong revision, revoked
authority, cloned, transient and already consumed candidates and compare
incremental compilation against independent fresh compilation. Pointer-down,
warm input, source confirmation and accepted-render timestamps are distinct;
synthetic timestamp files are atomically published to the test host.


`NUI_TS_MOTION_VECTOR=1` adds actual two-axis point motion and a named
offset with reversed authored operand order. The vector compiler and runtime
use one canonical role order and require exactly one consumption for each
authorized role, even for an unchanged operand. The changed subset is checked
against original source spans and mapped after length changes; signed zero,
coincident distractors and unchanged axes are checked in actual Browser
evidence. Actual mouse Shift release/re-press while dragging, grid snapping
(`NUI_TS_MOTION_VECTOR_GRID=1`), no-op return to origin (no native write),
Escape, stale proof and one Undo per applied gesture are observed. The
user's stock native number-step fallback and production mode are unchanged.
`NUI_TS_MOTION_PRIVATE_STEP=1` exercises the existing certified Step
input controller on a single direct private Cartesian literal: coalesced
repeat, exact source selection, native promise/result barrier, tail
re-resolution in the newly admitted revision, stale proof refusal and
Undo/Redo. It does not admit expression, polar, or complex geometry Step
or change plain native-number routing.

## Demand-driven Source navigation for constructed paths (#3763)

The bounded private read/complete-reference lane now admits direct
polyline, Bezier, arc and through constructions, in addition to the previous
point/offset/segment subset. Admission is shared by the compiler and the
receipt validator. A demanded indexed input roster must retain its actual
order and occurrence, even for repeated or coincident Points. Polyline
closure and ordered segments, Bezier actual knot/endpoint and handle-role
census, and arc center/endpoints/measurement projections are checked against
the same admitted native Worker result. Bezier generated control points are
not independent Source references; their known-value and ordinary/native
parity are tested without running a second geometry evaluation on each
preview. Direct arc center bindings retain the specific consumed Point (also
when supplied by a public Part's caller); through centers belong instead to
their generating invocation. No coordinate-match fallback substitutes one
of those occurrences for another.

Actual Browser tests use repeated/coincident vertices, opposite Part
occurrences, exact public nested members, malformed binding/inspection
rosters, missing interior segment, signed input, near-closed polyline,
zero/full arc and swapped authored Bezier handle lengths. The actual
--selective-read ExtensionMode.Test scenarios with
NUI_TS_SELECTIVE_POLYLINE=1, NUI_TS_SELECTIVE_BEZIER=1,
NUI_TS_SELECTIVE_ARC=1, or NUI_TS_SELECTIVE_THROUGH=1 exercise real
Canvas hit, Copy, F12, source-result inspection, Reveal, complete reference
Pick, exact native write/Undo/Redo and held stale proof rejection. Unused
work is counted. The transient Cartesian/Step proof remains on its
previous narrower topology, including static roster/Step offer checks;
broader private Source observation does not automatically enable those
editing operations or any production selection route.

## Demand-driven native scalar inspection (#3763)

The private Source observation lane also admits native scalar measurements:
`distance`, `angle`, `lineDistance`, `lineAngle`, `pathDistance`,
`tangentAngle`, and `spreadAngle`. The exact Work occurrence owns the successful
synchronous scalar return, not a number-keyed geometry identity. The existing
ordinary scalar role/consumption ledgers and independent spreadAngle census
must agree with the observed value; the lineAngle selector witness is captured
from the actual materialized arguments using the SDK argument parser, and
its selected endpoint must have an admitted tangent. A direct numeric binding
is checked against that exact initializer's instance and return. A public numeric Part member remains a usable deferred value, but is not
a geometry binding path. Generic numeric expression/alias inspection does
not create a scalar-reference identity. No second measurement, extra demand, or new default route is used.

Actual Worker tests cover all seven measurements, repeated memo reads,
equal-valued distinct Part instances, changed and failing generations,
mismatched scalar return/binding/selector/operand ledgers, and a complete
geometry-argument Pick that changes the consumed occurrence but not the
numeric result. The `--selective-read` actual Host option
`NUI_TS_SELECTIVE_SCALAR=1` checks native scalar inspection/copy, real Pick,
changed dependent geometry, Undo/Redo, coincident point choices, and stale
held-proof refusal; the ordinary and private Cartesian motion gate stays
narrow. Scalar values themselves are not Canvas reference targets.

## Demanded direct derived points and polar lines (#3763)

Private observed `polar`, `between` and `polarLine` constructions retain the
actual materialized numeric roles using the same SDK argument parsers as the
native construction (including signed zero and ratio versus distance). No
second native geometry operation is issued. The private receipt compares the
exact numeric role rows and actual consumed Point occurrence; the ordinary
fixed-construction ledger owner also checks `between` and `polarLine` against
the independent native Work invocation census and visible result. A missing
or mismatched operand witness cannot acquire Source authority. The existing
point/path projection and public member ownership stay unchanged; a coincident
external Part is not interchangeable with the selected actual producer.

Actual Browser tests cover signed negative displacement, ratio/distance
placement, negative polar line length, signed zero wire retention, changed
numeric witness, exact equal-coordinate Pick and nested public derived members
from two separate Part occurrences. Unused public geometry is not forced.
`--selective-read` with `NUI_TS_SELECTIVE_DERIVED=1` checks native result Copy
and complete between-point Pick, changed dependent Point and untouched line,
Undo/Redo, overlap menu and stale held proof refusal in real VS Code.
This is a read/reference slice, not private polar/path motion enablement.

## Private read-only station and tangent observations (#3763)

The private demand lane for `onLine` and `tangentOffset` now uses the same
actual materialized input parsers as ordinary construction: exact signed
number and endpoint/curvature selectors, exact consumed Path occurrence
and point summary, existing native geometry result. Its read/Pick capability
is separate from optional station/curve-side drag/Step evidence. On the
private demand recording boundary, omit optional `stationPath` materialization
and tangent-only native result metadata; reject any imported station motion
packet in private read. Ordinary continues generating its existing station
motion evidence. The private Cartesian allowlist is still unchanged; any
future private station motion capability needs its own explicit evidence.

An actual instrumented fixed-fixture Node Worker tests short (4 vertices)
and long (200 vertices) polyline station/tangent operations, comparing
ordinary, unobserved and observed private modes. Ordinary stationPath sees
2 calls with 3/199 materialized segments (one cached path), both private
modes see 0 calls/0 elements, exactly the same actual native dispatch sequence
(8/204) with observation disabled and enabled, and ordinary-identical geometry.
Actual private observed receipt bytes were 8,093/140,669 compared to
unobserved 4,798/82,348. These are work/transport observations, not full
application latency claims. Optional station evidence is absent regardless
of size; the ordinary path budget and existing direct static size bounds
remain, so an over-cap private station packet is rejected rather than used
for motion. Source Worker cases prove distance/ratio/from, reversed path,
angular/default and convex/concave tangent modes, forged selectors/Path
summaries, same-coordinate distinct Pick and changed geometry, and refusal
of ordinary station/curve-side evidence in the private read lane.
The real Host `NUI_TS_SELECTIVE_STATION=onLine|tangent` private read checks
native inspection Copy, actual geometry-argument Pick/UndoRedo and stale
held proof; ordinary station and tangent drag remain separate scenarios.

## Direct path-feature Source observations (#3763)

The private read/complete geometry-argument Pick lane now includes
`intersection`, `commonTangent`, `bezierExtremePoint`, `bezierBulgePoint`.
The bounded materialized constructor witness uses a single exact shape table
for the numeric roles and typed choices (including boolean extensions,
intersection and segment indices, direction, tangent kind/side) of the
admitted direct operations. The SDK reuses the constructor's canonical
argument parsers and captures these values only in observed demand. The
validator derives the inspection roster from the existing geometry-use
contract plus witnessed number/choice roles and checks the actual consumed
Path summary and occurrence, result kind and visible result. A common tangent
also agrees with the same serialized native segment measurements. There is no
second geometry calculation and no scalar/coordinate-derived reference identity
or broader private motion eligibility.

Actual Chromium tests cover default and extended intersections, two indexed
circle crossings, angular Bezier extremes and bulge, a common tangent, exact
option/boolean/role corruption (including sparse input), true repeated public
Part members and an unused failing intersection that is never demanded. A
coincident different Path can be picked without changing the result, but its
actual occurrence cannot be substituted by the former Path in the proof.
Actual Host `NUI_TS_SELECTIVE_FEATURE=1` exercises the feature fixture,
native inspection Copy, F12/Reveal, complete intersection-path Pick (result
moves, original line stays), Undo/Redo, and stale held proof refusal; the
ordinary engine and private Cartesian motion gate stay separate.

## Private joined and extracted path data integrity (#3763)

Fixed `join` and `extract` retain the exact native Work invocation and ordered
consumed path/point occurrences, closed or literal boundary choices from the
materialized SDK parser, and actual extraction station indices/parameters from
the already returned path object. Hidden input occurrences need not have Canvas
rows. Visible joined path summaries, closed state, directed primitive data and
preserved measurements agree with the native output. The private source packet
contains one bounded SHA-256 witness over actual visible complex projections
plus their ordered Work/consumed input custody and publication identity; the
existing Canvas result admission checks it once, never on subsequent Pick or
by running a second native measurement. The opaque Worker has no SubtleCrypto
capability, so the shared synchronous standard digest is checked against
independent Node SHA-256 including block-padding boundaries. It is a consistency
witness within existing authenticated Worker transport, not a replacement for
that authority. Only visible observed complex paths incur the digest; no input
primitive projection is forced for an unseen join.

Actual Worker tests compare ordinary and private geometry, including hidden
paths with identical public summaries but different interiors, altered matching
Work/use rows, repeated/closed and reversed-input joins, all four extract
boundary combinations, actual native extraction stations and a partial Bezier
interval spanning a primitive boundary. Structurally valid interior replacement
that preserves endpoints and public length, modified stations/closed/roles,
missing digest and foreign occurrence are rejected. The real Host
`NUI_TS_SELECTIVE_COMPLEX=join|extract` verifies native inspection Copy,
F12/Reveal, actual complete reference Pick, dependent joined/extracted result,
UndoRedo and stale held proof. This is whole-path Source authority, not per
primitive editable ownership or private station motion.

Instrumented actual Node Worker 4/200-vertex fixture: one visible observed
complex result digest (2,326/16,464 payload bytes, about 1.35/1.76 ms on
this Mac) with observation-disabled and hidden-result digest counts both 0,
identical native dispatch order and 10/206 dispatches, same ordinary geometry.
These are bounded phase observations rather than whole-product latency claims;
no native geometry is repeated or optional station path materialized.

Dynamic `reverse` uses the actual native result kind (segment, polyline,
Bezier, arc or joined/derived path), not a static guess from the function name.
The same visible projection witness covers reversed primitive data; endpoints
swap and native length is retained. Arc center bindings retain the actual
supplied or generated Point occurrence, including distinct coincident centers
from different Part instances. A non-arc reverse has no center binding.
Actual Worker tests cover every kind, modified Bezier controls, exact public
Part field bindings and an actual same-coordinate reference Pick. The real
Host `NUI_TS_SELECTIVE_COMPLEX=reverse` covers Copy, F12/Reveal, complete
Pick, UndoRedo and stale held-proof refusal. Switching to a different Path
also skips the now-unused original line (eight to seven native calls).

Native closed polylines can have distinct last physical and nominal vertices:
near-closure uses a tolerance and signed zero is preserved. Reverse now carries
a constant-size private seam witness read from the existing native source and
result primitives, with no new native call or primitive materialization. It
binds the physical end to the exact prior constructor/reverse occurrence;
closed results use the reversed physical start for both nominal endpoints.
Actual Chromium covers hidden near-closed and signed-zero double reversals,
ordinary equality, and altered or omitted seam witnesses.

## Private offset and endpoint path data integrity (#3763)

`offsetLine` and `extendTrim` use the same actual materialized argument
parsers as the ordinary runtime, including ordered source Paths, signed
distance, directed side, closure and trim-warning option, and the selected
endpoint and target occurrence. The original ordinary construction ledger
validator is shared with the private read lane, not duplicated. Actual
retained and ordinary endpoint results keep the native result kind, generated
arc center occurrence and exact source/target roster. The private bounded
digest covers visible retained and dynamic native data; no new native work or
hidden primitive materialization is introduced.

Actual Chromium compares ordinary geometry with private observation for
open/closed named and positional offsets, hidden source paths, retained
reverse/double reversal and derived join; endpoint edits of segments, Beziers,
joined paths, arcs and retained offset paths; repeated Parts with generated
distinct centers; and same-coordinate reference Pick of exact alternative
source/target. Altered option values or reordered consumed-source witnesses
are rejected. Actual VS Code `NUI_TS_SELECTIVE_COMPLEX=offset|extend` verifies
both themes, native Copy, F12/Reveal and complete Pick/UndoRedo/stale refusal.
The offset fixture drops one unused construction after changing its source.

Actual Node Worker synthetic offset+endpoint+retained reverse+station path
witness: 18 dispatches in both observed and hidden-result runs, unchanged
native dispatch roster on observation off/on; one visible digest (1.22 ms
observed) and zero hidden digest or optional station materialization. This is
a bounded workload observation, not overall operation latency.

Generated endpoint arc centers can feed `between` and `polarLine`. Private
inspection and fixed construction ledger validation use the positively
admitted native occurrence resolver, while the ordinary Source predicate is
unchanged. The detached private Canvas read projection indexes only actual
generated center occurrences; candidate selection uses the current private
plan, and the final edit requires both live admitted Worker proof and the
Host's exact mapped transport roster. Actual Chromium verifies choosing the
generated center or replacing an existing center reference with a distinct
coincident Point, altered provenance refusal, and ordinary refusal of the
private-only generated origin. Real VS Code center fixture covers calculating
the fixed constructor's ratio, Copy/F12/Reveal, selecting a replacement,
UndoRedo and refusing a held stale proof.

## Private multi-result construction observation and aliases (#3763)

`split`, `edge` and `corner` keep their actual ordered Work members and
construction inputs/options; a pair is not a synthetic root geometry.
Local immutable direct geometry/member aliases and public Part field paths
require compiler-resolved source proof and an actual demanded Work projection.
Unrelated values remain cold. Shared authored arc centers retain their actual
origin; distinct generated centers use occurrence-owned member projections.
Reference proposal verification maps those generated centers across current
execution generations by the positively admitted semantic projection, not
allocation-local numeric IDs or coincident coordinates. Missing or incorrect
maps, altered choices, incomplete alias rosters and malformed receipts refuse.

Actual Chromium compares ordinary geometry with private observation for
segments, raw and certified arcs, open/closed polylines, Beziers, joined and
retained offset paths, edge/corner with mixed ordinary/retained inputs, named
aliases and separately public members. It tests complete reference proposals,
including changed allocation order and a wrong coincident center. The existing
ordinary route remains unchanged; private observation is test-only.

Actual Node Worker with a 200-vertex native split: one versus sixteen visible
aliases both dispatch 203 native operations and hash one distinct native data
body. The canonical digest includes every alias path (9,413 versus 13,139
bytes, approximately 1.56 versus 2.42 ms during this run); inconsistent alias
primitive data is refused. This is a bounded digest workload, not total editing
latency. Hidden geometry is not materialized just to construct reference data.

Actual VS Code `NUI_TS_SELECTIVE_COMPLEX=split|edge|corner` passed in both
Dark and Light themes (six isolated Host runs), including Copy, F12, Reveal,
complete Pick, Undo/Redo and refusal of held stale authority after source edit.
The separate `splitCenter` scenario in both themes selects a generated center
from another split result and verifies the actual Source write, changed
measured point, private two-session verification and native Undo/Redo.

## Multi-file explicit-part integration (#3766)

The synthetic files in `test/fixtures/selective-multifile/` retain
independent Face, BodyFront, Hand and Assembly Canvas entries. Face exposes
only its neck; BodyFront imports that reference and exposes only
`seam.joint`; Hand uses the joint without computing BodyFront's private
outline/allowance or Face's eye. The assembly depicts two coincident Body
instances, so geometry equality alone cannot certify a reference.

The direct real Worker/native trace compares each private preview against
a fresh ordinary preview: 3/5/5/16 demanded constructions for Face/BodyFront/
Hand/Assembly respectively, versus 4/7/9/21 eager calls, with identical
geometry and independently checked actual work. The actual isolated browser
session checks partial→whole→partial authority retirement, exact occurrence
and inverse navigation, private member rejection, coincident candidate
verification (wrong instance refused despite equal geometry), imported source
revision changes, and an unrelated dynamic export outside Hand's import
closure. This does not establish per-export admission in the same source file.

The separate `--selective-multifile` actual Extension Host scenario uses
the same unmodified fixture files in an isolated workspace subdirectory.
Ordinary and test-only private views for every entry must agree. Native
mouse overlap selection and Copy distinguish the coincident instances;
F12 and Reveal resolve the exact imported producer and prior instance, and
Alt+Enter/Enter writes only the selected reference. The test saves and
undoes that source edit, updates and saves the imported joint while Hand's
Canvas is active, reopens the whole and partial previews, then restores the
original import. Run both themes. This is a bounded integration witness,
not default activation, all-topology capability admission, or a complete
#3766 workflow/performance acceptance.

## Private calculated-shape Reveal (bounded first stage, #3763/#3765)

For a uniquely statically invoked root Part, direct local `point` and
`offset` declarations already demanded as dependencies may have their
actual computed shape captured without drawing it. The real private
publication must match the binding cell read, unique root frame, producer
and actual source inspection, and the existing computed-shape validator.
A missing/forged/duplicate receipt provides no overlay authority.
Neither the request nor capture forces any cold cell. The ordinary
computed geometry receipt remains separate from ordinary geometry
selection and returned membership: this private overlay is likewise
never a `SourceOutput`, public ref, ordinary selection, drag or Pick
candidate. An alias, repeated/ambiguous Part or cold declaration is
not admitted by this stage. Existing Escape, revision and Pick startup
retire the temporary overlay without changing the ordinary selection.

The actual isolated Worker witness compares the demanded hidden point
and offset against a fresh ordinary computed-shape oracle, rejects
a statically repeated but unread sibling, cold/alias declarations and
malformed/wrong-occurrence receipts, and checks the actual Canvas candidate
projection cannot include either unreturned point. Independent native
dispatch instrumentation compares capture enabled/disabled. No added
native construction is permitted.

A subsequent explicit cold Reveal requires its own sealed target-only
demand root and validated publication with current source/instance
custody; it must not reclassify a cold initializer as ordinarily drawn,
force unrelated geometry, or use an eager fallback. This stage does not
complete that capability or authorize default selective admission.

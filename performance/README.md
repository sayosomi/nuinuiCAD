# Benchmark comparison foundation

This directory contains the shared, host-neutral benchmark contract for the
production VS Code capture path and compatible benchmark results. It defines
the protocol, scenario and metric names, result schema, statistics, comparison
behavior, and fixed `.nui` workloads. Passive production timing instrumentation,
sample correlation, raw timing capture, the host-neutral protocol runner, and
VS Code capture orchestration live in `src/performance/`. The Node launcher and
result file IO live in `scripts/performance/`.

## VS Code capture

Run a local VS Code capture with a fixture from the current manifest:

```text
npm run bench:capture:vscode -- \
  --fixture <fixture-id> \
  --output <result.json>
```

An optional prior result can be supplied with `--baseline <result.json>`. A
capture does not require a prior result. When supplied, the baseline may target
either `vscode` or the explicitly historical `tauri` result target; it is only
a same-machine, coherent-render-surface comparability guard and is not fixture
authority or mandatory Tauri provenance. Fixture ID and hash authority
come from the current manifest and capture input.

Available fixture IDs are `interactive-medium-v5`, `interactive-large-v5`,
`dependency-chain-250-v4`, and `dependency-chain-1000-v4`. Each capture runs
5 warm-ups and 21 measured trials for `source-edit-v1`, `point-drag-v1`, and
`bezier-handle-drag-v1`. The source edit changes `benchOffset` from `6` to
`7`; the drag scenarios use one production DOM pointermove with their
manifest-defined CSS-pixel deltas.

The VS Code capture builds/uses the VS Code extension and the persistent
Extension Host / Node stdio path into `rust-evaluator`'s `evaluation_stdio`
binary. Keep the benchmark window at a fixed size and device-pixel ratio for
the complete run; within-run render-surface or DPR changes fail the capture.
The output JSON is hardware- and environment-specific, so baseline result files
are not automatically committed to the repository.

## VS Code Canvas-open capture

Measure from the Extension Host immediately before opening a Canvas panel to
the validated acknowledgement sent after current graph-backed geometry is
drawn and the next Webview `requestAnimationFrame` callback runs:

```text
npm run bench:capture:vscode:open -- \
  --fixture single-root \
  --smoke \
  --output /tmp/canvas-open-single-root-smoke.json

npm run bench:capture:vscode:open -- \
  --fixture imported \
  --smoke \
  --output /tmp/canvas-open-imported-smoke.json
```

The committed `canvas-open-v1` fixtures cover a large single-root drawing and
a saved import/Module graph. Smoke mode captures one independent cold launch,
then primes one persistent host, reopens once for warm-up, and reopens once for
measurement. The default repeatable run captures 5 independent cold launches
and 21 measured warm reopens after 3 warm-ups. Cold sample count, warm-up count,
and timeouts can be changed with `--cold-samples`, `--warmups`,
`--warm-samples`, `--panel-timeout-ms`, and `--host-timeout-ms`; repeatable warm
runs require at least 21 samples. Use `--fixture`, `--output`, and optional
flags as shown by the capture CLI.

The capture builds the release Rust evaluator and records its SHA-256, launches
isolated VS Code windows with the production Extension Host/Webview path, and
cleans only its own profiles and temporary workspaces. Host-observed elapsed
time remains the primary metric with its existing Extension Host boundaries.
Schema version 2 adds raw Host and Webview milestone evidence and per-sample
process-local durations. Host durations use the Extension Host monotonic clock;
Webview durations use the Webview monotonic clock. Their timestamps are never
subtracted across processes. Evidence is correlated to the accepted run, panel,
document version, Source revision, graph revision, and Rust request where each
identity is available. Missing, preexisting, unknown, and invalid phases are
counted separately rather than filled with zero.

The output includes p50/p95 and valid, missing, unknown, preexisting, and invalid
counts per phase for cold and warm samples. Phase spans can overlap, so their
medians do not add up to the primary elapsed-time median. `host.graphBuild` is
`preexisting` when a current graph was already prepared at panel-open; that work
is not charged to the warm open. Webview Source replacement is timed
synchronously from receipt through the existing replacement/compile operation.
Rust enqueue-to-send, send-to-response, and response-to-current-ready are
separate observations. `webview.rustReadyToProductionDraw` ends at the
production Canvas draw callback; the following draw-to-rAF span is reported
separately and is not physical display scanout. Correctness and capture validity
gate a result; there is no latency pass/fail threshold. Result files are
machine-specific and should be kept outside the repository.

## Official protocol

Each scenario uses 5 warm-up runs followed by 21 measured trials. Raw samples
are milliseconds. The result stores nearest-rank `p50`, `p95`, and `max` values;
for `n` samples, percentile rank is `ceil(n * percentile)` and the zero-based
sample index is `rank - 1`.

All samples must be finite and nonnegative. Warm-up samples are never persisted
to a result file.

## Frame completion

The end of every `*ToFrameMs` metric is not a physical display paint. It is the
first `requestAnimationFrame` callback scheduled after the production Canvas
draw corresponding to the measured mutation has completed. A stale evaluation
result must not close a sample.

## Scenarios

`source-edit-v1` starts from the settled fixture state and changes the
`benchOffset` literal from `6` to `7`. The fixture must be settled before the
timed action begins.

`point-drag-v1` uses `Benchmark::DragPoint`. Pointerdown and drag setup are
outside the timing window. The timed action is one pointermove with a delta of
`(12, 8)` CSS pixels; pointerup and reset are outside the timing window.

`bezier-handle-drag-v1` uses the `start` handle of `Benchmark::DragCurve`. The
timed action is one pointermove with a delta of `(12, -8)` CSS pixels. Setup,
pointerup, and reset are outside the timing window.

Every warm-up and trial follows this lifecycle:

```text
exact fixture initial state → settle → one deterministic action
→ matching action frame completion → sample → reset
```

## Fixtures and versioning

The files in `fixtures/` are dedicated benchmark workloads and are not part of
the existing DSL fixture directory. The medium workload runs its four generated
geometry declarations 50 times; the large workload runs them 250 times. The
dependency-chain workloads run one loop iteration containing an explicit,
source-ordered chain of 250 or 1000 cheap offset-point declarations. The first
point depends on `benchOffset`, `Benchmark::DragPoint`, and
`Benchmark::DragCurve#length`; each later point depends on its immediate
predecessor.

The superseded interactive v1 source files retain their historical fixture
identities while their source headers follow the supported `nui 1` baseline.
The active v5 interactive and v4 dependency-chain fixtures preserve their
workloads and geometry dependencies using pure namespaces. The prior v4/v3
fixtures and their predecessors remain byte-identical historical
inputs; their IDs and hashes are not reused for the active fixtures.

`fixtures/manifest.json` records the exact UTF-8 SHA-256 hash and benchmark
anchors for each workload. If fixture content or workload changes, create a new
fixture ID such as `interactive-medium-v5`; do not update only the hash while
keeping the old ID.

The manifest describes stable benchmark inputs. Result validation intentionally
does not restrict `fixture.id` to this manifest so future results can describe
an arbitrary `.nui` file.

## Result comparison

Comparison requires identical schema version, fixture ID and hash, protocol,
machine description, render surface, scenario IDs, and metric IDs. Target,
capture time, build metadata, and webview user agent are host-specific and are
not compatibility keys. The comparison reports baseline and candidate `p50`,
`p95`, and `max`, plus candidate/baseline `p95` ratio. It does not apply a
performance threshold or emit a PASS/FAIL decision. If baseline `p95` is zero,
the ratio is `n/a`.

### Native Canvas release research (in progress, #2230)

Unlike the existing drag scenarios, native release measures from pointerup,
not pointermove. A successful sample needs the Host's authoritative Source
update, its matching commit acknowledgement, the corresponding import graph
and Rust result, and a matching current, non-projected formal draw plus the
following animation-frame callback. The frame callback is not display scanout.
These events are measured on one Webview clock; Host and Rust durations must
be reported separately, not subtracted across clocks.

The separate `native-canvas-release-v1` result retains raw warmup, measured,
failure and timeout records. Smoke and incomplete cases do not publish p95.
GUI-free harness evidence is labeled separately from a VS Code development
host capture. For the fixture matrix, use the small release document, the
unchanged medium/large v3 documents, and a large imported fixture made from
the existing 256 Panel instances plus the small release group. Hash the root
and each saved dependency. All cases target the coordinate point, the offset
point with its original `from` reference, and the Bézier start handle.

On a machine that can launch an isolated VS Code Development Host:

```sh
npm run bench:capture:vscode -- --native-release --smoke --fixture release-small-v2 --output /tmp/release-small-smoke.json
```

Omit `--smoke` for five warmups and 21 measured trials per target. The launcher
requires a clean checkout, a Rust release binary, and an output file outside
the repository; it does not overwrite a prior result. Use a supported display
environment without operating your normal VS Code instance. An incomplete run
retains any raw evidence reported by the Host but exits unsuccessfully. The
GUI-free smoke tests exercise the production Webview and renderer with a
simulated Host; the optional prebuilt Rust binary crosses persistent stdio but
does not make these results native VS Code timings.

The optional `host` evidence reports authority/patch preparation, editor apply,
native change and graph publication from the Extension Host clock. Identified
Rust requests report time to dispatch and Node-to-Rust-to-Node stdio round
trip (including IPC and evaluator work, not Rust CPU time). A reused response
or a root-only request without the exact graph identity does not get a
fabricated send interval. Do not subtract these durations from Webview events.

The synchronous Webview spans are scoped only to pointerup: normal application
work is not recorded. Mutation spans contain their nested patch/compile spans
and must not be added together. Imported mutations distinguish module patch
generation and canonical compile; the root-only model commit is a combined
interval. No timer is inherited by a delayed Rust response.

For the separate, GUI-free component comparison with a prebuilt Rust release
binary, run the optional graph/Rust matrix:

```sh
NUINUICAD_RUST_EVALUATION_BINARY=/path/to/release/evaluation_stdio \
NUINUICAD_RELEASE_MATRIX=1 npx vitest run --disableConsoleIntercept \
  src/performance/nativeReleaseFixtures.test.ts -t 'GUI-free graph/Rust matrix'
```

Each machine-readable `NATIVE_RELEASE_MATRIX` line is one fixture/target pair
with five warmup and 21 measured records. It uses freshly assembled graphs and
a persistent Rust process, with exact independent geometry assertions. The
graph/compile, Rust preparation and stdio segments are component measurements
only: no native editor, pointer event, formal draw, or display is timed by
this matrix. The normal suite does not run these optional repetitions.

## Paired legacy / TypeScript synthetic opening smoke

The S1 comparison tooling uses the existing imported Canvas-open fixture
(256 Panel instances, 1024 authored geometries) and a separately generated
TypeScript equivalent. Both sources have independent exact graph hashes and a
fixed independent oracle for every named point, segment and cubic control
point. The legacy current-frame tracker optionally keeps all prime/warmup
witnesses. The TypeScript capture-only observer confirms the actual ordinary
accepted draw survives the next animation frame and the Host still owns the
current document/version/graph. Neither changes normal execution or admits
geometry to the application.

On the calibrated Mac, build the exact same clean extension revision for both
routes and use verified release native/WASM artifacts. Then run an **isolated
correctness smoke only**:

```text
./node_modules/.bin/tsx scripts/performance/capturePairedVscodeOpenSmoke.ts \
  <new-result-directory> <VS-Code-app-executable> <verified-release-evaluation_stdio>
```

The launcher records the exact installed app identity without launching the
normal profile, writes the fixed fixture/operation/environment manifest and
uses separate owned profiles. It captures one cold first panel, one warm
first panel, one warm-up and one warm reopen on each route. The predeclared
Mac viewport is 423×677 CSS/backing pixels at DPR1 (distinct fixed outer
content sizes for different shell chrome); actual surface mismatch fails.
All raw paired evidence and failures remain in the new result directory.
The smoke never reports representative percentiles or physical scanout.

The paired smoke also exercises the same actual native unsaved Source edit
in both engines: the currently open panel is retained, the Source editor
replaces only the fixed Panel000 x value, and the exact document change
and native success are verified. The legacy capture re-arms its existing
current-frame observer in that panel, waits for the installed observer
before input, and records first production draw for the exact new document
version (which may not yet be current), Source commit, native result and
the independent oracle-checked current next-rAF. TypeScript observes the
actual ordinary invalidation paint and current accepted frame for the same
edit version. On both sides precisely four named geometries change, and the
unsaved buffer hash changes while disk bytes remain unchanged. These are
correctness/protocol witnesses, not representative latency distributions.
The existing legacy store-only benchmark is not used as a native Source
substitute. The full paired sample cohort and further #3674 scenarios
remain separate.

A correctness smoke may use an explicitly pinned same-candidate build on a
recorded protected base. A representative same-protected cohort must pin both
routes to the same actual protected source SHA and extension artifact; an
intentional historical-release comparison is a distinct pinned cohort and
cannot be silently mixed with it.

The comparison CLI accepts normalized capture evidence only with the same
predeclared same-protected/same-candidate-smoke/historical cohort, exact
per-side source/extension/Webview/runtime artifact pin, source/geometry/frame/version/operation and
environment identity, complete matching sample cohorts, and explicit
observed/unavailable metric counts:

```text
./node_modules/.bin/tsx scripts/performance/compareVscodeOperations.ts \
  <manifest.json> <legacy.json> <typescript.json> <new-report.json>
```

No threshold or retry-based exclusion is introduced. Backend-specific
counters and missing phases are not interpreted as zero. Raw captures must
come from the actual certified Host adapters; the comparison layer is not
itself an execution or frame authority.

The legacy opening capture's existing configuration excludes the
reference-Pick graph-reuse lane. The paired same-panel native Source re-arm
preserves the existing ordinary graph delivery/evaluation reuse path rather
than carrying the opening-only exclusion into the edit. Do not extend the
opening tracker to Pick measurements by silently disabling normal Pick
reuse. Native live Source and Pick adapters must preserve their normal
authorization/evaluation paths. For opening, the extra artifact counters
count logical transmitted WASM payload bytes/reference events or actual
Worker request/response events, not estimated serialized IPC wire bytes or
geometry row counts.

### Paired opening measurement cohort

After the capture driver itself is on protected `main`, build the exact clean
revision (release native evaluator and WASM, extension and both Webviews).
On the same otherwise idle Mac, with no concurrent builds, tests, other
benchmark Hosts, or user interaction with the isolated windows, run:

```text
./node_modules/.bin/tsx scripts/performance/capturePairedVscodeOpenSmoke.ts \
  <new-output-directory> <VSCode executable> <verified release evaluation_stdio> \
  --measure-opening
```

This mode refuses a candidate, stale local main, or historical comparison:
`HEAD` must equal the current remote protected main at preflight. It pins the
actual artifact bytes and source identity before launch and checks them again
for every Host. The comparison manifest and Host journal declare the entire
order before execution. A and B are legacy and TypeScript, respectively:

- Five process-cold pairs, ordered AB, BA, AB, BA, AB. Each first panel has its
  own new VS Code process, isolated profile/extensions and workspace; no
  claim is made about clearing the OS filesystem cache.
- Warm order BA: one new persistent Host per side, one first/prime panel,
  three warm-up reopens and 21 measured reopens, with actual production
  current frame admission for each. The single prime is retained as a raw
  observation; no p50/p95 or ratio is calculated from n=1.
- The independent cold-panel sample also records driver monotonic launch to
  successful result-file receipt as `driver.launchToResultReceipt`. This
  includes Host startup and runner polling, is not a direct scanout timestamp,
  and is reported separately from Extension Host panel-open to current next-rAF.
  No subtraction across clocks or warm compound-run duration as a per-panel
  metric is performed.

Both sides must match the predeclared actual render surface, source and
geometry oracle, every sample identity and count, and observed current
frame. Only complete comparable cohorts produce `opening-distribution.json`.
The raw Host prefix, partial failure/status/progress, unchanged disk sources,
per-Host driver timing, and `host-journal.json` are retained. Any failed or
refused Host stops the cohort and leaves remaining planned Hosts explicitly
unattempted. There is no retry, missing-slot substitution or timing-based
exclusion; a failed or interrupted cohort does not yield a partial performance
claim. Statistics are nearest-rank from the fixed sample counts. Backend
phases/counters that cannot actually be observed remain unavailable.

The opening measurement includes **zero** native Source edits. The native
Source cohort below is distinct; part switches and the remaining S2 and
practical-pattern comparisons are not measured by the opening-only driver.

### Paired same-panel native Source cohort

Use the same command and exact protected build/environment requirements as
above, with `--measure-source` instead of `--measure-opening`. There is one
persistent Host per side, fixed order legacy then TypeScript. The first panel
and one reopen establish the same current initial state before the timed
operations and are retained as setup-only observations (n=1, no distributions).
There are 3 warm-up and 21 measured forward edits per side; every forward
edit has its own explicit reset immediately after it. `--smoke-source-cycles`
uses 1 warm-up and 2 repeated forward/reset cycles, permits a pinned candidate,
and emits only correctness evidence. `--verify-source-plan` uses all 48 forward/reset operations per side on a pinned candidate, still correctness-only, to validate the bounded whole-Host lifecycle beyond one frame deadline. The driver and legacy result observer share the plan-derived Host budget; each current-frame timeout remains unchanged. The original no-flag one-edit smoke
continues unchanged.

Each cycle uses the actual VS Code native editor edit route in the same
already-open panel: A→B (`Panel000.x` -180 to -179), one exact native event,
version increment, current graph/geometry and next-rAF. The native reverse edit
B→A restores the original unsaved buffer outside the measured forward interval,
with its own one-write, version increment, current accepted frame and distinct
operation identity. Both Hosts use the same independent named geometry oracle
(including all affected and unaffected shapes, both Bezier controls and known
derived TS endpoints) before allowing the next native input. No forced save,
Canvas reopen between cycles, stale geometry or old store-only commit path is
used. The same original panel and consecutive document versions must survive
every forward/reset operation. Exact disk bytes remain unchanged. The Host
journal, source oracle, partial failures and complete raw resets are retained;
failed reset or broken predecessor invalidates the forward cohort rather than
being replaced or excluded. The existing per-operation safety timeout is
unchanged; the whole-Host budget includes the predeclared number of additional
bounded operations. No latency threshold is introduced.

Only forward-edit milestones and counters enter `source-distribution.json`
statistics (warm-ups excluded); setup and reset observations remain raw with
independent correctness checks and no reset timing statistics/ratios. The
comparison manifest records both roles and exact alternating order; missing,
failed, wrong-version, wrong-geometry or reused-frame resets invalidate the
forward result even when the forward writes alone appear correct. This does
not measure native keyboard repeat, drag, Pick, part switches or the remaining
practical comparison.

### Paired native Cartesian drag cohort

This is a separate ordinary Canvas operation, not the private selective
motion route or a synthetic DOM drag. It uses the same imported 256-Panel
background plus a root-authored Cartesian point, dependent line/Bezier,
curve station and distant dependent shapes (1,031 named geometry rows).
Both sides use the same independent coordinate/curve oracle and actual
canonical Source document. The setup verifies the exact same rendered
surface and viewport, the real per-renderer focus owner and its workbench
and Webview focus chain. TypeScript additionally requires the existing
accepted current ordinary Source scope and active interaction epoch
at both real owners, with no pending local activation ownership. This is
ready-state measurement, not a claim about first-gesture focus recovery.
Fractional DOM layout bounds are retained separately from the renderer's
logical client size. No focus is restored while a
native pointer is held.

```text
./node_modules/.bin/tsx scripts/performance/capturePairedVscodeNativeDrag.ts \
  <new-output-directory> <VSCode executable> <verified release evaluation_stdio> \
  --smoke-cycles
```

The candidate cycle smoke uses one persistent isolated Host per engine,
one actual Escape control each, then one warm-up and two measured-role
correctness cycles per engine; it emits no statistics. The no-flag smoke
runs only one native release/Undo per engine; `--diagnose-typescript` is a
one-side correctness diagnostic, not a paired result. The previous
`capturePairedNativeDragSmoke.ts` entry point calls the same owner.

For representative measurement, use `--measure-cartesian` on the exact
current protected `main` with the verified release artifacts and otherwise
idle Mac requirements above. The predeclared schedule is two independent
native Escape controls (legacy then TS) followed by 3 warm-up and 21
measured release/Undo cycles per side, alternating AB/BA order. Both
persistent Hosts retain the same actual Webview and canonical native Source
document throughout. Each persistent gesture offers 60 native Chromium `Input.dispatchMouseEvent`
commands on one isolated workbench CDP session, at absolute 50ms driver
intervals without awaiting earlier acknowledgments. This is the underlying
Playwright Mouse native input route, not DOM event synthesis. The driver's
physical CSS coordinates are the actual page-space Canvas rect origin plus
the renderer's exact logical viewport transform; native pointer observations
must match the ordered planned stream and final position. The driver awaits
all known acknowledgments before a fixed 1s hold and actual end-position
release, never replaying uncertain transport. The single diagnostic/smoke
entry keeps the original sequential Playwright Mouse transport. Both engines
receive the same intended offered recipe, **not an assumption of equal
realized input delivery**. Actual offered span, renderer-delivered span,
coalesced moves, planned-to-send/ack and send-to-ack lag are retained and
reported separately. There is no product evaluation wait per movement, no
replacement of refused input and no performance threshold. Release requires
one exact native Source write, current formal next-rAF and exact native
Undo restoration before the next slot. Escape is a separate zero-write
control with actual current restored geometry and a 1s post-restoration
observation window, never a measured latency sample.

The raw evidence distinguishes a complete dependent advancing paint from
partial projections, duplicates and unbound stationary redraws. No later
pointer may relabel an earlier Worker result. A genuine release-phase
projection is not the final current source frame; stale or regressing
publication refuses the cohort. First advance and longest movement gap use the first delivered move as
origin; in-stream vs post-last-move hold advances are separate. Actual
last-move-to-matching-motion-frame (stream/hold/late preview), release-to-Source notification and
release-to-current formal frame use the Webview clock; Host request-to-write
uses only the Host clock. No cross-clock subtraction or physical scanout
claim is made. Zero complete advances is an observed outcome, not a zero
latency; unavailable first/last-match metrics stay null with separate
availability counts. Per-trial and pooled offered-dispatch lag summaries
explicitly name their sample units. The test-only passive painter/geometry
normalization and evidence overhead remains instrumentation; no claim of
uninstrumented operation throughput is made. TS motion-frame Part trace and retained Worker
request/response counts are actual observations; unobserved legacy Rust,
native construction and IPC-byte counters stay unavailable. In persistent
capture, redundant test-only full-frame IPC is suppressed (the ordinary
product does not send it), while actual painter and Worker receipts remain.

`manifest.json`, `journal.json`, per-slot Host/Source/browser/focus evidence
and `completed-results.json` are retained. The manifest pins the exact
offered pointer count, interval, hold, target and world displacement, and
predeclared warmup/measured attempt counts. Geometry is stored as lossless
ordered content-addressed chunks, retaining every observed distinct byte
sequence and verifying reconstruction before any distribution. A failed,
refused or unattempted slot, wrong panel/version/geometry, failed Undo,
changed build or evidence digest prevents statistics. Only complete
protected measurement emits `statistics.json`; candidate smoke does not.
This cohort is Cartesian drag only, not the separate locked-angle Bezier,
part switch, Pick or practical-pattern comparisons.

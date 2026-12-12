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

Available fixture IDs are `interactive-medium-v4`, `interactive-large-v4`,
`dependency-chain-250-v3`, and `dependency-chain-1000-v3`. Each capture runs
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
The active v4 interactive and v3 dependency-chain fixtures preserve their
workloads and topology while using `#length` for the geometry measurement.
The previous v3 interactive and v2 chain source bytes remain as historical
inputs; their IDs and hashes are not reused for the active fixtures.

`fixtures/manifest.json` records the exact UTF-8 SHA-256 hash and benchmark
anchors for each workload. If fixture content or workload changes, create a new
fixture ID such as `interactive-medium-v4`; do not update only the hash while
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
npm run bench:capture:vscode -- --native-release --smoke --fixture release-small-v1 --output /tmp/release-small-smoke.json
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

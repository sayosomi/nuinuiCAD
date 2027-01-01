# Testing and quality

Follow the repository-wide [AGENTS.md](../../AGENTS.md). This document owns
test design, evidence, and maintenance. [Verification](VERIFICATION.md) owns
required local and CI gate selection and integration.

## Test ownership, evidence, and lifecycle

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

## Full Node shard balancing

The six normal Full Node jobs may opt in to the weighted Vitest sequencer with
`NUINUICAD_WEIGHTED_FULL_NODE=1`. It changes only the assignment of already
discovered `TestSpecification` objects to the requested shard. It preserves
each project/pool/path identity exactly once, keeps Vitest's normal sorting,
setup and environments, and is not used for changed-test, parity, lifecycle,
benchmark or dedicated runtime executions.

The checked-in `scripts/ci/full-node-shard-weights.json` is a scheduling hint
with provenance from actual protected CI JUnit per-file durations, not a
correctness criterion or a performance gate. Unmeasured and new files receive
a conservative default weight and still execute. Stale entries do not add
tests; malformed weights, duplicate discovered identities or invalid shard
boundaries fail explicitly. Update weights from a fresh complete protected CI
census when the suite changes materially. Compare actual wall-clock, longest
job and total runner time with the same full case roster; estimated time sums
alone are not evidence that CI became faster.

## Runtime publication evidence for edits

The production evaluator is Rust. Keep cross-kernel parity verification as
independent development evidence, not a substitute for source authority,
identity, impact, retention or the operation's postcondition. Do not remove an
existing admission check until its replacement proves the corresponding
safety property.

The runtime-publication field inventory classifies every wire/result field.
Use exact finite comparison for same-request native replay and retained
publications. A replay can establish consistency, not authenticity: a
consistently forged pair can repeat. Test raw duplicate/malformed data,
optional presence, stale/replaced requests, input/result mutation, missing
compiler-owned occurrences and independently forged frames. The operation
must still establish its specific semantic result before a source write.
Registered interaction regressions should reach confirmation, actual source
edit, reevaluation and native Undo/Redo, not stop at candidate publication.

The explicit native edit-proof transport records the correlated stdio
request and response at the owning Rust process. A different or retired
process, a substituted result, and post-receipt mutation must not qualify
as the same observation. Ordinary Canvas evaluation does not retain these
extra receipts. Transport custody cannot establish that the kernel computed
the correct semantics; use the compiler-owned publication census and the
operation-specific proof. The static census currently checks drawable,
preview, immutable geometry-value, visibility/evaluation, and Module-base
publication channels; dynamic control, scalar-version and transformation
stage obligations require their separate canonical evidence. An unsupported
census is not a successful complete proof.

### Reference Pick confirmation coverage

Reference Pick admission, candidate publication, confirmation, source mutation
and reevaluation are separate boundaries. A successful opening is not a
successful confirmation. A graph-bound confirmation must carry the
request-local native publication proof through the final source/version,
saved-dependency and editor-focus checks. Rejected, canceled, stale and
duplicate confirmations must not write Source. A changed target produces one
literal, exact-range native editor transaction, with native Undo and Redo.

The registered Host construction matrix derives ordinary and structured roles
from the compiler construction inventory. The full Node CI lanes enable
`NUINUICAD_PICK_NATIVE_ALL_SCOPES=1`: every ordinary role is tested occupied,
marker and physical blank at the file root, nested namespace, Example,
saved-import file, and static Module owner. The default local focused matrix
keeps every root role and separately exercises each distinct scoped proof
family; use the same flag for full local migration/regression audits.
Generated head numeric fields follow the generated declaration registry.
Structured arrays and knot leaves, builtin measurement signatures and
ordinals, immutable values, generated members, Module calls/exports,
transformation checkpoints and numeric properties have corresponding typed
owner and registered confirmation fixtures. Distinguish an unsupported
authoring state by its explicit source rule; never count an unavailable
candidate or a compiler-only assertion as a successful native write.
The typed numeric vacancy projection handles a whole empty numeric cell or
one missing final scalar operand in ordinary drawing declarations, numeric
constants, generated copy heads and a resolved Module formal of type
`number` (#3019). A multiline enclosing cell still owns one exact contiguous
reference operand. Verify local/saved callees, multiple authored occurrences,
both orders of numeric and geometry sibling edits, and unchanged sibling
bindings. Invalid scalar types or malformed expressions outside this exact
vacancy contract (including standalone numeric `<?>`) remain unsupported;
an unproved target must never fall through to a different Source field or a
pinned-Canvas automatic write.

Use legitimate and adversarial real native frames. In particular, anonymous
transformation checkpoint keys contain physical positions: compare existing
checkpoint publications by their unique authored producer and runtime
occurrence. A retargeted recipe can legitimately rejoin an earlier
checkpoint's downstream reader; seed the exact changed reader, not the
preceding construction or the entire geometry owner. Test a compensated pair
of later effects that leaves the final geometry identical but alters an
unrelated intermediate checkpoint. Also retire the owning native process
between confirmation proof and the last editor-focus/readback check; no
Source mutation may follow.

Real-pattern acceptance is an additional isolated check against current
saved dependencies, not a substitute for synthetic registered regression
coverage. Keep private pattern data and absolute paths outside the product
repository.

## Dedicated TypeScript runtime verification

The direct geometry WASM suite and SDK/runtime `node:test` suites are distinct
from the ordinary Vitest shards. Do not rename them into Vitest discovery or
replace the real native/Worker path with mocks. On related SDK, runtime, Rust,
workspace configuration or dedicated CI changes (and unknown diffs), CI builds
one real WASM artifact and records its digest and tested checkout/tree. The
required CI aggregate checks both the build and all dedicated matrix lanes.

The dedicated runner discovers `node:test` suites and checks the explicit
lane roster against that census. The expensive source-worker and retained-reuse suites are partitioned by
unique literal test names; the other files run unfiltered. Each lane must
execute all assigned suites with nonzero passing tests, no skips, failures,
cancellations or TODOs, and a complete matching result record. Chromium lanes
launch the real sandbox-enabled browser. The native SDK comparison additionally
uses the independent native evaluator executable with the same generated Cargo
lock as the WASM build. Keep existing Vitest shards and lifecycle/parity checks.

For a local dedicated lane, install Node dependencies and the WASM Rust target.
Generate the ignored Cargo lock before the first locked build, then build the
actual evaluator as described in the SDK README:

```sh
# The repository ignores Cargo.lock; generate it before the locked first build.
cargo generate-lockfile --manifest-path rust-evaluator/Cargo.toml
export CARGO_TARGET_DIR=/absolute/task/target
cargo rustc --locked --manifest-path rust-evaluator/Cargo.toml --lib --release --target wasm32-unknown-unknown --crate-type cdylib
export NUI_GEOMETRY_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"
node scripts/ci/runTypeScriptRuntime.mjs native /absolute/task/native-results.json
# Available lanes: native, worker, reuse-large, reuse-a, reuse-b, edits,
# demand, source-worker-large, source-worker-a, source-worker-b.
```

Use a new task-owned output path each time. For a browser lane, use a local
sandbox-compatible Chromium installation (optional `CHROME_BIN`); never relax
the browser sandbox to make a test pass. The JSON result names actual test cases,
counts, durations and the WASM digest. A local lane result is not a substitute
for the actual required CI results for the proposed integration commit.

## Performance verification

Performance measurement is optional by default for ordinary features, fixes,
and maintenance. Do not require baseline/candidate timing, memory, CPU,
exhaustive work counts, dedicated large fixtures or performance-only tests,
repeated benchmarks, native-host captures, or profiling solely for performance
verification. If omitted, record **not measured** when reporting performance;
it is neither a pass nor a failure and does not block completion by itself.

For a performance improvement, independently verify the intended structural
change and continued correctness and safety through code inspection and the
necessary focused regression tests. For example, an existing production-path
test can prove that redundant work no longer occurs; an additional benchmark
or broad work-count matrix is not required. Do not shift the same work to a
different owner, event or background task, or count stale results as correct.
If performance measurement or causal evidence is itself the deliverable,
define the minimum evidence in the individual Task. Preserve any explicit
measurement gate in an existing Task until its contract is revised.

Keep functional and safety requirements, including exact target identity,
single-write or 0/1 call constraints, stale/cancel behavior and required
race or lifecycle repetitions. These checks are not optional performance
measurements. Preserve existing test coverage and product performance design
constraints. Report actual performance regressions or failed checks with
their conditions; do not relabel a measured failure as not measured, discard
inconvenient cases, or weaken the existing test to obtain a pass.

## Test and fixture retention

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

Optional reusable testing skills may help apply these rules, but no named
skill, model, harness feature or local installation is required.

### Native plain Source Step versus certified geometry motion

For changes to TS Source numeric Step routing, execute the isolated Japanese
VS Code host test at scripts/vscode/runNativeSourceStepHostTest.mjs
with Node after building the extension and the exact WASM. The test injects
physical key events on the actual Source editor (initial hold-shaped delay
and repeated events), before opening Canvas and again with an accepted Canvas.
Assert every expected native edit, final value and exact displayed geometry,
and report first Source response and final render time. The test observer
establishes focus and observes actual state; it does not execute the Step
command for the measured key events. Native Palette and Source context menu
tests remain required for those distinct entry paths.

The certified geometry-motion scenarios in testTypeScriptCanvasHost.cjs
retain their independent internal transaction checks through the explicit
Test-only testTsCanvasCertifiedStep input. These are not evidence that
a plain Source keyboard route went through that transaction. Ordinary
Source numeric Step uses the native editor, and the reference/drag/choice
product paths keep their own real Host evidence.

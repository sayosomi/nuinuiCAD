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

## Performance verification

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

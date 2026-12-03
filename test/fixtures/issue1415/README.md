# Issue #1415 — scalar metamorphic Stage 1

## Active regression (#1866 Slice 1)

The production-path test uses fixed historical IDs selected for different graph
shapes, transformations, and binding paths. It uses the existing fast-check
seed and native shrinking for each pair, without a matrix or a source-budget
gate. Each source goes through the canonical compiler, typed graph and
projections, TS reference evaluation, and one persistent production Rust
stdio child. The independent BigInt interpreter checks values beyond agreement
between the two evaluators. The suite also executes the three fixed #1535
bare-equals/parenthesized controls (each evaluates to `1`).

| Active IDs (native replay seeds) | Why retain them |
| --- | --- |
| R1-a-00 (141600), R1-a-03 (141603) | Short and extended forward-reference chains, declaration reordering, mixed arithmetic; observed root results −4 and 11. |
| R2-a-00 (141700), R2-a-02 (141702) | Shallow and extended fan-out with shared prerequisites and rejoin, declaration reordering; the longer form adds a dependent tail. |
| R1-b-01 (141601), R2-c-04 (141704) | Unused root declaration stays in the oracle; renamed diamond branch preserves its dependent references. |
| R1-d-05 (141605), R2-d-08 (141708) | Comments, trivia, and delimited multiline expressions on a chain and a diamond; different source layout, same resolved relationships. |
| M1-a-01 (241601), M2-a-03 (241703) | Module-local forward references and declaration reorder with one instance; reordered input/output declarations and two asymmetric instances with distinct 51/−93 exports. |
| M1-b-03 (241603), M1-c-06 (241606), M2-c-08 (241708) | Unused Module-local binding; renamed instance requires correct export reference, including an unchanged sibling with a distinct value. |
| M1-d-02 (241602), M2-d-04 (241704), M2-d-07 (241707) | Single caller-input alias, separate caller-input aliases (even seed), and separate exported-value aliases (odd seed). The two-instance values remain distinct (23/−29 and 88/−136). |

Run the active pairs and fixed controls:

```sh
npm test -- test/issue1415ScalarMetamorphicRust.integration.test.ts
```

For a supported ID, use `ISSUE1415_IDS=M2-d-07` with the same command.
`ISSUE1415_PATH` replays a native shrink path for exactly one selected ID. An ID
outside the active set fails explicitly; it does not silently run or skip the
former matrix. The shared Vitest setup builds a fresh isolated stdio executable
for the selected file. The suite still owns its single child, close/error
monitoring, request/lifetime bounds and teardown.

For the old 256-pair matrix and replay inputs, use the immutable pre-change
[runner](https://github.com/sayosomi/nuinuiCAD/blob/f681b03fb9b7008e41d0ffdc3697caf365973f6c/test/issue1415ScalarMetamorphicRust.integration.test.ts)
and [fixture directory](https://github.com/sayosomi/nuinuiCAD/tree/f681b03fb9b7008e41d0ffdc3697caf365973f6c/test/fixtures/issue1415)
(including `manifest.json`, `model.ts`, `assertions.ts`, and `dispositions.tsv`).
Run the historical commands below only from that revision, not from the active
checkout. The historical assets are not moved or removed by this change.

## Historical exploration record

Base: `5a7ad367f1da5cbebe61ed9af31479311cb5e589`.
Branch: `sayosomi/issue-1415-metamorphic-stage1`.
Pre-exploration manifest checkpoint: `db355371` (all 256 IDs, before the first novel compilation).

All **256 valid pairs passed** at `ceb8ff15`: R = 128, M = 128.
**Stage 1 is not declared complete:** the required full suite hit an unexpected
Rust process kill and unhandled pipe error (see below). The final checkpoint also
contains the subsequently verified public-import boundary correction; matrix
sources, model and semantic assertions are unchanged by that correction.
[dispositions.tsv](dispositions.tsv) lists every full ID and its explicit final disposition;
[manifest.json](manifest.json) is the unchanged pre-execution list. In the exploratory runner, each ID was an
individual Vitest test. No production defect was confirmed or production source changed.

The generator builds 2–5 dependency declarations, bounded integer expressions
using `+`, `-`, `*`, and sixteen fixed configurations for each shape/operation.
R1 is a forward-reference chain; R2 fans out and rejoins. M1 has one numeric
parameter and computed export; M2 observes both asymmetric instances separately.
M-a reorders independent locals, inputs, observations and instances; M-d uses
caller-argument aliases on even seeds and exported-value aliases on odd seeds.

`model.ts` computes a separate BigInt oracle from the generator graph. Every
model binding (including each parameter, private local, unused declaration and
instance export) must exactly match both evaluator results. Compiler checks
compare resolved expression trees, initializer references, binding graph edges,
typed dependency edges and their production payload projections to model names
and relationships. Module source targets, call/callee identities, distinct
materialization paths, parameter scopes and export identities are also checked.
Raw statement IDs are never compared across separate compilations.

The tests reuse `compileCanonicalText`, `optionsFor` from
`test/evaluationParitySupport.ts`, `prepareRustEvaluation`, and the same
production `RustEvaluationProcess` stdio boundary as #1412. One child serves all
pairs per run. Cargo build, individual requests, test cases, process lifetime
and teardown have timeouts; completion/error listeners precede requests and
teardown. Hash deduplication enforces the 640 accepted exploratory source ceiling,
without compiler/request quotas. Transient hashes and per-run counters live
outside the checkout; no permanent ledger service is introduced.

## Language change in #1535

The finding below records the language contract at #1415's Base and is retained
as historical evidence. #1535 now permits bare RHS continuation after `=` and
binary operators, plus declaration-relative indented leading binary operators.
The minimal candidate below is now accepted with `result = 1`, checked against
both original passing controls through the compiler, TS and persistent Rust.
The #1535 closed matrix adds negative blank-line, documentation-comment,
independent-statement, indentation and structural-boundary recovery fixtures.
The historical generator and 256-ID manifest remain unchanged.

## Generator finding retained, no product repair (historical)

The initial R-d formatter placed a newline after bare `=`. All 32 R-d IDs were
rejected with `empty-declaration-initializer` / `missing-statement-keyword`.
The other 224 pairs passed. This was a generator legality error: the implemented
[syntax](../../../docs/dsl/en/syntax.md) is line-oriented; ordinary expression
continuation uses an open delimiter in `logicalStatementSourceMap.ts`.
The normative lexical/dependency principles do not make every line break legal.

Independent structural reduction:

```nui
nui 1
const result: number =
  (1)
```

Adjacent controls, both with model expectation `result = 1`:

```nui
nui 1
const result: number = (1)
```

```nui
nui 1
const result: number = (
  (1)
)
```

Under the old language contract, the formatting regression retained rejection
of the minimal candidate and checked both controls through compiler, TS and
persistent Rust. See the #1535 section for the current expectation.
R-d now inserts whitespace/comments between statements and newlines inside an
explicitly open expression parenthesis. All original and transformed R-d
programs were rerun, with unchanged IDs. No rejected specimen was counted as a
passing pair or silently discarded. Native shrinking reduced all 32 candidate
configurations (168 successful shrink steps); independent reduction then
removed the graph entirely. This is **not** a confirmed DSL defect or a product
shrink-to-minimal success. The same initial candidate repeated in 31 additional
matrix cells; confirmed/known product-family hits remain zero.

### Historical replay at the pinned pre-change revision

Run the former matrix from that revision:

```sh
npx vitest run test/issue1415ScalarMetamorphicRust.integration.test.ts --maxWorkers=1 --no-file-parallelism
```

Re-execute one previously shrunk formatting configuration on the corrected generator:

```sh
ISSUE1415_IDS=R1-d-00 ISSUE1415_PATH=0:0:0:0:0 npx vitest run test/issue1415ScalarMetamorphicRust.integration.test.ts --maxWorkers=1 --no-file-parallelism
```

This replay passed. `replaySeed(slot)` fixes the native fast-check seed;
failures print ID, native seed, counterexample path, configuration and shrink
count. Set `ISSUE1415_EVIDENCE` to an external directory to accumulate deduplicated
accepted hashes and compact per-run counters across bounded runs.

### Historical measured execution and verification

- Unique compiler-accepted exploratory source texts: **439/640**.
  The fixed matrix contributes **320** unique sources (64 shared originals plus
  256 variants); the other **119** are calibration/shrink probes and controls.
  Reconstructing all matrix source hashes from the fixed seeds confirmed every
  one belonged to the executed accepted set.
- Instrumented pilot totals across **9** bounded runs:
  **2,463 source compiler requests**, **2,231 TypeScript reference requests**,
  **2,204 production persistent-Rust requests**. These include failed harness
  calibration, candidate shrinking, controls, native replay and verification
  reruns. Empty-document setup happened once per run and is excluded from source
  submissions. Existing regression/parity requests are outside this pilot counter;
  their test counts are reported separately below. No cumulative request quota
  was imposed.
- Confirmed new product defect families: **0**. Duplicate/known product-family
  hits: **0**. Product shrink-to-minimal successes: **0** (no product defect).
  New product defects per 100 accepted source texts: **0.00**.
- Generator legality finding: **1 family / 32 cells**, including **31 duplicate
  candidate hits**; **32 native configuration reductions / 168 successful steps**,
  **1 independent structural reduction**, **1 successful corrected replay**.
  These are kept separate from product defect yield.
- Aggregate measured pilot harness time: **15.916 s**.
  Last full-matrix harness run: **2.509 s**. The standalone
  completed-matrix run took **5.34 s** including Vitest startup/transform;
  harness time was **2.881 s**. Timing is observed local cost, not a benchmark.
- Sorted accepted-hash-set SHA-256: `4b77e658ea74d728dbbb31615d285468307574f3e6c2212b9ee668b6ebcb30e4`.

| Check | Observed result |
| --- | --- |
| Generated matrix and formatting controls | 258/258 passed; all 256 pair IDs PASS |
| Relevant scalar/Module/binding/source-map regressions | 12 files, 603 tests passed |
| Native corrected R-d replay | 3 tests passed |
| `npm run test:parity` | 203 passed, 70.68 s |
| `npm run build` | PASS |
| `npm run lint` | PASS |
| Narrow additional TypeScript check of new test files | PASS |
| Rust `cargo fmt --check`, `cargo check` | PASS |
| Rust `cargo test` | 619 passed, 9 existing ignored |
| Rust `cargo clippy --all-targets -- -D warnings` | PASS |
| Full `npm test -- --maxWorkers=2` | **FAIL**: 2 failed, 9,712 passed, 157 skipped; 1 unhandled error; 276.53 s |
| Import-boundary correction verification | 6/6 passed after using existing public exports |
| `git diff --check` | PASS |

The initial full run found this test helper's direct package-internal imports.
They were replaced with the already-exported public
`@nuinuicad/nui-language` entries; no package API was added. The boundary test and
additional TypeScript check passed after that correction.

The other full-suite failure was in the **unchanged**
`test/moduleCollectionStatementForRust.integration.test.ts`: its
`evaluation_stdio` child unexpectedly exited with `code=null, signal=SIGKILL`,
followed by an unhandled `write EPIPE` from `src/node/rustEvaluationProcess.ts:60`.
A diagnostic isolated execution had passed (1 test, 2.97 s) before the full run
finished and revealed the process failure. This does not establish its cause or
turn the failed full gate into a pass. No OOM diagnosis is inferred from SIGKILL.

On seeing the complete failure evidence, execution stopped under #1415's actual
resource/safety-failure rule. There was **no retry-until-green full run**, transport
repair, or additional exploration. The remaining blocker is diagnosis of that
unexpected process failure, followed by required final-candidate full verification.
The final public-import correction also needs its complete matrix rerun when
execution is safely resumed. Independent pushed-HEAD blocking review, PR,
protected CI and merge remain for the subsequent phase; Human Manual E2E is not
required. No normative spec, production owner, dependency, architecture or
Human E2E checkout was changed. No Stage-2 work or other scope expansion occurred.

### Original Stage 2 recommendation (historical)

After resolving the verification blocker, independent review and merge, define a separate bounded Stage-2 Issue.
The final matrix is cheap enough for ordinary regression (about three seconds
of harness execution) and validates this oracle/projection method. Zero product
defects in this finite sample is not scalar-wide or DSL-wide correctness evidence.
For conditional/loop/carry transformations, first establish legal source
transformations and independent branch/snapshot oracles from fresh normative
specifications, subtract #1260 coverage, and retain a finite manifest and source
ceiling. Stage 2 has not been started.

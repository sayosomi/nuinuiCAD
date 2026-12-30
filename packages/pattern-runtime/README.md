# Development-only TypeScript execution

This private workspace package is the #3539 execution milestone. It is not
connected to the editor, CLI, MCP or production file/output commands.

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
```

The tests compare exact hand-marked TypeScript ranges, local binding
definitions, patch and draft controls, actual serialized part/loop and
shared-object selections against ordinary fresh geometry, and stale result
retirement.

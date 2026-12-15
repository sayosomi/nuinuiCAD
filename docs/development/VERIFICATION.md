# Required verification

Follow the repository-wide [AGENTS.md](../../AGENTS.md). This document owns
pre-push verification and required integration gates. For test design and
evidence, also read [Testing](TESTING.md).

The split allocation in this document is active, as established by the
[activation checkpoint](https://github.com/sayosomi/dev-context/issues/356#issuecomment-7435190549).
It does not waive explicit Task-specific local checks or unmet equivalence.

## Required pre-push verification

Before implementation, identify required verification from affected owners and
the Task contract. Assign each gate to local execution or an equivalent required
CI step. Record the command, responsible phase, coverage, and intended
evidence. Do not rewrite an existing Task's explicit commands, execution
environment, repeat count, or measurement conditions through this allocation.

Run focused regressions for the changed behavior and affected owners first,
including focused Rust tests for Rust changes. Keep the independent oracle,
base-fail/candidate-pass evidence where required, and repeated focused checks for
lifecycle and race-sensitive changes. Run any focused build, type, or lint
checks needed for the specific change. Run `git diff --check` and review the
diff. Tie local results to the content being pushed and rerun affected focused
gates after corrections. Report a failed, unavailable, or incomplete required
check distinctly from a pass.

Select the following existing focused gates before push when their triggers
apply. Keep any explicit Task-specific gate.

- **Language Core import boundary.** Run
  `npm test -- test/nuiLanguageHostImportBoundary.test.ts` for new, changed,
  or moved imports or exports in TypeScript or TSX consumers under `src`,
  `test`, `vscode-extension/src`, `mcp-server/src`, `mcp-server/test`, or
  `scripts`. This includes `.ts`, `.tsx`, `.mts`, and `.cts`, type-only
  syntax, inline import types, and literal dynamic imports. Also run it when
  consumer files are added, moved, or deleted, or when a root forwarding shim,
  its resolution path, or a Language Core public entry is affected. Run the
  whole existing boundary test, including its forwarding-shim check; a
  changed-file scan or production-only check is not equivalent.
- **Affected TypeScript projects.** For changes that can affect type checking,
  including typed implementation and tests, inferred values or fixtures,
  annotations, narrowing, APIs, imports/exports, or addition, movement, or
  removal of checked files, identify the existing projects that actually
  compile the affected files or changed public types. Run each applicable
  focused check, not all projects by default:
  - Root app (`src`): `./node_modules/.bin/tsc -p tsconfig.app.json`.
  - Root Node (scripts and Vite inputs):
    `./node_modules/.bin/tsc -p tsconfig.node.json`.
  - Language Core (`packages/nui-language/src`):
    `npm run typecheck:nui-language`.
  Keep the existing strict/no-emit configuration. Follow the existing
  owner-specific verification for MCP, VS Code, and other projects. Do not
  claim type coverage for files a project does not include (for example, parts
  of the root `test/` tree). If an import change has no type-check impact,
  record why no project typecheck was selected.

Do not add these gates to documentation-only or Rust-only changes, or the
typecheck to comments-only or other type-neutral changes. A TypeScript edit
that leaves the import boundary unchanged does not trigger the boundary test.
Reuse focused results for identical tested content; rerun affected checks if
that content changes. These gates supplement, and do not waive or change, the
required CI and independent review below.

Do not duplicate broad checks before push when equivalent, required CI will run
them before merge. Keep explicitly local Task checks, host-specific or native
verification without an equivalent CI step and environment, macOS-specific
failure or parallel-stability evidence, and any required gate whose
equivalence is unproven. Human Manual E2E is never replaced by CI.

Apply the [performance measurement policy](./TESTING.md#performance-verification)
when selecting gates. Do not require optional performance measurements to
implement, review, merge, or close an ordinary Task. Verify a performance
improvement structurally with appropriate focused regressions when this is
sufficient; for research that promises measurements, retain the minimum
evidence required by its contract. For an existing explicit measurement gate,
update that individual contract before omitting it. Record omitted
measurements as not measured; report actual failures separately. This policy
does not change required functional or safety checks, race/lifecycle repeats,
existing CI selection, independent review, or required Human Manual E2E.

## Required pre-merge verification

Complete the applicable local gates and the Task contract's explicit
verification. Use the following actual CI checks before merge where their
coverage and environment are equivalent:

| Required gate | Trigger and equivalent CI coverage |
| --- | --- |
| `npm run build` | Production TypeScript, types, or bundle/build inputs change. Require Node Build. |
| `npm run lint` | Linted source or lint configuration changes. Require Node Lint. |
| Full `npm test` | Broad or cross-cutting change, shared parser/compiler/document/runtime infrastructure, explicit full-regression gate, or final cutover/regression milestone. Require full Node and its existing lifecycle stress step (`full_node`); changed-only tests are not equivalent. |
| `npm run test:parity` | Evaluation semantics, evaluation payload conversion, Rust eligibility, or shared TypeScript-reference/Rust evaluator behavior changes. Require real Rust parity (`parity`); do not add this gate for docs-only, UI-only, or unrelated source changes. |
| Rust formatting and check | Rust changes require the evaluator formatting and check steps (`rust`), in addition to local focused Rust tests. |
| Broad Rust regression and `cargo clippy --all-targets -- -D warnings` | Broad Rust changes, shared evaluation/runtime infrastructure, a final regression gate, or an explicit Task requirement. Require the Rust regression and Clippy steps. Use nextest plus Cargo doctests only for coverage and process semantics proven equivalent under [#1858](https://github.com/sayosomi/nuinuiCAD/issues/1858). Retain explicitly required Cargo tests and unproven process or environment cases. |
| Host-specific packaging, native-boundary, DSL reference, and other explicit gates | Keep the existing triggers, including host configuration changes, native command registration, release-build behavior, and explicit Task gates. Use CI only where its actual step and environment are equivalent; otherwise keep required local execution. |

A topic-branch push does not establish CI; use a PR targeting `main`. When
automatic selection does not cover a required gate, add the needed non-empty
subset of `full-node`, `parity`, and `rust` in an exact-HEAD
`CI-Verification` Git trailer. The trailer only adds coverage; it cannot
select arbitrary commands or the VS Code gate. A Task's verification
requirements, not the trailer or the classifier, determine what must run.
Re-evaluate selection and the needed trailer on each replacement HEAD. Do not
force-push, add unrelated changes, or use empty filler commits to force CI.

### Independent review

Require independent review for the current exact Base and pushed HEAD before
integration. Never omit the first independent review. The implementing agent's
own review does not qualify. Use the
[trusted pinned-review procedure](../../.agents/skills/nuinuicad-independent-review/SKILL.md)
from the verified Base or trusted default branch, never from candidate changes.
Use the currently authorized review route. These gates neither select nor
activate an execution route.

**Coverage and collective PASS.** A single independent reviewer may cover the
whole contract, or coverage may be divided into independently assigned
packets with stable IDs, actual inspected paths and contract scope, and
explicit ownership of shared interfaces. The manifest indexes the actual
diff and contract; it is not proof. Keep the candidate stable where avoidable.
A coordinator may aggregate verified records but cannot author a substitute
verdict, edit or suppress findings, or count the implementer's judgment.
Reviewers independently obtain the trusted requirements and the actual pinned
diff. They do not participate in the implementation, inherit its reasoning
or conclusions, or exchange judgments while reviewing. Shared access is not
proof of independence. Each reviewer publishes and reads back their own
exact-pair record following the trusted procedure above. An expressly approved
pre-PR Issue checkpoint is not proof for a later PR HEAD.

Collective PASS requires every required packet to PASS with verified,
current records on the same full Base and HEAD, complete applicable contract,
diff and interface coverage, and no unresolved blockers. A single packet
covering all of that can establish collective PASS. Overlap does not fill
an uncovered interface. A FAIL blocks integration; missing, unconfirmed,
conflicting, stale or incomplete evidence, including a required packet
reported BLOCKED or OUTDATED, cannot establish PASS. Refresh the pair and
material contract before verdict publication and again before merge. Do not
transfer a verdict to a changed pair.

For required delta review, compare against actual independent records and
their cumulative changed scope, not an intervening unreviewed checkpoint.
Resolve all applicable prior blockers and check affected owners, paths,
and cross-packet interfaces. Repartition or widen when a change or missing
proof invalidates prior coverage. A Base change requires a full independent
review of the current pair. If a changed material contract, owner, or impact
invalidates earlier proof, independently review the affected scope or, if
coverage cannot be established by a bounded review, the full current pair.
Re-establish exact current coverage through new verdicts unless the narrow
exception below is already active and proven.

**Limited-omission activation gate.** Keep exact-HEAD independent review
until both the corresponding product and
[dev-context Issue-policy changes](https://github.com/sayosomi/dev-context/issues/381)
are merged, both authoritative main branches are read back, and the explicit
activation checkpoint for that omission is verified. The policy that
introduces the omission cannot use its own exception. Its
[recorded activation](https://github.com/sayosomi/dev-context/issues/381#issuecomment-7596165054)
applies to the limited omission only, not to a change of reviewer route.

The limited independent re-review omission, once activated, applies only
when the last actual independent review was a collective PASS with no
unresolved findings, the PR Base still exactly matches that review's Base,
and the cumulative changes from its reviewed HEAD to the current pushed
HEAD are proven to consist solely of one of the following:

1. All tracked file contents are identical, and the only change is an
   additive `CI-Verification:` trailer request for required CI coverage. No CI
   configuration or condition may change.
2. The diff itself proves that the changes are limited to explanatory
   comments or corrections of typos or presentation in prose, with no effect
   on specification, execution, or verification.

Use the last **actually reviewed** HEAD for the comparison, not an
intermediate HEAD whose review was omitted. Line count is not evidence.
Changes to Base, behavior, specification, dependencies, test verdicts or
detection power, CI configuration or conditions, or changes with unclear
impact or insufficient evidence require independent review of the current
HEAD. When re-review is required, follow the existing independent review
procedure for delta or full review.

Before merging with an omission, record in the PR the previous actual
collective PASS's Base and HEAD and its review records, the current pushed
HEAD, and the reason supported by the inspected cumulative diff. Do not
report the old PASS
as an actual review of the current HEAD. The exception does not waive any
current-HEAD CI, local verification, freshness, Human Manual E2E, or ordinary
protected merge condition.

### Exact CI evidence and integration

Before merging, freshly verify the current Issue and material contract, live
PR Base and pushed HEAD, authoritative main, mergeability and repository
protection. Require the local verification above and exact-pair collective
independent PASS or the recorded active exception above.

- Confirm the actual pull-request run and attempt for the PR targeting
  authoritative main, not a topic push. Match the current pushed HEAD and
  event Base to the classifier's reported pair and its tested synthetic
  merge commit. Verify that commit's ordered parents and the current PR
  merge ref. The pushed review HEAD and the tested merge commit are
  different identities.
- Check automatic, requested and effective classification against required
  coverage. Inspect the actual required job and step results for that
  revision and attempt; selection, self-report or aggregate green is not
  execution proof. An intentional skip of an inapplicable step is not a
  required skip. Pending, missing, skipped required, failed, cancelled or
  unknown results, an ambiguous attempt, and mismatched identity block the
  merge. An earlier run cannot substitute; obtain fresh applicable evidence
  after drift or rerun. Resolve a real coverage gap through the normal
  verification and review path instead of retrying blindly.
- Do not merge with an unresolved product failure candidate or confirmed
  product FAIL, including actual-host findings. Triage the evidence, correct
  within approved scope, and obtain applicable fresh verification and
  review. Required Human Manual E2E still unexecuted, deferred, or blocked
  solely by environment/setup does not itself block integration when every
  other required gate passes and no unresolved product failure remains.
  It remains a Human-only acceptance requirement for Issue closure. Neither
  host preparation nor CI success is E2E PASS.
- Use the ordinary protected merge. No branch-protection bypass or pending-CI
  auto-merge reservation. Notifications are evidence, not authorization
  to resume, rerun, repair, merge or mutate the Issue. Read back the merged PR,
  authoritative main and merge commit, then check remaining acceptance and
  Human E2E against the integrated revision. Preserve or re-audit past E2E
  evidence under the applicable acceptance procedure before closing.

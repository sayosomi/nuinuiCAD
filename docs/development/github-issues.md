# GitHub Issue conventions

## Issues

GitHub Issues define intended changes and acceptance criteria. Describe the problem or goal, relevant evidence, intended behavior, scope, and verifiable acceptance criteria. Include unresolved decisions and dependencies when relevant. Check for existing related work before creating duplicates.

Discussion alone does not authorize Issue publication or implementation. Publishing an Issue does not itself authorize implementation. Record material decisions and verification evidence in Issue comments. Do not publish private patterns, personal paths, or sensitive logs without Human approval.

## Type labels

Use one applicable existing type label per concrete Work Issue, based on the primary deliverable.

| Label | Meaning |
|---|---|
| `type:bug` | Incorrect existing behavior |
| `type:feature` | New capability |
| `type:improvement` | UX or performance improvement |
| `type:maintenance` | Internal maintenance, tests, CI, or tooling |
| `type:docs` | Documentation |
| `type:research` | Investigation or feasibility study |

## State labels

Use one applicable existing state label per open Work Issue. Permanent Inbox Issues without a concrete contract are exempt.

| Label | Meaning |
|---|---|
| `contract:pending` | Requirements, evidence, or decisions remain unresolved |
| `contract:ready` | The implementation contract is ready; retain while implementing and verifying it before merge |
| `contract:blocked` | A necessary prerequisite is unavailable |
| `e2e:deferred` | Merged, with required E2E acceptance still pending |

Keep labels consistent with the current Issue state. Preserve unrelated labels and historical closed-Issue labels. Do not invent new labels. When E2E finds a defect requiring further implementation, return the Issue to the applicable contract state.

## Completion

Merging and Issue completion are separate decisions. Close an Issue only after its required acceptance criteria are satisfied and the intended change is integrated. When acceptance remains pending, use `Refs #N` instead of an automatic closing keyword in the PR.

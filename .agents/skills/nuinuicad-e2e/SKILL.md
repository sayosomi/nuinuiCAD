---
name: nuinuicad-e2e
description: Prepare and run Human Manual E2E for nuinuiCAD in an exact immutable VS Code snapshot. Use for external .nui fixtures, dogfood builds, isolated launches, and multi-Issue manual sessions.
---

# nuinuiCAD Human E2E

Use this procedure for Human-operated E2E sessions. Follow the current Issue's acceptance criteria and record what the Human actually observes. A successful launcher exit only confirms that VS Code was started.

## 1. Read the acceptance and prepare fixtures

Read the current GitHub Issue contract, `docs/nui1/spec.md`, and `docs/dsl.md`. List each required fixture, action, expected result, and whether it is a cold or warm case.

Create valid `.nui` fixtures in a temporary directory outside the source checkout. Keep each fixture's relative Module/import files beside it in the expected layout. Reuse examples and existing fixtures for valid syntax. Do not edit unrelated work in the checkout to prepare fixtures.

Follow the [Manual E2E eligibility rules](https://github.com/sayosomi/dev-context/blob/main/projects/nuinuiCAD/MANUAL-E2E.md#execution-eligibility-and-modes) before choosing a revision. Always use a full lowercase 40-character SHA.

- Before merge, use the exact remote pushed HEAD that passed independent review: the PR HEAD if a PR exists, or the remote topic-branch HEAD intended for the PR if it does not.
- After merge, use the exact SHA of freshly fetched `origin/main` once it contains the intended changes. For a deferred batch, prefer a shared fresh main snapshot containing all intended changes.

Keep a separate expected result and Issue attribution for every distinct case, even when suitable Issues share one snapshot and test window.

## 2. Try the exact immutable snapshot

Use the exact SHA to launch an already-built snapshot. The tested-SHA path validates that snapshot directly and does not read or change `current.json`:

```bash
npm run dogfood:launch -- --tested-sha "$TESTED_SHA" --isolated "$FIXTURE"
```

Add `--locale ja` only when the Issue requires the Japanese-language oracle:

```bash
npm run dogfood:launch -- --tested-sha "$TESTED_SHA" --isolated --locale ja "$FIXTURE"
```

If the exact snapshot is missing, build only from an already-safe checkout whose full `HEAD` equals `TESTED_SHA` and whose tracked and untracked state is clean. Do not switch branches, discard changes, or use an older snapshot as a fallback:

```bash
npm run dogfood:build -- --tested-head "$TESTED_SHA"
```

Retry the exact tested-SHA launch after a successful build. Stop for any snapshot, source-state, app-signature, or language-pack validation error; resolve its actual cause before asking the Human to test.

## 3. Confirm the real host with the Human

Before testing, show the Human the printed SHA, absolute snapshot path, and isolated profile root. On macOS, the fresh session root is allocated under `/private/tmp/nui-*`; its `u`, `e`, and `t` children hold user data, extensions, and temporary IPC files. The immutable snapshot remains under the requested dogfood root, and external fixture paths stay where they were prepared. The Human confirms that the window is an Extension Development Host with the intended fixture open, and confirms Japanese UI text when `--locale ja` was requested. The isolated profile is fresh and does not use the daily VS Code profile.

For `--locale ja`, the launcher may identify the first window as preparation only because VS Code has not created its language metadata yet. The Human closes only that preparation window when instructed. After the launcher opens the final host, the Human confirms Japanese UI text there.

Give the Human the concrete actions and expected results from the Issue. Record the Human's actual observation for each Issue, test case, fixture, action, and oracle as `PASS`, `FAIL`, `BLOCKED`, or `unexecuted`. Keep environment/setup problems separate from product results. Do not infer a pass from a successful build, spawn, or printed SHA.

The Human closes only the test VS Code window. Setup failures after session allocation print the exact session root; the launcher retains that profile. If it is unclear whether an isolated profile is still in use, leave that exact directory in place and report it for follow-up. Do not clean up potentially active profiles automatically.

## Troubleshooting

Read [references/troubleshooting.md](references/troubleshooting.md) only when the corresponding problem occurs.

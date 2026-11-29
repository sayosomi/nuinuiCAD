---
name: nuinuicad-e2e
description: Prepare and support Human Manual E2E for nuinuiCAD in VS Code. Use for temporary .nui fixtures, dogfood builds, isolated launches, and multi-Issue manual test sessions.
---

# nuinuiCAD Human E2E

Use this procedure when preparing a Human-operated E2E session and the repository supports `dogfood:build --tested-head` and `dogfood:launch --isolated`. Follow the Issue’s acceptance criteria. This skill does not govern automated E2E.

## 1. Prepare fixtures

Read the Issue's E2E plan and identify the exact tested commit: the intended remote PR HEAD before merge, or current remote main for a deferred batch.

Prepare all required `.nui` fixtures under a temporary directory outside the repository before launching VS Code. Use `docs/dsl.md`, `examples/` and existing fixtures for valid syntax and reuse. Preserve any required relative Module/import paths.

For multiple Issues, use one launch at a commit containing the relevant changes. Combine genuinely equivalent operations, but keep distinct expected results and Issue attribution. Retain cold/warm cases when they exercise different behavior.

## 2. Build

Use the existing clean checkout at the tested commit when no other work is using it. Install dependencies only if needed. For current main, local main must match freshly fetched `origin/main`:

```bash
npm run dogfood:build
```

For an intended PR HEAD, use its verified full 40-character SHA (the local HEAD must match):

```bash
npm run dogfood:build -- --tested-head "$TESTED_SHA"
```

The builder selects an immutable snapshot containing the VS Code extension and matching Rust evaluator. Stop if the build fails; do not launch an older snapshot.

## 3. Launch

```bash
npm run dogfood:launch -- --isolated "$FIXTURE"
```

`FIXTURE` is the absolute path to the first prepared `.nui` file. The launcher uses the selected `current.json` snapshot and creates fresh VS Code user-data and extension directories. Confirm its printed `Dogfood SHA:` equals the intended SHA before the Human starts testing. Open subsequent fixtures in the same test window.

## Human test and finish

Give the Human concise actions and expected results from the Issue plan. For Human-required cases, record the Human’s actual result and tested SHA for each Issue. A successful launch is environment readiness, not a test result.

Finish by closing the test VS Code window.

If a problem occurs, read [references/troubleshooting.md](references/troubleshooting.md) only as needed.

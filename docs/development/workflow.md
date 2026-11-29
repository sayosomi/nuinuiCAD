# Development workflow

## Model selection

Prefer a cost-effective model and reasoning effort appropriate to the task. Use lightweight models for well-defined implementation; use stronger models when uncertain requirements, complex debugging, architectural decisions, or independent review warrant them. Escalate when the implementation requires judgment beyond the chosen model's capabilities.

Recommend a model and reasoning effort when preparing an implementation task. The Human makes the final selection.

## Development and verification

Use current remote evidence and the task contract; follow [Issue conventions](github-issues.md). Choose the process and session structure according to the change's risk and complexity.

Prefer focused local tests and relevant build/lint checks; CI owns broad regression coverage. Run broader local checks when the risk or task warrants them. Follow the technical verification requirements in [AGENTS.md](../../AGENTS.md).

Prefer independent review of substantive changes against the actual pushed PR HEAD. Refresh affected evidence when the candidate changes.

## E2E

Choose automated and manual verification according to the behavior being tested. Do not substitute automated evidence for explicitly required Human judgment.

For Human E2E preparation, use the [nuinuicad-e2e skill](../../.agents/skills/nuinuicad-e2e/SKILL.md).

## Integration

Respect required CI checks and repository branch protection. Merge according to the Human's authorization; E2E may be deferred until after merge with Human authorization, including when away.

Follow the Issue completion conditions in [Issue conventions](github-issues.md#completion).

Preserve unrelated user changes and return the working checkout to updated `main` when the task is finished, if safe to do so.

# Harness²-inspired improvement loop

This local operating procedure adapts Harness² concepts. It is not an implementation of its model-backed research runner. Baseline and candidates must run on isolated copies or a reversible worktree of the same task fixture, with the same checks and inputs; never compare candidates by repeatedly mutating live project state.

1. **Baseline:** capture current harness revision, task, environment, deliverable, observations, and check results in `.harness/runs/<task-id>/baseline/`.
2. **Propose:** name one observed failure, a general operating change or a project-specific change, and its predicted effect. Save the candidate diff. Default budget: one refinement round, at most one general and one project-specific candidate, probed serially.
3. **Probe:** execute each candidate on the same fixture. Keep raw output and relevant errors. No deployment, external messaging, or destructive actions as probes. Judge the behavior against the task contract; unobserved effects stay unknown.
4. **Compose:** adopt a supported change or retain the baseline. When combining changes, rerun the combined version because individual gains may interact. Record tradeoffs, rejected alternatives, and actual cost/usage if supplied by the host. Stop after the budget or when evidence adds no useful contrast.
5. **Reflect:** append a concise cue, lesson, evidence path, limits/confidence, and date to MEMORY.md only after review. Separate broadly useful lessons from project details. Keep the raw evidence in the run folder.

Map the eight upstream components to local files: system instructions → AGENTS.md/DIRECTOR.md; guardrails → guardrails.md; memory → MEMORY.md; tool guidance → context.md; subagents → .codex/agents; skills → project's scoped skills loaded on demand; scripts → .harness/scripts; plugins → explicitly configured integrations. Do not create empty skills/plugins merely to fill eight folders.

The upstream deterministic demo exercises the actual research implementation separately. Its sequential mode still contains internal proposal/probe pools; the local demo launcher explicitly reduces both widths to one. `--mode sequential` alone does not guarantee serial execution.

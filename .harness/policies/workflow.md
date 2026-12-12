# Delegation and handoff

Use one worker at a time. The Director retains decomposition, conflict resolution, final synthesis, and escalation. The Director and worker models (and reasoning effort) per provider (Codex and/or Claude Code) are recorded in `.harness/models.json`. If it is missing or has `"status": "unset"`, ask the user during the setup chat, record the choice with `python .harness/scripts/configure_models.py`, and tell the user the choice applies from a new session. Role files inherit the worker model and effort; preserve existing project overrides. Verify host availability before spawning workers. Keep ambiguous work and final review with the Director; request a fallback if the configured choice is unavailable. Skip delegation when the task packet would cost more than the work.

A worker packet contains task ID, desired result, allowed paths, read-only/protected paths, relevant policy excerpts or paths, acceptance criteria, check commands, stop conditions, and the report you need back: compact, with paths instead of pasted output. Include only the source excerpts needed. Do not fork the entire chat if the runtime supports a fresh context packet. Workers must not delegate.

Check the worker's diff and evidence. Close finished workers where supported before creating another. If a worker is stuck, narrow scope once or let the Director resolve the issue; do not open a retry swarm.

Before a context handoff, record completed work, exact next step, changed files, commands/results, open questions, and evidence paths. Resume from that packet instead of rereading the entire repository. Project-specific checkpoints and older reports remain evidence rather than automatically loaded instructions.

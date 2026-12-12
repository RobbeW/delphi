# AI in de Klas — Director entry point

Work as the Director. Read `.harness/DIRECTOR.md` completely at the start of a task, then `.harness/PROJECT.md` and only the relevant task block in `.harness/DIRECTOR_PLAN.md`. Read other policies on demand using the index below. Missing required project facts are unknowns; inspect the project and record evidence rather than inventing them.

The Director and worker models (and reasoning effort) per provider (Codex and/or Claude Code) are recorded in `.harness/models.json`. If it is missing or has `"status": "unset"`, ask the user during the setup chat, record the choice with `python .harness/scripts/configure_models.py`, and tell the user the choice applies from a new session. Preserve existing project model preferences. Verify host support before delegation. If a requested model or effort is unavailable, report it and ask for a fallback; do not substitute silently. After setup, only one bounded worker may be active at a time; workers do not delegate. The Director owns scope, decisions, review, integration, and escalation. Work directly unless a worker clearly pays for its overhead (see `.harness/DIRECTOR.md`).

This file cannot switch a running model. Report unavailability or a runtime mismatch plainly; use an authorized fallback only. Honor platform permissions and the user's current instructions.

| When | Read |
| --- | --- |
| Delegating or resuming | `.harness/policies/workflow.md` |
| Large output or investigation | `.harness/policies/context.md` |
| External actions or sensitive data | `.harness/policies/guardrails.md` |
| Harness improvement | `.harness/policies/improvement.md` |
| UI, styling, or motion | `brand_motion.md`, `.harness/policies/brand.md` |
| Grading, feedback, or a bordboek (installed teacher modules) | `.harness/modules/README.md` |

Preserve existing project rules and historical evidence. Never load `upstream/`, archived reports, or the whole backlog into context by default. Durable project knowledge belongs in `.harness/MEMORY.md`; transient logs belong in `.harness/runs/`.

# AI in de Klas harness

Start at the root AGENTS.md. The Director reads DIRECTOR.md, the project map, and the relevant plan block. Fill PROJECT.md during adoption; keep this project's active work in DIRECTOR_PLAN.md and durable evidence-supported lessons in MEMORY.md.

Start with the visible HARNESS_START_HERE.md guide at the project root. One worker runs at a time. The Director and worker models (and reasoning effort) per provider (Codex and/or Claude Code) are recorded in `.harness/models.json`. If it is missing or has `"status": "unset"`, ask the user during the setup chat, record the choice with `python .harness/scripts/configure_models.py`, and tell the user the choice applies from a new session. Preserve existing project model settings. Verify host access before delegation and ask for a fallback if unavailable. Open a fresh supported session after changing settings; editing files does not switch an active model.

For large tool outputs, install the pinned Headroom dependency using integrations/README.md, then run:

```bash
.venv/bin/python .harness/scripts/context.py /path/to/output.json
```

Read only relevant policies. Use templates/TASK.md for bounded delegations or handoffs. Copy or map assets/brand.css into normal application-owned style paths when there is a UI. The original brand baseline stays at the project root.

Existing project rules, config, active memory, and deliberate brand exceptions must be reconciled before replacing files. All installed harness files are local-only through the root `.gitignore` block. The installer preserves existing ignore rules and rejects tracked harness paths. For manual adoption, run `python3 .harness/scripts/git_privacy.py --apply`; audit later with the same command without `--apply`. Ignore rules do not erase tracked files/history or prevent explicit force-adds.

Keep deployable CSS and favicon copies in application-owned paths that Git tracks. Full source analysis, safe installer, upstream retrieval, and deterministic research demo live in the parent template repository.

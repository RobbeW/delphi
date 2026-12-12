# Context and token budget

Find paths with `rg --files`; locate symbols with targeted `rg -n`. Read a useful range and direct dependencies. Avoid whole-repository dumps, repeated reads, and long tool output. Save large raw results locally before selecting or compressing them. A summary is navigation, not proof.

Use `.harness/scripts/context.py` for large JSON/log/tool output **before** returning it to the model. The helper uses Headroom's `mode="agent"`, disables system/user compression and ML text compression, verifies lossless transforms, and retains the original under `.harness/cache/`. On unavailable or failed compression it returns the original and reports fallback. It never silently truncates output.

Use the simple installer's `.harness/venv/bin/python` when present (Windows: `.harness/venv/Scripts/python.exe`), or the manually configured Python environment holding Headroom. Do not run the helper in an unrelated environment and assume compression is active.

For exact code edits, identifiers, errors, assertions, and final verification, inspect the original relevant lines. The original path and SHA-256 accompany compressed content. Run artifacts, cache, and private data stay local; add `.harness/runs/` and `.harness/cache/` to the project's ignore rules.

The installed harness itself is ignored by Git. Read its known files directly; if searching it is needed, scope `rg --hidden --no-ignore` to `.harness/` rather than disabling ignore rules for the entire repository.

Do not feed an already-read giant payload back into an MCP compression call to claim the original context was saved. The separate Headroom MCP example is on demand and requires explicit host configuration. A running proxy is not automatic proof this desktop chat is routed through it.

Default operational limits: one worker, one harness improvement round, one narrowed retry after a failure, and a compact worker report. If work needs more, the Director records why before expanding it. Track real input/output token usage when the host provides it; otherwise mark usage unknown. Report Headroom's actual before/after counts separately from provider-billed savings. Do not promise a fixed savings percentage.

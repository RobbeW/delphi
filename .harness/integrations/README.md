# Optional integration setup

The simple GUI installer provisions `.harness/venv` automatically. When that environment is ready, use `.harness/venv/bin/python .harness/scripts/context.py /path/to/tool-output.json` (on Windows: `.harness/venv/Scripts/python.exe`).

For manual adoption, the portable context helper requires `headroom-ai==0.41.0` in the Python environment used to run it. A typical project-local setup:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install 'headroom-ai==0.41.0'
.venv/bin/python .harness/scripts/context.py /path/to/tool-output.json
```

For MCP tools, install `'headroom-ai[mcp]==0.41.0'`, resolve the absolute `headroom` executable path, and deliberately merge `headroom-mcp.toml.example` into project configuration. No proxy is needed. This does not intercept all tool calls or API traffic. Originals in the upstream MCP store have a TTL; retain important evidence separately.

Full Harness² research runs require its separate Linux-oriented setup and an adapter for the actual task domain. The parent template repository includes pinned sources, an analysis, and a no-model demo launcher. They are not needed for normal Director work. Do not run upstream sandbox-bypassing Codex executors as part of ordinary adoption.

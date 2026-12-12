"""Model settings helpers shared by the installer and configure scripts (stdlib only)."""
from __future__ import annotations

import copy
import json
import re
from datetime import date
from pathlib import Path

ROLES = ("explorer", "builder", "reviewer")
PROVIDERS = ("codex", "claude")
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9.\-]*$")
_MODEL_LINE = re.compile(r"^(model|model_reasoning_effort)\s*=.*(?:\n|$)", re.M)
_DESC_LINE = re.compile(r"^description\s*=.*(?:\n|$)", re.M)


def load_catalog(path: Path) -> dict:
    """Read the model catalogue JSON."""
    return json.loads(Path(path).read_text(encoding="utf-8"))


def default_models(catalog: dict, providers: list[str], *, status: str = "set",
                   source: str = "installer", today: str | None = None) -> dict:
    """Build a models.json dict from catalogue defaults."""
    result: dict = {"schema": 1, "status": status, "providers": list(providers),
                    "max_concurrent_workers": 1}
    for provider in providers:
        d = catalog["providers"][provider]["defaults"]
        result[provider] = {
            "director": {"model": d["director"]["model"], "effort": d["director"]["effort"]},
            "workers": {"default": {"model": d["worker"]["model"], "effort": d["worker"]["effort"]}},
        }
    result["source"] = source
    result["updated"] = today or date.today().isoformat()
    return result


def parse_entry(text: str) -> tuple[str, str | None, dict]:
    """'claude.reviewer=claude-opus-5-5:medium' -> ('claude', 'reviewer', {...})."""
    try:
        target, value = text.split("=", 1)
        model, effort = value.rsplit(":", 1)
    except ValueError as exc:
        raise ValueError(f"Use PROVIDER[.ROLE]=MODEL:EFFORT, not {text!r}") from exc
    provider, _, role = target.partition(".")
    return provider.strip(), (role.strip() or None), {"model": model.strip(), "effort": effort.strip()}


def choice_from_entries(catalog: dict, providers: list[str], directors: list[str],
                        workers: list[str], base: dict | None = None) -> dict:
    """Catalogue defaults, then base sections, then PROVIDER[.ROLE]=MODEL:EFFORT entries."""
    choice = default_models(catalog, [p for p in providers if p in PROVIDERS])
    choice["providers"] = list(providers)  # validate() reports unknown names
    for provider in providers:
        if base and provider in base:
            choice[provider] = copy.deepcopy(base[provider])
    for text in directors or []:
        provider, role, entry = parse_entry(text)
        if role:
            raise ValueError("--director takes PROVIDER=MODEL:EFFORT (no role)")
        if provider not in providers or provider not in choice:
            raise ValueError(f"Provider {provider!r} is not in --providers")
        choice[provider]["director"] = entry
    for text in workers or []:
        provider, role, entry = parse_entry(text)
        if provider not in providers or provider not in choice:
            raise ValueError(f"Provider {provider!r} is not in --providers")
        choice[provider]["workers"][role or "default"] = entry
    return choice


def _check_entry(label: str, entry: object, provider: str, role: str,
                 catalog: dict, allow_unlisted: bool) -> list[str]:
    if not isinstance(entry, dict):
        return [f"{label}: must be an object"]
    model, effort = entry.get("model"), entry.get("effort")
    if not isinstance(model, str) or not isinstance(effort, str):
        return [f"{label}: model and effort must be strings"]
    prov = catalog["providers"][provider]
    listed = {m["id"]: m for m in prov["models"]}
    if model in listed:
        info = listed[model]
        errors = []
        if role not in info["roles"]:
            errors.append(f"{label}: {model} cannot be used as {role}")
        if effort not in info["efforts"]:
            errors.append(f"{label}: effort '{effort}' not supported by {model}")
        return errors
    if not allow_unlisted:
        return [f"{label}: model '{model}' is not in the {provider} catalogue"]
    errors = []
    if not _ID_RE.match(model):
        errors.append(f"{label}: model id '{model}' is malformed")
    other = [p for p in catalog["providers"] if p != provider]
    if any(model in {m["id"] for m in catalog["providers"][p]["models"]} for p in other):
        errors.append(f"{label}: model '{model}' belongs to another provider")
    efforts = {e for m in prov["models"] for e in m["efforts"]}
    if effort not in efforts:
        errors.append(f"{label}: effort '{effort}' is not a known {provider} effort")
    return errors


def validate(models: dict, catalog: dict, *, allow_unlisted: bool = False) -> list[str]:
    """Return human-readable validation errors (empty list means valid)."""
    errors: list[str] = []
    if models.get("schema") != 1:
        errors.append("schema must be 1")
    if models.get("status") not in ("set", "unset"):
        errors.append("status must be 'set' or 'unset'")
    provs = models.get("providers")
    if not isinstance(provs, list) or not provs:
        errors.append("providers must be a non-empty list")
        provs = []
    if len(set(map(str, provs))) != len(provs):
        errors.append("providers contains duplicates")
    for p in provs:
        if p not in PROVIDERS:
            errors.append(f"unknown provider '{p}'")
    if models.get("max_concurrent_workers") != 1:
        errors.append("max_concurrent_workers must be 1")
    for p in PROVIDERS:
        if p in models and p not in provs:
            errors.append(f"section '{p}' present but provider not enabled")
    for p in provs:
        if p not in PROVIDERS:
            continue
        sec = models.get(p)
        if not isinstance(sec, dict):
            errors.append(f"{p}: section missing")
            continue
        if "director" not in sec:
            errors.append(f"{p}: director missing")
        else:
            errors += _check_entry(f"{p}.director", sec["director"], p, "director", catalog, allow_unlisted)
        workers = sec.get("workers")
        if not isinstance(workers, dict) or "default" not in workers:
            errors.append(f"{p}: workers.default missing")
            continue
        for key, entry in workers.items():
            if key != "default" and key not in ROLES:
                errors.append(f"{p}.workers: unknown key '{key}'")
                continue
            errors += _check_entry(f"{p}.workers.{key}", entry, p, "worker", catalog, allow_unlisted)
    return errors


def worker_for(models: dict, provider: str, role: str) -> dict:
    """Return the role override or workers.default."""
    workers = models[provider]["workers"]
    return workers.get(role) or workers["default"]


def codex_settings(models: dict) -> dict:
    """Codex config.toml model keys from models.json."""
    d = models["codex"]["director"]
    w = models["codex"]["workers"]["default"]
    return {"model": d["model"], "model_reasoning_effort": d["effort"],
            "agents": {"default_subagent_model": w["model"],
                       "default_subagent_reasoning_effort": w["effort"]}}


def codex_role_toml(text: str, override: dict | None) -> str:
    """Set or remove top-level model keys in a role TOML without touching other content."""
    # Only the header before developer_instructions is edited, never the instruction string.
    cut = text.find("developer_instructions")
    head, tail = (text, "") if cut < 0 else (text[:cut], text[cut:])
    text = _MODEL_LINE.sub("", head) + tail
    if override is None:
        return text
    lines = 'model = "%s"\nmodel_reasoning_effort = "%s"\n' % (override["model"], override["effort"])
    m = _DESC_LINE.search(text)
    if m:
        end = m.end()
        if not text[:end].endswith("\n"):
            lines = "\n" + lines
        return text[:end] + lines + text[end:]
    return lines + text


# ---- Claude Code adapter (T8) -------------------------------------------------

CLAUDE_BEGIN = "<!-- BEGIN AI IN DE KLAS LOCAL DIRECTOR -->"
CLAUDE_END = "<!-- END AI IN DE KLAS LOCAL DIRECTOR -->"
CLAUDE_ENV = {"CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS": "1", "CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "1"}
CLAUDE_NOTE = ("Claude Code note: the Director and worker models for this project are recorded in "
               "`.harness/models.json` (`claude` section). The model and effort of a running session are set "
               "in the app's model picker or at launch; editing configuration does not switch the current session.")


def claude_entry(*, import_agents: bool, entrypoint: str | None) -> str:
    """Body of the harness-owned Claude instruction block.

    import_agents: add `@AGENTS.md` (the file Claude would otherwise read natively).
    entrypoint: Director entry text to inline when AGENTS.md belongs to the project.
    """
    parts = ["@AGENTS.md"] if import_agents else []
    if entrypoint:
        parts.append(entrypoint.strip())
    parts.append(CLAUDE_NOTE)
    return "\n\n".join(parts) + "\n"


def claude_block_merge(existing: str | None, body: str) -> str:
    """Create, or replace only the marked block in, a Claude instruction file."""
    block = f"{CLAUDE_BEGIN}\n{body.rstrip()}\n{CLAUDE_END}\n"
    if existing is None or not existing.strip():
        return block
    if existing.count(CLAUDE_BEGIN) != existing.count(CLAUDE_END) or existing.count(CLAUDE_BEGIN) > 1:
        raise ValueError("Malformed AI in de Klas block in Claude instructions")
    if CLAUDE_BEGIN in existing:
        start = existing.index(CLAUDE_BEGIN)
        end = existing.index(CLAUDE_END) + len(CLAUDE_END)
        if end < start:
            raise ValueError("Malformed AI in de Klas block in Claude instructions")
        tail = existing[end:].lstrip("\n")
        return existing[:start] + block + ("\n" + tail if tail else "")
    return block + "\n" + existing


def claude_agent_md(text: str, worker: dict) -> str:
    """Set model/effort in a .claude/agents/<role>.md frontmatter; body unchanged."""
    if not text.startswith("---\n") or "\n---\n" not in text[4:]:
        raise ValueError("Claude agent file has no frontmatter")
    head, body = text[4:].split("\n---\n", 1)
    lines = [l for l in head.split("\n") if not l.startswith(("model:", "effort:"))]
    at = next((i + 1 for i, l in enumerate(lines) if l.startswith("description:")), len(lines))
    lines[at:at] = [f"model: {worker['model']}", f"effort: {worker['effort']}"]
    return "---\n" + "\n".join(lines) + "\n---\n" + body


def claude_settings_merge(existing: str | None, models: dict, *, explicit: bool) -> tuple[str, dict]:
    """Merge harness keys into .claude/settings.local.json; return (text, effective director).

    Existing model/effortLevel are project preferences and survive unless the user chose explicitly.
    The one-worker env limits are harness rules and are always set.
    """
    data = json.loads(existing) if existing and existing.strip() else {}
    if not isinstance(data, dict) or not isinstance(data.get("env", {}), dict):
        raise ValueError("Claude settings must be a JSON object with an object `env`")
    director = models["claude"]["director"]
    if explicit or "model" not in data:
        data["model"] = director["model"]
    if explicit or "effortLevel" not in data:
        data["effortLevel"] = director["effort"]
    data.setdefault("env", {}).update(CLAUDE_ENV)
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n", {"model": data["model"], "effort": data["effortLevel"]}


# ---- Codex config.toml model keys (configure_models) --------------------------

_CODEX_ROOT_KEYS = ("model", "model_reasoning_effort")
_CODEX_AGENT_KEYS = ("default_subagent_model", "default_subagent_reasoning_effort")
_ASSIGN = re.compile(r"^\s*([A-Za-z0-9_\-]+)\s*=")
NL = chr(10)


def codex_config_patch(text: str, settings: dict) -> str:
    """Set the four Codex model keys in config.toml text; every other line is kept verbatim.

    `settings` has the shape returned by codex_settings(). Lines inside multi-line
    strings are never treated as keys.
    """
    import tomllib
    root_values = {k: settings[k] for k in _CODEX_ROOT_KEYS}
    agent_values = {k: settings["agents"][k] for k in _CODEX_AGENT_KEYS}
    out, section, in_string, agents_at = [], "", None, None
    written: set[tuple[str, str]] = set()
    for line in text.splitlines(keepends=True):
        if in_string:
            out.append(line)
            if line.count(in_string) % 2 == 1:
                in_string = None
            continue
        stripped = line.strip()
        if stripped.startswith("["):
            section = stripped.split("#", 1)[0].strip()
            out.append(line if line.endswith(NL) else line + NL)
            if section == "[agents]":
                agents_at = len(out)
            continue
        match = _ASSIGN.match(line)
        key = match.group(1) if match else None
        values = root_values if section == "" else agent_values if section == "[agents]" else {}
        if key in values:
            # Replace in place (keeps the installer's layout); drop any duplicate.
            if (section, key) not in written:
                out.append(f"{key} = {json.dumps(values[key])}" + NL)
                written.add((section, key))
            continue
        for quote in ('"""', "'''"):
            if line.count(quote) % 2 == 1:
                in_string = quote
                break
        out.append(line)
    missing_agents = [f"{k} = {json.dumps(v)}" + NL for k, v in agent_values.items() if ("[agents]", k) not in written]
    if agents_at is not None:
        out[agents_at:agents_at] = missing_agents
    elif missing_agents:
        if out and not out[-1].endswith(NL):
            out[-1] += NL
        out += ([NL] if out else []) + ["[agents]" + NL] + missing_agents
    merged = "".join(f"{k} = {json.dumps(v)}" + NL for k, v in root_values.items() if ("", k) not in written) + "".join(out)
    parsed = tomllib.loads(merged)
    if any(parsed.get(k) != v for k, v in root_values.items()) or any(
            parsed.get("agents", {}).get(k) != v for k, v in agent_values.items()):
        raise ValueError("Could not verify the patched Codex configuration")
    return merged

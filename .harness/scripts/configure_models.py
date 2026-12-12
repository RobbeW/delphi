#!/usr/bin/env python3
"""Show, validate, choose and apply the Director/worker models recorded in .harness/models.json.

Used by the installer handoff and by the first project chat. Stdlib only.

  python .harness/scripts/configure_models.py --show
  python .harness/scripts/configure_models.py --validate
  python .harness/scripts/configure_models.py --set --providers claude,codex \\
      --director claude=claude-opus-5-5:high --worker claude=claude-sonnet-5-5:low \\
      --worker claude.reviewer=claude-opus-5-5:medium
  python .harness/scripts/configure_models.py --apply      # re-apply models.json to the adapters

A changed choice applies from a new chat session; a running session cannot switch itself.
"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timezone
import json
from pathlib import Path
import sys
import tomllib
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
import model_adapters as adapters  # noqa: E402

MODELS = ".harness/models.json"
CATALOG = ".harness/model-catalog.json"
CODEX_CONFIG = ".codex/config.toml"
CLAUDE_SETTINGS = ".claude/settings.local.json"


class ConfigureError(Exception):
    pass


def read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise ConfigureError(f"{path.name} is not valid JSON: {exc}") from exc


def regular(root: Path, rel: str) -> Path:
    path = root / rel
    for item in (path, *path.parents):
        if item == root:
            break
        if item.is_symlink():
            raise ConfigureError(f"{rel} points to another location; fix it manually")
    return path


def load(root: Path) -> tuple[dict | None, dict]:
    catalog = read_json(regular(root, CATALOG))
    path = regular(root, MODELS)
    return (read_json(path) if path.is_file() else None), catalog


def build_choice(current: dict | None, catalog: dict, args) -> dict:
    if args.json:
        source = sys.stdin.read() if args.json == "-" else Path(args.json).read_text(encoding="utf-8")
        try:
            return json.loads(source)
        except ValueError as exc:
            raise ConfigureError(f"--json is not valid JSON: {exc}") from exc
    providers = ([p.strip() for p in args.providers.split(",") if p.strip()] if args.providers
                 else (current or {}).get("providers") or list(adapters.PROVIDERS))
    try:
        choice = adapters.choice_from_entries(catalog, providers, args.director or [], args.worker or [], current)
    except ValueError as exc:
        raise ConfigureError(str(exc)) from exc
    for text in args.clear_role or []:
        provider, _, role = text.partition(".")
        choice.get(provider, {}).get("workers", {}).pop(role, None)
    return choice


def effective(root: Path, models: dict) -> list[str]:
    """Compare adapter files with models.json; return human-readable mismatches."""
    problems = []
    if "codex" in models.get("providers", []):
        path = regular(root, CODEX_CONFIG)
        if not path.is_file():
            problems.append(f"{CODEX_CONFIG} is missing; rerun the installer to add Codex")
        else:
            config = tomllib.loads(path.read_text(encoding="utf-8"))
            want = adapters.codex_settings(models)
            for key in ("model", "model_reasoning_effort"):
                if config.get(key) != want[key]:
                    problems.append(f"codex {key}: file has {config.get(key)!r}, models.json has {want[key]!r}")
            for key, value in want["agents"].items():
                if config.get("agents", {}).get(key) != value:
                    problems.append(f"codex agents.{key}: file has {config.get('agents', {}).get(key)!r}, models.json has {value!r}")
            if config.get("agents", {}).get("max_concurrent_threads_per_session") != 1:
                problems.append("codex agents.max_concurrent_threads_per_session is not 1")
        for role in adapters.ROLES:
            rp = regular(root, f".codex/agents/{role}.toml")
            if rp.is_file():
                data = tomllib.loads(rp.read_text(encoding="utf-8"))
                override = models["codex"]["workers"].get(role)
                got = (data.get("model"), data.get("model_reasoning_effort"))
                want_role = (override["model"], override["effort"]) if override else (None, None)
                if got != want_role:
                    problems.append(f"codex role {role}: file has {got}, models.json expects {want_role}")
    if "claude" in models.get("providers", []):
        path = regular(root, CLAUDE_SETTINGS)
        if not path.is_file():
            problems.append(f"{CLAUDE_SETTINGS} is missing; rerun the installer to add Claude Code")
        else:
            settings = read_json(path)
            director = models["claude"]["director"]
            if (settings.get("model"), settings.get("effortLevel")) != (director["model"], director["effort"]):
                problems.append(f"claude settings: file has {settings.get('model')!r}/{settings.get('effortLevel')!r}, "
                                f"models.json has {director['model']!r}/{director['effort']!r}")
            for key, value in adapters.CLAUDE_ENV.items():
                if settings.get("env", {}).get(key) != value:
                    problems.append(f"claude settings env {key} is not {value!r}")
        for role in adapters.ROLES:
            ap = regular(root, f".claude/agents/{role}.md")
            if ap.is_file():
                text = ap.read_text(encoding="utf-8")
                worker = adapters.worker_for(models, "claude", role)
                if f"\nmodel: {worker['model']}\neffort: {worker['effort']}\n" not in text:
                    problems.append(f"claude role {role}: frontmatter does not match {worker['model']}:{worker['effort']}")
            else:
                problems.append(f".claude/agents/{role}.md is missing; rerun the installer to add Claude Code")
    return problems


def planned_files(root: Path, models: dict) -> dict[str, str]:
    """New text for every adapter file that must change."""
    changes: dict[str, str] = {}

    def plan(rel: str, new: str) -> None:
        old = regular(root, rel).read_text(encoding="utf-8")
        if old != new:
            changes[rel] = new

    if "codex" in models["providers"]:
        path = regular(root, CODEX_CONFIG)
        if not path.is_file():
            raise ConfigureError(f"{CODEX_CONFIG} is missing; rerun the installer to add Codex")
        try:
            plan(CODEX_CONFIG, adapters.codex_config_patch(path.read_text(encoding="utf-8"), adapters.codex_settings(models)))
        except (ValueError, tomllib.TOMLDecodeError) as exc:
            raise ConfigureError(f"{CODEX_CONFIG} needs a manual fix: {exc}") from exc
        for role in adapters.ROLES:
            rel = f".codex/agents/{role}.toml"
            if regular(root, rel).is_file():
                plan(rel, adapters.codex_role_toml(regular(root, rel).read_text(encoding="utf-8"),
                                                   models["codex"]["workers"].get(role)))
    if "claude" in models["providers"]:
        path = regular(root, CLAUDE_SETTINGS)
        if not path.is_file():
            raise ConfigureError(f"{CLAUDE_SETTINGS} is missing; rerun the installer to add Claude Code")
        try:
            text, _ = adapters.claude_settings_merge(path.read_text(encoding="utf-8"), models, explicit=True)
        except ValueError as exc:
            raise ConfigureError(f"{CLAUDE_SETTINGS} needs a manual fix: {exc}") from exc
        plan(CLAUDE_SETTINGS, text)
        for role in adapters.ROLES:
            rel = f".claude/agents/{role}.md"
            if not regular(root, rel).is_file():
                raise ConfigureError(f"{rel} is missing; rerun the installer to add Claude Code")
            try:
                plan(rel, adapters.claude_agent_md(regular(root, rel).read_text(encoding="utf-8"),
                                                   adapters.worker_for(models, "claude", role)))
            except ValueError as exc:
                raise ConfigureError(f"{rel} needs a manual fix: {exc}") from exc
    return changes


def write_all(root: Path, files: dict[str, str]) -> str | None:
    """Back up then write; restore everything if any write fails."""
    if not files:
        return None
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S-") + uuid.uuid4().hex[:8]
    backup_rel = f".harness/backups/{stamp}-configure"
    originals = {rel: (root / rel).read_bytes() if (root / rel).is_file() else None for rel in files}
    written = []
    try:
        for rel, original in originals.items():
            if original is not None:
                backup = root / backup_rel / rel
                backup.parent.mkdir(parents=True, exist_ok=True)
                backup.write_bytes(original)
        for rel, text in files.items():
            path = regular(root, rel)
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_name(path.name + ".tmp")
            tmp.write_text(text, encoding="utf-8", newline="\n")
            written.append(rel)
            tmp.replace(path)
    except OSError:
        for rel in written:
            original = originals[rel]
            if original is None:
                (root / rel).unlink(missing_ok=True)
            else:
                (root / rel).write_bytes(original)
        raise
    return backup_rel


def summary(models: dict) -> list[str]:
    lines = [f"Status: {models.get('status')} (source: {models.get('source')}, updated {models.get('updated')})",
             f"Providers: {', '.join(models.get('providers', []))}; workers at a time: {models.get('max_concurrent_workers')}"]
    for provider in models.get("providers", []):
        section = models.get(provider, {})
        d = section.get("director", {})
        lines.append(f"  {provider} Director: {d.get('model')} ({d.get('effort')})")
        for role, w in section.get("workers", {}).items():
            lines.append(f"  {provider} worker {role}: {w.get('model')} ({w.get('effort')})")
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--show", action="store_true", help="print the recorded choice and adapter mismatches")
    action.add_argument("--validate", action="store_true", help="exit 1 when models.json or adapters disagree")
    action.add_argument("--set", action="store_true", help="record a choice, then apply it")
    action.add_argument("--apply", action="store_true", help="re-apply models.json to the adapter files")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--providers", help="comma-separated: codex, claude")
    parser.add_argument("--director", action="append", metavar="PROVIDER=MODEL:EFFORT")
    parser.add_argument("--worker", action="append", metavar="PROVIDER[.ROLE]=MODEL:EFFORT")
    parser.add_argument("--clear-role", action="append", metavar="PROVIDER.ROLE", help="remove a role override")
    parser.add_argument("--json", metavar="FILE|-", help="complete models.json content")
    parser.add_argument("--source", default="first-chat", choices=("first-chat", "installer", "cli"))
    parser.add_argument("--allow-unlisted", action="store_true", help="accept well-formed ids missing from the catalogue")
    parser.add_argument("--dry-run", action="store_true", help="show what would change; write nothing")
    args = parser.parse_args(argv)
    root = args.root.expanduser().resolve()
    try:
        current, catalog = load(root)
        if args.show or args.validate:
            if current is None:
                print(f"{MODELS} is missing: no model choice recorded yet. Ask the user, then use --set.")
                return 1 if args.validate else 0
            errors = adapters.validate(current, catalog, allow_unlisted=args.allow_unlisted)
            problems = errors + effective(root, current)
            print("\n".join(summary(current)))
            if current.get("status") == "unset":
                print("Choice not confirmed yet: ask the user, then run --set.")
            for problem in problems:
                print("Problem: " + problem)
            if args.validate:
                if not problems:
                    print("Model choice and adapter files agree.")
                return 1 if problems or current.get("status") != "set" else 0
            return 0
        if args.set:
            choice = build_choice(current, catalog, args)
            choice.update(status="set", source=args.source, updated=date.today().isoformat(),
                          max_concurrent_workers=1, schema=1)
        else:
            if current is None:
                raise ConfigureError(f"{MODELS} is missing; use --set first")
            choice = current
        errors = adapters.validate(choice, catalog, allow_unlisted=args.allow_unlisted)
        if errors:
            raise ConfigureError("Model choice not valid:\n  " + "\n  ".join(errors))
        files = planned_files(root, choice)
        if args.set:
            files[MODELS] = json.dumps(choice, indent=2, ensure_ascii=False) + "\n"
            if current is not None and regular(root, MODELS).read_text(encoding="utf-8") == files[MODELS]:
                del files[MODELS]
        print("\n".join(summary(choice)))
        if args.dry_run:
            print("Dry run; would change: " + (", ".join(sorted(files)) or "nothing"))
            return 0
        backup = write_all(root, files)
        remaining = effective(root, choice)
        if remaining:
            raise ConfigureError("Applied, but adapter check still reports:\n  " + "\n  ".join(remaining))
        print("Changed: " + (", ".join(sorted(files)) or "nothing (already up to date)"))
        if backup:
            print(f"Backup of previous files: {backup}")
        print("Start a new chat session for the new models to take effect; this session keeps its current model.")
        return 0
    except ConfigureError as exc:
        print("Model configuration failed: " + str(exc), file=sys.stderr)
        return 2
    except OSError as exc:
        print("Model configuration failed: " + str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

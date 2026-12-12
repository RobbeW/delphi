#!/usr/bin/env python3
"""Keep installed harness files local. Never remove tracked files from Git automatically."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

BEGIN = b"# BEGIN AI IN DE KLAS LOCAL HARNESS"
END = b"# END AI IN DE KLAS LOCAL HARNESS"
PATHS = (".harness", "HARNESS_START_HERE.md", "AGENTS.md", "brand_motion.md", ".codex/config.toml",
         ".codex/agents/explorer.toml", ".codex/agents/builder.toml",
         ".codex/agents/reviewer.toml", "CLAUDE.md", "CLAUDE.local.md", ".claude/settings.local.json",
         ".claude/agents/explorer.md", ".claude/agents/builder.md", ".claude/agents/reviewer.md",
         ".claude/skills/grading-feedback", ".claude/skills/bordboek", ".venv")
FOLDERS = {".harness", ".venv", ".claude/skills/grading-feedback", ".claude/skills/bordboek"}
RULES = (BEGIN + b"\n" + b"\n".join(
    ("/" + p + ("/" if p in FOLDERS else "")).encode() for p in PATHS
) + b"\n" + END + b"\n")


def merge_ignore(existing: bytes) -> bytes:
    """Preserve other rules and place our block last so earlier negations cannot undo it."""
    if existing.count(BEGIN) != existing.count(END) or existing.count(BEGIN) > 1:
        raise ValueError("Malformed local-harness ignore block; reconcile .gitignore first")
    if BEGIN in existing:
        start, end = existing.index(BEGIN), existing.index(END) + len(END)
        if end < start:
            raise ValueError("Malformed local-harness ignore block")
        if existing[end:end + 2] == b"\r\n":
            end += 2
        elif existing[end:end + 1] == b"\n":
            end += 1
        existing = existing[:start] + existing[end:]
    return existing + (b"\n" if existing and not existing.endswith(b"\n") else b"") + RULES


def in_repository(root: Path) -> bool:
    if not shutil.which("git"):
        raise RuntimeError("Git unavailable; cannot audit whether harness paths are already tracked")
    result = subprocess.run(["git", "-C", str(root), "rev-parse", "--is-inside-work-tree"],
                            capture_output=True, text=True, encoding="utf-8", errors="replace")
    return result.returncode == 0 and result.stdout.strip() == "true"


def tracked_paths(root: Path) -> list[str]:
    if not root.exists() or not in_repository(root):
        return []
    result = subprocess.run(["git", "-C", str(root), "ls-files", "-z", "--", *PATHS],
                            capture_output=True, check=True)
    paths = [p.decode("utf-8", errors="replace") for p in result.stdout.split(b"\0") if p]
    # GUI adoption can preserve existing shared project instructions unchanged.
    # Their hashes establish that no harness content was added to those shared files.
    state_file = root / ".harness/install-state.json"
    if state_file.is_file() and not state_file.is_symlink():
        state = json.loads(state_file.read_text(encoding="utf-8"))
        preserved = state.get("preserved_project_files", {})
        for rel in ("AGENTS.md", "brand_motion.md", "CLAUDE.md"):
            file = root / rel
            if file.is_file() and not file.is_symlink() and hashlib.sha256(file.read_bytes()).hexdigest() == preserved.get(rel):
                paths = [p for p in paths if p != rel]
    return paths


def audit(root: Path) -> list[str]:
    problems = []
    tracked = tracked_paths(root)
    if tracked:
        problems.append("Harness paths already tracked (ignore rules do not untrack them): " + ", ".join(tracked))
    ignore = root / ".gitignore"
    if not ignore.is_file() or ignore.is_symlink():
        problems.append("Missing regular project-root .gitignore")
        return problems
    if merge_ignore(ignore.read_bytes()) != ignore.read_bytes():
        problems.append("Local-harness ignore block is missing, outdated, or overridden by later rules")
    if in_repository(root):
        probes = ["HARNESS_START_HERE.md", ".harness/DIRECTOR.md", "AGENTS.md", "brand_motion.md", ".codex/config.toml",
                  ".codex/agents/explorer.toml", ".codex/agents/builder.toml",
                  ".codex/agents/reviewer.toml", "CLAUDE.md", "CLAUDE.local.md", ".claude/settings.local.json",
                  ".claude/agents/explorer.md", ".claude/agents/builder.md", ".claude/agents/reviewer.md",
                  ".claude/skills/grading-feedback/SKILL.md", ".claude/skills/bordboek/SKILL.md",
                  ".venv/pyvenv.cfg"]
        for path in probes:
            result = subprocess.run(["git", "-C", str(root), "check-ignore", "--no-index", "--quiet", "--", path],
                                    capture_output=True)
            if result.returncode:
                problems.append(f"Git does not ignore: {path}")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2])
    parser.add_argument("--apply", action="store_true", help="Merge ignore rules, then audit")
    args = parser.parse_args()
    root = args.root.expanduser().resolve()
    try:
        tracked = tracked_paths(root)
        if tracked:
            raise ValueError("Already tracked; review before removing from the Git index: " + ", ".join(tracked))
        ignore = root / ".gitignore"
        if ignore.is_symlink() or (ignore.exists() and not ignore.is_file()):
            raise ValueError(".gitignore must be a regular file")
        if args.apply:
            original = ignore.read_bytes() if ignore.exists() else b""
            merged = merge_ignore(original)
            if original != merged:
                ignore.write_bytes(merged)
        problems = audit(root)
        if problems:
            raise ValueError("\n".join(problems))
        state = "Git index and ignore behavior verified" if in_repository(root) else "Ignore rules ready for future git init; no current Git repository"
        print(state + ". No files were untracked or removed.")
        return 0
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"Harness Git privacy: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

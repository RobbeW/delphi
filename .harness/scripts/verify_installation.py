#!/usr/bin/env python3
"""Verify the complete harness inventory, including hidden folders."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys

MANIFEST = '.harness/payload-manifest.json'
MUTABLE = {'AGENTS.md', 'brand_motion.md', '.gitignore', '.codex/config.toml',
           '.harness/PROJECT.md', '.harness/DIRECTOR_PLAN.md', '.harness/MEMORY.md',
           'CLAUDE.md', '.claude/settings.local.json'}
MODELS = '.harness/models.json'
# Files that belong to one provider adapter; absent when that provider is not enabled.
PROVIDER_FILES = {'codex': ('.codex/',), 'claude': ('.claude/', 'CLAUDE.md')}
STATE = '.harness/install-state.json'
# Optional teacher modules; their files are present only when the module was chosen.
MODULE_FILES = {'grading-feedback': ('.harness/modules/grading-feedback/', '.claude/skills/grading-feedback/'),
                'bordboek': ('.harness/modules/bordboek/', '.claude/skills/bordboek/')}


def checksum(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def regular(root: Path, rel: str) -> Path:
    key = PurePosixPath(rel)
    if key.is_absolute() or '..' in key.parts or '\\' in rel or key.as_posix() != rel:
        raise ValueError('Invalid inventory path: ' + rel)
    path = root / rel
    if any((root.joinpath(*key.parts[:i])).is_symlink() for i in range(1, len(key.parts) + 1)):
        raise ValueError('Inventory path points to another location: ' + rel)
    if not path.is_file():
        raise ValueError('Missing required harness file: ' + rel)
    return path


def provider_of(rel: str) -> str | None:
    return next((p for p, prefixes in PROVIDER_FILES.items()
                 if any(rel == x or (x.endswith('/') and rel.startswith(x)) for x in prefixes)), None)


def module_of(rel: str) -> str | None:
    return next((m for m, prefixes in MODULE_FILES.items() if rel.startswith(prefixes)), None)


def enabled_modules(root: Path) -> set[str]:
    """Modules recorded by the installer; none when no installation state exists."""
    path = root / STATE
    if not path.is_file() or path.is_symlink():
        return set()
    modules = json.loads(path.read_text(encoding='utf-8')).get('modules', [])
    if not isinstance(modules, list) or not set(modules) <= set(MODULE_FILES):
        raise ValueError('Invalid module list in ' + STATE)
    return set(modules)


def enabled_providers(root: Path) -> set[str]:
    """Providers recorded in an installed models.json; all providers when none is recorded."""
    path = root / MODELS
    if not path.is_file() or path.is_symlink():
        return set(PROVIDER_FILES)
    providers = json.loads(path.read_text(encoding='utf-8')).get('providers')
    if not isinstance(providers, list) or not providers or not set(providers) <= set(PROVIDER_FILES):
        raise ValueError('Invalid provider list in ' + MODELS)
    return set(providers)


def read_manifest(root: Path, providers: set[str] | None = None,
                  modules: set[str] | None = None) -> dict[str, str]:
    manifest = json.loads(regular(root, MANIFEST).read_text(encoding='utf-8'))
    files = manifest.get('files') if isinstance(manifest, dict) else None
    if not isinstance(files, dict) or not files:
        raise ValueError('The harness file inventory is empty or invalid')
    if providers is not None:
        files = {rel: d for rel, d in files.items() if provider_of(rel) in (None, *providers)}
    if modules is not None:
        files = {rel: d for rel, d in files.items() if module_of(rel) in (None, *modules)}
    for rel, digest in files.items():
        if not isinstance(rel, str) or not isinstance(digest, str) or len(digest) != 64:
            raise ValueError('Invalid harness inventory entry')
        regular(root, rel)
    return files


def payload_inventory(root: Path) -> dict[str, str]:
    """Source preflight: every declared file and byte must be present."""
    files = read_manifest(root)
    actual = {p.relative_to(root).as_posix() for p in root.rglob('*')
              if p.is_file() and '__pycache__' not in p.parts and p.suffix != '.pyc'}
    if actual != set(files) | {MANIFEST}:
        raise ValueError('The harness payload differs from its complete file inventory')
    for rel, digest in files.items():
        if checksum(regular(root, rel).read_bytes()) != digest:
            raise ValueError('Harness payload checksum mismatch: ' + rel)
    return {**files, MANIFEST: checksum((root / MANIFEST).read_bytes())}


def verify_installed(root: Path) -> list[str]:
    """Check presence of every file and integrity of shipped runtime helpers/assets.

    Project facts, policies, role settings and instructions may be reconciled in
    the setup chat. Their presence is checked without treating edits as damage.
    """
    files = read_manifest(root, enabled_providers(root), enabled_modules(root))
    for rel, digest in files.items():
        if rel.startswith(('.harness/scripts/', '.harness/assets/')) or (
                module_of(rel) and '/scripts/' in rel):
            if checksum(regular(root, rel).read_bytes()) != digest:
                raise ValueError('Installed runtime checksum mismatch: ' + rel)
    return sorted([*files, MANIFEST])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    try:
        files = verify_installed(args.root.expanduser().resolve())
        print(f'Complete harness verified: {len(files)} files (including hidden .harness/, .codex/ and .claude/ folders).')
        modules = sorted(enabled_modules(args.root.expanduser().resolve()))
        print('Teacher modules: ' + (', '.join(modules) if modules else 'none'))
        for rel in files:
            print('  ' + rel)
        print('Open HARNESS_START_HERE.md. Choose models per provider in .harness/models.json during setup and keep existing project overrides.')
        return 0
    except (OSError, ValueError, TypeError) as exc:
        print('Harness verification failed: ' + str(exc), file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())

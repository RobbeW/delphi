#!/usr/bin/env python3
"""Compress a tool-output file before reading it into model context; retain original."""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import sys

PROJECT_ROOT = Path(__file__).resolve().parents[2]
HEADROOM_VERSION = "0.41.0"


def compress_content(raw: str, model: str = "gpt-4o") -> tuple[str, dict]:
    # Disable telemetry and implicit model downloads in this process only.
    os.environ["HEADROOM_BEACON"] = "off"
    os.environ["HEADROOM_TELEMETRY"] = "off"
    os.environ["DO_NOT_TRACK"] = "1"
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HEADROOM_CCR_BACKEND"] = "memory"
    metrics = {"status": "fallback", "tokens_before": None, "tokens_after": None,
               "tokens_saved": None, "lossless": True, "headroom_version": None}
    try:
        version = importlib.metadata.version("headroom-ai")
        metrics["headroom_version"] = version
        if version != HEADROOM_VERSION:
            metrics["reason"] = f"Expected headroom-ai=={HEADROOM_VERSION}; found {version}"
            return raw, metrics
        from headroom import CompressConfig, compress
        result = compress(
            [{"role": "tool", "tool_call_id": "local-output", "content": raw}],
            model=model,
            config=CompressConfig(mode="agent", protect_recent=0,
                                  compress_system_messages=False,
                                  compress_user_messages=False,
                                  kompress_model="disabled", verify_lossless=True),
        )
        # Upstream catches internal errors and returns originals with zero counts.
        if result.lossless is not True or result.tokens_before <= 0:
            metrics["reason"] = "Headroom returned no verified compression metrics"
            return raw, metrics
        content = result.messages[0]["content"]
        if not isinstance(content, str):
            raise ValueError("Headroom returned non-text content")
        metrics.update(status="compressed" if content != raw else "unchanged",
                       tokens_before=result.tokens_before, tokens_after=result.tokens_after,
                       tokens_saved=result.tokens_saved, transforms=result.transforms_applied,
                       reverted_messages=result.reverted_messages)
        # Upstream may estimate when tokenizer assets are unavailable.
        # Independently verify payload counts; never call estimates measured savings.
        try:
            import tiktoken
            encoder = tiktoken.encoding_for_model(model)
            before, after = len(encoder.encode(raw)), len(encoder.encode(content))
            metrics.update(token_counts="tokenizer", count_scope="tool_payload",
                           tokens_before=before, tokens_after=after, tokens_saved=before - after)
        except Exception:
            metrics["token_counts"] = "estimated_by_headroom"
            metrics["count_scope"] = "headroom_message"
        return content, metrics
    except Exception as exc:
        # Never turn a dependency or runtime error into missing evidence.
        metrics["reason"] = f"{type(exc).__name__}: compression unavailable; returning original"
        return raw, metrics


def prepare(source: Path, cache: Path, model: str = "gpt-4o") -> tuple[str, dict]:
    original = source.read_bytes()
    raw = original.decode("utf-8")
    digest = hashlib.sha256(original).hexdigest()
    cache.mkdir(parents=True, exist_ok=True)
    os.environ["HEADROOM_WORKSPACE_DIR"] = str((cache / "headroom").resolve())
    os.environ["TIKTOKEN_CACHE_DIR"] = str((cache / "tiktoken").resolve())
    stored = cache / f"{digest}.original"
    if stored.exists() and stored.read_bytes() != original:
        raise ValueError("Cached original does not match its content hash")
    if not stored.exists():
        stored.write_bytes(original)
        stored.chmod(0o600)
    compact, metrics = compress_content(raw, model)
    metrics.update(original=str(stored.resolve()), sha256=digest, source=str(source.resolve()),
                   tokenizer_model=model, billed_savings="unknown")
    return compact, metrics


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--cache", type=Path, default=PROJECT_ROOT / ".harness/cache")
    parser.add_argument("--output", type=Path, help="Save compact output and print only metadata")
    parser.add_argument("--model", default="gpt-4o", help="Tokenizer accounting only; no model request")
    args = parser.parse_args()
    if args.output and args.output.resolve() == args.input.resolve():
        parser.error("Output must not replace the input.")
    try:
        compact, metrics = prepare(args.input, args.cache, args.model)
        if args.output:
            with args.output.open("x", encoding="utf-8") as out:
                out.write(compact)
            metrics["output"] = str(args.output.resolve())
        print(json.dumps(metrics, ensure_ascii=False), file=sys.stderr)
        if not args.output:
            sys.stdout.write(compact)
        return 0
    except (OSError, UnicodeError, ValueError) as exc:
        print(f"Context helper: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

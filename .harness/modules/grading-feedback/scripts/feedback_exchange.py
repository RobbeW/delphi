#!/usr/bin/env python3
"""Offline, pseudonymized feedback exchange for teacher-reviewed deductions.

This tool never uploads anything and never calls an AI provider. It builds a
small request file that a teacher may choose to hand to an external assistant,
keeps the identity links in a separate private file, and validates the reply
before writing local draft feedback.

export  reviewed.json + public error catalogue -> requests/<batch>.json (shareable)
        and links/<batch>.json (private, never share)
import  reply.json -> drafts/<batch>.json, after strict validation against the
        private links and the current local review revisions
check   scan a request file for unexpected keys and for private markers
        (names, classes, IDs: one per line in a local text file)

Formats (adapt the field names in your project, keep the rules):
  reviewed.json  {"format": "aik-reviewed-v1", "items": [{"submission": "<local key>",
                  "revision": 3, "deductions": [{"exercise": "2", "criterion": "readability",
                  "error_codes": ["R01"]}]}]}   any other private fields are ignored
  catalogue      {"criteria": ["functional", ...], "codes": {"R01": {"criterion":
                  "readability", "observation": "...", "correction": "..."}}}
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
from uuid import uuid4

REVIEWED_FORMAT = "aik-reviewed-v1"
REQUEST_FORMAT = "aik-feedback-request-v1"
REPLY_FORMAT = "aik-feedback-reply-v1"
DRAFT_FORMAT = "aik-feedback-drafts-v1"
HEX32 = re.compile(r"[0-9a-f]{32}")
# Exercise numbers only (2, 2.1, 3b): free text here could carry a name.
EXERCISE = re.compile(r"[0-9]{1,3}(?:\.[0-9]{1,3})?[a-z]?")
REQUEST_KEYS = {"format", "batch_id", "instructions", "items", "error_catalog"}
ITEM_KEYS = {"id", "deductions"}
DEDUCTION_KEYS = {"target", "exercise", "criterion", "error_codes"}
PRIORITY_KEYS = {"target", "title", "observation", "correction"}
MAX_TEXT = 600
INSTRUCTIONS = (
    "Write short, concrete feedback for a secondary-school pupil for each item. Return JSON with "
    "format '" + REPLY_FORMAT + "', the same batch_id, and items [{id, priorities: [{target, title, "
    "observation, correction}]}] with one to three priorities per item, using only the listed "
    "targets. Do not add scores or other fields.")


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temporary.replace(path)


def load_catalog(path: Path) -> dict:
    catalog = load(path)
    criteria, codes = catalog.get("criteria"), catalog.get("codes")
    if (not isinstance(criteria, list) or not criteria or not all(isinstance(c, str) for c in criteria)
            or not isinstance(codes, dict)):
        raise ValueError("The public error catalogue needs 'criteria' and 'codes'.")
    for code, entry in codes.items():
        if (not isinstance(entry, dict) or entry.get("criterion") not in criteria
                or not all(isinstance(entry.get(k), str) and entry[k].strip() for k in ("observation", "correction"))):
            raise ValueError(f"Catalogue entry {code} is incomplete.")
    return catalog


def reviewed_items(path: Path) -> dict[str, dict]:
    data = load(path)
    if not isinstance(data, dict) or data.get("format") != REVIEWED_FORMAT or not isinstance(data.get("items"), list):
        raise ValueError(f"The reviewed file must have format '{REVIEWED_FORMAT}' and an items list.")
    items = {}
    for item in data["items"]:
        key = item.get("submission") if isinstance(item, dict) else None
        if not isinstance(key, str) or not key or key in items or not isinstance(item.get("revision"), int):
            raise ValueError("Each reviewed item needs a unique submission key and an integer revision.")
        items[key] = item
    return items


def export_batch(reviewed: Path, catalog_path: Path, workspace: Path, only: set[str] | None = None) -> tuple[Path, Path, int]:
    """Build the request from allowlisted fields only; nothing is copied and scrubbed."""
    catalog = load_catalog(catalog_path)
    criteria, codes = set(catalog["criteria"]), catalog["codes"]
    batch_id, items, links, dropped = uuid4().hex, [], {}, 0
    for key, item in reviewed_items(reviewed).items():
        if only is not None and key not in only:
            continue
        rows, targets = [], {}
        for deduction in item.get("deductions") or []:
            exercise, criterion = str(deduction.get("exercise", "")), deduction.get("criterion")
            if not EXERCISE.fullmatch(exercise) or criterion not in criteria:
                raise ValueError("A deduction needs an exercise number such as 2, 2.1 or 3b and a criterion from the catalogue.")
            target = f"{exercise}.{criterion}"
            if target in targets:
                raise ValueError("Each exercise and criterion may appear once per item.")
            raw = deduction.get("error_codes") or []
            kept = sorted({c for c in raw if isinstance(c, str) and c in codes and codes[c]["criterion"] == criterion})
            dropped += len(raw) - len(kept)
            rows.append({"target": target, "exercise": exercise, "criterion": criterion, "error_codes": kept})
            targets[target] = {"exercise": exercise, "criterion": criterion}
        if not rows:
            continue
        item_id = uuid4().hex  # fresh on every export, never derived from roster or submission values
        items.append({"id": item_id, "deductions": rows})
        links[item_id] = {"submission": key, "revision": item["revision"], "targets": targets}
    if not items:
        raise ValueError("No reviewed deductions to export.")
    used = sorted({c for item in items for row in item["deductions"] for c in row["error_codes"]})
    request = {"format": REQUEST_FORMAT, "batch_id": batch_id, "instructions": INSTRUCTIONS,
               "items": sorted(items, key=lambda i: i["id"]),
               "error_catalog": {c: {k: codes[c][k] for k in ("observation", "correction")} for c in used}}
    problems = request_problems(request)
    if problems:
        raise ValueError("Request self-check failed: " + "; ".join(problems))
    request_path = workspace / "feedback-exchange/requests" / f"{batch_id}.json"
    links_path = workspace / "feedback-exchange/links" / f"{batch_id}.json"
    save(links_path, {"batch_id": batch_id, "items": links})
    save(request_path, request)
    return request_path, links_path, dropped


def request_problems(request, markers: list[str] = ()) -> list[str]:
    problems = []
    if not isinstance(request, dict) or set(request) != REQUEST_KEYS:
        return ["unexpected top-level keys"]
    if request["format"] != REQUEST_FORMAT or not HEX32.fullmatch(str(request["batch_id"])):
        problems.append("wrong format or batch id")
    for item in request["items"]:
        if set(item) != ITEM_KEYS or not HEX32.fullmatch(str(item["id"])):
            problems.append("unexpected item keys or id")
            continue
        for row in item["deductions"]:
            if set(row) != DEDUCTION_KEYS:
                problems.append("unexpected deduction keys")
    for entry in request["error_catalog"].values():
        if set(entry) != {"observation", "correction"}:
            problems.append("unexpected catalogue keys")
    serialized = json.dumps(request, ensure_ascii=False).casefold()
    problems += [f"private marker found (line {n})" for n, m in enumerate(markers, 1)
                 if m.strip() and m.strip().casefold() in serialized]
    return problems


def import_batch(reply_path: Path, reviewed: Path, workspace: Path) -> tuple[Path, int, bool]:
    """Validate the whole reply before writing; write drafts only, never marks."""
    reply = load(reply_path)
    if (not isinstance(reply, dict) or set(reply) != {"format", "batch_id", "items"}
            or reply["format"] != REPLY_FORMAT or not HEX32.fullmatch(str(reply["batch_id"]))
            or not isinstance(reply["items"], list) or not reply["items"]):
        raise ValueError(f"The reply must contain only format '{REPLY_FORMAT}', batch_id and items.")
    batch_id = reply["batch_id"]
    links_path = workspace / "feedback-exchange/links" / f"{batch_id}.json"
    if not links_path.is_file():
        raise ValueError("Unknown batch: it was not exported from this private workspace.")
    links, current = load(links_path)["items"], reviewed_items(reviewed)
    drafts, seen = [], set()
    for item in reply["items"]:
        if (not isinstance(item, dict) or set(item) != {"id", "priorities"} or item.get("id") not in links
                or item["id"] in seen):
            raise ValueError("The reply has an unknown, duplicate or malformed item.")
        seen.add(item["id"])
        link = links[item["id"]]
        local = current.get(link["submission"])
        if local is None or local["revision"] != link["revision"]:
            raise ValueError("A review changed after export. Export a new batch.")
        priorities = item["priorities"]
        if not isinstance(priorities, list) or not 1 <= len(priorities) <= 3:
            raise ValueError("Each item needs one to three priorities.")
        for priority in priorities:
            if (not isinstance(priority, dict) or set(priority) != PRIORITY_KEYS
                    or priority["target"] not in link["targets"]
                    or not all(isinstance(v, str) and v.strip() and len(v) <= MAX_TEXT for v in priority.values())):
                raise ValueError("A priority has unexpected fields, an unknown target or invalid text.")
        drafts.append({"submission": link["submission"], "revision": link["revision"], "status": "draft",
                       "priorities": [{**link["targets"][p["target"]], **{k: p[k].strip() for k in ("title", "observation", "correction")}}
                                      for p in priorities]})
    output = workspace / "feedback-exchange/drafts" / f"{batch_id}.json"
    payload = {"format": DRAFT_FORMAT, "batch_id": batch_id,
               "items": sorted(drafts, key=lambda d: d["submission"])}
    if output.is_file():
        if load(output) == payload:
            return output, len(drafts), False  # unchanged retry: safe no-op
        raise ValueError("Drafts for this batch already exist with different content. Export a new batch.")
    save(output, payload)
    return output, len(drafts), True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--workspace", type=Path, required=True, help="private local grading workspace")
    sub = parser.add_subparsers(dest="command", required=True)
    out = sub.add_parser("export")
    out.add_argument("reviewed", type=Path)
    out.add_argument("--catalog", type=Path, required=True, help="public error catalogue JSON")
    out.add_argument("--only", type=Path, help="text file with the submission keys the teacher selected")
    back = sub.add_parser("import")
    back.add_argument("reply", type=Path)
    back.add_argument("--reviewed", type=Path, required=True, help="current local reviewed.json")
    scan = sub.add_parser("check")
    scan.add_argument("request", type=Path)
    scan.add_argument("--markers", type=Path, help="local text file: one private marker per line")
    args = parser.parse_args(argv)
    try:
        if args.command == "export":
            only = None
            if args.only:
                only = {line.strip() for line in args.only.read_text(encoding="utf-8").splitlines() if line.strip()}
            request, links, dropped = export_batch(args.reviewed, args.catalog, args.workspace, only)
            print(f"Shareable request: {request}\nPrivate links (never share): {links}")
            if dropped:
                print(f"{dropped} error code(s) were not in the public catalogue and were left out.")
            print("Nothing was uploaded. Share only the request file, and only if the teacher decides to.")
        elif args.command == "import":
            output, count, written = import_batch(args.reply, args.reviewed, args.workspace)
            state = "written" if written else "already imported (unchanged)"
            print(f"{count} draft item(s) {state}: {output}\nMarks were not changed. Review drafts before release.")
        else:
            markers = []
            if args.markers:
                markers = args.markers.read_text(encoding="utf-8").splitlines()
            problems = request_problems(load(args.request), markers)
            if problems:
                print("Request check failed:\n  " + "\n  ".join(problems), file=sys.stderr)
                return 3
            print("Request check passed: only allowed keys and no listed private markers.")
        return 0
    except (OSError, ValueError, KeyError, TypeError) as exc:
        print("Error: " + str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

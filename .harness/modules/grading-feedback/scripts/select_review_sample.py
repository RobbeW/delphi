#!/usr/bin/env python3
"""Choose the submissions a teacher reviews personally, and check the calibration.

Run this locally on the teacher's own computer. It reads a CSV of provisional
scores, prints only aggregate numbers, and writes the selection to a file you
choose. Do not paste real rows into an AI chat.

select   pick a stratified sample (default 25% of the class): lowest, highest,
         closest to the median, closest to the mean, statistical outliers,
         further extremes, and a seeded random share. Submissions without a
         score, with a flag, or close to the pass mark are always listed for
         review in addition to the sample.
compare  compare the teacher's own scores on the sample with the provisional
         scores and say whether the remaining proposals may be used.
"""
from __future__ import annotations

import argparse
import csv
import math
from pathlib import Path
import random
import secrets
import statistics
import sys


def read_rows(path: Path, id_column: str) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows:
        raise ValueError("The CSV has no rows.")
    if id_column not in rows[0]:
        raise ValueError(f"Column '{id_column}' is missing.")
    ids = [row[id_column].strip() for row in rows]
    if any(not value for value in ids) or len(set(ids)) != len(ids):
        raise ValueError("Every row needs a unique, non-empty identifier.")
    return rows


def number(value) -> float | None:
    try:
        result = float(str(value).strip().replace(",", "."))
    except ValueError:
        return None
    return result if math.isfinite(result) else None


def describe(scores: list[float]) -> dict:
    stats = {"n": len(scores), "mean": statistics.fmean(scores), "median": statistics.median(scores)}
    if len(scores) >= 4:
        q1, _, q3 = statistics.quantiles(scores, n=4, method="inclusive")
        iqr = q3 - q1
        stats.update(q1=q1, q3=q3, low_fence=q1 - 1.5 * iqr, high_fence=q3 + 1.5 * iqr)
    return stats


def select(rows: list[dict], *, id_column: str = "id", score_column: str = "score",
           flag_column: str = "flag", fraction: float = 0.25, seed: int | None = None,
           pass_mark: float | None = None, margin: float = 0.0,
           exclude: set[str] = frozenset()) -> dict:
    if not 0 < fraction <= 1:
        raise ValueError("The fraction must be above 0 and at most 1.")
    if score_column not in rows[0]:
        raise ValueError(f"Column '{score_column}' is missing.")
    seed = secrets.randbelow(2**32) if seed is None else seed
    must, pool = {}, []
    for row in rows:
        key, score = row[id_column].strip(), number(row[score_column])
        reasons = []
        if score is None:
            reasons.append("no usable score")
        if row.get(flag_column, "").strip():
            reasons.append("flagged: " + row[flag_column].strip())
        if score is not None and pass_mark is not None and abs(score - pass_mark) <= margin:
            reasons.append("near pass mark")
        if reasons:
            must[key] = {"id": key, "score": score, "reasons": reasons}
        if score is not None and key not in exclude:
            pool.append((key, score))
    target = min(len(pool), max(1, math.ceil(fraction * len(rows)))) if pool else 0
    stats = describe([s for _, s in pool]) if pool else {"n": 0}
    chosen: dict[str, dict] = {}
    if target:
        median, mean = stats["median"], stats["mean"]
        ranked = {
            "lowest": sorted(pool, key=lambda r: (r[1], r[0])),
            "highest": sorted(pool, key=lambda r: (-r[1], r[0])),
            "closest to median": sorted(pool, key=lambda r: (abs(r[1] - median), r[0])),
            "closest to mean": sorted(pool, key=lambda r: (abs(r[1] - mean), r[0])),
        }
        outliers = sorted((r for r in pool if "low_fence" in stats
                           and not stats["low_fence"] <= r[1] <= stats["high_fence"]),
                          key=lambda r: (-abs(r[1] - median), r[0]))
        # A random share keeps the sample honest about the ordinary middle.
        structural = target - (target // 4 if target >= 4 else 0)
        cursors = {name: 0 for name in ranked}

        def take(name: str, label: str | None = None) -> None:
            items, i = ranked[name], cursors[name]
            while i < len(items) and items[i][0] in chosen:
                i += 1
            cursors[name] = i + 1
            if i < len(items) and len(chosen) < structural:
                key, score = items[i]
                chosen[key] = {"id": key, "score": score, "reasons": [label or name]}

        for name in ranked:
            take(name)
        for key, score in outliers:
            if key in chosen:
                chosen[key]["reasons"].append("outlier")
            elif len(chosen) < structural:
                chosen[key] = {"id": key, "score": score, "reasons": ["outlier"]}
        names = list(ranked)
        while len(chosen) < structural:
            for name in names:
                take(name, "further " + name.split()[0] if name in ("lowest", "highest") else name)
        rest = sorted(key for key, _ in pool if key not in chosen)
        scores = dict(pool)
        for key in random.Random(seed).sample(rest, target - len(chosen)):
            chosen[key] = {"id": key, "score": scores[key], "reasons": ["random"]}
    return {"seed": seed, "class_size": len(rows), "target": target, "stats": stats,
            "sample": list(chosen.values()),
            "must_review": [item for key, item in must.items() if key not in chosen]}


def write_selection(result: dict, path: Path) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["id", "score", "group", "reasons"])
        for group in ("sample", "must_review"):
            for item in result[group]:
                score = "" if item["score"] is None else f"{item['score']:g}"
                writer.writerow([item["id"], score, group, "; ".join(item["reasons"])])


def compare(rows: list[dict], *, id_column: str, proposed: str, teacher: str,
            step: float, max_item_steps: float, max_mean_steps: float) -> dict:
    differences, missing = [], []
    for row in rows:
        a, b = number(row.get(proposed)), number(row.get(teacher))
        if a is None or b is None:
            missing.append(row[id_column])
        else:
            differences.append((row[id_column], b - a))
    if missing:
        raise ValueError(f"{len(missing)} rows lack a proposed or teacher score; finish the sample first.")
    absolute = [abs(d) for _, d in differences]
    worst = max(absolute)
    mean_abs = statistics.fmean(absolute)
    bias = statistics.fmean(d for _, d in differences)
    passed = worst <= max_item_steps * step and mean_abs <= max_mean_steps * step
    return {"items": len(differences), "changed": sum(1 for a in absolute if a > 1e-9),
            "largest_difference": worst, "mean_absolute_difference": mean_abs,
            "mean_teacher_minus_proposal": bias, "passed": passed}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    pick = sub.add_parser("select", help="choose the teacher-review sample")
    pick.add_argument("scores", type=Path, help="CSV with an id column and a provisional score column")
    pick.add_argument("--output", type=Path, required=True, help="CSV to write the selection to")
    pick.add_argument("--fraction", type=float, default=0.25)
    pick.add_argument("--seed", type=int, help="reuse a seed to reproduce an earlier selection")
    pick.add_argument("--id-column", default="id")
    pick.add_argument("--score-column", default="score")
    pick.add_argument("--flag-column", default="flag", help="non-empty value = always review")
    pick.add_argument("--pass-mark", type=float, help="always review scores within --margin of this mark")
    pick.add_argument("--margin", type=float, default=0.0)
    pick.add_argument("--exclude", type=Path, help="earlier selection CSV; its ids are not drawn again")
    check = sub.add_parser("compare", help="check teacher scores on the sample against the proposals")
    check.add_argument("sample", type=Path, help="CSV with id, proposed and teacher columns")
    check.add_argument("--id-column", default="id")
    check.add_argument("--proposed-column", default="proposed")
    check.add_argument("--teacher-column", default="teacher")
    check.add_argument("--step", type=float, default=0.5, help="smallest score step of the rubric")
    check.add_argument("--max-item-steps", type=float, default=1.0)
    check.add_argument("--max-mean-steps", type=float, default=0.5)
    args = parser.parse_args(argv)
    try:
        if args.command == "select":
            exclude = set()
            if args.exclude:
                exclude = {r["id"].strip() for r in read_rows(args.exclude, "id")}
            result = select(read_rows(args.scores, args.id_column), id_column=args.id_column,
                            score_column=args.score_column, flag_column=args.flag_column,
                            fraction=args.fraction, seed=args.seed, pass_mark=args.pass_mark,
                            margin=args.margin, exclude=exclude)
            write_selection(result, args.output)
            stats = result["stats"]
            print(f"Class size {result['class_size']}; teacher sample {len(result['sample'])} "
                  f"(target {result['target']}); always review {len(result['must_review'])} more.")
            if stats["n"]:
                line = f"Scored: {stats['n']}; mean {stats['mean']:.2f}; median {stats['median']:.2f}"
                if "q1" in stats:
                    line += f"; quartiles {stats['q1']:.2f}-{stats['q3']:.2f}"
                print(line)
            print(f"Seed {result['seed']} (pass --seed {result['seed']} to reproduce). Selection: {args.output}")
            return 0
        result = compare(read_rows(args.sample, args.id_column), id_column=args.id_column,
                         proposed=args.proposed_column, teacher=args.teacher_column, step=args.step,
                         max_item_steps=args.max_item_steps, max_mean_steps=args.max_mean_steps)
        print(f"Sample {result['items']}: teacher changed {result['changed']}; "
              f"largest difference {result['largest_difference']:g}; mean absolute difference "
              f"{result['mean_absolute_difference']:.2f}; mean teacher minus proposal "
              f"{result['mean_teacher_minus_proposal']:+.2f}.")
        if result["passed"]:
            print("Calibration passed: the remaining proposals may go to teacher approval.")
            return 0
        print("Calibration failed: fix the rubric or proposal rules, rescore, and review a new sample "
              "(use --exclude with the earlier selection).")
        return 3
    except (OSError, ValueError, csv.Error) as exc:
        print("Error: " + str(exc), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

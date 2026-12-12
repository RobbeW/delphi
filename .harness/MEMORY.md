# Durable memory

Keep only short, current facts and evidence-supported lessons. Link to raw evidence instead of pasting logs. No credentials or personal student data.

## Project facts

- Grading review: shared contract `eval_grading/REVIEW_CONTRACT.md` (mirrored in jsindeklas `docs/grading-review-contract.md`; change both together). User decisions 2026-12-12: laag/midden/hoog + Director, round 2 = blind reread + Co-Director, at-risk = below pass or within `review_margin` (default 1); panel subagents run one at a time unless the user says otherwise; teacher validation skippable only on explicit user instruction via `approve-unreviewed`.
- Any edit to `eval_grading/app/core.py` changes `engine_hash`: existing workspaces then refuse to load until re-prepared.
- Grading tests on Windows need a test-only `fcntl` stub; test_core.test_intake_and_review and test_review.test_blind_packets_and_private_impact fail there at baseline (2026-12-12).


## Adopted lessons

Format: cue → lesson → evidence path → limits/confidence → date. An untested idea belongs in a task packet, not here.

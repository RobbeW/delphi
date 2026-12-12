# Grading and feedback pipeline module

Helps a teacher build a grading and feedback workflow that keeps student data on their own computer. AI assistance is used to *build and test* the tools with synthetic data, and optionally to draft feedback from a minimal pseudonymized request. Scoring, identity, review and approval stay local and in the teacher's hands.

| File | Purpose |
| --- | --- |
| `SKILL.md` | The playbook the Director follows. Start here. |
| `privacy-audit.yaml` | Runbook to audit where student data travels in an existing project, with a worked reference case. |
| `pipeline-contract.md` | Stages, records, scoring and review rules, report layout and acceptance checks for a local pipeline. |
| `scripts/select_review_sample.py` | Chooses the 25% of the class the teacher reviews personally (extremes, median, mean, outliers, random) and checks calibration. |
| `scripts/feedback_exchange.py` | Reference offline exchange: allowlisted pseudonymized request, private links, strict reply validation, drafts only. |
| `examples/` | Synthetic sample data for trying the scripts. |

Quick try with the synthetic examples (from the project root):

```
python .harness/modules/grading-feedback/scripts/select_review_sample.py select .harness/modules/grading-feedback/examples/scores.example.csv --output sample.csv --pass-mark 10 --margin 0.5
python .harness/modules/grading-feedback/scripts/feedback_exchange.py --workspace demo-workspace export .harness/modules/grading-feedback/examples/reviewed.example.json --catalog .harness/modules/grading-feedback/examples/error-catalog.example.json
```

Both scripts use only the Python standard library, make no network calls and print only aggregate information. Delete `sample.csv` and `demo-workspace/` after trying them.

**Do not edit files in this folder.** The installer verifies them and will not overwrite your changes on the next update. To adapt a script or document, copy it into the project's own code (for example `grading/`) and change the copy. Keep real student data in a private folder outside the project; see `SKILL.md` section 0.

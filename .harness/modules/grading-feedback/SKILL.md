---
name: grading-feedback
description: Build or audit a local-first grading and feedback pipeline for student assessments. Use when a teacher wants help scoring hand-ins, writing student feedback, auditing where student data goes, or using AI for grading without sending identifiable student data to cloud services.
---

# Grading and feedback pipeline — playbook

Distilled from three classroom projects (Blockly in de Klas, JS in de Klas, Python in de Klas / Delphi). Follow `AGENTS.md`, `.harness/DIRECTOR.md` and `.harness/policies/guardrails.md` first; this playbook adds the rules for grading work.

## 0. The boundary that makes it safe

**You, the coding assistant, are cloud compute.** Every file you open, every command output you read and every message you write reaches a cloud model. So:

1. **Never open real student data.** No hand-ins, rosters, score sheets, review stores, reports, private rubrics with calibration notes, or the private workspace. This includes `head`, `cat`, grep output, screenshots and previews. If a command could print student data, do not run it; give it to the teacher to run.
2. **Build and test with synthetic data only.** Create fictional pupils (`synthetic-01`, `Fictieve Leerling`) and fictional work. Put clear markers in synthetic identities, code, paths and notes so tests can detect leaks.
3. **Real data is processed by local programs the teacher runs.** Scoring, identity matching, review, feedback assembly and report rendering run on the teacher's computer, without network calls. You write and verify those programs; you do not run them on real data.
4. **Only a minimal, pseudonymized request may leave the computer, and only when the teacher decides.** It is built from an allowlist of structured fields (section 5). Pseudonymized data is still personal data under the GDPR (AVG); check that the school's policy allows the transfer and that the provider is approved for it.
5. **A proposal never becomes a grade on its own.** Scores and feedback stay drafts until the teacher approves them. Approval binds a saved revision; any later edit invalidates it.

If the teacher asks you to read real submissions "just once", explain this boundary and offer the safe alternative: they paste a redacted or synthetic example, or run a local command that prints only aggregate counts.

**Keep the private workspace outside the project folder.** The assistant can read everything inside the folder it works in, so real hand-ins, rosters, scores, reviews, reports and exchange links belong in a separate folder elsewhere (for example `Documents/<course>-grading-private/`). The pipeline receives that location as a setting (`--workspace`, an environment variable or a local config file that is excluded from Git); it never hard-codes it and never copies data into the project. Paths inside the project are for code, synthetic fixtures and public materials only.

If the teacher insists on a folder inside the project, exclude it from Git and add deny rules as an extra layer (for Claude Code: `permissions.deny` entries such as `Read(./grading/private/**)`, `Grep(./grading/private/**)` and `Glob(./grading/private/**)` in `.claude/settings.local.json`, with the teacher's approval). Say plainly that deny rules do not stop every shell command or script that prints data, so the outside folder remains the safer choice.

## 1. Agree the task contract (Director gate D00)

Inspect the project before asking. Then agree with the teacher, and record in a task packet (`.harness/templates/TASK.md`):

- assessment and hand-in format (PDF export, ZIP from the school platform, code files, paper scans); one representative layout for the first release;
- where real submissions will live: a private workspace **outside the project folder** (default), passed to the tools as a setting; see section 0;
- rubric: criteria with stable IDs, allowed point levels and step, maxima that reconcile to the total, caps, what counts as blank, and what a criterion does *not* reward (for example: starter code earns no points);
- identity and attempt rules: roster matching, duplicates, which attempt counts;
- language and age of the pupils, tone of feedback, brand assets for the reports;
- who approves, and what the pupils receive (card, score breakdown, annotated copy) versus what stays with the teacher;
- whether any external AI help is wanted at all, and for what. Default: none.

The teacher calibrates the rubric. You may draft a key from public materials; label it a draft until the teacher accepts it.

## 2. Audit an existing pipeline

If the project already scores or gives feedback, run `privacy-audit.yaml` before changing anything: trace where identities and work travel, find every transfer, verify controls with synthetic probes, and report a stage table with direct answers. A model name in an "actor" field is attribution, not proof of an LLM call.

## 3. Build the local pipeline

Use `pipeline-contract.md` for the stages, records and acceptance checks: intake and routing → evidence extraction → deterministic scoring core → proposals → teacher review and approval → reports → local release. Key rules:

- Each criterion is scored independently on its own evidence. A syntax error blocks "works" but does not erase evidence of readability or concepts. One underlying mistake is one deduction in one criterion (use an error catalogue mapping each common error to one criterion).
- Distinguish present, proven blank, unreadable, ambiguous and unavailable evidence. Open is not zero.
- Never execute student code with `exec`/`eval` or an unrestricted subprocess. Use a restricted interpreter or sandbox with time and step limits and no network; verify the restriction actually holds (a permission flag that does not block the network is not a sandbox).
- Keep raw scores, effective scores and maxima; format the grade with the true denominator.
- Learner files contain no internal paths, hashes, e-mail addresses or teacher-only notes.

## 4. The teacher-reviewed sample (25% of the class)

Automated or AI-assisted proposals must be checked by the teacher on a deliberately chosen part of the class. Default: **25% of the submissions**, chosen by `scripts/select_review_sample.py`:

- the lowest and the highest score;
- the submissions closest to the median and to the mean;
- statistical outliers (outside 1.5 × the interquartile range);
- further extremes from both ends, then a seeded random share (about a quarter of the sample) so the ordinary middle is represented.

In addition to the 25%, the teacher always reviews every submission without a usable score, every flagged one (unreadable, ambiguous, conflicting evidence, unsupported layout) and, when `--pass-mark` is given, every score close to the pass mark.

Procedure:

1. The local pipeline produces provisional scores. The teacher runs, locally:
   `python .harness/modules/grading-feedback/scripts/select_review_sample.py select <scores.csv> --output <private>/sample.csv [--pass-mark 10 --margin 1]`
   The script prints only counts, statistics and the seed; the selection goes to the private file.
2. The teacher scores the sample **before looking at the proposals** where the tooling allows it, then records proposed and teacher totals per item.
3. `... select_review_sample.py compare <private>/sample-compare.csv --step 0.5` checks agreement. Defaults: no item may differ by more than one score step, and the mean absolute difference may not exceed half a step.
4. If calibration fails: fix the rubric or proposal rules (new rubric version when the policy changes), rescore, and review a fresh sample with `--exclude` of the earlier one. Do not adjust thresholds to make a run pass; changing them is the teacher's decision.
5. After calibration passes, the remaining proposals go to the normal teacher approval step. The teacher remains responsible for every released grade.

Write `sample.csv` and the comparison only in the private workspace. Do not read them back into the chat; ask the teacher for the printed summary instead.

## 5. Feedback with optional external help

Default: feedback is assembled locally from teacher-approved findings, the error catalogue and checked syllabus references (at most three priorities per pupil, each with what happened, how to correct it and one practice step).

Prefer cloud help for **reusable templates**: wording for catalogue entries, written from the public rubric and synthetic examples. That needs no student data at all.

Only when the workflow needs student-specific drafts, use the offline exchange (`scripts/feedback_exchange.py`, a reference implementation). To adapt its formats, first copy it into the project's own code (for example `grading/feedback_exchange.py`) and change the copy; keep the rules below:

- **Export** starts from teacher-reviewed deductions. The request is constructed from an allowlist: fresh random batch and item IDs (new on every export), exercise number, criterion, and codes from the *public* error catalogue. No names, classes, grades, stable IDs, paths, raw work or free text. The identity links go to a separate private file.
- **Check** the request with `check --markers <local list of names/classes/IDs>` before anything is shared. The teacher decides whether to share it and with which approved service; the tool uploads nothing.
- **Import** validates the whole reply before writing: known batch, issued item IDs and targets only, no duplicates or extra fields, unchanged review revisions. It writes drafts only; marks are never changed, and an unchanged retry is a safe no-op.
- Residual risk: a rare pattern of deductions can still be recognizable, and the local links file restores identity. Call the request pseudonymized, not anonymous.

## 6. Acceptance and handover (gate D04)

- Run the real entry points end to end on synthetic fixtures: intake → scoring → sample selection → review and approval → feedback → reports.
- Assert that every serialized request contains only allowed keys and no synthetic identity markers; two exports have different IDs; forged, duplicate, stale or extra-field replies are rejected; a valid reply adds drafts only.
- Verify that nothing uploads or calls a provider unless that integration was explicitly authorized.
- Check rendered reports visually with synthetic pupils (long names, zero and three priorities, ranges, draft versus final).
- Hand over copyable run instructions for the teacher: where to put the hand-ins, which commands to run, what to back up, how to recover. State plainly what was verified with synthetic data only and that the first real run is the teacher's.

## Report to the teacher

Say in plain language: what runs locally, what (if anything) can leave the computer and in which form, how the 25% sample is chosen, what was tested and with what data, and what remains unverified.

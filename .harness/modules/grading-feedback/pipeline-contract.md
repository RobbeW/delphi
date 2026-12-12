# Local grading pipeline — contract and task queue

Condensed from the Blockly in de Klas PDF grader, its transfer to JS in de Klas, and the Python in de Klas / Delphi review studio. Adapt names and paths to the project at gate D00; keep the rules.

## Defaults

| Setting | Default |
| --- | --- |
| Processing | Offline intake, scoring, teacher review and rendering on the teacher's computer |
| External calls | Disabled. Any provider access needs separate, recorded authorization |
| Automatic approval | Never |
| Private storage | A workspace outside the project folder, passed as a setting; originals are never modified. Inside the project only with Git exclusion and deny rules (see `SKILL.md` section 0) |
| Teacher interface | Start with a local CLI. A local review studio binds to `127.0.0.1` only, uses a session token and serves only its own files |
| Teacher sample | 25% stratified sample + all unscored/flagged/near-pass submissions (`scripts/select_review_sample.py`) |
| Test data | Synthetic only, with leak markers |

## Stages

1. **Intake and routing.** Discover hand-ins (ZIP from the school platform, folders, PDFs). Register each by source SHA-256 and an opaque submission ID. Route by validated content and revision (layout signatures, embedded payload, prompt text); reject wrong or unsupported revisions. Report missing, corrupt, mismatched, duplicate and competing attempts separately for the teacher to resolve. Rescans are stable and ignore generated outputs.
2. **Evidence.** One adapter per supported layout. Prefer the native text layer, form fields or an embedded payload; OCR is a separate, marked evidence source. Keep the visible original, page references, quotes or regions. Answer states: `present`, `proven_blank`, `unreadable`, `ambiguous`, `unavailable`. Keep prompt or starter text separate from learner evidence. Conflicts go to the teacher.
3. **Scoring core.** A private, revision-bound rubric with stable criterion IDs, discrete levels and maxima that reconcile to the paper total. Each criterion exactly once; each deduction bound to evidence or held open. Apply weights and caps once. Keep raw and effective points and maxima; pending items produce a range (known earned … known earned + pending maximum). One finding ID per underlying issue with one primary criterion. Student code runs only in a restricted interpreter or sandbox with limits and no network.
4. **Proposals.** Deterministic checks first; teacher entry or supervised structured proposals for subjective criteria. Proposals feed the same strict scoring core. Unanchored deductions and contradictions with deterministic checks stay open. Same bindings reuse a valid baseline; no silent paid retries.
5. **Teacher sample and calibration.** See `SKILL.md` section 4. Calibration must pass before proposals outside the sample go to approval.
6. **Review and approval.** Immutable baseline plus versioned decisions and history. Show every criterion (also full marks) with source, rationale and allowed levels. Save atomically with an expected revision; stale saves fail cleanly. Overrides record actor, reason and source. Approval requires all criteria checked and resolved plus source attestation, and binds the current revision; a later edit invalidates it.
7. **Reports.** Built from one bound, approved snapshot. Learner: feedback card, score breakdown, optionally an annotated copy. Teacher: class CSV/overview and a class report of the most common work points for re-teaching. Preview may show pending results, clearly marked as draft.
8. **Local release.** Promotion rechecks revision and approval, writes a consistent set with a manifest and checksums, refuses stale, partial or unowned output, keeps the previous complete set on failure, and marks stale output after a change. Neutralize spreadsheet formula injection in CSV exports.

## Records (adapt at D00)

| Record | Fields |
| --- | --- |
| submission | submission_id, source_sha256, assessment_id, variant, revision, adapter_version, disposition |
| evidence | evidence_id, criterion_id, answer_state, method, page, location_quality, quote_or_region |
| binding | source_sha256, assessment_id, variant, revision, config_fingerprint, rubric_id, rubric_sha256 |
| criterion | criterion_id, raw_max, raw_points, effective_max, effective_points, rationale, evidence_ids, pending_reason |
| finding | finding_id, criterion_id, related_criteria, evidence_ids, category, severity, description, correction, practice |
| review_event | submission_id, expected_revision, actor, timestamp, reason, changed_fields |
| report_manifest | submission_id, source_sha256, rubric_sha256, effective_revision, kind, artifact_checksums |

Paths, hashes, raw responses and internal checks stay in teacher-side records, never in learner files.

## Scoring lessons from the earlier projects

- Starter code and supplied input earn no points on their own.
- A syntax error blocks "works" but does not wipe independently visible concepts, maths or readability.
- Scenario or test cases are diagnostics, not separate point items: several failing cases from one defect are one deduction within one criterion.
- Output tolerance (case, punctuation, spacing, rounding) is written in the key, not left to memory.
- An error catalogue maps each common mistake to exactly one criterion, so the same mistake costs the same in every class and yields the same work point.
- A blank exercise may get a work point (for example about time use) once the teacher marks it blank.
- Intermediate point levels are calibration proposals until the teacher confirms them. When the rubric policy changes, issue a new version; decide explicitly whether old assessments keep their key or need an approved regrade, and keep the earlier dossier.
- Platform feedback and the recorded hint level are context, not evidence for points.

## Learner feedback card (layout that worked)

A4 portrait, the project's brand and language, generous margins:

1. Favicon and wordmark, assessment and variant label, title; learner identity line.
2. Score panel: score or range, true denominator, draft or approved status.
3. One evidenced strength ("Wat al lukt").
4. "Dit zijn jouw werkpunten": zero to three numbered cards — short title, what happened, how to correct it, one practice step with a checked syllabus page when available.
5. Page 2 when there are deductions or pending marks: per-question table, lost-point criteria, and a reconciliation line explaining how the totals produce the grade.

Language: plain, concrete, for the pupils' age; describe what you see in their work and give an actionable next step ("Je controleert al of het bedrag boven 60 ligt. Probeer ook wat er bij precies 60 moet gebeuren.").

## Task queue (one worker at a time)

| ID | Owner | Outcome | Accept when |
| --- | --- | --- | --- |
| D00 | Director | Contract for one assessment and one layout | Teacher can reconcile maxima to the total; source-to-question map, review contract, release policy and synthetic test matrix exist |
| W01 | worker | Read-only intake with hashes and routing | Correct input recognized; wrong revision, corrupt, missing, duplicate and mismatched inputs explained separately; stable rescans |
| W02 | worker | Evidence adapter | Answers aligned to question IDs with page and quote/region; blank, unreadable, ambiguous and missing states demonstrated |
| D01 | Director | Approve intake and evidence on synthetic originals | Blank, partial and ambiguous cases compared with the visible source |
| W03 | worker | Rubric and scoring core | Correct, partial, blank, open and capped fixtures reconcile exactly; invalid rubrics and duplicates fail |
| W04 | worker | Proposal intake | Raw proposal, validated baseline and pending reasons stored separately; contradictions stay open |
| D02 | Director | Scoring calibration with the teacher | Reference cases match criterion by criterion; a proposal cannot approve a grade |
| W05 | worker | Review store | Stale saves rejected; approval requires full coverage; edits invalidate approval |
| W06 | worker | Teacher review CLI or local studio | Original next to proposal; all criteria editable; keyboard and small screens work |
| W07 | worker | Reports | Zero/one/three priorities, long names, ranges, draft/final render cleanly; learner files carry no internal data |
| D03 | Director | Review and layout gate | Correction → reload → approval → edit walk-through; visual check of cards |
| W08 | worker | Local release and class overview | Manifest and checksums; stale or partial output refused; formula injection neutralized |
| D04 | Director | Synthetic end-to-end acceptance and handover | Normal entry point runs on fixtures including the 25% sample step; teacher instructions written; real pilot labelled as not yet run |

Code that workers build lives in the project (for example `grading/` and `tests/grading/`); real data stays in the outside workspace. Workers receive synthetic fixtures only. Protected sources, prior decisions and real grades stay outside every worker's read and write scope.

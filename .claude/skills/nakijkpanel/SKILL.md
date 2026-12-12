---
name: nakijkpanel
description: Run the eval_grading grading panel on a prepared exam. Three graders at low, medium and high effort, then a Director, grade every submitted exercise from anonymous packets, and the verdicts are stored as an unapproved revision for the teacher. Use when the user asks to grade an exam with the panel, Director or subagents, or to re-run the panel.
---

# Nakijkpanel

The local pipeline in `eval_grading/app/` grades first: the bounded interpreter, the tests and the provisional proposals, all produced by `prepare`. The panel then has Claude agents grade every submitted exercise. Student files stay anonymous: packets contain only an anonymous key and the code, with names replaced by `[naam]`. The key map stays in the private workspace.

Use the Python that has ReportLab, as in `eval_grading/Start nakijken.command`. Pass `--exam <id>` before every command; the exam ids are listed in `eval_grading/README.md`.

1. **Export:** `python3 -m eval_grading.app --exam <id> panel-export`. This writes `eval_grading/private/<workspace>/panel/packets/<exercise>.json`.
2. **Graders, one at a time:** per exercise start the agents sequentially, each in the foreground, and wait for its file before starting the next: `nakijk-beoordelaar-laag`, then `-midden`, then `-hoog`:
   - each with the message: `Workspace: eval_grading/private/<workspace>. Packet: <exercise>.`;
   - never run agents in the background or in parallel, unless the user explicitly says otherwise in the current chat;
   - if those agent types are not listed in this session, use `general-purpose` with effort `low`, `medium` and `high` (worker model `sonnet`), and tell it to read and follow `eval_grading/panel/BEOORDELAAR.md` with its level named;
   - the graders are independent: never give one grader another's output;
   - ask each grader to add `model` and `effort` to its rows when it knows them; they are kept in the audit.
3. **Director:** only when all three grade files of an exercise exist, start `nakijk-director` (model `opus`) with the same message, again alone. It writes `panel/final/<exercise>.json`. Without the agent type, use `general-purpose` with `eval_grading/panel/DIRECTOR.md`. The order per exercise is therefore laag, midden, hoog, Director. For a disputed or major submission the Director must write a `director_note` of at least 10 characters; `panel-apply` refuses otherwise.
4. **Check:** `python3 -m eval_grading.app --exam <id> panel-status` shows what exists. Run `panel-audit` to verify one complete ballot from each grader and one verdict from the Director for every submitted exercise.
5. **Validate:** run `python3 -m eval_grading.app --exam <id> panel-apply`. It refuses when a packet, the key map or a student revision changed since `panel-export` (case record `panel/case.json`); export again then. Fix problems by asking the Director again for the keys concerned. Never edit verdicts yourself.
6. **Store:** run `panel-apply --write`. This saves one unapproved revision per student as `Claude-panel (Director)`, with no criterion marked as checked, writes `panel/notes.json` for the studio and keeps this run as `panel/audit/<digest>.json` (earlier audits are never overwritten). The review studio shows those notes per exercise. Students the teacher already saved are refused unless the teacher explicitly asks for `--force`.

Report to the teacher:
- how many verdicts were stored;
- how much the graders disagreed;
- which submissions the Director flagged.

Never approve on the teacher's behalf, unless the user explicitly instructs in the current chat to skip human review; then use `approve-unreviewed --student ID (or --all) --confirmed-by NAME --reason TEXT` with their name and reason. It still refuses when points are pending, a rationale is shorter than 10 characters or an approval gate is open: students at risk (total below the pass mark or within the margin) need an applied panel verdict for every submitted exercise.

## Round 2 (stratified sample, risk and major cases)

Round 2 is due (contract C5) for a student who is at risk (total below the pass mark or within the margin), has a `major` case in the latest panel audit, is drawn in the stratified sample, or is requested by the teacher. A due round 2 blocks approval until it is applied or the teacher waives it. At most one round 2 per student; after it only the teacher changes scores.

1. `python3 -m eval_grading.app --exam <id> review-sample` draws and stores `reviews/sample.json` (needs complete totals; never redrawn silently, `--replace --reason TEXT` keeps the old file).
2. `review-export --round <name> --stage round2` (add `--student ID`, repeatable, when the teacher asks for a student). It writes blind packets in `reviews/<name>/blind/` and the Co-Director packets in `reviews/<name>/codirector/`, which add the round-1 decision.
3. Graders **one at a time**, each in the foreground: `nakijk-beoordelaar-laag`, then `-midden`, then `-hoog`, with the message `Workspace: eval_grading/private/<workspace>. Round: <name>.` They read only `blind/` (see "Round 2" in `eval_grading/panel/BEOORDELAAR.md`) and write `reviews/<name>/grades/<level>.json`. Never give one grader another's output or any round-1 score.
4. Then, alone, `nakijk-codirector` (model `opus`, effort high; without the agent type use `general-purpose` with `eval_grading/panel/CODIRECTOR.md`) with the same message. It writes `reviews/<name>/codirector.json`. For a disputed or major case it must write a `dissent` of at least 10 characters.
5. `review-apply --round <name>` validates (levels, rationales, hard rules, dissent, binding); fix problems by asking the Co-Director again. Then `review-apply --round <name> --write` stores one unapproved revision per student as `Claude-panel (Co-Director)` and an append-only `reviews/<name>/teacher/applied-<digest>.json`. A student the teacher already saved is refused unless the teacher explicitly asks for `--force`.
6. Waivers are only for the teacher: `review-waive --student ID --confirmed-by NAME --reason TEXT`, and only on the user's explicit instruction in the current chat.

For the teacher audit tools (director, below-pass, blind and stratified stages with `review-compare`), full review below the pass mark, blind review near the pass mark, and the standard-deviation sample, use the reusable procedure in `eval_grading/README.md`. Share only the `blind/` packets of the relevant review round with a blind grader. The comparison and key map stay in `teacher/`.

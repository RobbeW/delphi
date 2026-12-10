---
name: nakijkpanel
description: Run the eval_grading grading panel on a prepared exam. Three graders at low, medium and high effort, then a Director, grade every submitted exercise from anonymous packets, and the verdicts are stored as an unapproved revision for the teacher. Use when the user asks to grade an exam with the panel, Director or subagents, or to re-run the panel.
---

# Nakijkpanel

The local pipeline in `eval_grading/app/` grades first: the bounded interpreter, the tests and the provisional proposals, all produced by `prepare`. The panel then has Claude agents grade every submitted exercise. Student files stay anonymous: packets contain only an anonymous key and the code, with names replaced by `[naam]`. The key map stays in the private workspace.

Use the Python that has ReportLab, as in `eval_grading/Start nakijken.command`. Pass `--exam <id>` before every command; the exam ids are listed in `eval_grading/README.md`.

1. **Export:** `python3 -m eval_grading.app --exam <id> panel-export`. This writes `eval_grading/private/<workspace>/panel/packets/<exercise>.json`.
2. **Graders:** for every packet, start three agents in the background:
   - `nakijk-beoordelaar-laag`, `nakijk-beoordelaar-midden` and `nakijk-beoordelaar-hoog`;
   - each with the message: `Workspace: eval_grading/private/<workspace>. Packet: <exercise>.`;
   - if those agent types are not listed in this session, use `general-purpose` with effort `low`, `medium` and `high`, and tell it to read and follow `eval_grading/panel/BEOORDELAAR.md` with its level named;
   - the graders are independent: never give one grader another's output.
3. **Director:** when all three grade files of an exercise exist, start `nakijk-director` with the same message. It writes `panel/final/<exercise>.json`. Without the agent type, use `general-purpose` with `eval_grading/panel/DIRECTOR.md`.
4. **Check:** `python3 -m eval_grading.app --exam <id> panel-status` shows what exists. Run `panel-audit` to verify one complete ballot from each grader and one verdict from the Director for every submitted exercise.
5. **Validate:** run `python3 -m eval_grading.app --exam <id> panel-apply`. Fix problems by asking the Director again for the keys concerned. Never edit verdicts yourself.
6. **Store:** run `panel-apply --write`. This saves one unapproved revision per student as `Claude-panel (Director)`, with no criterion marked as checked, and writes `panel/notes.json`. The review studio shows those notes per exercise. Students the teacher already saved are refused unless the teacher explicitly asks for `--force`.

Report to the teacher:
- how many verdicts were stored;
- how much the graders disagreed;
- which submissions the Director flagged.

Never approve anything on the teacher's behalf.

For Co-Director review, full review below the pass mark, blind review near the pass mark, and the standard-deviation sample, use the reusable procedure in `eval_grading/README.md`. Share only the `blind/` packets of the relevant review round with a blind grader. The comparison and key map stay in `teacher/`.

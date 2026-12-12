# Active plan

Read only the relevant task block. Archive completed project-specific tasks outside the always-on context; preserve historical Pxx and validation artifacts when adopting into older projects.

## ADOPT — project adoption

- Status: pending
- Outcome: operating instructions fit this project without losing its existing rules.
- Scope: project map, entry point, Codex and/or Claude Code adapter files, model choice, brand integration, check commands.
- Acceptance: no dangling local references; existing rules reconciled; project facts observed; effective Director/worker models and reasoning reviewed and recorded; models chosen in `.harness/models.json` (or preserved project overrides) verified in the host; targeted checks pass.
- Next: open HARNESS_START_HERE.md, verify the full inventory, inspect the project, and fill PROJECT.md. Run `python .harness/scripts/configure_models.py --show`; if the choice is unset, ask the user for Director and worker models and effort per assistant, record them with `--set`, and tell the user to start a new chat. Report the model this chat actually runs on when it differs.
- Evidence: none yet.

## LAUNCH — context launch mark

- Status: done 2026-12-01 — motif B "Python the serpent" built (`delphi-launch.css`, `delphi-launch.js`); page audit fixed; exceptions recorded in `brand_motion.md` and PROJECT.md. Not committed yet.
- Outcome: the launch screen and loading states feel like this project, not like a sibling project.
- Scope: one launch mark in the project's own palette, plus the loading-state labels. Patterns and timing come from the motion section of `brand_motion.md`.
- Acceptance: the mark comes from the project's subject (three to five shapes that assemble, ending with a small accent), or uses the shared RW mark (`.aik-launch__rw`) when the project has no clear motif; the reason is recorded in PROJECT.md. The launch can be skipped by keyboard and pointer, reduced motion keeps the timing with fades only, and a screenshot of the mark mid-animation and at rest is reviewed at 1440 px and 375 px.
- Next: commit on a branch when the user asks (no AI attribution lines).
- Evidence (2026-12-01, local server 127.0.0.1:8017): mid-animation (330 ms) and rest (1200 ms) frames checked at 1440 px on `index.html` and at 375 px on `platform.html`; a real Shift key and a real click both skip it and clear `inert` at once; Tab then reaches the skip link; `en.html` does not replay it in the same tab session; no horizontal scroll at 375 px; no console errors. After the fixes: reduced-motion rules applied directly to the page (the browser cannot emulate it) show the launch with the same delays and durations, fades only, ending fully drawn; dashboard launch under a stubbed `matchMedia` uses opacity-only keyframes; real Tab passes on the landing page (29 stops), platform, explainers and Pythia all show a 3 px `#3700B3` ring at 10.8–11.6:1; editor exit with Escape then Tab/Shift+Tab, menu focus in and out, tour transform movement and exercise reveal (latest wins) checked with real keys and clicks; `node --test dashboard/tests/*.test.js` 91/91 pass; `node dashboard/build.mjs --check` passes.

## LAUNCH-DASHBOARD — launch mark and motion audit for the teacher dashboard

- Status: done 2026-12-03 — motif A "practice calendar" built; audit fixes applied; exceptions recorded in `brand_motion.md` and PROJECT.md. Not committed yet.
- Outcome: the dashboard (`dashboard/`, Dodona submissions analysis) gets its own launch mark from its subject, and its screens (Start, Klas, Leerling, print card) follow the brand and motion rules.
- Superseded for the dashboard by LAUNCH-DASHBOARD-2 below (re-audit against the 2026-12-06 baseline).
- Scope: `dashboard/src/` (motion.js, styles.css, css/views.css, app.js, index.template.html), rebuilt `dashboard/index.html`. Patterns and timing from the motion section of `brand_motion.md`. No caption on the launch (user rule: no subtitles on splash screens).
- Acceptance: as LAUNCH above, plus once per tab session (`sessionStorage`, try/catch), page behind inert, no flash of content, fades only under reduced motion, transform/opacity only; audit findings fixed or recorded as exceptions; `node dashboard/build.mjs --check` and `node --test dashboard/tests/*.test.js` pass.
- Next: commit on a branch when the user asks (no AI attribution lines).
- Evidence (2026-12-03, 127.0.0.1:8017/dashboard/index.html): mid-animation and rest frames at 1440 px and 375 px; a real Shift and a real click skip it and clear `inert` at once, then Tab reaches the skip link; a hidden-tab load skips it; reduced motion (stubbed `matchMedia`) keeps delays 120–640 ms and durations, opacity only, ending fully drawn; no flash of content at 24 ms; no horizontal scroll or clipping at 375 px on Start, Klas, Leerling; no console errors; `node --test dashboard/tests/*.test.js` 91/91; `node dashboard/build.mjs --check` passes. After the fixes (2026-12-03): real Tab passes on Start, Klas and Leerling show a 3 px `#3700B3` ring on every stop, including the student picker and inside clickable rows; reveal ends at 500 ms (Klas) and 580 ms (Leerling); `aria-busy` set on `main` during the import and removed after; no overflow at 375 px; no console errors; 91/91 tests; `build --check` passes.

## LAUNCH-DASHBOARD-2 — launch mark and brand/motion re-audit for the teacher dashboard

- Status: done 2026-12-11 — motif A "refined practice calendar" built; audit fixes applied (current-state bar, non-floating shadows removed, status pills to tags, pill 1 px offset); exceptions recorded in `brand_motion.md` and PROJECT.md. Not committed yet.
- Outcome: the dashboard's launch mark and screens (Start, Klas, Leerling, single and class print cards) meet the shared baseline of 2026-12-06 (white accent on dark surfaces, no decorative metadata pills, pressed/current states as a flat fill plus an inset indicator bar, elevation shadows only on floating elements) and the motion patterns, including the class-PDF print path added on 2026-12-10.
- Scope: `dashboard/src/` (motion.js, styles.css, css/views.css, app.js, ui-*.js, index.template.html); rebuilt `dashboard/index.html` via `node dashboard/build.mjs --check`. No other Delphi pages. No caption or subtitle on the launch (user rule).
- Acceptance: as LAUNCH and LAUNCH-DASHBOARD above (skip by key, pointer and drop; inert page; hidden-tab skip; once per tab session with try/catch; no flash of content; fades only under reduced motion; transform/opacity only); findings fixed or recorded as exceptions in `brand_motion.md` and PROJECT.md; checked live at 1440 px and 375 px; `node --test dashboard/tests/*.test.js` and `build --check` pass.
- Next: commit on a branch when the user asks (no AI attribution lines).
- Evidence: 2026-12-11 — `node dashboard/build.mjs --check` passes and reproduces `dashboard/index.html` byte for byte (the built file matches `src/`). Mark A built in `motion.js`/`styles.css` (card with outlined test day, three practice days, white dot with ink ring; delays 120–640 ms, 400 ms each). At 127.0.0.1:8017 (served folder confirmed): frames at 560 ms and 1200 ms at 1440 px and 430/1200 ms at 375 px; real Shift, Escape and click skip it and clear `inert`; first real Tab reaches the skip link with the 3 px ring; reduced motion (stubbed `matchMedia`) keeps delays and durations, opacity only, fully drawn after finish. Audit with the synthetic demo files: real Tab passes on Start (19 stops), Klas (checkbox, Klas-PDF, 10 rows) and Leerling (9 stops), all 3 px `#3700B3`; one `<main>`, skip link, no horizontal scroll at 375 px or 1440 px, no console errors. After the fixes: nav bar at 4× is a flat fill with a straight white bar inset from the corners, 3.1 px clear of descenders; pill and button line up at 0 px on Start, Klas and Leerling after real clicks; reduced-motion pill (page rule applied directly, `matchMedia` stubbed) fades in 260 ms at the new item and ends at opacity 1; only the floating toast keeps a shadow; real Tab on Klas-PDF afdrukken shows the ring; no horizontal scroll at 375 px or 1440 px; 91/91 tests; `build --check` passes. The demo files staged in IndexedDB for the audit were deleted afterwards.

Use `.harness/templates/TASK.md` for subsequent work. Keep this file a small index of active work.

## GRADING-CONTRACT — best-of-both grading review (shared with jsindeklas)

- Status: implemented 2026-12-12, not committed.
- Outcome: both grading pipelines follow the shared review contract (eval_grading/REVIEW_CONTRACT.md): bound panels, effort ladder, measured disagreement, at-risk gate with margin, blind round 2 + Co-Director, stratified SD sample, two agent rounds max, opt-in skip of teacher validation.
- Evidence: unit tests at baseline-only failures on Windows (68 tests, 2 failures pre-existing); shared vectors `eval_grading/tests/fixtures/stratified_vectors.json`.
- Next: run the panel once on a real (or demo) class end to end with the new agents; commit on a branch when the user asks (no AI attribution lines).

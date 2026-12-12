# Project map — fill during adoption

- Director model and reasoning: see .harness/models.json (per provider); UNSET until chosen
- Worker model and reasoning: see .harness/models.json (per provider); UNSET until chosen
- Model cost/latency preferences: lighter workers for small tasks; Director owns complex judgment and final review; no automatic upgrades or fallbacks
- Model policy review: pending adoption; record effective project overrides and verify host support before delegation
- Name: delphi (Project Delphi, Python in de Klas)
- Purpose and audience: browser learning environment for Python in secondary school (students), plus teacher tools (README.md).
- Repository / application entry points (observed 2026-12-01): `index.html` (NL landing) and `en.html` (EN landing); `platform.html` + `styles.css` + `app.js` (learning platform, NL/EN toggle); `pythia/` (exercise builder for teachers); `bordboek/` (built bundle from python-bordboek); `dashboard/index.html` (built from `dashboard/src` by `dashboard/build.mjs`); `eval_grading/app/web/` (served by `python -m eval_grading.app serve`). Standalone explainers: `evaluatie_begrensde_herhaling_uitleg.html`, `evaluatie_voorwaardelijke_herhaling_uitleg.html`, `Herhalingsopdrachten_Pandemie.html` (byte-identical to `Herhalingsopdrachten_Pandemie_Reeks10.html`), `eval_explainers/python_toetsen_stap_voor_stap.html` (byte-identical to `dodona_toetsen_stap_voor_stap_uitgelegd.html`; only the `python_` name is referenced, by `eval_explainers/task.yaml`). Keep each identical pair identical when editing.
- Runtime and package manager: static HTML/CSS/JS; Node.js for `tools/build-catalog.mjs` and the dashboard build; Python for the grading tool.
- Install command: none for the static site; `pip install -r eval_grading/requirements.txt` for the grading tool.
- Development command: `python -m http.server` in the project folder (README uses port 8000; `.claude/launch.json` uses 127.0.0.1:8017).
- Build / type-check command: `node dashboard/build.mjs --check`; `node --check app.js`.
- Relevant test commands: `node --test dashboard/tests/*.test.js` (91 pass); `python -m unittest discover -s eval_grading/tests` (on Windows 4 of 6 modules fail to import `fcntl`, which is Unix-only; this predates the 2026-12 audit).
- Visual verification route: the local server above, then `/`, `/en.html`, `/platform.html`, `/pythia/`, `/dashboard/index.html`, the explainer pages; check at 1440 px and 375 px.
- Sensitive paths and data restrictions: `eval_grading/private/` and grading exports hold student data; never open them for UI checks.
- Deployment target and authorization boundary: GitHub Pages (`https://robbew.github.io/delphi/`, per `sitemap.xml`); deploying is the user's call.
- `SHA256SUMS.json` lists hashes that already differed from every listed file before 2026-12-01 (likely the CRLF checkout); no script reads it.
- Deliberate brand exceptions with rationale: see "Project Delphi: deliberate exceptions" in `brand_motion.md` (bordboek upstream, dashboard indicator, hover, focus and loader choices, hover colour transitions, token copies in single-file pages, pills and chips, the platform's current-exercise scale, the course loader without shimmer, the toetsen focus pulse, the grading tool reviewed in code only).

## Launch mark (LAUNCH, 2026-12-01)

- Chosen motif: B, Python the serpent. The user picked it from three proposals (A: Delphi temple front; C: editor tile with a run arrow).
- Why: it is the only motif that links both the name Delphi and the language Python (the mythology in the README: Python, the serpent of Delphi). It looks unlike the sibling marks (Planner Analyser bars, Blockly blocks, Slimme Vuilnisbak camera). Temple columns would have looked too much like Planner Analyser's growing bars.
- Files: `delphi-launch.css`, `delphi-launch.js`, loaded in the `<head>` of `index.html`, `en.html`, `platform.html`. No caption (user rule: no subtitles on splash screens).

## Brand and motion audit (2026-12-01)

Fixed:
- Platform keyboard trap: the editor no longer autofocuses. Escape then Tab/Shift+Tab leaves it; Tab still indents. Skip link added.
- Focus rings on all pages: no more `outline: none`/aqua rings; 3 px `--brand-dark` (11.6:1 on white), white inside the purple course menu and in the platform's dark theme.
- Blanket reduced-motion kill switches replaced (landing, platform, dashboard, grading tool). Reduced-motion rules added to Pythia; the toetsen trace fades. Hover lifts are off under reduced motion; smooth scrolling only without reduced motion.
- Platform course menu slides with `transform` and is hidden (out of the tab order) while closed. `aria-expanded` is set, and focus moves into and back out of the menu.
- The tour highlight and callout move with `transform`; the loading bar uses `scaleX`.
- Platform loader: three-dot status line. New exercise: 8 px / 260 ms reveal, latest wins. EN translations added for the loader and the skip link.
- Hover lifts 2 px → 1 px. Component radii brought into 10–16 px. Pythia and explainer tokens aligned to the baseline; Pythia's Roboto replaced by the system font stack.
- Skip links added to the platform, Pythia and the toetsen explainer. The dashboard's reduced motion is now fade-only at the same timing instead of no motion at all.

## Folder-wide consistency pass (2026-12-01)

Fixed:
- Dialogs: the 5 platform modals and the explainer modals get `role="dialog"`, `aria-modal` and a label. Focus moves in, the page behind is inert, and focus returns to the opener. A 150 ms backdrop fade and a 260 ms box rise; fades only under reduced motion.
- Platform dark theme: ink-based `--dark-*` tokens (64 greys mapped), a dark code editor with readable syntax colours (at least 9.5:1), dark console and fields, the two contrast failures fixed, and `_dark` description images shown instead of both images.
- The explainers no longer load Roboto from Google Fonts; they use the system font stack. Favicons added to Pythia and the toetsen explainer; `lang="nl-BE"` on the platform, Pythia and the grading tool; the voorwaardelijke explainer title fixed.
- Literal timings replaced by `--motion-fast` with the brand curves (Pythia, grading tool, explainers, toetsen). Colours repeated three or more times are now tokens. Font weight 900 is now 800 everywhere.

Follow-up (2026-12-01): sliding pills on the platform exercise strip, the platform NL/ENG toggle and the Pythia stepper (260 ms; fade at the new item under reduced motion; re-measured on resize). A 150 ms fade for the landing page's mobile menu. Removed the unused NFC duplicates of "05 Punten en Remediëring" and "14 Sierpiński" (17 files, byte-identical to the NFD copies the catalog uses). Untracked the 9 `.DS_Store` files and added `.DS_Store` to `.gitignore`. Rebuilt `content/catalog.json`: with the duplicates gone, only `generatedAt` changes. The modal and pill reduced-motion behaviour was checked in the browser by applying the page's reduced-motion rules and stubbing `matchMedia`; a real OS "reduce motion" setting was not available to test.

## Dashboard launch mark and audit (LAUNCH-DASHBOARD, 2026-12-03)

- Chosen motif: A, the practice calendar. The user picked it from three proposals (B: a timeline with spaced session pills and a test flag; C: a session dial with a 25–50 minute wedge).
- Why: the dashboard checks whether pupils spread their practice over days before a test, and the student screen shows exactly that as a practice calendar. The mark repeats that picture: a card, three spaced practice days, the test day as the accent. It looks unlike the sibling marks (Planner Analyser bars and red dot, Blockly blocks, Slimme Vuilnisbak camera) and unlike the Delphi serpent. The accent is the dashboard's amber, not red, so it does not read as Planner Analyser's red dot.
- Files: `dashboard/src/motion.js`, `dashboard/src/styles.css`, `dashboard/src/index.template.html`, `dashboard/src/app.js`; `dashboard/index.html` rebuilt with `node dashboard/build.mjs --check`. No caption (user rule: no subtitles on splash screens); the old subtitle "dashboard voor leraren" is gone. The intro now runs once per tab session, keeps the page inert, prevents a flash of content, and leaves focus where it was.
- Audit fixed: the student picker had no focus ring (only a 14 % glow); the focus ring is now 3 px `--brand-dark` (`#3700B3`, 11.6:1 on white) as on the rest of Delphi, drawn inside clickable table rows; the reveal ends within about 600 ms (was about 1 s) and rises 8 px; cards and non-clickable table rows no longer react to hover; `--bg`, `--line` aligned with the baseline, `--radius-small` 8 → 10 px, `#F0DDA8` became `--warn-line`; the import overlay sets `aria-busy` on `main`, and its progress bar no longer animates under reduced motion. README row for `motion.js` updated.
- Recorded as deliberate exceptions: see the "Teacher dashboard" bullet in `brand_motion.md` (tint instead of lift on the segmented nav and rows, script-only focus targets, no loader on screen switches, focus to `main` after navigating, the print card reviewed in code only).
- Verified at 127.0.0.1:8017 at 1440 px and 375 px: launch frames mid-animation and at rest; real Shift and real click skip it and clear `inert` at once; a hidden-tab load skips it; real Tab passes on Start, Klas and Leerling show the 3 px ring on every stop; no horizontal scroll or clipping; no console errors; `node --test dashboard/tests/*.test.js` 91/91. Reduced motion was checked by stubbing `matchMedia` (launch: same delays and durations, opacity only, ends fully drawn); the CSS reduced-motion rules were reviewed in code. A real OS "reduce motion" setting was not available to test.

## Dashboard launch mark refined and re-audit (LAUNCH-DASHBOARD-2, 2026-12-11)

- Chosen motif: A, the practice calendar refined. The user picked it over B (an exercise tile, a return arrow and a second solved tile: coming back to an exercise) and C (the A4 student card assembling).
- Why: it keeps the dashboard's own picture (spaced practice before a test) and the header logo, and fixes two faults: the amber "test day" accent meant the announcement in the app's own calendar, and the 2026-12-06 baseline asks for a white accent on dark surfaces. The test day is now an outlined cell like the app's test border; the accent is a white dot with an ink ring on the card's corner. No caption.
- Fixed: the current nav item is a flat fill plus a straight white bar inset from the corners, without the purple glow; elevation shadows removed from cards, stat tiles, the upload icon and all buttons (only the import card and toasts float); attention labels are 6 px tags and the Klas count chips 10 px boxes instead of pills; the sliding pill was 1 px off right and down (measured from the list's border edge instead of its padding edge) and now lines up exactly. `--shadow-soft` and `--shadow-lift` removed as unused.
- Recorded as deliberate exceptions: see the "Teacher dashboard" bullet in `brand_motion.md` (count-up changes text; the row focus ring at 375 px continues into the table scroll area; the class-PDF print path reviewed in code only), plus the earlier dashboard exceptions, which still hold.
- Files: `dashboard/src/motion.js`, `dashboard/src/styles.css`, `dashboard/src/css/views.css`; `dashboard/index.html` rebuilt.
- Verified at 127.0.0.1:8017 (served folder checked) at 1440 px and 375 px, with the synthetic demo files: launch frames mid-animation and at rest; real Shift, Escape and click skip it and clear `inert`, then real Tab reaches the skip link; reduced motion (stubbed `matchMedia`) keeps the delays and durations, opacity only, fully drawn; real Tab passes on Start (19 stops), Klas and Leerling show the 3 px `#3700B3` ring everywhere; nav bar checked at 4× (flat fill, inset bar, 3.1 px clear of descenders); pill alignment 0 px on all three items after real clicks; reduced-motion pill fades in 260 ms at the new item (page rule applied directly); no shadows left except the floating toast; no horizontal scroll; no app console errors (Chrome only blocked the intended leave-page warning during a scripted reload). `node --test dashboard/tests/*.test.js` 91/91; `node dashboard/build.mjs --check` passes. A real OS "reduce motion" setting was not available to test.

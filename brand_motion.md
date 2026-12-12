# Brand & motion baseline

Use the established cross-project visual language unless the current website supplies a deliberate exception.

Project Delphi's own token layer (`:root` in `styles.css` for `platform.html`, and inline in `index.html` / `en.html`). The values match the shared baseline; the names are this project's. `styles.css` also maps `--brand-purple`, `--brand-purple-dark`, `--brand-aqua`, `--panel` and `--border` onto them, and the landing pages map the older `--delphi-*` names.

```css
:root {
  --brand: #5200FF;        /* shared: --brand-purple */
  --brand-dark: #3700B3;   /* shared: --brand-purple-dark */
  --accent: #3DFFD0;       /* shared: --brand-aqua */
  --ink: #160033;
  --text: #1D1930;
  --muted: #625B70;
  --bg: #F8F7F3;
  --surface: #FFFFFF;      /* shared: --card */
  --line: #E2DDEA;         /* shared: --border */

  --motion-fast: 150ms;
  --motion-medium: 260ms;
  --motion-slow: 520ms;

  --ease-standard: cubic-bezier(0.2, 0, 0, 1);
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}
```

Prefer:
- strong but restrained headings;
- white as the accent on purple and dark surfaces (launch caption and dot, pressed-state bars); on white or light surfaces give a white element a thin border or ring so it stays visible; no green accent;
- pill CTAs only where appropriate — never as decorative metadata badges (category, chapter, type, review status);
- pressed and current states: a flat fill plus a straight indicator bar drawn with a pseudo-element and inset from the corners; no inset box-shadow on rounded buttons; elevation shadows only for floating elements; check at 4× zoom;
- 10–16px component radii;
- visible focus states;
- subtle `translateY(-1px)` hover movement;
- reduced-motion support;
- mature, contemporary educational/professional presentation.

The white-accent, pill and pressed-state rules above come from the shared baseline of 2026-12-06. The site's `--accent` aqua predates them; the teacher dashboard does not use it. Moving the site from aqua to white is an open point outside the dashboard audit of 2026-12-11.

## Motion patterns

These patterns come from Planner Analyser (`src/ui/intro.js`, `src/ui/screen-loader.js`, `src/ui/motion.js`), ScholenKompas (`site/app.js`, `site/styles.css`) and Skore Analyser (`src/styles/globals.css`). Use them in the project's own palette. `.harness/assets/brand.css` has opt-in `aik-` classes for each pattern.

- **Launch.** On first load, show a full-screen brand panel with an animated mark, the project title and a caption. The title and caption fade and rise 8 px. Hold about 1.1 s, then fade out in 240 ms. Any key, pointer press or drop closes it at once. Keep the page behind it inert while it shows, and skip it in a hidden tab.
- **Launch mark from the project's context.** Each project designs its own mark from what the project is about, in three to five simple shapes that assemble in sequence (grow, slide or pop in, 360–420 ms each, about 130 ms apart, ending with a small accent). Examples: Planner Analyser grows three workload bars and a red dot; Blockly snaps two blocks into a loop block. Do not copy another project's mark. When the project has no clear motif, use the shared RW mark: `.aik-launch__rw` in `.harness/assets/brand.css`, based on the favicon. The `LAUNCH` task in `.harness/DIRECTOR_PLAN.md` covers this.
- **Loading state.** When a screen, section or question changes, show a short loader for about 450 ms: a status line with three pulsing dots (7 px, 900 ms cycle, 120 ms apart), plus shimmer placeholders shaped like the coming content (a title bar and one or two blocks, 1200 ms sweep). Announce the status line to screen readers and set `aria-busy` on the region.
- **Reveal.** After the loader, the new content fades in and rises 8 px in 260 ms with the ease-out curve. Larger pages may rise 12 px in 520 ms. Opened details fade in 150 ms without height animation.
- **Sliding indicator.** The marker of the active tab or navigation item slides to the new item in 260 ms instead of jumping. Re-measure it on resize without animating.
- **Latest wins.** Finish the current transition before starting the newest waiting one. Drop the intermediate ones.
- **Reduced motion.** Keep the same timing and sequence, but replace movement and scaling with plain fades. Loader dots and shimmer pulse in opacity only. Never leave content hidden or partly drawn: every animation ends in the element's normal state.
- **Scope.** Animate only transform and opacity. Never delay saving, focus or input handling. Restore focus after a transition. Loaders cover content that is already rendered; they never hold back data.

Do not create a second independent design system.

## Project Delphi: launch mark

Python, the serpent of Delphi (`delphi-launch.css`, `delphi-launch.js`; loaded on `index.html`, `en.html` and `platform.html`). Three white coil segments pop in head to tail (400 ms each, 130 ms apart) and form one S-coil, then an aqua eye pops in. The title "Project Delphi" fades and rises 8 px; there is no caption. Hold 1.3 s, fade out in 240 ms; once per tab session (`sessionStorage` key `delphi-launch-shown`). Keep it a single coil so it never reads as the two-snake Python Software Foundation logo. The teacher dashboard has its own mark, the practice calendar (see below).

## Project Delphi: dashboard launch mark

The practice calendar, refined 2026-12-11 (`dashboard/src/motion.js`: `brandMark`, `launchIntro`; colours from the tokens in `dashboard/src/styles.css`). A white calendar card with a purple header pops in; its test day is an outlined cell in `--mark-eval`, like the test border in the app's practice calendar. Then three practice days on days that are not next to each other (spaced practice), then a white dot with an ink ring on the card's corner as the accent: five shapes, 400 ms each, 130 ms apart, the dot lands at about 1.04 s. The old amber "test day" is gone: in the app, amber (`--mark-ann`) means the announcement, so the mark contradicted the legend, and the 2026-12-06 baseline asks for a white accent on dark surfaces. The ink ring keeps the dot visible on the white header and the import card. The title "Effectief leren programmeren" fades and rises 8 px (520 ms from 340 ms); no caption. Ink panel. Hold 1.35 s, fade out in 240 ms; once per tab session (`sessionStorage` key `dd-launch-shown`, set by the script in the `<head>` of `dashboard/src/index.template.html`, which also hides the page until the launch mounts, with a 3 s safety). The header logo is the same mark at 36 px and only builds up when no launch plays; the import overlay shows it at 48 px. Do not reuse it elsewhere in Delphi: the site keeps the serpent.

## Project Delphi: deliberate exceptions (audit 2026-12-01)

- **Bordboek** (`bordboek/`) is a built bundle from the python-bordboek repository. Fix it upstream, not here. Its focus ring (3 px `#3700B3`) already passes.
- **Teacher dashboard** (`dashboard/`, reviewed again 2026-12-03 and 2026-12-11): its token layer is `:root` in `dashboard/src/styles.css`, because the offline bundle ships without the shared stylesheet; the values match the baseline, plus data colours (`--ctx-*`, `--mark-*`, `--lesson-bg`, `--warn-*`). Since 2026-12-11 only floating elements (import overlay card, toasts) carry a shadow (`--shadow`); cards and buttons rely on their border. The current nav item is the sliding pill as a flat fill with a straight 2 px white bar inset 12 px from the corners (`.slide-indicator::after`), no shadow. Attention labels (`.badge`) are 6 px inline tags and the Klas count chips (`.flag-count`) 10 px boxes, not pills. The saved-date confirmation pulses `box-shadow` (skipped under reduced motion). The sliding nav pill transitions `width`/`height` like the shared `.aik-indicator`; under reduced motion it fades in at the new item. Numbers count up by changing their text, not a CSS property; screen readers get the final value at once and the count-up is skipped under reduced motion. At 375 px the focus ring of a clickable Klas row continues into the table's own horizontal scroll area. The class-PDF print path (2026-12-10) has no motion and is reviewed in code only, because the print dialog cannot be driven. Calendar cells and legend swatches use 3–6 px radii because they are data marks, not components. Opened details rise 6 px in 260 ms instead of a 150 ms fade. The segmented nav and the clickable Klas rows show a tint on hover instead of a 1 px lift: a lift inside a segmented control or a table row reads as a jump. `main` and the import overlay title only take focus from script and show no ring; after navigating, focus moves to `main` by design. Switching screens has no 450 ms loader: each screen is computed locally and shows at once, so a loader would only slow teachers down. The import, the one real wait, has the loader (three dots, an announced status line, `aria-busy` on `main`, a progress bar), without shimmer because it covers a screen that is not rendered yet; the bar fills with `scaleX` and jumps under reduced motion. The A4 print card is reviewed in code only.
- **Hover colour changes**: `background`, `border-color`, `color` and `box-shadow` transitions on hover are allowed, as in the shared `.aik-action`. Movement stays transform-only.
- **Single-file pages** (the `evaluatie_*` and Pandemie explainers, the `eval_explainers` pages, Pythia, the grading tool) carry their own `:root` token copy because they ship without a shared stylesheet. The values match the baseline.
- **Radii**: pill CTAs (`999px`), circles and small inline chips such as code marks and status tags (3–6 px) stay outside the 10–16 px component range. Pills are never status or metadata labels.
- **Platform**: a sliding pill marks the current exercise and the active language (`slideIndicator` in `app.js`); the current button no longer grows or lifts. Pythia's stepper has the same pill. Like the shared `.aik-indicator`, these pills also transition `width`/`height`, because items can differ in size. The course-loading overlay uses the three-dot status line without shimmer, because it covers a screen that is not rendered yet.
- **Toetsen explainer**: its short focus pulse (`scale(1.025)`) turns off under reduced motion instead of fading. It only emphasises focus and hides nothing.
- **Grading tool** (`eval_grading/app/web`) needs its Python server and private student data. It is reviewed in code only.
- **Dashboard favicon**: the offline dashboard has no favicon because `dashboard/build.mjs --check` forbids every `<link href>` in the bundle.
- **Exercise content**: colours inside exercise descriptions (for example the RGB exercise and the pentagon) carry meaning and stay. The toetsen diagrams hard-code the brand purple (`#5200ff`) as an SVG stroke.
- **Direct sizing**: `app.js` sets `width`/`height` directly for the splitter and the tour box. Size never animates.
- **One-off tints**: colours used only once or twice stay as literals. Colours used three or more times are tokens (`--brand-tint`, `--success`, `--success-tint`, `--danger`, `--danger-tint`, `--code-bg`, and the `--dark-*` set).

## Project Delphi: dark theme (platform)

`body.dark` defines tokens derived from the brand ink: `--dark-sunken #0B0618`, `--dark-bg #110A22`, `--dark-surface #1A1130`, `--dark-raised #261B40`, `--dark-line #3D3160`, `--dark-text #F5F2FB`, `--dark-text-soft #DCD5EC`, `--dark-muted #B8AED0`, `--dark-link #C9B8FF`. The code editor, console and fields are dark too. Descriptions follow Dodona's `media/x.png` + `media/x_dark.png` convention, and only the image that fits the theme is shown. Focus rings are white on dark surfaces.

# Bordboek acceptance checklist

Run each slice's checks before starting the next. Record what was checked, how (browser, viewport, device) and what remains untested. Use a synthetic or teacher-approved syllabus; no pupil data.

## Viewer
- [ ] Opens over HTTP; opening as `file://` shows the explanatory dialog.
- [ ] Page count matches the recorded revision; a different PDF shows a visible revision error and disables links.
- [ ] Page text is sharp on a 4K board width and at 200% zoom; render pixels stay under the cap; fast page flipping cancels stale renders.
- [ ] Previous/next, page input, thumbnails and chapter list all go through one page-change path; the position label updates.
- [ ] Zoom 75%, 100%, 200%, 400% and fit; fit recomputes after a pane resize.

## Ink
- [ ] Pen, highlighter, eraser (and text box when offered) work with mouse and pen; touch pans and never draws.
- [ ] Undo, redo and clear page survive a view switch, zoom change and save/reload.
- [ ] Strokes stay aligned with the page at every tested zoom, after a resize and after returning to the page.
- [ ] Pointer cancel and lost capture end the stroke cleanly; the ink layer never covers the exercise or code pane.

## Classes and saving
- [ ] Class A and B keep separate page, zoom, view and ink.
- [ ] Opslaan shows saving → saved only after the transaction completes; reload restores the active class.
- [ ] A simulated storage failure keeps the teacher on the page with ink intact and offers Retry and Export; leaving the page warns about unsaved work.

## Backup
- [ ] Export → import into a fresh browser profile restores the class under a new ID, with "(import)" on a name clash.
- [ ] A tampered checksum, unknown field, wrong revision or malformed file is rejected with zero writes.

## Links (when included)
- [ ] Each link button sits next to its printed exercise or code, is at least 48×48 px and does not cover text.
- [ ] Opening a link never runs code; split view keeps page, ink and editor state when toggled.
- [ ] Code runtime: Stop ends a runaway loop; output is capped; unsafe sources cannot run; a stale run's output is ignored.

## Accessibility, brand and motion
- [ ] Every control has a visible label or accessible name; tool state is not shown by colour alone.
- [ ] Keyboard only: all controls reachable with visible focus; page shortcuts are off inside inputs, editors and dialogs; the split divider works with arrow keys.
- [ ] Targets are at least 48 px; nothing needs hover or right-click; usable at 200% browser zoom.
- [ ] Brand tokens match `brand_motion.md`; reduced motion reaches the same final state without animation.
- [ ] Print preview shows the page only, at A4.
- [ ] At 4× zoom on the toolbar, pressed buttons (Hand, Pen, swatches, view toggles) and the current page thumbnail show a flat fill and a straight bar that does not touch the rounded corners; `grep "box-shadow: inset"` finds no pressed or current-state rule.

## Explanation panels (when the bordboek has them)
- [ ] Opening any term, exercise or snippet shows its title and explanation with no category, group or chapter pills.
- [ ] Draft or AI-concept text has no label above it; it is recognisable by its amber box, and the teacher guide and "Over dit bordboek" explain that box.
- [ ] Syllabus citations and the teacher's own explanations keep their source label; at most one badge appears, and only for an exceptional state.

## Device rows (separate evidence, never inferred from responsive CSS)
- [ ] Mouse and keyboard on a laptop
- [ ] Touch (finger) on the board
- [ ] Active pen / stylus, including palm rejection
- [ ] The named classroom board and browser, projected

Unchecked device rows stay listed as untested in the teacher guide and in the page's limitations panel.

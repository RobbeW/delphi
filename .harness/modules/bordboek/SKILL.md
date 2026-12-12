---
name: bordboek
description: Build a digital-schoolboard book (bordboek, usually teacher.html) from a teacher's own syllabus: projected page viewer, pen and highlighter ink per class, explicit saving, backups, and optional links to exercises or runnable code. Use when a teacher wants to teach from their syllabus on an interactive whiteboard.
---

# Bordboek — playbook

A bordboek is a teacher-facing page for the digital schoolboard, built around the teacher's **own, owner-locked syllabus**. The teacher projects the exact pages, writes on them with pen and highlighter, keeps separate ink and position per class, and jumps from a page to the matching exercise or code. It is not a modified PDF, a reskin of the student platform, a grading tool or a general IDE.

Distilled from two working bordboeken: Blockly in de Klas (`teacher.html`, one self-contained file with PDF.js, ink per class in IndexedDB, and a split view with the student platform) and Python in de Klas (a built app with a reviewed snippet manifest and in-browser Python). Follow `AGENTS.md`, `.harness/DIRECTOR.md`, `brand_motion.md` and `.harness/policies/brand.md` first.

## 1. Agree the scope (Director gate)

Inspect the project first (existing platform, brand files, where a syllabus PDF already lives). Then agree with the teacher, in a task packet:

- **The authoritative syllabus**: one final PDF (and the Word/Docs source if code must be copied exactly). Record file name, page count and SHA-256. The syllabus text is the teacher's; do not rewrite it. Corrections happen in the source document, then a new revision.
- **Profile**: start with the *single-file profile* — `teacher.html` plus a vendored PDF.js and the syllabus PDF, served over HTTP. Move to the *built-app profile* (TypeScript + Vite) only when runnable code, many hotspots or a large state model need it.
- **Classroom use**: which classes, which board and browser (record as unknown if not known; do not claim device support you have not tested), whether teaching happens online or offline.
- **Links from pages**: none, links to student-platform exercises (split view), or runnable code snippets (manifest + runtime). Start with the smallest that helps.
- **Language** of all visible labels (default: the syllabus language, for example Dutch) and the project brand.

## 2. Build in vertical slices

Start from `starter/teacher.html` (see `README.md`, "Using the starter"): it already implements slices 1–4 and the split-view part of slice 5 in the single-file profile. Configure it, then verify each slice against `acceptance.md` on the real syllabus; extend it rather than starting over. Follow `architecture.md` for the layers, state model and rules. Recommended order — each slice must pass its checks in `acceptance.md` before the next:

1. **Viewer**: load the locked PDF, verify page count (and hash when the build can), render the current page sharp at board resolution, previous/next, page number input, thumbnails, chapter list from a reviewed table of contents (`PAGE_SECTIONS`), zoom with fit. A visible revision error when the PDF does not match.
2. **Ink**: pointer, pen, highlighter, eraser, (optional) text box; undo, redo, clear page. Store strokes as vectors in page coordinates (0–1), never pixels. Pen and mouse draw; touch pans; palm contact is rejected during a pen stroke.
3. **Classes and saving**: create/switch classes; each class keeps its own page, zoom and ink. Explicit **Opslaan** with an honest status (unsaved / saving / saved / failed). A page or class change first saves; on failure, stay put and offer Retry and Export.
4. **Backup**: export the active class as JSON with a format version, course revision and checksums; import validates everything before writing and gets a new class ID.
5. **Links** (optional): split view with the student platform for an exercise, or a snippet manifest with hotspot buttons next to printed code, opening an editor and a sandboxed runtime. Opening never runs code.
6. **Polish and gate**: brand, focus, reduced motion, print, file:// warning, visible limitations, acceptance run.

## 3. Rules

- **Never scrape the syllabus at runtime.** Page geometry comes from the PDF; code text comes from the source document via a reviewed manifest. Every link carries the course revision and source hash; on mismatch the PDF may still display but links are disabled with a visible message. Never place old buttons over a new page.
- **Stable IDs.** Class, stroke and snippet IDs are generated once; never derive them from a visible name, page number or exercise number. A new syllabus revision quarantines old records until a reviewed migration map exists.
- **Saving tells the truth.** A save is successful only after the storage transaction completes. No silent background autosave unless it was designed and tested; manual save plus "save before leaving" is the accepted profile.
- **Coordinates.** One geometry snapshot per page for all layers (PDF canvas, link buttons, ink canvas). Replay vectors after zoom, resize, split and page return; alignment must hold at 75–400% zoom.
- **Board-sized targets.** Controls at least 48 CSS px, visible text labels, no action that needs hover, right-click or a keyboard shortcut. Page shortcuts are off while an editor, input or dialog has focus.
- **Serve over HTTP.** PDF.js modules and IndexedDB do not work reliably from `file://`. Show a clear dialog with the steps (or the online address) when opened as a file.
- **Vendor every dependency** (PDF.js, runtimes, fonts) with version and licence recorded; no CDN at classroom time.
- **Claims match evidence.** Touch, stylus, palm rejection and a named smartboard are separate test rows. Until tested on the real board, say so in the page's limitations panel.

- **Panels stay minimal.** An explanation panel shows the title and the text. No metadata pills (group, chapter, type) and no review label above draft text: a draft is recognisable by its amber box, explained once in the teacher guide and the "Over dit bordboek" panel. Keep only useful source labels ("Uit de cursus · p. 19", "Eigen uitleg") and at most one badge for an exceptional state. See `architecture.md`, "Explanation panels".
- **Pressed states use a straight bar, not a shadow.** A flat fill plus a straight `::after` bar inset from the corners; never `box-shadow: inset` on a rounded button. Check the toolbar at 4× zoom.

## 4. Privacy

A bordboek normally stores only the teacher's ink and positions on that device. Do not add pupil names, photos or results to it. If the student platform in a split view stores pupil data, keep its storage keys separate from the bordboek's and never export them in a bordboek backup.

## 5. Deliver

- `teacher.html` (or the built bundle) with the vendored libraries and the locked syllabus revision in the agreed folder.
- A short teacher guide: how to open it (HTTP address), create a class, write, save, export a backup, what is stored where, and the known limitations.
- The acceptance evidence from `acceptance.md`: screenshots of the main states, the browser checks that ran, and the device rows that remain untested.

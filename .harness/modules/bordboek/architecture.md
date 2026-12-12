# Bordboek architecture contract

Generalized from the Blockly in de Klas `teacher.html` and the Python in de Klas bordboek specifications. Replace example names at the scope gate.

## Inputs

| Input | Role | Identity to record |
| --- | --- | --- |
| Syllabus PDF (final, teacher-owned) | Page image, pagination, geometry | file name, SHA-256, page count, revision ID (for example `syllabus-2026-08-07-58p-<hash12>`) |
| Syllabus source (Word/Docs), optional | Exact text and code for snippets | SHA-256 |
| Table of contents (`PAGE_SECTIONS`) | Chapter navigation; PDFs often lack an outline | reviewed by hand from the PDF |
| Link manifest, optional | Page → exercise or snippet, with hotspot rectangles | schema version, course revision, both source hashes |

## Layers (bottom to top, one page box, one geometry snapshot)

1. PDF canvas — rendered with PDF.js at device pixel ratio × zoom, capped (Blockly: render scale 2–3, at most 16 MP for the PDF and 12 MP for ink); cancel stale renders.
2. Optional text layer.
3. Link layer — real `<button>` elements, at least 48×48 px, docked next to the printed code or exercise; never an invisible click trap over the text.
4. Ink canvas.
5. Focus and status UI that ink cannot erase.

Page-to-screen and screen-to-page transforms round-trip within 0.5 CSS px at every tested zoom.

## Views

`book` (pages only), `split` (pages + exercise or code pane with a draggable, keyboard-operable divider, `role="separator"`), and optionally `code_lab`. Switching views preserves class, page, zoom and center, ink, selected link, editor contents and focus. The hidden pane is hidden, not destroyed.

Blockly pattern: the split pane is an `<iframe>` with the student platform, opened at the level that matches the page (`LEVEL_PAGES` map). Python pattern: an in-app editor and a Pyodide Web Worker runtime with Run, Stop (terminates the worker), Reset and Diagnose, time and output limits, fresh globals per run, `autoRun = false`.

## State model (IndexedDB, keyed by course and revision)

| Store | Key | Value |
| --- | --- | --- |
| `classes` | `[courseId, classId]` | name, created/updated, archived, record version |
| `sessions` | `[courseId, revisionId, classId]` | page ID, view, split ratio, zoom and normalized center, selected link |
| `annotations` | `[courseId, revisionId, classId, pageId]` | vector commands, history cursor, updated, record version |
| `drafts` (only with code) | `[courseId, revisionId, classId, snippetId]` | starter hash, code, input queue |
| `meta` | `[courseId, key]` | schema version, active class; no class content |

Runtime output is not stored. After reload, code shows as not yet run. `localStorage` holds at most small pointers (active class ID); keep its keys namespaced and separate from the student platform's keys.

## Ink

```ts
type PagePoint = { x: number; y: number; pressure?: number; t?: number }; // x, y in 0..1, top-left origin
type StrokeCommand = { kind: 'stroke'; id: string; tool: 'pen' | 'highlighter' | 'eraser';
                       color: string; width: number; points: PagePoint[]; createdAt: string };
type ClearCommand = { kind: 'clear'; id: string; createdAt: string };
// Page record: { schemaVersion, recordVersion, courseId, revisionId, classId, pageId,
//                commands: (StrokeCommand | ClearCommand)[], historyCursor, updatedAt }
```

- Replay `commands.slice(0, historyCursor)`; clear is a command, so it can be undone. Eraser replays with `destination-out`.
- Appending after undo truncates the redo tail; IDs stay unique.
- Width is a fraction of page width (for example pen `3/1059`, highlighter 6× with alpha 0.12, eraser 5×). Colours are `#rrggbb`.
- Limits protect storage: for example at most 2,048 commands and 131,072 points per page, 8,192 points per stroke, and for text boxes a maximum count and length.
- Validation rejects unknown fields, non-finite or out-of-range coordinates, and invalid timestamps.

## Input routing

| Context | Mouse | Pen | Touch |
| --- | --- | --- | --- |
| Hand tool | select, click, scroll | pointer | pan, pinch |
| Ink tool on the page | draw with the primary button | draw | pan; never ink; palm contacts ignored during a pen stroke (Blockly used a 700 ms guard) |
| Buttons and links | activate | activate when not drawing | activate |
| Editor pane | normal editing | normal editing | normal editing |

Release pointer capture on up, cancel, lost capture, view switch and page change. A cancelled stroke ends or rolls back deterministically.

## Saving

- Changes update memory and mark the record dirty. **Opslaan**, and any destructive transition (page, class, link change), commit the complete current bundle (class, session, current page ink, selected draft, meta) in one transaction with one timestamp.
- Success only on the transaction's `complete` event. On failure: stay on the current page with ink intact, show Retry and Export, and install `beforeunload` protection while work is unsaved.
- Status uses a polite live region and text, not colour alone.

## Backup (export and import)

- Export the active class as JSON: format and schema version, course and source revision, export time, the class record, session, annotation pages (decide: current page only, or all pages of the class — say which in the format name), and a SHA-256 per record over canonical JSON with sorted keys. Export works from memory, so it still works after a failed save.
- Import validates format, every field, identities, revision and checksums before writing anything; any problem means zero writes. A valid import gets a new class ID; a clashing name gets the suffix "(import)". Only the current course revision is accepted.

## Explanation panels (terms, exercises, snippets)

Keep a panel that explains an item minimal: the **title** and the **explanation text**.

- No row of metadata badges or pills under the title: no category or glossary group, no chapter or section, no "type" tag. Navigation context belongs in the toolbar (chapter selector, page number), not in the panel.
- No eyebrow or source label above content that is only a draft or AI concept (not "Concept: nog na te kijken door de leerkracht"). Show draft status with the box styling alone — a tinted amber box (a light amber background with a dark amber border) — and explain that styling once, in the teacher guide and in the "Over dit bordboek" panel (for example: "Een amberkleurig kader is concepttekst die de leerkracht nog nakijkt."). The pupils see the board; review notes are for the teacher.
- Keep a source label only where it tells the class something about the content itself: a citation of the teacher's own syllabus ("Uit de cursus · p. 19, voetnoot 42") or the teacher's own text ("Eigen uitleg").
- Use a badge only for an exceptional state that changes how the item should be read (for example "Voetnoot, niet in de begrippenlijst"), and never more than one.

## Shell and brand

- Header: brand mark and title, class selector, **Nieuwe klas**, **Opslaan**, **Exporteer**, **Importeer**, view and layout controls. Toolbar: thumbnails toggle, previous/next, page position ("Pagina 12 van 58"), tools with visible labels and `aria-pressed`, undo/redo/clear, zoom −/fit/+.
- Use the project's brand tokens from `brand_motion.md`; visible focus with at least 3:1 contrast; hover effects only under `(hover: hover) and (pointer: fine)`; motion 150 ms for feedback and at most 260 ms for panels; no animated zoom or page movement; full `prefers-reduced-motion` support.
- Pressed and current states: a flat fill plus a straight indicator bar drawn with a pseudo-element (`::after`, `left: 12px; right: 12px; bottom: 5px; height: 3px`), inset from the corners so it never follows the radius; `--brand-accent` (white) on a filled button, `--brand-purple-dark` on a white button. The bar is the non-colour cue for the state. Never use an inset or outer box-shadow for pressed or current states: on a rounded button an inset shadow curves into the corners and reads as a wrong drop shadow. Elevation shadows are only for floating elements (dialogs, chips beside the page). Check the toolbar at 4× zoom (for example `zoom: 4` on the toolbar) before calling the brand step done; a 1× screenshot hides this defect.
- Pills are for contextual calls to action only, never decorative metadata.
- Print CSS: hide the shell and print the page at A4.
- A `file://` protocol dialog explaining how to open the bordboek over HTTP.
- An always-reachable limitations panel: stored only in this browser on this device; manual saving; what has not been tested (touch, stylus, the named board).

## Optional link manifest

One JSON file per course revision, validated on load. Per link: stable ID, page number and page ID, anchor text, normalized rectangle `{x, y, width, height}` in page fractions (top-left origin), evidence for the location, target (platform exercise and level, or snippet with exact starter code and its SHA-256), allowed actions, and for code a safety class (`standard`, `unsafe_source` never runs, `reference_only`). See `examples/link-manifest.example.json`.

Pedagogical roles that worked for code: demonstration, prediction (ask before Run, result hidden until run or reveal), debugging (preserve the printed fault), completion (Run only after the missing part is filled), unsafe analysis (inspect only), reference (open and copy only).

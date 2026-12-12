# Bordboek module

Helps a teacher turn their own syllabus into a bordboek for the digital schoolboard — usually a `teacher.html` page that projects the exact syllabus pages, lets the teacher write on them per class, saves explicitly, makes backups, and can open the matching exercise or runnable code next to the page.

| File | Purpose |
| --- | --- |
| `SKILL.md` | The playbook the Director follows. Start here. |
| `architecture.md` | Layers, views, state model, ink format, input routing, saving, backups, shell and the optional link manifest. |
| `acceptance.md` | Slice-by-slice checklist, including separate device rows for touch, pen and the real board. |
| `examples/link-manifest.example.json` | Shape of a manifest that places exercise or code buttons next to printed content. Example values only. |
| `starter/teacher.html` | Working single-file starter: PDF viewer with thumbnails and chapters, pen/highlighter/eraser with undo/redo/clear, classes, explicit saving, export/import with checksums, split view with exercise links, file:// warning, limitations panel. Dutch labels. |

## Using the starter

1. Copy `starter/teacher.html` into the project (usually next to the student platform) and edit the copy. Do not edit files in this folder: the installer verifies them and will not overwrite your changes on the next update.
2. Put the final syllabus PDF in `syllabus/` and vendor PDF.js: copy `pdf.min.mjs` and `pdf.worker.min.mjs` from a pinned `pdfjs-dist` release (its `build/` folder) into `vendor/pdfjs/`, with its `LICENSE` (Apache-2.0); record the version. Do not load PDF.js from a CDN.
3. Fill in `CONFIG` at the top of the script: `title`, a stable `courseId`, a `revisionId` for this syllabus version, `pdfUrl`, `expectedPageCount`, optionally `pdfSha256`, the reviewed `sections`, and any `links` (`{ page, label, url, rect? }`, rect in page fractions from the top-left).
4. Serve over HTTP (`python -m http.server 8000`) and work through `acceptance.md`.

When the syllabus changes, set a new `revisionId` (and hash): ink from the old revision is kept separately and never placed on the new pages. Saved in this browser only: the classes (per course), and per class and syllabus revision the page, zoom and view (remembered automatically) and the ink (saved with **Opslaan** or before a page or class change).

Deliberate brand exception: no launch animation, because a teacher opens this tool in front of the class and needs it immediately.

The patterns come from the Blockly in de Klas and Python in de Klas bordboeken. The default is a single self-contained `teacher.html` with a vendored PDF.js, served over HTTP — start from `starter/teacher.html`. A built app is only needed for runnable code or a large state model.

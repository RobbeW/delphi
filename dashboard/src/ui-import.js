/* Importeren: ZIP-export (primair), validatiesamenvatting, klaskoppeling, CSV met kolomkoppeling (secundair). */
(function (DD) {
  'use strict';

  const CSV_FIELDS = [
    { key: 'student', label: 'Leerling-ID', required: true, guess: ['id', 'student_id', 'student', 'leerling'] },
    { key: 'exercise', label: 'Oefening-ID', required: true, guess: ['exercise_id', 'oefening_id', 'exercise'] },
    { key: 'submission', label: 'Inzending-ID', required: true, guess: ['submission_id', 'inzending_id', 'submission'] },
    { key: 'timestamp', label: 'Tijdstip', required: true, guess: ['created_at', 'timestamp', 'tijdstip'] },
    { key: 'status', label: 'Status', required: true, guess: ['status', 'resultaat'] },
    { key: 'title', label: 'Titel (optioneel)', required: false, guess: ['name_nl', 'title', 'titel'] },
    { key: 'name', label: 'Naam (optioneel)', required: false, guess: ['full_name', 'name', 'naam'] },
    { key: 'labels', label: 'Klas (optioneel)', required: false, guess: ['labels', 'label', 'klas'] }
  ];

  const WORKFLOW = [
    { text: 'ZIP importeren', done: (x) => !!x.dataset },
    { text: 'Klassen bevestigen', done: (x) => x.classes > 0 },
    { text: 'Lesmomenten invoeren', done: (x) => x.slots > 0 },
    { text: 'Vrije dagen en annulaties toevoegen' },
    { text: 'Evaluaties invoeren', done: (x) => x.evaluations > 0 },
    { text: 'Tijdlijnen en feedback bekijken' },
    { text: 'Aankondigingsdatum registreren' },
    { text: 'Leerlingkaart als PDF exporteren' }
  ];

  const num = (x) => (Array.isArray(x) ? x.length : (Number(x) || 0));
  const list = (x) => (Array.isArray(x) ? x : []);
  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase();

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
  function caveat(message) {
    return DD.util.h('div', { class: 'caveat', role: 'alert' }, message);
  }
  function plainCaveat(message) {
    return DD.util.h('div', { class: 'caveat' }, message);
  }
  function errorText(err) {
    return err && err.message ? String(err.message) : 'Onbekende fout.';
  }

  /* ---------- Dropzone en ZIP-import ---------- */
  function dropZone(app) {
    const h = DD.util.h;
    const errors = h('div', { class: 'import-errors' });
    let zone = null;

    async function start(file) {
      clear(errors);
      try {
        const dataset = await app.importFile(file, () => {});
        app.setDataset(dataset);
        app.toast('Import voltooid.', 'info');
      } catch (err) {
        errors.appendChild(caveat('Import mislukt. ' + errorText(err)));
      }
    }

    const input = h('input', {
      type: 'file', id: 'zip-input', accept: '.zip,application/zip', class: 'sr-only',
      onChange: (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (f) start(f);
      }
    });

    zone = h('div', {
      class: 'drop-zone', role: 'button', tabindex: '0',
      onClick: () => input.click(),
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
      onDragover: (e) => { e.preventDefault(); zone.classList.add('is-dragging'); },
      onDragleave: () => zone.classList.remove('is-dragging'),
      onDrop: (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragging');
        const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (f) start(f);
      }
    },
    h('p', { class: 'drop-title' }, 'Sleep je ZIP-export hierheen'),
    h('p', { class: 'muted hint' }, 'of klik om te kiezen \u00b7 info.csv + .py-bestanden'));

    return h('section', { class: 'card', 'aria-label': 'ZIP-export importeren' }, zone, input, errors);
  }

  /* ---------- Privacy ---------- */
  function privacyBox(app, hasData) {
    const h = DD.util.h;
    return h('section', { class: 'card privacy-box', 'aria-label': 'Privacy' },
      h('p', null, 'Alles blijft lokaal in deze browser en verdwijnt bij het sluiten van het tabblad.'),
      h('button', {
        type: 'button', class: 'btn btn-danger', disabled: !hasData,
        onClick: () => app.clearStudentData()
      }, 'Leerlinggegevens wissen'));
  }

  /* ---------- Validatiesamenvatting ---------- */
  function validationCard(ds) {
    const h = DD.util.h;
    const U = DD.util;
    const v = ds.validation || {};
    const attempts = num(v.attempts) || list(ds.attempts).length;
    const unknownTotal = Object.values(v.unknownStatuses || {}).reduce((t, n) => t + (Number(n) || 0), 0);
    const period = v.firstEventMs != null && v.lastEventMs != null
      ? `${U.fmtDateTime(v.firstEventMs)} \u2013 ${U.fmtDateTime(v.lastEventMs)}` : '';

    const stats = [
      ['Bestanden', num(v.archiveMembers)],
      ['Python-bestanden', num(v.pythonMembers)],
      ['Records', num(v.records)],
      ['Pogingen', attempts],
      ['Placeholders', num(v.placeholders) || num(ds.placeholders)],
      ['Ongeldige rijen', num(v.invalidRows)],
      ['Ontbrekend', num(v.missingFiles)],
      ['Dubbele ID\u2019s', num(v.duplicateSubmissionIds)],
      ['In meerdere reeksen', num(v.multiPathSubmissionIds)],
      ['Conflicten', num(v.conflictingSubmissionIds)],
      ['Onbekende status', unknownTotal],
      ['Zonder tijdzone', num(v.timestampsWithoutOffset)]
    ];

    const grid = h('div', { class: 'stat-grid' }, stats.map(([label, value]) =>
      h('div', { class: 'stat' },
        h('div', { class: 'stat-value' }, String(value)),
        h('div', { class: 'stat-label' }, label))));

    const details = [];
    const invalid = list(v.invalidRows);
    if (invalid.length) {
      details.push(h('details', null,
        h('summary', null, `Ongeldige rijen (${invalid.length})`),
        h('ul', { class: 'import-list' }, invalid.slice(0, 10).map((r) =>
          h('li', null, `Regel ${r.line}: ${r.reason_nl}`)))));
    }
    const missing = list(v.missingFiles);
    if (missing.length) {
      details.push(h('details', null,
        h('summary', null, `Ontbrekende bestanden (${missing.length})`),
        h('ul', { class: 'import-list' }, missing.slice(0, 10).map((f) => h('li', null, h('code', null, f)))),
        missing.length > 10 ? h('p', { class: 'muted' }, `\u2026 en nog ${missing.length - 10}`) : null));
    }
    const dups = list(v.duplicateSubmissionIds);
    const conflicts = list(v.conflictingSubmissionIds);
    if (dups.length || conflicts.length) {
      details.push(h('details', null,
        h('summary', null, `Dubbele en conflicterende ID\u2019s (${dups.length + conflicts.length})`),
        dups.length ? h('p', null, `Dubbel: ${dups.slice(0, 10).join(', ')}${dups.length > 10 ? ` \u2026 (${dups.length})` : ''}`) : null,
        conflicts.length ? h('p', null, `Conflicterend: ${conflicts.slice(0, 10).join(', ')}${conflicts.length > 10 ? ` \u2026 (${conflicts.length})` : ''}`) : null));
    }
    const unknown = Object.entries(v.unknownStatuses || {});
    if (unknown.length) {
      details.push(h('details', null,
        h('summary', null, `Onbekende statussen (${unknownTotal})`),
        h('ul', { class: 'import-list' }, unknown.map(([raw, n]) =>
          h('li', null, h('code', null, raw || '(leeg)'), `: ${n}`)))));
    }
    if (num(v.timestampsWithoutOffset)) {
      details.push(h('p', { class: 'muted' }, 'Tijdstempels zonder offset zijn gelezen als Brusselse tijd.'));
    }

    return h('section', { class: 'card', 'aria-labelledby': 'import-val-title' },
      h('h3', { id: 'import-val-title' }, 'Validatie'),
      grid,
      period ? h('p', { class: 'muted' }, period) : null,
      details);
  }

  /* ---------- Statusverdeling ---------- */
  function statusCard(ds) {
    const h = DD.util.h;
    const U = DD.util;
    const attempts = list(ds.attempts);
    const counts = {};
    for (const s of U.STATUSES) counts[s] = 0;
    for (const a of attempts) counts[a.status] = (counts[a.status] || 0) + 1;
    const total = attempts.length;
    return h('section', { class: 'card', 'aria-labelledby': 'import-status-title' },
      h('h3', { id: 'import-status-title' }, 'Statusverdeling'),
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Pogingen per status'),
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Status'), h('th', { scope: 'col', class: 'num' }, 'Pogingen'))),
          h('tbody', null, U.STATUSES.map((s) => h('tr', null,
            h('th', { scope: 'row' }, U.statusLabel(s)),
            h('td', { class: 'num' }, U.fmtFraction(counts[s], total))))))));
  }

  /* ---------- Klaslabels ---------- */
  function classesCard(ds, state, app) {
    const h = DD.util.h;
    const configured = list(state.config && state.config.classes);
    const labels = Object.entries(ds.detectedLabels || {}).sort((a, b) => a[0].localeCompare(b[0], 'nl'));
    const body = labels.length
      ? h('div', { class: 'table-wrap' },
        h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Gevonden klaslabels met aantal leerlingen'),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col' }, 'Klaslabel'),
            h('th', { scope: 'col', class: 'num' }, 'Leerlingen'),
            h('th', { scope: 'col' }, 'Instelling'))),
          h('tbody', null, labels.map(([label, n]) => {
            const key = norm(label);
            const cls = configured.find((c) => norm(c.class_code) === key || norm(c.class_id) === key);
            return h('tr', null,
              h('th', { scope: 'row' }, label),
              h('td', { class: 'num' }, n),
              h('td', null, cls ? `Klas ${cls.display_name || cls.class_code}` : 'Nog niet ingesteld'));
          }))))
      : h('p', { class: 'empty' }, 'Geen klaslabels gevonden.');
    return h('section', { class: 'card', 'aria-labelledby': 'import-class-title' },
      h('h3', { id: 'import-class-title' }, 'Klassen'),
      body,
      h('button', {
        type: 'button', class: 'btn btn-primary',
        onClick: () => app.navigate('settings', { settingsTab: 'classes' })
      }, 'Klassen instellen'));
  }

  /* ---------- Voorbeeld ---------- */
  function sampleCard(ds) {
    const h = DD.util.h;
    const U = DD.util;
    const sample = list(ds.attempts).slice(0, 5);
    const students = ds.students || {};
    const exercises = ds.exercises || {};
    return h('section', { class: 'card', 'aria-labelledby': 'import-sample-title' },
      h('h3', { id: 'import-sample-title' }, 'Voorbeeld'),
      sample.length
        ? h('div', { class: 'table-wrap' },
          h('table', { class: 'table' },
            h('caption', { class: 'sr-only' }, 'Eerste vijf inzendingen na koppeling'),
            h('thead', null, h('tr', null,
              h('th', { scope: 'col' }, 'Datum en tijd'),
              h('th', { scope: 'col' }, 'Oefening'),
              h('th', { scope: 'col' }, 'Status'),
              h('th', { scope: 'col' }, 'Leerling'))),
            h('tbody', null, sample.map((a) => {
              const st = students[a.student_id];
              const ex = exercises[a.exercise_id];
              return h('tr', null,
                h('td', null, U.fmtDateTime(a.ms)),
                h('td', null, ex && ex.title ? ex.title : a.exercise_id),
                h('td', null, U.statusLabel(a.status)),
                h('td', null, st && st.name ? st.name : '\u2014'));
            }))))
        : h('p', { class: 'empty' }, 'Geen inzendingen.'));
  }

  /* ---------- Werkstroom ---------- */
  function workflowCard(state) {
    const h = DD.util.h;
    const x = {
      dataset: state.dataset,
      classes: list(state.config && state.config.classes).length,
      slots: list(state.config && state.config.slots).length,
      evaluations: list(state.config && state.config.evaluations).length
    };
    return h('section', { class: 'card', 'aria-labelledby': 'import-flow-title' },
      h('h3', { id: 'import-flow-title' }, 'Stappen'),
      h('ol', { class: 'step-list' }, WORKFLOW.map((step) => {
        const done = step.done ? step.done(x) : false;
        return h('li', { class: done ? 'is-done' : null },
          h('span', { class: 'step-check', 'aria-hidden': 'true' }, done ? '✓' : ''),
          h('span', null, step.text, done ? h('span', { class: 'sr-only' }, ' (voltooid)') : null));
      })));
  }

  /* ---------- CSV met kolomkoppeling ---------- */
  function guessColumn(header, guesses) {
    const normalised = header.map(norm);
    for (const g of guesses) {
      const idx = normalised.indexOf(g);
      if (idx >= 0) return header[idx];
    }
    return '';
  }

  function csvDetails(app) {
    const h = DD.util.h;
    const st = { header: null, rows: null, fileName: '' };
    const errorSlot = h('div', { class: 'import-errors' });
    const mapSlot = h('div', null);
    const previewSlot = h('div', null);
    const needSlot = h('p', { class: 'muted', 'aria-live': 'polite' });
    const selects = {};
    let importBtn = null;

    function currentMapping() {
      const m = {};
      for (const f of CSV_FIELDS) {
        const sel = selects[f.key];
        if (sel && sel.value) m[f.key] = sel.value;
      }
      return m;
    }

    function renderPreview(m) {
      clear(previewSlot);
      const cols = CSV_FIELDS.filter((f) => m[f.key]);
      if (!cols.length || !st.rows) return;
      const head = h('tr', null, cols.map((f) => h('th', { scope: 'col' }, f.label)));
      const body = st.rows.slice(0, 5).map((r) => h('tr', null, cols.map((f) => h('td', null, r[m[f.key]] || ''))));
      const table = h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Voorbeeld van de eerste vijf rijen met de gekoppelde kolommen'),
        h('thead', null, head),
        h('tbody', null, body));
      previewSlot.appendChild(h('div', { class: 'table-wrap' }, table));
    }

    function refresh() {
      const m = currentMapping();
      const missing = CSV_FIELDS.filter((f) => f.required && !m[f.key]).map((f) => f.label);
      needSlot.textContent = missing.length
        ? 'Koppel nog: ' + missing.join(', ')
        : 'Klaar om te importeren.';
      if (importBtn) importBtn.disabled = missing.length > 0;
      renderPreview(m);
    }

    async function doImport() {
      clear(errorSlot);
      try {
        const dataset = await DD.importer.fromMappedCsv(st.rows, currentMapping(), { sourceName: st.fileName });
        app.setDataset(dataset);
        app.toast('CSV-import voltooid.', 'info');
      } catch (err) {
        errorSlot.appendChild(caveat('De CSV-import is mislukt. ' + errorText(err)));
      }
    }

    function buildMapping() {
      clear(mapSlot);
      for (const k of Object.keys(selects)) delete selects[k];
      const fields = CSV_FIELDS.map((f) => {
        const guess = guessColumn(st.header, f.guess);
        const sel = h('select', { id: 'map-' + f.key, onChange: refresh },
          h('option', { value: '' }, '\u2014 kolom \u2014'),
          st.header.map((c) => h('option', { value: c, selected: c === guess }, c)));
        selects[f.key] = sel;
        return h('label', { class: 'field' }, h('span', null, f.label), sel);
      });
      importBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: doImport }, 'CSV importeren');
      mapSlot.appendChild(h('div', { class: 'form-grid csv-map' }, fields));
      mapSlot.appendChild(needSlot);
      mapSlot.appendChild(previewSlot);
      mapSlot.appendChild(importBtn);
      refresh();
    }

    async function onFile(file) {
      clear(errorSlot);
      clear(mapSlot);
      clear(previewSlot);
      st.rows = null;
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = DD.csv.parse(text);
        if (!parsed.rows || !parsed.rows.length) {
          errorSlot.appendChild(caveat('Geen datarijen in dit bestand.'));
          return;
        }
        st.header = parsed.header;
        st.rows = parsed.rows;
        st.fileName = file.name;
        const errs = parsed.errors || [];
        if (errs.length) {
          errorSlot.appendChild(caveat(`${errs.length} regel(s) met opmaakfout (eerste: regel ${errs[0].line}: ${errs[0].message}).`));
        }
        buildMapping();
      } catch (err) {
        errorSlot.appendChild(caveat('Het CSV-bestand kon niet worden gelezen. ' + errorText(err)));
      }
    }

    const input = h('input', {
      type: 'file', id: 'csv-input', accept: '.csv,text/csv',
      onChange: (e) => onFile(e.target.files && e.target.files[0])
    });

    return h('details', { class: 'card csv-details' },
      h('summary', null, 'CSV importeren (kolommen koppelen)'),
      h('label', { class: 'field', for: 'csv-input' }, h('span', null, 'CSV-bestand')),
      input,
      errorSlot,
      mapSlot);
  }

  /* ---------- Weergave ---------- */
  function render(container, ctx) {
    const h = DD.util.h;
    const state = ctx.state;
    const app = ctx.app;
    const ds = state.dataset;

    const root = h('section', { class: 'v-import', 'aria-labelledby': 'import-title' },
      h('h2', { id: 'import-title' }, 'Importeren'),
      dropZone(app),
      privacyBox(app, !!ds));

    if (ds) {
      root.appendChild(validationCard(ds));
      root.appendChild(statusCard(ds));
      root.appendChild(classesCard(ds, state, app));
      root.appendChild(sampleCard(ds));
    }
    root.appendChild(workflowCard(state));
    root.appendChild(csvDetails(app));
    container.appendChild(root);
  }

  DD.views = DD.views || {};
  DD.views.import = { label_nl: 'Importeren', render };
})(globalThis.DD = globalThis.DD || {});

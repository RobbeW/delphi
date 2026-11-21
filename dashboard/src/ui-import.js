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
  function dropZone(app, compact) {
    const h = DD.util.h;
    const errors = h('div', { class: 'import-errors' });
    let zone = null;

    async function start(files) {
      clear(errors);
      if (!files || !files.length) return;
      try {
        await app.importFiles(files);
      } catch (err) {
        errors.appendChild(caveat('Import mislukt. ' + errorText(err)));
      }
    }

    const input = h('input', {
      type: 'file', id: 'zip-input', accept: '.zip,.xlsx,application/zip', multiple: true, class: 'sr-only',
      onChange: (e) => {
        const files = [...(e.target.files || [])];
        e.target.value = '';
        start(files);
      }
    });

    zone = h('div', {
      class: compact ? 'drop-zone drop-zone--compact' : 'drop-zone', role: 'button', tabindex: '0',
      onClick: () => input.click(),
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
      onDragover: (e) => { e.preventDefault(); zone.classList.add('is-dragging'); },
      onDragleave: () => zone.classList.remove('is-dragging'),
      onDrop: (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragging');
        start([...((e.dataTransfer && e.dataTransfer.files) || [])]);
      }
    },
    h('span', { class: 'drop-zone-icon', 'aria-hidden': 'true' }, '\u2191'),
    h('p', { class: 'drop-title' }, compact ? 'Andere export of Planner inlezen' : 'Sleep je exports hierheen'),
    h('p', { class: 'muted hint' }, compact
      ? 'Dodona-ZIP en/of Planner (.xlsx)'
      : 'Dodona-ZIP \u00b7 optioneel samen met de Planner-export (.xlsx) voor het lesrooster'));

    return h('section', { class: 'card', 'aria-label': 'ZIP-export importeren' }, zone, input, errors);
  }

  /* ---------- Privacy: \u00e9\u00e9n regel ---------- */
  function privacyBox(app, hasData) {
    const h = DD.util.h;
    return h('div', { class: 'privacy-line' },
      h('span', { class: 'muted' }, 'Alles blijft lokaal in deze browser en verdwijnt bij het sluiten van het tabblad.'),
      hasData ? h('button', { type: 'button', class: 'btn btn-danger', onClick: () => app.clearStudentData() }, 'Leerlinggegevens wissen') : null);
  }

  /* ---------- Samenvatting: alleen wat de leerkracht nodig heeft ---------- */
  function summaryCard(ds) {
    const h = DD.util.h;
    const U = DD.util;
    const v = ds.validation || {};
    const students = Object.keys(ds.students || {}).length;
    const exercises = Object.keys(ds.exercises || {}).length;
    const period = v.firstEventMs != null && v.lastEventMs != null
      ? `${U.fmtDate(U.localDate(v.firstEventMs))} – ${U.fmtDate(U.localDate(v.lastEventMs))}` : '';

    // Alleen echte problemen, in gewone taal. Dubbel vermelde inzendingen e.d. worden stil opgelost.
    const unknownTotal = Object.values(v.unknownStatuses || {}).reduce((t, n) => t + (Number(n) || 0), 0);
    const issues = [];
    if (num(v.invalidRows)) issues.push({ text: `${num(v.invalidRows)} rij(en) onleesbaar en overgeslagen`, items: list(v.invalidRows).slice(0, 10).map((r) => `Regel ${r.line}: ${r.reason_nl}`) });
    if (num(v.missingFiles)) issues.push({ text: `${num(v.missingFiles)} codebestand(en) ontbreken in de ZIP`, items: list(v.missingFiles).slice(0, 10) });
    if (num(v.conflictingSubmissionIds)) issues.push({ text: `${num(v.conflictingSubmissionIds)} inzending(en) met tegenstrijdige gegevens; de eerste is gebruikt`, items: [] });
    if (unknownTotal) issues.push({ text: `${unknownTotal} inzending(en) met een onbekende status`, items: Object.entries(v.unknownStatuses).map(([raw, n]) => `${raw || '(leeg)'}: ${n}`) });

    const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, String(value)), h('div', { class: 'stat-label' }, label));
    return h('section', { class: 'card import-summary', 'aria-labelledby': 'import-sum-title' },
      h('div', { class: 'import-summary-head' },
        h('h3', { id: 'import-sum-title' }, issues.length ? 'Ingelezen' : '✓ Ingelezen'),
        period ? h('span', { class: 'muted' }, period) : null),
      h('div', { class: 'stat-grid' },
        stat(students, 'Leerlingen'),
        stat(num(v.attempts) || list(ds.attempts).length, 'Inzendingen'),
        stat(exercises, 'Oefeningen')),
      issues.length ? h('details', { class: 'caveat import-issues' },
        h('summary', null, issues.length === 1 ? issues[0].text : `${issues.length} aandachtspunten bij het inlezen`),
        h('ul', { class: 'import-list' }, issues.map((i) => h('li', null, i.text,
          i.items.length ? h('ul', null, i.items.map((t) => h('li', null, t))) : null)))) : null);
  }

  /* ---------- Klassen: voorstel om klassen uit de exportlabels aan te maken ---------- */
  function classesCard(ds, state, app) {
    const h = DD.util.h;
    const suggestions = app.classSuggestions ? app.classSuggestions() : [];
    const students = Object.values(ds.students || {});
    const mapped = students.filter((s) => s.mapped_status === 'mapped').length;
    const open = students.length - mapped - students.filter((s) => s.mapped_status === 'excluded').length;

    if (suggestions.length && (suggestions.some((s) => s.likelyClass) || !state.config.classes.length)) {
      const picked = new Set(suggestions.filter((s) => s.likelyClass).map((s) => s.label));
      const createBtn = h('button', { type: 'button', class: 'btn btn-primary' });
      const sync = () => {
        createBtn.disabled = !picked.size;
        createBtn.textContent = picked.size === 1 ? '1 klas aanmaken' : `${picked.size} klassen aanmaken`;
      };
      createBtn.addEventListener('click', () => app.createClassesFromLabels([...picked]));
      sync();
      return h('section', { class: 'card import-classes', 'aria-labelledby': 'import-class-title' },
        h('h3', { id: 'import-class-title' }, 'Klassen gevonden in de export'),
        h('div', { class: 'label-chips', role: 'group', 'aria-label': 'Klaslabels' }, suggestions.map((s) => {
          const box = h('input', { type: 'checkbox', checked: picked.has(s.label), onChange: (e) => { if (e.target.checked) picked.add(s.label); else picked.delete(s.label); sync(); } });
          return h('label', { class: 'label-chip' }, box, h('strong', null, s.label), h('span', { class: 'muted' }, `${s.count} lln.`));
        })),
        h('div', { class: 'toolbar' }, createBtn,
          h('button', { type: 'button', class: 'btn', onClick: () => app.navigate('settings', { settingsTab: 'classes' }) }, 'Zelf instellen')));
    }

    if (!state.config.classes.length) {
      return h('section', { class: 'card import-classes' },
        h('h3', null, 'Klassen'),
        h('p', { class: 'muted' }, 'Geen klaslabels in de export.'),
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => app.navigate('settings', { settingsTab: 'classes' }) }, 'Klas aanmaken'));
    }
    return h('section', { class: 'card import-classes' },
      h('h3', null, 'Klassen'),
      h('p', null, `${mapped} van ${students.length} leerlingen gekoppeld aan een klas.`),
      open > 0 ? h('button', { type: 'button', class: 'btn', onClick: () => app.navigate('settings', { settingsTab: 'classes' }) },
        open === 1 ? '1 leerling zonder klas bekijken' : `${open} leerlingen zonder klas bekijken`) : null);
  }

  /* ---------- Volgende stappen ---------- */
  function nextStepsCard(state, app) {
    const h = DD.util.h;
    const c = state.config || {};
    const steps = [
      { text: 'Export importeren', done: !!state.dataset },
      { text: 'Klassen', done: list(c.classes).length > 0, go: ['settings', { settingsTab: 'classes' }] },
      { text: 'Lesrooster', done: list(c.slots).length > 0, go: ['settings', { settingsTab: 'timetables' }] },
      { text: 'Evaluaties', done: list(c.evaluations).length > 0, go: ['settings', { settingsTab: 'evaluations' }] }
    ];
    return h('section', { class: 'card', 'aria-labelledby': 'import-flow-title' },
      h('h3', { id: 'import-flow-title' }, 'Stappen'),
      h('ol', { class: 'step-list' }, steps.map((s) => h('li', { class: s.done ? 'is-done' : null },
        h('span', { class: 'step-check', 'aria-hidden': 'true' }, s.done ? '✓' : ''),
        h('span', null, s.text, s.done ? h('span', { class: 'sr-only' }, ' (voltooid)') : null),
        !s.done && s.go ? h('button', { type: 'button', class: 'btn step-go', onClick: () => app.navigate(s.go[0], s.go[1]) }, 'Invullen') : null))));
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
      h('h2', { id: 'import-title' }, 'Importeren'));

    const planner = DD.plannerUI ? DD.plannerUI.card(state, app) : null;
    if (ds) {
      // Na de import eerst het resultaat; de dropzone wordt een compacte balk onderaan.
      root.append(summaryCard(ds));
      // Het Planner-voorstel maakt zelf ontbrekende klassen aan; dan is de klassenkaart overbodig.
      root.append(planner || classesCard(ds, state, app));
      root.append(nextStepsCard(state, app), dropZone(app, true));
    } else {
      if (planner) root.append(planner);
      root.append(dropZone(app, false), nextStepsCard(state, app));
    }
    root.append(privacyBox(app, !!ds), csvDetails(app));
    container.appendChild(root);
  }

  DD.views = DD.views || {};
  DD.views.import = { label_nl: 'Importeren', render };
})(globalThis.DD = globalThis.DD || {});

/* Instellingen-weergave: klassen, lesrooster, afwijkingen, evaluaties, voorkeuren, privacy, leerlingkaart. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;

  const TABS = [
    { id: 'classes', label: 'Klassen' },
    { id: 'timetables', label: 'Lesrooster' },
    { id: 'calendar_exceptions', label: 'Afwijkingen en vrije dagen' },
    { id: 'evaluations', label: 'Evaluaties' },
    { id: 'analysis_preferences', label: 'Analysevoorkeuren' },
    { id: 'data_and_privacy', label: 'Gegevens en privacy' },
    { id: 'student_report_export', label: 'Leerlingkaart' }
  ];

  const FALLBACK_EXC_TYPES = [
    { id: 'cancelled', label: 'Les geschrapt' },
    { id: 'holiday', label: 'Vrije dag of vakantie' },
    { id: 'additional_lesson', label: 'Extra lesmoment' },
    { id: 'rescheduled', label: 'Les verplaatst' }
  ];
  const FALLBACK_LIMITS = {
    practice_window_days: { min: 7, max: 90 },
    evaluation_lookback_days: { min: 7, max: 90 },
    suggested_practice_days_per_week: { min: 1, max: 7 },
    minimum_days_for_revisit: { min: 1, max: 21 },
    last_minute_window_days: { min: 1, max: 7 },
    cluster_gap_minutes: { min: 5, max: 120 },
    pre_first_submission_allowance_minutes: { min: 0, max: 15 }
  };
  const PREFS = [
    { key: 'practice_window_days', label: 'Oefenperiode (dagen)', desc: 'Standaardperiode van de overzichten.' },
    { key: 'evaluation_lookback_days', label: 'Terugblik evaluatie (dagen)', desc: 'Dagen voor de evaluatie die meetellen.' },
    { key: 'suggested_practice_days_per_week', label: 'Richtlijn oefendagen/week', desc: 'Leeshulp, nooit een score.' },
    { key: 'minimum_days_for_revisit', label: 'Dagen voor "opnieuw bekeken"', desc: 'Minimum aantal verschillende dagen.' },
    { key: 'last_minute_window_days', label: 'Laatste dagen (venster)', desc: 'Apart getoond voor de evaluatie.' },
    { key: 'cluster_gap_minutes', label: 'Clusterpauze (minuten)', desc: 'Maximale pauze binnen een cluster.' },
    { key: 'pre_first_submission_allowance_minutes', label: 'Marge eerste inzending (min)', desc: 'Veronderstelde marge, één keer per cluster.' }
  ];
  const STATUS_NL = { upcoming: 'Gepland', completed: 'Afgelopen', cancelled: 'Geannuleerd' };
  const MAP_STATUS = {
    mapped: ['gekoppeld', 'badge-inside'], ambiguous: ['dubbelzinnig', 'badge-warn'],
    unmapped: ['niet gekoppeld', 'badge-unknown'], excluded: ['uitgesloten', 'badge']
  };
  const EXCLUDE = '__exclude';
  const MAP_CAP = 300;
  const GRID_START = 7 * 60;
  const GRID_END = 18 * 60;

  /* ---------- Module-brede concepten (blijven behouden bij herrender) ---------- */
  const D = {
    cls: null, slot: null, exc: null, ev: null,
    ttClass: '', ttDate: '', copyTo: '', rev: { date: '', errors: [] }, copyBox: { errors: [] },
    prefErr: {}, privMsg: ''
  };
  let refreshGrid = null;
  let refreshExcPreview = null;

  /* ---------- Helpers ---------- */
  const cfg = () => DD.state.config;
  const rerender = () => DD.app.render();
  const calOk = () => !!(DD.calendar && typeof DD.calendar.validateConfig === 'function');
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtMin = (m) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
  const className = (id) => { const c = cfg().classes.find((x) => x.class_id === id); return c ? (c.display_name || c.class_code) : '(onbekende klas)'; };
  const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const dateRangeText = (from, until) => (!from && !until ? 'altijd geldig' : `${from ? 'vanaf ' + U.fmtDate(from) : 'vanaf het begin'}${until ? ' tot en met ' + U.fmtDate(until) : ''}`);
  const effectiveOn = (s, d) => (!s.effective_from || s.effective_from <= d) && (!s.effective_until || s.effective_until >= d);
  const sortSlots = (a) => a.slice().sort((x, y) => x.weekday - y.weekday || String(x.start).localeCompare(y.start));

  function excTypes() {
    const t = DD.calendar && DD.calendar.EXCEPTION_TYPES;
    const out = [];
    const fb = (id) => (FALLBACK_EXC_TYPES.find((x) => x.id === id) || {}).label || id;
    if (Array.isArray(t)) {
      for (const e of t) {
        if (typeof e === 'string') out.push({ id: e, label: fb(e) });
        else if (e) { const id = e.id || e.type || e.value; out.push({ id, label: e.label_nl || e.label || fb(id) }); }
      }
    } else if (t && typeof t === 'object') {
      for (const [id, v] of Object.entries(t)) out.push({ id, label: typeof v === 'string' ? v : (v && (v.label_nl || v.label)) || fb(id) });
    }
    return out.length ? out : FALLBACK_EXC_TYPES;
  }
  const excTypeLabel = (id) => (excTypes().find((x) => x.id === id) || {}).label || id;
  function limits() {
    return cfg().preference_limits || (DD.calendar && DD.calendar.PREFERENCE_LIMITS) || FALLBACK_LIMITS;
  }

  function field(label, control, opts) {
    const o = opts || {};
    return h('label', { class: 'field' },
      h('span', null, label, o.required ? h('abbr', { class: 'st-req', title: 'verplicht', 'aria-hidden': 'true' }, ' *') : null),
      control,
      o.hint ? h('span', { class: 'hint' }, o.hint) : null,
      o.error ? h('span', { class: 'field-error', role: 'alert' }, o.error) : null);
  }
  function inp(draft, key, type, attrs, after) {
    return h('input', Object.assign({
      type, value: draft[key] == null ? '' : draft[key],
      onInput: (e) => { draft[key] = e.target.value; if (after) after(); }
    }, attrs || {}));
  }
  function sel(draft, key, options, after, full) {
    return h('select', { onChange: (e) => { draft[key] = e.target.value; if (after) after(); if (full) rerender(); } },
      options.map((o) => h('option', { value: o.value, selected: String(draft[key] == null ? '' : draft[key]) === String(o.value) }, o.label)));
  }
  function errorsBox(box) {
    if (!box || !box.errors || !box.errors.length) return null;
    return h('div', { class: 'caveat st-errors', role: 'alert' }, h('strong', null, 'Controleer je invoer:'),
      h('ul', null, box.errors.map((m) => h('li', null, m))));
  }
  function req(legend) { return h('p', { class: 'muted st-reqnote' }, legend || '* verplicht'); }
  function btn(label, onClick, cls, extra) {
    return h('button', Object.assign({ type: 'button', class: 'btn' + (cls ? ' ' + cls : ''), onClick }, extra || {}), label);
  }
  function classOptions(includeBlank, onlyActive) {
    const list = cfg().classes.filter((c) => !onlyActive || (c.active !== false && !c.archived));
    const opts = list.map((c) => ({ value: c.class_id, label: (c.display_name || c.class_code) + (c.archived ? ' (gearchiveerd)' : '') }));
    return includeBlank ? [{ value: '', label: '— kies een klas —' }].concat(opts) : opts;
  }
  function noClasses() {
    return h('div', { class: 'empty' }, 'Maak eerst een klas aan (tab Klassen).');
  }
  /** Voer een wijziging door: eerst inline valideren, dan via DD.app.updateConfig. */
  function apply(mutator, box, beforeCommit) {
    box.errors = [];
    if (calOk()) {
      const next = U.clone(cfg());
      mutator(next);
      const errs = DD.calendar.validateConfig(next).filter((e) => e.level === 'error');
      if (errs.length) { box.errors = errs.map((e) => e.message_nl); rerender(); return false; }
    }
    if (beforeCommit) beforeCommit();
    const r = DD.app.updateConfig(mutator);
    if (!r.ok) { box.errors = (r.errors || []).map((e) => e.message_nl); rerender(); return false; }
    return true;
  }
  function validationNotes(prefix) {
    if (!calOk()) return null;
    const list = DD.calendar.validateConfig(cfg()).filter((e) => String(e.path || '').indexOf(prefix) === 0);
    if (!list.length) return null;
    return h('div', { class: 'caveat', role: 'status' }, h('ul', { class: 'st-list' },
      list.map((e) => h('li', null, h('span', { class: 'badge ' + (e.level === 'error' ? 'badge-warn' : 'badge-unknown') }, e.level === 'error' ? 'Fout' : 'Opmerking'), ' ', e.message_nl))));
  }
  const confirmDlg = (msg) => (typeof confirm === 'function' ? confirm(msg) : true);

  /* =====================================================================
     Tab: Klassen
     ===================================================================== */
  function studentName(s) {
    return s.name || [s.first_name, s.last_name].filter(Boolean).join(' ').trim() || s.username || s.student_id;
  }
  function detectedLabelList() {
    const ds = DD.state.dataset;
    if (!ds) return [];
    const map = new Map();
    for (const [label, count] of Object.entries(ds.detectedLabels || {})) map.set(label.trim().toLowerCase(), { label, count });
    if (DD.importer && typeof DD.importer.suggestClasses === 'function') {
      try {
        const r = DD.importer.suggestClasses(ds);
        const arr = Array.isArray(r) ? r : (r && typeof r === 'object' ? Object.entries(r).map(([k, v]) => (typeof v === 'number' ? { label: k, count: v } : Object.assign({ label: k }, v))) : []);
        for (const x of arr) {
          const o = typeof x === 'string' ? { label: x } : x;
          const label = o && (o.label || o.class_code || o.code || o.name);
          if (label && !map.has(String(label).trim().toLowerCase())) map.set(String(label).trim().toLowerCase(), { label: String(label), count: o.count || o.studentCount || o.students || null });
        }
      } catch (_) { /* suggestClasses is optioneel */ }
    }
    const known = new Set();
    for (const c of cfg().classes) { known.add(String(c.class_code || '').trim().toLowerCase()); known.add(String(c.class_id || '').toLowerCase()); }
    return Array.from(map.values()).filter((x) => !known.has(x.label.trim().toLowerCase())).sort((a, b) => a.label.localeCompare(b.label, 'nl'));
  }
  function uniqueClassId(code) {
    const base = slug(code) || U.uid('klas');
    const ids = new Set(cfg().classes.map((c) => c.class_id));
    let id = base, n = 2;
    while (ids.has(id)) id = `${base}-${n++}`;
    return id;
  }
  function createClassFromLabel(label) {
    const id = uniqueClassId(label);
    DD.app.updateConfig((c) => { c.classes.push({ class_id: id, display_name: label, class_code: label, school_year: '', active: true, archived: false }); });
  }

  function classForm() {
    if (!D.cls) D.cls = { id: null, display_name: '', class_code: '', school_year: '', errors: [] };
    const d = D.cls;
    const submit = (e) => {
      e.preventDefault();
      d.errors = [];
      const name = d.display_name.trim(), code = d.class_code.trim();
      if (!name) d.errors.push('Vul de klasnaam in.');
      if (!code) d.errors.push('Vul de klascode in.');
      if (code && cfg().classes.some((c) => c.class_id !== d.id && String(c.class_code).trim().toLowerCase() === code.toLowerCase())) d.errors.push('Deze klascode bestaat al.');
      if (d.errors.length) { rerender(); return; }
      const newId = d.id || uniqueClassId(code);
      const vals = { display_name: name, class_code: code, school_year: d.school_year.trim() };
      const editing = d.id;
      D.cls = null;
      DD.app.updateConfig((c) => {
        if (editing) Object.assign(c.classes.find((x) => x.class_id === editing), vals);
        else c.classes.push(Object.assign({ class_id: newId, active: true, archived: false }, vals));
      });
    };
    return h('form', { class: 'card st-classform', novalidate: true, onSubmit: submit },
      h('h3', null, d.id ? 'Klas bewerken' : 'Nieuwe klas'),
      h('div', { class: 'st-inline-form' },
        field('Klasnaam', inp(d, 'display_name', 'text', { required: true, 'aria-required': 'true', maxlength: 60, placeholder: '3 Wetenschappen 2' }), { required: true }),
        field('Klascode', inp(d, 'class_code', 'text', { required: true, 'aria-required': 'true', maxlength: 30, placeholder: '3NW2', title: 'Zelfde code als het label in de export' }), { required: true }),
        field('Schooljaar', inp(d, 'school_year', 'text', { maxlength: 12, placeholder: '2026-2027' })),
        h('div', { class: 'st-inline-actions' },
          h('button', { type: 'submit', class: 'btn btn-primary' }, d.id ? 'Opslaan' : 'Toevoegen'),
          d.id ? btn('Annuleren', () => { D.cls = null; rerender(); }) : null)),
      errorsBox(d));
  }

  function classList() {
    const classes = cfg().classes;
    if (!classes.length) return h('div', { class: 'empty' }, 'Nog geen klassen.');
    return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Klas', 'Code', 'Schooljaar', 'Status', 'Acties'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, classes.map((c) => h('tr', null,
        h('td', null, c.display_name),
        h('td', null, c.class_code),
        h('td', null, c.school_year || '—'),
        h('td', null, c.archived ? h('span', { class: 'badge badge-unknown' }, 'Gearchiveerd') : h('span', { class: 'badge badge-inside' }, 'Actief')),
        h('td', { class: 'st-actions' },
          btn('Bewerken', () => { D.cls = { id: c.class_id, display_name: c.display_name || '', class_code: c.class_code || '', school_year: c.school_year || '', errors: [] }; rerender(); }),
          btn(c.archived ? 'Activeren' : 'Archiveren', () => DD.app.updateConfig((x) => { const k = x.classes.find((y) => y.class_id === c.class_id); k.archived = !c.archived; k.active = !!c.archived; })),
          btn('Verwijderen', () => {
            if (!confirmDlg(`Klas "${c.display_name}" verwijderen? Rooster, afwijkingen en evaluaties van deze klas verdwijnen ook.`)) return;
            DD.app.updateConfig((x) => {
              x.classes = x.classes.filter((y) => y.class_id !== c.class_id);
              x.slots = x.slots.filter((y) => y.class_id !== c.class_id);
              x.exceptions = x.exceptions.filter((y) => y.class_id !== c.class_id);
              x.evaluations = x.evaluations.filter((y) => y.class_id !== c.class_id);
            });
          }, 'btn-danger')))))));
  }

  function detectedPanel() {
    const ds = DD.state.dataset;
    if (!ds) return h('p', { class: 'muted' }, 'Importeer een export om labels te detecteren.');
    const list = detectedLabelList();
    if (!list.length) return null;
    const classLike = list.filter((x) => /^\d/.test(x.label.trim())).map((x) => x.label);
    return h('div', { class: 'card st-detected' },
      h('div', { class: 'st-detected-head' },
        h('h3', null, 'Klaslabels in de export'),
        classLike.length > 1 && DD.app.createClassesFromLabels
          ? btn(`Alle ${classLike.length} aanmaken`, () => DD.app.createClassesFromLabels(classLike), 'btn-primary') : null),
      h('ul', { class: 'st-labels' }, list.map((x) => h('li', null,
        h('span', null, h('strong', null, x.label), x.count != null ? h('span', { class: 'muted' }, ` · ${x.count} lln.`) : ''),
        btn('Aanmaken', () => createClassFromLabel(x.label), null, { 'aria-label': `Klas aanmaken voor label ${x.label}` })))));
  }

  function mappingPanel() {
    const ds = DD.state.dataset;
    if (!ds) return null;
    const onlyIssues = !!(DD.state.ui.filters && DD.state.ui.filters.settingsMappingIssues);
    let students = Object.values(ds.students || {});
    const counts = { mapped: 0, ambiguous: 0, unmapped: 0, excluded: 0 };
    for (const s of students) counts[s.mapped_status] = (counts[s.mapped_status] || 0) + 1;
    if (onlyIssues) students = students.filter((s) => s.mapped_status === 'ambiguous' || s.mapped_status === 'unmapped');
    students.sort((a, b) => studentName(a).localeCompare(studentName(b), 'nl'));
    const shown = students.slice(0, MAP_CAP);
    const active = DD.app.activeClasses();
    const assign = (s, value) => {
      if (value === EXCLUDE) DD.importer.setStudentClass(ds, s.student_id, [], 'excluded');
      else if (value) DD.importer.setStudentClass(ds, s.student_id, [value], 'mapped');
      else DD.importer.setStudentClass(ds, s.student_id, [], 'unmapped');
      DD.app.rebuildEngine();
      DD.app.render();
    };
    return h('div', { class: 'card' },
      h('h3', null, 'Koppeling leerlingen en klassen'),
      h('p', { class: 'muted' }, [
        `${counts.mapped} van ${Object.keys(ds.students || {}).length} leerlingen gekoppeld`,
        counts.ambiguous ? `${counts.ambiguous} met meerdere klaslabels` : '',
        counts.unmapped ? `${counts.unmapped} zonder klas` : '',
        counts.excluded ? `${counts.excluded} uitgesloten` : ''
      ].filter(Boolean).join(' · ')),
      h('p', { class: 'hint' }, 'Wordt nooit bewaard; geldt alleen voor deze sessie.'),
      h('div', { class: 'toolbar' },
        h('label', { class: 'st-check' }, h('input', {
          type: 'checkbox', checked: onlyIssues,
          onChange: (e) => DD.app.setState({ filters: Object.assign({}, DD.state.ui.filters, { settingsMappingIssues: e.target.checked }) })
        }), ' Alleen problemen tonen')),
      shown.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Leerlingen met labels en klaskoppeling'),
        h('thead', null, h('tr', null, ['Leerling', 'Labels', 'Status', 'Klas'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, shown.map((s) => {
          const st = MAP_STATUS[s.mapped_status] || [s.mapped_status, 'badge'];
          const current = s.mapped_status === 'excluded' ? EXCLUDE : (s.mapped_status === 'mapped' && s.class_ids && s.class_ids.length === 1 ? s.class_ids[0] : '');
          const opts = [{ value: '', label: s.mapped_status === 'ambiguous' ? '— kies een klas —' : '— niet gekoppeld —' }]
            .concat(active.map((c) => ({ value: c.class_id, label: c.display_name || c.class_code })))
            .concat([{ value: EXCLUDE, label: 'uitsluiten' }]);
          if (current && !opts.some((o) => o.value === current)) opts.splice(1, 0, { value: current, label: className(current) });
          return h('tr', null,
            h('td', null, studentName(s)),
            h('td', null, (s.labels || []).join(', ') || '—'),
            h('td', null, h('span', { class: 'badge ' + st[1] }, st[0])),
            h('td', null, h('select', { 'aria-label': `Klas voor ${studentName(s)}`, onChange: (e) => assign(s, e.target.value) },
              opts.map((o) => h('option', { value: o.value, selected: o.value === current }, o.label)))));
        })))) : h('p', { class: 'empty' }, onlyIssues ? 'Alles gekoppeld of uitgesloten.' : 'Geen leerlingen.'),
      students.length > MAP_CAP ? h('p', { class: 'muted' }, `Eerste ${MAP_CAP} van ${students.length} getoond; gebruik het filter.`) : null);
  }

  function tabClasses() {
    return h('div', null,
      h('h3', null, 'Klassen'),
      detectedPanel(), classList(), classForm(), mappingPanel());
  }

  /* =====================================================================
     Tab: Lesrooster
     ===================================================================== */
  function ttClassId() {
    const list = cfg().classes;
    if (!list.some((c) => c.class_id === D.ttClass)) D.ttClass = (list.find((c) => !c.archived) || list[0] || {}).class_id || '';
    return D.ttClass;
  }
  function slotDraft() {
    if (!D.slot) D.slot = { id: null, weekday: '1', start: '', end: '', from: '', until: '', errors: [] };
    return D.slot;
  }

  function drawGrid(node, classId) {
    node.textContent = '';
    const date = D.ttDate || U.todayDate();
    const slots = cfg().slots.filter((s) => s.class_id === classId);
    const d = D.slot;
    const draftOk = d && toMin(d.start) != null && toMin(d.end) != null && toMin(d.end) > toMin(d.start);
    const total = GRID_END - GRID_START;
    const header = h('div', { class: 'st-grid-head' }, h('span'), [1, 2, 3, 4, 5, 6, 7].map((w) => h('span', { title: U.weekdayName(w) }, U.weekdayName(w).slice(0, 2))));
    const gutter = h('div', { class: 'st-gutter', 'aria-hidden': 'true' });
    for (let hr = GRID_START / 60; hr <= GRID_END / 60; hr += 1) {
      gutter.appendChild(h('span', { style: `top:${((hr * 60 - GRID_START) / total) * 100}%` }, `${pad2(hr)}:00`));
    }
    const block = (s, cls, label) => {
      const a = Math.max(toMin(s.start), GRID_START), b = Math.min(toMin(s.end), GRID_END);
      if (!(b > a)) return null;
      return h('div', { class: 'st-slot ' + cls, style: `top:${((a - GRID_START) / total) * 100}%;height:${((b - a) / total) * 100}%`, title: label }, `${s.start}–${s.end}`);
    };
    const cols = [1, 2, 3, 4, 5, 6, 7].map((w) => {
      const col = h('div', { class: 'st-col' });
      for (const s of slots.filter((x) => Number(x.weekday) === w)) {
        const on = effectiveOn(s, date);
        col.appendChild(block(s, on ? 'st-slot--on' : 'st-slot--off', `${U.weekdayName(w)} ${s.start}–${s.end}, ${dateRangeText(s.effective_from, s.effective_until)}${on ? '' : ' (niet geldig op de gekozen datum)'}`));
      }
      if (draftOk && Number(d.weekday) === w) col.appendChild(block({ start: d.start, end: d.end }, 'st-slot--draft', 'Concept (nog niet opgeslagen)'));
      return col;
    });
    node.append(header, h('div', { class: 'st-grid-body' }, gutter, cols));
  }

  function tabTimetables() {
    const classes = cfg().classes;
    if (!classes.length) {
      return h('div', null,
        DD.plannerUI ? DD.plannerUI.card(DD.state, DD.app) : null,
        noClasses(),
        DD.plannerUI ? h('div', { class: 'toolbar' }, DD.plannerUI.pickButton(DD.app, 'Klassen en rooster uit Planner (.xlsx)')) : null);
    }
    const cid = ttClassId();
    const d = slotDraft();
    const slots = sortSlots(cfg().slots.filter((s) => s.class_id === cid));
    const gridNode = h('div', { class: 'st-grid', role: 'group', 'aria-label': 'Wekelijks rooster, 07:00 tot 18:00' });
    refreshGrid = () => drawGrid(gridNode, cid);
    refreshGrid();

    const submit = (e) => {
      e.preventDefault();
      d.errors = [];
      const s = toMin(d.start), en = toMin(d.end);
      if (s == null) d.errors.push('Vul een geldig begintijdstip in.');
      if (en == null) d.errors.push('Vul een geldig eindtijdstip in.');
      if (s != null && en != null && en <= s) d.errors.push('Het einde moet na het begin liggen.');
      if (d.from && d.until && d.until < d.from) d.errors.push('"Geldig tot" mag niet voor "Geldig vanaf" liggen.');
      if (d.errors.length) { rerender(); return; }
      const vals = { weekday: Number(d.weekday), start: d.start, end: d.end, effective_from: d.from || '', effective_until: d.until || '' };
      const editing = d.id, newId = U.uid('slot');
      apply((c) => {
        if (editing) Object.assign(c.slots.find((x) => x.slot_id === editing), vals);
        else c.slots.push(Object.assign({ slot_id: newId, class_id: cid }, vals));
      }, d, () => { D.slot = null; });
    };
    const weekdayOpts = [1, 2, 3, 4, 5, 6, 7].map((w) => ({ value: String(w), label: U.weekdayName(w) }));

    const list = slots.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Dag', 'Van', 'Tot', 'Geldig', 'Acties'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, slots.map((s) => h('tr', null,
        h('td', null, U.weekdayName(s.weekday)), h('td', null, s.start), h('td', null, s.end),
        h('td', null, dateRangeText(s.effective_from, s.effective_until)),
        h('td', { class: 'st-actions' },
          btn('Bewerken', () => { D.slot = { id: s.slot_id, weekday: String(s.weekday), start: s.start, end: s.end, from: s.effective_from || '', until: s.effective_until || '', errors: [] }; rerender(); }),
          btn('Verwijderen', () => { if (confirmDlg('Dit lesmoment verwijderen?')) apply((c) => { c.slots = c.slots.filter((x) => x.slot_id !== s.slot_id); }, { errors: [] }); }, 'btn-danger')))))))
      : h('div', { class: 'empty' }, 'Nog geen rooster. Zonder rooster blijft de lescontext onbekend.');

    const form = h('form', { class: 'card', novalidate: true, onSubmit: submit },
      h('h3', null, d.id ? 'Lesmoment bewerken' : 'Lesmoment toevoegen'),
      req(),
      h('div', { class: 'form-grid' },
        field('Dag', sel(d, 'weekday', weekdayOpts, refreshGrid), { required: true }),
        field('Begin', inp(d, 'start', 'time', { required: true, 'aria-required': 'true' }, refreshGrid), { required: true }),
        field('Einde', inp(d, 'end', 'time', { required: true, 'aria-required': 'true' }, refreshGrid), { required: true }),
        field('Geldig vanaf', inp(d, 'from', 'date')),
        field('Geldig tot en met', inp(d, 'until', 'date'))),
      errorsBox(d),
      h('div', { class: 'toolbar' },
        h('button', { type: 'submit', class: 'btn btn-primary' }, d.id ? 'Opslaan' : 'Toevoegen'),
        d.id ? btn('Annuleren', () => { D.slot = null; rerender(); }) : null));

    // Nieuwe versie vanaf datum
    const doRevision = () => {
      D.rev.errors = [];
      const date = D.rev.date;
      if (!date) { D.rev.errors.push('Kies de ingangsdatum.'); rerender(); return; }
      const affected = cfg().slots.filter((s) => s.class_id === cid && (!s.effective_from || s.effective_from < date) && (!s.effective_until || s.effective_until >= date));
      if (!affected.length) { D.rev.errors.push('Geen lesmomenten die op die datum nog lopen.'); rerender(); return; }
      const ids = affected.map((s) => ({ old: s.slot_id, nw: U.uid('slot') }));
      const ok = apply((c) => {
        const copies = [];
        for (const { old, nw } of ids) {
          const s = c.slots.find((x) => x.slot_id === old);
          copies.push(Object.assign({}, s, { slot_id: nw, effective_from: date }));
          s.effective_until = U.addDays(date, -1);
        }
        c.slots.push(...copies);
      }, D.rev);
      if (ok) { D.rev.date = ''; D.rev.errors = []; DD.app.toast(`Nieuwe versie van ${affected.length} lesmoment(en) vanaf ${U.fmtDate(date)}. Pas de kopieën aan.`); }
    };
    const revision = h('div', { class: 'card' },
      h('h3', null, 'Nieuwe versie'),
      h('p', { class: 'hint' }, 'Lopende lesmomenten eindigen de dag ervoor en worden gekopieerd.'),
      h('div', { class: 'toolbar' },
        field('Ingangsdatum', inp(D.rev, 'date', 'date', { required: true, 'aria-required': 'true' }), { required: true }),
        btn('Aanmaken', doRevision, 'btn-primary')),
      errorsBox(D.rev));

    // Kopiëren
    const others = classes.filter((c) => c.class_id !== cid);
    const doCopy = () => {
      D.copyBox.errors = [];
      if (!D.copyTo) { D.copyBox.errors.push('Kies de doelklas.'); rerender(); return; }
      if (!slots.length) { D.copyBox.errors.push('Deze klas heeft nog geen lesmomenten.'); rerender(); return; }
      if (cfg().slots.some((s) => s.class_id === D.copyTo) && !confirmDlg(`${className(D.copyTo)} heeft al lesmomenten; die van ${className(cid)} worden toegevoegd. Doorgaan?`)) return;
      const target = D.copyTo;
      const newIds = slots.map(() => U.uid('slot'));
      const ok = apply((c) => {
        slots.forEach((s, i) => c.slots.push(Object.assign({}, s, { slot_id: newIds[i], class_id: target })));
      }, D.copyBox);
      if (ok) DD.app.toast(`Rooster gekopieerd naar ${className(target)}.`);
    };
    const copy = h('div', { class: 'card' },
      h('h3', null, 'Rooster kopiëren'),
      others.length ? h('div', { class: 'toolbar' },
        field('Doelklas', sel(D, 'copyTo', [{ value: '', label: '— kies een klas —' }].concat(others.map((c) => ({ value: c.class_id, label: c.display_name || c.class_code }))))),
        btn('Kopiëren', doCopy)) : h('p', { class: 'muted' }, 'Geen andere klas.'),
      errorsBox(D.copyBox));

    return h('div', null,
      DD.plannerUI ? DD.plannerUI.card(DD.state, DD.app) : null,
      h('p', { class: 'caveat' }, 'Binnen een lesmoment is geen bewijs van aanwezigheid; erbuiten is geen bewijs van oefenen buiten de les.'),
      h('div', { class: 'toolbar' },
        field('Klas', h('select', { onChange: (e) => { D.ttClass = e.target.value; D.slot = null; rerender(); } },
          classOptions(false).map((o) => h('option', { value: o.value, selected: o.value === cid }, o.label)))),
        field('Rooster op datum', inp(D, 'ttDate', 'date', null, refreshGrid)),
        DD.plannerUI ? DD.plannerUI.pickButton(DD.app) : null),
      h('div', { class: 'grid-2' },
        h('div', null, list, form),
        h('div', { class: 'card' }, h('h3', null, 'Weekoverzicht'), gridNode,
          h('div', { class: 'legend' }, h('span', null, h('i', { class: 'st-sw st-sw--on' }), 'geldig'), h('span', null, h('i', { class: 'st-sw st-sw--off' }), 'niet geldig'), h('span', null, h('i', { class: 'st-sw st-sw--draft' }), 'concept')))),
      revision, copy, validationNotes('slots'));
  }

  /* =====================================================================
     Tab: Afwijkingen en vrije dagen
     ===================================================================== */
  function excDraft() {
    if (!D.exc) D.exc = { id: null, class_id: '', date: '', type: 'holiday', slot_id: '', repl: [{ start: '', end: '' }], note: '', errors: [] };
    if (!D.exc.class_id || !cfg().classes.some((c) => c.class_id === D.exc.class_id)) D.exc.class_id = (cfg().classes.find((c) => !c.archived) || cfg().classes[0] || {}).class_id || '';
    return D.exc;
  }
  const usesSlot = (t) => t === 'cancelled' || t === 'rescheduled';
  const usesRepl = (t) => t === 'additional_lesson' || t === 'rescheduled';
  function excFromDraft(d) {
    return {
      exception_id: d.id || 'preview', class_id: d.class_id, date: d.date, type: d.type,
      slot_id: usesSlot(d.type) ? (d.slot_id || '') : '',
      replacement_slots: usesRepl(d.type) ? d.repl.filter((r) => r.start && r.end).map((r) => ({ start: r.start, end: r.end })) : [],
      note: (d.note || '').trim()
    };
  }
  function lowerBound(arr, ms) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].ms < ms) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function renderExcPreview(node, d) {
    node.textContent = '';
    const ds = DD.state.dataset;
    node.appendChild(h('h4', null, 'Effect op inzendingen'));
    if (!ds) { node.appendChild(h('p', { class: 'muted' }, 'Importeer eerst een export.')); return; }
    if (!d.date || !d.class_id) { node.appendChild(h('p', { class: 'muted' }, 'Kies klas en datum.')); return; }
    if (!DD.calendar || typeof DD.calendar.classifyMs !== 'function') { node.appendChild(h('p', { class: 'muted' }, 'Niet beschikbaar.')); return; }
    try {
      const start = U.startOfDay(d.date), end = U.startOfDay(U.addDays(d.date, 1));
      const all = ds.attempts || [];
      const rows = [];
      for (let i = lowerBound(all, start); i < all.length && all[i].ms < end; i++) {
        const st = ds.students && ds.students[all[i].student_id];
        if (st && st.mapped_status === 'mapped' && (st.class_ids || []).includes(d.class_id)) rows.push(all[i]);
      }
      const cfgAfter = U.clone(cfg());
      cfgAfter.exceptions = cfgAfter.exceptions.filter((x) => x.exception_id !== d.id);
      cfgAfter.exceptions.push(excFromDraft(d));
      const tally = (c) => { const t = { inside: 0, outside: 0, unknown: 0 }; for (const a of rows) t[DD.calendar.classifyMs(c, d.class_id, a.ms)]++; return t; };
      const before = tally(cfg()), after = tally(cfgAfter);
      let changed = 0;
      for (const a of rows) if (DD.calendar.classifyMs(cfg(), d.class_id, a.ms) !== DD.calendar.classifyMs(cfgAfter, d.class_id, a.ms)) changed++;
      node.appendChild(h('p', null, `${U.fmtDate(d.date)}, ${className(d.class_id)}: ${rows.length} inzendingen, ${changed} anders geclassificeerd.`));
      node.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), ['inside', 'outside', 'unknown'].map((c) => h('th', { scope: 'col', class: 'num' }, U.contextLabel(c))))),
        h('tbody', null,
          h('tr', null, h('th', { scope: 'row' }, 'Nu'), ['inside', 'outside', 'unknown'].map((c) => h('td', { class: 'num' }, String(before[c])))),
          h('tr', null, h('th', { scope: 'row' }, 'Met deze afwijking'), ['inside', 'outside', 'unknown'].map((c) => h('td', { class: 'num' }, String(after[c]))))))));
    } catch (err) {
      node.appendChild(h('p', { class: 'muted' }, 'Vul de gegevens volledig in.'));
    }
  }

  function tabExceptions() {
    if (!cfg().classes.length) return noClasses();
    const d = excDraft();
    const previewNode = h('div', { class: 'card st-preview', 'aria-live': 'polite' });
    refreshExcPreview = () => renderExcPreview(previewNode, d);
    refreshExcPreview();

    const submit = (e) => {
      e.preventDefault();
      d.errors = [];
      if (!d.class_id) d.errors.push('Kies een klas.');
      if (!d.date) d.errors.push('Kies een datum.');
      if (usesRepl(d.type)) {
        const part = d.repl.filter((r) => r.start || r.end);
        if (!part.length && d.type === 'additional_lesson') d.errors.push('Geef begin en einde op.');
        if (part.some((r) => !r.start || !r.end || toMin(r.end) <= toMin(r.start))) d.errors.push('Elk lesmoment heeft een begin en een later einde nodig.');
      }
      if (d.errors.length) { rerender(); return; }
      const obj = excFromDraft(d);
      const editing = d.id, newId = U.uid('afw');
      apply((c) => {
        if (editing) { const i = c.exceptions.findIndex((x) => x.exception_id === editing); obj.exception_id = editing; c.exceptions[i] = obj; }
        else { obj.exception_id = newId; c.exceptions.push(obj); }
      }, d, () => { D.exc = null; });
    };

    const slotsOfClass = sortSlots(cfg().slots.filter((s) => s.class_id === d.class_id));
    const slotOpts = [{ value: '', label: 'Alle lesmomenten' }].concat(slotsOfClass.map((s) => ({ value: s.slot_id, label: `${U.weekdayName(s.weekday)} ${s.start}–${s.end}` })));
    const replRows = d.repl.map((r, i) => h('div', { class: 'st-repl' },
      field('Begin', inp(r, 'start', 'time', null, refreshExcPreview)),
      field('Einde', inp(r, 'end', 'time', null, refreshExcPreview)),
      d.repl.length > 1 ? btn('Verwijderen', () => { d.repl.splice(i, 1); rerender(); }, 'btn-danger', { 'aria-label': `Vervangend lesmoment ${i + 1} verwijderen` }) : null));

    const form = h('form', { class: 'card', novalidate: true, onSubmit: submit },
      h('h3', null, d.id ? 'Afwijking bewerken' : 'Afwijking toevoegen'),
      req(),
      h('div', { class: 'form-grid' },
        field('Klas', sel(d, 'class_id', classOptions(false), refreshExcPreview, true), { required: true }),
        field('Datum', inp(d, 'date', 'date', { required: true, 'aria-required': 'true' }, refreshExcPreview), { required: true }),
        field('Soort', sel(d, 'type', excTypes().map((t) => ({ value: t.id, label: t.label })), refreshExcPreview, true), { required: true }),
        usesSlot(d.type) ? field('Lesmoment', sel(d, 'slot_id', slotOpts, refreshExcPreview), {}) : null),
      usesRepl(d.type) ? h('fieldset', { class: 'st-fieldset' }, h('legend', null, d.type === 'rescheduled' ? 'Nieuw lesmoment' : 'Extra lesmoment'),
        replRows, btn('Toevoegen', () => { d.repl.push({ start: '', end: '' }); rerender(); })) : null,
      field('Notitie', inp(d, 'note', 'text', { maxlength: 200, placeholder: 'bv. studiedag' })),
      errorsBox(d),
      h('div', { class: 'toolbar' },
        h('button', { type: 'submit', class: 'btn btn-primary' }, d.id ? 'Opslaan' : 'Toevoegen'),
        d.id ? btn('Annuleren', () => { D.exc = null; rerender(); }) : null));

    const exc = cfg().exceptions.slice().sort((a, b) => String(a.date).localeCompare(b.date));
    const list = exc.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Datum', 'Klas', 'Soort', 'Details', 'Acties'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, exc.map((x) => {
        const slot = x.slot_id ? cfg().slots.find((s) => s.slot_id === x.slot_id) : null;
        const det = [];
        if (usesSlot(x.type)) det.push(slot ? `lesmoment ${U.weekdayName(slot.weekday)} ${slot.start}–${slot.end}` : 'alle lesmomenten');
        if ((x.replacement_slots || []).length) det.push('vervangend: ' + x.replacement_slots.map((r) => `${r.start}–${r.end}`).join(', '));
        if (x.note) det.push(x.note);
        return h('tr', null,
          h('td', null, U.fmtDate(x.date)), h('td', null, className(x.class_id)), h('td', null, excTypeLabel(x.type)), h('td', null, det.join('; ') || '—'),
          h('td', { class: 'st-actions' },
            btn('Bewerken', () => { D.exc = { id: x.exception_id, class_id: x.class_id, date: x.date, type: x.type, slot_id: x.slot_id || '', repl: (x.replacement_slots || []).length ? x.replacement_slots.map((r) => ({ start: r.start, end: r.end })) : [{ start: '', end: '' }], note: x.note || '', errors: [] }; rerender(); }),
            btn('Verwijderen', () => { if (confirmDlg('Deze afwijking verwijderen?')) apply((c) => { c.exceptions = c.exceptions.filter((y) => y.exception_id !== x.exception_id); }, { errors: [] }); }, 'btn-danger')));
      })))) : h('div', { class: 'empty' }, 'Nog geen afwijkingen.');

    return h('div', null,
      h('p', { class: 'caveat' }, 'Een vrije dag schrapt de les; het is geen bewijs van oefenen elders.'),
      list, h('div', { class: 'grid-2' }, form, previewNode), validationNotes('exceptions'));
  }

  /* =====================================================================
     Tab: Evaluaties
     ===================================================================== */
  function evDraft() {
    if (!D.ev) D.ev = { id: null, class_id: '', title: '', date: '', start_time: '', duration: '', status: 'upcoming', internal: '', ann_date: '', ann_time: '', errors: [] };
    if (!D.ev.class_id || !cfg().classes.some((c) => c.class_id === D.ev.class_id)) D.ev.class_id = (cfg().classes.find((c) => !c.archived) || cfg().classes[0] || {}).class_id || '';
    return D.ev;
  }
  function logChange(ev, field, value) {
    if (DD.calendar && typeof DD.calendar.logEvaluationChange === 'function') DD.calendar.logEvaluationChange(ev, field, value);
    else if ((ev[field] || '') !== (value || '')) { ev.change_log = ev.change_log || []; ev.change_log.push({ at: Date.now(), field, from: ev[field] == null ? '' : ev[field], to: value }); }
  }
  const FIELD_NL = { date: 'Datum evaluatie', start_time: 'Starttijd evaluatie', announcement_date: 'Aankondigingsdatum', announcement_time: 'Aankondigingstijdstip', internal_planned_on: 'Intern gepland op' };
  function changeLogTable(ev) {
    const log = (ev && ev.change_log) || [];
    if (!log.length) return h('p', { class: 'muted' }, 'Nog geen wijzigingen.');
    const show = (f, v) => (v ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? U.fmtDate(v) : v) : '(leeg)');
    return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Gewijzigd op', 'Veld', 'Van', 'Naar'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, log.map((l) => h('tr', null, h('td', null, U.fmtDateTime(l.at)), h('td', null, FIELD_NL[l.field] || l.field), h('td', null, show(l.field, l.from)), h('td', null, show(l.field, l.to)))))));
  }

  function tabEvaluations() {
    if (!cfg().classes.length) return noClasses();
    const d = evDraft();
    const original = d.id ? cfg().evaluations.find((e) => e.evaluation_id === d.id) : null;

    const submit = (e) => {
      e.preventDefault();
      d.errors = [];
      if (!d.class_id) d.errors.push('Kies een klas.');
      if (!d.title.trim()) d.errors.push('Vul een titel in.');
      if (!d.date) d.errors.push('Vul de datum in.');
      if (d.ann_time && !d.ann_date) d.errors.push('Een tijdstip heeft ook een aankondigingsdatum nodig.');
      const dur = d.duration === '' ? null : Number(d.duration);
      if (dur != null && (!Number.isFinite(dur) || dur < 1 || dur > 600)) d.errors.push('De duur moet tussen 1 en 600 minuten liggen.');
      if (d.errors.length) { rerender(); return; }
      const vals = {
        class_id: d.class_id, title: d.title.trim(), date: d.date, start_time: d.start_time || '', duration_minutes: dur,
        internal_planned_on: d.internal || '', announcement_date: d.ann_date || '', announcement_time: d.ann_time || '', status: d.status
      };
      const editing = d.id, newId = U.uid('eval');
      apply((c) => {
        if (editing) {
          const ev = c.evaluations.find((x) => x.evaluation_id === editing);
          ev.change_log = ev.change_log || [];
          for (const f of ['date', 'start_time', 'announcement_date', 'announcement_time', 'internal_planned_on']) logChange(ev, f, vals[f]);
          Object.assign(ev, vals);
        } else c.evaluations.push(Object.assign({ evaluation_id: newId, change_log: [] }, vals));
      }, d, () => { D.ev = null; });
    };

    const form = h('form', { class: 'card', novalidate: true, onSubmit: submit },
      h('h3', null, d.id ? 'Evaluatie bewerken' : 'Evaluatie toevoegen'),
      req(),
      h('div', { class: 'form-grid' },
        field('Klas', sel(d, 'class_id', classOptions(false), null, false), { required: true }),
        field('Titel', inp(d, 'title', 'text', { required: true, 'aria-required': 'true', maxlength: 100 }), { required: true }),
        field('Datum', inp(d, 'date', 'date', { required: true, 'aria-required': 'true' }), { required: true }),
        field('Starttijd', inp(d, 'start_time', 'time')),
        field('Duur (min)', inp(d, 'duration', 'number', { min: 1, max: 600, step: 1, inputmode: 'numeric' })),
        field('Status', sel(d, 'status', Object.entries(STATUS_NL).map(([v, l]) => ({ value: v, label: l }))), { required: true })),
      h('div', { class: 'grid-2 st-dategroups' },
        h('fieldset', { class: 'st-fieldset st-internal' }, h('legend', null, 'Intern gepland op'),
          field('Datum', inp(d, 'internal', 'date'), { hint: 'Enkel voor jou; niet wat leerlingen hoorden.' })),
        h('fieldset', { class: 'st-fieldset st-announced' }, h('legend', null, 'Aangekondigd aan de klas op'),
          h('div', { class: 'form-grid' },
            field('Datum', inp(d, 'ann_date', 'date'), { hint: 'Leeg laten als onbekend.' }),
            field('Tijdstip', inp(d, 'ann_time', 'time'))))),
      errorsBox(d),
      d.id ? h('div', null, h('h4', null, 'Wijzigingslogboek'),
        changeLogTable(original)) : null,
      h('div', { class: 'toolbar' },
        h('button', { type: 'submit', class: 'btn btn-primary' }, d.id ? 'Opslaan' : 'Toevoegen'),
        d.id ? btn('Annuleren', () => { D.ev = null; rerender(); }) : null));

    const evs = cfg().evaluations.slice().sort((a, b) => String(a.date).localeCompare(b.date));
    const list = evs.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, ['Evaluatie', 'Klas', 'Datum', 'Intern gepland', 'Aangekondigd aan klas', 'Status', 'Acties'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, evs.map((x) => h('tr', null,
        h('td', null, x.title, (x.change_log || []).length ? h('details', { class: 'method-note' }, h('summary', null, `Wijzigingen (${x.change_log.length})`), changeLogTable(x)) : null),
        h('td', null, className(x.class_id)),
        h('td', null, U.fmtDate(x.date) + (x.start_time ? ' om ' + x.start_time : ' (alleen datum)') + (x.duration_minutes ? `, ${x.duration_minutes} min` : '')),
        h('td', null, x.internal_planned_on ? U.fmtDate(x.internal_planned_on) : '—'),
        h('td', null, x.announcement_date ? U.fmtDate(x.announcement_date) + (x.announcement_time ? ' om ' + x.announcement_time : ' (tijdstip onbekend)') : 'onbekend'),
        h('td', null, h('span', { class: 'badge' + (x.status === 'cancelled' ? ' badge-unknown' : x.status === 'upcoming' ? ' badge-inside' : '') }, STATUS_NL[x.status] || x.status)),
        h('td', { class: 'st-actions' },
          btn('Bewerken', () => { D.ev = { id: x.evaluation_id, class_id: x.class_id, title: x.title || '', date: x.date || '', start_time: x.start_time || '', duration: x.duration_minutes == null ? '' : String(x.duration_minutes), status: x.status || 'upcoming', internal: x.internal_planned_on || '', ann_date: x.announcement_date || '', ann_time: x.announcement_time || '', errors: [] }; rerender(); }),
          x.status !== 'cancelled' ? btn('Annuleren', () => apply((c) => { c.evaluations.find((y) => y.evaluation_id === x.evaluation_id).status = 'cancelled'; }, { errors: [] })) : null,
          btn('Verwijderen', () => { if (confirmDlg(`Evaluatie "${x.title}" verwijderen?`)) apply((c) => { c.evaluations = c.evaluations.filter((y) => y.evaluation_id !== x.evaluation_id); }, { errors: [] }); }, 'btn-danger')))))))
      : h('div', { class: 'empty' }, 'Nog geen evaluaties.');

    const rules = h('details', { class: 'method-note' },
      h('summary', null, 'Meer uitleg'),
      h('p', null, 'Met een starttijd telt alles ervoor mee; zonder starttijd is de dag ervoor de laatste dag. De aankondiging is een gelegenheid voor de klas, geen bewijs dat elke leerling het hoorde.'));

    return h('div', null, list, form, rules, validationNotes('evaluations'));
  }

  /* =====================================================================
     Tab: Analysevoorkeuren
     ===================================================================== */
  function tabPreferences() {
    const p = cfg().preferences || {};
    const lim = limits();
    const rows = PREFS.map((def) => {
      const l = lim[def.key] || FALLBACK_LIMITS[def.key];
      const err = D.prefErr[def.key];
      return h('label', { class: 'field st-pref' },
        h('span', null, def.label),
        h('input', {
          type: 'number', value: p[def.key], min: l.min, max: l.max, step: 1, inputmode: 'numeric',
          onChange: (e) => {
            const n = Number(e.target.value);
            if (e.target.value === '' || !Number.isInteger(n) || n < l.min || n > l.max) { D.prefErr[def.key] = `Kies een geheel getal van ${l.min} tot en met ${l.max}.`; rerender(); return; }
            delete D.prefErr[def.key];
            DD.app.updateConfig((c) => { c.preferences[def.key] = n; });
          }
        }),
        h('span', { class: 'hint' }, `${def.desc} (${l.min}–${l.max})`),
        err ? h('span', { class: 'field-error', role: 'alert' }, err) : null);
    });
    const check = (key, label, desc) => h('div', { class: 'st-pref' },
      h('label', { class: 'st-check' }, h('input', { type: 'checkbox', checked: !!p[key], onChange: (e) => DD.app.updateConfig((c) => { c.preferences[key] = e.target.checked; }) }), ' ', h('strong', null, label)),
      h('p', { class: 'muted st-checkdesc' }, desc));
    return h('div', null,
      h('div', { class: 'card' }, h('h3', null, 'Analysevoorkeuren'), h('div', { class: 'form-grid' }, rows)),
      h('div', { class: 'card' }, h('h3', null, 'Geschatte activiteitsspanne'),
        check('activity_span_enabled', 'Activiteitsspanne tonen', 'Een schatting, geen gemeten studietijd of score.'),
        check('include_activity_span_on_pdf', 'Spanne op leerlingkaart', 'Met voorbehoud, verdeeld per lescontext.')),
      h('details', { class: 'method-note' }, h('summary', null, 'Meer uitleg'),
        h('p', null, 'Praktische standaardwaarden, geen gevalideerde grenzen. Clusters zijn geen gemeten studietijd; een richtgetal is nooit een cijfer.')));
  }

  /* =====================================================================
     Tab: Gegevens en privacy
     ===================================================================== */
  function tabPrivacy() {
    const s = DD.state;
    const fileInput = h('input', {
      type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'st-import-file', tabindex: '-1',
      onChange: async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const text = await f.text();
          DD.app.importSettings(text);
        } catch (err) {
          DD.app.toast('Dit bestand is geen geldig instellingenbestand (JSON).', 'error');
        }
        e.target.value = '';
      }
    });
    return h('div', null,
      h('div', { class: 'card' }, h('h3', null, 'Instellingen bewaren'),
        h('label', { class: 'st-check' }, h('input', { type: 'checkbox', checked: !!s.persistConfig, onChange: (e) => DD.app.setPersistConfig(e.target.checked) }), ' ', h('strong', null, 'Instellingen bewaren in deze browser')),
        h('p', { class: 'muted' }, 'Zonder leerlinggegevens; de koppeling wordt nooit bewaard.')),
      h('div', { class: 'card' }, h('h3', null, 'Export en import'),
        h('div', { class: 'toolbar' },
          btn('Exporteren', () => DD.app.exportSettings(), 'btn-primary'),
          btn('Importeren', () => fileInput.click()),
          fileInput,
          btn('Terugzetten', () => { if (confirmDlg('Alle instellingen terugzetten naar de standaardwaarden?')) DD.app.resetSettings(); }, 'btn-danger')),
        h('p', { class: 'muted' }, 'Bevat geen leerlinggegevens, wel klas- en evaluatienamen.')),
      h('div', { class: 'card' }, h('h3', null, 'Leerlinggegevens'),
        h('p', null, s.dataset ? `Geladen uit "${s.dataset.sourceName || 'onbekende bron'}".` : 'Geen leerlinggegevens geladen.'),
        h('div', { class: 'toolbar' },
          btn('Wissen', () => { if (confirmDlg('Alle leerlinggegevens uit het geheugen verwijderen? Instellingen blijven.')) DD.app.clearStudentData(); }, 'btn-danger', { disabled: !s.dataset }))),
      h('p', { class: 'hint' }, 'Gegevens blijven in deze browsertab en worden nergens verzonden of bewaard.'));
  }

  /* =====================================================================
     Tab: Leerlingkaart
     ===================================================================== */
  function tabReport() {
    const p = cfg().preferences || {};
    const ui = DD.state.ui;
    return h('div', null,
      h('div', { class: 'card' }, h('h3', null, 'Leerlingkaart'),
        h('div', { class: 'st-pref' },
          h('label', { class: 'st-check' }, h('input', { type: 'checkbox', checked: !!p.include_activity_span_on_pdf, onChange: (e) => DD.app.updateConfig((c) => { c.preferences.include_activity_span_on_pdf = e.target.checked; }) }), ' ', h('strong', null, 'Activiteitsspanne opnemen'))),
        h('div', { class: 'st-pref' },
          h('label', { class: 'st-check' }, h('input', { type: 'checkbox', checked: ui.reportShowName === true, onChange: (e) => DD.app.setState({ reportShowName: e.target.checked }) }), ' ', h('strong', null, 'Naam tonen')),
          h('p', { class: 'muted st-checkdesc' }, 'Standaard een pseudoniem; alleen voor deze sessie.'))),
      h('p', { class: 'caveat' }, 'Activiteitsspanne is geen studietijd; buiten lesuren betekent niet automatisch thuis.'),
      h('p', null, btn('Leerlingkaart PDF', () => DD.app.navigate('report'), null, { disabled: !DD.state.dataset })));
  }

  /* =====================================================================
     Tabs en view
     ===================================================================== */
  const BUILDERS = {
    classes: tabClasses, timetables: tabTimetables, calendar_exceptions: tabExceptions, evaluations: tabEvaluations,
    analysis_preferences: tabPreferences, data_and_privacy: tabPrivacy, student_report_export: tabReport
  };

  function tabBar(current) {
    const onKey = (e) => {
      const i = TABS.findIndex((t) => t.id === current);
      let n = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % TABS.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + TABS.length) % TABS.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = TABS.length - 1;
      if (n == null) return;
      e.preventDefault();
      DD.app.setState({ settingsTab: TABS[n].id });
      const el = document.getElementById('st-tab-' + TABS[n].id);
      if (el) el.focus();
    };
    return h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Onderdelen van de instellingen', onKeydown: onKey },
      TABS.map((t) => h('button', {
        type: 'button', class: 'tab', role: 'tab', id: 'st-tab-' + t.id, 'aria-selected': t.id === current ? 'true' : 'false',
        'aria-controls': 'st-panel', tabindex: t.id === current ? '0' : '-1',
        onClick: () => DD.app.setState({ settingsTab: t.id })
      }, t.label)));
  }

  DD.views = DD.views || {};
  DD.views.settings = {
    label_nl: 'Instellingen',
    render(container) {
      refreshGrid = null; refreshExcPreview = null;
      const root = h('div', { class: 'v-settings' }, h('h2', null, 'Instellingen'));
      container.appendChild(root);
      if (!DD.state.config || !DD.calendar) {
        root.appendChild(h('div', { class: 'caveat', role: 'alert' }, 'Instellingen niet geladen (kalender ontbreekt).'));
        return;
      }
      let current = DD.state.ui.settingsTab;
      if (!BUILDERS[current]) current = 'classes';
      root.appendChild(tabBar(current));
      root.appendChild(h('div', { class: 'st-panel', role: 'tabpanel', id: 'st-panel', 'aria-labelledby': 'st-tab-' + current, tabindex: '0' }, BUILDERS[current]()));
    }
  };
})(globalThis.DD = globalThis.DD || {});

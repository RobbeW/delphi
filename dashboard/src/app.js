/* App-shell: toestand, navigatie, periode, import en instellingen-opslag. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const STORAGE_KEY = 'dd.teacherConfig.v4';
  const OPT_IN_KEY = 'dd.persistConfig.v4';

  const NAV = [
    { id: 'import', label: 'Importeren' },
    { id: 'class', label: 'Klasoverzicht', needsData: true },
    { id: 'student', label: 'Leerlingoverzicht', needsData: true },
    { id: 'evaluation', label: 'Evaluatievoorbereiding', needsData: true },
    { id: 'report', label: 'Leerlingkaart', needsData: true },
    { id: 'settings', label: 'Instellingen' }
  ];

  function safeStorage(fn, fallback) {
    try { return fn(globalThis.localStorage); } catch (_) { return fallback; }
  }

  function loadConfig() {
    const base = DD.calendar.defaultConfig();
    const optIn = safeStorage((s) => s && s.getItem(OPT_IN_KEY) === '1', false);
    if (!optIn) return { config: base, persist: false };
    const raw = safeStorage((s) => s.getItem(STORAGE_KEY), null);
    if (!raw) return { config: base, persist: true };
    try {
      return { config: DD.calendar.normaliseConfig(JSON.parse(raw)).config, persist: true };
    } catch (_) {
      return { config: base, persist: true };
    }
  }

  const initial = (DD.calendar && DD.calendar.defaultConfig) ? loadConfig() : { config: null, persist: false };

  DD.state = {
    dataset: null,
    planner: null,
    config: initial.config,
    engine: null,
    persistConfig: initial.persist,
    ui: {
      view: 'import', classId: null, studentId: null, evaluationId: null,
      windowMode: 'evaluation', settingsTab: 'classes'
    }
  };

  function saveConfig() {
    const s = DD.state;
    safeStorage((st) => {
      if (s.persistConfig) {
        st.setItem(OPT_IN_KEY, '1');
        // Config bevat geen leerlinggegevens (klassen, rooster, afwijkingen, toetsen).
        st.setItem(STORAGE_KEY, JSON.stringify(s.config));
      } else {
        st.removeItem(OPT_IN_KEY);
        st.removeItem(STORAGE_KEY);
      }
    });
  }

  function rebuildEngine() {
    const s = DD.state;
    if (!s.dataset || !DD.analytics) { s.engine = null; return; }
    DD.importer.applyClassMapping(s.dataset, s.config);
    s.engine = DD.analytics.createEngine(s.dataset, s.config);
    const classes = activeClasses();
    if (!s.ui.classId || !classes.some((c) => c.class_id === s.ui.classId)) s.ui.classId = classes[0] ? classes[0].class_id : null;
    const ids = s.ui.classId ? s.engine.studentIds(s.ui.classId) : [];
    if (!ids.includes(s.ui.studentId)) s.ui.studentId = ids[0] || null;
    const evs = classEvaluations(s.ui.classId);
    if (!evs.some((e) => e.evaluation_id === s.ui.evaluationId)) s.ui.evaluationId = defaultEvaluation(evs);
  }

  /** Toetsen van een klas, op datum. */
  function classEvaluations(classId) {
    return (DD.state.config.evaluations || []).filter((e) => e.class_id === classId)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  }
  /** Eerstvolgende toets vanaf vandaag, anders de laatste. */
  function defaultEvaluation(evs) {
    if (!evs.length) return null;
    const today = U.todayDate();
    return (evs.find((e) => e.date >= today) || evs[evs.length - 1]).evaluation_id;
  }

  function activeClasses() {
    return (DD.state.config.classes || []).filter((c) => c.active !== false && !c.archived);
  }

  /** De gekozen toets, of null bij de periode zonder toets. */
  function currentEvaluation() {
    const s = DD.state;
    if (s.ui.windowMode !== 'evaluation') return null;
    return (s.config.evaluations || []).find((e) => e.evaluation_id === s.ui.evaluationId && e.class_id === s.ui.classId) || null;
  }

  /** De periode: rond de gekozen toets, anders de laatste dagen in de gegevens. */
  function currentWindow() {
    const s = DD.state;
    const ev = currentEvaluation();
    if (ev) {
      const w = DD.calendar.evaluationWindow(ev).window;
      if (w) return w;
    }
    const days = DD.calendar.PARAMS.practice_window_days;
    const cov = s.engine ? s.engine.dataCoverage() : { firstDate: null, lastDate: null };
    const lastDate = cov.lastDate || U.todayDate();
    return DD.calendar.reportWindow({
      startDate: U.addDays(lastDate, -(days - 1)), endDate: lastDate,
      label_nl: `Laatste ${days} dagen tot de laatste inzending in de gegevens`
    });
  }

  /* ---------- Rendering ---------- */
  function renderNav() {
    const nav = document.getElementById('nav');
    if (!nav) return;
    nav.textContent = '';
    for (const item of NAV) {
      const disabled = item.needsData && !DD.state.dataset;
      nav.appendChild(U.h('li', null, U.h('button', {
        type: 'button', 'aria-current': DD.state.ui.view === item.id ? 'page' : null, disabled,
        title: disabled ? 'Importeer eerst een export' : null,
        onClick: () => navigate(item.id)
      }, item.label)));
    }
  }

  function renderContextBar() {
    const bar = document.getElementById('context-bar');
    if (!bar) return;
    bar.textContent = '';
    const s = DD.state;
    if (!s.dataset || !['class', 'student', 'evaluation', 'report'].includes(s.ui.view)) return;
    const classes = activeClasses();
    const classSel = U.h('select', { 'aria-label': 'Klas', onChange: (e) => setState({ classId: e.target.value, studentId: null, evaluationId: null }) },
      classes.length ? classes.map((c) => U.h('option', { value: c.class_id, selected: c.class_id === s.ui.classId }, c.display_name || c.class_code))
        : U.h('option', { value: '' }, 'Nog geen klassen ingesteld'));
    const evs = classEvaluations(s.ui.classId);
    const current = currentEvaluation();
    const RECENT = '__recent';
    const periodSel = U.h('select', { 'aria-label': 'Periode', onChange: (e) => setState(e.target.value === RECENT
      ? { windowMode: 'recent' } : { windowMode: 'evaluation', evaluationId: e.target.value }) },
      evs.map((e) => U.h('option', { value: e.evaluation_id, selected: !!current && e.evaluation_id === current.evaluation_id }, `${e.title} (${U.fmtDate(e.date)})`)),
      U.h('option', { value: RECENT, selected: !current }, `Laatste ${DD.calendar.PARAMS.practice_window_days} dagen`));
    bar.append(U.h('label', null, 'Klas ', classSel), U.h('label', null, 'Toets ', periodSel));
    const w = currentWindow();
    bar.append(U.h('span', { class: 'muted' }, `${U.fmtDate(w.startDate)} – ${U.fmtDate(w.endDate)}`));
  }

  function render() {
    renderNav();
    renderContextBar();
    const main = document.getElementById('main');
    if (!main) return;
    main.textContent = '';
    const view = DD.views && DD.views[DD.state.ui.view];
    if (!view) { main.appendChild(U.h('p', { class: 'empty' }, 'Dit onderdeel is niet beschikbaar.')); return; }
    try {
      view.render(main, { state: DD.state, app: DD.app, util: U });
    } catch (err) {
      console.error(err);
      main.appendChild(U.h('div', { class: 'caveat', role: 'alert' }, 'Er ging iets mis bij het tonen van dit onderdeel: ', String(err && err.message || err)));
    }
  }

  /* ---------- Publieke API ---------- */
  function setState(patch) {
    Object.assign(DD.state.ui, patch || {});
    if (patch && 'classId' in patch && DD.state.engine) rebuildEngine();
    render();
  }
  function navigate(viewId, uiPatch) {
    Object.assign(DD.state.ui, uiPatch || {}, { view: viewId });
    render();
    const main = document.getElementById('main');
    if (main) main.focus({ preventScroll: false });
  }
  function updateConfig(fn) {
    const next = U.clone(DD.state.config);
    fn(next);
    const errors = DD.calendar.validateConfig(next).filter((x) => x.level === 'error');
    if (errors.length) { toast(errors[0].message_nl, 'error'); return { ok: false, errors }; }
    DD.state.config = next;
    rebuildEngine();
    saveConfig();
    render();
    return { ok: true, errors: [] };
  }
  function setPersistConfig(on) {
    DD.state.persistConfig = !!on;
    saveConfig();
    render();
  }
  function setDataset(dataset) {
    DD.state.dataset = dataset;
    rebuildEngine();
    render();
  }
  async function importFile(file, onProgress) {
    const buf = await file.arrayBuffer();
    if (!(/\.zip$/i.test(file.name) || isZip(buf))) throw new Error('Kies een ZIP-export met info.csv.');
    const archive = await DD.zip.open(buf);
    const dataset = await DD.importer.fromArchive(archive, { sourceName: file.name, onProgress });
    dataset.sourceName = file.name;
    return dataset;
  }
  function isZip(buf) {
    const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    return b[0] === 0x50 && b[1] === 0x4b;
  }
  function clearStudentData() {
    DD.state.dataset = null;
    DD.state.planner = null;
    DD.state.engine = null;
    Object.assign(DD.state.ui, { studentId: null, view: 'import' });
    render();
    toast('Alle geïmporteerde leerlinggegevens zijn uit het geheugen verwijderd.');
  }
  function resetSettings() {
    DD.state.config = DD.calendar.defaultConfig();
    rebuildEngine();
    saveConfig();
    render();
    toast('Instellingen teruggezet naar de standaardwaarden.');
  }
  /* ---------- Planner-export (.xlsx) → voorstel voor lesrooster, toetsen en vrije dagen ---------- */
  const isXlsx = (f) => /\.xlsx$/i.test(f.name);
  async function importPlanner(file) {
    const archive = await DD.zip.open(await file.arrayBuffer());
    const wb = await DD.xlsx.read(archive);
    const codes = new Set();
    if (DD.state.dataset) Object.keys(DD.state.dataset.detectedLabels || {}).forEach((l) => codes.add(l));
    DD.state.config.classes.forEach((c) => { if (c.class_code) codes.add(c.class_code); });
    const proposal = DD.planner.fromSheets(wb.sheets, { classCodes: [...codes] });
    if (!proposal.classes.length) {
      throw new Error(codes.size
        ? 'Geen lessen gevonden voor de klassen in deze export.'
        : 'Geen lessen herkend. Importeer eerst de Dodona-export, zodat de klassen gekend zijn.');
    }
    DD.state.planner = { proposal, selection: DD.planner.defaultSelection(proposal), fileName: file.name };
    render();
    return proposal;
  }
  /** Dodona-ZIP en Planner-xlsx samen: eerst de ZIP (klassen), dan de Planner. */
  async function importFiles(files) {
    const list = [...files];
    const zip = list.find((f) => !isXlsx(f));
    const xlsx = list.find(isXlsx);
    if (!zip && !xlsx) throw new Error('Kies een Dodona-ZIP en/of een Planner-export (.xlsx).');
    if (zip) setDataset(await importFile(zip));
    if (xlsx) await importPlanner(xlsx);
  }
  function applyPlanner() {
    const p = DD.state.planner;
    if (!p) return;
    let res = null;
    const out = updateConfig((c) => { res = DD.planner.applyToConfig(c, p.proposal, p.selection); });
    if (!out.ok) return;
    DD.state.planner = null;
    render();
    const parts = [];
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    if (res.slots) parts.push(n(res.slots, 'lesmoment', 'lesmomenten'));
    if (res.evaluations) parts.push(n(res.evaluations, 'toets', 'toetsen'));
    if (res.holidays) parts.push(n(res.holidays, 'vrije dag', 'vrije dagen'));
    toast(parts.length ? `Overgenomen: ${parts.join(', ')}.` + (res.skipped ? ` ${res.skipped} al aanwezig.` : '') : 'Niets nieuws om over te nemen.');
  }
  function dismissPlanner() { DD.state.planner = null; render(); }

  /** Klaslabels uit de import die nog geen klas zijn: [{label, count, likelyClass}]. */
  function classSuggestions() {
    const ds = DD.state.dataset;
    if (!ds) return [];
    const known = new Set();
    for (const c of DD.state.config.classes) {
      known.add(String(c.class_code || '').trim().toLowerCase());
      known.add(String(c.class_id || '').trim().toLowerCase());
    }
    return Object.entries(ds.detectedLabels || {})
      .filter(([label]) => label.trim() && !known.has(label.trim().toLowerCase()))
      .map(([label, count]) => ({ label, count, likelyClass: /^\d/.test(label.trim()) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'nl', { numeric: true }));
  }
  /** Maakt in één keer een klas per label (code = label, zodat leerlingen meteen gekoppeld worden). */
  function createClassesFromLabels(labels) {
    const list = (labels || []).map((l) => String(l).trim()).filter(Boolean);
    if (!list.length) return;
    const res = updateConfig((c) => {
      const ids = new Set(c.classes.map((x) => x.class_id));
      for (const label of list) {
        const base = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'klas';
        let id = base, n = 2;
        while (ids.has(id)) id = `${base}-${n++}`;
        ids.add(id);
        c.classes.push({ class_id: id, display_name: label.toUpperCase(), class_code: label, school_year: '', active: true, archived: false });
      }
    });
    if (res.ok) toast(list.length === 1 ? `Klas ${list[0].toUpperCase()} aangemaakt.` : `${list.length} klassen aangemaakt.`);
  }

  function toast(message, level = 'info') {
    const box = typeof document !== 'undefined' && document.getElementById('toasts');
    if (!box) return;
    const t = U.h('div', { class: `toast ${level}` }, message);
    box.appendChild(t);
    setTimeout(() => t.remove(), level === 'error' ? 8000 : 4500);
  }

  DD.views = DD.views || {};
  DD.app = {
    NAV, setState, navigate, updateConfig, setDataset, importFile, currentWindow, currentEvaluation, classEvaluations, activeClasses,
    clearStudentData, resetSettings, setPersistConfig, toast, render, rebuildEngine,
    classSuggestions, createClassesFromLabels, importFiles, importPlanner, applyPlanner, dismissPlanner
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
    else render();
    // Gegevens verdwijnen bij sluiten; waarschuw alleen als er leerlinggegevens geladen zijn.
    globalThis.addEventListener('beforeunload', (e) => { if (DD.state.dataset) { e.preventDefault(); e.returnValue = ''; } });
  }
})(globalThis.DD = globalThis.DD || {});

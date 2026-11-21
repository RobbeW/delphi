/* App-shell: toestand, navigatie, rapportvenster, import en instellingen-opslag (CONTRACTS.md §8). */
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
    { id: 'report', label: 'Leerlingkaart PDF', needsData: true },
    { id: 'method', label: 'Meetmethode' },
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
      windowMode: 'practice', customStart: '', customEnd: '', settingsTab: 'classes', filters: {},
      reportShowName: false, reportIncludeSpan: null, reportLens: { inside: true, outside: true }
    }
  };

  function saveConfig() {
    const s = DD.state;
    safeStorage((st) => {
      if (s.persistConfig) {
        st.setItem(OPT_IN_KEY, '1');
        // Config bevat per contract geen leerlinggegevens (klassen, rooster, afwijkingen, evaluaties, voorkeuren).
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
    const evs = s.config.evaluations.filter((e) => e.class_id === s.ui.classId && e.status !== 'cancelled');
    if (!evs.some((e) => e.evaluation_id === s.ui.evaluationId)) s.ui.evaluationId = evs[0] ? evs[0].evaluation_id : null;
  }

  function activeClasses() {
    return (DD.state.config.classes || []).filter((c) => c.active !== false && !c.archived);
  }

  /** Het gekozen rapportvenster (praktijkvenster, evaluatie of eigen datums). */
  function currentWindow() {
    const s = DD.state;
    const p = s.config.preferences;
    const cov = s.engine ? s.engine.dataCoverage() : { firstDate: null, lastDate: null };
    const lastDate = cov.lastDate || U.todayDate();
    if (s.ui.windowMode === 'evaluation') {
      const ev = s.config.evaluations.find((e) => e.evaluation_id === s.ui.evaluationId);
      if (ev) {
        const w = DD.calendar.evaluationWindow(ev, p);
        return w.report || w.lookback;
      }
    }
    if (s.ui.windowMode === 'custom' && s.ui.customStart && s.ui.customEnd && s.ui.customStart <= s.ui.customEnd) {
      return DD.calendar.reportWindow({ startDate: s.ui.customStart, endDate: s.ui.customEnd, label_nl: 'Eigen periode' });
    }
    return DD.calendar.reportWindow({
      startDate: U.addDays(lastDate, -(p.practice_window_days - 1)), endDate: lastDate,
      label_nl: `Laatste ${p.practice_window_days} dagen tot de laatste inzending in de gegevens`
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
    if (DD.motion) DD.motion.slideIndicator(nav, 'button[aria-current="page"]');
  }

  function viewSignature() {
    const s = DD.state, u = s.ui;
    return [u.view, u.classId, u.studentId, u.windowMode, u.evaluationId, u.customStart, u.customEnd,
      u.view === 'settings' ? u.settingsTab : '', s.dataset ? s.dataset.importedAt : 0].join('|');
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
    const evs = s.config.evaluations.filter((e) => e.class_id === s.ui.classId && e.status !== 'cancelled');
    const modeSel = U.h('select', { 'aria-label': 'Rapportperiode', onChange: (e) => setState({ windowMode: e.target.value }) },
      U.h('option', { value: 'practice', selected: s.ui.windowMode === 'practice' }, `Laatste ${s.config.preferences.practice_window_days} dagen`),
      U.h('option', { value: 'evaluation', selected: s.ui.windowMode === 'evaluation', disabled: !evs.length }, 'Rond een evaluatie'),
      U.h('option', { value: 'custom', selected: s.ui.windowMode === 'custom' }, 'Eigen periode'));
    bar.append(U.h('label', null, 'Klas ', classSel), U.h('label', null, 'Periode ', modeSel));
    if (s.ui.windowMode === 'evaluation' && evs.length) {
      bar.append(U.h('label', null, 'Evaluatie ', U.h('select', { onChange: (e) => setState({ evaluationId: e.target.value }) },
        evs.map((e) => U.h('option', { value: e.evaluation_id, selected: e.evaluation_id === s.ui.evaluationId }, `${e.title} (${U.fmtDate(e.date)})`)))));
    }
    if (s.ui.windowMode === 'custom') {
      bar.append(
        U.h('label', null, 'Van ', U.h('input', { type: 'date', value: s.ui.customStart, onChange: (e) => setState({ customStart: e.target.value }) })),
        U.h('label', null, 'Tot en met ', U.h('input', { type: 'date', value: s.ui.customEnd, onChange: (e) => setState({ customEnd: e.target.value }) })));
    }
    const w = currentWindow();
    bar.append(U.h('span', { class: 'muted' }, `${U.fmtDate(w.startDate)} – ${U.fmtDate(w.endDate)}`));
    if (w.provisional) bar.append(U.h('span', { class: 'badge badge-warn' }, 'Tijdstip aankondiging onbekend'));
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
      if (DD.motion) DD.motion.revealView(main, viewSignature());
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
    const splash = DD.motion && typeof document !== 'undefined' ? DD.motion.splash : null;
    if (splash) splash.open();
    try {
      const buf = await file.arrayBuffer();
      if (!(/\.zip$/i.test(file.name) || isZip(buf))) {
        throw new Error('Kies een ZIP-export met info.csv. Een los CSV-bestand importeer je via "CSV met kolomkoppeling".');
      }
      const archive = await DD.zip.open(buf);
      const dataset = await DD.importer.fromArchive(archive, {
        sourceName: file.name,
        onProgress: (p) => { if (splash) splash.update(p); if (onProgress) onProgress(p); }
      });
      dataset.sourceName = file.name;
      if (splash) await splash.finish();
      return dataset;
    } catch (err) {
      if (splash) splash.close();
      throw err;
    }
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
  function exportSettings() {
    const json = JSON.stringify(DD.state.config, null, 2);
    U.download(`dashboard-instellingen_${U.todayDate()}.json`, json, 'application/json');
  }
  function importSettings(text) {
    const { config, warnings } = DD.calendar.normaliseConfig(JSON.parse(text));
    DD.state.config = config;
    rebuildEngine();
    saveConfig();
    render();
    toast(warnings.length ? `Instellingen geladen met ${warnings.length} opmerking(en): ${warnings[0]}` : 'Instellingen geladen.', warnings.length ? 'warn' : 'info');
    return warnings;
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
    NAV, setState, navigate, updateConfig, setDataset, importFile, currentWindow, activeClasses,
    clearStudentData, resetSettings, exportSettings, importSettings, setPersistConfig, toast, render, rebuildEngine,
    classSuggestions, createClassesFromLabels, importFiles, importPlanner, applyPlanner, dismissPlanner
  };

  if (typeof document !== 'undefined') {
    const start = () => {
      const logo = document.getElementById('app-logo');
      if (logo && DD.motion) logo.replaceChildren(DD.motion.brandMark(40));
      render();
      if (DD.motion) DD.motion.launchIntro();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
    // Gegevens verdwijnen bij sluiten; waarschuw alleen als er leerlinggegevens geladen zijn.
    globalThis.addEventListener('beforeunload', (e) => { if (DD.state.dataset) { e.preventDefault(); e.returnValue = ''; } });
  }
})(globalThis.DD = globalThis.DD || {});

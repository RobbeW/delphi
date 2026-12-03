/* App-shell: toestand, navigatie, import (ZIP + Planner), controletabel-acties en opslag van de klassen en toetsen. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const STORAGE_KEY = 'dd.teacherConfig.v5';
  const OPT_IN_KEY = 'dd.persistConfig.v5';

  const NAV = [
    { id: 'start', label: 'Start' },
    { id: 'class', label: 'Klas', needsData: true },
    { id: 'student', label: 'Leerling', needsData: true }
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
    try { return { config: DD.calendar.normaliseConfig(JSON.parse(raw)).config, persist: true }; } catch (_) { return { config: base, persist: true }; }
  }

  const initial = loadConfig();
  DD.state = {
    dataset: null,
    pendingPlanner: null,   // Planner-bladen die wachten op de ZIP (klascodes komen uit de export)
    config: initial.config,
    engine: null,
    persistConfig: initial.persist,
    ui: { view: 'start', classId: null, studentId: null, evaluationId: null, recent: false, flaggedFirst: false }
  };

  function saveConfig() {
    const s = DD.state;
    safeStorage((st) => {
      if (s.persistConfig) {
        st.setItem(OPT_IN_KEY, '1');
        // Bevat geen leerlinggegevens: klassen, lesmomenten, vrije dagen en toetsen.
        st.setItem(STORAGE_KEY, JSON.stringify(s.config));
      } else {
        st.removeItem(OPT_IN_KEY);
        st.removeItem(STORAGE_KEY);
      }
    });
  }

  /* ---------- Afgeleide toestand ---------- */
  function rebuildEngine() {
    const s = DD.state;
    if (!s.dataset) { s.engine = null; return; }
    DD.importer.applyClassMapping(s.dataset, s.config);
    s.engine = DD.analytics.createEngine(s.dataset, s.config);
    const classes = activeClasses();
    if (!classes.some((c) => c.class_id === s.ui.classId)) s.ui.classId = classes[0] ? classes[0].class_id : null;
    const ids = s.ui.classId ? s.engine.studentIds(s.ui.classId) : [];
    if (!ids.includes(s.ui.studentId)) s.ui.studentId = ids[0] || null;
    const evs = classEvaluations(s.ui.classId);
    if (!evs.some((e) => e.evaluation_id === s.ui.evaluationId)) s.ui.evaluationId = defaultEvaluation(evs);
  }

  /** Klassen met minstens één leerling in de export. */
  function activeClasses() {
    const s = DD.state;
    const all = s.config.classes || [];
    return s.engine ? all.filter((c) => s.engine.studentIds(c.class_id).length) : all;
  }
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
  function currentEvaluation() {
    const s = DD.state;
    if (s.ui.recent) return null;
    return classEvaluations(s.ui.classId).find((e) => e.evaluation_id === s.ui.evaluationId) || null;
  }
  function currentPeriod() {
    return DD.state.engine ? DD.state.engine.period(currentEvaluation()) : null;
  }

  /* ---------- Rendering ---------- */
  function renderNav() {
    const nav = document.getElementById('nav');
    if (!nav) return;
    nav.textContent = '';
    for (const item of NAV) {
      const disabled = item.needsData && !DD.state.engine;
      nav.appendChild(U.h('li', null, U.h('button', {
        type: 'button', 'aria-current': DD.state.ui.view === item.id ? 'page' : null, disabled,
        title: disabled ? 'Zet eerst een export neer op Start' : null,
        onClick: () => navigate(item.id)
      }, item.label)));
    }
    if (DD.motion) DD.motion.slideIndicator(nav, 'button[aria-current="page"]');
  }

  function renderContextBar() {
    const bar = document.getElementById('context-bar');
    if (!bar) return;
    bar.textContent = '';
    const s = DD.state;
    if (!s.engine || s.ui.view === 'start') return;
    const classes = activeClasses();
    const classSel = U.h('select', { onChange: (e) => setState({ classId: e.target.value, studentId: null, evaluationId: null, recent: false }) },
      classes.length ? classes.map((c) => U.h('option', { value: c.class_id, selected: c.class_id === s.ui.classId }, c.display_name || c.class_code))
        : U.h('option', { value: '' }, 'Geen klassen'));
    const evs = classEvaluations(s.ui.classId);
    const current = currentEvaluation();
    const RECENT = '__recent';
    const periodSel = U.h('select', { onChange: (e) => setState(e.target.value === RECENT ? { recent: true } : { recent: false, evaluationId: e.target.value }) },
      evs.map((e) => U.h('option', { value: e.evaluation_id, selected: !!current && e.evaluation_id === current.evaluation_id }, `${e.title} (${U.fmtDate(e.date)})`)),
      U.h('option', { value: RECENT, selected: !current }, `Geen toets: laatste ${DD.calendar.PARAMS.practice_window_days} dagen`));
    const p = currentPeriod();
    bar.append(U.h('label', null, 'Klas ', classSel), U.h('label', null, 'Toets ', periodSel),
      U.h('span', { class: 'muted' }, `${U.fmtDate(p.startDate)} – ${U.fmtDate(p.endDate)}`));
  }

  function render() {
    if (typeof document === 'undefined') return;   // Node (tests): geen DOM
    renderNav();
    renderContextBar();
    const main = document.getElementById('main');
    if (!main) return;
    main.textContent = '';
    const view = DD.views && DD.views[DD.state.ui.view];
    if (!view) return;
    try {
      view.render(main, { state: DD.state, app: DD.app, util: U });
      if (DD.motion) DD.motion.revealView(main, viewSignature());
    } catch (err) {
      console.error(err);
      main.appendChild(U.h('div', { class: 'caveat', role: 'alert' }, 'Er ging iets mis bij het tonen van dit scherm: ', String(err && err.message || err)));
    }
  }

  /** Verandert alleen bij een echte inhoudswissel; dan speelt de onthulling opnieuw. */
  function viewSignature() {
    const s = DD.state, u = s.ui;
    return [u.view, u.classId, u.view === 'student' ? u.studentId : '', u.recent ? 'recent' : u.evaluationId,
      s.dataset ? s.dataset.importedAt : 0, s.config.slots.length, s.config.evaluations.length].join('|');
  }

  function setState(patch) {
    Object.assign(DD.state.ui, patch || {});
    if (patch && 'classId' in patch) rebuildEngine();
    render();
  }
  function navigate(viewId, uiPatch) {
    Object.assign(DD.state.ui, uiPatch || {}, { view: viewId });
    render();
    const main = document.getElementById('main');
    if (main) main.focus({ preventScroll: true });
    if (typeof globalThis.scrollTo === 'function') globalThis.scrollTo(0, 0);
  }
  function updateConfig(fn) {
    const next = U.clone(DD.state.config);
    const out = fn(next);
    const errors = DD.calendar.validateConfig(next).filter((x) => x.level === 'error');
    if (errors.length) { toast(errors[0].message_nl, 'error'); return { ok: false, errors }; }
    DD.state.config = next;
    rebuildEngine();
    saveConfig();
    render();
    return { ok: true, result: out };
  }

  /* ---------- Import ---------- */
  const isXlsx = (f) => /\.xlsx$/i.test(f.name);
  function isZip(buf) {
    const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    return b[0] === 0x50 && b[1] === 0x4b;
  }

  async function readExport(file, onProgress) {
    const buf = await file.arrayBuffer();
    if (!(/\.zip$/i.test(file.name) || isZip(buf))) throw new Error('Kies een ZIP-export met info.csv.');
    const dataset = await DD.importer.fromArchive(await DD.zip.open(buf), { sourceName: file.name, onProgress });
    dataset.sourceName = file.name;
    return dataset;
  }

  async function readPlanner(file) {
    const wb = await DD.xlsx.read(await DD.zip.open(await file.arrayBuffer()));
    return { sheets: wb.sheets, fileName: file.name };
  }

  /** Maakt een klas per exportlabel dat op een klascode lijkt (begint met een cijfer, bv. 3NW2). */
  function addClassesFromLabels(config, dataset) {
    const known = new Set(config.classes.flatMap((c) => [String(c.class_code).toLowerCase(), String(c.class_id).toLowerCase()]));
    let added = 0;
    for (const label of Object.keys(dataset.detectedLabels || {}).sort()) {
      const l = label.trim();
      if (!/^\d/.test(l) || known.has(l.toLowerCase())) continue;
      let id = l.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'klas';
      while (config.classes.some((c) => c.class_id === id)) id += '-2';
      config.classes.push({ class_id: id, display_name: l.toUpperCase(), class_code: l, school_year: '', active: true, archived: false });
      known.add(l.toLowerCase());
      added++;
    }
    return added;
  }

  function applyPlanner(planner) {
    const codes = Object.keys(DD.state.dataset.detectedLabels || {});
    DD.state.config.classes.forEach((c) => codes.push(c.class_code));
    const proposal = DD.planner.fromSheets(planner.sheets, { classCodes: codes });
    if (!proposal.classes.length) throw new Error('Geen lessen of toetsen gevonden voor de klassen in deze export.');
    // Vrije dagen en toetsen zijn alleen bekend binnen de periode van de Planner-export.
    DD.state.plannerRange = { fileName: planner.fileName, firstDate: proposal.firstDate, lastDate: proposal.lastDate };
    const res = updateConfig((c) => DD.planner.applyToConfig(c, proposal, DD.planner.defaultSelection(proposal)));
    return res.ok ? res.result : null;
  }

  function plannerMessage(res) {
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    const parts = [];
    if (res.slots) parts.push(n(res.slots, 'lesmoment', 'lesmomenten'));
    if (res.evaluations) parts.push(n(res.evaluations, 'toets', 'toetsen'));
    if (res.holidays) parts.push(n(res.holidays, 'vrije dag', 'vrije dagen'));
    if (!parts.length) return 'Planner: alles was al aanwezig.';
    return `Planner: ${parts.join(', ')} overgenomen.`;
  }

  /** ZIP en/of Planner, in één keer of na elkaar. De ZIP gaat altijd eerst: hij bepaalt de klassen. */
  async function importFiles(files) {
    const list = [...files];
    const zip = list.find((f) => !isXlsx(f));
    const xlsx = list.find(isXlsx);
    if (!zip && !xlsx) throw new Error('Kies een ZIP-export en/of een Planner-export (.xlsx).');
    const splash = DD.motion ? DD.motion.splash : null;
    if (splash) splash.open(zip ? 'Export inlezen' : 'Planner inlezen');
    try {
      await importInto(zip, xlsx, splash);
    } catch (err) {
      if (splash) splash.close();
      throw err;
    }
  }

  async function importInto(zip, xlsx, splash) {
    const msgs = [];
    if (zip) {
      const dataset = await readExport(zip, splash ? splash.update : null);
      DD.state.dataset = dataset;
      const added = [];
      updateConfig((c) => { added.push(addClassesFromLabels(c, dataset)); });
      msgs.push(`${Object.keys(dataset.students).length} leerlingen ingelezen` + (added[0] ? `, ${added[0] === 1 ? '1 klas' : added[0] + ' klassen'} aangemaakt` : '') + '.');
    }
    if (xlsx && splash) splash.set(0.85, 'Lesrooster uit de Planner halen\u2026');
    const planner = xlsx ? await readPlanner(xlsx) : DD.state.pendingPlanner;
    if (planner && DD.state.dataset) {
      DD.state.pendingPlanner = null;
      const res = applyPlanner(planner);
      if (res) msgs.push(plannerMessage(res));
    } else if (planner) {
      DD.state.pendingPlanner = planner;
      msgs.push('Planner ingelezen. Zet nu de ZIP-export neer; dan wordt het lesrooster toegepast.');
    }
    rebuildEngine();
    if (splash) await splash.finish(DD.state.dataset ? `${Object.keys(DD.state.dataset.students).length} leerlingen ingelezen` : 'Planner ingelezen');
    render();
    if (msgs.length) toast(msgs.join(' '));
  }

  /* ---------- Controletabel ---------- */
  function setAnnouncement(evaluationId, date) {
    return updateConfig((c) => { c.evaluations.find((e) => e.evaluation_id === evaluationId).announcement_date = date || ''; });
  }
  function addEvaluation(classId, title, date) {
    return updateConfig((c) => { c.evaluations.push({ evaluation_id: U.uid('eval'), class_id: classId, title: title || 'Toets', date, announcement_date: '' }); });
  }
  function removeEvaluation(evaluationId) {
    return updateConfig((c) => { c.evaluations = c.evaluations.filter((e) => e.evaluation_id !== evaluationId); });
  }
  /** Leerling uitsluiten of terug meetellen (alleen in het geheugen, nooit bewaard). */
  function setExcluded(studentId, excluded) {
    const st = DD.state.dataset && DD.state.dataset.students[studentId];
    if (!st) return;
    st.excluded = !!excluded;
    rebuildEngine();
    render();
  }
  function setPersistConfig(on) {
    DD.state.persistConfig = !!on;
    saveConfig();
    render();
  }
  function clearStudentData() {
    Object.assign(DD.state, { dataset: null, engine: null, pendingPlanner: null, plannerRange: null });
    Object.assign(DD.state.ui, { studentId: null, view: 'start' });
    render();
    toast('Alle leerlinggegevens zijn uit het geheugen verwijderd.');
  }
  function resetSettings() {
    DD.state.config = DD.calendar.defaultConfig();
    if (DD.state.dataset) addClassesFromLabels(DD.state.config, DD.state.dataset);
    rebuildEngine();
    saveConfig();
    render();
    toast('Lesrooster en toetsen gewist.');
  }

  function toast(message, level = 'info') {
    const box = typeof document !== 'undefined' && document.getElementById('toasts');
    if (!box) return;
    const t = U.h('div', { class: `toast ${level}` }, message);
    box.appendChild(t);
    setTimeout(() => t.remove(), level === 'error' ? 8000 : 5000);
  }

  DD.views = DD.views || {};
  DD.app = {
    NAV, setState, navigate, updateConfig, render, rebuildEngine, toast,
    activeClasses, classEvaluations, currentEvaluation, currentPeriod,
    importFiles, setAnnouncement, addEvaluation, removeEvaluation, setExcluded,
    setPersistConfig, clearStudentData, resetSettings
  };

  if (typeof document !== 'undefined') {
    const start = () => {
      // De intro eerst, zodat de pagina erachter inert is voordat ze gevuld wordt. Het logo in de kop bouwt zich
      // alleen op als er geen intro speelt.
      const launched = DD.motion ? DD.motion.launchIntro() : false;
      const logo = document.getElementById('app-logo');
      if (logo && DD.motion) logo.replaceChildren(DD.motion.brandMark(36, !launched));
      render();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
    // Gegevens verdwijnen bij sluiten; waarschuw alleen als er leerlinggegevens geladen zijn.
    globalThis.addEventListener('beforeunload', (e) => { if (DD.state.dataset) { e.preventDefault(); e.returnValue = ''; } });
  }
})(globalThis.DD = globalThis.DD || {});

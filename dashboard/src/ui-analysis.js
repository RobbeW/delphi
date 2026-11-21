/* Klasoverzicht, leerlingoverzicht en evaluatievoorbereiding (CONTRACTS.md §5, §7, §8). */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;
  const CTX = ['inside', 'outside', 'unknown'];

  /* ---------- Lokale (niet-persistente) UI-toestand; wijzigingen gebeuren in-place in de DOM ---------- */
  const L = { exText: '', exCtx: 'all', srcStudent: null, srcEx: '', srcAttemptId: null };

  /* ---------- Hulpfuncties ---------- */
  const arr = (v) => (Array.isArray(v) ? v : []);
  const nfOne = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 1 });
  const fmtNum = (n) => (n == null || Number.isNaN(n) ? '—' : nfOne.format(n));
  const winText = (w) => (w ? `${U.fmtDate(w.startDate)} – ${U.fmtDate(w.endDate)}` : '');
  const ctxOf = (o) => ({ inside: (o && o.inside) || 0, outside: (o && o.outside) || 0, unknown: (o && o.unknown) || 0 });
  const small = (text) => h('p', { class: 'muted v-small' }, text);

  function safe(fn, label) {
    try { return fn(); } catch (err) {
      if (typeof console !== 'undefined') console.error(err);
      return h('div', { class: 'caveat', role: 'status' }, `${label || 'Dit blok'} kon niet getoond worden: ${String((err && err.message) || err)}`);
    }
  }

  function chart(name, args, label) {
    const fallback = h('p', { class: 'muted v-small' }, `Grafiek niet beschikbaar (${label || name}).`);
    try {
      const fn = DD.charts && DD.charts[name];
      if (typeof fn !== 'function') return fallback;
      const el = fn(args);
      return el ? h('div', { class: 'chart' }, el) : fallback;
    } catch (err) {
      if (typeof console !== 'undefined') console.error(err);
      return fallback;
    }
  }

  function note(summary, ...paras) {
    return h('details', { class: 'method-note' }, h('summary', null, summary || 'Berekening'),
      paras.map((p) => h('p', null, p)));
  }

  function stat(value, label, sub, method) {
    return h('div', { class: 'card stat' },
      h('div', { class: 'stat-value' }, value),
      h('div', { class: 'stat-label' }, label),
      sub ? h('div', { class: 'stat-note' }, sub) : null,
      method || null);
  }

  function legend() {
    return h('div', { class: 'legend' }, CTX.map((c) =>
      h('span', null, h('i', { style: `background:var(--ctx-${c})` }), U.contextLabel(c))));
  }

  function ctxBadge(c) {
    return h('span', { class: `badge badge-${c === 'inside' || c === 'outside' ? c : 'unknown'}` }, U.contextLabel(c));
  }

  function emptyState(text, btnLabel, onClick) {
    return h('div', { class: 'empty' }, h('p', null, text),
      btnLabel ? h('button', { type: 'button', class: 'btn btn-primary', onClick }, btnLabel) : null);
  }

  function exTitle(id) {
    const ex = DD.state.dataset && DD.state.dataset.exercises && DD.state.dataset.exercises[id];
    return (ex && ex.title) || id;
  }
  function studentName(id) {
    const st = DD.state.dataset && DD.state.dataset.students && DD.state.dataset.students[id];
    return (st && (st.name || st.username)) || id;
  }

  function dayFlags(config, classId, date) {
    let lesson = false, holiday = false;
    try {
      const li = DD.calendar.lessonIntervals(config, classId, date);
      lesson = !!(li.known && arr(li.intervals).length);
      holiday = arr(li.exceptions).some((e) => e.type === 'holiday');
    } catch (_) { /* rooster onbekend */ }
    const evs = arr(config.evaluations).filter((e) => e.class_id === classId && e.status !== 'cancelled');
    return {
      isLessonDay: lesson, isHoliday: holiday,
      isEvaluation: evs.some((e) => e.date === date),
      isAnnouncement: evs.some((e) => e.announcement_date === date)
    };
  }

  function dayFromClick(d) { return typeof d === 'string' ? d : d && d.date; }

  /** Context-gerichte basischecks; geeft null terug als alles beschikbaar is, anders een lege toestand. */
  function guard(container, needClass) {
    const st = DD.state;
    if (!st.engine || !st.dataset) {
      container.appendChild(emptyState('Importeer eerst een export.', 'Naar Importeren', () => DD.app.navigate('import')));
      return null;
    }
    const classes = DD.app.activeClasses();
    if (!classes.length || !st.ui.classId) {
      container.appendChild(emptyState('Nog geen klassen ingesteld.', 'Naar Instellingen', () => DD.app.navigate('settings', { settingsTab: 'classes' })));
      return null;
    }
    const ids = st.engine.studentIds(st.ui.classId);
    if (!ids.length && needClass) {
      container.appendChild(h('div', { class: 'empty' },
        h('p', null, 'Geen leerlingen gekoppeld aan deze klas.'),
        h('div', { class: 'toolbar' },
          h('button', { type: 'button', class: 'btn btn-primary', onClick: () => DD.app.navigate('import') }, 'Koppeling controleren'),
          h('button', { type: 'button', class: 'btn', onClick: () => DD.app.navigate('settings', { settingsTab: 'classes' }) }, 'Naar Instellingen'))));
      return null;
    }
    return { classId: st.ui.classId, ids, config: st.config, engine: st.engine };
  }

  /* ---------- Kalender-gegevens ---------- */
  function calendarDays(config, classId, window, dayMap, opts) {
    const today = U.todayDate();
    return U.dateRange(window.startDate, window.endDate).map((date) => {
      const row = (dayMap && dayMap.get(date)) || {};
      const f = dayFlags(config, classId, date);
      const bc = row.byContext ? ctxOf(row.byContext) : (row.attempts ? { inside: 0, outside: 0, unknown: row.attempts } : ctxOf(null));
      return {
        date, inside: bc.inside, outside: bc.outside, unknown: bc.unknown,
        newlyAccepted: row.newlyAccepted || 0,
        isLessonDay: row.isLessonDay != null ? row.isLessonDay || f.isLessonDay : f.isLessonDay,
        isHoliday: row.isHoliday != null ? row.isHoliday || f.isHoliday : f.isHoliday,
        isEvaluation: f.isEvaluation, isAnnouncement: f.isAnnouncement,
        ambiguousOrder: !!row.ambiguousOrder,
        isFuture: (opts && opts.future) ? !!row.isFuture : date > today
      };
    });
  }

  function calendarLegend() {
    return small('Achtergrond: geplande les of vakantie; markeringen: aankondiging en evaluatie.');
  }

  /* ---------- Overzicht van een lege/ontbrekende samenvatting ---------- */
  function exerciseStats(cs) {
    const map = new Map();
    const get = (id) => {
      if (!map.has(id)) map.set(id, { exercise_id: id, att: { inside: 0, outside: 0, unknown: 0 }, attempted: 0, accepted: 0 });
      return map.get(id);
    };
    for (const s of arr(cs.students)) {
      const sm = s.summary;
      if (!sm || !sm.attempted) continue;
      for (const c of CTX) for (const id of arr(sm.attempted[c])) get(id).att[c]++;
      for (const id of arr(sm.attempted.total)) get(id).attempted++;
      for (const id of arr(sm.newlyAccepted && sm.newlyAccepted.total)) get(id).accepted++;
    }
    return map;
  }

  /* =====================================================================
     KLASOVERZICHT
     ===================================================================== */
  function renderClass(container) {
    const root = h('div', { class: 'v-class' });
    container.appendChild(root);
    const g = guard(root, true);
    if (!g) return;
    const { classId, ids, config, engine } = g;
    const w = DD.app.currentWindow();
    const wt = winText(w);
    let cs;
    try { cs = engine.classSummary(classId, w); } catch (err) {
      console.error(err);
      root.appendChild(h('div', { class: 'caveat', role: 'alert' }, 'De klassamenvatting kon niet berekend worden: ', String(err.message || err)));
      return;
    }
    if (!cs) { root.appendChild(h('p', { class: 'empty' }, 'Geen klassamenvatting beschikbaar.')); return; }
    const cls = DD.app.activeClasses().find((c) => c.class_id === classId);

    root.appendChild(h('h2', null, 'Klasoverzicht', cls ? ` — ${cls.display_name || cls.class_code}` : ''));

    const total = cs.studentCount != null ? cs.studentCount : ids.length;
    const attemptsCtx = ctxOf(cs.attemptsByContext);
    const daysCtx = ctxOf(cs.practiceDaysByContext);
    const acceptedCtx = ctxOf(cs.newlyAcceptedByContext);
    const sumA = attemptsCtx.inside + attemptsCtx.outside + attemptsCtx.unknown;
    const sumD = daysCtx.inside + daysCtx.outside + daysCtx.unknown;
    const students = arr(cs.students);

    const countStudents = (key) => students.filter((s) => s.summary && arr(s.summary[key]).length > 0).length;

    /* Kaarten */
    const cards = h('div', { class: 'cards' },
      stat(cs.activeStudents != null ? String(cs.activeStudents) : '—', 'Actieve leerlingen',
        U.fmtFraction(cs.activeStudents || 0, total),
        note(null, 'Minstens één inzending in de periode.')),
      stat(fmtNum(cs.medianPracticeDays), 'Mediaan oefendagen',
        `per leerling, over ${total} leerlingen`,
        note(null, 'Oefendag = datum met minstens één inzending. Alle leerlingen tellen mee.')),
      stat(cs.studentsWithRevisit != null ? String(cs.studentsWithRevisit) : '—', 'Herbekeken oefeningen',
        `${U.fmtFraction(cs.studentsWithRevisit || 0, total)} leerlingen`,
        note(null, `Dezelfde oefening op minstens ${config.preferences.minimum_days_for_revisit} datums ingediend.`)),
      h('div', { class: 'card stat' },
        h('div', { class: 'stat-label' }, 'Inzendingen per context'),
        chart('contextBar', { ...attemptsCtx, label_nl: 'Inzendingen' }, 'contextBar'),
        h('div', { class: 'stat-note' }, `Totaal ${sumA}`),
        note(null, 'Ingedeeld volgens het lesrooster van de klas.')),
      h('div', { class: 'card stat' },
        h('div', { class: 'stat-label' }, 'Uniek geprobeerd / correct'),
        h('div', { class: 'v-pair' },
          h('div', null, h('div', { class: 'stat-value' }, fmtNum(cs.medianAttempted)), h('div', { class: 'stat-note' }, 'geprobeerd')),
          h('div', null, h('div', { class: 'stat-value' }, fmtNum(cs.medianNewlyAccepted)), h('div', { class: 'stat-note' }, 'voor het eerst correct'))),
        h('div', { class: 'stat-note' }, 'mediaan per leerling'),
        note(null, 'Twee medianen: unieke oefeningen geprobeerd en voor het eerst correct in de gegevens.')),
      h('div', { class: 'card stat' },
        h('div', { class: 'stat-label' }, 'Oefendagen per context'),
        chart('contextBar', { ...daysCtx, label_nl: 'Oefendagen (leerling-dagen)' }, 'contextBar'),
        h('div', { class: 'stat-note' }, `${sumD} leerling-dagen`),
        note(null, 'Een dag met inzendingen in beide contexten telt in beide.')),
      stat(String(cs.overlapExercises != null ? cs.overlapExercises : '—'), 'Oefeningen in beide contexten',
        'leerling-oefening-paren',
        note(null, 'Zowel tijdens als buiten geplande lessen ingediend; niet optellen.'))
    );
    root.appendChild(cards);

    /* Kalender + dagpaneel */
    const dayMap = new Map(arr(cs.days).map((d) => [d.date, d]));
    const panelHost = h('div', { class: 'v-day-panel', 'aria-live': 'polite' });
    const calDays = calendarDays(config, classId, w, dayMap);
    root.appendChild(h('div', { class: 'card' },
      h('h3', null, 'Kalender'),
      chart('calendar', {
        days: calDays,
        onDayClick: (d) => { const date = dayFromClick(d); if (date) showDayPanel(panelHost, g, date); }
      }, 'calendar'),
      small('Klik op een dag voor de inzendingen.'),
      panelHost,
      note(null, 'Eén cel is één lokale datum (Europe/Brussels), kleur per lescontext. Lessen, vakanties en evaluaties komen uit de instellingen.')));

    /* Weekgrafiek */
    const weekAgg = new Map();
    for (const d of calDays) {
      const wk = U.isoWeek(d.date);
      if (!weekAgg.has(wk)) weekAgg.set(wk, { label: wk, inside: 0, outside: 0, unknown: 0, secondary: 0 });
      const a = weekAgg.get(wk);
      a.inside += d.inside; a.outside += d.outside; a.unknown += d.unknown;
    }
    for (const wk of arr(cs.weeks)) if (weekAgg.has(wk.week)) weekAgg.get(wk.week).secondary = wk.activeStudents || 0;
    const sw = chart('stackedWeeks', { weeks: Array.from(weekAgg.values()), unitLabel_nl: 'Inzendingen (cijfer: actieve leerlingen)' }, 'stackedWeeks');
    const dist = chart('distribution', { values: arr(cs.practiceDayDistribution), unitLabel_nl: 'oefendagen per leerling' }, 'distribution');

    root.appendChild(h('div', { class: 'grid-2' },
      h('div', { class: 'card' }, h('h3', null, 'Inzendingen per week'), sw,
        note(null, 'Per ISO-week, per lescontext. Deelweken tonen enkel dagen in de periode.')),
      h('div', { class: 'card' }, h('h3', null, 'Verdeling oefendagen'), dist,
        note(null, 'Eén stip per leerling, zonder namen of rangschikking.'))));

    /* Eerste correcte inzending per context + herhalingspatronen */
    const nAcc = acceptedCtx.inside + acceptedCtx.outside + acceptedCtx.unknown;
    const cntRev = countStudents('revisited'), cntLater = countStudents('laterReviewAfterSuccess');
    const cntErr = countStudents('errorToAccepted'), cntRes = countStudents('resumedWhileUnfinished');
    root.appendChild(h('div', { class: 'grid-2' },
      h('div', { class: 'card' }, h('h3', null, 'Eerst correct per context'),
        chart('contextBar', { ...acceptedCtx, label_nl: 'Voor het eerst correct' }, 'contextBar'),
        h('div', { class: 'stat-note' }, `${nAcc} leerling-oefening-paren`),
        note(null, 'Context van de eerste correcte inzending van die leerling.')),
      h('div', { class: 'card' }, h('h3', null, 'Herhalingspatronen'),
        h('ul', { class: 'v-list' },
          h('li', null, U.fmtFraction(cntLater, total), ' dienden een correcte oefening later opnieuw in'),
          h('li', null, U.fmtFraction(cntRes, total), ' werkten over meerdere dagen aan een nog niet correcte oefening'),
          h('li', null, U.fmtFraction(cntErr, total), ' kwamen na een fout tot een correcte inzending'),
          h('li', null, U.fmtFraction(cntRev, total), ' dienden een oefening op meerdere datums in')),
        note(null, 'Terugkeren naar onafgewerkt werk verschilt van opnieuw indienen na succes. Aantallen leerlingen, geen oordeel.'))));

    /* Oefeningentabel */
    root.appendChild(safe(() => exerciseTableCard(cs, wt), 'De oefeningentabel'));
    /* Leerlingentabel */
    root.appendChild(safe(() => studentTableCard(cs, wt, config), 'De leerlingentabel'));
  }

  function showDayPanel(host, g, date) {
    host.textContent = '';
    const rows = [];
    for (const sid of g.ids) {
      for (const a of arr(g.engine.attempts(sid))) if (a.local_date === date) rows.push(a);
    }
    rows.sort((a, b) => a.ms - b.ms);
    host.appendChild(h('div', { class: 'v-panel' },
      h('div', { class: 'toolbar' }, h('h4', null, `Inzendingen op ${U.fmtDate(date)} (${rows.length})`),
        h('button', { type: 'button', class: 'btn', onClick: () => { host.textContent = ''; } }, 'Sluiten')),
      rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Tijd', 'Leerling', 'Oefening', 'Status', 'Lescontext'].map((t) => h('th', null, t)))),
        h('tbody', null, rows.map((a) => h('tr', null,
          h('td', null, U.fmtTime(a.ms)), h('td', null, studentName(a.student_id)), h('td', null, exTitle(a.exercise_id)),
          h('td', null, U.statusLabel(a.status)), h('td', null, ctxBadge(a.context))))))) : h('p', { class: 'muted' }, 'Geen inzendingen.'),
      null));
    host.scrollIntoView && host.scrollIntoView({ block: 'nearest' });
  }

  function exerciseTableCard(cs, wt) {
    const stats = exerciseStats(cs);
    const base = arr(cs.exerciseTable);
    const seen = new Set();
    const rows = [];
    for (const r of base) {
      if (seen.has(r.exercise_id)) continue;
      seen.add(r.exercise_id);
      const s = stats.get(r.exercise_id);
      rows.push({
        id: r.exercise_id, title: r.title || exTitle(r.exercise_id),
        attempted: r.attemptedStudents != null ? r.attemptedStudents : (s ? s.attempted : 0),
        accepted: r.newlyAcceptedStudents != null ? r.newlyAcceptedStudents : (s ? s.accepted : 0),
        att: s ? s.att : ctxOf(null)
      });
    }
    for (const [id, s] of stats) if (!seen.has(id)) rows.push({ id, title: exTitle(id), attempted: s.attempted, accepted: s.accepted, att: s.att });
    rows.sort((a, b) => String(a.title).localeCompare(String(b.title), 'nl') || String(a.id).localeCompare(String(b.id)));
    const ds = DD.state.dataset;
    const pathOf = (id) => (ds.exercises[id] && ds.exercises[id].course_path) || '';

    const tbody = h('tbody');
    const count = h('p', { class: 'muted v-small', 'aria-live': 'polite' });
    function fill() {
      const q = L.exText.trim().toLowerCase();
      const out = rows.filter((r) => {
        if (q && !(`${r.title} ${r.id} ${pathOf(r.id)}`.toLowerCase().includes(q))) return false;
        if (L.exCtx !== 'all' && !(r.att[L.exCtx] > 0)) return false;
        return true;
      });
      tbody.textContent = '';
      for (const r of out) {
        tbody.appendChild(h('tr', null,
          h('td', null, r.title, h('div', { class: 'muted v-small' }, pathOf(r.id) || r.id)),
          h('td', { class: 'num' }, String(r.attempted)), h('td', { class: 'num' }, String(r.accepted)),
          h('td', { class: 'num' }, String(r.att.inside)), h('td', { class: 'num' }, String(r.att.outside)), h('td', { class: 'num' }, String(r.att.unknown))));
      }
      if (!out.length) tbody.appendChild(h('tr', null, h('td', { colspan: 6, class: 'muted' }, 'Geen oefeningen.')));
      count.textContent = `${out.length} van ${rows.length} oefeningen`;
    }
    const textIn = h('input', { type: 'search', placeholder: 'Titel, id of map', value: L.exText, onInput: (e) => { L.exText = e.target.value; fill(); } });
    const ctxSel = h('select', { onChange: (e) => { L.exCtx = e.target.value; fill(); } },
      h('option', { value: 'all', selected: L.exCtx === 'all' }, 'Alle contexten'),
      CTX.map((c) => h('option', { value: c, selected: L.exCtx === c }, U.contextLabel(c))));
    fill();
    return h('div', { class: 'card' },
      h('h3', null, 'Oefeningen'),
      h('div', { class: 'toolbar' },
        h('label', { class: 'field' }, h('span', null, 'Oefening of map'), textIn),
        h('label', { class: 'field' }, h('span', null, 'Lescontext'), ctxSel)),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null,
          h('th', null, 'Oefening'), h('th', { class: 'num', title: 'Leerlingen die de oefening probeerden' }, 'Geprobeerd'), h('th', { class: 'num', title: 'Leerlingen voor het eerst correct' }, 'Correct'),
          h('th', { class: 'num', title: 'Geprobeerd tijdens geplande lessen' }, 'Tijdens'), h('th', { class: 'num', title: 'Geprobeerd buiten geplande lesmomenten' }, 'Buiten'), h('th', { class: 'num', title: 'Geprobeerd, lescontext onbekend' }, 'Onbekend'))),
        tbody)),
      count,
      note(null, 'Per oefening-id. Een leerling kan in meerdere contextkolommen tellen, in "Geprobeerd" eenmaal.'));
  }

  function studentTableCard(cs, wt, config) {
    const items = arr(cs.students).map((s) => ({ id: s.student_id, sm: s.summary || {}, name: studentName(s.student_id) }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'nl'));
    const n = (a) => arr(a).length;
    const open = (id) => DD.app.navigate('student', { studentId: id });
    const tr = (it) => {
      const sm = it.sm, pd = sm.practiceDays || {}, na = sm.newlyAccepted || {};
      return h('tr', {
        class: 'clickable', tabindex: 0, role: 'link', 'aria-label': `Open leerlingoverzicht van ${it.name}`,
        onClick: () => open(it.id),
        onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(it.id); } }
      },
        h('td', null, it.name),
        h('td', { class: 'num' }, String(n(pd.total))), h('td', { class: 'num' }, String(n(pd.inside))), h('td', { class: 'num' }, String(n(pd.outside))),
        h('td', { class: 'num' }, String(n(sm.attempted && sm.attempted.total))),
        h('td', { class: 'num' }, `${n(na.total)}`),
        h('td', { class: 'num' }, `${n(na.inside)} / ${n(na.outside)} / ${n(na.unknown)}`),
        h('td', { class: 'num' }, String(n(sm.revisited))));
    };
    return h('div', { class: 'card' },
      h('h3', null, 'Leerlingen'),
      small('Alfabetisch; klik op een rij voor het leerlingoverzicht.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null,
          h('th', null, 'Leerling'), h('th', { class: 'num' }, 'Oefendagen'), h('th', { class: 'num', title: 'Dagen tijdens geplande lessen' }, 'Tijdens'), h('th', { class: 'num', title: 'Dagen buiten geplande lesmomenten' }, 'Buiten'),
          h('th', { class: 'num', title: 'Unieke oefeningen geprobeerd' }, 'Geprobeerd'), h('th', { class: 'num', title: 'Voor het eerst correct' }, 'Correct'),
          h('th', { class: 'num', title: 'Eerst correct: tijdens / buiten / onbekend' }, 'Context'), h('th', { class: 'num', title: `Oefening op ≥ ${config.preferences.minimum_days_for_revisit} datums ingediend` }, 'Herhaald'))),
        h('tbody', null, items.map(tr)))),
      note(null, 'Een dag kan in beide contextkolommen staan; geprobeerde oefeningen zijn uniek over beide contexten.'));
  }

  /* =====================================================================
     LEERLINGOVERZICHT
     ===================================================================== */
  function renderStudent(container) {
    const root = h('div', { class: 'v-student' });
    container.appendChild(root);
    const g = guard(root, true);
    if (!g) return;
    const { classId, ids, config, engine } = g;
    const sid = ids.includes(DD.state.ui.studentId) ? DD.state.ui.studentId : ids[0];
    if (L.srcStudent !== sid) { L.srcStudent = sid; L.srcEx = ''; L.srcAttemptId = null; }
    const w = DD.app.currentWindow();
    const wt = winText(w);
    let sm;
    try { sm = engine.summary(sid, w); } catch (err) {
      console.error(err);
      root.appendChild(h('div', { class: 'caveat', role: 'alert' }, 'De samenvatting van de leerling kon niet berekend worden: ', String(err.message || err)));
      return;
    }
    if (!sm) { root.appendChild(h('p', { class: 'empty' }, 'Geen samenvatting beschikbaar.')); return; }

    const sorted = ids.slice().sort((a, b) => String(studentName(a)).localeCompare(String(studentName(b)), 'nl'));
    root.appendChild(h('h2', null, 'Leerlingoverzicht'));
    root.appendChild(h('div', { class: 'toolbar' },
      h('label', { class: 'field' }, h('span', null, 'Leerling'),
        h('select', { onChange: (e) => DD.app.setState({ studentId: e.target.value }) },
          sorted.map((id) => h('option', { value: id, selected: id === sid }, studentName(id))))),
      h('button', { type: 'button', class: 'btn', onClick: () => DD.app.navigate('class') }, 'Klasoverzicht')));
    if (sm.timetableKnown === false) root.appendChild(h('div', { class: 'caveat' }, 'Lescontext onbekend voor minstens één inzending (rooster ontbreekt).'));

    const att = sm.attempts || {};
    if (!att.total) root.appendChild(h('div', { class: 'caveat' }, 'Geen inzendingen in deze periode.'));

    /* Kalender */
    const dayMap = new Map(arr(sm.dailyRows).map((d) => [d.date, d]));
    root.appendChild(safe(() => h('div', { class: 'card' }, h('h3', null, 'Oefenkalender'),
      chart('calendar', { days: calendarDays(config, classId, w, dayMap) }, 'calendar'),
      note(null, 'Eén cel per lokale datum, kleur per lescontext. Lege dag = geen inzending in de gegevens.')), 'De kalender'));

    /* Oefendagen en tussenpozen */
    root.appendChild(safe(() => daysCard(sm, wt, config), 'Het blok oefendagen'));
    /* Samenvattingstabel */
    root.appendChild(safe(() => contrastCard(sm, wt), 'De contexttabel'));
    /* Progressie */
    root.appendChild(safe(() => progressionCard(sm, engine, sid, wt), 'De voortgangslijst'));
    /* Evaluaties */
    root.appendChild(safe(() => evalTimelineCard(sm, classId, config), 'De evaluatietijdlijn'));
    /* Feedback */
    root.appendChild(safe(() => feedbackCard(sm, engine, classId, config), 'De feedback'));
    /* Dagbewijs */
    root.appendChild(safe(() => dayEvidenceCard(sm, engine, sid, classId, config, wt), 'De dagtabel'));
    /* Bronviewer */
    root.appendChild(safe(() => sourceCard(engine, sid), 'De bronviewer'));
    /* Activiteitsspanne */
    if (sm.activity && sm.activity.enabled) root.appendChild(safe(() => activityCard(sm, engine, sid, w), 'De activiteitsspanne'));
    /* Gevoeligheid */
    root.appendChild(safe(() => sensitivityCard(engine, sid, w, sm), 'De gevoeligheidstabel'));
  }

  function daysCard(sm, wt, config) {
    const pd = sm.practiceDays || {};
    const days = arr(pd.total);
    const gaps = arr(sm.gapsBetweenPracticeDays);
    const maxGap = gaps.length ? Math.max(...gaps) : null;
    return h('div', { class: 'card' }, h('h3', null, 'Oefendagen'),
      h('div', { class: 'cards' },
        stat(String(days.length), 'Oefendagen', `${U.fmtDate(sm.firstPracticeDate)} – ${U.fmtDate(sm.lastPracticeDate)}`),
        stat(gaps.length ? gaps.join(', ') : '—', 'Tussenpozen (dagen)', maxGap != null ? `langste: ${maxGap}` : 'minstens twee oefendagen nodig')),
      arr(sm.isoWeeks).length ? small(`Per ISO-week: ${arr(sm.isoWeeks).map((x) => `${x.week}: ${x.practiceDays}`).join(' · ')}`) : null,
      note(null, 'Tussenpoos = kalenderdagen tussen twee opeenvolgende oefendagen (1 = na elkaar). Geen inzending betekent niet dat er niet gewerkt werd.'));
  }

  function contrastCard(sm, wt) {
    const att = ctxOf(sm.attempts), pd = sm.practiceDays || {}, at = sm.attempted || {}, na = sm.newlyAccepted || {};
    const act = sm.activity || {};
    const hasUnknown = (sm.attempts && sm.attempts.unknown > 0);
    const cols = [['inside', 'Tijdens geplande lessen'], ['outside', 'Buiten geplande lesmomenten']];
    if (hasUnknown) cols.push(['unknown', 'Lescontext onbekend']);
    cols.push(['total', 'Totaal']);
    const len = (a) => arr(a).length;
    const mins = (k) => (act.enabled && act.displayMinutes && act.displayMinutes[k] != null ? `${act.displayMinutes[k]} min` : '—');
    const row = (label, fn) => h('tr', null, h('th', { scope: 'row' }, label), cols.map(([k]) => h('td', { class: 'num' }, fn(k))));
    const overlap = len(at.overlapInsideOutside);
    return h('div', { class: 'card' }, h('h3', null, 'Lescontext'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, h('th', null, ''), cols.map(([, l]) => h('th', { class: 'num' }, l)))),
        h('tbody', null,
          row('Inzendingen', (k) => String(k === 'total' ? (sm.attempts ? sm.attempts.total : 0) : att[k])),
          row('Unieke oefeningen', (k) => String(len(at[k]))),
          row('Voor het eerst correct', (k) => String(len(na[k]))),
          row('Oefendagen', (k) => String(len(pd[k]))),
          row('Geschatte activiteitsspanne', mins)))),
      small(`${overlap} in beide contexten; totaal uniek ${len(at.total)}. Minuten: geschatte activiteitsspanne, geen gemeten studietijd.`),
      note(null, 'Kolommen niet optellen: een oefening of dag in beide contexten staat in beide kolommen en eenmaal in "Totaal".'));
  }

  const CROSS_NL = {
    outside_then_accepted_inside: 'Eerst buiten geplande lesmomenten geprobeerd, voor het eerst correct tijdens een geplande les',
    inside_then_accepted_outside: 'Eerst tijdens een geplande les geprobeerd, voor het eerst correct buiten geplande lesmomenten',
    both_contexts_not_accepted: 'In beide contexten geprobeerd, nog niet correct in de gegevens',
    both_contexts_accepted_same: 'In beide contexten geprobeerd'
  };

  function progressionCard(sm, engine, sid, wt) {
    const has = (a, id) => arr(a).includes(id);
    const outcomes = engine.outcomes(sid) || {};
    const cross = new Map(arr(sm.crossContext).map((c) => [c.exercise_id, c]));
    const ids = arr(sm.attempted && sm.attempted.total).slice().sort((a, b) => {
      const fa = outcomes[a] ? outcomes[a].firstAttemptMs : 0, fb = outcomes[b] ? outcomes[b].firstAttemptMs : 0;
      return fa - fb || String(a).localeCompare(String(b));
    });
    const rows = ids.map((id) => {
      const labels = [];
      if (has(sm.acceptedBeforeWindow, id)) labels.push('eerder al correct (voor deze periode)');
      if (has(sm.newlyAccepted && sm.newlyAccepted.total, id)) labels.push('voor het eerst correct in beschikbare gegevens');
      if (has(sm.unresolved, id)) labels.push('nog niet correct in de gegevens');
      if (has(sm.laterReviewAfterSuccess, id)) labels.push('later opnieuw ingediend na correct');
      const extra = [];
      if (has(sm.errorToAccepted, id)) extra.push('eerst niet-correct, daarna correct');
      if (has(sm.resumedWhileUnfinished, id)) extra.push('op meerdere dagen verder gewerkt vóór correct');
      if (has(sm.revisited, id)) extra.push('op meerdere datums ingediend');
      const c = cross.get(id);
      let crossText = '';
      if (c) {
        crossText = CROSS_NL[c.kind] || '';
        if (c.kind === 'both_contexts_accepted_same' && c.firstAcceptedContext) crossText += `; voor het eerst correct: ${U.contextLabel(c.firstAcceptedContext).toLowerCase()}`;
      }
      const o = outcomes[id];
      return h('tr', null,
        h('td', null, exTitle(id)),
        h('td', null, labels.map((l) => h('span', { class: 'badge v-lbl' }, l))),
        h('td', { class: 'v-small' }, extra.join('; ')),
        h('td', { class: 'v-small' }, crossText),
        h('td', null, o && o.firstAcceptedContext ? ctxBadge(o.firstAcceptedContext) : '—'));
    });
    return h('div', { class: 'card' }, h('h3', null, 'Verloop per oefening'),
      rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Oefening', 'Stand', 'Patronen', 'Context', 'Eerst correct'].map((t) => h('th', null, t)))),
        h('tbody', null, rows))) : h('p', { class: 'muted' }, 'Geen oefeningen geprobeerd.'),
      small('Gesorteerd op eerste inzending.'),
      note(null, 'Gebaseerd op de volledige beschikbare geschiedenis; de eerste correcte inzending in de export is niet noodzakelijk de eerste ooit.'));
  }

  function evalTimelineCard(sm, classId, config) {
    const today = U.todayDate();
    const evs = arr(config.evaluations).filter((e) => e.class_id === classId && e.status === 'upcoming')
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const items = evs.map((e) => {
      const rem = U.daysBetween(today, e.date);
      return h('li', null,
        h('strong', null, `${e.title || 'Evaluatie'} — ${U.fmtDate(e.date)}`),
        h('div', { class: 'v-small' }, e.announcement_date
          ? `Aankondiging: ${U.fmtDate(e.announcement_date)}${e.announcement_time ? ' om ' + e.announcement_time : ' · Tijdstip aankondiging onbekend'}`
          : 'Aankondigingsdatum niet ingevuld'),
        h('div', { class: 'v-small' }, rem > 0 ? `Nog ${rem} dagen`
          : rem === 0 ? 'Vandaag' : 'Datum verstreken, status nog "gepland"'));
    });
    const a = sm.announcement;
    return h('div', { class: 'card' }, h('h3', null, 'Komende evaluaties'),
      items.length ? h('ul', { class: 'v-list' }, items) : h('p', { class: 'muted' }, 'Geen geplande evaluaties.'),
      a ? h('div', { class: 'v-small' },
        h('p', null, `${a.strictPostAttempts || 0} inzendingen zeker na de aankondiging; ${a.ambiguousDayAttempts || 0} op de aankondigingsdag (volgorde onbekend).`),
        h('p', null, a.firstStrictPostMs ? `Eerste zeker na aankondiging: ${U.fmtDateTime(a.firstStrictPostMs)}.` : 'Nog geen inzending zeker na de aankondiging.')) : null,
      note(null, 'Datums komen uit de instellingen van de leerkracht. Resterende dagen zijn kansen, geen verwachting.'));
  }

  function feedbackCard(sm, engine, classId, config) {
    let msgs = [];
    if (DD.feedback && typeof DD.feedback.select === 'function') {
      let ea = null;
      const next = arr(config.evaluations).filter((e) => e.class_id === classId && e.status === 'upcoming').sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
      if (next) { try { ea = engine.evaluationAnalysis(classId, next); } catch (_) { ea = null; } }
      msgs = arr(DD.feedback.select(sm, { evaluationAnalysis: ea || undefined, config })).slice(0, 2);
    }
    return h('div', { class: 'card' }, h('h3', null, 'Feedback'),
      msgs.length ? msgs.map((m) => h('div', { class: 'v-feedback' },
        h('p', { class: 'muted v-small' }, h('strong', null, 'Gegevens: '), m.evidence_nl),
        h('p', null, m.text_nl))) : h('p', { class: 'muted' }, 'Geen gerichte feedback.'),
      note(null, 'Gebaseerd op datums en herhalingen, niet op aantallen of minuten. Geen score of diagnose.'));
  }

  function dayEvidenceCard(sm, engine, sid, classId, config, wt) {
    const rows = arr(sm.dailyRows).filter((r) => r.attempts > 0).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const tbody = h('tbody');
    const colCount = 9;
    for (const r of rows) {
      let detail = null;
      const btn = h('button', { type: 'button', class: 'btn v-toggle', 'aria-expanded': 'false', 'aria-label': `Toon tijdlijn van ${U.fmtDate(r.date)}` }, '▸');
      const tr = h('tr', null,
        h('td', null, btn, ' ', U.fmtDate(r.date)),
        h('td', null, r.isHoliday ? 'vakantie' : r.isLessonDay ? 'geplande les' : 'geen geplande les'),
        h('td', { class: 'num' }, String(r.attempts)),
        h('td', { class: 'num' }, String((r.byContext || {}).inside || 0)),
        h('td', { class: 'num' }, String((r.byContext || {}).outside || 0)),
        h('td', { class: 'num' }, String((r.byContext || {}).unknown || 0)),
        h('td', { class: 'num' }, String(r.newlyAccepted || 0)),
        h('td', { class: 'num' }, r.modelledSeconds != null ? U.fmtMinutes(r.modelledSeconds) : '—'),
        h('td', null, r.ambiguousOrder ? 'Tijdstip aankondiging onbekend' : ((r.byContext || {}).unknown ? 'lescontext onbekend' : '')));
      btn.addEventListener('click', () => {
        if (detail) { detail.remove(); detail = null; btn.textContent = '▸'; btn.setAttribute('aria-expanded', 'false'); return; }
        btn.textContent = '▾'; btn.setAttribute('aria-expanded', 'true');
        const li = (() => { try { return DD.calendar.lessonIntervals(config, classId, r.date); } catch (_) { return { intervals: [] }; } })();
        const attempts = arr(engine.attempts(sid)).filter((a) => a.local_date === r.date).map((a) => ({ ms: a.ms, status: a.status, context: a.context }));
        const clusters = arr(engine.clusters(sid)).filter((c) => c.local_date === r.date).map((c) => ({ assumedStartMs: c.assumedStartMs, firstMs: c.firstMs, lastMs: c.lastMs }));
        detail = h('tr', { class: 'v-detail' }, h('td', { colspan: colCount },
          chart('dayTimeline', { date: r.date, lessonIntervals: arr(li.intervals), attempts, clusters }, 'dayTimeline'),
          small('Stip = inzending; gearceerd = geplande les; spans zijn geschat.')));
        tr.after(detail);
      });
      tbody.appendChild(tr);
    }
    return h('div', { class: 'card' }, h('h3', null, 'Per dag'),
      rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Datum', 'Rooster', 'Inzendingen', 'Tijdens', 'Buiten', 'Onbekend', 'Correct', 'Geschatte duur', 'Opmerking'].map((t, i) => h('th', { class: i >= 2 && i <= 7 ? 'num' : null }, t)))),
        tbody)) : h('p', { class: 'muted' }, 'Geen dagen met inzendingen.'),
      small('Open een rij voor de dagtijdlijn. Duur: geschatte activiteitsspanne, geen gemeten studietijd.'),
      note(null, 'Lescontext volgens het rooster; inzendingen zonder rooster staan in "Onbekend". Duur komt uit inzendingsclusters.'));
  }

  /* ---------- Bronviewer + diff ---------- */
  function lineDiff(a, b) {
    let s = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    let ea = a.length, eb = b.length;
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const A = a.slice(s, ea), B = b.slice(s, eb), n = A.length, m = B.length;
    const ops = [];
    for (let i = 0; i < s; i++) ops.push({ t: ' ', s: a[i] });
    if (n * m > 4000000) {
      A.forEach((x) => ops.push({ t: '-', s: x }));
      B.forEach((x) => ops.push({ t: '+', s: x }));
    } else {
      const w = m + 1;
      const dp = new Uint32Array((n + 1) * w);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { ops.push({ t: ' ', s: A[i] }); i++; j++; }
        else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ t: '-', s: A[i++] }); }
        else { ops.push({ t: '+', s: B[j++] }); }
      }
      while (i < n) ops.push({ t: '-', s: A[i++] });
      while (j < m) ops.push({ t: '+', s: B[j++] });
    }
    for (let i = ea; i < a.length; i++) ops.push({ t: ' ', s: a[i] });
    return ops;
  }

  async function readSource(att) {
    const ar = DD.state.dataset && DD.state.dataset.archive;
    if (!ar) throw new Error('Broncode niet beschikbaar: archief niet in het geheugen.');
    if (!att.source_filename) throw new Error('Deze inzending heeft geen bestandsnaam.');
    if (typeof ar.has === 'function' && !ar.has(att.source_filename)) throw new Error('Het bronbestand ontbreekt in het archief.');
    return ar.readText(att.source_filename);
  }

  function sourceCard(engine, sid) {
    const all = arr(engine.attempts(sid));
    const byEx = new Map();
    for (const a of all) { if (!byEx.has(a.exercise_id)) byEx.set(a.exercise_id, []); byEx.get(a.exercise_id).push(a); }
    const exIds = Array.from(byEx.keys()).sort((a, b) => String(exTitle(a)).localeCompare(String(exTitle(b)), 'nl'));
    const host = h('div', { class: 'v-src' });
    const out = h('div', { class: 'v-src-out', 'aria-live': 'polite' });

    function showAttempts() {
      host.textContent = '';
      const list = byEx.get(L.srcEx) || [];
      if (!L.srcEx) { host.appendChild(small('Kies een oefening.')); return; }
      host.appendChild(h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Moment', 'Status', 'Lescontext', ''].map((t) => h('th', null, t)))),
        h('tbody', null, list.map((a, idx) => h('tr', null,
          h('td', null, U.fmtDateTime(a.ms)), h('td', null, U.statusLabel(a.status)), h('td', null, ctxBadge(a.context)),
          h('td', null, h('button', { type: 'button', class: 'btn', onClick: () => load(list, idx) }, 'Toon code'))))))));
    }
    async function load(list, idx) {
      const cur = list[idx], prev = idx > 0 ? list[idx - 1] : null;
      out.textContent = '';
      out.appendChild(h('p', { class: 'muted' }, 'Laden…'));
      try {
        const code = await readSource(cur);
        let prevCode = null;
        if (prev) { try { prevCode = await readSource(prev); } catch (_) { prevCode = null; } }
        out.textContent = '';
        out.appendChild(h('h4', null, `Inzending van ${U.fmtDateTime(cur.ms)} — ${U.statusLabel(cur.status)}`));
        out.appendChild(h('pre', { class: 'v-code', tabindex: 0 }, code));
        if (prev && prevCode != null) {
          const ops = lineDiff(prevCode.split(/\r?\n/), code.split(/\r?\n/));
          const add = ops.filter((o) => o.t === '+').length, del = ops.filter((o) => o.t === '-').length;
          out.appendChild(h('h4', null, `Verschil met vorige (${U.fmtDateTime(prev.ms)}): +${add} / −${del}`));
          out.appendChild(h('pre', { class: 'v-diff', tabindex: 0 }, ops.map((o) =>
            h('span', { class: o.t === '+' ? 'v-add' : o.t === '-' ? 'v-del' : 'v-same' }, `${o.t === '-' ? '−' : o.t} ${o.s}\n`))));
        } else {
          out.appendChild(small(prev ? 'Vorige inzending onleesbaar; geen verschil.' : 'Eerste inzending: geen vorige versie.'));
        }
      } catch (err) {
        out.textContent = '';
        out.appendChild(h('div', { class: 'caveat' }, String(err.message || err)));
      }
    }
    const sel = h('select', { onChange: (e) => { L.srcEx = e.target.value; out.textContent = ''; showAttempts(); } },
      h('option', { value: '' }, '— kies een oefening —'),
      exIds.map((id) => h('option', { value: id, selected: id === L.srcEx }, exTitle(id))));
    showAttempts();
    const hasArchive = !!(DD.state.dataset && DD.state.dataset.archive);
    return h('div', { class: 'card' }, h('h3', null, 'Broncode'),
      hasArchive ? null : h('div', { class: 'caveat' }, 'Broncode niet beschikbaar (geen ZIP-archief in het geheugen).'),
      h('label', { class: 'field' }, h('span', null, 'Oefening'), sel), host, out,
      note(null, 'Code wordt enkel als tekst getoond, nooit uitgevoerd. Verschil = regelvergelijking met de vorige inzending.'));
  }

  function activityCard(sm, engine, sid, w) {
    const a = sm.activity;
    const clusters = arr(engine.clusters(sid, { gapMinutes: a.gapMinutes, allowanceMinutes: a.allowanceMinutes }))
      .filter((c) => c.local_date >= w.startDate && c.local_date <= w.endDate);
    const singles = clusters.filter((c) => c.singleSubmission).length;
    return h('div', { class: 'card' }, h('h3', null, 'Geschatte activiteitsspanne'),
      h('div', { class: 'caveat' }, 'Geschatte activiteitsspanne, geen gemeten studietijd.'),
      h('div', { class: 'cards' },
        stat(`${U.fmtMinutes(a.modelledSeconds && a.modelledSeconds.total)}`, 'Geschatte duur', `${(a.displayMinutes || {}).inside != null ? a.displayMinutes.inside : '—'} min tijdens geplande lessen · ${(a.displayMinutes || {}).outside != null ? a.displayMinutes.outside : '—'} min buiten geplande lesmomenten`),
        stat(String(a.clusters != null ? a.clusters : clusters.length), 'Clusters', `${a.singleSubmissionClusters != null ? a.singleSubmissionClusters : singles} met één inzending`)),
      clusters.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('thead', null, h('tr', null, ['Datum', 'Eerste – laatste', 'Inzendingen', 'Geschatte duur', 'Opmerking'].map((t) => h('th', null, t)))),
        h('tbody', null, clusters.map((c) => h('tr', null,
          h('td', null, U.fmtDate(c.local_date)), h('td', null, `${U.fmtTime(c.firstMs)} – ${U.fmtTime(c.lastMs)}`),
          h('td', { class: 'num' }, String(c.count)), h('td', { class: 'num' }, U.fmtMinutes(c.modelledSeconds)),
          h('td', null, c.singleSubmission ? h('span', { class: 'badge badge-warn' }, 'één inzending') : '')))))) : null,
      note(null, `Inzendingen met een tussenpoos van hoogstens ${a.gapMinutes} min vormen een cluster; per cluster komt ${a.allowanceMinutes} min vóór de eerste inzending erbij. Niet gebruiken voor beoordeling.`));
  }

  function sensitivityCard(engine, sid, w, sm) {
    let rows = [];
    try { rows = arr(engine.sensitivity(sid, w)); } catch (_) { rows = []; }
    const unavailable = !(sm.activity && sm.activity.enabled);
    return h('div', { class: 'card' }, h('h3', null, 'Gevoeligheid schatting'),
      h('details', { class: 'method-note' }, h('summary', null, 'Berekening'),
        h('p', null, 'Invloed van de tussenpoos op de geschatte activiteitsspanne (modelwaarden, geen metingen).'),
        unavailable ? h('p', { class: 'muted' }, 'Activiteitsspanne uitgeschakeld.')
          : rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, ['Tussenpoos (min)', 'Clusters', 'Totaal', 'Tijdens', 'Buiten', 'Onbekend'].map((t, i) => h('th', { class: i ? 'num' : null }, t)))),
            h('tbody', null, rows.map((r) => { const m = r.modelledSeconds || {}; return h('tr', null,
              h('td', null, String(r.gapMinutes)), h('td', { class: 'num' }, String(r.clusters)),
              h('td', { class: 'num' }, U.fmtMinutes(m.total)), h('td', { class: 'num' }, U.fmtMinutes(m.inside)),
              h('td', { class: 'num' }, U.fmtMinutes(m.outside)), h('td', { class: 'num' }, U.fmtMinutes(m.unknown))); }))))
            : h('p', { class: 'muted' }, 'Geen gegevens.')));
  }

  /* =====================================================================
     EVALUATIEVOORBEREIDING
     ===================================================================== */
  function renderEvaluation(container) {
    const root = h('div', { class: 'v-evaluation' });
    container.appendChild(root);
    const g = guard(root, false);
    if (!g) return;
    const { classId, config, engine } = g;
    const ev = arr(config.evaluations).find((e) => e.evaluation_id === DD.state.ui.evaluationId && e.class_id === classId);
    if (!ev) {
      root.appendChild(emptyState('Kies of maak een evaluatie in Instellingen.', 'Naar Instellingen', () => DD.app.navigate('settings', { settingsTab: 'evaluations' })));
      return;
    }
    if (!g.ids.length) {
      root.appendChild(h('div', { class: 'caveat' }, 'Geen gekoppelde leerlingen; cijfers zijn leeg.'));
    }
    let ea;
    try { ea = engine.evaluationAnalysis(classId, ev); } catch (err) {
      console.error(err);
      root.appendChild(h('div', { class: 'caveat', role: 'alert' }, 'De evaluatie-analyse kon niet berekend worden: ', String(err.message || err)));
      return;
    }
    if (!ea) { root.appendChild(h('p', { class: 'empty' }, 'Geen analyse beschikbaar.')); return; }

    const win = ea.window || {};
    const cls = ea.class || {};
    const ww = cls.window || win.report || win.lookback || DD.app.currentWindow();
    const wt = winText(ww);
    const total = cls.studentCount != null ? cls.studentCount : g.ids.length;

    root.appendChild(h('h2', null, 'Evaluatievoorbereiding', ` — ${ev.title || 'Evaluatie'}`));
    root.appendChild(h('div', { class: 'caveat' }, 'Algemene programmeeractiviteit, niet gekoppeld aan toetsleerstof.'));

    /* Datums */
    const ann = ev.announcement_date
      ? `${U.fmtDate(ev.announcement_date)}${ev.announcement_time ? ' om ' + ev.announcement_time : ' · Tijdstip aankondiging onbekend'}`
      : 'niet ingevuld';
    root.appendChild(h('div', { class: 'card' }, h('h3', null, 'Datums'),
      h('dl', { class: 'v-dl' },
        h('dt', null, 'Toets'), h('dd', null, `${U.fmtDate(ev.date)}${ev.start_time ? ' om ' + ev.start_time : ''}`),
        h('dt', null, 'Aankondiging'), h('dd', null, ann),
        ev.internal_planned_on ? h('dt', null, 'Planning (intern)') : null,
        ev.internal_planned_on ? h('dd', null, U.fmtDate(ev.internal_planned_on)) : null),
      note(null, 'De interne planning wordt niet in de analyse gebruikt.')));

    for (const v of arr(win.validation)) root.appendChild(h('div', { class: 'caveat' }, v.message_nl));
    for (const n of arr(win.report && win.report.notes_nl)) root.appendChild(h('div', { class: 'caveat' }, n));
    if (ea.leftCensored) root.appendChild(h('div', { class: 'caveat' }, 'Links afgekapt: gegevens beginnen na de aankondiging.'));

    /* Cijfers over tijd */
    const futureNote = ea.future ? 'Evaluatie in de toekomst: nog geen eindpatroon.' : null;
    root.appendChild(h('div', { class: 'cards' },
      stat(ea.daysSinceAnnouncement != null ? String(ea.daysSinceAnnouncement) : '—', 'Dagen sinds aankondiging', ev.announcement_date ? U.fmtDate(ev.announcement_date) : 'Geen aankondiging',
        note(null, 'Kalenderdagen tussen aankondiging en vandaag (of de evaluatiedatum).')),
      stat(String(ea.elapsedDays != null ? ea.elapsedDays : '—'), 'Verstreken dagen',
        `${ea.remainingDays != null ? ea.remainingDays : '—'} nog beschikbaar`,
        note(null, 'Kalenderdagen tot de evaluatie; resterende dagen zijn geen tekort.'))));
    if (futureNote) root.appendChild(h('div', { class: 'caveat' }, futureNote));

    /* Kalender */
    const dayMap = new Map(arr(cls.days).map((d) => [d.date, d]));
    const calRows = arr(ea.calendar);
    if (calRows.length) {
      const merged = calRows.map((r) => {
        const base = dayMap.get(r.date) || { attempts: r.attempts };
        const f = dayFlags(config, classId, r.date);
        const bc = base.byContext ? ctxOf(base.byContext) : { inside: 0, outside: 0, unknown: r.attempts || 0 };
        return {
          date: r.date, inside: bc.inside, outside: bc.outside, unknown: bc.unknown, newlyAccepted: base.newlyAccepted || 0,
          isLessonDay: !!r.isLessonDay || f.isLessonDay, isHoliday: !!r.isHoliday || f.isHoliday,
          isEvaluation: f.isEvaluation || r.date === ev.date, isAnnouncement: f.isAnnouncement || r.date === ev.announcement_date,
          ambiguousOrder: !!r.ambiguousOrder, isFuture: !!r.isFuture
        };
      });
      root.appendChild(h('div', { class: 'card' }, h('h3', null, 'Kalender'),
        chart('calendar', { days: merged }, 'calendar'), calendarLegend(),
        note(null, 'Eén cel per lokale datum voor de hele klas; toekomstige dagen hebben nog geen gegevens.')));
    } else {
      root.appendChild(h('p', { class: 'muted' }, 'Geen kalendergegevens.'));
    }

    /* Derden + laatste dagen */
    const thirds = arr(ea.thirds);
    const lm = ea.lastMinute || {};
    const lmDays = config.preferences.last_minute_window_days;
    root.appendChild(h('div', { class: 'grid-2' },
      h('div', { class: 'card' }, h('h3', null, 'Verdeling in derden'),
        thirds.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('thead', null, h('tr', null, ['Derde', 'Periode', 'Inzendingen', 'Leerling-dagen'].map((t, i) => h('th', { class: i > 1 ? 'num' : null }, t)))),
          h('tbody', null, thirds.map((t) => h('tr', null, h('td', null, t.label_nl), h('td', null, `${U.fmtDateShort(t.startDate)} – ${U.fmtDateShort(t.endDate)}`),
            h('td', { class: 'num' }, String(t.attempts)), h('td', { class: 'num' }, String(t.practiceDays))))))) : h('p', { class: 'muted' }, 'Geen verdeling.'),
        note(null, 'De periode in drie even lange delen; inzendingen en leerling-dagen van de klas.')),
      h('div', { class: 'card' }, h('h3', null, `Laatste ${lmDays} dagen`),
        h('p', null, `Vanaf ${U.fmtDate(lm.startDate)}: ${lm.attempts != null ? lm.attempts : '—'} inzendingen, ${lm.activeStudents != null ? U.fmtFraction(lm.activeStudents, total) : '—'} actieve leerlingen.`),
        note(null, `Laatste ${lmDays} dagen vóór de evaluatie (instelbaar). Geen diagnose van last-minute werken.`))));

    /* Herhalingen + context-overlay */
    const att = ctxOf(cls.attemptsByContext), days = ctxOf(cls.practiceDaysByContext);
    const revs = cls.studentsWithRevisit;
    root.appendChild(h('div', { class: 'grid-2' },
      h('div', { class: 'card' }, h('h3', null, 'Herbekeken oefeningen'),
        h('p', null, `${revs != null ? U.fmtFraction(revs, total) : '—'} leerlingen`),
        note(null, 'Dezelfde oefening op minstens het ingestelde aantal datums ingediend.')),
      h('div', { class: 'card' }, h('h3', null, 'Lescontext'),
        chart('contextBar', { ...att, label_nl: 'Inzendingen' }, 'contextBar'),
        chart('contextBar', { ...days, label_nl: 'Oefendagen (leerling-dagen)' }, 'contextBar'),
        note(null, 'Ingedeeld volgens het rooster; vakantie en geannuleerde lessen zijn uitzonderingen.'))));

    /* Inclusief versus zeker na aankondiging */
    root.appendChild(safe(() => announcementCompare(ea, ev, total), 'De vergelijking rond de aankondiging'));
  }

  function figures(cs, total) {
    const a = ctxOf(cs.attemptsByContext);
    const sumA = a.inside + a.outside + a.unknown;
    return [
      ['Actieve leerlingen', U.fmtFraction(cs.activeStudents || 0, total)],
      ['Mediaan oefendagen', fmtNum(cs.medianPracticeDays)],
      ['Inzendingen', `${sumA} (${a.inside} / ${a.outside} / ${a.unknown})`],
      ['Herbekeken oefeningen', cs.studentsWithRevisit != null ? U.fmtFraction(cs.studentsWithRevisit, total) : '—']
    ];
  }

  function announcementCompare(ea, ev, total) {
    const incl = ea.class || {};
    const strict = ea.strictClass;
    const win = ea.window || {};
    const inclLabel = (win.report && win.report.label_nl) || (win.announcement && win.announcement.dateOnly ? 'Vanaf aankondigingsdag (inclusief)' : 'Vanaf aankondiging');
    const ambiguous = arr(incl.students).reduce((t, s) => t + ((s.summary && s.summary.announcement && s.summary.announcement.ambiguousDayAttempts) || 0), 0);
    const ambStudents = arr(incl.students).filter((s) => s.summary && s.summary.announcement && s.summary.announcement.ambiguousDayAttempts > 0).length;
    const col = (title, cs, sub) => h('div', { class: 'card' }, h('h4', null, title),
      sub ? h('p', { class: 'muted v-small' }, sub) : null,
      cs ? h('dl', { class: 'v-dl' }, figures(cs, total).map(([k, v]) => [h('dt', null, k), h('dd', null, v)]))
        : h('p', { class: 'muted' }, 'Geen aankondigingsdatum ingevuld.'));
    const dist = (cs) => (cs ? chart('distribution', { values: arr(cs.practiceDayDistribution), unitLabel_nl: 'oefendagen per leerling' }, 'distribution') : null);
    return h('div', { class: 'card' }, h('h3', null, 'Rond de aankondiging'),
      h('div', { class: 'grid-2' },
        col(inclLabel, ea.class && ev.announcement_date ? incl : (ev.announcement_date ? incl : null), winText(incl.window)),
        col('Zeker na aankondiging', strict, strict ? winText(strict.window) : null)),
      h('div', { class: 'grid-2' }, dist(ev.announcement_date ? incl : null), dist(strict)),
      h('p', null, `Tijdstip aankondiging onbekend: ${ambiguous} inzendingen van ${ambStudents} leerlingen, enkel in de inclusieve weergave.`),
      note(null, 'Inclusief: alle activiteit vanaf het begin van de aankondigingsdag. Strikt: enkel inzendingen die zeker na de aankondiging vielen.'));
  }

  /* ---------- Registratie ---------- */
  DD.views = DD.views || {};
  DD.views.class = { label_nl: 'Klasoverzicht', render: renderClass };
  DD.views.student = { label_nl: 'Leerlingoverzicht', render: renderStudent };
  DD.views.evaluation = { label_nl: 'Evaluatievoorbereiding', render: renderEvaluation };
  DD.uiAnalysis = { lineDiff };
})(globalThis.DD = globalThis.DD || {});

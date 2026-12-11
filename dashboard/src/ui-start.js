/* Start: ZIP- en Planner-export neerzetten, en de controletabel (klassen, lesrooster, toetsen, aankondigingsdatums). */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;
  const len = (x) => (Array.isArray(x) ? x.length : (Number(x) || 0));

  /* ---------- Dropzone ---------- */
  function dropZone(app, compact) {
    const errors = h('div', { class: 'import-errors', role: 'alert' });
    const status = h('p', { class: 'muted', 'aria-live': 'polite' });
    async function start(files) {
      errors.textContent = '';
      if (!files || !files.length) return;
      status.textContent = 'Bezig met inlezen…';
      try { await app.importFiles(files); } catch (err) {
        status.textContent = '';
        errors.appendChild(h('div', { class: 'caveat' }, 'Inlezen mislukt. ', String((err && err.message) || err)));
      }
    }
    const input = h('input', {
      type: 'file', accept: '.zip,.xlsx', multiple: true, class: 'sr-only', tabindex: '-1',
      onChange: (e) => { const f = [...(e.target.files || [])]; e.target.value = ''; start(f); }
    });
    const zone = h('div', {
      class: compact ? 'drop-zone drop-zone--compact' : 'drop-zone', role: 'button', tabindex: '0',
      'aria-label': 'Exportbestanden kiezen',
      onClick: () => input.click(),
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } },
      onDragover: (e) => { e.preventDefault(); zone.classList.add('is-dragging'); },
      onDragleave: () => zone.classList.remove('is-dragging'),
      onDrop: (e) => { e.preventDefault(); zone.classList.remove('is-dragging'); start([...((e.dataTransfer && e.dataTransfer.files) || [])]); }
    },
    compact ? null : h('span', { class: 'drop-zone-icon', 'aria-hidden': 'true' }, '↑'),
    h('p', { class: 'drop-zone-title' }, compact ? 'Andere export of Planner neerzetten' : 'Zet je exports hier neer'),
    h('p', { class: 'drop-zone-help' }, 'ZIP-export van de inzendingen en de Smartschool Planner-export (.xlsx). Samen of na elkaar.'));
    return h('section', { class: 'card' }, zone, input, status, errors);
  }

  /* ---------- Samenvatting van de export ---------- */
  function summaryCard(ds) {
    const v = ds.validation || {};
    const period = v.firstEventMs != null ? `${U.fmtDate(U.localDate(v.firstEventMs))} – ${U.fmtDate(U.localDate(v.lastEventMs))}` : '';
    const unknown = Object.values(v.unknownStatuses || {}).reduce((t, x) => t + (Number(x) || 0), 0);
    const issues = [];
    if (len(v.invalidRows)) issues.push(`${len(v.invalidRows)} rij(en) onleesbaar en overgeslagen`);
    if (len(v.conflictingSubmissionIds)) issues.push(`${len(v.conflictingSubmissionIds)} inzending(en) met tegenstrijdige gegevens; de eerste is gebruikt`);
    if (unknown) issues.push(`${unknown} inzending(en) met een onbekende status`);
    const stat = (value, label) => h('div', { class: 'stat' }, h('div', { class: 'stat-value' }, String(value)), h('div', { class: 'stat-label' }, label));
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h3', null, ds.sourceName || 'Export'), period ? h('span', { class: 'muted' }, period) : null),
      h('div', { class: 'stat-grid' },
        stat(Object.keys(ds.students).length, 'Leerlingen'),
        stat(len(ds.attempts), 'Inzendingen'),
        stat(Object.keys(ds.exercises).length, 'Oefeningen')),
      issues.length ? h('div', { class: 'caveat' }, issues.join(' · ')) : null);
  }

  /* ---------- Controletabel per klas ---------- */
  function slotText(config, classId) {
    const slots = (config.slots || []).filter((s) => s.class_id === classId)
      .sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
    return slots.map((s) => `${U.weekdayName(s.weekday).slice(0, 2)} ${s.start}–${s.end}`).join(' · ');
  }

  /* Aankondigingsdatum. Bewaren tekent het scherm opnieuw, dus niet bij elke toetsaanslag: de browser meldt een
     datum al als volledig na het eerste cijfer van het jaartal (14/12/0002 terwijl je 2026 typt). Bewaren gebeurt
     zodra de datum aannemelijk is (vóór de toets, hoogstens een jaar eerder), bij Enter of bij het verlaten van het veld. */
  function announcementInput(app, e) {
    const sel = `[data-ann="${e.evaluation_id}"]`;
    const stored = () => ((DD.state.config.evaluations || []).find((x) => x.evaluation_id === e.evaluation_id) || {}).announcement_date || '';
    function commit(value, keepFocus) {
      if (value === stored()) return;
      const res = app.setAnnouncement(e.evaluation_id, value);
      if (!(res && res.ok)) return;
      const next = document.querySelector(sel);
      if (next && keepFocus) next.focus({ preventScroll: true });
      // Bevestiging: het (opnieuw getekende) veld pulseert kort in de merkkleur.
      if (next && DD.motion) DD.motion.pulse(next);
    }
    return h('input', {
      type: 'date', value: e.announcement_date || '',
      min: U.addDays(e.date, -DD.calendar.PARAMS.max_announcement_lead_days), max: U.addDays(e.date, -1),
      'aria-label': `Aankondigingsdatum van ${e.title}`,
      class: e.announcement_date ? null : 'is-missing',
      'data-ann': e.evaluation_id,
      onChange: (ev) => { if (DD.calendar.isPlausibleAnnouncement(ev.target.value, e.date)) commit(ev.target.value, true); },
      onBlur: (ev) => commit(ev.target.value, false),
      onKeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commit(ev.target.value, true); } }
    });
  }

  function testsTable(app, classId) {
    const evs = app.classEvaluations(classId);
    const title = h('input', { type: 'text', placeholder: 'Titel', maxlength: 100, 'aria-label': 'Titel van de nieuwe toets' });
    const date = h('input', { type: 'date', 'aria-label': 'Datum van de nieuwe toets' });
    const add = h('button', { type: 'button', class: 'btn', onClick: () => {
      if (!date.value) { app.toast('Vul de datum van de toets in.', 'warn'); return; }
      app.addEvaluation(classId, title.value.trim(), date.value);
    } }, 'Toets toevoegen');
    return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', null, h('tr', null, h('th', null, 'Toets'), h('th', null, 'Toetsdatum'), h('th', null, 'Aangekondigd op'), h('th', null, ''))),
      h('tbody', null,
        evs.map((e) => h('tr', null,
          h('td', null, e.title),
          h('td', null, U.fmtDate(e.date)),
          h('td', null, announcementInput(app, e)),
          h('td', { class: 'num' }, h('button', { type: 'button', class: 'btn btn-small btn-danger', onClick: () => app.removeEvaluation(e.evaluation_id) }, 'Verwijderen')))),
        h('tr', { class: 'add-row' }, h('td', null, title), h('td', null, date), h('td', { colspan: 2 }, add)))));
  }

  function studentsDetails(app, engine, ds, classId) {
    const all = Object.values(ds.students).filter((st) => st.mapped_status === 'mapped' && st.class_ids[0] === classId)
      .sort(DD.analytics.compareStudents);
    const excluded = all.filter((st) => st.excluded).length;
    return h('details', { class: 'students' },
      h('summary', null, `${all.length - excluded} leerlingen tellen mee` + (excluded ? ` (${excluded} uitgesloten)` : '')),
      h('ul', { class: 'student-checks' }, all.map((st) => h('li', null, h('label', null,
        h('input', { type: 'checkbox', checked: !st.excluded, onChange: (e) => app.setExcluded(st.student_id, !e.target.checked) }),
        ' ', engine.displayName(st.student_id))))));
  }

  /** De Planner kent alleen vrije dagen en toetsen binnen zijn eigen periode; de lesmomenten gelden elke week. */
  function plannerRangeNote(state) {
    const r = state.plannerRange;
    const v = state.dataset.validation || {};
    if (!r || !r.firstDate || v.firstEventMs == null) return null;
    const dataFirst = U.localDate(v.firstEventMs), dataLast = U.localDate(v.lastEventMs);
    const text = `Planner-export: ${U.fmtDate(r.firstDate)} – ${U.fmtDate(r.lastDate)}. De lesmomenten gelden elke week; vrije dagen en toetsen buiten die periode zijn niet bekend.`;
    const short = dataFirst < r.firstDate || dataLast > r.lastDate;
    return h(short ? 'div' : 'p', { class: short ? 'caveat' : 'muted' }, text,
      short ? ` De export loopt van ${U.fmtDate(dataFirst)} tot ${U.fmtDate(dataLast)}: exporteer de Planner over die hele periode, of voeg toetsen hieronder toe.` : '');
  }

  function reviewCard(app, state) {
    const { engine, dataset: ds, config } = state;
    const classes = app.activeClasses();
    const outside = Object.values(ds.students).filter((st) => st.mapped_status !== 'mapped');
    const blocks = classes.map((c) => {
      const slots = slotText(config, c.class_id);
      const holidays = (config.exceptions || []).filter((x) => x.class_id === c.class_id && x.type === 'holiday').length;
      return h('section', { class: 'review-class' },
        h('h4', null, c.display_name || c.class_code),
        slots ? h('p', null, h('strong', null, 'Lesrooster: '), slots, holidays ? h('span', { class: 'muted' }, ` · ${holidays} vrije dagen`) : null)
          : h('div', { class: 'caveat' }, 'Geen lesrooster: alle inzendingen tellen als buiten de les. Zet de Planner-export neer.'),
        testsTable(app, c.class_id),
        studentsDetails(app, engine, ds, c.class_id));
    });
    return h('section', { class: 'card' },
      h('h3', null, 'Controleren'),
      h('p', { class: 'muted' }, 'Kijk de klassen en toetsen na en vul per toets de aankondigingsdatum in. Die staat niet in de Planner.'),
      plannerRangeNote(state),
      classes.length ? blocks : h('div', { class: 'caveat' }, 'Geen klascodes gevonden in de export (labels zoals 3NW2).'),
      outside.length ? h('p', { class: 'muted' }, `Niet in een klas: ${outside.map((st) => engine.displayName(st.student_id) + (st.labels.length ? ` (${st.labels.join(', ')})` : '')).join(', ')}.`) : null,
      classes.length ? h('div', { class: 'toolbar toolbar-end' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => app.navigate('class') }, 'Naar het klasoverzicht')) : null);
  }

  function privacyCard(app, state) {
    return h('section', { class: 'card privacy' },
      h('p', null, 'Alles blijft in deze browser. Leerlinggegevens verdwijnen wanneer je het tabblad sluit.'),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: !!state.persistConfig, onChange: (e) => app.setPersistConfig(e.target.checked) }),
        ' Lesrooster en toetsen onthouden in deze browser (zonder leerlinggegevens)'),
      h('div', { class: 'toolbar' },
        state.dataset ? h('button', { type: 'button', class: 'btn btn-danger', onClick: () => app.clearStudentData() }, 'Leerlinggegevens wissen') : null,
        (state.config.slots.length || state.config.evaluations.length) ? h('button', { type: 'button', class: 'btn btn-danger', onClick: () => {
          if (globalThis.confirm('Lesrooster, vrije dagen en toetsen wissen?')) app.resetSettings();
        } }, 'Lesrooster en toetsen wissen') : null));
  }

  function render(container, ctx) {
    const { state, app } = ctx;
    const root = h('div', { class: 'v-start' }, h('h2', null, 'Start'));
    if (!state.dataset) {
      root.append(h('p', { class: 'lead' }, 'Feedback op hoe leerlingen oefenen voor een toets: gespreid of op het laatste moment, in korte oefenmomenten of urenlang blokken.'));
      if (state.pendingPlanner) root.append(h('div', { class: 'caveat' }, `Planner "${state.pendingPlanner.fileName}" ingelezen. Zet nu de ZIP-export neer.`));
      root.append(dropZone(app, false), privacyCard(app, state));
    } else {
      root.append(summaryCard(state.dataset), reviewCard(app, state), dropZone(app, true), privacyCard(app, state));
    }
    container.appendChild(root);
  }

  DD.views = DD.views || {};
  DD.views.start = { render };
})(globalThis.DD = globalThis.DD || {});

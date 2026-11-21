/* Effectief leren programmeren - dashboard voor leraren — voorstelkaart "Lesrooster uit Planner".
   Gebruikt op Importeren en in Instellingen → Lesrooster. Toont alleen klascodes, tijden, vakken en toetstitels. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = (...a) => U.h(...a);
  const WD = ['', 'ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];

  function card(state, app) {
    const p = state.planner;
    if (!p) return null;
    const { proposal, selection } = p;
    const applyBtn = h('button', { type: 'button', class: 'btn btn-primary' });
    const sync = () => {
      let slots = 0, tests = 0, free = 0;
      proposal.classes.forEach((c) => {
        c.slots.forEach((s) => { if (selection.has(s.key)) slots++; });
        c.evaluations.forEach((e) => { if (selection.has(e.key)) tests++; });
      });
      proposal.holidays.forEach((x) => { if (selection.has(x.key)) free++; });
      const parts = [];
      if (slots) parts.push(`${slots} ${slots === 1 ? 'lesmoment' : 'lesmomenten'}`);
      if (tests) parts.push(`${tests} ${tests === 1 ? 'toets' : 'toetsen'}`);
      if (free) parts.push(`${free} ${free === 1 ? 'vrije dag' : 'vrije dagen'}`);
      applyBtn.disabled = !parts.length;
      applyBtn.textContent = parts.length ? `Overnemen: ${parts.join(', ')}` : 'Niets geselecteerd';
    };
    const toggle = (key, label, sub, title) => {
      const box = h('input', { type: 'checkbox', checked: selection.has(key), onChange: (e) => { if (e.target.checked) selection.add(key); else selection.delete(key); sync(); } });
      return h('label', { class: 'pl-item', title: title || null }, box, h('span', { class: 'pl-main' }, label), sub ? h('span', { class: 'pl-sub' }, sub) : null);
    };

    const classBlocks = proposal.classes.map((c) => h('div', { class: 'pl-class' },
      h('h4', null, String(c.code).toUpperCase()),
      c.slots.map((s) => toggle(s.key, `${WD[s.weekday]} ${s.start}–${s.end}`,
        [s.subjects.join(' · '), s.regular ? '' : 'onregelmatig'].filter(Boolean).join(' · '),
        `Gezien op ${s.dates.map((d) => U.fmtDateShort(d)).join(', ')}`)),
      c.evaluations.map((e) => toggle(e.key, `Toets ${U.fmtDateShort(e.date)}${e.start_time ? ' ' + e.start_time : ''}`, e.title))));

    const holidays = proposal.holidays.length
      ? h('div', { class: 'pl-class' }, h('h4', null, 'Vrije dagen'),
        proposal.holidays.map((x) => toggle(x.key, U.fmtDate(x.date), x.title)))
      : null;

    sync();
    applyBtn.addEventListener('click', () => app.applyPlanner());
    const range = proposal.firstDate ? `${U.fmtDate(proposal.firstDate)} – ${U.fmtDate(proposal.lastDate)}` : '';
    return h('section', { class: 'card pl-card', 'aria-labelledby': 'pl-title' },
      h('div', { class: 'pl-head' },
        h('h3', { id: 'pl-title' }, 'Lesrooster uit Planner'),
        range ? h('span', { class: 'muted' }, range) : null),
      h('div', { class: 'pl-grid' }, classBlocks, holidays),
      h('p', { class: 'muted pl-note' }, proposal.holidays.length
        ? 'Lesmomenten gelden elke week.'
        : 'Lesmomenten gelden elke week. Vakanties staan niet in deze export: voeg ze toe bij Afwijkingen.'),
      h('div', { class: 'toolbar' }, applyBtn,
        h('button', { type: 'button', class: 'btn', onClick: () => app.dismissPlanner() }, 'Negeren')));
  }

  /** Knop + verborgen bestandskiezer om een Planner-export te laden. */
  function pickButton(app, label) {
    const input = h('input', {
      type: 'file', accept: '.xlsx', class: 'sr-only',
      onChange: async (e) => {
        const f = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try { await app.importPlanner(f); } catch (err) { app.toast(String(err && err.message || err), 'error'); }
      }
    });
    return h('span', null, h('button', { type: 'button', class: 'btn', onClick: () => input.click() }, label || 'Uit Planner (.xlsx)'), input);
  }

  DD.plannerUI = { card, pickButton };
})(globalThis.DD = globalThis.DD || {});

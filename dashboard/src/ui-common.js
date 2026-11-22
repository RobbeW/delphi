/* Gedeelde weergave van de vijf signalen (klas- en leerlingscherm). */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;

  const pct = (x) => Math.round(x * 100) + ' %';
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

  /** Per signaal: titel, korte uitleg, waarde, toelichting en het label van het aandachtspunt. */
  const SIGNALS = [
    {
      key: 'spread', title: 'Spreiding', flagLabel: 'Weinig spreiding',
      help: 'Oefendagen buiten de les, weken met zo’n dag en de langste tussenpoos.',
      value: (s) => n(s.spread.outsideDays, 'dag', 'dagen'),
      sub: (s) => `buiten de les · ${n(s.spread.weeks, 'week', 'weken')}` + (s.spread.longestGap != null ? ` · langste pauze ${s.spread.longestGap} d` : '')
    },
    {
      key: 'interleave', title: 'Afwisseling', flagLabel: 'Vooral geblokt',
      help: 'Aandeel oefenmomenten met oefeningen uit minstens twee reeksen.',
      value: (s) => (s.interleave.sessions ? pct(s.interleave.share) : '—'),
      sub: (s) => `${s.interleave.mixed} van ${n(s.interleave.sessions, 'oefenmoment', 'oefenmomenten')}`
    },
    {
      key: 'solved', title: 'Opgelost', flagLabel: 'Niet teruggekeerd',
      help: 'Oefeningen voor het eerst correct in de periode, en oefeningen die op minstens twee dagen zijn ingediend.',
      value: (s) => String(s.solved.count),
      sub: (s) => `oefeningen · ${s.solved.returned} teruggekeerd`
    },
    {
      key: 'time', title: 'Oefentijd', flagLabel: '',
      help: 'Geschatte tijd op basis van inzendtijden.',
      value: (s) => `${s.time.totalMinutes} min`,
      sub: (s) => `${s.time.outsideMinutes} min buiten de les`
    },
    {
      key: 'leadUp', title: 'Aanloop', flagLabel: 'Vooral laatste 2 dagen',
      help: 'Aandeel inzendingen in de laatste twee dagen voor de toets.',
      value: (s) => (s.leadUp ? (s.submissions ? pct(s.leadUp.share) : '—') : '—'),
      sub: (s) => (s.leadUp ? `${s.leadUp.lastCount} in de laatste 2 dagen` : 'kies een toets')
    }
  ];

  const TIME_NOTE = 'De oefentijd is een schatting op basis van inzendtijden. Lezen, nadenken en oefenen zonder in te dienen zijn niet zichtbaar.';

  function signalDef(key) { return SIGNALS.find((x) => x.key === key); }

  function flagBadge(key) {
    return h('span', { class: 'badge badge-warn' }, signalDef(key).flagLabel);
  }

  /** Korte zin die de periode beschrijft. */
  function periodText(p) {
    if (!p) return '';
    const range = `${U.fmtDate(p.startDate)} t/m ${U.fmtDate(p.endDate)}`;
    if (!p.evaluation) return `Laatste ${DD.calendar.PARAMS.practice_window_days} dagen in de gegevens: ${range}`;
    return `${p.evaluation.title} op ${U.fmtDate(p.evaluation.date)} · ` +
      (p.announcementDate ? `van de aankondiging tot de toets: ${range}` : `${DD.calendar.PARAMS.evaluation_lookback_days} dagen voor de toets: ${range}`);
  }

  /** Meldingen over de gegevens die de cijfers beïnvloeden. */
  function periodCaveats(engine, classId, p) {
    const out = [];
    if (!engine.hasTimetable(classId)) out.push('Deze klas heeft geen lesrooster: alle inzendingen tellen als buiten de les. Zet de Planner-export neer op Start.');
    if (p.evaluation && !p.announcementDate) out.push('Deze toets heeft geen aankondigingsdatum: de periode is de 21 dagen voor de toets. Vul de datum in op Start.');
    const cov = engine.dataCoverage();
    if (cov.firstDate && cov.firstDate > p.startDate) out.push(`De gegevens beginnen pas op ${U.fmtDate(cov.firstDate)}, na het begin van de periode.`);
    return out.map((t) => h('div', { class: 'caveat' }, t));
  }

  function emptyState(text, label, onClick) {
    return h('div', { class: 'empty' }, h('p', null, text),
      label ? h('button', { type: 'button', class: 'btn btn-primary', onClick }, label) : null);
  }

  /** Gemeenschappelijke controle voor klas- en leerlingscherm; geeft null bij een lege toestand. */
  function guard(container) {
    const s = DD.state;
    if (!s.engine) { container.appendChild(emptyState('Zet eerst een export neer.', 'Naar Start', () => DD.app.navigate('start'))); return null; }
    if (!s.ui.classId) { container.appendChild(emptyState('Er is nog geen klas met leerlingen.', 'Naar Start', () => DD.app.navigate('start'))); return null; }
    return { engine: s.engine, classId: s.ui.classId, period: DD.app.currentPeriod() };
  }

  DD.ui = { SIGNALS, TIME_NOTE, signalDef, flagBadge, periodText, periodCaveats, emptyState, guard, pct };
})(globalThis.DD = globalThis.DD || {});

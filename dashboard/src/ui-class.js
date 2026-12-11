/* Klas: één rij per leerling, de vijf signalen als kolommen, aandachtspunten waar een drempel wordt overschreden. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;

  function render(container) {
    const root = h('div', { class: 'v-class' });
    container.appendChild(root);
    const g = DD.ui.guard(root);
    if (!g) return;
    const { engine, classId, period } = g;
    const cls = (DD.state.config.classes || []).find((c) => c.class_id === classId) || {};
    const className = cls.display_name || cls.class_code || '';
    const rows = engine.classSignals(classId, period);
    const sigs = DD.ui.SIGNALS.filter((d) => d.key !== 'leadUp' || period.evaluation);

    root.append(h('h2', null, `Klas ${className}`), h('p', { class: 'muted' }, DD.ui.periodText(period)));
    root.append(...DD.ui.periodCaveats(engine, classId, period));

    /* Hoeveel leerlingen per aandachtspunt */
    const counts = DD.analytics.FLAG_ORDER.filter((k) => k !== 'leadUp' || period.evaluation)
      .map((k) => ({ k, n: rows.filter((r) => r.signals.flags.includes(k)).length }));
    root.append(h('div', { class: 'flag-summary' },
      counts.map(({ k, n }) => h('div', { class: 'flag-count' + (n ? ' has-flags' : '') },
        h('strong', null, String(n)), ' ', DD.ui.signalDef(k).flagLabel.toLowerCase())),
      h('div', { class: 'flag-count' }, h('strong', null, String(rows.filter((r) => !r.signals.inactive && !r.signals.flags.length).length)), ' zonder aandachtspunt'),
      rows.some((r) => r.signals.inactive)
        ? h('div', { class: 'flag-count is-muted' }, h('strong', null, String(rows.filter((r) => r.signals.inactive).length)), ' zonder inzendingen') : null));

    const flaggedFirst = !!DD.state.ui.flaggedFirst;
    const sorted = rows.slice();
    // De rijen staan al op familienaam; de sortering is stabiel, dus binnen elke groep blijft die volgorde.
    if (flaggedFirst) sorted.sort((a, b) => b.signals.flags.length - a.signals.flags.length);
    const open = (id) => DD.app.navigate('student', { studentId: id });

    const table = h('table', { class: 'table signal-table' },
      h('thead', null, h('tr', null,
        h('th', null, 'Leerling'),
        sigs.map((d) => h('th', { title: d.help }, d.title)),
        h('th', null, 'Aandachtspunten'))),
      h('tbody', null, sorted.map((r) => {
        const s = r.signals;
        return h('tr', {
          class: 'clickable', tabindex: 0, role: 'link', 'aria-label': `Open ${r.name}`,
          onClick: () => open(r.student_id),
          onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(r.student_id); } }
        },
        h('td', { class: 'name' }, r.name),
        sigs.map((d) => h('td', { class: s[d.key] && s[d.key].flag ? 'is-flag' : null },
          h('div', { class: 'cell-value' }, d.value(s)), h('div', { class: 'cell-sub' }, d.sub(s)))),
        h('td', null, s.inactive ? h('span', { class: 'badge badge-muted' }, 'Geen inzendingen')
          : s.flags.length ? s.flags.map(DD.ui.flagBadge) : h('span', { class: 'muted' }, '—')));
      })));

    root.append(
      h('div', { class: 'toolbar' }, h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: flaggedFirst, onChange: (e) => DD.app.setState({ flaggedFirst: e.target.checked }) }),
        ' Leerlingen met aandachtspunten eerst'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn btn-primary', disabled: !rows.length,
          onClick: () => DD.views.student.printCards(engine, classId, className, period, rows.map((r) => r.student_id)) },
        'Klas-PDF afdrukken')),
      rows.length ? h('div', { class: 'table-wrap' }, table) : DD.ui.emptyState('Geen leerlingen in deze klas.'),
      h('p', { class: 'muted small' }, 'Klik op een leerling voor de details en de afdrukbare kaart. ' + DD.ui.TIME_NOTE),
      methodNote());
  }

  function methodNote() {
    const T = DD.analytics.THRESHOLDS;
    const P = DD.calendar.PARAMS;
    const pct = (x) => Math.round(x * 100) + ' %';
    return h('details', { class: 'method-note' }, h('summary', null, 'Hoe wordt dit berekend?'),
      h('ul', null,
        h('li', null, `Spreiding: dagen met een inzending buiten de lesmomenten. Aandachtspunt bij minder dan ${T.spreadMinDays} zulke dagen in een periode van minstens ${T.spreadMinWindowDays} dagen, of als ${pct(T.spreadTopDayShare)} van alle inzendingen op één dag valt.`),
        h('li', null, `Sessieduur: een oefenmoment is een reeks inzendingen op één dag zonder pauze langer dan ${P.cluster_gap_minutes} minuten. Het telt de tijd buiten de les, van ${P.pre_first_submission_allowance_minutes} minuten voor de eerste tot de laatste inzending. Aandachtspunt als een oefenmoment langer duurt dan ${T.sessionMaxMinutes} minuten (advies: 25 tot ${T.sessionMaxMinutes} minuten aan één stuk). Een kortere pauze zonder inzending is niet zichtbaar.`),
        h('li', null, `Opgelost: opgeloste oefeningen, per dag geteld zoals op de oefenkalender (een oefening die op een andere dag opnieuw opgelost wordt, telt opnieuw). Nieuw: voor het eerst correct in de periode. Herhaald: in de periode op minstens ${P.minimum_days_for_revisit} verschillende dagen ingediend, of al vóór de periode opgelost en in de periode opnieuw ingediend. Aandachtspunt als niets herhaald is bij minstens ${T.solvedMinForReturn} nieuwe oefeningen.`),
        h('li', null, `Oefentijd: per oefenmoment de tijd tussen de eerste en de laatste inzending, plus ${P.pre_first_submission_allowance_minutes} minuten.`),
        h('li', null, `Aanloop: aandeel inzendingen in de laatste ${T.leadUpLastDays} dagen voor de toets. Aandachtspunt vanaf ${pct(T.leadUpMaxShare)} (minstens ${T.minSubmissions} inzendingen).`)));
  }

  DD.views = DD.views || {};
  DD.views.class = { render };
})(globalThis.DD = globalThis.DD || {});

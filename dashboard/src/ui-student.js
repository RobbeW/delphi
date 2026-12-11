/* Dezelfde leerlingkaart op het scherm en op papier, afzonderlijk of per klas. */
(function (DD) {
  'use strict';
  const U = DD.util;
  const h = U.h;

  function signalCards(s) {
    return h('div', { class: 'signal-cards' }, DD.ui.SIGNALS.map((d) => {
      const flagged = s[d.key] && s[d.key].flag;
      return h('div', { class: 'card signal-card' + (flagged ? ' is-flag' : '') },
        h('div', { class: 'signal-title' }, d.title),
        h('div', { class: 'stat-value' }, d.value(s)),
        h('div', { class: 'stat-note' }, d.sub(s)),
        flagged ? DD.ui.flagBadge(d.key) : null);
    }));
  }

  /** Lange periodes tonen op papier de laatste acht weken. De signalen blijven over de hele periode gaan. */
  function calendar(s, p, forPrint) {
    const shortened = forPrint && s.days.length > 56;
    const days = shortened ? s.days.slice(-56) : s.days;
    if (!days.length) return null;
    const first = days[0].date;
    const lead = U.isoWeekday(first) - 1;
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h('div', { class: 'cal-day is-blank', 'aria-hidden': 'true' }));
    for (const d of days) {
      const total = d.inside + d.outside;
      const isTest = p.evaluation && d.date === p.evaluation.date;
      const isAnn = p.announcementDate && d.date === p.announcementDate;
      const label = `${U.fmtDate(d.date)}: ${total} inzendingen (${d.inside} tijdens de les, ${d.outside} erbuiten)` +
        (d.solved ? `, ${d.solved} ${d.solved === 1 ? 'oefening' : 'oefeningen'} opgelost` : '') + (d.isHoliday ? ', vrije dag' : '') + (isAnn ? ', aankondiging' : '');
      cells.push(h('div', {
        class: 'cal-day' + (d.isLessonDay ? ' is-lesson' : '') + (d.isHoliday ? ' is-holiday' : '') + (total ? ' has-work' : ''),
        title: label, 'aria-label': label
      },
      h('span', { class: 'cal-date' }, String(Number(d.date.slice(8)))),
      isAnn ? h('span', { class: 'cal-mark mark-ann' }, 'A') : null,
      isTest ? h('span', { class: 'cal-mark mark-test' }, 'T') : null,
      total ? h('span', { class: 'cal-count' }, String(total)) : null,
      total ? h('span', { class: 'cal-bar' },
        d.inside ? h('i', { class: 'in', style: `flex:${d.inside}` }) : null,
        d.outside ? h('i', { class: 'out', style: `flex:${d.outside}` }) : null) : null,
      d.solved ? h('span', { class: 'cal-solved' }, '✓' + d.solved) : null));
    }
    // De toetsdag zelf hoort niet bij de periode, maar staat als laatste cel op de kalender.
    if (p.evaluation && p.evaluation.date > days[days.length - 1].date) {
      cells.push(h('div', { class: 'cal-day is-test', title: `Toets op ${U.fmtDate(p.evaluation.date)}` },
        h('span', { class: 'cal-date' }, String(Number(p.evaluation.date.slice(8)))), h('span', { class: 'cal-mark mark-test' }, 'T')));
    }
    const totalSubmissions = days.reduce((n, d) => n + d.inside + d.outside, 0);
    const totalSolved = days.reduce((n, d) => n + d.solved, 0);
    return h('section', { class: 'card' },
      h('h3', null, 'Oefenkalender'),
      h('p', { class: 'cal-totals' },
        h('span', null, h('strong', null, String(totalSubmissions)), ' ', totalSubmissions === 1 ? 'inzending' : 'inzendingen'),
        h('span', null, h('strong', null, '✓' + totalSolved), ' ', totalSolved === 1 ? 'oefening opgelost' : 'oefeningen opgelost')),
      shortened ? h('p', { class: 'muted small' },
        `Laatste acht weken: ${U.fmtDate(first)} t/m ${U.fmtDate(days[days.length - 1].date)}. De signalen gelden voor de hele periode.`) : null,
      h('div', { class: 'cal-head', 'aria-hidden': 'true' }, ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].map((x) => h('span', null, x))),
      h('div', { class: 'cal-grid' }, cells),
      h('p', { class: 'legend' },
        h('span', null, h('i', { class: 'sw in' }), 'tijdens de les'),
        h('span', null, h('i', { class: 'sw out' }), 'buiten de les'),
        h('span', null, h('i', { class: 'sw lesson' }), 'lesdag'),
        h('span', null, '✓ oefeningen opgelost, ook herhaald'),
        h('span', null, 'A aankondiging · T toets')));
  }

  function feedbackCard(s) {
    const msgs = DD.feedback.select(s);
    return h('section', { class: 'card feedback' },
      h('h3', null, 'Feedback'),
      msgs.length ? msgs.map((m) => h('div', { class: 'feedback-item' }, h('p', null, m.text_nl), h('p', { class: 'muted small' }, m.evidence_nl)))
        : h('p', { class: 'muted' }, 'Geen inzendingen in deze periode, dus geen feedback.'));
  }

  function studentCard(engine, classId, className, period, studentId, forPrint = false) {
    const s = engine.signals(studentId, period);
    return h('article', { class: 'student-card' },
      h('header', { class: 'student-head' },
        h('h2', null, engine.displayName(studentId)),
        h('p', { class: 'muted' }, `Klas ${className} · ${DD.ui.periodText(period)}`)),
      ...DD.ui.periodCaveats(engine, classId, period),
      signalCards(s),
      h('div', { class: 'student-grid' }, calendar(s, period, forPrint), feedbackCard(s)),
      h('p', { class: 'muted small' }, `${s.submissions} inzendingen in deze periode. ${DD.ui.TIME_NOTE}`));
  }

  function printCards(engine, classId, className, period, studentIds, label = className) {
    if (!studentIds.length || document.body.classList.contains('printing-cards')) return;
    const pages = h('div', { class: 'print-cards' },
      studentIds.map((id) => studentCard(engine, classId, className, period, id, true)));
    const title = document.title;
    const selection = period.evaluation ? period.evaluation.title : 'Recente oefenperiode';
    function cleanup() {
      globalThis.removeEventListener('afterprint', cleanup);
      pages.remove();
      document.body.classList.remove('printing-cards');
      document.title = title;
    }

    document.body.appendChild(pages);
    document.body.classList.add('printing-cards');
    document.title = `Feedback - ${label} - ${selection}`;
    globalThis.addEventListener('afterprint', cleanup, { once: true });
    try {
      globalThis.print();
    } catch (error) {
      cleanup();
      DD.app.toast('Afdrukken is niet gelukt. Probeer het opnieuw.', 'error');
    }
  }

  function render(container) {
    const root = h('div', { class: 'v-student' });
    container.appendChild(root);
    const g = DD.ui.guard(root);
    if (!g) return;
    const { engine, classId, period } = g;
    const ids = engine.studentIds(classId);
    if (!ids.length) { root.append(DD.ui.emptyState('Geen leerlingen in deze klas.')); return; }
    const sid = ids.includes(DD.state.ui.studentId) ? DD.state.ui.studentId : ids[0];
    const i = ids.indexOf(sid);
    const cls = (DD.state.config.classes || []).find((c) => c.class_id === classId) || {};
    const className = cls.display_name || cls.class_code || '';
    const go = (id) => DD.app.setState({ studentId: id });

    root.append(
      h('div', { class: 'toolbar no-print' },
        h('button', { type: 'button', class: 'btn', disabled: i <= 0, onClick: () => go(ids[i - 1]), 'aria-label': 'Vorige leerling' }, '←'),
        h('select', { 'aria-label': 'Leerling', onChange: (e) => go(e.target.value) },
          ids.map((id) => h('option', { value: id, selected: id === sid }, engine.displayName(id)))),
        h('button', { type: 'button', class: 'btn', disabled: i >= ids.length - 1, onClick: () => go(ids[i + 1]), 'aria-label': 'Volgende leerling' }, '→'),
        h('span', { class: 'spacer' }),
        h('button', { type: 'button', class: 'btn btn-primary',
          onClick: () => printCards(engine, classId, className, period, [sid], engine.displayName(sid)) }, 'Afdrukken')),
      studentCard(engine, classId, className, period, sid));
  }

  DD.views = DD.views || {};
  DD.views.student = { render, printCards };
})(globalThis.DD = globalThis.DD || {});

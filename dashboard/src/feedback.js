/* Effectief leren programmeren - dashboard voor leraren — feedback.
 * Maximaal twee zinnen, één per signaal met een aandachtspunt (volgorde: aanloop, sessieduur, spreiding,
 * opgelost). Zonder aandachtspunt één bevestigende zin. Elke zin krijgt het getal waarop hij steunt. */
(function (DD) {
  'use strict';

  const TEXT = {
    leadUp: 'Het grootste deel van je oefenwerk viel in de laatste twee dagen voor de toets. Plan de volgende keer al oefenmomenten in de eerste week na de aankondiging.',
    spread: 'Je oefende buiten de les op weinig verschillende dagen. Korte oefenmomenten op meer dagen helpen je om de leerstof te onthouden.',
    sessionLength: 'Je oefende soms langer dan 50 minuten aan één stuk. Werk liever in oefenmomenten van 25 tot 50 minuten, met een pauze ertussen.',
    solved: 'Je loste oefeningen op, maar kwam er niet op terug. Probeer een opgeloste oefening een paar dagen later opnieuw zonder je oplossing te bekijken.',
    ok: 'Je oefende gespreid over meerdere dagen, in oefenmomenten van hoogstens 50 minuten. Ga zo door.'
  };

  const pct = (x) => Math.round(x * 100) + ' %';
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

  function evidence(key, s) {
    const U = DD.util;
    switch (key) {
      case 'leadUp':
        return `${s.leadUp.lastCount} van je ${s.submissions} inzendingen (${pct(s.leadUp.share)}) vallen in de laatste twee dagen voor de toets.`;
      case 'spread':
        return s.spread.reason === 'oneDay'
          ? `${s.spread.topDayCount} van je ${s.submissions} inzendingen (${pct(s.spread.topDayShare)}) vallen op ${U.fmtDate(s.spread.topDay)}.`
          : `Buiten de les diende je in op ${n(s.spread.outsideDays, 'dag', 'dagen')} in deze periode.`;
      case 'sessionLength':
        return `${s.sessionLength.longSessions} van je ${n(s.sessionLength.sessions, 'oefenmoment', 'oefenmomenten')} buiten de les duurde langer dan 50 minuten; het langste ${s.sessionLength.longestMinutes} minuten.`;
      case 'solved':
        return `${n(s.solved.count, 'nieuwe oefening', 'nieuwe oefeningen')} opgelost, maar geen enkele oefening herhaald op een andere dag.`;
      default:
        return `Buiten de les oefende je op ${n(s.spread.outsideDays, 'dag', 'dagen')}` +
          (s.sessionLength.longestMinutes != null ? `; je langste oefenmoment duurde ${s.sessionLength.longestMinutes} minuten.` : '.');
    }
  }

  /** signals (DD.analytics) -> [{key, text_nl, evidence_nl}], hoogstens twee. */
  function select(signals) {
    if (!signals || signals.inactive) return [];
    const keys = signals.flags.length ? signals.flags.slice(0, 2) : ['ok'];
    return keys.map((key) => ({ key, text_nl: TEXT[key], evidence_nl: evidence(key, signals) }));
  }

  DD.feedback = { select, TEXT };
})(globalThis.DD = globalThis.DD || {});

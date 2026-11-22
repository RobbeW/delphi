/* Effectief leren programmeren - dashboard voor leraren — feedback.
 * Maximaal twee zinnen, één per signaal met een aandachtspunt (volgorde: aanloop, spreiding, afwisseling,
 * opgelost). Zonder aandachtspunt één bevestigende zin. Elke zin krijgt het getal waarop hij steunt. */
(function (DD) {
  'use strict';

  const TEXT = {
    leadUp: 'Het grootste deel van je oefenwerk viel in de laatste twee dagen voor de toets. Plan de volgende keer al oefenmomenten in de eerste week na de aankondiging.',
    spread: 'Je oefende buiten de les op weinig verschillende dagen. Korte oefenmomenten op meer dagen helpen je om de leerstof te onthouden.',
    interleave: 'Je werkte meestal aan één reeks tegelijk. Wissel binnen een oefenmoment af tussen oefeningen uit verschillende reeksen.',
    solved: 'Je loste oefeningen op, maar kwam er niet op terug. Probeer een opgeloste oefening een paar dagen later opnieuw zonder je oplossing te bekijken.',
    ok: 'Je oefende gespreid over meerdere dagen en wisselde af tussen reeksen. Ga zo door.'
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
      case 'interleave':
        return `${s.interleave.mixed} van je ${n(s.interleave.sessions, 'oefenmoment', 'oefenmomenten')} had oefeningen uit meer dan één reeks.`;
      case 'solved':
        return `${n(s.solved.count, 'oefening', 'oefeningen')} opgelost, geen enkele op een latere dag opnieuw ingediend.`;
      default:
        return `Buiten de les oefende je op ${n(s.spread.outsideDays, 'dag', 'dagen')}; ${s.interleave.mixed} van ${n(s.interleave.sessions, 'oefenmoment', 'oefenmomenten')} was afwisselend.`;
    }
  }

  /** signals (DD.analytics) -> [{key, text_nl, evidence_nl}], hoogstens twee. */
  function select(signals) {
    if (!signals) return [];
    const keys = signals.flags.length ? signals.flags.slice(0, 2) : ['ok'];
    return keys.map((key) => ({ key, text_nl: TEXT[key], evidence_nl: evidence(key, signals) }));
  }

  DD.feedback = { select, TEXT };
})(globalThis.DD = globalThis.DD || {});

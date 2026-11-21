/* Effectief leren programmeren - dashboard voor leraren — formatieve feedback (CONTRACTS §5, spec feedback.example_rules).
 * Maximaal twee boodschappen, gebaseerd op datums, terugkeren naar oefeningen en lescontext;
 * nooit op aantallen inzendingen als volume, nooit op (geschatte) minuten. */
(function (DD) {
  'use strict';

  const TEXT = {
    distributed_practice: 'Je diende oefeningen in op verschillende dagen en in meerdere weken. Dat biedt kansen om de leerstof telkens opnieuw toe te passen.',
    single_day_concentration: 'Je inzendingen zijn sterk geconcentreerd op één dag. Spreid een volgende oefenreeks over meerdere dagen om de leerstof later opnieuw op te halen.',
    revisit_opportunity: 'Je loste deze oefening al op. Probeer later een verwante oefening zonder je eerdere oplossing te bekijken.',
    ahead_of_evaluation: 'De evaluatie komt dichterbij. Er zijn nog dagen waarop je eerder gemaakte oefeningen opnieuw kunt proberen.',
    unknown_context: 'De gegevens tonen wanneer oefeningen werden ingediend, maar niet wanneer of hoelang je daadwerkelijk studeerde.',
    practice_started_after_announcement: 'Sinds de aankondiging van de toets zijn op meerdere dagen programmeeroefeningen ingediend. Opnieuw oefenen op een latere dag biedt kansen om kennis op te halen.',
    late_recorded_activity_only: 'In deze gegevens verschijnt je oefenactiviteit vooral kort voor de toets. Overweeg bij een volgende evaluatie enkele oefenmomenten vroeger te spreiden.',
    outside_vs_lesson_practice: 'Je oefende zowel tijdens de lesmomenten als daarbuiten. Buiten de geplande lessen zien we op enkele dagen inzendingen; andere manieren waarop je studeerde zijn niet zichtbaar.',
    unfinished_revisit: 'Je keerde op een latere dag terug naar een oefening die nog niet correct was. Dat laat zien dat je de oplossing opnieuw probeerde te verbeteren.',
    first_correct_across_contexts: 'Je begon aan een oefening buiten de geplande les en kreeg ze later tijdens de les correct. Dit toont een vervolg in je oefentraject, niet waar al het denkwerk gebeurde.',
    report_short_practice_spread: 'Buiten de geplande lessen zijn slechts op enkele dagen inzendingen geregistreerd. Een volgende keer kun je eerder in de periode een al opgeloste oefening opnieuw proberen zonder de uitwerking te bekijken.'
  };
  const ACTIVITY_SPAN_CAVEAT = 'De geschatte activiteitsspanne is berekend uit de tijdstippen van inzendingen en een veronderstelde leestijd. Dit is geen meting van je studietijd.';

  /* Heuristic thresholds (documented in the methodology view; not validated cut-offs). */
  const T = {
    minWindowDaysForConcentration: 7,   // window must span at least a week to be "informative"
    concentrationShare: 0.6,            // ≥ 60 % of the window's submissions on one date
    minAttemptsForConcentration: 3,     // a single stray submission is not a pattern
    revisitObservationDays: 7,          // accepted ≥ 7 days before window end = "sufficiently observed later window"
    recentDays: 7,                      // "recent days" before today for ahead_of_evaluation
    minElapsedForAhead: 10,             // window must have run ≥ 10 days before calling practice "only recent"
    fewDaysMax: 2                       // "slechts op enkele dagen" = 1 or 2 dates
  };

  /* Priority (first match wins per group, max two messages overall):
   *  Evaluation group (only with evaluationAnalysis; at most one):
   *    1 ahead_of_evaluation  2 late_recorded_activity_only  3 practice_started_after_announcement
   *    4 report_short_practice_spread
   *  General group:
   *    5 single_day_concentration  6 distributed_practice  7 unfinished_revisit
   *    8 first_correct_across_contexts  9 revisit_opportunity  10 outside_vs_lesson_practice
   *  Limitation: 11 unknown_context — when it applies it always takes the last free slot (replacing the
   *  second message if needed), so a missing timetable or left-censored export is never hidden. */
  const ORDER = [
    'ahead_of_evaluation', 'late_recorded_activity_only', 'practice_started_after_announcement',
    'report_short_practice_spread', 'single_day_concentration', 'distributed_practice', 'unfinished_revisit',
    'first_correct_across_contexts', 'revisit_opportunity', 'outside_vs_lesson_practice', 'unknown_context'
  ];
  const EVAL_GROUP = new Set(ORDER.slice(0, 4));

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function select(summary, options) {
    const U = DD.util;
    const o = options || {};
    const ea = o.evaluationAnalysis || null;
    const titleOf = typeof o.exerciseTitle === 'function' ? o.exerciseTitle : (id) => id;
    if (!summary) return [];
    const s = summary;
    const w = s.window || {};
    const pd = s.practiceDays.total;
    const rules = {};

    /* ---- evaluation-related context ---- */
    let ew = null, ann = null, evStart = null, evEnd = null, lmStart = null, evDays = [];
    if (ea && ea.window) {
      ew = ea.window;
      ann = ew.announcement || null;
      const main = ew.report || ew.lookback;
      if (main) {
        evStart = main.startDate;
        evEnd = main.endDate;
        evDays = pd.filter((d) => d >= evStart && d <= evEnd);
      }
      lmStart = ea.lastMinute ? ea.lastMinute.startDate : null;
    }
    const strictDays = () => {
      if (!ann || !evEnd) return [];
      const out = evDays.filter((d) => d > ann.date);
      const firstStrict = s.announcement && s.announcement.firstStrictPostMs;
      if (!ann.dateOnly && firstStrict != null && U.localDate(firstStrict) === ann.date) out.unshift(ann.date);
      return out;
    };

    if (ea && ea.future && evDays.length) {
      const today = ea.today || U.todayDate();
      const recentFrom = U.addDays(today, -(T.recentDays - 1));
      if (ea.elapsedDays >= T.minElapsedForAhead && ea.remainingDays > 0 && evDays.every((d) => d >= recentFrom)) {
        rules.ahead_of_evaluation = `Evaluatie op ${U.fmtDate(ea.evaluation.date)}: nog ${plural(ea.remainingDays, 'kalenderdag', 'kalenderdagen')} in de periode. ` +
          `Inzendingen tot nu toe op ${plural(evDays.length, 'dag', 'dagen')}, allemaal sinds ${U.fmtDate(recentFrom)}.`;
      }
    }
    if (ea && !ea.future && ann && !ea.leftCensored && evDays.length && lmStart && lmStart > evStart &&
        evDays.every((d) => d >= lmStart)) {
      rules.late_recorded_activity_only = `Alle ${plural(evDays.length, 'oefendag', 'oefendagen')} sinds de aankondiging op ${U.fmtDate(ann.date)} ` +
        `vallen in de laatste dagen voor de toets (vanaf ${U.fmtDate(lmStart)}).`;
    }
    if (ea && ann && !ea.leftCensored) {
      const sd = strictDays();
      if (sd.length >= 2) {
        rules.practice_started_after_announcement = `Na de aankondiging op ${U.fmtDate(ann.date)} zijn inzendingen geregistreerd op ${sd.length} verschillende dagen` +
          (ann.dateOnly ? ' (de dag van de aankondiging zelf niet meegeteld).' : '.');
      }
    }
    if (ea && ann && !ea.future && s.timetableKnown) {
      const out = new Set(s.practiceDays.outside);
      const sdOut = strictDays().filter((d) => out.has(d));
      if (sdOut.length >= 1 && sdOut.length <= T.fewDaysMax) {
        rules.report_short_practice_spread = `Na de aankondiging op ${U.fmtDate(ann.date)} zijn buiten geplande lesmomenten inzendingen geregistreerd op ${plural(sdOut.length, 'dag', 'dagen')}` +
          (ann.dateOnly ? ' (de dag van de aankondiging zelf niet meegeteld).' : '.');
      }
    }

    /* ---- general rules ---- */
    const windowDays = w.startDate && w.endDate ? U.daysBetween(w.startDate, w.endDate) + 1 : 0;
    if (s.dailyRows.length && s.attempts.total >= T.minAttemptsForConcentration && windowDays >= T.minWindowDaysForConcentration) {
      let top = s.dailyRows[0];
      for (const r of s.dailyRows) if (r.attempts > top.attempts) top = r;
      if (top.attempts / s.attempts.total >= T.concentrationShare && !top.isLessonDay) {
        rules.single_day_concentration = `${top.attempts} van de ${s.attempts.total} inzendingen in deze periode vallen op ${U.fmtDate(top.date)}, ` +
          `een dag zonder gepland lesmoment; er zijn inzendingen op ${plural(pd.length, 'dag', 'dagen')}.`;
      }
    }
    const weeksWithPractice = (s.isoWeeks || []).filter((x) => x.practiceDays > 0).length;
    if (pd.length >= 3 && weeksWithPractice >= 2) {
      rules.distributed_practice = `Inzendingen op ${pd.length} verschillende dagen, verspreid over ${weeksWithPractice} kalenderweken ` +
        `(${U.fmtDate(s.firstPracticeDate)} tot ${U.fmtDate(s.lastPracticeDate)}).`;
    }
    if (s.resumedWhileUnfinished.length) {
      const n = s.resumedWhileUnfinished.length;
      rules.unfinished_revisit = `${plural(n, 'oefening werd', 'oefeningen werden')} op minstens twee verschillende dagen ingediend ` +
        `voordat ze voor het eerst correct waren in de beschikbare gegevens, of ze zijn nog niet correct in de gegevens.`;
    }
    const cross = s.crossContext.filter((c) => c.kind === 'outside_then_accepted_inside' && s.newlyAccepted.inside.includes(c.exercise_id));
    if (cross.length) {
      rules.first_correct_across_contexts = `${plural(cross.length, 'oefening werd', 'oefeningen werden')} eerst buiten geplande lesmomenten ingediend ` +
        `en voor het eerst correct (in de beschikbare gegevens) tijdens een gepland lesmoment, bv. ${titleOf(cross[0].exercise_id)}.`;
    }
    if (w.endDate) {
      const limit = U.addDays(w.endDate, -T.revisitObservationDays);
      const later = new Set(s.laterReviewAfterSuccess);
      let pick = null;
      for (const r of s.dailyRows) {
        if (r.date > limit) break;
        const id = r.newlyAcceptedIds.find((x) => !later.has(x));
        if (id) { pick = { id, date: r.date }; break; }
      }
      if (pick) {
        rules.revisit_opportunity = `${titleOf(pick.id)} was voor het eerst correct in de beschikbare gegevens op ${U.fmtDate(pick.date)} ` +
          `en werd daarna niet opnieuw ingediend tot en met ${U.fmtDate(w.endDate)}.`;
      }
    }
    if (s.timetableKnown && s.practiceDays.inside.length && s.practiceDays.outside.length) {
      rules.outside_vs_lesson_practice = `${plural(s.practiceDays.inside.length, 'dag', 'dagen')} met inzendingen tijdens geplande lessen en ` +
        `${plural(s.practiceDays.outside.length, 'dag', 'dagen')} met inzendingen buiten geplande lesmomenten.`;
    }
    if (!s.timetableKnown || (ea && ea.leftCensored)) {
      const parts = [];
      if (!s.timetableKnown) {
        parts.push(s.attempts.total
          ? `Voor ${s.attempts.unknown} van de ${s.attempts.total} inzendingen is de lescontext onbekend (geen lesrooster of klaskoppeling).`
          : 'Er is geen lesrooster of klaskoppeling bekend; de lescontext is onbekend.');
      }
      if (ea && ea.leftCensored) {
        parts.push(ann ? `De gegevens dekken niet de volledige periode sinds de aankondiging op ${U.fmtDate(ann.date)}.`
                       : 'De gegevens dekken niet de volledige periode voor de evaluatie.');
      }
      rules.unknown_context = parts.join(' ');
    }

    /* ---- selection ---- */
    const chosen = [];
    let evalTaken = false, spreadTaken = false;
    for (const id of ORDER) {
      if (id === 'unknown_context' || !(id in rules)) continue;
      if (EVAL_GROUP.has(id)) { if (evalTaken) continue; evalTaken = true; }
      if (id === 'single_day_concentration' || id === 'distributed_practice') { if (spreadTaken) continue; spreadTaken = true; }
      chosen.push(id);
      if (chosen.length === 2) break;
    }
    if ('unknown_context' in rules) {
      if (chosen.length === 2) chosen[1] = 'unknown_context'; else chosen.push('unknown_context');
    }
    return chosen.map((id) => ({ rule_id: id, text_nl: TEXT[id], evidence_nl: rules[id] }));
  }

  DD.feedback = { select, ACTIVITY_SPAN_CAVEAT, TEXT, ORDER, THRESHOLDS: T };
})(globalThis.DD = globalThis.DD || {});

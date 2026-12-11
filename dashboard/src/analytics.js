/* Effectief leren programmeren - dashboard voor leraren — analysemotor.
 * Berekent per leerling de vijf signalen uit de README: spreiding, sessieduur, opgelost, oefentijd en aanloop.
 * Oefentijd is een schatting op basis van inzendtijden. */
(function (DD) {
  'use strict';

  /** Drempels voor de aandachtspunten (README, "De vijf signalen"). */
  const THRESHOLDS = Object.freeze({
    spreadMinDays: 3,           // minder oefendagen buiten de les dan dit ...
    spreadMinWindowDays: 7,     // ... in een periode van minstens zoveel dagen
    spreadTopDayShare: 0.6,     // of minstens dit aandeel van alle inzendingen op één dag
    minSubmissions: 5,          // minimum aantal inzendingen voor een aandeelregel
    sessionMaxMinutes: 50,      // advies: 25 tot 50 minuten aan één stuk; langer = blokken
    solvedMinForReturn: 5,      // minstens zoveel nieuw opgelost en geen enkele herhaald
    leadUpLastDays: 2,          // laatste dagen voor de toets
    leadUpMaxShare: 0.5         // aandeel inzendingen in die laatste dagen
  });
  /** Volgorde waarin aandachtspunten tot feedback leiden. */
  const FLAG_ORDER = ['leadUp', 'sessionLength', 'spread', 'solved'];
  const NO_LESSONS = Object.freeze({ known: false, intervals: [], exceptions: [] });

  function lowerBound(arr, target) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].ms < target) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /** Naam zoals op een klaslijst: familienaam eerst ("Wouters Anna"). Zonder familienaam de volledige naam. */
  function displayName(st) {
    if (!st) return '';
    const last = String(st.last_name || '').trim(), first = String(st.first_name || '').trim();
    if (last) return [last, first].filter(Boolean).join(' ');
    return String(st.name || first || st.username || st.student_id || '');
  }

  /** Volgorde van leerlingen: familienaam, dan voornaam. Zonder familienaam telt de volledige naam.
   * Een familienaam als "Van den Berghe" staat bij de V, zoals in Smartschool. */
  const collator = new Intl.Collator('nl', { sensitivity: 'base', numeric: true });
  function compareStudents(a, b) {
    const key = (st) => [String((st && st.last_name) || '').trim() || displayName(st), String((st && st.first_name) || '').trim(), displayName(st)];
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) { const c = collator.compare(ka[i], kb[i]); if (c) return c; }
    const ia = String((a && a.student_id) || ''), ib = String((b && b.student_id) || '');
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }

  function createEngine(dataset, config, options) {
    const U = DD.util;
    const CAL = DD.calendar;
    const opts = options || {};
    const ds = dataset || { attempts: [], students: {}, exercises: {}, validation: {} };
    const cfg = config || CAL.defaultConfig();
    // opts.params overschrijft de vaste parameters; alleen bedoeld voor tests.
    const P = Object.assign({}, CAL.PARAMS, opts.params || {});
    const students = ds.students || {};
    const exercises = ds.exercises || {};

    const rawByStudent = new Map();
    for (const a of ds.attempts || []) {
      if (!rawByStudent.has(a.student_id)) rawByStudent.set(a.student_id, []);
      rawByStudent.get(a.student_id).push(a);
    }
    for (const list of rawByStudent.values()) list.sort((x, y) => x.ms - y.ms || String(x.submission_id).localeCompare(String(y.submission_id)));

    const cache = { lessons: new Map(), attempts: new Map(), sessions: new Map(), firstAccepted: new Map(), signals: new Map(), ids: new Map(), weeks: new Map(), ranges: new Map() };
    const isoWeek = (d) => { let w = cache.weeks.get(d); if (!w) { w = U.isoWeek(d); cache.weeks.set(d, w); } return w; };
    const dateRange = (a, b) => { const k = a + '|' + b; let r = cache.ranges.get(k); if (!r) { r = U.dateRange(a, b); cache.ranges.set(k, r); } return r; };

    function classOf(studentId) {
      const st = students[studentId];
      if (!st || st.mapped_status !== 'mapped' || !st.class_ids || !st.class_ids.length) return null;
      return st.class_ids[0];
    }

    function studentIds(classId) {
      if (cache.ids.has(classId)) return cache.ids.get(classId);
      const ids = Object.keys(students).filter((id) => classOf(id) === classId && !students[id].excluded);
      ids.sort((a, b) => compareStudents(students[a], students[b]));
      cache.ids.set(classId, ids);
      return ids;
    }

    /** Heeft deze klas een lesrooster? Zonder rooster telt alles als buiten de les. */
    function hasTimetable(classId) {
      return !!classId && (cfg.slots || []).some((s) => s.class_id === classId);
    }

    function lessonInfo(classId, date) {
      if (classId == null) return NO_LESSONS;
      const key = classId + '|' + date;
      let info = cache.lessons.get(key);
      if (!info) { info = CAL.lessonIntervals(cfg, classId, date) || NO_LESSONS; cache.lessons.set(key, info); }
      return info;
    }

    function insideSeconds(classId, date, startMs, endMs) {
      if (!(endMs > startMs)) return 0;
      let s = 0;
      for (const [a, b] of lessonInfo(classId, date).intervals) s += Math.max(0, Math.min(b, endMs) - Math.max(a, startMs));
      return s / 1000;
    }

    /** Alle inzendingen van een leerling, met lescontext ('inside' | 'outside'). */
    function attempts(studentId) {
      let list = cache.attempts.get(studentId);
      if (list) return list;
      const classId = classOf(studentId);
      list = (rawByStudent.get(studentId) || []).map((a) => {
        const date = a.local_date || U.localDate(a.ms);
        let context = 'outside';
        for (const [s, e] of lessonInfo(classId, date).intervals) if (a.ms >= s && a.ms < e) { context = 'inside'; break; }
        return Object.assign({}, a, { local_date: date, context });
      });
      cache.attempts.set(studentId, list);
      return list;
    }

    /** Eerste correcte inzending per oefening, over de volledige geschiedenis. */
    function firstAccepted(studentId) {
      let m = cache.firstAccepted.get(studentId);
      if (m) return m;
      m = new Map();
      for (const a of attempts(studentId)) if (a.status === 'accepted' && !m.has(a.exercise_id)) m.set(a.exercise_id, a.ms);
      cache.firstAccepted.set(studentId, m);
      return m;
    }

    /** Sessies: inzendingen op dezelfde dag zonder pauze langer dan cluster_gap_minutes. */
    function sessions(studentId) {
      let list = cache.sessions.get(studentId);
      if (list) return list;
      const gapMs = P.cluster_gap_minutes * 60000;
      list = [];
      let cur = null;
      for (const a of attempts(studentId)) {
        if (!cur || a.local_date !== cur.date || a.ms - cur.lastMs > gapMs) {
          cur = { date: a.local_date, firstMs: a.ms, lastMs: a.ms, count: 0 };
          list.push(cur);
        }
        cur.lastMs = a.ms;
        cur.count++;
      }
      cache.sessions.set(studentId, list);
      return list;
    }

    /** Periode rond een toets (of de laatste dagen in de gegevens zonder toets). */
    function period(evaluation) {
      if (evaluation && evaluation.date) {
        const ew = CAL.evaluationWindow(evaluation);
        if (ew.window) return Object.assign({}, ew.window, { evaluation, announcementDate: ew.announcement ? ew.announcement.date : null });
      }
      const days = P.practice_window_days;
      const lastDate = dataCoverage().lastDate || U.todayDate();
      return Object.assign(CAL.reportWindow({
        startDate: U.addDays(lastDate, -(days - 1)), endDate: lastDate,
        label_nl: `Laatste ${days} dagen in de gegevens`
      }), { evaluation: null, announcementDate: null });
    }

    function signals(studentId, p) {
      const key = studentId + '|' + p.startMs + '|' + p.endMs + '|' + (p.evaluation ? p.evaluation.date : '');
      if (cache.signals.has(key)) return cache.signals.get(key);
      const res = computeSignals(studentId, p);
      cache.signals.set(key, res);
      return res;
    }

    function computeSignals(studentId, p) {
      const T = THRESHOLDS;
      const classId = classOf(studentId);
      const all = attempts(studentId);
      const win = all.slice(lowerBound(all, p.startMs), lowerBound(all, p.endMs));
      const windowDays = U.daysBetween(p.startDate, p.endDate) + 1;

      /* per dag: inzendingen en opgeloste oefeningen. Opgelost telt elke oefening met een correcte inzending
         die dag, één keer per dag, ook als ze al eerder opgelost was: herhalen en opnieuw maken telt mee. */
      const dayMap = new Map();
      const exDates = new Map();
      for (const a of win) {
        let d = dayMap.get(a.local_date);
        if (!d) dayMap.set(a.local_date, (d = { date: a.local_date, inside: 0, outside: 0, solvedIds: new Set() }));
        d[a.context]++;
        if (a.status === 'accepted') d.solvedIds.add(a.exercise_id);
        if (!exDates.has(a.exercise_id)) exDates.set(a.exercise_id, new Set());
        exDates.get(a.exercise_id).add(a.local_date);
      }

      /* 1. spreiding */
      const outDays = [...dayMap.values()].filter((d) => d.outside > 0).map((d) => d.date).sort();
      const weeks = new Set(outDays.map(isoWeek));
      let longestGap = null;
      for (let i = 1; i < outDays.length; i++) longestGap = Math.max(longestGap || 0, U.daysBetween(outDays[i - 1], outDays[i]));
      let topDay = null;
      for (const d of dayMap.values()) if (!topDay || d.inside + d.outside > topDay.inside + topDay.outside) topDay = d;
      const topDayCount = topDay ? topDay.inside + topDay.outside : 0;
      const topDayShare = win.length ? topDayCount / win.length : 0;
      const fewDays = windowDays >= T.spreadMinWindowDays && outDays.length < T.spreadMinDays;
      const oneDay = win.length >= T.minSubmissions && topDayShare >= T.spreadTopDayShare;
      const spread = {
        outsideDays: outDays.length, weeks: weeks.size, longestGap,
        topDay: topDay ? topDay.date : null, topDayCount, topDayShare,
        flag: fewDays || oneDay, reason: fewDays ? 'fewDays' : oneDay ? 'oneDay' : null
      };

      /* 2 en 4. sessieduur en oefentijd: per sessie laatste - eerste inzending + aanloop, geknipt op dag en periode.
         Voor de sessieduur telt alleen de tijd buiten de les: wat de leerling zelf aan één stuk deed. */
      const sess = sessions(studentId).filter((s) => s.date >= p.startDate && s.date <= p.endDate);
      const allowMs = P.pre_first_submission_allowance_minutes * 60000;
      let totalSec = 0, insideSec = 0;
      const ownMinutes = [];
      for (const s of sess) {
        const start = Math.max(s.firstMs - allowMs, U.startOfDay(s.date), p.startMs);
        const end = Math.min(s.lastMs, p.endMs);
        if (!(end > start)) continue;
        const sec = (end - start) / 1000;
        const inside = insideSeconds(classId, s.date, start, end);
        totalSec += sec;
        insideSec += inside;
        // Eigen oefenmoment: vooral buiten de les. Een aanloop die net voor de les begint, telt niet mee.
        if (sec - inside > inside) ownMinutes.push((sec - inside) / 60);
      }
      const time = {
        totalMinutes: Math.round(totalSec / 60), insideMinutes: Math.round(insideSec / 60), outsideMinutes: Math.round((totalSec - insideSec) / 60),
        totalSeconds: totalSec, insideSeconds: insideSec, outsideSeconds: totalSec - insideSec
      };
      const longSessions = ownMinutes.filter((m) => m > T.sessionMaxMinutes).length;
      const sessionLength = {
        sessions: ownMinutes.length, longSessions,
        longestMinutes: ownMinutes.length ? Math.round(Math.max(...ownMinutes)) : null,
        medianMinutes: ownMinutes.length ? Math.round(U.median(ownMinutes)) : null,
        flag: longSessions > 0
      };

      /* 3. opgelost */
      const solvedIds = [];
      const firstOk = firstAccepted(studentId);
      for (const [id, ms] of firstOk) {
        if (ms >= p.startMs && ms < p.endMs) solvedIds.push(id);
      }
      /* Herhaald: in de periode op minstens minimum_days_for_revisit dagen ingediend, of al vóór de periode
         opgelost en in de periode opnieuw ingediend (bv. een oefening uit de les die de leerling herneemt). */
      const repeatedIds = [...exDates].filter(([id, dates]) =>
        dates.size >= P.minimum_days_for_revisit || (firstOk.has(id) && firstOk.get(id) < p.startMs)).map(([id]) => id);
      const solved = {
        count: solvedIds.length, repeated: repeatedIds.length, attempted: exDates.size,
        solvedIds: solvedIds.sort(), repeatedIds: repeatedIds.sort(),
        flag: solvedIds.length >= T.solvedMinForReturn && repeatedIds.length === 0
      };


      /* 5. aanloop (alleen met toets) */
      let leadUp = null;
      if (p.evaluation) {
        const lastFrom = U.addDays(p.evaluation.date, -T.leadUpLastDays);
        const lastCount = win.filter((a) => a.local_date >= lastFrom).length;
        const share = win.length ? lastCount / win.length : 0;
        leadUp = {
          announced: !!p.announcementDate, outsideDays: outDays.length, lastFrom, lastCount, share,
          flag: win.length >= T.minSubmissions && share >= T.leadUpMaxShare
        };
      }

      const days = dateRange(p.startDate, p.endDate).map((date) => {
        const d = dayMap.get(date);
        const info = lessonInfo(classId, date);
        return {
          date, inside: d ? d.inside : 0, outside: d ? d.outside : 0, solved: d ? d.solvedIds.size : 0,
          isLessonDay: info.intervals.length > 0,
          isHoliday: (info.exceptions || []).some((x) => x.type === 'holiday')
        };
      });

      // Totaal zoals op de oefenkalender: per dag elke opgeloste oefening, ook herhaalde.
      solved.total = days.reduce((t, d) => t + d.solved, 0);

      const parts = { spread, sessionLength, solved, time, leadUp };
      // Zonder inzendingen is er niets om feedback op te geven: geen aandachtspunten.
      const inactive = win.length === 0;
      if (inactive) for (const k of FLAG_ORDER) if (parts[k]) parts[k].flag = false;
      const flags = FLAG_ORDER.filter((k) => parts[k] && parts[k].flag);
      return Object.assign(parts, {
        student_id: studentId, class_id: classId, period: p, submissions: win.length, inactive,
        timetableKnown: hasTimetable(classId), flags, days
      });
    }

    function classSignals(classId, p) {
      return studentIds(classId).map((id) => ({ student_id: id, name: displayName(students[id]) || id, signals: signals(id, p) }));
    }

    function dataCoverage() {
      const v = ds.validation || {};
      const atts = ds.attempts || [];
      let first = v.firstEventMs, last = v.lastEventMs;
      if (first == null && atts.length) first = atts.reduce((m, a) => Math.min(m, a.ms), Infinity);
      if (last == null && atts.length) last = atts.reduce((m, a) => Math.max(m, a.ms), -Infinity);
      return { firstDate: first == null ? null : U.localDate(first), lastDate: last == null ? null : U.localDate(last) };
    }

    return {
      config: cfg, dataset: ds, params: P,
      classOf, studentIds, hasTimetable, attempts, sessions, period, signals, classSignals, dataCoverage,
      displayName: (id) => displayName(students[id]) || id,
      exerciseTitle: (id) => (exercises[id] && exercises[id].title) || id
    };
  }

  DD.analytics = { createEngine, compareStudents, THRESHOLDS, FLAG_ORDER };
})(globalThis.DD = globalThis.DD || {});

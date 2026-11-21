/* Effectief leren programmeren - dashboard voor leraren — analysemotor (CONTRACTS §5).
 * Beschrijvende tellingen per leerling, klas en evaluatie. Geen rangschikkingen, geen scores,
 * geen "studietijd": de activiteitsspanne is een expliciet model op basis van inzendingstijdstippen. */
(function (DD) {
  'use strict';

  const CTX = ['inside', 'outside', 'unknown'];
  const DEFAULT_PREFERENCES = {
    practice_window_days: 28, evaluation_lookback_days: 21, suggested_practice_days_per_week: 3,
    minimum_days_for_revisit: 2, last_minute_window_days: 2, cluster_gap_minutes: 30,
    activity_span_enabled: true, pre_first_submission_allowance_minutes: 5,
    include_activity_span_on_pdf: true
  };
  const NO_LESSONS = Object.freeze({ known: false, intervals: [], exceptions: [] });
  const THIRD_LABELS = ['Eerste derde van de periode', 'Middelste derde van de periode', 'Laatste derde van de periode'];

  const zero = () => ({ inside: 0, outside: 0, unknown: 0 });
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

  /** Index of the first element with ms >= target (array sorted by ms). */
  function lowerBound(arr, target) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].ms < target) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  function displayName(st) {
    if (!st) return '';
    return String(st.name || [st.last_name, st.first_name].filter(Boolean).join(' ') || st.username || st.student_id || '');
  }

  function createEngine(dataset, config, options) {
    const U = DD.util;
    const CAL = DD.calendar;
    const opts = options || {};
    const ds = dataset || { attempts: [], placeholders: [], students: {}, exercises: {}, validation: {} };
    const cfg = config || (CAL && CAL.defaultConfig ? CAL.defaultConfig() : { classes: [], slots: [], exceptions: [], evaluations: [], preferences: {} });
    const P = Object.assign({}, DEFAULT_PREFERENCES, cfg.preferences || {});
    const students = ds.students || {};
    const exercises = ds.exercises || {};

    /* ---------- per-student raw attempts ---------- */
    const rawByStudent = new Map();
    for (const a of ds.attempts || []) {
      let list = rawByStudent.get(a.student_id);
      if (!list) rawByStudent.set(a.student_id, (list = []));
      list.push(a);
    }
    for (const list of rawByStudent.values()) {
      list.sort((x, y) => x.ms - y.ms || String(x.submission_id).localeCompare(String(y.submission_id)));
    }

    const cache = {
      lessons: new Map(), attempts: new Map(), outcomes: new Map(), clusters: new Map(),
      summaries: new Map(), classSummaries: new Map(), studentIds: new Map()
    };

    function classOf(studentId) {
      const st = students[studentId];
      if (!st || st.mapped_status !== 'mapped' || !Array.isArray(st.class_ids) || !st.class_ids.length) return null;
      return st.class_ids[0];
    }

    function studentIds(classId) {
      if (cache.studentIds.has(classId)) return cache.studentIds.get(classId);
      const ids = Object.keys(students).filter((id) => classOf(id) === classId && students[id].mapped_status !== 'excluded');
      ids.sort((a, b) => displayName(students[a]).localeCompare(displayName(students[b]), 'nl') || (a < b ? -1 : a > b ? 1 : 0));
      cache.studentIds.set(classId, ids);
      return ids;
    }

    /* ---------- lesson calendar (cached per class and date) ---------- */
    function lessonInfo(classId, date) {
      if (classId == null) return NO_LESSONS;
      const key = classId + '|' + date;
      let info = cache.lessons.get(key);
      if (!info) {
        info = CAL.lessonIntervals(cfg, classId, date) || NO_LESSONS;
        cache.lessons.set(key, info);
      }
      return info;
    }
    /** Same result as DD.calendar.classifyMs (start inclusive, end exclusive), via the cached day intervals. */
    function contextOf(classId, ms, date) {
      const info = lessonInfo(classId, date || U.localDate(ms));
      if (!info.known) return 'unknown';
      for (const iv of info.intervals) if (ms >= iv[0] && ms < iv[1]) return 'inside';
      return 'outside';
    }

    const datesCache = new Map(), weekCache = new Map();
    function windowDates(w) {
      const key = w.startDate + '|' + w.endDate;
      let d = datesCache.get(key);
      if (!d) { d = U.dateRange(w.startDate, w.endDate); datesCache.set(key, d); }
      return d;
    }
    function weekOf(date) {
      let wk = weekCache.get(date);
      if (!wk) { wk = U.isoWeek(date); weekCache.set(date, wk); }
      return wk;
    }

    const dayBoundsCache = new Map();
    function dayBounds(date) {
      let b = dayBoundsCache.get(date);
      if (!b) { b = [U.startOfDay(date), U.startOfDay(U.addDays(date, 1))]; dayBoundsCache.set(date, b); }
      return b;
    }

    /** Seconds of [startMs, endMs) by context. dateHint = local date of endMs: an interval that stays inside
     *  that one local day is intersected with the cached lesson intervals directly (same arithmetic as
     *  DD.calendar.allocateInterval, without per-call time-zone formatting); anything crossing local
     *  midnight is delegated to DD.calendar.allocateInterval. */
    function allocate(classId, startMs, endMs, dateHint) {
      if (!(endMs > startMs)) return { inside: 0, outside: 0, unknown: 0, byDate: {} };
      if (dateHint) {
        const [d0, d1] = dayBounds(dateHint);
        if (startMs >= d0 && endMs <= d1) {
          const total = (endMs - startMs) / 1000;
          const info = lessonInfo(classId, dateHint);
          const r = { inside: 0, outside: 0, unknown: 0 };
          if (!info.known) r.unknown = total;
          else {
            for (const iv of info.intervals) r.inside += Math.max(0, Math.min(iv[1], endMs) - Math.max(iv[0], startMs)) / 1000;
            r.outside = total - r.inside;
          }
          return { inside: r.inside, outside: r.outside, unknown: r.unknown, byDate: { [dateHint]: r } };
        }
      }
      if (classId == null) {
        // No class mapping: every second is "lescontext onbekend", split at local midnight.
        const out = { inside: 0, outside: 0, unknown: (endMs - startMs) / 1000, byDate: {} };
        let s = startMs;
        let d = U.localDate(s);
        while (s < endMs) {
          const next = U.startOfDay(U.addDays(d, 1));
          const e = Math.min(endMs, next);
          if (e > s) out.byDate[d] = { inside: 0, outside: 0, unknown: (e - s) / 1000 };
          s = e;
          d = U.addDays(d, 1);
        }
        return out;
      }
      return CAL.allocateInterval(cfg, classId, startMs, endMs);
    }

    /* ---------- full-history derivations ---------- */
    function attempts(studentId) {
      let list = cache.attempts.get(studentId);
      if (list) return list;
      const classId = classOf(studentId);
      const raw = rawByStudent.get(studentId) || [];
      const seenCorrect = new Set();
      list = raw.map((a) => {
        const date = a.local_date || U.localDate(a.ms);
        const isFirstCorrect = a.status === 'accepted' && !seenCorrect.has(a.exercise_id);
        if (isFirstCorrect) seenCorrect.add(a.exercise_id);
        return Object.assign({}, a, { local_date: date, context: contextOf(classId, a.ms, date), isFirstCorrect });
      });
      cache.attempts.set(studentId, list);
      return list;
    }

    function outcomes(studentId) {
      let out = cache.outcomes.get(studentId);
      if (out) return out;
      out = {};
      for (const a of attempts(studentId)) {
        let o = out[a.exercise_id];
        if (!o) {
          o = out[a.exercise_id] = {
            exercise_id: a.exercise_id, firstAttemptMs: a.ms, firstAttemptContext: a.context,
            firstAcceptedMs: null, firstAcceptedSubmissionId: null, firstAcceptedContext: null,
            firstAcceptedDate: null, dates: [], attemptCount: 0
          };
        }
        o.attemptCount++;
        if (o.dates[o.dates.length - 1] !== a.local_date) o.dates.push(a.local_date);
        if (a.isFirstCorrect) {
          o.firstAcceptedMs = a.ms;
          o.firstAcceptedSubmissionId = a.submission_id;
          o.firstAcceptedContext = a.context;
          o.firstAcceptedDate = a.local_date;
        }
      }
      for (const o of Object.values(out)) o.dates = U.sortedDates(o.dates);
      cache.outcomes.set(studentId, out);
      return out;
    }

    function clusterParams(o) {
      const gapMinutes = num(o && o.gapMinutes, num(P.cluster_gap_minutes, 30));
      const allowanceMinutes = num(o && o.allowanceMinutes, num(P.pre_first_submission_allowance_minutes, 5));
      return { gapMinutes, allowanceMinutes };
    }

    function clusters(studentId, o) {
      const { gapMinutes, allowanceMinutes } = clusterParams(o);
      const key = studentId + '|' + gapMinutes + '|' + allowanceMinutes;
      let list = cache.clusters.get(key);
      if (list) return list;
      const classId = classOf(studentId);
      const gapMs = gapMinutes * 60000;
      const allowMs = allowanceMinutes * 60000;
      list = [];
      let cur = null;

      const close = () => {
        if (!cur) return;
        const assumedStartMs = cur.firstMs - allowMs;
        const alloc = allocate(classId, assumedStartMs, cur.lastMs, cur.date);
        list.push({
          student_id: studentId, local_date: cur.date, index: cur.index,
          firstMs: cur.firstMs, lastMs: cur.lastMs, count: cur.count,
          observedSeconds: (cur.lastMs - cur.firstMs) / 1000,
          assumedStartMs, modelledSeconds: (cur.lastMs - assumedStartMs) / 1000,
          alloc: { inside: alloc.inside, outside: alloc.outside, unknown: alloc.unknown },
          allocByDate: alloc.byDate || {},
          singleSubmission: cur.count === 1
        });
        cur = null;
      };
      for (const a of attempts(studentId)) {
        // New cluster on another local date or when the gap is strictly greater than gapMinutes.
        if (cur && (a.local_date !== cur.date || a.ms - cur.lastMs > gapMs)) close();
        if (!cur) {
          const prev = list[list.length - 1];
          const index = prev && prev.local_date === a.local_date ? prev.index + 1 : 0;
          cur = { date: a.local_date, index, firstMs: a.ms, lastMs: a.ms, count: 0 };
        }
        cur.lastMs = a.ms;
        cur.count++;
      }
      close();
      cache.clusters.set(key, list);
      return list;
    }

    /** Clusters touching the window, with their modelled interval clipped to [startMs, endMs). */
    function clippedClusters(studentId, w, o) {
      const classId = classOf(studentId);
      const out = [];
      for (const c of clusters(studentId, o)) {
        if (c.lastMs < w.startMs || c.firstMs >= w.endMs) continue;
        const s = Math.max(c.assumedStartMs, w.startMs);
        const e = Math.min(c.lastMs, w.endMs);
        let alloc = c.alloc, byDate = c.allocByDate, modelled = c.modelledSeconds;
        if (s !== c.assumedStartMs || e !== c.lastMs) {
          const a = allocate(classId, s, e, c.local_date);
          alloc = { inside: a.inside, outside: a.outside, unknown: a.unknown };
          byDate = a.byDate || {};
          modelled = Math.max(0, (e - s) / 1000);
        }
        const obs = Math.max(0, (Math.min(c.lastMs, w.endMs) - Math.max(c.firstMs, w.startMs)) / 1000);
        out.push({ cluster: c, alloc, byDate, modelled, observed: obs });
      }
      return out;
    }

    /* ---------- student summary ---------- */
    function windowKey(w) {
      return [w.startMs, w.endMs, w.ambiguousDate || '', w.strictStartMs == null ? '' : w.strictStartMs, w.strictExclusive ? 1 : 0].join('|');
    }

    function summary(studentId, w) {
      const key = studentId + '#' + windowKey(w);
      let s = cache.summaries.get(key);
      if (!s) {
        s = computeSummary(studentId, w);
        cache.summaries.set(key, s);
      }
      return s;
    }

    function computeSummary(studentId, w) {
      const classId = classOf(studentId);
      const all = attempts(studentId);
      const outs = outcomes(studentId);
      const win = all.slice(lowerBound(all, w.startMs), lowerBound(all, w.endMs));
      const minRevisit = num(P.minimum_days_for_revisit, 2);

      const counts = { total: win.length, inside: 0, outside: 0, unknown: 0, byStatus: {} };
      for (const st of U.STATUSES) counts.byStatus[st] = 0;
      const dayMap = new Map();             // date -> row accumulator
      const exMap = new Map();              // exercise -> {dates:Set, ctx:Set}
      const pdSets = { total: new Set(), inside: new Set(), outside: new Set(), unknown: new Set() };
      const attSets = { inside: new Set(), outside: new Set(), unknown: new Set() };

      for (const a of win) {
        counts[a.context]++;
        counts.byStatus[a.status] = (counts.byStatus[a.status] || 0) + 1;
        pdSets.total.add(a.local_date);
        pdSets[a.context].add(a.local_date);
        attSets[a.context].add(a.exercise_id);
        let d = dayMap.get(a.local_date);
        if (!d) dayMap.set(a.local_date, (d = { attempts: 0, byContext: zero(), newlyAcceptedIds: [] }));
        d.attempts++;
        d.byContext[a.context]++;
        let e = exMap.get(a.exercise_id);
        if (!e) exMap.set(a.exercise_id, (e = { dates: new Set(), ctx: new Set() }));
        e.dates.add(a.local_date);
        e.ctx.add(a.context);
      }

      const attemptedTotal = Array.from(exMap.keys()).sort();
      const attempted = {
        total: attemptedTotal,
        inside: Array.from(attSets.inside).sort(),
        outside: Array.from(attSets.outside).sort(),
        unknown: Array.from(attSets.unknown).sort(),
        overlapInsideOutside: attemptedTotal.filter((id) => attSets.inside.has(id) && attSets.outside.has(id))
      };

      const newlyAccepted = { total: [], inside: [], outside: [], unknown: [] };
      for (const id of Object.keys(outs).sort()) {
        const o = outs[id];
        if (o.firstAcceptedMs != null && o.firstAcceptedMs >= w.startMs && o.firstAcceptedMs < w.endMs) {
          newlyAccepted.total.push(id);
          newlyAccepted[o.firstAcceptedContext].push(id);
          const d = dayMap.get(o.firstAcceptedDate);
          if (d) d.newlyAcceptedIds.push(id);
        }
      }

      const acceptedBeforeWindow = [], unresolved = [], revisited = [], laterReviewAfterSuccess = [];
      const resumedWhileUnfinished = [], errorToAccepted = [], crossContext = [];
      const newlySet = new Set(newlyAccepted.total);
      const overlapSet = new Set(attempted.overlapInsideOutside);
      for (const id of attemptedTotal) {
        const o = outs[id];
        const e = exMap.get(id);
        const accMs = o.firstAcceptedMs;
        const acceptedByEnd = accMs != null && accMs < w.endMs;
        if (accMs != null && accMs < w.startMs) acceptedBeforeWindow.push(id);
        if (!acceptedByEnd) unresolved.push(id);
        if (e.dates.size >= minRevisit) revisited.push(id);
        if (accMs != null) {
          for (const d of e.dates) if (d > o.firstAcceptedDate) { laterReviewAfterSuccess.push(id); break; }
        }
        // Dates with work up to and including the first acceptance (or all window dates if not accepted).
        const before = new Set();
        let hadError = false;
        for (const a of win) {
          if (a.exercise_id !== id) continue;
          if (accMs == null || a.ms <= accMs) before.add(a.local_date);
        }
        if (before.size >= 2 && (accMs == null || accMs >= w.startMs)) resumedWhileUnfinished.push(id);
        if (newlySet.has(id)) {
          for (const a of all) {
            if (a.exercise_id !== id) continue;
            if (a.ms >= accMs) break;
            if (a.status !== 'accepted') { hadError = true; break; }
          }
          if (hadError) errorToAccepted.push(id);
        }
        let kind = null;
        const fa = o.firstAttemptContext;
        const fc = acceptedByEnd ? o.firstAcceptedContext : null;
        if (acceptedByEnd && fa === 'outside' && fc === 'inside') kind = 'outside_then_accepted_inside';
        else if (acceptedByEnd && fa === 'inside' && fc === 'outside') kind = 'inside_then_accepted_outside';
        else if (overlapSet.has(id)) kind = acceptedByEnd ? 'both_contexts_accepted_same' : 'both_contexts_not_accepted';
        if (kind && (overlapSet.has(id) || newlySet.has(id))) {
          crossContext.push({ exercise_id: id, firstAttemptContext: fa, firstAcceptedContext: fc, kind });
        }
      }

      /* activity span (model) */
      const enabled = P.activity_span_enabled !== false;
      const { gapMinutes, allowanceMinutes } = clusterParams();
      const clipped = clippedClusters(studentId, w);
      const modelled = { total: 0, inside: 0, outside: 0, unknown: 0 };
      const dayModel = new Map();
      let observedSeconds = 0, singles = 0;
      const clustersPerDay = new Map();
      for (const c of clipped) {
        for (const k of CTX) modelled[k] += c.alloc[k];
        modelled.total += c.alloc.inside + c.alloc.outside + c.alloc.unknown;
        observedSeconds += c.observed;
        if (c.cluster.singleSubmission) singles++;
        clustersPerDay.set(c.cluster.local_date, (clustersPerDay.get(c.cluster.local_date) || 0) + 1);
        for (const [d, v] of Object.entries(c.byDate)) {
          let m = dayModel.get(d);
          if (!m) dayModel.set(d, (m = zero()));
          for (const k of CTX) m[k] += v[k] || 0;
        }
      }
      const activity = enabled ? {
        enabled: true, gapMinutes, allowanceMinutes, clusters: clipped.length, singleSubmissionClusters: singles,
        observedSeconds, modelledSeconds: modelled,
        displayMinutes: {
          total: Math.round(modelled.total / 60), inside: Math.round(modelled.inside / 60),
          outside: Math.round(modelled.outside / 60), unknown: Math.round(modelled.unknown / 60)
        }
      } : {
        enabled: false, gapMinutes, allowanceMinutes, clusters: null, singleSubmissionClusters: null,
        observedSeconds: null, modelledSeconds: null, displayMinutes: null
      };

      const practiceDates = Array.from(pdSets.total).sort();
      const dailyRows = practiceDates.map((date) => {
        const d = dayMap.get(date);
        const info = lessonInfo(classId, date);
        const m = dayModel.get(date) || zero();
        return {
          date, attempts: d.attempts, byContext: d.byContext,
          newlyAccepted: d.newlyAcceptedIds.length, newlyAcceptedIds: d.newlyAcceptedIds.slice().sort(),
          clusters: enabled ? (clustersPerDay.get(date) || 0) : null,
          modelledSeconds: enabled ? m.inside + m.outside + m.unknown : null,
          modelledByContext: enabled ? m : null,
          ambiguousOrder: !!w.ambiguousDate && date === w.ambiguousDate,
          isHoliday: (info.exceptions || []).some((x) => x.type === 'holiday'),
          isLessonDay: info.intervals.length > 0
        };
      });

      /* weeks overlapping the window (zeros included) */
      const weekMap = new Map();
      for (const date of windowDates(w)) {
        const wk = weekOf(date);
        let r = weekMap.get(wk);
        if (!r) weekMap.set(wk, (r = { week: wk, practiceDays: 0, attempts: 0, daysInWindow: 0, complete: false }));
        r.daysInWindow++;
        const d = dayMap.get(date);
        if (d) { r.practiceDays++; r.attempts += d.attempts; }
      }
      const isoWeeks = Array.from(weekMap.values()).map((r) => Object.assign(r, { complete: r.daysInWindow === 7 }));
      const gaps = [];
      for (let i = 1; i < practiceDates.length; i++) gaps.push(U.daysBetween(practiceDates[i - 1], practiceDates[i]));

      let announcement = null;
      if (w.ambiguousDate || w.strictStartMs != null) {
        let amb = 0, strict = 0, firstStrict = null;
        for (const a of win) {
          if (w.ambiguousDate && a.local_date === w.ambiguousDate) amb++;
          if (w.strictStartMs != null && (w.strictExclusive ? a.ms > w.strictStartMs : a.ms >= w.strictStartMs)) {
            strict++;
            if (firstStrict == null) firstStrict = a.ms;
          }
        }
        announcement = { ambiguousDayAttempts: amb, strictPostAttempts: strict, firstStrictPostMs: firstStrict,
                         firstInclusiveMs: win.length ? win[0].ms : null };
      }

      let timetableKnown;
      if (classId == null) timetableKnown = false;
      else if (win.length) timetableKnown = counts.unknown === 0;
      else timetableKnown = windowDates(w).some((d) => lessonInfo(classId, d).known);

      return {
        student_id: studentId, class_id: classId, window: w, timetableKnown,
        attempts: counts, announcement,
        practiceDays: {
          total: practiceDates, inside: Array.from(pdSets.inside).sort(),
          outside: Array.from(pdSets.outside).sort(), unknown: Array.from(pdSets.unknown).sort()
        },
        isoWeeks, gapsBetweenPracticeDays: gaps,
        firstPracticeDate: practiceDates[0] || null, lastPracticeDate: practiceDates[practiceDates.length - 1] || null,
        attempted, newlyAccepted, acceptedBeforeWindow, unresolved, revisited, laterReviewAfterSuccess,
        resumedWhileUnfinished, errorToAccepted, crossContext, dailyRows, activity
      };
    }

    /* ---------- class summary ---------- */
    function classSummary(classId, w) {
      const key = classId + '#' + windowKey(w);
      let cs = cache.classSummaries.get(key);
      if (!cs) {
        cs = computeClassSummary(classId, w);
        cache.classSummaries.set(key, cs);
      }
      return cs;
    }

    function computeClassSummary(classId, w) {
      const ids = studentIds(classId);
      const list = ids.map((id) => ({ student_id: id, summary: summary(id, w) }));
      const sums = list.map((x) => x.summary);
      const attemptsByContext = zero(), practiceDaysByContext = zero(), newlyAcceptedByContext = zero();
      let overlapExercises = 0, studentsWithRevisit = 0, activeStudents = 0;
      const dates = windowDates(w);
      const dayAgg = new Map(dates.map((d) => [d, { date: d, activeStudents: 0, attempts: 0, byContext: zero(), newlyAccepted: 0 }]));
      const exAgg = new Map();
      const exRow = (id) => {
        let r = exAgg.get(id);
        if (!r) {
          const ex = exercises[id] || {};
          exAgg.set(id, (r = { exercise_id: id, title: ex.title || id, course_path: ex.course_path || '',
            attemptedStudents: 0, newlyAcceptedStudents: 0, inside: 0, outside: 0, unknown: 0 }));
        }
        return r;
      };
      for (const s of sums) {
        if (s.attempts.total > 0) activeStudents++;
        if (s.revisited.length) studentsWithRevisit++;
        overlapExercises += s.attempted.overlapInsideOutside.length;
        for (const k of CTX) {
          attemptsByContext[k] += s.attempts[k];
          practiceDaysByContext[k] += s.practiceDays[k].length;
          newlyAcceptedByContext[k] += s.newlyAccepted[k].length;
        }
        for (const r of s.dailyRows) {
          let d = dayAgg.get(r.date);
          if (!d) dayAgg.set(r.date, (d = { date: r.date, activeStudents: 0, attempts: 0, byContext: zero(), newlyAccepted: 0 }));
          d.activeStudents++;
          d.attempts += r.attempts;
          d.newlyAccepted += r.newlyAccepted;
          for (const k of CTX) d.byContext[k] += r.byContext[k];
        }
        for (const id of s.attempted.total) exRow(id).attemptedStudents++;
        for (const id of s.newlyAccepted.total) exRow(id).newlyAcceptedStudents++;
        for (const k of CTX) for (const id of s.attempted[k]) exRow(id)[k]++;
      }
      const days = Array.from(dayAgg.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
      const weekMap = new Map();
      for (const d of days) {
        const wk = weekOf(d.date);
        let r = weekMap.get(wk);
        if (!r) weekMap.set(wk, (r = { week: wk, activeStudents: 0, attempts: 0, practiceDays: 0, _ids: new Set() }));
        r.attempts += d.attempts;
        r.practiceDays += d.activeStudents;
      }
      for (const s of sums) {
        for (const r of s.dailyRows) {
          const wr = weekMap.get(weekOf(r.date));
          if (wr) wr._ids.add(s.student_id);
        }
      }
      const weeks = Array.from(weekMap.values()).map((r) => ({ week: r.week, activeStudents: r._ids.size, attempts: r.attempts, practiceDays: r.practiceDays }));
      const exerciseTable = Array.from(exAgg.values()).sort((a, b) =>
        a.course_path.localeCompare(b.course_path, 'nl') || String(a.title).localeCompare(String(b.title), 'nl') ||
        (a.exercise_id < b.exercise_id ? -1 : 1));
      return {
        class_id: classId, window: w, studentCount: ids.length, activeStudents, students: list,
        medianPracticeDays: U.median(sums.map((s) => s.practiceDays.total.length)),
        medianAttempted: U.median(sums.map((s) => s.attempted.total.length)),
        medianNewlyAccepted: U.median(sums.map((s) => s.newlyAccepted.total.length)),
        studentsWithRevisit, attemptsByContext, practiceDaysByContext, newlyAcceptedByContext, overlapExercises,
        weeks, days, exerciseTable,
        practiceDayDistribution: sums.map((s) => s.practiceDays.total.length).sort((a, b) => a - b)
      };
    }

    /* ---------- evaluation analysis ---------- */
    function strictWindowOf(rep) {
      const startMs = rep.strictExclusive ? rep.strictStartMs + 1 : rep.strictStartMs;
      return Object.assign({}, rep, {
        startDate: rep.ambiguousDate ? U.addDays(rep.ambiguousDate, 1) : U.localDate(rep.strictStartMs),
        startMs, provisional: false, ambiguousDate: null, strictStartMs: null, strictExclusive: false,
        label_nl: 'Zeker na aankondiging', notes_nl: []
      });
    }

    function evaluationAnalysis(classId, evaluation) {
      const ew = CAL.evaluationWindow(evaluation, P);
      const today = opts.today || U.todayDate();
      const main = ew.report || ew.lookback;
      const ann = ew.announcement || null;
      const cls = classSummary(classId, main);
      const strictClass = ann && ew.report && ew.report.strictStartMs != null ? classSummary(classId, strictWindowOf(ew.report)) : null;
      const dates = U.dateRange(main.startDate, main.endDate);
      const dayRows = new Map(cls.days.map((d) => [d.date, d]));
      const future = today < evaluation.date;
      const elapsedDays = dates.filter((d) => d <= today).length;
      const remainingDays = dates.length - elapsedDays;
      const cover = dataCoverage();
      const refDate = ann ? ann.date : main.startDate;
      const leftCensored = !cover.firstDate || cover.firstDate > refDate;

      const thirds = [];
      const n = dates.length;
      const base = Math.floor(n / 3), extra = n % 3;
      let pos = 0;
      for (let i = 0; i < 3; i++) {
        const size = base + (i < extra ? 1 : 0);
        const part = dates.slice(pos, pos + size);
        pos += size;
        let att = 0, pd = 0;
        for (const d of part) { const r = dayRows.get(d); if (r) { att += r.attempts; pd += r.activeStudents; } }
        thirds.push({ label_nl: THIRD_LABELS[i], startDate: part[0] || null, endDate: part[part.length - 1] || null, attempts: att, practiceDays: pd });
      }

      const lmDays = Math.max(1, num(P.last_minute_window_days, 2));
      let lmStart = U.addDays(main.endDate, -(lmDays - 1));
      if (lmStart < main.startDate) lmStart = main.startDate;
      let lmAttempts = 0;
      const lmStudents = new Set();
      for (const { student_id, summary: s } of cls.students) {
        for (const r of s.dailyRows) if (r.date >= lmStart) { lmAttempts += r.attempts; lmStudents.add(student_id); }
      }

      const calendar = dates.map((date) => {
        const info = lessonInfo(classId, date);
        const r = dayRows.get(date);
        return {
          date, isLessonDay: info.intervals.length > 0,
          isHoliday: (info.exceptions || []).some((x) => x.type === 'holiday'),
          isFuture: date > today, attempts: r ? r.attempts : 0, activeStudents: r ? r.activeStudents : 0,
          byContext: r ? r.byContext : zero(), newlyAccepted: r ? r.newlyAccepted : 0,
          ambiguousOrder: !!main.ambiguousDate && date === main.ambiguousDate
        };
      });

      return {
        evaluation, window: ew, today, future, elapsedDays, remainingDays,
        daysSinceAnnouncement: ann ? Math.max(0, U.daysBetween(ann.date, today < evaluation.date ? today : evaluation.date)) : null,
        leftCensored, generalPracticeOnly: true,
        class: cls, strictClass, thirds,
        lastMinute: { startDate: lmStart, endDate: main.endDate, attempts: lmAttempts, activeStudents: lmStudents.size },
        calendar
      };
    }

    function sensitivity(studentId, w, gaps) {
      const list = gaps || [15, 30, 45];
      const { allowanceMinutes } = clusterParams();
      return list.map((gapMinutes) => {
        const clipped = clippedClusters(studentId, w, { gapMinutes, allowanceMinutes });
        const m = { total: 0, inside: 0, outside: 0, unknown: 0 };
        for (const c of clipped) for (const k of CTX) { m[k] += c.alloc[k]; m.total += c.alloc[k]; }
        return { gapMinutes, clusters: clipped.length, modelledSeconds: m };
      });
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
      config: cfg, dataset: ds, preferences: P,
      classOf, studentIds, attempts, outcomes, clusters, summary, classSummary,
      evaluationAnalysis, sensitivity, dataCoverage,
      lessonInfo, displayName: (id) => displayName(students[id]) || id,
      exerciseTitle: (id) => (exercises[id] && exercises[id].title) || id
    };
  }

  DD.analytics = { createEngine, DEFAULT_PREFERENCES };
})(globalThis.DD = globalThis.DD || {});

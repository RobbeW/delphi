'use strict';
/**
 * Synthetic, person-free regression fixture "3NW2" (one student S-0001).
 * Reproduces the aggregates of the anonymised reference export (spec: anonymised_real_export_regression_fixture).
 * No real names, e-mail addresses or code. All timestamps are CET (+0100).
 *
 * Design (all times local, lesson slots Mon 11:15-12:05 and Thu 08:30-09:20, holidays 2 and 5 Nov):
 *   26/10 Mon  5 subs 11:21:30-11:55:30  inside   one cluster  modelled 2340 s (all inside)
 *   29/10 Thu 21 subs 08:36:10-09:03:50  inside   one cluster  modelled 1960 s (all inside)
 *   05/11 Thu  5 subs 14:12:05-14:19:25  outside (holiday)     modelled  740 s (all outside)
 *   09/11 Mon 17 subs 11:16:30-11:38:27  inside   one cluster  modelled 1617 s: 1407 inside + 210 before 11:15 (outside)
 *   11/11 Wed  5 subs 19:41:10-19:47:31  outside (no slot)     modelled  681 s (all outside)
 *   total 7338 s = inside 5707 + outside 1631.
 * Exercises: E-101..E-103 accepted 26/10; E-104..E-106 accepted 29/10 (E-109 = "Y": inside 29/10, outside 11/11,
 * never accepted); E-107 = "X": first attempt 5/11 outside, first accepted 9/11 inside; E-108 accepted 9/11;
 * E-110 inside only, never accepted; E-111 accepted 5/11 (outside); E-112 accepted 11/11 (outside).
 * E-113 and E-114 are placeholders (never attempted).
 *
 * Run `node tests/fixtures/fixture-3nw2.js` to print the independent reference check.
 */

const STATUS = { w: 'wrong', c: 'compilation error', r: 'runtime error', '✓': 'correct' };

// [date, time (CET), exercise_id, status code]
const PLAN = [
  ['2026-10-26', '11:21:30', 'E-101', 'w'],
  ['2026-10-26', '11:29:40', 'E-101', '✓'],
  ['2026-10-26', '11:38:15', 'E-102', '✓'],
  ['2026-10-26', '11:47:02', 'E-103', 'c'],
  ['2026-10-26', '11:55:30', 'E-103', '✓'],
  ['2026-10-29', '08:36:10', 'E-104', 'w'],
  ['2026-10-29', '08:37:17', 'E-104', 'w'],
  ['2026-10-29', '08:38:13', 'E-104', 'c'],
  ['2026-10-29', '08:39:17', 'E-104', 'w'],
  ['2026-10-29', '08:47:08', 'E-104', '✓'],
  ['2026-10-29', '08:47:24', 'E-109', 'w'],
  ['2026-10-29', '08:48:54', 'E-109', 'w'],
  ['2026-10-29', '08:49:53', 'E-109', 'c'],
  ['2026-10-29', '08:51:20', 'E-105', 'c'],
  ['2026-10-29', '08:52:39', 'E-105', 'w'],
  ['2026-10-29', '08:53:44', 'E-105', 'r'],
  ['2026-10-29', '08:54:32', 'E-105', '✓'],
  ['2026-10-29', '08:55:31', 'E-109', 'w'],
  ['2026-10-29', '08:56:44', 'E-109', 'r'],
  ['2026-10-29', '08:57:50', 'E-106', 'r'],
  ['2026-10-29', '09:01:20', 'E-106', 'w'],
  ['2026-10-29', '09:02:31', 'E-106', 'c'],
  ['2026-10-29', '09:02:42', 'E-106', '✓'],
  ['2026-10-29', '09:02:53', 'E-106', '✓'],
  ['2026-10-29', '09:03:39', 'E-109', 'w'],
  ['2026-10-29', '09:03:50', 'E-109', 'w'],
  ['2026-11-05', '14:12:05', 'E-107', 'w'],
  ['2026-11-05', '14:14:12', 'E-107', 'c'],
  ['2026-11-05', '14:15:11', 'E-111', 'c'],
  ['2026-11-05', '14:15:45', 'E-111', 'w'],
  ['2026-11-05', '14:19:25', 'E-111', '✓'],
  ['2026-11-09', '11:16:30', 'E-110', 'w'],
  ['2026-11-09', '11:16:40', 'E-110', 'c'],
  ['2026-11-09', '11:16:51', 'E-110', 'w'],
  ['2026-11-09', '11:18:27', 'E-107', 'w'],
  ['2026-11-09', '11:19:55', 'E-107', 'w'],
  ['2026-11-09', '11:22:54', 'E-107', 'c'],
  ['2026-11-09', '11:23:08', 'E-107', '✓'],
  ['2026-11-09', '11:23:21', 'E-110', 'w'],
  ['2026-11-09', '11:23:33', 'E-110', 'r'],
  ['2026-11-09', '11:25:48', 'E-110', 'w'],
  ['2026-11-09', '11:26:39', 'E-108', 'w'],
  ['2026-11-09', '11:29:05', 'E-108', 'r'],
  ['2026-11-09', '11:31:19', 'E-108', 'w'],
  ['2026-11-09', '11:33:37', 'E-108', '✓'],
  ['2026-11-09', '11:35:13', 'E-110', 'c'],
  ['2026-11-09', '11:37:37', 'E-110', 'w'],
  ['2026-11-09', '11:38:27', 'E-110', 'w'],
  ['2026-11-11', '19:41:10', 'E-112', 'w'],
  ['2026-11-11', '19:44:38', 'E-109', 'w'],
  ['2026-11-11', '19:45:24', 'E-112', '✓'],
  ['2026-11-11', '19:47:13', 'E-109', 'r'],
  ['2026-11-11', '19:47:31', 'E-112', '✓']

];

const STUDENT = { id: 'S-0001', username: 'leerling_a', last_name: 'A', first_name: 'Leerling', full_name: 'Leerling A', email: '', labels: '3NW2' };
const COURSE_DIR = 'Hoofdstuk 2 - Selectie';
const TITLES = {};
for (let i = 101; i <= 114; i++) TITLES['E-' + i] = 'Oefening ' + (i - 100);
const PLACEHOLDER_IDS = ['E-113', 'E-114'];

const COLUMNS = ['filename', 'id', 'username', 'last_name', 'first_name', 'full_name', 'email', 'labels', 'status', 'submission_id', 'name_nl', 'exercise_id', 'created_at'];

function buildRows() {
  const rows = [];
  let n = 100001;
  for (const [date, time, ex, code] of PLAN) {
    const sid = String(n++);
    rows.push({
      filename: `${COURSE_DIR}/${ex}/${STUDENT.id}_${sid}.py`,
      id: STUDENT.id, username: STUDENT.username, last_name: STUDENT.last_name, first_name: STUDENT.first_name,
      full_name: STUDENT.full_name, email: STUDENT.email, labels: STUDENT.labels,
      status: STATUS[code], submission_id: sid, name_nl: TITLES[ex], exercise_id: ex,
      created_at: `${date} ${time} +0100`
    });
  }
  for (const ex of PLACEHOLDER_IDS) {
    rows.push({
      filename: `${COURSE_DIR}/${ex}/${STUDENT.id}_.py`,
      id: STUDENT.id, username: STUDENT.username, last_name: STUDENT.last_name, first_name: STUDENT.first_name,
      full_name: STUDENT.full_name, email: STUDENT.email, labels: STUDENT.labels,
      status: '', submission_id: '', name_nl: TITLES[ex], exercise_id: ex, created_at: ''
    });
  }
  return rows;
}

const rows = buildRows();
// Placeholder-rijen verwijzen naar (lege) bestanden in het archief; alle bestandsnamen zijn dus aanwezig.
const memberNames = new Set(rows.map((r) => r.filename));

const config = {
  version: 4,
  classes: [{ class_id: '3nw2', display_name: '3NW2', class_code: '3NW2', school_year: '2026-2027', active: true, archived: false }],
  slots: [
    { slot_id: 'sl-3nw2-ma', class_id: '3nw2', weekday: 1, start: '11:15', end: '12:05', effective_from: '2026-10-26', effective_until: '' },
    { slot_id: 'sl-3nw2-do', class_id: '3nw2', weekday: 4, start: '08:30', end: '09:20', effective_from: '2026-10-26', effective_until: '' }
  ],
  exceptions: [
    { exception_id: 'ex-1', class_id: '3nw2', date: '2026-11-02', type: 'holiday', slot_id: '', replacement_slots: [], note: 'Vrije dag' },
    { exception_id: 'ex-2', class_id: '3nw2', date: '2026-11-05', type: 'holiday', slot_id: '', replacement_slots: [], note: 'Vrije dag' }
  ],
  evaluations: [{
    evaluation_id: 'ev-3nw2-1', class_id: '3nw2', title: 'Toets selectie in Python', date: '2026-11-12',
    start_time: '', duration_minutes: null, internal_planned_on: '', announcement_date: '2026-10-26',
    announcement_time: '', status: 'upcoming', change_log: []
  }],
  preferences: {
    practice_window_days: 28, evaluation_lookback_days: 21, suggested_practice_days_per_week: 3,
    minimum_days_for_revisit: 2, last_minute_window_days: 2, cluster_gap_minutes: 30,
    activity_span_enabled: true, pre_first_submission_allowance_minutes: 5, include_activity_span_on_pdf: true
  },
  preference_limits: {
    practice_window_days: { min: 7, max: 90 }, evaluation_lookback_days: { min: 7, max: 90 },
    suggested_practice_days_per_week: { min: 1, max: 7 }, minimum_days_for_revisit: { min: 1, max: 21 },
    last_minute_window_days: { min: 1, max: 7 }, cluster_gap_minutes: { min: 5, max: 120 },
    pre_first_submission_allowance_minutes: { min: 0, max: 15 }
  }
};

const expected = {
  submissions_total: 53,
  submissions_during_lessons: 43,
  submissions_outside_lessons: 10,
  practice_days_total: 5,
  practice_days_during_lessons: 3,
  practice_days_outside_lessons: 2,
  distinct_attempted_exercises_total: 12,
  distinct_attempted_exercises_during_lessons: 10,
  distinct_attempted_exercises_outside_lessons: 4,
  distinct_exercises_attempted_in_both_contexts: 2,
  first_observed_accepted_exercises_total: 10,
  first_observed_accepted_during_lessons: 8,
  first_observed_accepted_outside_lessons: 2,
  unaccepted_distinct_exercises_by_window_end: 2,
  exercise_revisits_on_later_dates: 2,
  revisits_of_accepted_exercises_on_later_dates: 0,
  daily_first_accepted_counts: { '2026-10-26': 3, '2026-10-29': 3, '2026-11-05': 1, '2026-11-09': 2, '2026-11-11': 1 },
  modelled_activity_seconds_total: 7338,
  modelled_activity_seconds_during_lessons: 5707,
  modelled_activity_seconds_outside_lessons: 1631,
  rounded_display_total_minutes: 122,
  rounded_display_during_lessons_minutes: 95,
  rounded_display_outside_lessons_minutes: 27,
  date_only_announcement_day_attempts_of_unknown_order: 5,
  strictly_post_announcement_attempts_when_announcement_time_unknown: 48,
  // Extra identifiers used by the acceptance tests (not part of the spec block).
  exerciseX: 'E-107',
  exerciseY: 'E-109'
};

/* ---------- Independent reference calculation (pure JS, fixed +01:00 offsets, no src modules) ---------- */

function referenceCheck() {
  const real = rows.filter((r) => r.submission_id && r.status && r.created_at);
  const toMs = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) \+0100$/.exec(s);
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - 3600000;
  };
  const dayMs = (date, hhmm) => {
    const [y, mo, d] = date.split('-').map(Number);
    const [h, mi] = hhmm.split(':').map(Number);
    return Date.UTC(y, mo - 1, d, h, mi, 0) - 3600000;
  };
  const dateOf = (ms) => new Date(ms + 3600000).toISOString().slice(0, 10);
  const weekdayOf = (date) => { const w = new Date(date + 'T00:00:00Z').getUTCDay(); return w === 0 ? 7 : w; };
  const holidays = new Set(['2026-11-02', '2026-11-05']);
  const slotByWeekday = { 1: ['11:15', '12:05'], 4: ['08:30', '09:20'] };
  const lessonOf = (date) => {
    if (holidays.has(date) || date < '2026-10-26') return null;
    const s = slotByWeekday[weekdayOf(date)];
    return s ? [dayMs(date, s[0]), dayMs(date, s[1])] : null;
  };
  const inside = (ms) => { const l = lessonOf(dateOf(ms)); return !!l && ms >= l[0] && ms < l[1]; };

  const att = real.map((r) => ({ ex: r.exercise_id, ok: r.status === 'correct', ms: toMs(r.created_at), date: dateOf(toMs(r.created_at)) }))
    .sort((a, b) => a.ms - b.ms);
  const ctx = (a) => (inside(a.ms) ? 'in' : 'out');
  const set = (f) => new Set(att.filter(f).map((a) => a.ex));
  const days = (f) => new Set(att.filter(f).map((a) => a.date));

  const attIn = set((a) => ctx(a) === 'in'), attOut = set((a) => ctx(a) === 'out');
  const both = [...attIn].filter((e) => attOut.has(e));
  const allEx = new Set(att.map((a) => a.ex));

  const firstOk = {};
  for (const a of att) if (a.ok && !firstOk[a.ex]) firstOk[a.ex] = a;
  const accIn = Object.values(firstOk).filter((a) => ctx(a) === 'in').length;
  const accOut = Object.values(firstOk).filter((a) => ctx(a) === 'out').length;
  const daily = {};
  for (const a of Object.values(firstOk)) daily[a.date] = (daily[a.date] || 0) + 1;

  const datesByEx = {};
  for (const a of att) (datesByEx[a.ex] = datesByEx[a.ex] || new Set()).add(a.date);
  const multiDate = Object.keys(datesByEx).filter((e) => datesByEx[e].size >= 2);
  const laterAfterAccepted = att.filter((a) => firstOk[a.ex] && a.date > firstOk[a.ex].date).length;

  // clusters per date, gap > 1800 s starts a new cluster; interval [first-300 s, last]
  let tIn = 0, tOut = 0;
  const byDate = {};
  for (const a of att) (byDate[a.date] = byDate[a.date] || []).push(a.ms);
  for (const date of Object.keys(byDate)) {
    const list = byDate[date].sort((x, y) => x - y);
    let start = list[0], prev = list[0];
    const flush = (end) => {
      const s = start - 300000, e = end;
      const l = lessonOf(date);
      const ov = l ? Math.max(0, Math.min(e, l[1]) - Math.max(s, l[0])) : 0;
      tIn += ov / 1000; tOut += (e - s - ov) / 1000;
    };
    for (let i = 1; i < list.length; i++) {
      if (list[i] - prev > 1800000) { flush(prev); start = list[i]; }
      prev = list[i];
    }
    flush(prev);
  }

  const actual = {
    submissions_total: att.length,
    submissions_during_lessons: att.filter((a) => ctx(a) === 'in').length,
    submissions_outside_lessons: att.filter((a) => ctx(a) === 'out').length,
    practice_days_total: days(() => true).size,
    practice_days_during_lessons: days((a) => ctx(a) === 'in').size,
    practice_days_outside_lessons: days((a) => ctx(a) === 'out').size,
    distinct_attempted_exercises_total: allEx.size,
    distinct_attempted_exercises_during_lessons: attIn.size,
    distinct_attempted_exercises_outside_lessons: attOut.size,
    distinct_exercises_attempted_in_both_contexts: both.length,
    first_observed_accepted_exercises_total: Object.keys(firstOk).length,
    first_observed_accepted_during_lessons: accIn,
    first_observed_accepted_outside_lessons: accOut,
    unaccepted_distinct_exercises_by_window_end: [...allEx].filter((e) => !firstOk[e]).length,
    exercise_revisits_on_later_dates: multiDate.length,
    revisits_of_accepted_exercises_on_later_dates: laterAfterAccepted,
    modelled_activity_seconds_total: Math.round(tIn + tOut),
    modelled_activity_seconds_during_lessons: Math.round(tIn),
    modelled_activity_seconds_outside_lessons: Math.round(tOut),
    rounded_display_total_minutes: Math.round((tIn + tOut) / 60),
    rounded_display_during_lessons_minutes: Math.round(tIn / 60),
    rounded_display_outside_lessons_minutes: Math.round(tOut / 60),
    date_only_announcement_day_attempts_of_unknown_order: att.filter((a) => a.date === '2026-10-26').length,
    strictly_post_announcement_attempts_when_announcement_time_unknown: att.filter((a) => a.date > '2026-10-26').length
  };
  const checks = [];
  for (const k of Object.keys(actual)) checks.push({ key: k, expected: expected[k], actual: actual[k], ok: expected[k] === actual[k] });
  const ds = JSON.stringify(Object.keys(daily).sort().map((d) => [d, daily[d]]));
  const es = JSON.stringify(Object.keys(expected.daily_first_accepted_counts).sort().map((d) => [d, expected.daily_first_accepted_counts[d]]));
  checks.push({ key: 'daily_first_accepted_counts', expected: es, actual: ds, ok: ds === es });
  // structural extras: X and Y roles, placeholders excluded
  const X = expected.exerciseX, Y = expected.exerciseY;
  const xs = att.filter((a) => a.ex === X), ys = att.filter((a) => a.ex === Y);
  const xOk = ctx(xs[0]) === 'out' && !!firstOk[X] && ctx(firstOk[X]) === 'in' && both.includes(X);
  const yOk = both.includes(Y) && !firstOk[Y] && ys.some((a) => ctx(a) === 'in') && ys.some((a) => ctx(a) === 'out');
  checks.push({ key: 'X first outside, first accepted inside', expected: true, actual: xOk, ok: xOk });
  checks.push({ key: 'Y both contexts, never accepted', expected: true, actual: yOk, ok: yOk });
  checks.push({ key: 'placeholders excluded', expected: 2, actual: rows.length - real.length, ok: rows.length - real.length === 2 });
  return { ok: checks.every((c) => c.ok), checks, actual };
}

module.exports = { rows, memberNames, config, expected, referenceCheck, PLAN, STATUS, STUDENT, COLUMNS, TITLES, COURSE_DIR };

if (require.main === module) {
  const res = referenceCheck();
  const w = Math.max(...res.checks.map((c) => c.key.length));
  for (const c of res.checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'} ${c.key.padEnd(w)}  verwacht=${c.expected}  berekend=${c.actual}`);
  console.log(res.ok ? '\nReferentiecontrole geslaagd.' : '\nReferentiecontrole MISLUKT.');
  process.exit(res.ok ? 0 : 1);
}

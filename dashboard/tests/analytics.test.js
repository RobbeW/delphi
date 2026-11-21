'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('../src/util.js');
const CAL_FNS = ['classifyMs', 'allocateInterval', 'lessonIntervals', 'timetableKnown', 'reportWindow', 'evaluationWindow'];
let calOk = false;
try {
  require('../src/calendar.js');
  calOk = CAL_FNS.every((f) => globalThis.DD.calendar && typeof globalThis.DD.calendar[f] === 'function');
} catch (e) { calOk = false; }
if (!calOk) require('./helpers/calendar-stub.js');
require('../src/analytics.js');
require('../src/feedback.js');

const DD = globalThis.DD;
const U = DD.util;

/* ---------- helpers ---------- */
const PREFS = {
  practice_window_days: 28, evaluation_lookback_days: 21, suggested_practice_days_per_week: 3,
  minimum_days_for_revisit: 2, last_minute_window_days: 2, cluster_gap_minutes: 30,
  activity_span_enabled: true, pre_first_submission_allowance_minutes: 5, include_activity_span_on_pdf: true
};
function mkConfig(opts = {}) {
  const withSlots = opts.slots !== false;
  return {
    version: 4,
    classes: [{ class_id: 'c1', display_name: 'C1', class_code: 'C1', school_year: '2026-2027', active: true, archived: false }],
    slots: withSlots ? [
      { slot_id: 's-ma', class_id: 'c1', weekday: 1, start: '11:15', end: '12:05', effective_from: '', effective_until: '' },
      { slot_id: 's-do', class_id: 'c1', weekday: 4, start: '08:30', end: '09:20', effective_from: '', effective_until: '' }
    ] : [],
    exceptions: opts.exceptions || [],
    evaluations: opts.evaluations || [],
    preferences: Object.assign({}, PREFS, opts.preferences || {})
  };
}
const STATUS = { w: 'incorrect_result', c: 'syntax_or_compilation_error', r: 'runtime_error', ok: 'accepted' };
/** events: [studentId, exerciseId, 'YYYY-MM-DD', 'HH:MM[:SS]', statusCode] */
function mkDataset(events, students) {
  let n = 1;
  const attempts = events.map(([sid, ex, date, time, st]) => ({
    submission_id: String(n++).padStart(6, '0'), student_id: sid, exercise_id: ex,
    ms: U.localToEpoch(date, time), submitted_at_original: `${date} ${time}`, local_date: date,
    raw_status: st, status: STATUS[st] || st, source_filename: `${ex}/${sid}.py`
  })).sort((a, b) => a.ms - b.ms || a.submission_id.localeCompare(b.submission_id));
  const st = {};
  const ids = new Set(attempts.map((a) => a.student_id));
  for (const id of ids) st[id] = { student_id: id, name: 'Leerling ' + id, first_name: '', last_name: '', username: id, email: '', labels: ['C1'], class_ids: ['c1'], mapped_status: 'mapped', manual: false };
  Object.assign(st, students || {});
  const exercises = {};
  for (const a of attempts) exercises[a.exercise_id] = { exercise_id: a.exercise_id, title: 'Titel ' + a.exercise_id, course_path: 'H1', observed_in_catalogue: true };
  return {
    sourceName: 'test', importedAt: 0, attempts, placeholders: [], students: st, exercises, detectedLabels: {},
    validation: { firstEventMs: attempts.length ? attempts[0].ms : null, lastEventMs: attempts.length ? attempts[attempts.length - 1].ms : null },
    archive: null
  };
}
const win = (a, b) => DD.calendar.reportWindow({ startDate: a, endDate: b });
const MON = '2026-10-26'; // Monday, slot 11:15-12:05
const TUE = '2026-10-27';

/* ---------- activity clusters ---------- */
test('09:00, 09:18, 09:42, 12:05, 12:20 → two clusters, 67 modelled minutes (no timetable)', () => {
  const ds = mkDataset(['09:00', '09:18', '09:42', '12:05', '12:20'].map((t) => ['s1', 'E1', TUE, t, 'w']));
  const eng = DD.analytics.createEngine(ds, mkConfig({ slots: false }));
  const cl = eng.clusters('s1');
  assert.equal(cl.length, 2);
  assert.deepEqual(cl.map((c) => c.count), [3, 2]);
  assert.deepEqual(cl.map((c) => c.index), [0, 1]);
  assert.deepEqual(cl.map((c) => c.observedSeconds), [42 * 60, 15 * 60]);
  const s = eng.summary('s1', win(TUE, TUE));
  assert.equal(s.activity.modelledSeconds.total, 4020);
  assert.equal(s.activity.displayMinutes.total, 67);
  assert.equal(s.activity.modelledSeconds.unknown, 4020);
  assert.equal(s.activity.modelledSeconds.outside, 0);
});

test('single submission → 0 observed, 300 s modelled, flagged', () => {
  const ds = mkDataset([['s1', 'E1', TUE, '15:00', 'ok']]);
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const [c] = eng.clusters('s1');
  assert.equal(c.observedSeconds, 0);
  assert.equal(c.modelledSeconds, 300);
  assert.equal(c.singleSubmission, true);
  assert.equal(c.assumedStartMs, c.firstMs - 300000);
  const s = eng.summary('s1', win(TUE, TUE));
  assert.equal(s.activity.singleSubmissionClusters, 1);
  assert.equal(s.activity.modelledSeconds.outside, 300);
});

test('cluster straddling the 12:05 lesson end splits seconds with one allowance', () => {
  const ds = mkDataset([['s1', 'E1', MON, '12:00', 'w'], ['s1', 'E1', MON, '12:10', 'ok']]);
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const [c] = eng.clusters('s1');
  assert.equal(c.modelledSeconds, 900);          // 11:55 → 12:10, one allowance
  assert.equal(c.alloc.inside, 600);             // 11:55 → 12:05
  assert.equal(c.alloc.outside, 300);            // 12:05 → 12:10
  assert.equal(c.alloc.inside + c.alloc.outside + c.alloc.unknown, c.modelledSeconds);
  const s = eng.summary('s1', win(MON, MON));
  assert.deepEqual(s.activity.modelledSeconds, { total: 900, inside: 600, outside: 300, unknown: 0 });
  assert.deepEqual(s.attempts.inside, 1);
  assert.deepEqual(s.attempts.outside, 1);
});

test('67-minute day on a lesson day: allocation by overlap, rounding after summing', () => {
  const ds = mkDataset(['09:00', '09:18', '09:42', '12:05', '12:20'].map((t) => ['s1', 'E1', MON, t, 'w']));
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const s = eng.summary('s1', win(MON, MON));
  assert.equal(s.activity.modelledSeconds.total, 4020);
  assert.equal(s.activity.modelledSeconds.inside, 300);  // 12:00-12:05 of the second cluster's allowance
  assert.equal(s.activity.modelledSeconds.outside, 3720);
  assert.deepEqual(s.activity.displayMinutes, { total: 67, inside: 5, outside: 62, unknown: 0 });
  assert.equal(s.dailyRows[0].modelledSeconds, 4020);
  assert.equal(s.dailyRows[0].clusters, 2);
});

test('equal gap stays in the same cluster; greater gap splits', () => {
  const ds = mkDataset([['s1', 'E1', TUE, '10:00', 'w'], ['s1', 'E1', TUE, '10:30', 'w'], ['s1', 'E1', TUE, '11:00:01', 'w']]);
  const eng = DD.analytics.createEngine(ds, mkConfig());
  assert.deepEqual(eng.clusters('s1').map((c) => c.count), [2, 1]);
});

test('activity span disabled → enabled:false and null modelled values', () => {
  const ds = mkDataset([['s1', 'E1', TUE, '10:00', 'w']]);
  const eng = DD.analytics.createEngine(ds, mkConfig({ preferences: { activity_span_enabled: false } }));
  const s = eng.summary('s1', win(TUE, TUE));
  assert.equal(s.activity.enabled, false);
  assert.equal(s.activity.modelledSeconds, null);
  assert.equal(s.activity.displayMinutes, null);
  assert.equal(s.dailyRows[0].modelledSeconds, null);
  assert.equal(s.dailyRows[0].modelledByContext, null);
  assert.equal(s.practiceDays.total.length, 1);
});

test('sensitivity recomputes clusters at 15/30/45 minutes', () => {
  const ds = mkDataset(['09:00', '09:18', '09:42', '12:05', '12:20'].map((t) => ['s1', 'E1', TUE, t, 'w']));
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const res = eng.sensitivity('s1', win(TUE, TUE));
  assert.deepEqual(res.map((r) => r.gapMinutes), [15, 30, 45]);
  assert.deepEqual(res.map((r) => r.clusters), [4, 2, 2]);
  assert.equal(res[1].modelledSeconds.total, 4020);
  assert.equal(res[0].modelledSeconds.total, (5 + 5 + 5 + 15 + 5) * 60);  // 18- and 24-minute gaps split at 15
});

/* ---------- exercise accounting ---------- */
test('10 attempted inside + 4 outside with 2 overlap → 12 distinct, never summed', () => {
  const ev = [];
  for (let i = 1; i <= 10; i++) ev.push(['s1', 'E' + i, MON, `11:${String(15 + i).padStart(2, '0')}`, 'w']);
  for (const i of [9, 10, 11, 12]) ev.push(['s1', 'E' + i, TUE, `18:${String(10 + i).padStart(2, '0')}`, 'w']);
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig());
  const s = eng.summary('s1', win(MON, TUE));
  assert.equal(s.attempted.inside.length, 10);
  assert.equal(s.attempted.outside.length, 4);
  assert.deepEqual(s.attempted.overlapInsideOutside, ['E10', 'E9']);
  assert.equal(s.attempted.total.length, 12);
  assert.deepEqual(s.practiceDays.inside, [MON]);
  assert.deepEqual(s.practiceDays.outside, [TUE]);
});

test('many wrong then several correct → one newly accepted at the first correct', () => {
  const ev = [['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '11:22', 'c'], ['s1', 'E1', MON, '11:24', 'r'],
    ['s1', 'E1', MON, '11:26', 'w'], ['s1', 'E1', TUE, '19:00', 'ok'], ['s1', 'E1', TUE, '19:05', 'ok'], ['s1', 'E1', TUE, '19:09', 'ok']];
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig());
  const o = eng.outcomes('s1').E1;
  assert.equal(o.firstAcceptedMs, U.localToEpoch(TUE, '19:00'));
  assert.equal(o.firstAcceptedContext, 'outside');
  assert.equal(o.attemptCount, 7);
  assert.equal(eng.attempts('s1').filter((a) => a.isFirstCorrect).length, 1);
  const s = eng.summary('s1', win(MON, TUE));
  assert.deepEqual(s.newlyAccepted, { total: ['E1'], inside: [], outside: ['E1'], unknown: [] });
  assert.deepEqual(s.errorToAccepted, ['E1']);
  assert.deepEqual(s.resumedWhileUnfinished, ['E1']);
  assert.deepEqual(s.laterReviewAfterSuccess, []);
  assert.equal(s.attempts.byStatus.accepted, 3);
  assert.equal(s.dailyRows.find((r) => r.date === TUE).newlyAccepted, 1);
});

test('accepted before the window and correct again inside → not newly accepted, later review', () => {
  const ev = [['s1', 'E1', '2026-10-19', '11:20', 'ok'], ['s1', 'E1', MON, '11:30', 'ok'], ['s1', 'E2', MON, '11:40', 'w']];
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig());
  const s = eng.summary('s1', win(MON, '2026-11-01'));
  assert.deepEqual(s.newlyAccepted.total, []);
  assert.deepEqual(s.acceptedBeforeWindow, ['E1']);
  assert.deepEqual(s.laterReviewAfterSuccess, ['E1']);
  assert.deepEqual(s.unresolved, ['E2']);
  assert.deepEqual(s.attempted.total, ['E1', 'E2']);
  assert.ok(!s.revisited.includes('E1'));  // only one date inside the window
});

test('newly accepted contexts are disjoint and reconcile to the total', () => {
  const ev = [['s1', 'E1', MON, '11:20', 'ok'], ['s1', 'E2', TUE, '20:00', 'ok'], ['s1', 'E3', MON, '11:50', 'w'], ['s1', 'E3', TUE, '20:10', 'ok'],
    ['s2', 'E1', TUE, '10:00', 'ok']];
  const ds = mkDataset(ev, { s2: { student_id: 's2', name: 'Z', labels: [], class_ids: [], mapped_status: 'unmapped', manual: false } });
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const s = eng.summary('s1', win(MON, TUE));
  const n = s.newlyAccepted;
  assert.equal(n.inside.length + n.outside.length + n.unknown.length, n.total.length);
  assert.equal(new Set([...n.inside, ...n.outside, ...n.unknown]).size, n.total.length);
  assert.deepEqual(s.newlyAccepted, { total: ['E1', 'E2', 'E3'], inside: ['E1'], outside: ['E2', 'E3'], unknown: [] });
  const s2 = eng.summary('s2', win(MON, TUE));
  assert.deepEqual(s2.newlyAccepted.unknown, ['E1']);
});

test('cross-context kinds', () => {
  const ev = [['s1', 'X', TUE, '19:00', 'w'], ['s1', 'X', '2026-11-02', '11:30', 'ok'],      // outside → accepted inside
    ['s1', 'Y', MON, '11:30', 'w'], ['s1', 'Y', TUE, '19:10', 'w'],                          // both contexts, not accepted
    ['s1', 'Z', MON, '11:40', 'w'], ['s1', 'Z', TUE, '19:20', 'ok']];                        // inside → accepted outside
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig());
  const s = eng.summary('s1', win(MON, '2026-11-02'));
  const kinds = Object.fromEntries(s.crossContext.map((c) => [c.exercise_id, c.kind]));
  assert.deepEqual(kinds, { X: 'outside_then_accepted_inside', Y: 'both_contexts_not_accepted', Z: 'inside_then_accepted_outside' });
});

test('no timetable → all unknown, never outside; unmapped student → unknown', () => {
  const ev = [['s1', 'E1', MON, '11:30', 'w'], ['s1', 'E1', TUE, '22:00', 'ok']];
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig({ slots: false }));
  const s = eng.summary('s1', win(MON, TUE));
  assert.equal(s.attempts.unknown, 2);
  assert.equal(s.attempts.outside, 0);
  assert.equal(s.timetableKnown, false);
  assert.equal(s.activity.modelledSeconds.outside, 0);
  assert.equal(s.activity.modelledSeconds.unknown, 600);
  assert.deepEqual(s.newlyAccepted.unknown, ['E1']);

  const ds2 = mkDataset(ev, { s1: { student_id: 's1', name: 'A', labels: [], class_ids: ['c1'], mapped_status: 'ambiguous', manual: false } });
  const eng2 = DD.analytics.createEngine(ds2, mkConfig());
  assert.equal(eng2.classOf('s1'), null);
  assert.ok(eng2.attempts('s1').every((a) => a.context === 'unknown'));
  assert.deepEqual(eng2.studentIds('c1'), []);
});

test('holiday exception: lesson-time attempt on a holiday is outside', () => {
  const ev = [['s1', 'E1', '2026-11-05', '08:45', 'ok']];
  const cfg = mkConfig({ exceptions: [{ exception_id: 'h', class_id: 'c1', date: '2026-11-05', type: 'holiday', slot_id: '', replacement_slots: [], note: '' }] });
  const s = DD.analytics.createEngine(mkDataset(ev), cfg).summary('s1', win('2026-11-05', '2026-11-05'));
  assert.equal(s.attempts.outside, 1);
  assert.equal(s.dailyRows[0].isHoliday, true);
  assert.equal(s.dailyRows[0].isLessonDay, false);
});

/* ---------- practice days and revisits ---------- */
test('five attempts on the same day → one practice day', () => {
  const ev = ['10:00', '10:05', '10:10', '10:15', '10:20'].map((t, i) => ['s1', 'E1', TUE, t, i === 4 ? 'ok' : 'w']);
  const s = DD.analytics.createEngine(mkDataset(ev), mkConfig()).summary('s1', win(MON, '2026-11-01'));
  assert.deepEqual(s.practiceDays.total, [TUE]);
  assert.deepEqual(s.revisited, []);
  assert.equal(s.dailyRows.length, 1);
  assert.equal(s.dailyRows[0].attempts, 5);
});

test('same exercise on two dates → one revisited exercise; placeholders are ignored', () => {
  const ds = mkDataset([['s1', 'E1', MON, '11:30', 'w'], ['s1', 'E1', '2026-10-29', '08:40', 'w']]);
  ds.placeholders.push({ student_id: 's1', exercise_id: 'E9', source_filename: 'E9/s1.py', metadata_origin: 'info.csv' });
  const s = DD.analytics.createEngine(ds, mkConfig()).summary('s1', win(MON, '2026-11-01'));
  assert.deepEqual(s.revisited, ['E1']);
  assert.deepEqual(s.practiceDays.total, [MON, '2026-10-29']);
  assert.deepEqual(s.attempted.total, ['E1']);
  assert.deepEqual(s.gapsBetweenPracticeDays, [3]);
  assert.equal(s.isoWeeks.length, 1);
  assert.equal(s.isoWeeks[0].practiceDays, 2);
});

test('changing gap or allowance changes only modelled spans', () => {
  const ev = [['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '11:44', 'w'], ['s1', 'E1', MON, '14:00', 'ok'],
    ['s1', 'E2', '2026-10-29', '08:40', 'w'], ['s1', 'E2', '2026-11-03', '19:00', 'ok'], ['s1', 'E3', '2026-11-04', '19:00', 'ok']];
  const ds = mkDataset(ev);
  const w = win(MON, '2026-11-08');
  const a = DD.analytics.createEngine(ds, mkConfig());
  const b = DD.analytics.createEngine(ds, mkConfig({ preferences: { cluster_gap_minutes: 10, pre_first_submission_allowance_minutes: 0 } }));
  const sa = a.summary('s1', w), sb = b.summary('s1', w);
  assert.notEqual(sa.activity.modelledSeconds.total, sb.activity.modelledSeconds.total);
  assert.notEqual(sa.activity.clusters, sb.activity.clusters);
  for (const k of ['practiceDays', 'revisited', 'attempted', 'newlyAccepted', 'resumedWhileUnfinished', 'laterReviewAfterSuccess', 'isoWeeks']) {
    assert.deepEqual(sa[k], sb[k], k);
  }
  assert.deepEqual(DD.feedback.select(sa, { config: a.config }), DD.feedback.select(sb, { config: b.config }));
});

test('summary clips modelled intervals to the window', () => {
  const ds = mkDataset([['s1', 'E1', TUE, '00:02', 'w']]);
  const eng = DD.analytics.createEngine(ds, mkConfig({ slots: false }));
  assert.equal(eng.clusters('s1')[0].modelledSeconds, 300);
  const s = eng.summary('s1', win(TUE, TUE));
  assert.equal(s.activity.modelledSeconds.total, 120);
});

/* ---------- announcement windows ---------- */
function annEngine(today) {
  const ev = [
    ['s1', 'E1', MON, '08:00', 'w'], ['s1', 'E1', MON, '11:30', 'ok'], ['s1', 'E2', MON, '20:00', 'w'],
    ['s1', 'E2', '2026-10-29', '08:40', 'ok'], ['s1', 'E3', '2026-11-04', '19:00', 'w'], ['s1', 'E3', '2026-11-12', '10:00', 'ok']
  ];
  const evaluation = { evaluation_id: 'ev1', class_id: 'c1', title: 'Toets', date: '2026-11-12', start_time: '', duration_minutes: null,
    internal_planned_on: '', announcement_date: MON, announcement_time: '', status: 'upcoming', change_log: [] };
  const cfg = mkConfig({ evaluations: [evaluation] });
  return { eng: DD.analytics.createEngine(mkDataset(ev), cfg, { today }), evaluation, cfg };
}

test('date-only announcement: ambiguous day vs strictly-after counts; test date excluded', () => {
  const { eng, evaluation } = annEngine('2026-11-21');
  const ea = eng.evaluationAnalysis('c1', evaluation);
  const s = ea.class.students[0].summary;
  assert.equal(s.window.provisional, true);
  assert.equal(s.attempts.total, 5);                 // 12 Nov (test date) excluded
  assert.equal(s.announcement.ambiguousDayAttempts, 3);
  assert.equal(s.announcement.strictPostAttempts, 2);
  assert.equal(s.dailyRows[0].ambiguousOrder, true);
  assert.equal(ea.strictClass.students[0].summary.attempts.total, 2);
  assert.equal(ea.strictClass.students[0].summary.practiceDays.total.includes(MON), false);
  assert.equal(ea.future, false);
  assert.equal(ea.generalPracticeOnly, true);
  assert.equal(ea.leftCensored, false);
  assert.equal(ea.calendar.length, U.daysBetween(MON, '2026-11-11') + 1);
  assert.equal(ea.calendar[0].date, MON);
  assert.equal(ea.calendar[ea.calendar.length - 1].date, '2026-11-11');
  assert.equal(ea.thirds.length, 3);
  assert.equal(ea.thirds.reduce((t, x) => t + x.attempts, 0), 5);
  assert.equal(ea.lastMinute.startDate, '2026-11-10');
});

test('future evaluation flags future dates; left-censoring when data starts after announcement', () => {
  const { eng, evaluation } = annEngine('2026-11-01');
  const ea = eng.evaluationAnalysis('c1', evaluation);
  assert.equal(ea.future, true);
  assert.equal(ea.elapsedDays + ea.remainingDays, ea.calendar.length);
  assert.ok(ea.calendar.find((d) => d.date === '2026-11-02').isFuture);
  assert.ok(!ea.calendar.find((d) => d.date === '2026-11-01').isFuture);
  assert.equal(ea.daysSinceAnnouncement, 6);

  const late = mkDataset([['s1', 'E1', '2026-11-04', '19:00', 'w']]);
  const ea2 = DD.analytics.createEngine(late, mkConfig(), { today: '2026-11-21' }).evaluationAnalysis('c1', evaluation);
  assert.equal(ea2.leftCensored, true);
});

/* ---------- class summary ---------- */
test('class summary: excluded students left out, exercise table counts students', () => {
  const ev = [['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '11:21', 'w'], ['s1', 'E1', MON, '11:22', 'ok'],
    ['s2', 'E1', TUE, '19:00', 'ok'], ['s3', 'E1', TUE, '19:00', 'ok']];
  const ds = mkDataset(ev);
  ds.students.s3.mapped_status = 'excluded';
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const cs = eng.classSummary('c1', win(MON, TUE));
  assert.equal(cs.studentCount, 2);
  assert.deepEqual(cs.students.map((x) => x.student_id), ['s1', 's2']);
  assert.equal(cs.exerciseTable.length, 1);
  assert.equal(cs.exerciseTable[0].attemptedStudents, 2);
  assert.equal(cs.exerciseTable[0].newlyAcceptedStudents, 2);
  assert.equal(cs.exerciseTable[0].inside, 1);
  assert.equal(cs.exerciseTable[0].outside, 1);
  assert.deepEqual(cs.attemptsByContext, { inside: 3, outside: 1, unknown: 0 });
  assert.deepEqual(cs.practiceDayDistribution, [1, 1]);
  assert.equal(cs.medianPracticeDays, 1);
  assert.equal(cs.days.length, 2);
  assert.equal(cs.days[0].activeStudents, 1);
  assert.equal(cs.weeks[0].activeStudents, 2);
  assert.ok(!JSON.stringify(cs.practiceDayDistribution).includes('s1'));
});

/* ---------- feedback ---------- */
const BANNED = /thuis|huiswerk|zelfstandig|studietijd/i;
test('feedback: at most two messages, spec texts, no banned words', () => {
  const scenarios = [];
  const { eng, evaluation } = annEngine('2026-11-21');
  const ea = eng.evaluationAnalysis('c1', evaluation);
  scenarios.push([ea.class.students[0].summary, { evaluationAnalysis: ea, config: eng.config }]);
  const f = annEngine('2026-11-08');
  const eaF = f.eng.evaluationAnalysis('c1', f.evaluation);
  scenarios.push([eaF.class.students[0].summary, { evaluationAnalysis: eaF, config: f.cfg }]);
  const noTt = DD.analytics.createEngine(mkDataset([['s1', 'E1', TUE, '10:00', 'w'], ['s1', 'E1', '2026-11-05', '10:00', 'w']]), mkConfig({ slots: false }));
  scenarios.push([noTt.summary('s1', win(MON, '2026-11-15')), { config: noTt.config }]);
  const conc = DD.analytics.createEngine(mkDataset([
    ...['10:00', '10:05', '10:10', '10:15', '10:20', '10:25'].map((t) => ['s1', 'E1', TUE, t, 'w']), ['s1', 'E2', '2026-11-03', '19:00', 'ok']]), mkConfig());
  const cs = conc.summary('s1', win(MON, '2026-11-15'));
  scenarios.push([cs, { config: conc.config }]);
  for (const [s, o] of scenarios) {
    const fb = DD.feedback.select(s, o);
    assert.ok(fb.length <= 2);
    for (const m of fb) {
      assert.equal(m.text_nl, DD.feedback.TEXT[m.rule_id]);
      assert.ok(m.evidence_nl && m.evidence_nl.length > 10);
      assert.ok(!BANNED.test(m.text_nl + ' ' + m.evidence_nl), m.rule_id);
    }
  }
  const ids = (i) => DD.feedback.select(scenarios[i][0], scenarios[i][1]).map((m) => m.rule_id);
  assert.ok(ids(2).includes('unknown_context'));
  assert.equal(ids(3)[0], 'single_day_concentration');
  assert.ok(ids(1).every((id) => id !== 'late_recorded_activity_only' && id !== 'report_short_practice_spread'));
  assert.ok(DD.feedback.ACTIVITY_SPAN_CAVEAT.startsWith('De geschatte activiteitsspanne'));
});

test('feedback guard: concentration on a scheduled-lesson day does not trigger', () => {
  const ev = ['11:20', '11:25', '11:30', '11:35', '11:40'].map((t) => ['s1', 'E1', MON, t, 'w']);
  ev.push(['s1', 'E2', '2026-11-03', '19:00', 'ok']);
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig());
  const fb = DD.feedback.select(eng.summary('s1', win(MON, '2026-11-15')), { config: eng.config });
  assert.ok(!fb.some((m) => m.rule_id === 'single_day_concentration'));
});

test('feedback: late_recorded_activity_only only for past window with known announcement', () => {
  const evaluation = { evaluation_id: 'ev1', class_id: 'c1', title: 'T', date: '2026-11-12', start_time: '', announcement_date: MON, announcement_time: '', status: 'completed' };
  const ds = mkDataset([['s0', 'E0', '2026-10-20', '10:00', 'w'], ['s1', 'E1', '2026-11-10', '19:00', 'w'], ['s1', 'E1', '2026-11-11', '19:00', 'ok']]);
  const past = DD.analytics.createEngine(ds, mkConfig(), { today: '2026-11-20' });
  const ea = past.evaluationAnalysis('c1', evaluation);
  const s = ea.class.students.find((x) => x.student_id === 's1').summary;
  assert.equal(DD.feedback.select(s, { evaluationAnalysis: ea, config: past.config })[0].rule_id, 'late_recorded_activity_only');
  const noAnn = Object.assign({}, evaluation, { announcement_date: '' });
  const ea2 = past.evaluationAnalysis('c1', noAnn);
  const s2 = ea2.class.students.find((x) => x.student_id === 's1').summary;
  assert.ok(!DD.feedback.select(s2, { evaluationAnalysis: ea2, config: past.config }).some((m) => m.rule_id === 'late_recorded_activity_only'));
});

/* ---------- regression fixture (optional) ---------- */
const FIXTURE = path.join(__dirname, 'fixtures', 'fixture-3nw2.js');
test('3NW2 regression fixture reproduces the spec aggregates', { skip: !fs.existsSync(FIXTURE) || !fs.existsSync(path.join(__dirname, '..', 'src', 'importer.js')) }, () => {
  require('../src/csv.js');
  require('../src/importer.js');
  const f = require(FIXTURE);
  const ds = DD.importer.fromRows(f.rows, { memberNames: f.memberNames, sourceName: 'fixture' });
  DD.importer.applyClassMapping(ds, f.config);
  const eng = DD.analytics.createEngine(ds, f.config, { today: '2026-11-21' });
  const ea = eng.evaluationAnalysis('3nw2', f.config.evaluations[0]);
  const s = ea.class.students[0].summary;
  const x = f.expected;
  assert.equal(s.attempts.total, x.submissions_total);
  assert.equal(s.attempts.inside, x.submissions_during_lessons);
  assert.equal(s.attempts.outside, x.submissions_outside_lessons);
  assert.equal(s.practiceDays.total.length, x.practice_days_total);
  assert.equal(s.practiceDays.inside.length, x.practice_days_during_lessons);
  assert.equal(s.practiceDays.outside.length, x.practice_days_outside_lessons);
  assert.equal(s.attempted.total.length, x.distinct_attempted_exercises_total);
  assert.equal(s.attempted.inside.length, x.distinct_attempted_exercises_during_lessons);
  assert.equal(s.attempted.outside.length, x.distinct_attempted_exercises_outside_lessons);
  assert.equal(s.attempted.overlapInsideOutside.length, x.distinct_exercises_attempted_in_both_contexts);
  assert.equal(s.newlyAccepted.total.length, x.first_observed_accepted_exercises_total);
  assert.equal(s.newlyAccepted.inside.length, x.first_observed_accepted_during_lessons);
  assert.equal(s.newlyAccepted.outside.length, x.first_observed_accepted_outside_lessons);
  assert.equal(s.unresolved.length, x.unaccepted_distinct_exercises_by_window_end);
  assert.equal(s.revisited.length, x.exercise_revisits_on_later_dates);
  assert.equal(s.laterReviewAfterSuccess.length, x.revisits_of_accepted_exercises_on_later_dates);
  assert.deepEqual(Object.fromEntries(s.dailyRows.map((r) => [r.date, r.newlyAccepted])), x.daily_first_accepted_counts);
  assert.equal(Math.round(s.activity.modelledSeconds.total), x.modelled_activity_seconds_total);
  assert.equal(Math.round(s.activity.modelledSeconds.inside), x.modelled_activity_seconds_during_lessons);
  assert.equal(Math.round(s.activity.modelledSeconds.outside), x.modelled_activity_seconds_outside_lessons);
  assert.equal(s.activity.displayMinutes.total, x.rounded_display_total_minutes);
  assert.equal(s.activity.displayMinutes.inside, x.rounded_display_during_lessons_minutes);
  assert.equal(s.activity.displayMinutes.outside, x.rounded_display_outside_lessons_minutes);
  assert.equal(s.announcement.ambiguousDayAttempts, x.date_only_announcement_day_attempts_of_unknown_order);
  assert.equal(s.announcement.strictPostAttempts, x.strictly_post_announcement_attempts_when_announcement_time_unknown);
  const kinds = Object.fromEntries(s.crossContext.map((c) => [c.exercise_id, c.kind]));
  assert.equal(kinds[x.exerciseX], 'outside_then_accepted_inside');
  assert.equal(kinds[x.exerciseY], 'both_contexts_not_accepted');
  const fb = DD.feedback.select(s, { evaluationAnalysis: ea, config: f.config });
  assert.ok(fb.length <= 2);
});

/* ---------- performance ---------- */
test('5 000 students × 50 attempts: class summary in a couple of seconds', () => {
  const attempts = [];
  const students = {};
  const base = U.localToEpoch('2026-10-05', '08:00');
  let n = 0;
  for (let s = 0; s < 5000; s++) {
    const sid = 'S' + s;
    students[sid] = { student_id: sid, name: sid, labels: [], class_ids: ['c1'], mapped_status: 'mapped', manual: false };
    for (let i = 0; i < 50; i++) {
      const ms = base + ((s * 7919 + i * 104729) % (27 * 86400)) * 1000;
      attempts.push({ submission_id: String(n++), student_id: sid, exercise_id: 'E' + (i % 20), ms, local_date: U.localDate(ms),
        status: i % 3 ? 'incorrect_result' : 'accepted', raw_status: '', submitted_at_original: '', source_filename: '' });
    }
  }
  attempts.sort((a, b) => a.ms - b.ms);
  const ds = { attempts, placeholders: [], students, exercises: {}, validation: {} };
  const t0 = Date.now();
  const eng = DD.analytics.createEngine(ds, mkConfig());
  const cs = eng.classSummary('c1', win('2026-10-05', '2026-11-01'));
  const dt = Date.now() - t0;
  assert.equal(cs.studentCount, 5000);
  assert.equal(cs.attemptsByContext.inside + cs.attemptsByContext.outside + cs.attemptsByContext.unknown, 250000);
  assert.ok(dt < 6000, `took ${dt} ms`);
  console.log(`# perf: engine + class summary for 250 000 attempts in ${dt} ms`);
});

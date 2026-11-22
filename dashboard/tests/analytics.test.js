'use strict';
// De vijf signalen (README) en de feedback, met kleine handgemaakte datasets.
const test = require('node:test');
const assert = require('node:assert/strict');

require('../src/util.js');
require('../src/calendar.js');
require('../src/analytics.js');
require('../src/feedback.js');
const DD = globalThis.DD;
const U = DD.util;

/* ---------- helpers ---------- */
function mkConfig(opts = {}) {
  return {
    version: 5,
    classes: [{ class_id: 'c1', display_name: 'C1', class_code: 'C1', school_year: '', active: true, archived: false }],
    slots: opts.slots === false ? [] : [
      { slot_id: 's-ma', class_id: 'c1', weekday: 1, start: '11:15', end: '12:05', effective_from: '', effective_until: '' },
      { slot_id: 's-do', class_id: 'c1', weekday: 4, start: '08:30', end: '09:20', effective_from: '', effective_until: '' }
    ],
    exceptions: opts.exceptions || [],
    evaluations: opts.evaluations || []
  };
}
const STATUS = { w: 'incorrect_result', c: 'syntax_or_compilation_error', ok: 'accepted' };
/** events: [studentId, exerciseId, 'YYYY-MM-DD', 'HH:MM', statusCode, series?] */
function mkDataset(events, extraStudents) {
  let n = 1;
  const attempts = events.map(([sid, ex, date, time, st, series]) => ({
    submission_id: String(n++).padStart(6, '0'), student_id: sid, exercise_id: ex,
    ms: U.localToEpoch(date, time), local_date: date, status: STATUS[st] || st, series: series || 'R1'
  })).sort((a, b) => a.ms - b.ms);
  const students = {};
  for (const id of new Set(attempts.map((a) => a.student_id))) {
    students[id] = { student_id: id, name: 'Leerling ' + id, labels: ['C1'], class_ids: ['c1'], mapped_status: 'mapped' };
  }
  Object.assign(students, extraStudents || {});
  return {
    attempts, students, exercises: {},
    validation: { firstEventMs: attempts.length ? attempts[0].ms : null, lastEventMs: attempts.length ? attempts[attempts.length - 1].ms : null }
  };
}
const period = (a, b) => Object.assign(DD.calendar.reportWindow({ startDate: a, endDate: b }), { evaluation: null, announcementDate: null });
const MON = '2026-10-26'; // maandag, les 11:15-12:05
const TUE = '2026-10-27';
const signalsOf = (events, p, cfg) => DD.analytics.createEngine(mkDataset(events), cfg || mkConfig()).signals('s1', p);

/* ---------- lescontext ---------- */
test('lesson time is inside, the rest outside; no timetable counts as outside', () => {
  const ev = [['s1', 'E1', MON, '11:15', 'w'], ['s1', 'E1', MON, '12:05', 'w'], ['s1', 'E1', TUE, '19:00', 'w']];
  const s = signalsOf(ev, period(MON, TUE));
  assert.deepEqual(s.days.filter((d) => d.inside + d.outside).map((d) => [d.date, d.inside, d.outside]), [[MON, 1, 1], [TUE, 0, 1]]);
  assert.equal(s.timetableKnown, true);
  const n = signalsOf(ev, period(MON, TUE), mkConfig({ slots: false }));
  assert.equal(n.spread.outsideDays, 2);
  assert.equal(n.timetableKnown, false);
});

test('a holiday removes the lesson: lesson-time work counts as outside', () => {
  const cfg = mkConfig({ exceptions: [{ exception_id: 'x', class_id: 'c1', date: MON, type: 'holiday', slot_id: '', replacement_slots: [], note: '' }] });
  const s = signalsOf([['s1', 'E1', MON, '11:30', 'w']], period(MON, MON), cfg);
  assert.equal(s.spread.outsideDays, 1);
  assert.equal(s.days[0].isHoliday, true);
});

/* ---------- 1. spreiding ---------- */
test('spread: outside days, weeks, longest gap; flagged below three days', () => {
  const ev = [['s1', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', TUE, '20:00', 'w'], ['s1', 'E2', '2026-11-03', '19:00', 'w'], ['s1', 'E3', MON, '11:30', 'w']];
  const s = signalsOf(ev, period(MON, '2026-11-08'));
  assert.equal(s.spread.outsideDays, 2);
  assert.equal(s.spread.weeks, 2);
  assert.equal(s.spread.longestGap, 7);
  assert.equal(s.spread.flag, true);
  assert.equal(s.spread.reason, 'fewDays');
});

test('spread: three outside days on a short period are fine; 60 % on one day is flagged', () => {
  const ok = signalsOf([['s1', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', '2026-10-28', '19:00', 'w'], ['s1', 'E1', '2026-10-30', '19:00', 'w']], period(MON, '2026-11-08'));
  assert.equal(ok.spread.flag, false);
  const short = signalsOf([['s1', 'E1', TUE, '19:00', 'w']], period(MON, '2026-10-30'));
  assert.equal(short.spread.flag, false, 'periode korter dan 7 dagen');
  const ev = [TUE, '2026-10-28', '2026-10-30'].map((d) => ['s1', 'E1', d, '19:00', 'w']);
  for (const t of ['19:05', '19:10', '19:15']) ev.push(['s1', 'E1', '2026-10-30', t, 'w']);
  const one = signalsOf(ev, period(MON, '2026-11-08'));
  assert.equal(one.spread.topDayShare, 4 / 6);
  assert.equal(one.spread.flag, true);
  assert.equal(one.spread.reason, 'oneDay');
});

/* ---------- 2. afwisseling ---------- */
test('interleave: a session mixes when it has two series; gap over 30 minutes starts a new session', () => {
  const ev = [
    ['s1', 'E1', TUE, '19:00', 'w', 'A'], ['s1', 'E2', TUE, '19:20', 'w', 'B'],   // sessie 1: gemengd
    ['s1', 'E1', TUE, '20:00', 'w', 'A'], ['s1', 'E1', TUE, '20:30', 'w', 'A'],   // sessie 2 (40 min pauze); 30 min blijft samen
    ['s1', 'E3', '2026-10-28', '19:00', 'w', 'A']                                   // sessie 3
  ];
  const s = signalsOf(ev, period(MON, '2026-11-01'));
  assert.equal(s.interleave.sessions, 3);
  assert.equal(s.interleave.mixed, 1);
  assert.equal(s.interleave.flag, false);   // 33 % >= 25 %
  const blocked = signalsOf(ev.map((e) => e.slice(0, 5).concat('A')), period(MON, '2026-11-01'));
  assert.equal(blocked.interleave.flag, true);
  const few = signalsOf(ev.slice(0, 2).map((e) => e.slice(0, 5).concat('A')), period(MON, '2026-11-01'));
  assert.equal(few.interleave.flag, false, 'minder dan 3 sessies');
});

/* ---------- 3. opgelost ---------- */
test('solved: first correct ever counts once; earlier correct does not; returned = two dates', () => {
  const ev = [['s1', 'E0', '2026-10-20', '19:00', 'ok'], ['s1', 'E0', TUE, '19:00', 'ok'],
    ['s1', 'E1', TUE, '19:05', 'w'], ['s1', 'E1', TUE, '19:06', 'ok'], ['s1', 'E1', TUE, '19:07', 'ok']];
  const s = signalsOf(ev, period(MON, '2026-11-01'));
  assert.deepEqual(s.solved.solvedIds, ['E1']);
  assert.deepEqual(s.solved.returnedIds, []);
  assert.equal(s.solved.flag, false);
  const five = [];
  for (let i = 1; i <= 5; i++) five.push(['s1', 'E' + i, TUE, `19:0${i}`, 'ok']);
  assert.equal(signalsOf(five, period(MON, '2026-11-01')).solved.flag, true);
  five.push(['s1', 'E1', '2026-10-29', '19:00', 'ok']);
  const back = signalsOf(five, period(MON, '2026-11-01'));
  assert.deepEqual(back.solved.returnedIds, ['E1']);
  assert.equal(back.solved.flag, false);
});

/* ---------- 4. oefentijd ---------- */
test('practice time: last - first + 5 minutes per session, split at the lesson end', () => {
  const ev = ['09:00', '09:18', '09:42', '12:05', '12:20'].map((t) => ['s1', 'E1', TUE, t, 'w']);
  const s = signalsOf(ev, period(TUE, TUE));
  assert.equal(s.time.totalSeconds, (47 + 20) * 60);
  assert.equal(s.time.totalMinutes, 67);
  const lesson = signalsOf([['s1', 'E1', MON, '12:00', 'w'], ['s1', 'E1', MON, '12:20', 'w']], period(MON, MON));
  assert.equal(lesson.time.totalSeconds, 25 * 60);
  assert.equal(lesson.time.outsideSeconds, 15 * 60);   // 12:05-12:20; de aanloop 11:55-12:00 valt in de les
  const single = signalsOf([['s1', 'E1', TUE, '00:02', 'w']], period(TUE, TUE));
  assert.equal(single.time.totalSeconds, 120, 'aanloop geknipt op middernacht');
});

/* ---------- 5. aanloop ---------- */
test('lead-up: share of submissions in the two days before the test', () => {
  const evaluation = { evaluation_id: 'e', class_id: 'c1', title: 'T', date: '2026-11-12', announcement_date: MON };
  const ev = [['s1', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', '2026-11-10', '19:00', 'w'], ['s1', 'E1', '2026-11-11', '19:00', 'w'],
    ['s1', 'E1', '2026-11-11', '19:10', 'w'], ['s1', 'E1', '2026-11-12', '08:00', 'w']];
  const eng = DD.analytics.createEngine(mkDataset(ev), mkConfig({ evaluations: [evaluation] }));
  const p = eng.period(evaluation);
  assert.equal(p.startDate, MON);
  assert.equal(p.endDate, '2026-11-11');
  const s = eng.signals('s1', p);
  assert.equal(s.submissions, 4, 'de toetsdag zelf telt niet');
  assert.equal(s.leadUp.lastCount, 3);
  assert.equal(s.leadUp.flag, false, 'minder dan 5 inzendingen');
  ev.push(['s1', 'E1', '2026-11-11', '19:20', 'w']);
  const s2 = DD.analytics.createEngine(mkDataset(ev), mkConfig()).signals('s1', p);
  assert.equal(s2.leadUp.share, 4 / 5);
  assert.equal(s2.leadUp.flag, true);
  assert.equal(s2.flags[0], 'leadUp');
  assert.equal(signalsOf(ev, period(MON, '2026-11-11')).leadUp, null, 'zonder toets geen aanloop');
});

test('period without a test: the last 28 days in the data', () => {
  const eng = DD.analytics.createEngine(mkDataset([['s1', 'E1', '2026-11-20', '19:00', 'w']]), mkConfig());
  const p = eng.period(null);
  assert.equal(p.endDate, '2026-11-20');
  assert.equal(p.startDate, '2026-10-24');
});

/* ---------- klas ---------- */
test('class signals: only mapped, not excluded students, sorted by name', () => {
  const ds = mkDataset([['s2', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', TUE, '19:00', 'w'], ['s3', 'E1', TUE, '19:00', 'w']],
    { x: { student_id: 'x', name: 'Zonder klas', labels: [], class_ids: [], mapped_status: 'unmapped' } });
  ds.students.s3.excluded = true;
  const rows = DD.analytics.createEngine(ds, mkConfig()).classSignals('c1', period(MON, TUE));
  assert.deepEqual(rows.map((r) => r.student_id), ['s1', 's2']);
});

/* ---------- feedback ---------- */
test('feedback: at most two sentences in priority order, otherwise one confirmation', () => {
  const s = { flags: ['leadUp', 'spread', 'interleave'], submissions: 10,
    leadUp: { lastCount: 6, share: 0.6 }, spread: { outsideDays: 1, reason: 'fewDays' }, interleave: { mixed: 0, sessions: 4 }, solved: { count: 0 } };
  const msgs = DD.feedback.select(s);
  assert.deepEqual(msgs.map((m) => m.key), ['leadUp', 'spread']);
  assert.match(msgs[0].evidence_nl, /6 van je 10 inzendingen \(60 %\)/);
  const ok = DD.feedback.select({ flags: [], spread: { outsideDays: 4 }, interleave: { mixed: 2, sessions: 3 } });
  assert.deepEqual(ok.map((m) => m.key), ['ok']);
  for (const m of msgs.concat(ok)) assert.ok(!/\b(thuis|huiswerk)\b/i.test(m.text_nl + m.evidence_nl));
});

/* ---------- performance ---------- */
test('5 000 students × 50 attempts: class signals in a couple of seconds', () => {
  const attempts = [];
  const students = {};
  const base = U.localToEpoch('2026-10-05', '08:00');
  let n = 0;
  for (let s = 0; s < 5000; s++) {
    const sid = 'S' + s;
    students[sid] = { student_id: sid, name: sid, labels: [], class_ids: ['c1'], mapped_status: 'mapped' };
    for (let i = 0; i < 50; i++) {
      const ms = base + ((s * 7919 + i * 104729) % (27 * 86400)) * 1000;
      attempts.push({ submission_id: String(n++), student_id: sid, exercise_id: 'E' + (i % 20), ms, local_date: U.localDate(ms),
        status: i % 3 ? 'incorrect_result' : 'accepted', series: 'R' + (i % 3) });
    }
  }
  attempts.sort((a, b) => a.ms - b.ms);
  const t0 = Date.now();
  const eng = DD.analytics.createEngine({ attempts, students, exercises: {}, validation: {} }, mkConfig());
  const rows = eng.classSignals('c1', period('2026-10-05', '2026-11-01'));
  const dt = Date.now() - t0;
  assert.equal(rows.length, 5000);
  assert.equal(rows.reduce((t, r) => t + r.signals.submissions, 0), 250000);
  assert.ok(dt < 6000, `took ${dt} ms`);
  console.log(`# perf: class signals for 250 000 attempts in ${dt} ms`);
});

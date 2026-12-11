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
/** events: [studentId, exerciseId, 'YYYY-MM-DD', 'HH:MM', statusCode] */
function mkDataset(events, extraStudents) {
  let n = 1;
  const attempts = events.map(([sid, ex, date, time, st]) => ({
    submission_id: String(n++).padStart(6, '0'), student_id: sid, exercise_id: ex,
    ms: U.localToEpoch(date, time), local_date: date, status: STATUS[st] || st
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


/* ---------- 2. sessieduur ---------- */
test('session length: a pause over 30 minutes ends a session; over 50 minutes outside the lesson is flagged', () => {
  // 19:00-19:45 (+5 min aanloop = 50 min): niet langer dan 50; 40 min pauze; 20:25-20:30 (10 min)
  const ok = signalsOf([['s1', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', TUE, '19:25', 'w'], ['s1', 'E1', TUE, '19:45', 'w'], ['s1', 'E1', TUE, '20:25', 'w'], ['s1', 'E1', TUE, '20:30', 'w']], period(TUE, TUE));
  assert.equal(ok.sessionLength.sessions, 2);
  assert.equal(ok.sessionLength.longestMinutes, 50);
  assert.equal(ok.sessionLength.flag, false);
  // 19:00-19:50 zonder pauze van meer dan 30 minuten: 55 minuten aan één stuk
  const long = signalsOf([['s1', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', TUE, '19:25', 'w'], ['s1', 'E1', TUE, '19:50', 'w']], period(TUE, TUE));
  assert.equal(long.sessionLength.longSessions, 1);
  assert.equal(long.sessionLength.longestMinutes, 55);
  assert.equal(long.sessionLength.flag, true);
});

test('session length counts only time outside the lesson', () => {
  // les 11:15-12:05: 11:20-12:30 duurt 75 minuten, waarvan 25 buiten de les: vooral les, geen eigen oefenmoment
  const s = signalsOf([['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '11:45', 'w'], ['s1', 'E1', MON, '12:10', 'w'], ['s1', 'E1', MON, '12:30', 'w']], period(MON, MON));
  assert.equal(s.sessionLength.sessions, 0);
  assert.equal(s.sessionLength.flag, false);
  // na de les nog een uur verder (tot 13:05): 60 minuten buiten de les, meer dan in de les
  const after = signalsOf([['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '11:50', 'w'], ['s1', 'E1', MON, '12:15', 'w'], ['s1', 'E1', MON, '12:40', 'w'], ['s1', 'E1', MON, '13:05', 'w']], period(MON, MON));
  assert.equal(after.sessionLength.longestMinutes, 60);
  assert.equal(after.sessionLength.flag, true);
  const inside = signalsOf([['s1', 'E1', MON, '11:20', 'w'], ['s1', 'E1', MON, '12:00', 'w']], period(MON, MON));
  assert.equal(inside.sessionLength.sessions, 0, 'een oefenmoment volledig in de les telt niet');
  const spill = signalsOf([['s1', 'E1', MON, '11:17', 'w'], ['s1', 'E1', MON, '11:40', 'w']], period(MON, MON));
  assert.equal(spill.sessionLength.sessions, 0, 'de aanloop van 5 minuten net voor de les maakt geen eigen oefenmoment');
  assert.equal(spill.time.outsideSeconds, 3 * 60);
});

/* ---------- 3. opgelost ---------- */
test('solved: first correct ever counts once; earlier correct does not; repeated = two dates or solved before', () => {
  const ev = [['s1', 'E0', '2026-10-20', '19:00', 'ok'], ['s1', 'E0', TUE, '19:00', 'ok'],
    ['s1', 'E1', TUE, '19:05', 'w'], ['s1', 'E1', TUE, '19:06', 'ok'], ['s1', 'E1', TUE, '19:07', 'ok']];
  const s = signalsOf(ev, period(MON, '2026-11-01'));
  assert.deepEqual(s.solved.solvedIds, ['E1']);
  assert.deepEqual(s.solved.repeatedIds, ['E0'], 'E0 al vóór de periode opgelost en in de periode opnieuw ingediend');
  assert.equal(s.solved.flag, false);
  const five = [];
  for (let i = 1; i <= 5; i++) five.push(['s1', 'E' + i, TUE, `19:0${i}`, 'ok']);
  assert.equal(signalsOf(five, period(MON, '2026-11-01')).solved.flag, true);
  five.push(['s1', 'E1', '2026-10-29', '19:00', 'ok']);
  const back = signalsOf(five, period(MON, '2026-11-01'));
  assert.deepEqual(back.solved.repeatedIds, ['E1']);
  assert.equal(back.solved.flag, false);
});

test('calendar: every exercise solved that day counts, also when it was solved before; once per day', () => {
  const ev = [['s1', 'E0', '2026-10-20', '19:00', 'ok'], ['s1', 'E0', TUE, '19:00', 'ok'], ['s1', 'E0', TUE, '19:30', 'ok'],
    ['s1', 'E1', TUE, '19:05', 'w'], ['s1', 'E1', TUE, '19:06', 'ok'], ['s1', 'E2', TUE, '19:10', 'w'],
    ['s1', 'E1', '2026-10-29', '19:00', 'ok']];
  const s = signalsOf(ev, period(MON, '2026-11-01'));
  const byDate = Object.fromEntries(s.days.map((d) => [d.date, d.solved]));
  assert.equal(byDate[TUE], 2, 'E0 (al eerder opgelost) en E1; E0 twee keer correct telt één keer; E2 niet correct');
  assert.equal(byDate['2026-10-29'], 1, 'E1 opnieuw opgelost op een latere dag');
  assert.equal(s.solved.total, 3, 'het totaal op de kaart is de som van de kalender');
  assert.deepEqual(s.solved.solvedIds, ['E1'], 'het signaal Opgelost blijft: voor het eerst opgelost');
});

test('repeated: reviewing exercises solved before the period counts and prevents the flag', () => {
  const ev = [];
  for (let i = 1; i <= 5; i++) ev.push(['s1', 'E' + i, TUE, `19:0${i}`, 'ok']);
  ev.push(['s1', 'K1', '2026-10-15', '11:30', 'ok'], ['s1', 'K1', '2026-10-29', '19:00', 'ok']);
  ev.push(['s1', 'K2', '2026-10-15', '11:40', 'w'], ['s1', 'K2', '2026-10-29', '19:10', 'w']);
  const s = signalsOf(ev, period(MON, '2026-11-01'));
  assert.equal(s.solved.count, 5);
  assert.deepEqual(s.solved.repeatedIds, ['K1'], 'K1 al opgelost vóór de periode; K2 nooit opgelost en maar één dag in de periode');
  assert.equal(s.solved.flag, false);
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

test('no submissions in the period: no flags and no feedback', () => {
  const s = signalsOf([['s1', 'E1', '2026-10-01', '19:00', 'w']], period(MON, '2026-11-11'));
  assert.equal(s.submissions, 0);
  assert.equal(s.inactive, true);
  assert.deepEqual(s.flags, []);
  assert.equal(s.spread.flag, false);
  assert.deepEqual(DD.feedback.select(s), []);
});

/* ---------- klas ---------- */
test('class signals: only mapped, not excluded students, sorted by name', () => {
  const ds = mkDataset([['s2', 'E1', TUE, '19:00', 'w'], ['s1', 'E1', TUE, '19:00', 'w'], ['s3', 'E1', TUE, '19:00', 'w']],
    { x: { student_id: 'x', name: 'Zonder klas', labels: [], class_ids: [], mapped_status: 'unmapped' } });
  ds.students.s3.excluded = true;
  const rows = DD.analytics.createEngine(ds, mkConfig()).classSignals('c1', period(MON, TUE));
  assert.deepEqual(rows.map((r) => r.student_id), ['s1', 's2']);
});

test('class signals: sorted by last name, then first name; without a last name by full name', () => {
  const ds = mkDataset(['s1', 's2', 's3', 's4', 's5'].map((s) => [s, 'E1', TUE, '19:00', 'w']));
  const name = (id, first, last) => Object.assign(ds.students[id], { first_name: first, last_name: last, name: [first, last].filter(Boolean).join(' ') });
  name('s1', 'Anna', 'Wouters');
  name('s2', 'Zoë', 'Claes');
  name('s3', 'Bram', 'Van den Berghe');
  name('s4', 'Adam', 'Claes');
  ds.students.s5.name = 'Jules Martens'; // geen aparte familienaam
  const engine = DD.analytics.createEngine(ds, mkConfig());
  const ids = engine.studentIds('c1');
  assert.deepEqual(ids, ['s4', 's2', 's5', 's3', 's1']);
  assert.deepEqual(ids.map(engine.displayName), ['Claes Adam', 'Claes Zoë', 'Jules Martens', 'Van den Berghe Bram', 'Wouters Anna']);
});

/* ---------- feedback ---------- */
test('feedback: at most two sentences in priority order, otherwise one confirmation', () => {
  const s = { flags: ['leadUp', 'spread', 'sessionLength'], submissions: 10,
    leadUp: { lastCount: 6, share: 0.6 }, spread: { outsideDays: 1, reason: 'fewDays' }, sessionLength: { longSessions: 1, sessions: 4, longestMinutes: 80 }, solved: { count: 0 } };
  const msgs = DD.feedback.select(s);
  assert.deepEqual(msgs.map((m) => m.key), ['leadUp', 'spread']);
  assert.deepEqual(DD.analytics.FLAG_ORDER, ['leadUp', 'sessionLength', 'spread', 'solved']);
  assert.match(msgs[0].evidence_nl, /6 van je 10 inzendingen \(60 %\)/);
  const ok = DD.feedback.select({ flags: [], spread: { outsideDays: 4 }, sessionLength: { sessions: 3, longestMinutes: 40 } });
  assert.deepEqual(ok.map((m) => m.key), ['ok']);
  assert.match(ok[0].evidence_nl, /langste oefenmoment duurde 40 minuten/);
  const third = DD.feedback.select(Object.assign({}, s, { flags: ['sessionLength'] }));
  assert.match(third[0].evidence_nl, /1 van je 4 oefenmomenten buiten de les duurde langer dan 50 minuten; het langste 80 minuten/);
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
        status: i % 3 ? 'incorrect_result' : 'accepted' });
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

'use strict';
// Acceptatietests: de regressiefixture en de volledige startflow met de echte demobestanden.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

for (const m of ['util', 'csv', 'zip', 'xlsx', 'importer', 'calendar', 'planner', 'analytics', 'feedback', 'app']) require(`../src/${m}.js`);
const DD = globalThis.DD;
const F = require('./fixtures/fixture-3nw2.js');
const E = F.expected;

const clone = (o) => JSON.parse(JSON.stringify(o));
const ms = (date, time) => DD.util.localToEpoch(date, time);

function build(rows, names, config) {
  const ds = DD.importer.fromRows(rows, { memberNames: names, sourceName: 'test' });
  DD.importer.applyClassMapping(ds, config);
  return { ds, engine: DD.analytics.createEngine(ds, config) };
}
function fixture(config) {
  const cfg = config || clone(F.config);
  const r = build(F.rows, F.memberNames, cfg);
  return Object.assign(r, { cfg, period: r.engine.period(cfg.evaluations[0]) });
}
function row(o) {
  return Object.assign({
    filename: 'Hoofdstuk/E-1/S-0001_1.py', id: 'S-0001', username: 'leerling_a', last_name: 'A', first_name: 'Leerling', full_name: 'Leerling A',
    email: '', labels: '3NW2', status: 'correct', submission_id: '1', name_nl: 'Oefening', exercise_id: 'E-1', created_at: ''
  }, o);
}

/* ------------------------------------------------------------------ fixture */

test('fixture: eigen referentiecontrole klopt', () => {
  const res = F.referenceCheck();
  assert.ok(res.ok, JSON.stringify(res.checks.filter((c) => !c.ok)));
});

test('fixture: import telt 53 inzendingen en 2 placeholders', () => {
  const { ds } = fixture();
  assert.equal(ds.attempts.length, 53);
  assert.equal(ds.placeholders.length, 2);
  assert.equal(ds.students['S-0001'].mapped_status, 'mapped');
});

test('fixture: periode van de aankondiging (26 okt) t/m de dag voor de toets (11 nov)', () => {
  const { period } = fixture();
  assert.equal(period.startDate, '2026-10-26');
  assert.equal(period.endDate, '2026-11-11');
  assert.equal(period.endMs, DD.util.startOfDay('2026-11-12'));
  assert.equal(period.announcementDate, '2026-10-26');
});

test('fixture: de vijf signalen', () => {
  const { engine, period } = fixture();
  const s = engine.signals('S-0001', period);
  assert.equal(s.submissions, E.submissions_total);
  // 1. spreiding: 5/11 (vrije dag) en 11/11 buiten de les
  assert.equal(s.spread.outsideDays, E.practice_days_outside_lessons);
  assert.equal(s.spread.weeks, 2);
  assert.equal(s.spread.longestGap, 6);
  assert.equal(s.spread.flag, true);
  // 2. sessieduur: twee eigen oefenmomenten (5/11, 11/11), het langste 12 min; de aanloop voor de les van 9/11 telt niet
  assert.equal(s.sessionLength.sessions, 2);
  assert.equal(s.sessionLength.longestMinutes, 12);
  assert.equal(s.sessionLength.flag, false);
  // 3. opgelost
  assert.equal(s.solved.count, E.first_observed_accepted_exercises_total);
  // geen gegevens vóór de periode: herhaald = op minstens twee dagen ingediend
  assert.equal(s.solved.repeated, E.exercise_revisits_on_later_dates);
  assert.deepEqual(s.solved.repeatedIds, [E.exerciseX, E.exerciseY].sort());
  assert.equal(s.solved.flag, false);
  // 4. oefentijd: 7338 s = 5707 tijdens + 1631 buiten de les
  assert.equal(Math.round(s.time.totalSeconds), E.modelled_activity_seconds_total);
  assert.equal(Math.round(s.time.outsideSeconds), E.modelled_activity_seconds_outside_lessons);
  assert.equal(s.time.totalMinutes, E.rounded_display_total_minutes);
  assert.equal(s.time.outsideMinutes, E.rounded_display_outside_lessons_minutes);
  assert.equal(Math.round(s.time.insideSeconds), E.modelled_activity_seconds_during_lessons);
  assert.equal(s.time.insideMinutes, E.rounded_display_during_lessons_minutes);
  // 5. aanloop: 5 van 53 in de laatste twee dagen
  assert.equal(s.leadUp.lastCount, 5);
  assert.equal(s.leadUp.flag, false);
  assert.deepEqual(s.flags, ['spread']);
  assert.deepEqual(Object.fromEntries(s.days.filter((d) => d.solved).map((d) => [d.date, d.solved])), E.daily_first_accepted_counts);
});

test('fixture: feedback noemt spreiding, met het getal', () => {
  const { engine, period } = fixture();
  const msgs = DD.feedback.select(engine.signals('S-0001', period));
  assert.deepEqual(msgs.map((m) => m.key), ['spread']);
  assert.equal(msgs[0].text_nl, DD.feedback.TEXT.spread);
  assert.match(msgs[0].evidence_nl, /2 dagen/);
});

test('zonder lesrooster telt alles als buiten de les', () => {
  const cfg = clone(F.config);
  cfg.slots = [];
  const { engine, period } = fixture(cfg);
  const s = engine.signals('S-0001', period);
  assert.equal(s.timetableKnown, false);
  assert.equal(s.spread.outsideDays, E.practice_days_total);
  assert.equal(Math.round(s.time.outsideSeconds), E.modelled_activity_seconds_total);
});

test('placeholders en leerlingen zonder klas tellen niet mee in de klas', () => {
  const rows = [row({ submission_id: '', status: '', created_at: '' }),
    row({ id: 'S-0002', submission_id: '2', created_at: '2026-10-27 19:00:00 +0100', labels: 'andere-klas' })];
  const { ds, engine } = build(rows, new Set(rows.map((r) => r.filename)), clone(F.config));
  assert.equal(ds.attempts.length, 1);
  assert.equal(ds.students['S-0002'].mapped_status, 'unmapped');
  assert.deepEqual(engine.studentIds('3nw2'), ['S-0001']);
  assert.equal(engine.signals('S-0001', engine.period(F.config.evaluations[0])).submissions, 0);
});

test('lesmomenten: begin binnen, einde buiten; vrije dag schrapt de les', () => {
  const cfg = F.config;
  const c = (d, t) => DD.calendar.classifyMs(cfg, '3nw2', ms(d, t));
  assert.equal(c('2026-10-26', '11:14:59'), 'outside');
  assert.equal(c('2026-10-26', '11:15:00'), 'inside');
  assert.equal(c('2026-10-26', '12:05:00'), 'outside');
  assert.equal(c('2026-11-05', '08:45'), 'outside');
});

test('UTC-offsets worden correct naar lokale datums omgezet over DST heen', () => {
  const p = DD.util.parseTimestamp;
  assert.equal(DD.util.localDate(p('2026-10-24 23:30:00 +0000').ms), '2026-10-25');
  assert.equal(DD.util.localDate(p('2026-10-25 23:30:00 +0000').ms), '2026-10-26');
  assert.equal(DD.util.localDate(p('2026-03-29 22:30:00 +0000').ms), '2026-03-30');
});

/* ------------------------------------------------- startflow met demobestanden */

const demo = (name) => {
  const buf = fs.readFileSync(path.join(__dirname, '..', 'demo', name));
  return { name, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
};

test('startflow: ZIP en Planner samen geven klassen, lesrooster, toets en signalen', async () => {
  DD.app.resetSettings();
  await DD.app.importFiles([demo('demo-planner.xlsx'), demo('demo-3nw2.zip')]);
  const s = DD.state;
  assert.deepEqual(DD.app.activeClasses().map((c) => c.class_code), ['3NW2']);
  assert.ok(s.engine.hasTimetable('3nw2'));
  const evs = DD.app.classEvaluations('3nw2');
  assert.equal(evs.length, 1);
  assert.equal(evs[0].date, '2026-11-12');
  assert.equal(evs[0].announcement_date, '');

  // Zonder aankondiging: 21 dagen voor de toets; daarna van de aankondiging tot de toets.
  assert.equal(DD.app.currentPeriod().startDate, '2026-10-22');
  DD.app.setAnnouncement(evs[0].evaluation_id, '2026-10-26');
  assert.equal(DD.app.currentPeriod().startDate, '2026-10-26');

  const rows = s.engine.classSignals('3nw2', DD.app.currentPeriod());
  assert.ok(rows.length >= 10);
  assert.ok(rows.every((r) => r.signals.leadUp));
  assert.ok(rows.some((r) => r.signals.sessionLength.flag), 'de demo bevat een oefenmoment van meer dan 50 minuten');

  // Leerling uitsluiten haalt hem uit de klas, zonder de config te wijzigen.
  const first = rows[0].student_id;
  DD.app.setExcluded(first, true);
  assert.ok(!s.engine.studentIds('3nw2').includes(first));
  assert.ok(!JSON.stringify(s.config).includes(first));
  DD.app.setExcluded(first, false);
});

test('startflow: Planner eerst wacht op de ZIP', async () => {
  DD.app.clearStudentData();
  DD.app.resetSettings();
  await DD.app.importFiles([demo('demo-planner.xlsx')]);
  assert.ok(DD.state.pendingPlanner);
  assert.equal(DD.state.config.slots.length, 0);
  await DD.app.importFiles([demo('demo-3nw2.zip')]);
  assert.equal(DD.state.pendingPlanner, null);
  assert.ok(DD.state.config.slots.length > 0);
});

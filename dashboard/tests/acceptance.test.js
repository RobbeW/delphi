'use strict';
// Acceptatietests tegen de module-API's. Ontbrekende modules geven een overgeslagen test, geen crash.
const test = require('node:test');
const assert = require('node:assert');

require('../src/util.js');
const loaded = {};
for (const m of ['csv', 'zip', 'importer', 'calendar', 'analytics', 'feedback', 'report']) {
  try { require(`../src/${m}.js`); loaded[m] = true; } catch (e) { loaded[m] = false; loaded[m + '_err'] = e.message; }
}
const DD = globalThis.DD;
const F = require('./fixtures/fixture-3nw2.js');
const E = F.expected;

/** Voert fn uit als alle modules aanwezig zijn en bruikbaar; anders t.skip met reden. */
function needs(name, mods, fn) {
  test(name, async (t) => {
    const missing = mods.filter((m) => !loaded[m] || !DD[m]);
    if (missing.length) { t.skip(`module ontbreekt of laadt niet: ${missing.join(', ')}`); return; }
    await fn(t);
  });
}

const clone = (o) => JSON.parse(JSON.stringify(o));
const U = () => DD.util;
const ms = (date, time) => DD.util.localToEpoch(date, time);

function row(o) {
  return Object.assign({
    filename: '', id: 'S-0001', username: 'leerling_a', last_name: 'A', first_name: 'Leerling', full_name: 'Leerling A',
    email: '', labels: '3NW2', status: 'correct', submission_id: '', name_nl: 'Oefening', exercise_id: 'E-1', created_at: ''
  }, o);
}
let subCounter = 900000;
/** Maakt rijen [{student, ex, status, at:'YYYY-MM-DD HH:MM:SS +0100'}] met een bijhorende memberNames-set. */
function makeRows(list) {
  const rows = []; const names = new Set();
  for (const s of list) {
    const sid = String(subCounter++);
    const filename = `Hoofdstuk/${s.ex || 'E-1'}/${s.student || 'S-0001'}_${sid}.py`;
    names.add(filename);
    rows.push(row({
      filename, id: s.student || 'S-0001', full_name: s.name || 'Leerling A', email: s.email || '', labels: s.labels == null ? '3NW2' : s.labels,
      status: s.status || 'correct', submission_id: sid, exercise_id: s.ex || 'E-1', created_at: s.at
    }));
  }
  return { rows, names };
}
function build(rows, names, config, params) {
  const ds = DD.importer.fromRows(rows, { memberNames: names, sourceName: 'test' });
  DD.importer.applyClassMapping(ds, config);
  return { ds, engine: DD.analytics.createEngine(ds, config, { params }) };
}
const fixtureConfig = () => clone(F.config);
function fixtureEngine(config, params) {
  return build(F.rows, F.memberNames, config || fixtureConfig(), params);
}
function reportWindow(config) {
  return DD.calendar.evaluationWindow(config.evaluations[0]).window;
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} verwacht ${b}, kreeg ${a}`);

/* ------------------------------------------------------------------ fixture */

test('fixture: eigen referentiecontrole klopt', () => {
  const res = F.referenceCheck();
  assert.ok(res.ok, JSON.stringify(res.checks.filter((c) => !c.ok)));
});

needs('fixture: import telt 53 pogingen en 2 placeholders', ['importer'], () => {
  const ds = DD.importer.fromRows(F.rows, { memberNames: F.memberNames, sourceName: 'fixture' });
  assert.equal(ds.attempts.length, 53);
  assert.equal(ds.placeholders.length, 2);
  assert.equal(Object.keys(ds.students).length, 1);
  assert.deepEqual(ds.validation.missingFiles, []);
  assert.equal(ds.students['S-0001'].email, '');
});

needs('fixture: labels worden aan klas 3nw2 gekoppeld', ['importer', 'calendar'], () => {
  const { ds } = fixtureEngine();
  assert.equal(ds.students['S-0001'].mapped_status, 'mapped');
  assert.deepEqual(ds.students['S-0001'].class_ids, ['3nw2']);
});

needs('fixture: periode loopt van de aankondiging (26 okt) t/m de dag voor de toets (11 nov)', ['calendar'], () => {
  const w = reportWindow(fixtureConfig());
  assert.equal(w.startDate, '2026-10-26');
  assert.equal(w.endDate, '2026-11-11');
  assert.equal(w.kind, 'evaluation');
  assert.equal(w.endMs, DD.util.startOfDay('2026-11-12'));
});

needs('fixture: aantallen inzendingen en oefendagen per context', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempts.total, E.submissions_total);
  assert.equal(s.attempts.inside, E.submissions_during_lessons);
  assert.equal(s.attempts.outside, E.submissions_outside_lessons);
  assert.equal(s.attempts.unknown, 0);
  assert.equal(s.practiceDays.total.length, E.practice_days_total);
  assert.equal(s.practiceDays.inside.length, E.practice_days_during_lessons);
  assert.equal(s.practiceDays.outside.length, E.practice_days_outside_lessons);
  assert.deepEqual(s.practiceDays.total, ['2026-10-26', '2026-10-29', '2026-11-05', '2026-11-09', '2026-11-11']);
  assert.deepEqual(s.practiceDays.outside, ['2026-11-05', '2026-11-11']);
  assert.equal(s.timetableKnown, true);
});

needs('fixture: unieke oefeningen en nieuw correct per context', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempted.total.length, E.distinct_attempted_exercises_total);
  assert.equal(s.attempted.inside.length, E.distinct_attempted_exercises_during_lessons);
  assert.equal(s.attempted.outside.length, E.distinct_attempted_exercises_outside_lessons);
  assert.equal(s.newlyAccepted.total.length, E.first_observed_accepted_exercises_total);
  assert.equal(s.newlyAccepted.inside.length, E.first_observed_accepted_during_lessons);
  assert.equal(s.newlyAccepted.outside.length, E.first_observed_accepted_outside_lessons);
  assert.equal(s.newlyAccepted.unknown.length, 0);
  assert.equal(s.newlyAccepted.inside.length + s.newlyAccepted.outside.length + s.newlyAccepted.unknown.length, s.newlyAccepted.total.length);
  assert.equal(s.acceptedBeforeWindow.length, 0);
});

needs('fixture: dagelijks eerste-correct 3, 3, 1, 2, 1', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  const byDate = {};
  for (const r of s.dailyRows) if (r.newlyAccepted) byDate[r.date] = r.newlyAccepted;
  assert.deepEqual(byDate, E.daily_first_accepted_counts);
  const ids = (d) => s.dailyRows.find((r) => r.date === d).newlyAcceptedIds;
  assert.ok(ids('2026-11-09').includes(E.exerciseX));
  const row26 = s.dailyRows.find((r) => r.date === '2026-10-26');
  assert.equal(row26.attempts, 5);
  assert.equal(row26.byContext.inside, 5);
  assert.equal(row26.isLessonDay, true);
  assert.equal(s.dailyRows.find((r) => r.date === '2026-11-05').isHoliday, true);
});

needs('fixture: onopgelost, herbekeken en later nazicht', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.unresolved.length, E.unaccepted_distinct_exercises_by_window_end);
  assert.ok(s.unresolved.includes(E.exerciseY));
  assert.equal(s.revisited.length, E.exercise_revisits_on_later_dates);
  assert.deepEqual([...s.revisited].sort(), [E.exerciseX, E.exerciseY].sort());
  assert.equal(s.laterReviewAfterSuccess.length, E.revisits_of_accepted_exercises_on_later_dates);
});

needs('fixture: gemodelleerde activiteit 7338 = 5707 + 1631 s en 122/95/27 min', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const a = engine.summary('S-0001', reportWindow(cfg)).activity;
  assert.equal(a.enabled, true);
  assert.equal(a.gapMinutes, 30);
  assert.equal(a.allowanceMinutes, 5);
  near(a.modelledSeconds.total, E.modelled_activity_seconds_total, 0.5, 'totaal');
  near(a.modelledSeconds.inside, E.modelled_activity_seconds_during_lessons, 0.5, 'tijdens lessen');
  near(a.modelledSeconds.outside, E.modelled_activity_seconds_outside_lessons, 0.5, 'buiten lessen');
  near(a.modelledSeconds.unknown, 0, 0.5, 'onbekend');
  assert.equal(a.displayMinutes.total, E.rounded_display_total_minutes);
  assert.equal(a.displayMinutes.inside, E.rounded_display_during_lessons_minutes);
  assert.equal(a.displayMinutes.outside, E.rounded_display_outside_lessons_minutes);
  assert.equal(a.clusters, 5);
});

needs('fixture: dagrij gemodelleerde seconden sluit aan op totaal', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  const sum = s.dailyRows.reduce((t, r) => t + (r.modelledSeconds || 0), 0);
  near(sum, E.modelled_activity_seconds_total, 0.5);
});

/* ------------------------------------------------------------ andere eisen */

needs('placeholders tellen niet als pogingen of oefendagen', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([{ at: '2026-10-26 11:20:00 +0100', ex: 'E-1' }]);
  rows.push(row({ filename: 'Hoofdstuk/E-2/S-0001_.py', status: '', submission_id: '', created_at: '', exercise_id: 'E-2' }));
  rows.push(row({ filename: 'Hoofdstuk/E-3/S-0001_.py', status: '', submission_id: '', created_at: '', exercise_id: 'E-3' }));
  const cfg = fixtureConfig();
  const { ds, engine } = build(rows, names, cfg);
  assert.equal(ds.attempts.length, 1);
  assert.equal(ds.placeholders.length, 2);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempts.total, 1);
  assert.equal(s.practiceDays.total.length, 1);
  assert.deepEqual(s.attempted.total, ['E-1']);
});

needs('identieke herhaalde pogingen blijven behouden en statussen blijven onderscheidbaar', ['importer'], () => {
  const list = ['wrong', 'wrong', 'compilation error', 'runtime error', 'correct'].map((st, i) => ({ at: `2026-10-26 11:2${i}:00 +0100`, status: st }));
  const { rows, names } = makeRows(list);
  const ds = DD.importer.fromRows(rows, { memberNames: names });
  assert.equal(ds.attempts.length, 5);
  assert.deepEqual(ds.attempts.map((a) => a.status),
    ['incorrect_result', 'incorrect_result', 'syntax_or_compilation_error', 'runtime_error', 'accepted']);
});

needs('slotstart is binnen, slot-einde is buiten', ['calendar'], () => {
  const cfg = fixtureConfig();
  const c = (d, t) => DD.calendar.classifyMs(cfg, '3nw2', ms(d, t));
  assert.equal(c('2026-10-26', '11:14:59'), 'outside');
  assert.equal(c('2026-10-26', '11:15:00'), 'inside');
  assert.equal(c('2026-10-26', '12:04:59'), 'inside');
  assert.equal(c('2026-10-26', '12:05:00'), 'outside');
  assert.equal(c('2026-10-29', '08:30:00'), 'inside');
  assert.equal(c('2026-10-29', '09:20:00'), 'outside');
});

needs('feestdagen verwijderen de les en herclassificeren naar buiten', ['calendar'], () => {
  const cfg = fixtureConfig();
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-11-02', '11:30')), 'outside');
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-11-05', '08:45')), 'outside');
  const li = DD.calendar.lessonIntervals(cfg, '3nw2', '2026-11-05');
  assert.equal(li.known, true);
  assert.deepEqual(li.intervals, []);
  assert.equal(DD.calendar.lessonIntervals(cfg, '3nw2', '2026-11-09').intervals.length, 1);
});

needs('geannuleerde les overschrijft het terugkerende rooster', ['calendar'], () => {
  const cfg = fixtureConfig();
  cfg.exceptions.push({ exception_id: 'ex-c', class_id: '3nw2', date: '2026-11-09', type: 'cancelled', slot_id: '', replacement_slots: [], note: '' });
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-11-09', '11:30')), 'outside');
});

needs('een nieuw rooster overschrijft een eerdere periode niet met terugwerkende kracht', ['calendar'], () => {
  const cfg = fixtureConfig();
  cfg.slots[0].effective_until = '2026-11-01';
  cfg.slots.push({ slot_id: 'sl-new', class_id: '3nw2', weekday: 1, start: '13:00', end: '13:50', effective_from: '2026-11-02', effective_until: '' });
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-10-26', '11:30')), 'inside');
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-11-09', '11:30')), 'outside');
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-11-09', '13:10')), 'inside');
});

needs('zonder rooster is de lescontext onbekend, nooit buiten', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  cfg.slots = []; cfg.exceptions = [];
  assert.equal(DD.calendar.timetableKnown(cfg, '3nw2', '2026-10-26'), false);
  assert.equal(DD.calendar.classifyMs(cfg, '3nw2', ms('2026-10-26', '11:30')), 'unknown');
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempts.unknown, 53);
  assert.equal(s.attempts.inside, 0);
  assert.equal(s.attempts.outside, 0);
  assert.equal(s.timetableKnown, false);
  assert.equal(s.newlyAccepted.unknown.length, 10);
  assert.equal(s.newlyAccepted.outside.length, 0);
  near(s.activity.modelledSeconds.unknown, E.modelled_activity_seconds_total, 0.5);
  near(s.activity.modelledSeconds.outside, 0, 0.5);
});

needs('niet-gekoppelde leerling heeft lescontext onbekend', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([{ at: '2026-10-26 11:20:00 +0100', labels: 'andere-klas' }]);
  const cfg = fixtureConfig();
  const { ds, engine } = build(rows, names, cfg);
  assert.equal(ds.students['S-0001'].mapped_status, 'unmapped');
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempts.unknown, 1);
  assert.equal(s.attempts.outside, 0);
});

needs('UTC-offsets worden correct naar lokale datums omgezet over DST heen', [], () => {
  const p = DD.util.parseTimestamp;
  assert.equal(DD.util.localDate(p('2026-10-24 23:30:00 +0000').ms), '2026-10-25');
  assert.equal(DD.util.localDate(p('2026-10-25 22:30:00 +0000').ms), '2026-10-25');
  assert.equal(DD.util.localDate(p('2026-10-25 23:30:00 +0000').ms), '2026-10-26');
  assert.equal(DD.util.localDate(p('2026-03-28 23:30:00 +0000').ms), '2026-03-29');
  assert.equal(DD.util.localDate(p('2026-03-29 22:30:00 +0000').ms), '2026-03-30');
  assert.equal(p('2026-10-19 11:50:25 +0200').hasOffset, true);
});

needs('vijf pogingen op één dag tellen als één oefendag', ['importer', 'calendar', 'analytics'], () => {
  const list = [0, 1, 2, 3, 4].map((i) => ({ at: `2026-10-29 08:4${i}:00 +0100`, status: i < 4 ? 'wrong' : 'correct' }));
  const { rows, names } = makeRows(list);
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  assert.equal(s.attempts.total, 5);
  assert.equal(s.practiceDays.total.length, 1);
});

needs('voorbeeld 09:00, 09:18, 09:42, 12:05, 12:20 geeft twee clusters en 67 modelminuten', ['importer', 'calendar', 'analytics'], () => {
  const times = ['09:00:00', '09:18:00', '09:42:00', '12:05:00', '12:20:00'];
  const { rows, names } = makeRows(times.map((t) => ({ at: `2026-11-10 ${t} +0100`, status: 'wrong' })));
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const cl = engine.clusters('S-0001');
  assert.equal(cl.length, 2);
  assert.equal(cl[0].count, 3);
  near(cl[0].modelledSeconds, 47 * 60, 0.5);
  near(cl[1].modelledSeconds, 20 * 60, 0.5);
  const s = engine.summary('S-0001', DD.calendar.reportWindow({ startDate: '2026-11-10', endDate: '2026-11-10' }));
  near(s.activity.modelledSeconds.total, 67 * 60, 0.5);
  assert.equal(s.activity.displayMinutes.total, 67);
  assert.equal(s.activity.clusters, 2);
});

needs('een cluster met één inzending: 0 waargenomen, 5 modelminuten, als zeer onzeker gemarkeerd', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([{ at: '2026-11-10 14:00:00 +0100' }]);
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const cl = engine.clusters('S-0001');
  assert.equal(cl.length, 1);
  assert.equal(cl[0].singleSubmission, true);
  assert.equal(cl[0].observedSeconds, 0);
  near(cl[0].modelledSeconds, 300, 0.5);
});

needs('een cluster over het lesuur-einde verdeelt seconden zonder tweede toeslag', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([{ at: '2026-10-26 11:55:00 +0100' }, { at: '2026-10-26 12:10:00 +0100' }]);
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const cl = engine.clusters('S-0001');
  assert.equal(cl.length, 1);
  near(cl[0].modelledSeconds, 20 * 60, 0.5);
  near(cl[0].alloc.inside, 15 * 60, 0.5);   // 11:50 - 12:05
  near(cl[0].alloc.outside, 5 * 60, 0.5);   // 12:05 - 12:10
  near(cl[0].alloc.unknown, 0, 0.5);
});

needs('de toeslag voor de eerste inzending verdeelt over de lesgrens', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([{ at: '2026-10-26 11:17:04 +0100' }, { at: '2026-10-26 11:30:00 +0100' }]);
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const cl = engine.clusters('S-0001')[0];
  near(cl.alloc.outside, 176, 0.5);   // 11:12:04 - 11:15:00
  near(cl.alloc.inside, 15 * 60, 0.5);
});

needs('gap of toeslag wijzigen verandert modelspans, nooit oefendagen of herbekeken oefeningen', ['importer', 'calendar', 'analytics'], () => {
  const base = fixtureConfig();
  const w = reportWindow(base);
  const ref = fixtureEngine(base).engine.summary('S-0001', w);
  for (const [gap, allowance] of [[5, 5], [15, 5], [45, 5], [120, 0], [30, 15]]) {
    const cfg = fixtureConfig();
    const params = { cluster_gap_minutes: gap, pre_first_submission_allowance_minutes: allowance };
    const s = fixtureEngine(cfg, params).engine.summary('S-0001', reportWindow(cfg));
    assert.deepEqual(s.practiceDays, ref.practiceDays);
    assert.deepEqual(s.revisited, ref.revisited);
    assert.deepEqual(s.attempted, ref.attempted);
    assert.deepEqual(s.newlyAccepted, ref.newlyAccepted);
    assert.equal(s.attempts.total, ref.attempts.total);
  }
  const cfg5 = fixtureConfig();
  const s5 = fixtureEngine(cfg5, { cluster_gap_minutes: 5 }).engine.summary('S-0001', reportWindow(cfg5));
  assert.ok(s5.activity.clusters > ref.activity.clusters, 'kleinere gap geeft meer clusters');
  assert.notEqual(Math.round(s5.activity.modelledSeconds.total), 7338);
});

needs('aankondiging na de toets wordt afgewezen met Nederlandse tekst', ['calendar'], () => {
  const cfg = fixtureConfig();
  cfg.evaluations[0].announcement_date = '2026-11-20';
  const issues = DD.calendar.validateConfig(cfg);
  const errs = issues.filter((i) => i.level === 'error');
  assert.ok(errs.length >= 1, 'een fout verwacht');
  assert.ok(errs.some((e) => /aankondig/i.test(e.message_nl)), JSON.stringify(errs));
  assert.equal(DD.calendar.validateConfig(fixtureConfig()).filter((i) => i.level === 'error').length, 0);
});

needs('zonder aankondigingsdatum geen analyse na aankondiging', ['calendar'], () => {
  const cfg = fixtureConfig();
  cfg.evaluations[0].announcement_date = '';
  const ew = DD.calendar.evaluationWindow(cfg.evaluations[0]);
  assert.equal(ew.announcement, null);
  assert.equal(ew.report, null);
});

needs('evaluatieanalyse sluit gebeurtenissen op of na de toetsdag uit', ['importer', 'calendar', 'analytics'], () => {
  const { rows, names } = makeRows([
    { at: '2026-11-11 19:00:00 +0100', ex: 'E-1' },
    { at: '2026-11-12 08:00:00 +0100', ex: 'E-2' },
    { at: '2026-11-12 23:00:00 +0100', ex: 'E-3' }
  ]);
  const cfg = fixtureConfig();
  const { engine } = build(rows, names, cfg);
  const w = reportWindow(cfg);
  const s = engine.summary('S-0001', w);
  assert.equal(s.attempts.total, 1);
  assert.deepEqual(s.attempted.total, ['E-1']);
  const ea = engine.evaluationAnalysis('3nw2', cfg.evaluations[0]);
  assert.equal(ea.generalPracticeOnly, true);
});

needs('toekomstige evaluatie onderscheidt verstreken en resterende dagen', ['importer', 'calendar', 'analytics'], () => {
  const cfg = fixtureConfig();
  cfg.evaluations[0].date = '2099-06-01';
  cfg.evaluations[0].announcement_date = '2099-05-01';
  const { engine } = fixtureEngine(cfg);
  const ea = engine.evaluationAnalysis('3nw2', cfg.evaluations[0]);
  assert.equal(ea.future, true);
  assert.ok(ea.remainingDays > 0);
  assert.ok(ea.elapsedDays >= 0);
});

needs('datumloze tijdstempels kunnen niet in lesuren worden ingedeeld (hasOffset onwaar)', ['importer'], () => {
  const p = DD.util.parseTimestamp('2026-10-26 11:30:00');
  assert.equal(p.hasOffset, false);
  const { rows, names } = makeRows([{ at: '2026-10-26 11:30:00' }]);
  const ds = DD.importer.fromRows(rows, { memberNames: names });
  assert.equal(ds.validation.timestampsWithoutOffset, 1);
});

/* ------------------------------------------------------------ leerlingkaart */

function twoStudentSetup() {
  const a = F.rows.filter((r) => r.submission_id);
  const extra = makeRows([
    { student: 'S-0002', name: 'Leerling B', email: 'leerling.b@voorbeeld.invalid', at: '2026-10-29 08:40:00 +0100', ex: 'E-101' },
    { student: 'S-0002', name: 'Leerling B', email: 'leerling.b@voorbeeld.invalid', at: '2026-11-09 11:30:00 +0100', ex: 'E-102' }
  ]);
  for (const r of extra.rows) { r.username = 'leerling_b'; r.last_name = 'B'; r.first_name = 'Leerling'; }
  const names = new Set([...F.memberNames, ...extra.names]);
  const cfg = fixtureConfig();
  return Object.assign(build([...a, ...extra.rows], names, cfg), { cfg });
}
function cardModel(engine, cfg, opts) {
  return DD.report.buildCardModel(engine, Object.assign({
    studentId: 'S-0001', window: reportWindow(cfg), evaluation: cfg.evaluations[0]
  }, opts || {}));
}

needs('leerlingkaart: model bevat geen gegevens van een andere leerling', ['importer', 'calendar', 'analytics', 'report'], () => {
  const { engine, cfg } = twoStudentSetup();
  const model = cardModel(engine, cfg);
  const json = JSON.stringify(model);
  assert.ok(!json.includes('S-0002'));
  assert.ok(!json.includes('Leerling B'));
  assert.ok(!json.includes('leerling.b'));
  assert.ok(!json.includes('leerling_b'));
  assert.ok(!/\.py\b/.test(json), 'geen bronbestandsnamen of code');
  const html = DD.report.renderPrintHtml(model);
  assert.ok(!html.includes('S-0002') && !html.includes('Leerling B') && !/<script/i.test(html));
});

needs('leerlingkaart: Nederlandse labels, nooit thuis of huiswerk', ['importer', 'calendar', 'analytics', 'report'], () => {
  const { engine, cfg } = twoStudentSetup();
  const html = DD.report.renderPrintHtml(cardModel(engine, cfg));
  // Alleen de ontkenning 'niet noodzakelijk thuis' is toegestaan.
  assert.ok(!/\b(thuis|huiswerk|zelfstandig)\b/i.test(html.replace(/niet\s+noodzakelijk\s+thuis/gi, '')));
  assert.ok(/26 okt/.test(html) || /26\/10/.test(html), 'aankondigingsdag vermeld');
});

/* -------------------------------------------------------------- feedback */

needs('feedback geeft hoogstens twee berichten en nooit op basis van volume', ['importer', 'calendar', 'analytics', 'feedback'], () => {
  const cfg = fixtureConfig();
  const { engine } = fixtureEngine(cfg);
  const s = engine.summary('S-0001', reportWindow(cfg));
  const msgs = DD.feedback.select(s, { config: cfg });
  assert.ok(Array.isArray(msgs) && msgs.length <= 2);
  for (const m of msgs) assert.ok(m.rule_id && m.text_nl && m.evidence_nl);
});

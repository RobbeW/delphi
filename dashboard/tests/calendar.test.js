'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/util.js');
require('../src/calendar.js');
const { util: U, calendar: C } = globalThis.DD;

const ms = (d, t) => U.localToEpoch(d, t);

function makeConfig(extra) {
  const cfg = C.defaultConfig();
  cfg.classes.push({ class_id: 'c1', display_name: '3NW2', class_code: '3nw2', school_year: '2026-2027', active: true, archived: false });
  cfg.slots.push(
    { slot_id: 'mon', class_id: 'c1', weekday: 1, start: '11:15', end: '12:05', effective_from: '2026-10-26', effective_until: '' },
    { slot_id: 'thu', class_id: 'c1', weekday: 4, start: '08:30', end: '09:20', effective_from: '2026-10-26', effective_until: '' }
  );
  cfg.exceptions.push(
    { exception_id: 'h1', class_id: 'c1', date: '2026-11-02', type: 'holiday', slot_id: '', replacement_slots: [], note: '' },
    { exception_id: 'h2', class_id: 'c1', date: '2026-11-05', type: 'holiday', slot_id: '', replacement_slots: [], note: '' }
  );
  if (extra) extra(cfg);
  return cfg;
}

test('classifyMs: lessons, boundaries and holidays', () => {
  const cfg = makeConfig();
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-10-26', '11:15:00')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-10-26', '12:05:00')), 'outside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-10-26', '12:04:59')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-02', '11:30')), 'outside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-05', '08:45')), 'outside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-12', '08:45')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-10-19', '11:30')), 'unknown');
  assert.equal(C.classifyMs(cfg, 'nope', ms('2026-10-26', '11:30')), 'unknown');
  assert.equal(C.classifyMs(cfg, null, ms('2026-10-26', '11:30')), 'unknown');
});

test('no slots at all: the calendar reports the timetable as unknown', () => {
  const cfg = makeConfig((c) => { c.slots = []; c.exceptions = []; });
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-10-26', '11:30')), 'unknown');
  assert.equal(C.timetableKnown(cfg, 'c1', '2026-10-26'), false);
});

test('new timetable does not rewrite earlier period', () => {
  const cfg = makeConfig((c) => {
    c.slots[0].effective_until = '2026-11-15';
    c.slots.push({ slot_id: 'tue', class_id: 'c1', weekday: 2, start: '10:00', end: '10:50', effective_from: '2026-11-16', effective_until: '' });
  });
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-09', '11:30')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-16', '11:30')), 'outside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-17', '10:10')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-10', '10:10')), 'outside');
  assert.deepEqual(C.validateConfig(cfg).filter((v) => v.level === 'error'), []);
});

test('cancelled with slot_id removes only that slot; additional lesson adds interval', () => {
  const cfg = makeConfig((c) => {
    c.slots.push({ slot_id: 'mon2', class_id: 'c1', weekday: 1, start: '14:00', end: '14:50', effective_from: '2026-10-26', effective_until: '' });
    c.exceptions.push(
      { exception_id: 'x1', class_id: 'c1', date: '2026-11-09', type: 'cancelled', slot_id: 'mon', replacement_slots: [], note: '' },
      { exception_id: 'x2', class_id: 'c1', date: '2026-11-10', type: 'additional_lesson', slot_id: '', replacement_slots: [{ start: '13:00', end: '13:50' }], note: '' }
    );
  });
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-09', '11:30')), 'outside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-09', '14:10')), 'inside');
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-10', '13:10')), 'inside');
  assert.equal(C.lessonIntervals(cfg, 'c1', '2026-11-10').intervals.length, 1);
  assert.equal(C.lessonIntervals(cfg, 'c1', '2026-11-10').exceptions.length, 1);
});

test('rescheduled removes the slot and adds replacement; overlaps are unioned', () => {
  const cfg = makeConfig((c) => {
    c.exceptions.push({ exception_id: 'r', class_id: 'c1', date: '2026-11-09', type: 'rescheduled', slot_id: 'mon', replacement_slots: [{ start: '15:00', end: '15:50' }, { start: '15:30', end: '16:00' }], note: '' });
  });
  assert.equal(C.classifyMs(cfg, 'c1', ms('2026-11-09', '11:30')), 'outside');
  const li = C.lessonIntervals(cfg, 'c1', '2026-11-09');
  assert.equal(li.intervals.length, 1);
  assert.equal(li.intervals[0][1] - li.intervals[0][0], 60 * 60000);
});

test('evaluationWindow: from the announcement day up to the day before the test', () => {
  const w = C.evaluationWindow({ evaluation_id: 'e1', date: '2026-11-12', announcement_date: '2026-10-26' });
  assert.equal(w.lastIncludedDate, '2026-11-11');
  assert.equal(w.cutoffMs, U.startOfDay('2026-11-12'));
  assert.equal(w.window.startDate, '2026-10-26');
  assert.equal(w.window.endDate, '2026-11-11');
  assert.equal(w.window.startMs, U.startOfDay('2026-10-26'));
  assert.equal(w.window.endMs, w.cutoffMs);
  assert.equal(w.window.evaluation_id, 'e1');
  assert.deepEqual(w.announcement, { date: '2026-10-26' });
  assert.deepEqual(w.validation, []);
});

test('evaluationWindow: without announcement the 21 days before the test', () => {
  const n = C.evaluationWindow({ date: '2026-11-12' });
  assert.equal(n.announcement, null);
  assert.equal(n.window.startDate, '2026-10-22');
  assert.equal(n.window.endDate, '2026-11-11');
  assert.equal(C.PARAMS.evaluation_lookback_days, 21);
});

test('announcement more than a year before the test: error, and the window ignores it', () => {
  // half getypt jaartal: 14/12/0002 terwijl de leraar 2026 typt
  const w = C.evaluationWindow({ date: '2026-12-18', announcement_date: '0002-12-14' });
  assert.ok(w.validation.some((v) => v.level === 'error' && /meer dan een jaar/.test(v.message_nl)));
  assert.equal(w.announcement, null);
  assert.equal(w.window.startDate, '2026-11-27', 'zonder geldige aankondiging de 21 dagen voor de toets');
  assert.equal(C.isPlausibleAnnouncement('2026-12-14', '2026-12-18'), true);
  assert.equal(C.isPlausibleAnnouncement('2025-12-18', '2026-12-18'), true, 'precies een jaar eerder mag');
  assert.equal(C.isPlausibleAnnouncement('2025-12-17', '2026-12-18'), false);
  assert.equal(C.isPlausibleAnnouncement('0202-12-14', '2026-12-18'), false);
  assert.equal(C.isPlausibleAnnouncement('', '2026-12-18'), false);
  const cfg = makeConfig((c) => c.evaluations.push({ evaluation_id: 'x', class_id: 'c1', title: 't', date: '2026-12-18', announcement_date: '0002-12-14' }));
  assert.ok(C.validateConfig(cfg).some((v) => v.level === 'error' && v.path === 'evaluations[0].announcement_date'));
  // al bewaard door de oude fout: bij het inlezen weggelaten, zodat de rest van de instellingen bewaarbaar blijft
  assert.equal(C.normaliseConfig(cfg).config.evaluations[0].announcement_date, '');
  cfg.evaluations[0].announcement_date = '2020-12-14'; // verkeerd jaartal
  const loaded = C.normaliseConfig(cfg);
  assert.equal(loaded.config.evaluations[0].announcement_date, '');
  assert.ok(loaded.warnings.some((w) => /weggelaten/.test(w)));
  cfg.evaluations[0].announcement_date = '2026-12-14';
  assert.equal(C.normaliseConfig(cfg).config.evaluations[0].announcement_date, '2026-12-14');
});

test('evaluation validation errors', () => {
  const w = C.evaluationWindow({ date: '2026-11-12', announcement_date: '2026-11-13' });
  assert.ok(w.validation.some((v) => v.level === 'error' && v.message_nl === 'De aankondigingsdatum moet vóór de toetsdatum liggen.'));
  assert.equal(w.announcement, null);

  const cfg = makeConfig((c) => {
    c.evaluations.push(
      { evaluation_id: 'a', class_id: 'c1', title: 't', date: '2026-11-12', announcement_date: '2026-11-13' },
      { evaluation_id: 'b', class_id: 'c1', title: 't', date: '2026-11-12', announcement_date: '2026-11-12' },
      { evaluation_id: 'd', class_id: '', title: 't', date: '' }
    );
  });
  const errs = C.validateConfig(cfg).filter((v) => v.level === 'error');
  assert.ok(errs.some((v) => v.path === 'evaluations[0].announcement_date'));
  assert.ok(errs.some((v) => v.path === 'evaluations[1].announcement_date'));
  assert.ok(errs.some((v) => v.path === 'evaluations[2].date'));
  assert.ok(errs.some((v) => v.path === 'evaluations[2].class_id'));
});

test('validateConfig: slots, exceptions, classes', () => {
  const cfg = makeConfig((c) => {
    c.classes.push({ class_id: 'c2', display_name: 'x', class_code: '3NW2' });
    c.slots.push(
      { slot_id: 'bad', class_id: 'c1', weekday: 1, start: '12:00', end: '11:00', effective_from: '', effective_until: '' },
      { slot_id: 'ov', class_id: 'c1', weekday: 1, start: '11:30', end: '12:30', effective_from: '2026-11-01', effective_until: '' },
      { slot_id: 'rev', class_id: 'c1', weekday: 4, start: '10:00', end: '10:50', effective_from: '2026-12-01', effective_until: '2026-11-01' }
    );
    c.exceptions.push(
      { exception_id: 'u', class_id: 'zzz', date: '2026-11-03', type: 'holiday', slot_id: '', replacement_slots: [], note: '' },
      { exception_id: 'r', class_id: 'c1', date: '2026-11-03', type: 'additional_lesson', slot_id: '', replacement_slots: [{ start: '10:00', end: '09:00' }], note: '' }
    );
  });
  const v = C.validateConfig(cfg);
  const has = (re) => v.some((x) => x.level === 'error' && re.test(x.message_nl));
  assert.ok(has(/einduur moet later zijn/));
  assert.ok(has(/Overlappende lesmomenten/));
  assert.ok(has(/einddatum van de geldigheid/));
  assert.ok(has(/onbekende klas/));
  assert.ok(has(/vervangende lesmoment/));
  assert.ok(has(/klascode/));
});

test('normaliseConfig strips personal/unknown data and old fields', () => {
  const { config, warnings } = C.normaliseConfig({
    version: 4,
    students: [{ id: 'S1', name: 'Jan' }],
    teacher_email: 'jan@school.be',
    classes: [{ class_id: 'c1', class_code: '3nw2', display_name: '3NW2', mapping: { S1: 'c1' }, email: 'a@b.be' }],
    slots: [{ slot_id: 's', class_id: 'c1', weekday: '1', start: '9:00', end: '09:50' }],
    evaluations: [{ evaluation_id: 'e', class_id: 'c1', title: 'T', date: '2026-11-12', start_time: '09:00', status: 'cancelled', change_log: [{ at: 1 }] }],
    preferences: { cluster_gap_minutes: 500 }
  });
  assert.equal('preferences' in config, false);
  assert.deepEqual(config.evaluations[0], { evaluation_id: 'e', class_id: 'c1', title: 'T', date: '2026-11-12', announcement_date: '' });
  assert.equal('students' in config, false);
  assert.equal('teacher_email' in config, false);
  assert.equal('mapping' in config.classes[0], false);
  assert.equal('email' in config.classes[0], false);
  assert.equal(config.slots[0].start, '09:00');
  assert.equal(config.slots[0].weekday, 1);
  assert.ok(warnings.some((w) => /students/.test(w)));
  assert.ok(warnings.some((w) => /teacher_email/.test(w)));
  assert.ok(!JSON.stringify(config).includes('@'));
  assert.equal(C.normaliseConfig('garbage').warnings.length, 1);
  assert.deepEqual(C.normaliseConfig(C.defaultConfig()).config, C.defaultConfig());
});

test('reportWindow and constants', () => {
  const r = C.reportWindow({ startDate: '2026-10-26', endDate: '2026-10-26' });
  assert.equal(r.startMs, U.startOfDay('2026-10-26'));
  assert.equal(r.endMs, U.startOfDay('2026-10-27'));
  assert.equal(r.kind, 'dates');
  assert.equal(C.EXCEPTION_TYPES.holiday, 'Vrije dag');
  assert.equal(C.PARAMS.cluster_gap_minutes, 30);
  assert.ok(Object.isFrozen(C.PARAMS));
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const m of ['util', 'zip', 'calendar', 'xlsx', 'planner']) require(`../src/${m}.js`);
const { xlsx, demoPlannerRows } = require('./fixtures/xlsx-writer.js');
const DD = globalThis.DD;

async function readDemo() {
  const archive = await DD.zip.open(xlsx(demoPlannerRows()));
  return DD.xlsx.read(archive);
}

test('xlsx reader returns the planner rows as text', async () => {
  const wb = await readDemo();
  assert.equal(wb.sheets.length, 1);
  assert.deepEqual(wb.sheets[0].rows[0].slice(0, 3), ['Datum', 'Tijd', 'Type']);
  assert.equal(wb.sheets[0].rows[6][2], '⚑ Grote Overhoring (opdracht)');
});

test('xlsx reader converts Excel date serials', () => {
  assert.deepEqual(DD.xlsx.serialToDate(46335), { date: '2026-11-09', time: '' });
  assert.deepEqual(DD.xlsx.serialToDate(46335.46875), { date: '2026-11-09', time: '11:15' });
});

test('planner yields weekly lesson slots, the test and holidays for imported classes only', async () => {
  const p = DD.planner.fromSheets((await readDemo()).sheets, { classCodes: ['3nw2'] });
  assert.equal(p.classes.length, 1, '1STEAM2 is not an imported class');
  const c = p.classes[0];
  assert.deepEqual(c.slots.map((s) => [s.weekday, s.start, s.end, s.regular]), [[1, '11:15', '12:05', true], [4, '08:30', '09:20', true]]);
  assert.deepEqual(c.slots[1].subjects, ['Design Thinking & AI']);
  assert.equal(c.evaluations.length, 1);
  assert.deepEqual([c.evaluations[0].date, c.evaluations[0].start_time, c.evaluations[0].title], ['2026-11-12', '08:30', 'Toets selectie in Python']);
  assert.deepEqual(p.holidays.map((x) => [x.date, x.grades]), [['2026-11-02', [3]], ['2026-11-05', [3]]]);
});

test('participant names never become classes', async () => {
  const p = DD.planner.fromSheets((await readDemo()).sheets, { classCodes: [] });
  const codes = p.classes.map((c) => c.code);
  assert.ok(codes.includes('3NW2') && codes.includes('1STEAM2'));
  assert.ok(!codes.some((c) => /leerling|collega/i.test(c)));
  assert.ok(!JSON.stringify(p).includes('Leerling X'));
});

test('applying the proposal reproduces the 3NW2 reference timetable and validates', async () => {
  const p = DD.planner.fromSheets((await readDemo()).sheets, { classCodes: ['3NW2'] });
  const cfg = DD.calendar.defaultConfig();
  const r = DD.planner.applyToConfig(cfg, p, DD.planner.defaultSelection(p));
  assert.deepEqual(r, { classes: 1, slots: 2, evaluations: 1, holidays: 2, skipped: 0 });
  assert.equal(DD.calendar.validateConfig(cfg).filter((e) => e.level === 'error').length, 0);
  const id = cfg.classes[0].class_id;
  const at = (d, t) => DD.calendar.classifyMs(cfg, id, DD.util.localToEpoch(d, t));
  assert.equal(at('2026-10-26', '11:30'), 'inside');
  assert.equal(at('2026-11-02', '11:30'), 'outside', 'holiday removes the Monday lesson');
  assert.equal(at('2026-11-05', '08:45'), 'outside', 'holiday removes the Thursday lesson');
  assert.equal(at('2026-11-12', '08:45'), 'inside');
  // Applying twice adds nothing new.
  const again = DD.planner.applyToConfig(cfg, p, DD.planner.defaultSelection(p));
  assert.equal(again.slots + again.evaluations + again.holidays, 0);
});

test('time and date parsing', () => {
  assert.deepEqual(DD.planner.parseTime('8:30 - 9:20'), { start: '08:30', end: '09:20' });
  assert.deepEqual(DD.planner.parseTime('Hele dag'), { allDay: true });
  assert.equal(DD.planner.parseDate('5/11/2026'), '2026-11-05');
});

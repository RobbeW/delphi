'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/util.js');
try { require('../src/feedback.js'); } catch (e) { /* stub below */ }
const DD = globalThis.DD;
if (!DD.feedback) {
  DD.feedback = { select: () => [{ rule_id: 'r1', text_nl: 'Je oefende op meerdere dagen.', evidence_nl: 'Op 3 verschillende dagen ingezonden.' }, { rule_id: 'r2', text_nl: 'Tweede boodschap.', evidence_nl: '' }, { rule_id: 'r3', text_nl: 'Derde.', evidence_nl: '' }] };
}
require('../src/report.js');

const SID = 'platform-id-98765';
function makeEngine(o = {}) {
  const start = o.start || '2026-10-01';
  const nDays = o.days == null ? 28 : o.days;
  const dates = DD.util.dateRange(start, DD.util.addDays(start, nDays - 1));
  const practice = dates.filter((d, i) => i < (o.practice == null ? 5 : o.practice));
  const dailyRows = dates.map((date, i) => {
    const on = practice.includes(date);
    return {
      date, attempts: on ? 2 + (i % 4) : 0, byContext: { inside: on && i % 3 === 0 ? 2 : 0, outside: on && i % 3 !== 0 ? 3 : 0, unknown: 0 },
      newlyAccepted: on ? 1 : 0, newlyAcceptedIds: on ? ['ex' + i] : [], clusters: 1, modelledSeconds: on ? 600 + i * 7 : 0,
      modelledByContext: null, ambiguousOrder: false, isHoliday: false, isLessonDay: i % 7 === 2
    };
  });
  const summary = {
    student_id: SID, class_id: 'c1',
    window: { startDate: dates[0] || start, endDate: dates[dates.length - 1] || start, label_nl: o.label || 'Laatste 28 dagen' },
    timetableKnown: o.timetableKnown !== false,
    attempts: { total: 20, inside: 8, outside: 12, unknown: 0, byStatus: {} },
    announcement: null,
    practiceDays: { total: practice, inside: practice.slice(0, 2), outside: practice.slice(2), unknown: [] },
    isoWeeks: [{ week: '2026-W40', practiceDays: practice.length ? 3 : 0, attempts: 9 }],
    attempted: { total: ['a', 'b', 'c', 'd'], inside: ['a', 'b'], outside: ['b', 'c', 'd'], unknown: [], overlapInsideOutside: ['b'] },
    newlyAccepted: { total: ['a', 'c'], inside: ['a'], outside: ['c'], unknown: [] },
    revisited: ['b'], dailyRows,
    activity: { enabled: true, gapMinutes: 30, allowanceMinutes: 5, clusters: 3, singleSubmissionClusters: 0, observedSeconds: 900, modelledSeconds: { total: 1200, inside: 400, outside: 800, unknown: 0 }, displayMinutes: { total: 20, inside: 7, outside: 13, unknown: 0 } }
  };
  return {
    config: { classes: [{ class_id: 'c1', display_name: o.className || '2A Informatica', class_code: '2A' }] },
    dataset: { students: { [SID]: { student_id: SID, name: o.name || 'Jan Jansen', email: 'jan.jansen@school.be', username: 'jjansen', class_ids: ['c1'] }, other: { name: 'Andere Leerling', email: 'x@y.be' } } },
    classOf: () => 'c1',
    summary: () => summary,
    evaluationAnalysis: () => ({ window: { announcement: { date: '2026-10-05', time: null, dateOnly: true, ambiguousDate: '2026-10-05' } }, class: { students: [{ student_id: 'other' }] } }),
    dataCoverage: () => ({ firstDate: '2026-09-01', lastDate: '2026-10-28' })
  };
}
const WIN = { startDate: '2026-10-01', endDate: '2026-10-28' };
const EVAL = { evaluation_id: 'e1', class_id: 'c1', title: 'Toets lussen', date: '2026-10-20', announcement_date: '2026-10-05' };

test('model shows the student name and nothing else that identifies anyone', () => {
  const m = DD.report.buildCardModel(makeEngine(), { studentId: SID, window: WIN, evaluation: EVAL });
  const json = JSON.stringify(m);
  for (const bad of ['email', 'username', 'source_filename', 'jan.jansen', 'jjansen', SID, 'Andere']) {
    assert.ok(!json.includes(bad), 'bevat ' + bad);
  }
  assert.strictEqual(m.displayName, 'Jan Jansen');
  assert.ok(m.feedback.length <= 2);
  assert.ok(m.activity && m.activity.totalMinutes != null);
  assert.strictEqual(m.evaluation.practiceDaysAfter, 1);
  const n = DD.report.buildCardModel(makeEngine(), { studentId: SID, window: WIN });
  assert.strictEqual(n.evaluation, null);
});

test('unknown timetable shows lescontext onbekend column only', () => {
  const e = makeEngine({ timetableKnown: false });
  const s = e.summary();
  s.attempts = { total: 5, inside: 0, outside: 0, unknown: 5, byStatus: {} };
  s.practiceDays = { total: ['2026-10-01'], inside: [], outside: [], unknown: ['2026-10-01'] };
  s.attempted = { total: ['a'], inside: [], outside: [], unknown: ['a'] };
  s.newlyAccepted = { total: ['a'], inside: [], outside: [], unknown: ['a'] };
  const m = DD.report.buildCardModel(e, { studentId: SID, window: WIN });
  assert.deepStrictEqual(m.comparison.columns.map((c) => c.key), ['unknown']);
  const html = DD.report.renderPrintHtml(m);
  assert.ok(html.includes('lescontext onbekend'));
});

test('print html escapes and is standalone', () => {
  const m = DD.report.buildCardModel(makeEngine({ name: '<script>alert(1)</script>' }), { studentId: SID, window: WIN, evaluation: { ...EVAL, title: '<img src=x onerror=1>' } });
  const html = DD.report.renderPrintHtml(m);
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('@page { size: A4 portrait; margin: 12mm }'));
  assert.ok(!/<[^>]*b(src|href)=/.test(html));
  const body = html.replace(/noodzakelijk thuis/g, ''); for (const w of ['thuis', 'huiswerk', 'zelfstandig']) assert.ok(!body.toLowerCase().includes(w), w);
  assert.ok(!/studietijd/.test(html.replace(/geen gemeten studietijd/g, '')));
});

test('long windows: daily table overflow is summarised', () => {
  const m = DD.report.buildCardModel(makeEngine({ days: 90, practice: 60 }), { studentId: SID, window: { startDate: '2026-10-01', endDate: '2026-12-29' }, evaluation: EVAL });
  assert.strictEqual(m.daily.length, 60);
  const m2 = DD.report.buildCardModel(makeEngine({ days: 400, practice: 300 }), { studentId: SID, window: { startDate: '2026-01-01', endDate: '2027-02-04' } });
  assert.ok(DD.report.renderPrintHtml(m2).includes('andere dagen'));
});

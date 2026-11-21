'use strict';
const test = require('node:test');
const assert = require('node:assert');

require('../src/util.js');
let realPdf = false;
try { require('../src/pdf.js'); realPdf = !!(globalThis.DD.pdf && globalThis.DD.pdf.Document); } catch (e) { realPdf = false; }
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
    window: { startDate: dates[0] || start, endDate: dates[dates.length - 1] || start, label_nl: o.label || 'Laatste 28 dagen', provisional: !!o.provisional, ambiguousDate: o.provisional ? '2026-10-05' : null },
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
const EVAL = { evaluation_id: 'e1', class_id: 'c1', title: 'Toets lussen', date: '2026-10-20', announcement_date: '2026-10-05', announcement_time: '' };

test('model contains no personal identifiers or other students', () => {
  const m = DD.report.buildCardModel(makeEngine(), { studentId: SID, window: WIN, evaluation: EVAL, showName: false, includeActivitySpan: true });
  const json = JSON.stringify(m);
  for (const bad of ['email', 'username', 'source_filename', 'jan.jansen', 'jjansen', SID, 'Andere', 'Jan Jansen']) {
    assert.ok(!json.includes(bad), 'bevat ' + bad);
  }
  assert.match(m.displayName, /^Leerling [0-9a-f]{4}$/);
  assert.notStrictEqual(m.pseudonymToken, SID);
  assert.ok(m.feedback.length <= 2);
  assert.ok(m.activity && /geen gemeten studietijd/.test(m.activity.label));
  assert.strictEqual(m.evaluation.practiceDaysAfter, 1);
  assert.strictEqual(m.evaluation.practiceDaysAfterStrict, 0);
  assert.ok(m.caution);
  const n = DD.report.buildCardModel(makeEngine(), { studentId: SID, window: WIN, showName: true, includeActivitySpan: false });
  assert.strictEqual(n.displayName, 'Jan Jansen');
  assert.strictEqual(n.activity, null);
  assert.strictEqual(n.evaluation, null);
});

test('unknown timetable shows lescontext onbekend column only', () => {
  const e = makeEngine({ timetableKnown: false });
  const s = e.summary();
  s.attempts = { total: 5, inside: 0, outside: 0, unknown: 5, byStatus: {} };
  s.practiceDays = { total: ['2026-10-01'], inside: [], outside: [], unknown: ['2026-10-01'] };
  s.attempted = { total: ['a'], inside: [], outside: [], unknown: ['a'], overlapInsideOutside: [] };
  s.newlyAccepted = { total: ['a'], inside: [], outside: [], unknown: ['a'] };
  const m = DD.report.buildCardModel(e, { studentId: SID, window: WIN, includeActivitySpan: true });
  assert.deepStrictEqual(m.comparison.columns.map((c) => c.key), ['unknown']);
  const html = DD.report.renderPrintHtml(m);
  assert.ok(html.includes('lescontext onbekend'));
});

test('filename pattern', () => {
  const m = DD.report.buildCardModel(makeEngine(), { studentId: SID, window: WIN, showName: true, generatedAt: Date.UTC(2026, 9, 28, 12) });
  const f = DD.report.filename(m);
  assert.match(f, /^leerlingkaart_2a_[0-9a-f]{4}_2026-10-28\.pdf$/);
  assert.ok(!f.includes('jan') && !f.includes('98765'));
});

test('print html escapes and is standalone', () => {
  const m = DD.report.buildCardModel(makeEngine({ name: '<script>alert(1)</script>' }), { studentId: SID, window: WIN, evaluation: { ...EVAL, title: '<img src=x onerror=1>' }, showName: true, includeActivitySpan: true });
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

function pageCount(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  return (s.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
}

const realTest = realPdf ? test : test.skip;
const LONG = 'Maximiliaan-Bartholomeus '.repeat(5).slice(0, 120);

realTest('pdf: long name and long evaluation title -> one page', () => {
  const m = DD.report.buildCardModel(makeEngine({ name: LONG, practice: 12, provisional: true }), { studentId: SID, window: WIN, evaluation: { ...EVAL, title: 'Toets '.repeat(40) }, showName: true, includeActivitySpan: true });
  const bytes = DD.report.renderPdf(m);
  assert.ok(bytes instanceof Uint8Array);
  assert.strictEqual(pageCount(bytes), 1);
  assert.ok(Buffer.from(bytes).toString('latin1').startsWith('%PDF'));
});

realTest('pdf: empty window -> one page', () => {
  const m = DD.report.buildCardModel(makeEngine({ practice: 0 }), { studentId: SID, window: WIN, showName: false, includeActivitySpan: true });
  assert.strictEqual(m.daily.length, 0);
  assert.strictEqual(pageCount(DD.report.renderPdf(m)), 1);
  const noTl = DD.report.buildCardModel(makeEngine({ practice: 0, days: 0 }), { studentId: SID, window: { startDate: '', endDate: '' } });
  assert.strictEqual(pageCount(DD.report.renderPdf(noTl)), 1);
});

realTest('pdf: 90-day window with 60 practice days -> one page, overflow summarised', () => {
  const m = DD.report.buildCardModel(makeEngine({ days: 90, practice: 60 }), { studentId: SID, window: { startDate: '2026-10-01', endDate: '2026-12-29' }, evaluation: EVAL, showName: false, includeActivitySpan: true });
  assert.strictEqual(m.daily.length, 60);
  assert.strictEqual(pageCount(DD.report.renderPdf(m)), 1);
  const m2 = DD.report.buildCardModel(makeEngine({ days: 400, practice: 300 }), { studentId: SID, window: { startDate: '2026-01-01', endDate: '2027-02-04' }, showName: false, includeActivitySpan: false, lens: { inside: false, outside: true } });
  assert.strictEqual(pageCount(DD.report.renderPdf(m2)), 1);
  assert.ok(DD.report.renderPrintHtml(m2).includes('andere dagen'));
});

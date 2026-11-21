'use strict';
const test = require('node:test');
const assert = require('node:assert');
require('../src/util.js');
try { require('../src/csv.js'); } catch (e) { /* csv nog niet aanwezig */ }
require('../src/importer.js');
const I = globalThis.DD.importer;

const row = (o) => Object.assign({
  filename: 'ch1/a.py', id: 's1', username: 'u1', last_name: 'Peeters', first_name: 'Jan', full_name: 'Jan Peeters',
  email: 'j@x.be', labels: '', status: 'correct', submission_id: '1', name_nl: 'Oef A', exercise_id: 'e1',
  created_at: '2026-10-19 11:50:25 +0200'
}, o);
const members = (...n) => new Set(n);

test('placeholders are excluded from attempts', () => {
  const ds = I.fromRows([row({}), row({ submission_id: '', status: '', created_at: '', exercise_id: 'e2', filename: 'ch1/b.py' }),
    row({ submission_id: '9', status: '', exercise_id: 'e3' })], { memberNames: members('ch1/a.py', 'ch1/b.py') });
  assert.equal(ds.attempts.length, 1);
  assert.equal(ds.placeholders.length, 2);
  assert.equal(ds.placeholders[0].metadata_origin, 'info.csv');
  assert.ok(ds.exercises.e2);
  assert.equal(ds.validation.records, 3);
});

test('statuses and unknown status', () => {
  const ds = I.fromRows(['correct', 'Wrong', ' compilation error ', 'RUNTIME ERROR', 'timeout'].map((s, i) => row({ status: s, submission_id: 'x' + i })));
  assert.deepEqual(ds.attempts.map((a) => a.status), ['accepted', 'incorrect_result', 'syntax_or_compilation_error', 'runtime_error', 'unknown_status']);
  assert.deepEqual(ds.validation.unknownStatuses, { timeout: 1 });
  assert.equal(ds.attempts[4].raw_status, 'timeout');
});

test('same-code resubmissions kept twice', () => {
  const ds = I.fromRows([row({ submission_id: '1' }), row({ submission_id: '2', created_at: '2026-10-19 11:51:25 +0200' })]);
  assert.equal(ds.attempts.length, 2);
});

test('duplicate vs conflicting submission ids', () => {
  const ds = I.fromRows([row({ submission_id: '1' }), row({ submission_id: '1' }),
    row({ submission_id: '2' }), row({ submission_id: '2', status: 'wrong' })]);
  assert.equal(ds.attempts.length, 2);
  assert.deepEqual(ds.validation.duplicateSubmissionIds, ['1']);
  assert.deepEqual(ds.validation.conflictingSubmissionIds, ['2']);
  assert.equal(ds.attempts.find((a) => a.submission_id === '2').status, 'accepted');
});

test('missing file and invalid rows', () => {
  const ds = I.fromRows([row({ filename: 'gone.py' }), row({ id: '', submission_id: '5' }), row({ submission_id: '6', created_at: 'nonsense' })],
    { memberNames: members('ch1/a.py') });
  assert.deepEqual(ds.validation.missingFiles, ['gone.py']);
  assert.equal(ds.validation.invalidRows.length, 2);
  assert.equal(ds.validation.invalidRows[0].line, 3);
  assert.equal(ds.attempts.length, 1);
});

test('timestamps with offsets and local date', () => {
  const ds = I.fromRows([
    row({ submission_id: 'a', created_at: '2026-01-15 23:30:00 +0100' }),
    row({ submission_id: 'b', created_at: '2026-10-19 23:30:00 +0200' }),
    row({ submission_id: 'c', created_at: '2026-10-19 21:30:00 +0000' }),
    row({ submission_id: 'd', created_at: '2026-10-19 10:00:00' })]);
  const by = Object.fromEntries(ds.attempts.map((a) => [a.submission_id, a]));
  assert.equal(by.a.local_date, '2026-01-15');
  assert.equal(by.b.local_date, '2026-10-19');
  assert.equal(by.c.local_date, '2026-10-19');
  assert.equal(by.b.ms, Date.UTC(2026, 9, 19, 21, 30));
  assert.equal(ds.validation.timestampsWithoutOffset, 1);
  assert.equal(by.a.submitted_at_original, '2026-01-15 23:30:00 +0100');
  assert.equal(ds.validation.firstEventMs, ds.attempts[0].ms);
});

test('label mapping mapped / ambiguous / unmapped; manual override survives', () => {
  const ds = I.fromRows([row({ id: 'a', labels: '3A; other', submission_id: '1' }), row({ id: 'b', labels: '3a|3B', submission_id: '2' }),
    row({ id: 'c', labels: 'zzz', submission_id: '3' }), row({ id: 'd', labels: '', submission_id: '4' })]);
  assert.equal(ds.detectedLabels['3A'], 1);
  const cfg = { classes: [{ class_id: 'k1', class_code: '3A', active: true, archived: false },
    { class_id: 'k2', class_code: '3B', active: true, archived: false }, { class_id: 'k3', class_code: 'zzz', active: true, archived: true }] };
  I.applyClassMapping(ds, cfg);
  assert.equal(ds.students.a.mapped_status, 'mapped');
  assert.deepEqual(ds.students.a.class_ids, ['k1']);
  assert.equal(ds.students.b.mapped_status, 'ambiguous');
  assert.equal(ds.students.c.mapped_status, 'unmapped');
  assert.deepEqual(ds.students.c.class_ids, []);
  I.setStudentClass(ds, 'c', ['k2'], 'mapped');
  I.setStudentClass(ds, 'd', [], 'excluded');
  I.applyClassMapping(ds, cfg);
  assert.deepEqual(ds.students.c.class_ids, ['k2']);
  assert.equal(ds.students.d.mapped_status, 'excluded');
  assert.ok(ds.students.c.manual);
  assert.ok(I.suggestClasses(ds, { classes: [] }).some((s) => s.label === '3A'));
});

test('ambiguous when two classes match', () => {
  const ds = I.fromRows([row({ id: 'b', labels: '3A,3B' })]);
  I.applyClassMapping(ds, { classes: [{ class_id: 'k1', class_code: '3A' }, { class_id: 'k2', class_code: '3B' }] });
  assert.equal(ds.students.b.mapped_status, 'ambiguous');
  assert.equal(ds.students.b.class_ids.length, 2);
});

test('two students with the same name stay separate', () => {
  const ds = I.fromRows([row({ id: 's1', submission_id: '1' }), row({ id: 's2', submission_id: '2' })]);
  assert.equal(Object.keys(ds.students).length, 2);
});

test('fromMappedCsv', () => {
  const ds = I.fromMappedCsv([{ stu: 'x', ex: 'e', sub: '1', ts: '2026-10-19 11:00:00', st: 'wrong', t: 'T' }],
    { student: 'stu', exercise: 'ex', submission: 'sub', timestamp: 'ts', status: 'st', title: 't' });
  assert.equal(ds.attempts[0].status, 'incorrect_result');
  assert.equal(ds.exercises.e.title, 'T');
});

test('fromArchive with fake archive', async (t) => {
  if (!globalThis.DD.csv) return t.skip('csv.js ontbreekt');
  const csv = 'filename,id,labels,status,submission_id,name_nl,exercise_id,created_at,full_name\n' +
    'ch/a.py,s1,3A,correct,1,Oef,e1,2026-10-19 11:50:25 +0200,Jan\n';
  const mk = (names) => ({ entries: names.map((name) => ({ name, isDirectory: false })), has: (n) => names.includes(n), readText: async () => csv, readBytes: async () => new Uint8Array() });
  const ds = await I.fromArchive(mk(['export/info.csv', 'export/ch/a.py']), { onProgress() {} });
  assert.equal(ds.attempts.length, 1);
  assert.equal(ds.validation.pythonMembers, 1);
  assert.deepEqual(ds.validation.missingFiles, []);
  await assert.rejects(() => I.fromArchive(mk(['a/info.csv', 'b/info.csv'])), /Meerdere/);
});

test('same submission listed under two course folders counts once, not as a conflict', () => {
  const base = { id: 'S1', username: '', last_name: '', first_name: '', full_name: 'A', email: '', labels: '3NW2',
    status: 'correct', submission_id: '900', name_nl: 'Oef', exercise_id: 'E1', created_at: '2026-10-26 11:20:00 +0100' };
  const rows = [{ ...base, filename: 'Reeks 1/E1/900.py' }, { ...base, filename: 'Reeks 3/E1/900.py' }];
  const ds = globalThis.DD.importer.fromRows(rows, { memberNames: new Set(rows.map((r) => r.filename)) });
  assert.equal(ds.attempts.length, 1);
  assert.equal(ds.validation.conflictingSubmissionIds.length, 0);
  assert.equal(ds.validation.multiPathSubmissionIds.length, 1);
  assert.deepEqual(ds.attempts[0].alt_source_filenames, ['Reeks 3/E1/900.py']);
});

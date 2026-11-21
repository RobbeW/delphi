'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../src/util.js');
require('../src/csv.js');
const { parse } = globalThis.DD.csv;

const SAMPLE_HEADER = 'filename,id,username,last_name,first_name,full_name,email,labels,status,submission_id,name_nl,exercise_id,created_at';

test('komma-gescheiden bestand met kopregel en rijen', () => {
  const r = parse('a,b,c\n1,2,3\n4,5,6\n');
  assert.equal(r.delimiter, ',');
  assert.deepEqual(r.header, ['a', 'b', 'c']);
  assert.deepEqual(r.rows, [
    { a: '1', b: '2', c: '3' },
    { a: '4', b: '5', c: '6' }
  ]);
  assert.deepEqual(r.errors, []);
});

test('puntkomma-scheiding wordt automatisch gedetecteerd', () => {
  const r = parse('a;b\n1;2\n');
  assert.equal(r.delimiter, ';');
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }]);
});

test('tab-scheiding wordt automatisch gedetecteerd', () => {
  const r = parse('a\tb\n1\t2\n');
  assert.equal(r.delimiter, '\t');
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }]);
});

test('scheidingsteken binnen aanhalingstekens telt niet mee bij detectie', () => {
  const r = parse('a,b\n"x;y;z;w",2\n');
  assert.equal(r.delimiter, ',');
  assert.deepEqual(r.rows, [{ a: 'x;y;z;w', b: '2' }]);
});

test('gequote komma blijft binnen het veld', () => {
  const r = parse('a,b\n"x,y",2\n');
  assert.deepEqual(r.rows, [{ a: 'x,y', b: '2' }]);
});

test('ingebedde newline in aanhalingstekens', () => {
  const r = parse('a,b\n"regel1\nregel2",2\n3,4\n');
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].a, 'regel1\nregel2');
  assert.equal(r.rows[0].b, '2');
  assert.deepEqual(r.rows[1], { a: '3', b: '4' });
  assert.deepEqual(r.errors, []);
});

test('ingebedde CRLF in aanhalingstekens blijft behouden zonder fout', () => {
  const r = parse('a,b\r\n"x\r\ny",2\r\n');
  assert.equal(r.rows[0].a, 'x\r\ny');
  assert.equal(r.rows[0].b, '2');
});

test('verdubbelde aanhalingstekens worden één aanhalingsteken', () => {
  const r = parse('a,b\n"he said ""hi""",x\n""""," \n');
  assert.equal(r.rows[0].a, 'he said "hi"');
  assert.equal(r.rows[0].b, 'x');
  assert.equal(r.rows[1].a, '"');
});

test('UTF-8 BOM wordt verwijderd', () => {
  const r = parse('﻿a,b\n1,2\n');
  assert.deepEqual(r.header, ['a', 'b']);
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }]);
});

test('CRLF-regeleindes geven geen \\r in de waarden', () => {
  const r = parse('a,b\r\n1,2\r\n3,4\r\n');
  assert.deepEqual(r.header, ['a', 'b']);
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});

test('alleen CR als regeleinde wordt ondersteund', () => {
  const r = parse('a,b\r1,2\r');
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }]);
});

test('lege afsluitende regel wordt overgeslagen', () => {
  const r = parse('a,b\n1,2\n\n');
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.errors, []);
});

test('lege regels midden in het bestand worden overgeslagen', () => {
  const r = parse('a,b\r\n\r\n1,2\r\n\r\n3,4');
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});

test('kopcellen worden getrimd', () => {
  const r = parse(' a , b \n1,2\n');
  assert.deepEqual(r.header, ['a', 'b']);
  assert.deepEqual(r.rows, [{ a: '1', b: '2' }]);
});

test('ontbrekende cellen worden lege strings, extra cellen geven een fout en de rij blijft', () => {
  const r = parse('a,b,c\n1\n1,2,3,4\n');
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], { a: '1', b: '', c: '' });
  assert.deepEqual(r.rows[1], { a: '1', b: '2', c: '3' });
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].line, 3);
  assert.match(r.errors[0].message, /extra/);
});

test('niet-afgesloten aanhalingsteken wordt als fout gemeld', () => {
  const r = parse('a,b\n1,2\n"x,2\n');
  const err = r.errors.find((e) => /Niet-afgesloten/.test(e.message));
  assert.ok(err, 'verwacht een fout over een niet-afgesloten aanhalingsteken');
  assert.equal(err.line, 3);
});

test('lege invoer geeft lege resultaten', () => {
  const r = parse('');
  assert.deepEqual(r, { header: [], rows: [], delimiter: ',', errors: [] });
});

test('expliciet scheidingsteken overschrijft detectie', () => {
  const r = parse('a;b,c\n1;2,3\n', { delimiter: ';' });
  assert.equal(r.delimiter, ';');
  assert.deepEqual(r.header, ['a', 'b,c']);
  assert.deepEqual(r.rows, [{ 'a': '1', 'b,c': '2,3' }]);
});

test('voorbeeld-export: 3NW2-labels, tijdstempel met offset en placeholder zonder status', () => {
  const text = [
    SAMPLE_HEADER,
    'oefening1.py,101,jdoe,Doe,Jane,Jane Doe,jane@example.org,3NW2,correct,sub-001,Naam,ex-1,2026-10-19 11:50:25 +0200',
    'oefening2.py,102,jdoe,Doe,Jane,Jane Doe,jane@example.org,3NW2,,,,ex-2,'
  ].join('\n');
  const r = parse(text);
  assert.equal(r.delimiter, ',');
  assert.deepEqual(r.header, SAMPLE_HEADER.split(','));
  assert.equal(r.rows.length, 2);
  const attempt = r.rows[0];
  assert.equal(attempt.labels, '3NW2');
  assert.equal(attempt.created_at, '2026-10-19 11:50:25 +0200');
  assert.equal(attempt.status, 'correct');
  assert.equal(attempt.submission_id, 'sub-001');
  const placeholder = r.rows[1];
  assert.equal(placeholder.status, '');
  assert.equal(placeholder.submission_id, '');
  assert.equal(placeholder.created_at, '');
  assert.equal(placeholder.labels, '3NW2');
  assert.deepEqual(r.errors, []);
});

test('100k rijen worden snel verwerkt', () => {
  const lines = ['id,name,note'];
  for (let i = 0; i < 100000; i++) lines.push(`${i},"naam ${i}","notitie, met ""quote"" ${i}"`);
  const text = lines.join('\n');
  const t0 = Date.now();
  const r = parse(text);
  const elapsed = Date.now() - t0;
  assert.equal(r.rows.length, 100000);
  assert.equal(r.rows[99999].id, '99999');
  assert.equal(r.rows[5].note, 'notitie, met "quote" 5');
  assert.ok(elapsed < 10000, `te traag: ${elapsed} ms`);
});

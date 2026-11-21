'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('../src/pdf.js');

const DD = globalThis.DD;
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1');
const MM = 25.4 / 72;

function sample() {
  const doc = new DD.pdf.Document({ title: 'Leerlingkaart' });
  const p = doc.addPage();
  p.text(12, 20, 'Mijn oefenpatroon programmeren', { size: 16, bold: true });
  p.text(198, 30, 'Rechts (test) \\ é ë € “x”', { align: 'right', color: '#336699' });
  p.rect(12, 40, 80, 20, { fill: '#eeeeee', stroke: '#999999', radius: 2 });
  p.line(12, 70, 198, 70, { stroke: '#cc0000', dash: [2, 1] });
  p.circle(50, 90, 5, { fill: '#00aa00' });
  p.textLines(12, 110, ['regel een', 'regel twee'], { size: 10 });
  return doc;
}

test('structure: header, trailer, xref offsets', () => {
  const doc = sample();
  const bytes = doc.toBytes();
  assert.ok(bytes instanceof Uint8Array);
  const s = latin1(bytes);
  assert.ok(s.startsWith('%PDF-1.4'));
  assert.ok(s.endsWith('%%EOF'));
  const xrefPos = Number(/startxref\n(\d+)\n%%EOF$/.exec(s)[1]);
  assert.equal(s.slice(xrefPos, xrefPos + 4), 'xref');
  const m = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(s.slice(xrefPos));
  const count = Number(m[1]);
  const entries = m[2].split('\n').filter(Boolean);
  assert.equal(entries.length, count);
  for (let i = 1; i < count; i++) {
    const off = Number(entries[i].slice(0, 10));
    assert.ok(s.startsWith(`${i} 0 obj`, off), `object ${i} at ${off}`);
  }
  assert.match(s, /\/Root 1 0 R/);
  assert.match(s, /\/Info 5 0 R/);
  assert.match(s, /\/Title \(Leerlingkaart\)/);
  assert.match(s, /\/Producer \(Effectief leren programmeren - dashboard voor leraren\)/);
  assert.match(s, /\/CreationDate \(D:\d{14}Z\)/);
  assert.doesNotMatch(s, /\/Author/);
  assert.equal(doc.pageCount, 1);
  fs.writeFileSync(path.join(os.tmpdir(), 'dd-pdf-sample.pdf'), bytes);
});

test('one page has exactly one /Type /Page object', () => {
  const s = latin1(sample().toBytes());
  assert.equal((s.match(/\/Type \/Page(?!s)/g) || []).length, 1);
  assert.equal((s.match(/\/Type \/Pages/g) || []).length, 1);
  const d2 = new DD.pdf.Document({ title: 'x' });
  d2.addPage(); d2.addPage();
  assert.equal(d2.pageCount, 2);
  assert.equal((latin1(d2.toBytes()).match(/\/Type \/Page(?!s)/g) || []).length, 2);
});

test('fonts use WinAnsiEncoding', () => {
  const s = latin1(sample().toBytes());
  assert.match(s, /\/BaseFont \/Helvetica \/Encoding \/WinAnsiEncoding/);
  assert.match(s, /\/BaseFont \/Helvetica-Bold \/Encoding \/WinAnsiEncoding/);
});

test('measure matches AFM sum', () => {
  const p = new DD.pdf.Document({ title: 't' }).addPage();
  assert.ok(Math.abs(p.measure('Hallo', 10) - (2278 / 1000) * 10 * MM) < 1e-9);
  // Bold: H722 a556 l278 l278 o611 = 2445
  assert.ok(Math.abs(p.measure('Hallo', 10, true) - (2445 / 1000) * 10 * MM) < 1e-9);
  assert.ok(Math.abs(p.measure(' ', 1000) - 278 * MM) < 1e-9);
  assert.ok(Math.abs(p.measure('im', 1000) - (222 + 833) * MM) < 1e-9);
  assert.equal(DD.pdf.widths.Helvetica.length, 256);
});

test('WinAnsi encoding', () => {
  const enc = DD.pdf.encodeWinAnsi;
  assert.deepEqual(enc('é'), [0xE9]);
  assert.deepEqual(enc('ë'), [0xEB]);
  assert.deepEqual(enc('€‘’“”–—…'), [0x80, 0x91, 0x92, 0x93, 0x94, 0x96, 0x97, 0x85]);
  assert.deepEqual(enc('日'), [63]);
  const doc = new DD.pdf.Document({ title: 't' });
  doc.addPage().text(10, 10, 'éë');
  assert.ok(latin1(doc.toBytes()).includes('(\xE9\xEB) Tj'));
});

test('wrap breaks a long Dutch sentence within width', () => {
  const p = new DD.pdf.Document({ title: 't' }).addPage();
  const txt = 'Deze leerling oefende op meerdere dagen verspreid over de periode en keerde terug naar eerdere oefeningen.';
  const lines = p.wrap(txt, 9, false, 50);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(p.measure(l, 9) <= 50 + 1e-9, l);
  assert.equal(lines.join(' '), txt);
  const long = p.wrap('Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 9, false, 20);
  for (const l of long) assert.ok(p.measure(l, 9) <= 20 + 1e-9);
});

test('fit truncates with ellipsis (0x85)', () => {
  const doc = new DD.pdf.Document({ title: 't' });
  const p = doc.addPage();
  const f = p.fit('Een erg lange titel van een oefening', 9, false, 30);
  assert.ok(f.endsWith('…'));
  assert.ok(p.measure(f, 9) <= 30 + 1e-9);
  assert.equal(p.fit('kort', 9, false, 30), 'kort');
  p.text(10, 10, 'Een erg lange titel van een oefening', { maxWidth: 30 });
  assert.ok(latin1(doc.toBytes()).includes('\x85) Tj'));
});

test('parentheses and backslashes are escaped', () => {
  const doc = new DD.pdf.Document({ title: 'a(b)' });
  doc.addPage().text(10, 10, 'f(x) \\ ok');
  const s = latin1(doc.toBytes());
  assert.ok(s.includes('(f\\(x\\) \\\\ ok) Tj'));
  assert.ok(s.includes('/Title (a\\(b\\))'));
});

test('y is flipped: baseline y=0 maps to top of page', () => {
  const doc = new DD.pdf.Document({ title: 't' });
  doc.addPage().text(0, 0, 'x');
  assert.match(latin1(doc.toBytes()), /0 841\.89 Td/);
});

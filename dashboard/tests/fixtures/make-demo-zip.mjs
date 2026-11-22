#!/usr/bin/env node
/**
 * Maakt dashboard/demo/demo-3nw2.zip.
 * Volledig synthetisch en persoonloos: leerling A (de regressiefixture) plus ~10 verzonnen leerlingen,
 * een niet-gelabeld account en een account met label 'leerkracht'. Seeded PRNG, dus reproduceerbaar.
 * Gebruik: node tests/fixtures/make-demo-zip.mjs
 */
import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const require = createRequire(import.meta.url);
const F = require('./fixture-3nw2.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', '..', 'demo');

/* ---------- PRNG ---------- */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261026);
const rint = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const pad = (n) => String(n).padStart(2, '0');
const hms = (s) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
const sec = (t) => { const [h, m, s = 0] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

/* ---------- Gegevens ---------- */
const EX = Array.from({ length: 14 }, (_, i) => 'E-' + (101 + i));
// Drie reeksen, zodat afwisselen tussen reeksen zichtbaar wordt. Leerling A (de fixture) behoudt zijn eigen pad.
const SERIES = ['hoofdstuk-2-if-en-else', 'hoofdstuk-2-if-elif-else', 'hoofdstuk-2-and-or'];
const seriesFor = (ex) => SERIES[(Number(ex.slice(2)) - 101) % 3];
const rows = F.rows.map((r) => ({ ...r })); // leerling A, ook de twee placeholders
const files = new Map(); // zip-pad -> tekst
let subId = 200001;

function code(ex, attempt, status) {
  const n = Number(ex.slice(2)) - 100;
  const lines = [`# ${ex}`, `getal = ${rint(1, 20) + attempt}`];
  if (status === 'compilation error') lines.push('if getal > 10', '    print("groot")');
  else if (status === 'runtime error') lines.push('print("resultaat", getal / 0)');
  else if (status === 'wrong') lines.push(`print("oefening ${n}", getal - ${attempt})`);
  else lines.push(`print("oefening ${n}", getal)`);
  lines.push(`# poging ${attempt}`);
  return lines.join('\n') + '\n';
}

// Realistische statusreeks voor één oefening: fouten, dan (meestal) correct.
function statusRun(solve) {
  const errs = rint(0, 3);
  const out = [];
  for (let i = 0; i < errs; i++) out.push(pick(['wrong', 'wrong', 'compilation error', 'runtime error']));
  if (solve) out.push('correct');
  else out.push(pick(['wrong', 'compilation error']));
  return out;
}

function addStudent(s) {
  s.rowsAdded = 0;
}
function addAttempt(st, date, secOfDay, ex, status, attemptNo) {
  const id = String(subId++);
  const filename = `${seriesFor(ex)}/${ex}/${st.id}_${id}.py`;
  rows.push({
    filename, id: st.id, username: st.username, last_name: st.last, first_name: st.first, full_name: `${st.first} ${st.last}`,
    email: st.email, labels: st.labels, status, submission_id: id, name_nl: 'Oefening ' + (Number(ex.slice(2)) - 100),
    exercise_id: ex, created_at: `${date} ${hms(secOfDay)} +0100`
  });
  files.set(filename, code(ex, attemptNo, status));
}
/** Een werksessie: opeenvolgende oefeningen vanaf `start`, met korte tussenpozen. */
function session(st, date, start, exList, { solve = 0.8, maxStep = 150 } = {}) {
  let t = sec(start);
  for (const ex of exList) {
    const run = statusRun(rnd() < solve);
    run.forEach((status, i) => {
      addAttempt(st, date, t, ex, status, i + 1);
      t += rint(25, maxStep);
    });
  }
  return t;
}

const LESSON = { '2026-10-26': '11:20:00', '2026-10-29': '08:35:00', '2026-11-09': '11:20:00' };
const ALPHA = 'BCDEFGHIJKLMNOP';
const students = [];
for (let i = 0; i < 10; i++) {
  const letter = ALPHA[i];
  students.push({ id: 'S-' + String(i + 2).padStart(4, '0'), first: 'Leerling', last: letter, username: 'leerling_' + letter.toLowerCase(),
    email: '', labels: '3NW2' });
}
students.push({ id: 'S-0012', first: 'Leerling', last: 'Z', username: 'leerling_z', email: '', labels: '' }); // zonder label
students.push({ id: 'S-0013', first: 'Leerkracht', last: 'Demo', username: 'leerkracht_demo', email: '', labels: 'leerkracht' });

const patterns = {
  // alleen tijdens lessen, korte sessies
  'S-0002': (st) => { for (const d of Object.keys(LESSON)) session(st, d, LESSON[d], EX.slice(rint(0, 2), rint(4, 6))); },
  'S-0003': (st) => { session(st, '2026-10-26', LESSON['2026-10-26'], EX.slice(0, 3)); session(st, '2026-11-09', LESSON['2026-11-09'], EX.slice(3, 6)); },
  // verspreid over veel dagen, ook buiten lessen
  'S-0004': (st) => {
    for (const [d, t] of [['2026-10-26', '11:22:00'], ['2026-10-27', '19:10:00'], ['2026-10-29', '08:40:00'], ['2026-10-31', '15:30:00'],
      ['2026-11-04', '20:05:00'], ['2026-11-08', '10:20:00'], ['2026-11-09', '11:25:00'], ['2026-11-10', '18:45:00']]) session(st, d, t, EX.slice(rint(0, 6), rint(7, 9)));
  },
  'S-0005': (st) => {
    for (const [d, t] of [['2026-10-28', '16:15:00'], ['2026-11-03', '19:40:00'], ['2026-11-06', '21:00:00'], ['2026-11-10', '17:20:00'], ['2026-11-11', '20:30:00']]) session(st, d, t, EX.slice(rint(0, 5), rint(6, 9)), { solve: 0.9 });
  },
  // niets na de aankondiging: enkel vroegere activiteit
  'S-0006': (st) => { session(st, '2026-10-19', '11:20:00', EX.slice(0, 4)); session(st, '2026-10-22', '08:40:00', EX.slice(4, 6)); },
  // laat, kort voor de toets
  'S-0007': (st) => { session(st, '2026-11-10', '19:00:00', EX.slice(0, 5), { solve: 0.7 }); session(st, '2026-11-11', '19:30:00', EX.slice(5, 9), { solve: 0.7 }); },
  // opnieuw bekeken oefeningen op verschillende dagen
  'S-0008': (st) => {
    session(st, '2026-10-26', '11:30:00', EX.slice(0, 3), { solve: 0.5 });
    session(st, '2026-10-29', '08:50:00', EX.slice(0, 2), { solve: 0.9 });
    session(st, '2026-11-02', '18:20:00', EX.slice(2, 4), { solve: 0.9 });
    session(st, '2026-11-09', '11:40:00', EX.slice(0, 2), { solve: 1 });
  },
  // sessie die over het einde van de les loopt
  'S-0009': (st) => { session(st, '2026-10-26', '11:50:00', EX.slice(0, 6), { solve: 0.8, maxStep: 200 }); session(st, '2026-11-05', '10:00:00', EX.slice(6, 8)); },
  'S-0010': (st) => { for (const d of ['2026-10-29', '2026-11-09']) session(st, d, LESSON[d], EX.slice(rint(0, 3), rint(5, 8)), { solve: 0.6 }); session(st, '2026-11-11', '16:00:00', EX.slice(8, 10)); },
  'S-0011': (st) => { session(st, '2026-10-26', '11:25:00', EX.slice(0, 2)); session(st, '2026-10-27', '20:00:00', EX.slice(2, 5)); session(st, '2026-11-09', '11:30:00', EX.slice(5, 8)); },
  // niet-gelabeld account en leerkracht
  'S-0012': (st) => { session(st, '2026-10-29', '08:45:00', EX.slice(0, 2)); },
  'S-0013': (st) => { session(st, '2026-10-26', '11:30:00', EX.slice(0, 1), { solve: 1 }); }
};
for (const st of students) {
  patterns[st.id](st);
  // placeholders voor een paar niet-ingezonden oefeningen
  const tried = new Set(rows.filter((r) => r.id === st.id).map((r) => r.exercise_id));
  for (const ex of EX.filter((e) => !tried.has(e)).slice(-2)) {
    const filename = `${seriesFor(ex)}/${ex}/${st.id}_.py`;
    rows.push({ filename, id: st.id, username: st.username, last_name: st.last, first_name: st.first, full_name: `${st.first} ${st.last}`,
      email: '', labels: st.labels, status: '', submission_id: '', name_nl: 'Oefening ' + (Number(ex.slice(2)) - 100), exercise_id: ex, created_at: '' });
    files.set(filename, '');
  }
}
// Leerling A: code per inzending + lege placeholderbestanden
let n = 0;
for (const r of F.rows) {
  if (!r.submission_id) { files.set(r.filename, ''); continue; }
  const attemptNo = F.rows.filter((q) => q.exercise_id === r.exercise_id && q.submission_id && q.submission_id <= r.submission_id).length;
  files.set(r.filename, code(r.exercise_id, attemptNo, r.status));
  n++;
}

/* ---------- info.csv ---------- */
const q = (v) => (/[",\n\r;]/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
const csv = [F.COLUMNS.join(','), ...rows.map((r) => F.COLUMNS.map((c) => q(r[c])).join(','))].join('\r\n') + '\r\n';

/* ---------- ZIP-schrijver ---------- */
function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}
function buildZip(entries) {
  const stamp = dosDateTime(new Date(2026, 10, 12, 12, 0, 0));
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = zlib.crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(stamp.time, 10); lh.writeUInt16LE(stamp.date, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    local.push(lh, nameBuf, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(stamp.time, 12); ch.writeUInt16LE(stamp.date, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

const entries = [['info.csv', csv], ...[...files.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))];
await fs.mkdir(outDir, { recursive: true });
const zipPath = path.join(outDir, 'demo-3nw2.zip');
await fs.writeFile(zipPath, buildZip(entries));
const real = rows.filter((r) => r.submission_id).length;
console.log(`demo-3nw2.zip: ${entries.length} bestanden, ${real} inzendingen, ${new Set(rows.map((r) => r.id)).size} accounts -> ${zipPath}`);

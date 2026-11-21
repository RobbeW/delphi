'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
require('../src/util.js');
require('../src/zip.js');
const { zip } = globalThis.DD;

const crcOf = (b) => (zlib.crc32 ? zlib.crc32(b) : zip.crc32(b));

/** items: {name, data, method=8, utf8=true, crc?, nameBytes?} */
function buildZip(items) {
  const parts = [];
  const cds = [];
  let off = 0;
  for (const it of items) {
    const data = Buffer.from(it.data || '');
    const method = it.method === undefined ? 8 : it.method;
    const body = method === 8 ? zlib.deflateRawSync(data) : data;
    const nameBuf = it.nameBytes || Buffer.from(it.name, 'utf8');
    const flags = it.utf8 === false ? 0 : 0x800;
    const crc = it.crc !== undefined ? it.crc : crcOf(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc >>> 0, 14);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    parts.push(lh, nameBuf, body);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8); cd.writeUInt16LE(method, 10); cd.writeUInt32LE(crc >>> 0, 16);
    cd.writeUInt32LE(body.length, 20); cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt32LE(off, 42);
    cds.push(cd, nameBuf);
    off += 30 + nameBuf.length + body.length;
  }
  const cdBuf = Buffer.concat(cds);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(items.length, 8); eocd.writeUInt16LE(items.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(off, 16);
  const all = Buffer.concat([...parts, cdBuf, eocd]);
  return new Uint8Array(all);
}

test('stored and deflated entries, nested folders', async () => {
  const text = 'a,b\n1,2\n'.repeat(50);
  const z = await zip.open(buildZip([
    { name: 'info.csv', data: text, method: 8 },
    { name: 'sub/', data: '', method: 0 },
    { name: 'sub/deep/x.py', data: 'print(1)\n', method: 0 },
    { name: 'sub/deep/y.py', data: 'print(2)\n' }
  ]));
  assert.equal(z.entries.length, 4);
  assert.ok(z.has('sub/deep/x.py'));
  assert.ok(!z.has('nope'));
  assert.equal(z.entries[1].isDirectory, true);
  assert.equal(await z.readText('info.csv'), text);
  assert.equal(await z.readText('sub/deep/x.py'), 'print(1)\n');
  assert.equal(await z.readText('sub/deep/y.py'), 'print(2)\n');
  assert.equal((await z.readBytes('sub/')).length, 0);
  assert.deepEqual(z.warnings, []);
});

test('accepts ArrayBuffer and strips BOM', async () => {
  const u8 = buildZip([{ name: 'a.txt', data: '\ufeffhallo' }]);
  const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.length);
  const z = await zip.open(ab);
  assert.equal(await z.readText('a.txt'), 'hallo');
});

test('UTF-8 names and CP437 fallback', async () => {
  const z = await zip.open(buildZip([
    { name: 'caf\u00e9/\u00e9.py', data: 'x' },
    { name: 'x', nameBytes: Buffer.from([0x63, 0x61, 0x66, 0x82]), utf8: false, data: 'y' }
  ]));
  assert.ok(z.has('caf\u00e9/\u00e9.py'));
  assert.ok(z.has('caf\u00e9'));
  assert.equal(await z.readText('caf\u00e9/\u00e9.py'), 'x');
});

test('unsafe names are marked and unreadable; backslashes normalised', async () => {
  const z = await zip.open(buildZip([
    { name: '../evil.txt', data: 'x' },
    { name: '/abs.txt', data: 'x' },
    { name: 'C:/win.txt', data: 'x' },
    { name: 'a\\..\\b.txt', data: 'x' },
    { name: 'dir\\ok.txt', data: 'fine' }
  ]));
  assert.deepEqual(z.entries.map((e) => e.unsafe), [true, true, true, true, false]);
  assert.ok(z.entries[0].unsafeReason);
  assert.ok(z.has('dir/ok.txt'));
  await assert.rejects(z.readBytes('../evil.txt'), /Onveilig/);
  await assert.rejects(z.readBytes('/abs.txt'), /Onveilig/);
  assert.equal(await z.readText('dir/ok.txt'), 'fine');
});

test('duplicate names give a warning', async () => {
  const z = await zip.open(buildZip([{ name: 'a', data: '1' }, { name: 'a', data: '2' }]));
  assert.equal(z.warnings.length, 1);
});

test('CRC mismatch throws', async () => {
  const z = await zip.open(buildZip([{ name: 'a.txt', data: 'hello', crc: 12345 }]));
  await assert.rejects(z.readBytes('a.txt'), /CRC/);
});

test('ratio bomb rejected', async () => {
  const z = await zip.open(buildZip([{ name: 'zeros.bin', data: Buffer.alloc(5 * 1024 * 1024) }]), { maxRatio: 50 });
  await assert.rejects(z.readBytes('zeros.bin'), /ZIP-bom|compressieverhouding/);
});

test('total uncompressed limit', async () => {
  const z = await zip.open(buildZip([
    { name: 'a', data: 'x'.repeat(600), method: 0 }, { name: 'b', data: 'y'.repeat(600), method: 0 }
  ]), { maxTotalUncompressed: 1000 });
  await z.readBytes('a');
  await assert.rejects(z.readBytes('b'), /te groot/);
});

test('declared size lies: output exceeding declared size aborted', async () => {
  const data = Buffer.alloc(100000, 7);
  const u8 = buildZip([{ name: 'lie.bin', data }]);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
  const cd = dv.getUint32(u8.length - 6, true);
  dv.setUint32(cd + 24, 10, true);
  const z = await zip.open(u8, { maxRatio: 1e9 });
  await assert.rejects(z.readBytes('lie.bin'), /groter dan opgegeven/);
});

test('unsupported method and encryption', async () => {
  const u8 = buildZip([{ name: 'a', data: 'x', method: 0 }, { name: 'b', data: 'x', method: 0 }]);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
  const cd = dv.getUint32(u8.length - 6, true);
  dv.setUint16(cd + 10, 12, true); // entry a: bzip2
  const second = cd + 46 + 1;
  dv.setUint16(second + 8, dv.getUint16(second + 8, true) | 1, true); // entry b: encrypted
  const z = await zip.open(u8);
  await assert.rejects(z.readBytes('a'), /compressiemethode/);
  await assert.rejects(z.readBytes('b'), /versleuteld/);
});

test('5000 entries open quickly without inflating', async () => {
  const items = [];
  for (let i = 0; i < 5000; i++) items.push({ name: `d${i % 50}/f${i}.py`, data: 'print(' + i + ')' });
  const u8 = buildZip(items);
  const t0 = performance.now();
  const z = await zip.open(u8);
  const dt = performance.now() - t0;
  assert.equal(z.entries.length, 5000);
  assert.ok(dt < 500, 'open took ' + dt + ' ms');
  assert.equal(await z.readText('d7/f4057.py'), 'print(4057)');
});

test('maxEntries guard', async () => {
  const items = [];
  for (let i = 0; i < 10; i++) items.push({ name: 'f' + i, data: 'x', method: 0 });
  await assert.rejects(zip.open(buildZip(items), { maxEntries: 5 }), /te veel/);
});

test('not a zip is rejected', async () => {
  await assert.rejects(zip.open(new Uint8Array(1000)), /geen geldig ZIP-archief/);
  await assert.rejects(zip.open(new TextEncoder().encode('hello world, this is plain text')), /geen geldig ZIP-archief/);
  await assert.rejects(zip.open(new Uint8Array(5)), /geen geldig ZIP-archief/);
});

test('ZIP64 EOCD and extra field', async () => {
  const data = Buffer.from('zip64 data');
  const body = zlib.deflateRawSync(data);
  const name = Buffer.from('z.txt');
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crcOf(data), 14);
  lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26);
  const local = Buffer.concat([lh, name, body]);
  const extra = Buffer.alloc(4 + 16);
  extra.writeUInt16LE(1, 0); extra.writeUInt16LE(16, 2);
  extra.writeBigUInt64LE(BigInt(data.length), 4); extra.writeBigUInt64LE(BigInt(body.length), 12);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(0x800, 8); cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(crcOf(data), 16); cd.writeUInt32LE(0xffffffff, 20); cd.writeUInt32LE(0xffffffff, 24);
  cd.writeUInt16LE(name.length, 28); cd.writeUInt16LE(extra.length, 30); cd.writeUInt32LE(0, 42);
  const cdBuf = Buffer.concat([cd, name, extra]);
  const cdOff = local.length;
  const r64 = Buffer.alloc(56);
  r64.writeUInt32LE(0x06064b50, 0); r64.writeBigUInt64LE(44n, 4);
  r64.writeBigUInt64LE(1n, 24); r64.writeBigUInt64LE(1n, 32);
  r64.writeBigUInt64LE(BigInt(cdBuf.length), 40); r64.writeBigUInt64LE(BigInt(cdOff), 48);
  const loc = Buffer.alloc(20);
  loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(cdOff + cdBuf.length), 8); loc.writeUInt32LE(1, 16);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0xffff, 8); eocd.writeUInt16LE(0xffff, 10);
  eocd.writeUInt32LE(0xffffffff, 12); eocd.writeUInt32LE(0xffffffff, 16);
  const all = Buffer.concat([local, cdBuf, r64, loc, eocd]);
  const z = await zip.open(new Uint8Array(all));
  assert.equal(z.entries[0].size, data.length);
  assert.equal(await z.readText('z.txt'), 'zip64 data');
});

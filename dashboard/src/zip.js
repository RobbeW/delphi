/* Effectief leren programmeren - dashboard voor leraren — ZIP-lezer (centrale directory, ZIP64, lazy uitpakken, veiligheidslimieten). */
(function (DD) {
  'use strict';

  const SIG_EOCD = 0x06054b50, SIG_EOCD64 = 0x06064b50, SIG_LOC64 = 0x07064b50;
  const SIG_CD = 0x02014b50, SIG_LOCAL = 0x04034b50;
  const GIB = 1024 * 1024 * 1024;

  const CP437_HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';

  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function fail(msg) { return new Error(msg); }
  const BAD = 'Dit bestand is geen geldig ZIP-archief.';
  const BAD_CD = 'De inhoudsopgave van het ZIP-archief is beschadigd.';

  function decodeCp437(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      s += b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80];
    }
    return s;
  }

  function u64(dv, off) {
    return dv.getUint32(off, true) + dv.getUint32(off + 4, true) * 4294967296;
  }

  function checkName(name) {
    if (name.indexOf('\0') !== -1) return 'De bestandsnaam bevat een ongeldig teken.';
    if (name.charAt(0) === '/') return 'Absoluut pad in het archief.';
    if (/^[A-Za-z]:/.test(name)) return 'Pad met stationsletter in het archief.';
    if (name.split('/').indexOf('..') !== -1) return 'Pad met "..", buiten de archiefmap.';
    return '';
  }

  function findEocd(u8, dv) {
    const min = Math.max(0, u8.length - 65557);
    for (let i = u8.length - 22; i >= min; i--) {
      if (u8[i] === 0x50 && dv.getUint32(i, true) === SIG_EOCD) {
        const commentLen = dv.getUint16(i + 20, true);
        if (i + 22 + commentLen <= u8.length) return i;
      }
    }
    return -1;
  }

  function parseExtra(dv, start, len, e, need) {
    let p = start;
    const end = start + len;
    while (p + 4 <= end) {
      const id = dv.getUint16(p, true), sz = dv.getUint16(p + 2, true);
      const data = p + 4;
      if (id === 0x0001) {
        let q = data;
        const lim = Math.min(data + sz, end);
        if (need.usize && q + 8 <= lim) { e.size = u64(dv, q); q += 8; }
        if (need.csize && q + 8 <= lim) { e.compressedSize = u64(dv, q); q += 8; }
        if (need.offset && q + 8 <= lim) { e.localOffset = u64(dv, q); q += 8; }
      }
      p = data + sz;
    }
  }

  async function open(input, opts) {
    opts = opts || {};
    const maxEntries = opts.maxEntries == null ? 200000 : opts.maxEntries;
    const maxTotal = opts.maxTotalUncompressed == null ? 2 * GIB : opts.maxTotalUncompressed;
    const maxRatio = opts.maxRatio == null ? 200 : opts.maxRatio;

    let u8;
    if (input instanceof Uint8Array) u8 = input;
    else if (input instanceof ArrayBuffer) u8 = new Uint8Array(input);
    else if (input && input.buffer instanceof ArrayBuffer && typeof input.byteLength === 'number') {
      u8 = new Uint8Array(input.buffer, input.byteOffset || 0, input.byteLength);
    } else throw fail(BAD);
    if (u8.length < 22) throw fail(BAD);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const warnings = [];

    const eocd = findEocd(u8, dv);
    if (eocd < 0) throw fail(BAD);
    let total = dv.getUint16(eocd + 10, true);
    let cdSize = dv.getUint32(eocd + 12, true);
    let cdOffset = dv.getUint32(eocd + 16, true);

    if (eocd >= 20 && dv.getUint32(eocd - 20, true) === SIG_LOC64) {
      const rec = u64(dv, eocd - 20 + 8);
      if (rec + 56 > u8.length || dv.getUint32(rec, true) !== SIG_EOCD64) {
        throw fail('Het ZIP64-archief is beschadigd.');
      }
      total = u64(dv, rec + 32);
      cdSize = u64(dv, rec + 40);
      cdOffset = u64(dv, rec + 48);
    } else if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw fail('Het ZIP64-archief is beschadigd.');
    }

    if (total > maxEntries) {
      throw fail('Het archief bevat te veel bestanden (' + total + '; maximaal ' + maxEntries + ').');
    }
    if (cdOffset + cdSize > u8.length) throw fail(BAD);

    const entries = [];
    const byName = new Map();
    const dec = new TextDecoder('utf-8', { fatal: false });
    let p = cdOffset;
    const cdEnd = cdOffset + cdSize;
    for (let i = 0; i < total; i++) {
      if (p + 46 > cdEnd || dv.getUint32(p, true) !== SIG_CD) throw fail(BAD_CD);
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const crc = dv.getUint32(p + 16, true);
      const csize = dv.getUint32(p + 20, true);
      const usize = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const lofs = dv.getUint32(p + 42, true);
      if (p + 46 + nameLen + extraLen + commentLen > cdEnd) throw fail(BAD_CD);
      const nameBytes = u8.subarray(p + 46, p + 46 + nameLen);
      const raw = (flags & 0x800) ? dec.decode(nameBytes) : decodeCp437(nameBytes);
      const name = raw.replace(/\\/g, '/');
      const e = {
        name, size: usize, compressedSize: csize, method,
        isDirectory: name.charAt(name.length - 1) === '/',
        unsafe: false, unsafeReason: '',
        flags, crc, localOffset: lofs
      };
      if (usize === 0xffffffff || csize === 0xffffffff || lofs === 0xffffffff) {
        parseExtra(dv, p + 46 + nameLen, extraLen, e, {
          usize: usize === 0xffffffff, csize: csize === 0xffffffff, offset: lofs === 0xffffffff
        });
      }
      const reason = checkName(name);
      if (reason) { e.unsafe = true; e.unsafeReason = reason; }
      if (byName.has(name)) warnings.push('Dubbele bestandsnaam in het archief: ' + name);
      else byName.set(name, e);
      entries.push(e);
      p += 46 + nameLen + extraLen + commentLen;
    }

    let totalRead = 0;

    async function inflate(data, e) {
      const limit = e.size * 1.1 + 1024;
      const ds = new DecompressionStream('deflate-raw');
      const src = new ReadableStream({ start(c) { c.enqueue(data); c.close(); } });
      const reader = src.pipeThrough(ds).getReader();
      const chunks = [];
      let n = 0;
      try {
        for (;;) {
          let r;
          try { r = await reader.read(); } catch (err) {
            throw fail('Het bestand "' + e.name + '" kon niet worden uitgepakt (beschadigde gegevens).');
          }
          if (r.done) break;
          n += r.value.length;
          if (n > limit) throw fail('Het bestand "' + e.name + '" is groter dan opgegeven; mogelijk een ZIP-bom.');
          if (totalRead + n > maxTotal) throw fail('Het archief is na uitpakken te groot (limiet overschreden).');
          if (e.compressedSize > 1024 && n / e.compressedSize > maxRatio) {
            throw fail('Het bestand "' + e.name + '" heeft een verdachte compressieverhouding; mogelijk een ZIP-bom.');
          }
          chunks.push(r.value);
        }
      } catch (err) {
        try { await reader.cancel(); } catch (_) { /* ignore */ }
        throw err;
      }
      const out = new Uint8Array(n);
      let o = 0;
      for (const c of chunks) { out.set(c, o); o += c.length; }
      return out;
    }

    async function readBytes(name) {
      const e = byName.get(name);
      if (!e) throw fail('Bestand niet gevonden in het archief: ' + name);
      if (e.unsafe) throw fail('Onveilige bestandsnaam geweigerd: ' + name + ' (' + e.unsafeReason + ')');
      if (e.isDirectory) return new Uint8Array(0);
      if (e.flags & 1) throw fail('Het bestand "' + name + '" is versleuteld en kan niet worden gelezen.');
      if (e.method !== 0 && e.method !== 8) {
        throw fail('Het bestand "' + name + '" gebruikt een niet-ondersteunde compressiemethode (' + e.method + ').');
      }
      const lo = e.localOffset;
      if (lo + 30 > u8.length || dv.getUint32(lo, true) !== SIG_LOCAL) {
        throw fail('De lokale header van "' + name + '" is beschadigd.');
      }
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      const end = start + e.compressedSize;
      if (end > u8.length) throw fail('Het ZIP-archief is afgekapt of beschadigd.');
      const data = u8.subarray(start, end);
      let out;
      if (e.method === 0) {
        if (totalRead + data.length > maxTotal) throw fail('Het archief is na uitpakken te groot (limiet overschreden).');
        out = data.slice();
      } else {
        out = await inflate(data, e);
      }
      if (out.length !== e.size) {
        throw fail('De grootte van "' + name + '" komt niet overeen met het archief (beschadigd bestand).');
      }
      if (crc32(out) !== e.crc) {
        throw fail('Controlesom (CRC) komt niet overeen voor "' + name + '"; het bestand is beschadigd.');
      }
      totalRead += out.length;
      return out;
    }

    async function readText(name) {
      const bytes = await readBytes(name);
      let s = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
      return s;
    }

    return {
      entries: entries.map((e) => ({
        name: e.name, size: e.size, compressedSize: e.compressedSize, method: e.method,
        isDirectory: e.isDirectory, unsafe: e.unsafe, unsafeReason: e.unsafeReason
      })),
      has: (name) => byName.has(name),
      readBytes, readText, warnings
    };
  }

  DD.zip = { open, crc32 };
})(globalThis.DD = globalThis.DD || {});

/* Effectief leren programmeren - dashboard voor leraren — minimale XLSX-lezer.
   Een .xlsx is een ZIP met XML; we lezen gedeelde tekst, inline tekst, getallen en Excel-datums.
   Werkt zonder DOMParser (ook in Node-tests). Geen formules, opmaak of meerdere werkmappen nodig. */
(function (DD) {
  'use strict';

  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  function decode(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENT[e] != null ? ENT[e] : m;
    });
  }
  /** Alle <t>-tekst binnen een fragment (rich text bestaat uit meerdere runs). */
  const textOf = (xml) => decode([...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));

  function colIndex(ref) {
    const letters = /^[A-Z]+/.exec(ref)[0];
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  /** Excel-serienummer → 'YYYY-MM-DD' (+ 'HH:MM' als er een tijdsdeel is). */
  function serialToDate(serial) {
    const ms = Math.round((Number(serial) - 25569) * 86400000);
    const d = new Date(ms);
    const pad = (x) => String(x).padStart(2, '0');
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    return { date, time: time === '00:00' ? '' : time };
  }

  async function sheetPaths(archive) {
    const wb = await archive.readText('xl/workbook.xml');
    const rels = archive.has('xl/_rels/workbook.xml.rels') ? await archive.readText('xl/_rels/workbook.xml.rels') : '';
    const target = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = (/\bId="([^"]+)"/.exec(m[0]) || [])[1];
      const t = (/\bTarget="([^"]+)"/.exec(m[0]) || [])[1];
      if (id && t) target[id] = t.replace(/^\/?(xl\/)?/, 'xl/');
    }
    const out = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const name = decode((/\bname="([^"]*)"/.exec(m[0]) || [])[1] || 'Blad');
      const rid = (/\br:id="([^"]+)"/.exec(m[0]) || [])[1];
      out.push({ name, path: target[rid] || `xl/worksheets/sheet${out.length + 1}.xml` });
    }
    return out;
  }

  /**
   * Leest een werkmap. Geeft { sheets: [{ name, rows: [[waarde, …], …] }] }.
   * Waarden zijn tekst; datumcellen (stijl met datumformaat) worden 'YYYY-MM-DD' of 'YYYY-MM-DD HH:MM'.
   */
  async function read(archive) {
    if (!archive.has('xl/workbook.xml')) throw new Error('Dit is geen Excel-werkmap (.xlsx).');
    const shared = archive.has('xl/sharedStrings.xml')
      ? [...(await archive.readText('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : [];
    const dateStyles = new Set();
    if (archive.has('xl/styles.xml')) {
      const styles = await archive.readText('xl/styles.xml');
      const customDate = new Set();
      for (const m of styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) {
        if (/[dmy]/i.test(decode(m[2]).replace(/\[[^\]]*\]|"[^"]*"/g, ''))) customDate.add(Number(m[1]));
      }
      const xfs = (/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles) || [])[1] || '';
      [...xfs.matchAll(/<xf\b[^>]*>/g)].forEach((m, i) => {
        const id = Number((/numFmtId="(\d+)"/.exec(m[0]) || [])[1] || 0);
        if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || customDate.has(id)) dateStyles.add(i);
      });
    }
    const sheets = [];
    for (const { name, path } of await sheetPaths(archive)) {
      if (!archive.has(path)) continue;
      const xml = await archive.readText(path);
      const rows = [];
      for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const row = [];
        for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = c[1];
          const ref = (/\br="([A-Z]+)\d+"/.exec(attrs) || [])[1];
          const idx = ref ? colIndex(ref) : row.length;
          const t = (/\bt="(\w+)"/.exec(attrs) || [])[1];
          const s = Number((/\bs="(\d+)"/.exec(attrs) || [])[1] || -1);
          const inner = c[2] || '';
          const v = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
          let val = '';
          if (t === 's') val = shared[Number(v)] || '';
          else if (t === 'inlineStr') val = textOf(inner);
          else if (t === 'str' || t === 'e') val = decode(v || '');
          else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
          else if (v != null && dateStyles.has(s) && Number.isFinite(Number(v))) {
            const d = serialToDate(v);
            val = d.time ? `${d.date} ${d.time}` : d.date;
          } else val = v == null ? '' : decode(v);
          row[idx] = val;
        }
        for (let i = 0; i < row.length; i++) if (row[i] == null) row[i] = '';
        rows.push(row);
      }
      sheets.push({ name, rows });
    }
    return { sheets };
  }

  DD.xlsx = { read, serialToDate, decode };
})(globalThis.DD = globalThis.DD || {});

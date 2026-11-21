/* Effectief leren programmeren - dashboard voor leraren — RFC 4180 CSV-parser (BOM, CRLF/LF/CR, quoted velden, scheidingsteken-detectie). */
(function (DD) {
  'use strict';

  const DELIMITERS = [',', ';', '\t'];
  const QUOTE = 34;
  const LF = 10;
  const CR = 13;
  const BOM = 0xfeff;

  /** Kiest het scheidingsteken met de meeste voorkomens buiten aanhalingstekens in de eerste regel. */
  function detectDelimiter(text) {
    const counts = [0, 0, 0];
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === QUOTE) {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (c === LF || c === CR) break;
        if (c === 44) counts[0]++;
        else if (c === 59) counts[1]++;
        else if (c === 9) counts[2]++;
      }
    }
    let best = 0;
    for (let k = 1; k < DELIMITERS.length; k++) if (counts[k] > counts[best]) best = k;
    return counts[best] > 0 ? DELIMITERS[best] : ',';
  }

  /**
   * State-machine scanner. Returns records [{fields, line}] (line = 1-based physical start line)
   * and errors [{line, message}]. Empty lines are skipped. Works on slice indices, no per-char concatenation.
   */
  function scan(text, delimiter) {
    const n = text.length;
    const cD = delimiter.charCodeAt(0);
    const records = [];
    const errors = [];
    let fields = [];
    let recLine = 1;
    let line = 1;
    let pos = 0;          // start index of the current segment
    let parts = null;     // segments of a field that contains quoted text
    let quoted = false;   // inside a quoted section
    let atStart = true;   // at the very beginning of a field
    let quoteLine = 0;
    let stray = false;    // already reported text after a closing quote in this field

    const endField = (end) => {
      if (parts) {
        parts.push(text.slice(pos, end));
        fields.push(parts.join(''));
        parts = null;
      } else {
        fields.push(text.slice(pos, end));
      }
      stray = false;
    };

    const endRecord = (end) => {
      endField(end);
      if (!(fields.length === 1 && fields[0] === '')) records.push({ fields, line: recLine });
      fields = [];
    };

    let i = 0;
    while (i < n) {
      const c = text.charCodeAt(i);

      if (quoted) {
        if (c === QUOTE) {
          if (text.charCodeAt(i + 1) === QUOTE) {
            // "" → literal quote; keep the first quote of the pair.
            parts.push(text.slice(pos, i + 1));
            i += 2;
            pos = i;
            continue;
          }
          parts.push(text.slice(pos, i));
          quoted = false;
          i++;
          pos = i;
          atStart = false;
          continue;
        }
        if (c === LF) line++;
        else if (c === CR && text.charCodeAt(i + 1) !== LF) line++;
        i++;
        continue;
      }

      if (c === cD) {
        endField(i);
        i++;
        pos = i;
        atStart = true;
        continue;
      }

      if (c === LF || c === CR) {
        endRecord(i);
        i += c === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
        line++;
        recLine = line;
        pos = i;
        atStart = true;
        continue;
      }

      if (atStart && c === QUOTE) {
        quoted = true;
        quoteLine = line;
        parts = [];
        i++;
        pos = i;
        atStart = false;
        continue;
      }

      if (parts !== null && !stray) {
        errors.push({ line, message: `Regel ${line}: tekst na een afsluitend aanhalingsteken wordt letterlijk overgenomen.` });
        stray = true;
      }
      atStart = false;
      i++;
    }

    if (quoted) {
      parts.push(text.slice(pos, n));
      pos = n;
      quoted = false;
      errors.push({
        line: quoteLine,
        message: `Niet-afgesloten aanhalingsteken: het bestand eindigt binnen een tekstveld dat op regel ${quoteLine} begint.`
      });
    }
    if (fields.length || !atStart || parts !== null) endRecord(n);

    return { records, errors };
  }

  /**
   * Parseert CSV-tekst.
   * @param {string} text
   * @param {{delimiter?: string}} [opts]
   * @returns {{header: string[], rows: Object<string,string>[], delimiter: string, errors: {line:number, message:string}[]}}
   */
  function parse(text, opts = {}) {
    let src = text == null ? '' : String(text);
    if (src.charCodeAt(0) === BOM) src = src.slice(1);

    const delimiter = typeof opts.delimiter === 'string' && opts.delimiter.length
      ? opts.delimiter.charAt(0)
      : detectDelimiter(src);

    const { records, errors } = scan(src, delimiter);
    if (!records.length) return { header: [], rows: [], delimiter, errors };

    const header = records[0].fields.map((s) => s.trim());
    const seen = new Set();
    for (const name of header) {
      if (seen.has(name)) errors.push({ line: records[0].line, message: `Dubbele kolomnaam "${name}" in de kopregel.` });
      seen.add(name);
    }

    const width = header.length;
    const rows = new Array(records.length - 1);
    for (let r = 1; r < records.length; r++) {
      const { fields, line } = records[r];
      const row = {};
      for (let j = 0; j < width; j++) row[header[j]] = j < fields.length ? fields[j] : '';
      if (fields.length > width) {
        const extra = fields.length - width;
        errors.push({
          line,
          message: `Regel ${line} heeft ${extra} extra ${extra === 1 ? 'cel' : 'cellen'} ten opzichte van de kopregel; de extra cellen worden genegeerd.`
        });
      }
      rows[r - 1] = row;
    }

    return { header, rows, delimiter, errors };
  }

  DD.csv = { parse };
})(globalThis.DD = globalThis.DD || {});

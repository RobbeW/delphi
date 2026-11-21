/* Effectief leren programmeren - dashboard voor leraren — minimale offline PDF 1.4 schrijver (Helvetica, WinAnsi). */
(function (DD) {
  'use strict';

  const PT_PER_MM = 72 / 25.4;
  const PAGE_W = 210;
  const PAGE_H = 297;

  /* ---------- AFM-breedtes, codes 32..255 in WinAnsi-volgorde ---------- */
  function build(spec) {
    // spec: array van [startCode, [widths...]]
    const t = new Array(256).fill(0);
    for (const [start, ws] of spec) ws.forEach((w, i) => { t[start + i] = w; });
    return t;
  }
  const rep = (w, n) => new Array(n).fill(w);

  const HELV = build([
    [32, [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278]], // 32-47
    [48, [...rep(556, 10), 278, 278, 584, 584, 584, 556]], // 48-63
    [64, [1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778]], // @ A-O
    [80, [667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556]], // P-Z [ \ ] ^ _
    [96, [333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556]], // ` a-o
    [112, [556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350]], // p-z { | } ~ (127)
    [128, [556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350]], // 128-143
    [144, [350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667]], // 144-159
    [160, [278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333]], // 160-175
    [176, [400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611]], // 176-191
    [192, [...rep(667, 6), 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278]], // 192-207
    [208, [722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611]], // 208-223
    [224, [...rep(556, 6), 889, 500, 556, 556, 556, 556, 278, 278, 278, 278]], // 224-239
    [240, [556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500]] // 240-255
  ]);

  const BOLD = build([
    [32, [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278]],
    [48, [...rep(556, 10), 333, 333, 584, 584, 584, 611]],
    [64, [975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778]],
    [80, [667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556]],
    [96, [333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611]],
    [112, [611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350]],
    [128, [556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350]],
    [144, [350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667]],
    [160, [278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333]],
    [176, [400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611]],
    [192, [...rep(722, 6), 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278]],
    [208, [722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611]],
    [224, [...rep(556, 6), 889, 556, 556, 556, 556, 556, 278, 278, 278, 278]],
    [240, [611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556]]
  ]);

  /* ---------- JS-string -> WinAnsi ---------- */
  const WIN_EXTRA = {
    0x20AC: 128, 0x201A: 130, 0x0192: 131, 0x201E: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135,
    0x02C6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017D: 142,
    0x2018: 145, 0x2019: 146, 0x201C: 147, 0x201D: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151,
    0x02DC: 152, 0x2122: 153, 0x0161: 154, 0x203A: 155, 0x0153: 156, 0x017E: 158, 0x0178: 159
  };
  const QUESTION = 63;

  /** JS string -> array of WinAnsi byte codes (onbekend -> '?'). */
  function encodeWinAnsi(str) {
    const out = [];
    for (const ch of String(str == null ? '' : str)) {
      const cp = ch.codePointAt(0);
      if (cp === 9 || cp === 10 || cp === 13 || cp === 0xA0) out.push(cp === 0xA0 ? 160 : 32);
      else if (cp < 32 || cp === 127) out.push(32);
      else if (cp < 128) out.push(cp);
      else if (cp >= 160 && cp <= 255) out.push(cp);
      else if (WIN_EXTRA[cp] != null) out.push(WIN_EXTRA[cp]);
      else out.push(QUESTION);
    }
    return out;
  }

  /** Byte codes -> PDF letterlijke string (als latin1-tekens, met ( ) \ ontsnapt). */
  function pdfString(codes) {
    let s = '(';
    for (const c of codes) {
      if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
      else s += String.fromCharCode(c);
    }
    return s + ')';
  }

  function widthUnits(codes, bold) {
    const t = bold ? BOLD : HELV;
    let w = 0;
    for (const c of codes) w += t[c] || 0;
    return w;
  }
  const unitsToMm = (units, size) => (units / 1000) * size / PT_PER_MM;

  /* ---------- Hulpfuncties ---------- */
  function num(n) {
    const v = Math.round(n * 1000) / 1000;
    return Object.is(v, -0) ? '0' : String(v);
  }
  const pt = (mm) => mm * PT_PER_MM;
  function colorOps(hex, stroke) {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || ''));
    let h = m ? m[1] : '000000';
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    return `${num(r)} ${num(g)} ${num(b)} ${stroke ? 'RG' : 'rg'}`;
  }

  /* ---------- Pagina ---------- */
  class Page {
    constructor() {
      this.ops = [];
      this.width = PAGE_W;
      this.height = PAGE_H;
    }

    measure(str, size = 9, bold = false) {
      return unitsToMm(widthUnits(encodeWinAnsi(str), bold), size);
    }

    /** Afbreken op spaties binnen maxWidthMm; \n = harde regelbreuk; te lange woorden worden gebroken. */
    wrap(str, size = 9, bold = false, maxWidthMm = 100) {
      const lines = [];
      const w = (s) => this.measure(s, size, bold);
      for (const para of String(str == null ? '' : str).split(/\r?\n/)) {
        const words = para.split(/[ \t]+/).filter((x) => x.length);
        if (!words.length) { lines.push(''); continue; }
        let cur = '';
        for (let word of words) {
          while (w(word) > maxWidthMm && word.length > 1) {
            // breek een te lang woord
            if (cur) { lines.push(cur); cur = ''; }
            let k = 1;
            while (k < word.length && w(word.slice(0, k + 1)) <= maxWidthMm) k++;
            lines.push(word.slice(0, k));
            word = word.slice(k);
          }
          const cand = cur ? cur + ' ' + word : word;
          if (!cur || w(cand) <= maxWidthMm) cur = cand;
          else { lines.push(cur); cur = word; }
        }
        lines.push(cur);
      }
      return lines;
    }

    /** Kort in tot maxW (mm) met '…' (WinAnsi 0x85). */
    fit(str, size = 9, bold = false, maxW = 100) {
      const s = String(str == null ? '' : str);
      if (this.measure(s, size, bold) <= maxW) return s;
      const chars = Array.from(s);
      while (chars.length) {
        chars.pop();
        const cand = chars.join('').replace(/\s+$/, '') + '…';
        if (this.measure(cand, size, bold) <= maxW) return cand;
      }
      return '';
    }

    text(x, y, str, opts = {}) {
      const size = opts.size || 9;
      const bold = !!opts.bold;
      let s = String(str == null ? '' : str);
      if (opts.maxWidth != null) s = this.fit(s, size, bold, opts.maxWidth);
      const codes = encodeWinAnsi(s);
      if (!codes.length) return this;
      const width = unitsToMm(widthUnits(codes, bold), size);
      let px = x;
      if (opts.align === 'center') px = x - width / 2;
      else if (opts.align === 'right') px = x - width;
      this.ops.push(
        `BT ${colorOps(opts.color || '#000000', false)} /${bold ? 'F2' : 'F1'} ${num(size)} Tf ` +
        `${num(pt(px))} ${num(pt(PAGE_H - y))} Td ${pdfString(codes)} Tj ET`
      );
      return this;
    }

    /** Meerdere regels onder elkaar; leading in mm (standaard 1.25 × size in mm). */
    textLines(x, y, lines, opts = {}) {
      const size = opts.size || 9;
      const leading = opts.leading != null ? opts.leading : (size * 1.25) / PT_PER_MM;
      (lines || []).forEach((l, i) => this.text(x, y + i * leading, l, opts));
      return this;
    }

    _paint(fill, stroke, lineWidth) {
      if (fill && stroke) return 'B';
      if (fill) return 'f';
      return 'S';
    }

    _style(opts, defaultStroke) {
      const fill = opts.fill || null;
      const stroke = opts.stroke || (!fill && defaultStroke ? '#000000' : null);
      const pre = [];
      if (fill) pre.push(colorOps(fill, false));
      if (stroke) {
        pre.push(colorOps(stroke, true));
        pre.push(`${num(pt(opts.lineWidth != null ? opts.lineWidth : 0.25))} w`);
      }
      return { fill, stroke, pre: pre.join(' ') };
    }

    rect(x, y, w, h, opts = {}) {
      const st = this._style(opts, true);
      const op = this._paint(st.fill, st.stroke);
      const X = pt(x), Y = pt(PAGE_H - y - h), W = pt(w), H = pt(h);
      const r = Math.min(pt(opts.radius || 0), W / 2, H / 2);
      let path;
      if (r > 0) {
        const k = r * 0.5523;
        const x2 = X + W, y2 = Y + H;
        path = [
          `${num(X + r)} ${num(Y)} m`,
          `${num(x2 - r)} ${num(Y)} l`,
          `${num(x2 - r + k)} ${num(Y)} ${num(x2)} ${num(Y + r - k)} ${num(x2)} ${num(Y + r)} c`,
          `${num(x2)} ${num(y2 - r)} l`,
          `${num(x2)} ${num(y2 - r + k)} ${num(x2 - r + k)} ${num(y2)} ${num(x2 - r)} ${num(y2)} c`,
          `${num(X + r)} ${num(y2)} l`,
          `${num(X + r - k)} ${num(y2)} ${num(X)} ${num(y2 - r + k)} ${num(X)} ${num(y2 - r)} c`,
          `${num(X)} ${num(Y + r)} l`,
          `${num(X)} ${num(Y + r - k)} ${num(X + r - k)} ${num(Y)} ${num(X + r)} ${num(Y)} c h`
        ].join(' ');
      } else {
        path = `${num(X)} ${num(Y)} ${num(W)} ${num(H)} re`;
      }
      this.ops.push(`q ${st.pre} ${path} ${op} Q`);
      return this;
    }

    line(x1, y1, x2, y2, opts = {}) {
      const stroke = opts.stroke || '#000000';
      const parts = [colorOps(stroke, true), `${num(pt(opts.lineWidth != null ? opts.lineWidth : 0.25))} w`];
      if (Array.isArray(opts.dash) && opts.dash.length) {
        parts.push(`[${opts.dash.map((d) => num(pt(d))).join(' ')}] 0 d`);
      }
      parts.push(`${num(pt(x1))} ${num(pt(PAGE_H - y1))} m ${num(pt(x2))} ${num(pt(PAGE_H - y2))} l S`);
      this.ops.push(`q ${parts.join(' ')} Q`);
      return this;
    }

    circle(cx, cy, r, opts = {}) {
      const st = this._style(opts, true);
      const op = this._paint(st.fill, st.stroke);
      const X = pt(cx), Y = pt(PAGE_H - cy), R = pt(r), k = R * 0.5522847498;
      const path = [
        `${num(X + R)} ${num(Y)} m`,
        `${num(X + R)} ${num(Y + k)} ${num(X + k)} ${num(Y + R)} ${num(X)} ${num(Y + R)} c`,
        `${num(X - k)} ${num(Y + R)} ${num(X - R)} ${num(Y + k)} ${num(X - R)} ${num(Y)} c`,
        `${num(X - R)} ${num(Y - k)} ${num(X - k)} ${num(Y - R)} ${num(X)} ${num(Y - R)} c`,
        `${num(X + k)} ${num(Y - R)} ${num(X + R)} ${num(Y - k)} ${num(X + R)} ${num(Y)} c h`
      ].join(' ');
      this.ops.push(`q ${st.pre} ${path} ${op} Q`);
      return this;
    }
  }

  /* ---------- Document ---------- */
  function pdfDate(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
      `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  }

  class Document {
    constructor(opts = {}) {
      this.title = opts.title == null ? '' : String(opts.title);
      this.pages = [];
    }

    get pageCount() { return this.pages.length; }

    addPage() {
      const p = new Page();
      this.pages.push(p);
      return p;
    }

    toBytes() {
      if (!this.pages.length) this.addPage();
      // Objecten: 1 Catalog, 2 Pages, 3 F1, 4 F2, 5 Info, dan per pagina (Page, Content)
      const n = this.pages.length;
      const pageObjNum = (i) => 6 + i * 2;
      const kids = this.pages.map((_, i) => `${pageObjNum(i)} 0 R`).join(' ');
      const objs = [];
      objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
      objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`;
      objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
      objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
      objs[5] = `<< /Title ${pdfString(encodeWinAnsi(this.title))} /Producer ${pdfString(encodeWinAnsi('Effectief leren programmeren - dashboard voor leraren'))} ` +
        `/CreationDate (${pdfDate(new Date())}) >>`;
      this.pages.forEach((pg, i) => {
        const pn = pageObjNum(i);
        const content = pg.ops.join('\n') + '\n';
        objs[pn] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pt(PAGE_W))} ${num(pt(PAGE_H))}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /ProcSet [/PDF /Text] >> /Contents ${pn + 1} 0 R >>`;
        objs[pn + 1] = `<< /Length ${content.length} >>\nstream\n${content}endstream`;
      });

      let out = '%PDF-1.4\n%âãÏÓ\n';
      const offsets = [];
      for (let i = 1; i < objs.length; i++) {
        offsets[i] = out.length;
        out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
      }
      const xref = out.length;
      const total = objs.length;
      out += `xref\n0 ${total}\n0000000000 65535 f \n`;
      for (let i = 1; i < total; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
      out += `trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF`;

      const bytes = new Uint8Array(out.length);
      for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
      return bytes;
    }
  }

  DD.pdf = { Document, Page, encodeWinAnsi, widths: { Helvetica: HELV, 'Helvetica-Bold': BOLD } };
})(globalThis.DD = globalThis.DD || {});

/* Effectief leren programmeren - dashboard voor leraren — gedeelde hulpfuncties (tijdzone, opmaak, veilige DOM). */
(function (DD) {
  'use strict';

  const TZ = 'Europe/Brussels';
  const DAY_MS = 86400000;
  const CONTEXTS = ['inside', 'outside', 'unknown'];
  const STATUSES = ['accepted', 'incorrect_result', 'syntax_or_compilation_error', 'runtime_error', 'unknown_status'];

  const partsFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
  });
  const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

  const pad = (n, w = 2) => String(n).padStart(w, '0');

  function localParts(ms) {
    const o = {};
    for (const p of partsFormatter.formatToParts(new Date(ms))) o[p.type] = p.value;
    const hour = Number(o.hour) % 24;
    return {
      date: `${o.year}-${o.month}-${o.day}`,
      time: `${pad(hour)}:${o.minute}:${o.second}`,
      weekday: WD[o.weekday],
      hour, minute: Number(o.minute), second: Number(o.second)
    };
  }
  const localDate = (ms) => localParts(ms).date;

  function splitDate(date) {
    const [y, m, d] = String(date).split('-').map(Number);
    return { y, m, d };
  }
  function utcOfDate(date) {
    const { y, m, d } = splitDate(date);
    return Date.UTC(y, m - 1, d);
  }
  function dateOfUtc(ms) {
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }

  /** Offset (ms) of Brussels relative to UTC at instant `ms`. */
  function offsetAt(ms) {
    const p = localParts(ms);
    const asUtc = Date.UTC(...p.date.split('-').map((v, i) => (i === 1 ? Number(v) - 1 : Number(v))), p.hour, p.minute, p.second);
    return asUtc - Math.floor(ms / 1000) * 1000;
  }

  /** Brussels wall-clock date + time → epoch ms. Non-existent DST times resolve to the later offset. */
  function localToEpoch(date, time = '00:00') {
    const { y, m, d } = splitDate(date);
    const [hh, mm, ss] = String(time || '00:00').split(':').map(Number);
    const wall = Date.UTC(y, m - 1, d, hh || 0, mm || 0, ss || 0);
    let guess = wall - offsetAt(wall);
    const second = wall - offsetAt(guess);
    if (second !== guess) {
      // Re-check; choose the candidate that maps back to the wall clock, else the later one.
      const back = (c) => c + offsetAt(c) === wall;
      guess = back(second) ? second : back(guess) ? guess : Math.max(guess, second);
    }
    return guess;
  }

  const startOfDay = (date) => localToEpoch(date, '00:00');
  const addDays = (date, n) => dateOfUtc(utcOfDate(date) + n * DAY_MS);
  const daysBetween = (a, b) => Math.round((utcOfDate(b) - utcOfDate(a)) / DAY_MS);
  function dateRange(a, b) {
    const out = [];
    if (!a || !b) return out;
    for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
    return out;
  }
  function isoWeekday(date) {
    const wd = new Date(utcOfDate(date)).getUTCDay();
    return wd === 0 ? 7 : wd;
  }
  function isoWeek(date) {
    const thursday = addDays(date, 4 - isoWeekday(date));
    const year = Number(thursday.slice(0, 4));
    const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1;
    return `${year}-W${pad(week)}`;
  }
  const todayDate = () => localDate(Date.now());

  const TS_RE = /^\s*(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}:?\d{2})?\s*$/i;
  function parseTimestamp(str) {
    if (str == null) return null;
    const m = TS_RE.exec(String(str));
    if (!m) return null;
    const [, y, mo, d, hh, mi, ss = '0', frac = '0', off] = m;
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +hh > 23 || +mi > 59 || +ss > 59) return null;
    const msFrac = Math.round(Number('0.' + frac) * 1000);
    if (off) {
      let offMin = 0;
      if (off.toUpperCase() !== 'Z') {
        const sign = off[0] === '-' ? -1 : 1;
        const digits = off.slice(1).replace(':', '');
        offMin = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
      }
      const ms = Date.UTC(+y, +mo - 1, +d, +hh, +mi, +ss, msFrac) - offMin * 60000;
      return { ms, hasOffset: true };
    }
    return { ms: localToEpoch(`${y}-${mo}-${d}`, `${hh}:${mi}:${ss}`) + msFrac, hasOffset: false };
  }

  /* ---------- Opmaak (nl-BE) ---------- */
  const WD_SHORT = ['', 'ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  const WD_LONG = ['', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
  const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function fmtDate(date) {
    if (!date) return '—';
    const { y, m, d } = splitDate(date);
    return `${WD_SHORT[isoWeekday(date)]} ${d} ${MONTHS[m - 1]} ${y}`;
  }
  function fmtDateShort(date) {
    if (!date) return '—';
    const { m, d } = splitDate(date);
    return `${d}/${m}`;
  }
  const fmtTime = (ms) => (ms == null ? '—' : localParts(ms).time.slice(0, 5));
  const fmtDateTime = (ms) => (ms == null ? '—' : `${fmtDate(localDate(ms))} ${fmtTime(ms)}`);
  const fmtMinutes = (sec) => (sec == null ? '—' : `${Math.round(sec / 60)} min`);
  function fmtSeconds(sec) {
    if (sec == null) return '—';
    const s = Math.round(sec);
    return `${Math.floor(s / 60)} min ${pad(s % 60)} s`;
  }
  const nf = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 0 });
  function fmtFraction(num, den) {
    if (!den) return `${num || 0} van ${den || 0}`;
    return `${num} van ${den} (${nf.format((100 * num) / den)} %)`;
  }
  const weekdayName = (n) => WD_LONG[n] || '';
  const STATUS_NL = {
    accepted: 'Correct', incorrect_result: 'Fout resultaat',
    syntax_or_compilation_error: 'Compilatie- of syntaxfout', runtime_error: 'Uitvoeringsfout',
    unknown_status: 'Onbekende status'
  };
  const CONTEXT_NL = {
    inside: 'Tijdens geplande lessen', outside: 'Buiten geplande lesmomenten', unknown: 'Lescontext onbekend'
  };
  const statusLabel = (s) => STATUS_NL[s] || s;
  const contextLabel = (c) => CONTEXT_NL[c] || c;

  /* ---------- Veilige DOM ---------- */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function h(tag, attrs, ...children) {
    const isSvg = tag.startsWith('svg:');
    const el = isSvg ? document.createElementNS(SVG_NS, tag.slice(4)) : document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'class') el.setAttribute('class', v);
        else if (k === 'value' && 'value' in el) el.value = v;
        else if (k === 'checked' || k === 'selected' || k === 'disabled') el[k] = !!v;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    appendChildren(el, children);
    return el;
  }
  function appendChildren(el, children) {
    for (const c of children) {
      if (c == null || c === false) continue;
      if (Array.isArray(c)) appendChildren(el, c);
      else if (typeof c === 'string' || typeof c === 'number') el.appendChild(document.createTextNode(String(c)));
      else el.appendChild(c);
    }
  }
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  /* ---------- Overig ---------- */
  const sum = (a) => a.reduce((t, v) => t + (Number(v) || 0), 0);
  function median(a) {
    const v = a.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((x, y) => x - y);
    if (!v.length) return null;
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  }
  const uniq = (a) => Array.from(new Set(a));
  const sortedDates = (a) => uniq(a).sort();
  function hashString(s) {
    let x = 0x811c9dc5;
    const str = String(s);
    for (let i = 0; i < str.length; i++) {
      x ^= str.charCodeAt(i);
      x = Math.imul(x, 0x01000193) >>> 0;
    }
    return x.toString(16).padStart(8, '0');
  }
  function sanitizeFilenamePart(s) {
    return String(s || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/@.*$/, '')
      .replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-')
      .toLowerCase().slice(0, 40) || 'x';
  }
  function download(filename, data, mime = 'application/octet-stream') {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  let uidCounter = 0;
  const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${(uidCounter++).toString(36)}`;
  const clone = (o) => JSON.parse(JSON.stringify(o));

  DD.util = {
    TZ, DAY_MS, CONTEXTS, STATUSES,
    localParts, localDate, localToEpoch, startOfDay, addDays, daysBetween, dateRange,
    isoWeekday, isoWeek, parseTimestamp, todayDate,
    fmtDate, fmtDateShort, fmtTime, fmtDateTime, fmtMinutes, fmtSeconds, fmtFraction,
    weekdayName, statusLabel, contextLabel,
    h, escapeHtml, sum, median, uniq, sortedDates, hashString, sanitizeFilenamePart,
    download, uid, clone
  };
})(globalThis.DD = globalThis.DD || {});

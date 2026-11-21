/* Effectief leren programmeren - dashboard voor leraren — lesrooster, uitzonderingen, evaluatievensters en tijdsverdeling. */
(function (DD) {
  'use strict';

  const U = DD.util;

  const PREFERENCE_LIMITS = {
    practice_window_days: { min: 7, max: 90, default: 28 },
    evaluation_lookback_days: { min: 7, max: 90, default: 21 },
    suggested_practice_days_per_week: { min: 1, max: 7, default: 3 },
    minimum_days_for_revisit: { min: 1, max: 21, default: 2 },
    last_minute_window_days: { min: 1, max: 7, default: 2 },
    cluster_gap_minutes: { min: 5, max: 120, default: 30 },
    pre_first_submission_allowance_minutes: { min: 0, max: 15, default: 5 }
  };
  const BOOL_PREFS = { activity_span_enabled: true, include_activity_span_on_pdf: true };
  const EXCEPTION_TYPES = {
    holiday: 'Vrije dag', cancelled: 'Les geschrapt', additional_lesson: 'Extra les', rescheduled: 'Verplaatste les'
  };
  const EVAL_STATUSES = ['upcoming', 'completed', 'cancelled'];

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
  const PERSONAL_KEY_RE = /student|leerling|pupil|mail|mapping|account|user|login|password|wachtwoord/i;

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const str = (v) => (v == null ? '' : String(v)).trim();
  const validDate = (v) => typeof v === 'string' && DATE_RE.test(v) && U.addDays(v, 0) === v;
  const normDate = (v) => (validDate(str(v)) ? str(v) : '');
  function normTime(v) {
    const m = TIME_RE.exec(str(v));
    return m ? m[1].padStart(2, '0') + ':' + m[2] : '';
  }
  const toMin = (t) => {
    const m = TIME_RE.exec(t || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };

  /* ---------- Config ---------- */
  function limitsForExport() {
    const o = {};
    for (const [k, v] of Object.entries(PREFERENCE_LIMITS)) o[k] = { min: v.min, max: v.max };
    return o;
  }
  function defaultPreferences() {
    const p = {};
    for (const [k, v] of Object.entries(PREFERENCE_LIMITS)) p[k] = v.default;
    return Object.assign(p, BOOL_PREFS);
  }
  function defaultConfig() {
    return {
      version: 4, classes: [], slots: [], exceptions: [], evaluations: [],
      preferences: defaultPreferences(), preference_limits: limitsForExport()
    };
  }

  function cleanText(v, warnings, where) {
    const s = str(v);
    if (EMAIL_RE.test(s)) {
      warnings.push(where + ': tekst die op een e-mailadres lijkt, is verwijderd.');
      return '';
    }
    return s;
  }

  function normaliseConfig(json) {
    const warnings = [];
    const cfg = defaultConfig();
    let src = json;
    if (typeof src === 'string') {
      try { src = JSON.parse(src); } catch (e) { src = null; }
    }
    if (!isObj(src)) {
      warnings.push('De instellingen konden niet gelezen worden; standaardwaarden worden gebruikt.');
      return { config: cfg, warnings };
    }
    const known = ['version', 'classes', 'slots', 'exceptions', 'evaluations', 'preferences', 'preference_limits'];
    for (const k of Object.keys(src)) {
      if (known.includes(k)) continue;
      if (PERSONAL_KEY_RE.test(k)) warnings.push('Veld "' + k + '" lijkt persoonsgegevens te bevatten en is niet overgenomen.');
      else warnings.push('Onbekend veld "' + k + '" is genegeerd.');
    }

    const ids = new Set();
    const mkId = (v, prefix) => {
      let id = str(v);
      if (!id || ids.has(id)) id = U.uid(prefix);
      ids.add(id);
      return id;
    };

    (Array.isArray(src.classes) ? src.classes : []).forEach((c, i) => {
      if (!isObj(c)) { warnings.push('Klas ' + (i + 1) + ' is ongeldig en overgeslagen.'); return; }
      const w = 'Klas ' + (i + 1);
      const code = cleanText(c.class_code, warnings, w);
      const id = mkId(c.class_id || code, 'klas');
      cfg.classes.push({
        class_id: id,
        display_name: cleanText(c.display_name || c.class_name || code || id, warnings, w),
        class_code: code, school_year: cleanText(c.school_year, warnings, w),
        active: c.active !== false, archived: c.archived === true
      });
    });

    (Array.isArray(src.slots) ? src.slots : []).forEach((s, i) => {
      if (!isObj(s)) { warnings.push('Lesmoment ' + (i + 1) + ' is ongeldig en overgeslagen.'); return; }
      const weekday = Math.round(Number(s.weekday));
      const start = normTime(s.start), end = normTime(s.end);
      if (!(weekday >= 1 && weekday <= 7) || !start || !end) {
        warnings.push('Lesmoment ' + (i + 1) + ' heeft een ongeldige weekdag of ongeldige uren en is overgeslagen.');
        return;
      }
      cfg.slots.push({
        slot_id: mkId(s.slot_id, 'slot'), class_id: str(s.class_id), weekday, start, end,
        effective_from: normDate(s.effective_from), effective_until: normDate(s.effective_until)
      });
    });

    const TYPES = Object.keys(EXCEPTION_TYPES);
    (Array.isArray(src.exceptions) ? src.exceptions : []).forEach((e, i) => {
      if (!isObj(e) || !TYPES.includes(e.type) || !validDate(str(e.date))) {
        warnings.push('Uitzondering ' + (i + 1) + ' heeft een ongeldig type of een ongeldige datum en is overgeslagen.');
        return;
      }
      const reps = [];
      for (const r of Array.isArray(e.replacement_slots) ? e.replacement_slots : []) {
        if (isObj(r)) reps.push({ start: normTime(r.start), end: normTime(r.end) });
      }
      cfg.exceptions.push({
        exception_id: mkId(e.exception_id, 'uitz'), class_id: str(e.class_id), date: str(e.date), type: e.type,
        slot_id: str(e.slot_id), replacement_slots: reps, note: cleanText(e.note, warnings, 'Uitzondering ' + (i + 1))
      });
    });

    (Array.isArray(src.evaluations) ? src.evaluations : []).forEach((e, i) => {
      if (!isObj(e)) { warnings.push('Evaluatie ' + (i + 1) + ' is ongeldig en overgeslagen.'); return; }
      const dur = Number(e.duration_minutes);
      const log = [];
      for (const l of Array.isArray(e.change_log) ? e.change_log : []) {
        if (isObj(l) && Number.isFinite(Number(l.at))) {
          log.push({ at: Number(l.at), field: str(l.field), from: l.from == null ? '' : str(l.from), to: l.to == null ? '' : str(l.to) });
        }
      }
      cfg.evaluations.push({
        evaluation_id: mkId(e.evaluation_id, 'eval'), class_id: str(e.class_id),
        title: cleanText(e.title, warnings, 'Evaluatie ' + (i + 1)), date: normDate(e.date),
        start_time: normTime(e.start_time), duration_minutes: dur > 0 && Number.isFinite(dur) ? Math.round(dur) : null,
        internal_planned_on: normDate(e.internal_planned_on), announcement_date: normDate(e.announcement_date),
        announcement_time: normTime(e.announcement_time),
        status: EVAL_STATUSES.includes(e.status) ? e.status : 'upcoming', change_log: log
      });
    });

    const sp = isObj(src.preferences) ? src.preferences : {};
    for (const [k, lim] of Object.entries(PREFERENCE_LIMITS)) {
      if (sp[k] == null || sp[k] === '') continue;
      const n0 = Number(sp[k]);
      if (!Number.isFinite(n0)) {
        warnings.push('Voorkeur "' + k + '" is geen getal; standaardwaarde ' + lim.default + ' gebruikt.');
        continue;
      }
      const n = Math.round(n0);
      const c = Math.min(lim.max, Math.max(lim.min, n));
      if (c !== n) warnings.push('Voorkeur "' + k + '" (' + n + ') lag buiten de grenzen en is aangepast naar ' + c + '.');
      cfg.preferences[k] = c;
    }
    for (const k of Object.keys(BOOL_PREFS)) {
      if (typeof sp[k] === 'boolean') cfg.preferences[k] = sp[k];
      else if (sp[k] === 'true' || sp[k] === 'false') cfg.preferences[k] = sp[k] === 'true';
    }
    return { config: cfg, warnings };
  }

  /* ---------- Validatie ---------- */
  function rangesOverlap(aFrom, aUntil, bFrom, bUntil) {
    const af = aFrom || '0000-00-00', au = aUntil || '9999-99-99';
    const bf = bFrom || '0000-00-00', bu = bUntil || '9999-99-99';
    return af <= bu && bf <= au;
  }

  /** Datumvolgorde-controles voor een evaluatie (gedeeld met evaluationWindow). */
  function evaluationChecks(ev) {
    const out = [];
    if (!ev || !ev.date) return out;
    if (ev.announcement_date) {
      if (ev.announcement_date > ev.date) {
        out.push({ level: 'error', field: 'announcement_date', message_nl: 'De aankondigingsdatum mag niet later zijn dan de evaluatiedatum.' });
      } else if (ev.announcement_date === ev.date && ev.announcement_time && ev.start_time) {
        const a = toMin(ev.announcement_time), s = toMin(ev.start_time);
        if (a != null && s != null && a >= s) {
          out.push({ level: 'error', field: 'announcement_time', message_nl: 'Op dezelfde dag moet het aankondigingsuur vóór het beginuur van de evaluatie liggen.' });
        }
      }
    }
    if (ev.internal_planned_on && ev.internal_planned_on > ev.date) {
      out.push({ level: 'error', field: 'internal_planned_on', message_nl: 'De interne planningsdatum mag niet later zijn dan de evaluatiedatum.' });
    }
    return out;
  }

  function validateConfig(config) {
    const out = [];
    const err = (path, message_nl) => out.push({ level: 'error', path, message_nl });
    const warn = (path, message_nl) => out.push({ level: 'warning', path, message_nl });
    const cfg = config || defaultConfig();
    const classes = cfg.classes || [], slots = cfg.slots || [], exceptions = cfg.exceptions || [], evals = cfg.evaluations || [];
    const classIds = new Set(classes.map((c) => c.class_id));

    const seenCodes = new Set();
    classes.forEach((c, i) => {
      const code = str(c.class_code).toLowerCase();
      if (!code) { warn('classes[' + i + '].class_code', 'Een klas heeft geen klascode.'); return; }
      if (seenCodes.has(code)) err('classes[' + i + '].class_code', 'De klascode "' + c.class_code + '" komt meer dan één keer voor.');
      seenCodes.add(code);
    });

    slots.forEach((s, i) => {
      const p = 'slots[' + i + ']';
      if (!classIds.has(s.class_id)) err(p + '.class_id', 'Dit lesmoment hoort bij een onbekende klas.');
      const a = toMin(s.start), b = toMin(s.end);
      if (a == null || b == null) err(p + '.start', 'Geef een geldig begin- en einduur op (UU:MM).');
      else if (b <= a) err(p + '.end', 'Het einduur moet later zijn dan het beginuur.');
      if (s.effective_from && s.effective_until && s.effective_until < s.effective_from) {
        err(p + '.effective_until', 'De einddatum van de geldigheid mag niet vóór de begindatum liggen.');
      }
    });
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i], b = slots[j];
        if (a.class_id !== b.class_id || a.weekday !== b.weekday) continue;
        if (!rangesOverlap(a.effective_from, a.effective_until, b.effective_from, b.effective_until)) continue;
        const a1 = toMin(a.start), a2 = toMin(a.end), b1 = toMin(b.start), b2 = toMin(b.end);
        if ([a1, a2, b1, b2].some((v) => v == null)) continue;
        if (a1 < b2 && b1 < a2) {
          err('slots[' + j + ']', 'Overlappende lesmomenten voor dezelfde klas op ' + U.weekdayName(a.weekday) +
            ' (' + a.start + '–' + a.end + ' en ' + b.start + '–' + b.end + ').');
        }
      }
    }

    exceptions.forEach((e, i) => {
      const p = 'exceptions[' + i + ']';
      if (!classIds.has(e.class_id)) err(p + '.class_id', 'Deze uitzondering hoort bij een onbekende klas.');
      if (!EXCEPTION_TYPES[e.type]) err(p + '.type', 'Onbekend type uitzondering.');
      if (!validDate(e.date)) err(p + '.date', 'Geef een geldige datum op voor de uitzondering.');
      if (e.slot_id && !slots.some((s) => s.slot_id === e.slot_id)) {
        warn(p + '.slot_id', 'Het gekozen lesmoment bestaat niet (meer); de uitzondering heeft geen effect.');
      }
      if (e.type === 'additional_lesson' || e.type === 'rescheduled') {
        const reps = e.replacement_slots || [];
        if (!reps.length) err(p + '.replacement_slots', 'Geef minstens één vervangend lesmoment op.');
        reps.forEach((r, k) => {
          const a = toMin(r.start), b = toMin(r.end);
          if (a == null || b == null) err(p + '.replacement_slots[' + k + ']', 'Het vervangende lesmoment heeft een ongeldig uur.');
          else if (b <= a) err(p + '.replacement_slots[' + k + ']', 'Het einduur van het vervangende lesmoment moet later zijn dan het beginuur.');
        });
      }
    });

    evals.forEach((e, i) => {
      const p = 'evaluations[' + i + ']';
      if (!e.date) err(p + '.date', 'Een evaluatie heeft een datum nodig.');
      if (!e.class_id) err(p + '.class_id', 'Een evaluatie heeft een klas nodig.');
      else if (!classIds.has(e.class_id)) err(p + '.class_id', 'Deze evaluatie hoort bij een onbekende klas.');
      for (const v of evaluationChecks(e)) out.push({ level: v.level, path: p + '.' + v.field, message_nl: v.message_nl });
    });
    return out;
  }

  /* ---------- Lesmomenten ---------- */
  const caches = new WeakMap();
  function cacheFor(config) {
    const nc = (config.classes || []).length, ns = (config.slots || []).length, ne = (config.exceptions || []).length;
    let c = caches.get(config);
    if (!c || c.classes !== config.classes || c.slots !== config.slots || c.exceptions !== config.exceptions ||
        c.nc !== nc || c.ns !== ns || c.ne !== ne) {
      c = { classes: config.classes, slots: config.slots, exceptions: config.exceptions, nc, ns, ne, map: new Map() };
      caches.set(config, c);
    }
    return c;
  }
  /** Wis de cache na het wijzigen van velden binnen bestaande lijsten. */
  function invalidate(config) { if (config) caches.delete(config); }

  const slotEffective = (s, date) =>
    (!s.effective_from || s.effective_from <= date) && (!s.effective_until || date <= s.effective_until);
  const exceptionsOn = (config, classId, date) =>
    (config.exceptions || []).filter((e) => e.class_id === classId && e.date === date);
  function validReplacements(e) {
    return (e.replacement_slots || []).filter((r) => {
      const a = toMin(r.start), b = toMin(r.end);
      return a != null && b != null && b > a;
    });
  }

  function timetableKnown(config, classId, date) {
    if (!config || !classId || !date) return false;
    if (!(config.classes || []).some((c) => c.class_id === classId)) return false;
    if ((config.slots || []).some((s) => s.class_id === classId && slotEffective(s, date))) return true;
    return exceptionsOn(config, classId, date).some((e) => e.type === 'additional_lesson' || e.type === 'rescheduled');
  }

  function unionIntervals(list) {
    const v = list.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out = [];
    for (const [a, b] of v) {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  }

  function computeLessons(config, classId, date) {
    const exc = exceptionsOn(config, classId, date);
    if (!timetableKnown(config, classId, date)) return { known: false, intervals: [], exceptions: exc };
    const wd = U.isoWeekday(date);
    let items = (config.slots || [])
      .filter((s) => s.class_id === classId && s.weekday === wd && slotEffective(s, date))
      .map((s) => ({ id: s.slot_id, start: s.start, end: s.end }))
      .filter((s) => { const a = toMin(s.start), b = toMin(s.end); return a != null && b != null && b > a; });
    const added = [];
    for (const e of exc) {
      if (e.type === 'holiday') items = [];
      else if (e.type === 'cancelled' || e.type === 'rescheduled') {
        items = e.slot_id ? items.filter((s) => s.id !== e.slot_id) : [];
      }
      if (e.type === 'additional_lesson' || e.type === 'rescheduled') added.push(...validReplacements(e));
    }
    const ivs = items.concat(added).map((s) => [U.localToEpoch(date, s.start), U.localToEpoch(date, s.end)]);
    return { known: true, intervals: unionIntervals(ivs), exceptions: exc };
  }

  function lessonIntervals(config, classId, date) {
    if (!config) return { known: false, intervals: [], exceptions: [] };
    const cache = cacheFor(config);
    const key = classId + '|' + date;
    let r = cache.map.get(key);
    if (!r) { r = computeLessons(config, classId, date); cache.map.set(key, r); }
    return r;
  }

  function classifyMs(config, classId, ms) {
    if (!config || !classId || ms == null || Number.isNaN(ms)) return 'unknown';
    const li = lessonIntervals(config, classId, U.localDate(ms));
    if (!li.known) return 'unknown';
    for (const [a, b] of li.intervals) if (ms >= a && ms < b) return 'inside';
    return 'outside';
  }

  function allocateInterval(config, classId, startMs, endMs) {
    const res = { inside: 0, outside: 0, unknown: 0, byDate: {} };
    if (!(endMs > startMs)) return res;
    let cur = startMs;
    while (cur < endMs) {
      const date = U.localDate(cur);
      const next = Math.min(endMs, U.startOfDay(U.addDays(date, 1)));
      const total = (next - cur) / 1000;
      const d = res.byDate[date] || (res.byDate[date] = { inside: 0, outside: 0, unknown: 0 });
      const li = config && classId ? lessonIntervals(config, classId, date) : { known: false, intervals: [] };
      if (!li.known) d.unknown += total;
      else {
        let inside = 0;
        for (const [a, b] of li.intervals) inside += Math.max(0, Math.min(b, next) - Math.max(a, cur)) / 1000;
        d.inside += inside;
        d.outside += total - inside;
      }
      cur = next;
    }
    for (const d of Object.values(res.byDate)) {
      res.inside += d.inside; res.outside += d.outside; res.unknown += d.unknown;
    }
    return res;
  }

  /* ---------- Vensters ---------- */
  function reportWindow(opts) {
    const o = opts || {};
    const startDate = o.startDate || '', endDate = o.endDate || '';
    return {
      kind: o.kind || 'dates', startDate, endDate,
      startMs: startDate ? U.startOfDay(startDate) : null,
      endMs: endDate ? U.startOfDay(U.addDays(endDate, 1)) : null,
      label_nl: o.label_nl || (startDate && endDate ? 'Periode ' + U.fmtDate(startDate) + ' – ' + U.fmtDate(endDate) : 'Periode'),
      provisional: false, ambiguousDate: null, strictStartMs: null, strictExclusive: false,
      evaluation_id: null, notes_nl: []
    };
  }

  function evaluationWindow(evaluation, preferences) {
    const ev = evaluation || {};
    const prefs = Object.assign(defaultPreferences(), preferences || {});
    const lookbackDays = Math.max(1, Math.round(Number(prefs.evaluation_lookback_days) || 21));
    const validation = evaluationChecks(ev).map((v) => ({ level: v.level, message_nl: v.message_nl }));
    const dateOnly = !ev.start_time;
    const out = {
      evaluation_id: ev.evaluation_id || null, dateOnlyEvaluation: dateOnly, cutoffMs: null, lastIncludedDate: null,
      lookback: null, announcement: null, report: null, validation
    };
    if (!ev.date) {
      validation.push({ level: 'error', message_nl: 'Een evaluatie heeft een datum nodig.' });
      return out;
    }
    out.cutoffMs = dateOnly ? U.startOfDay(ev.date) : U.localToEpoch(ev.date, ev.start_time);
    out.lastIncludedDate = dateOnly ? U.addDays(ev.date, -1) : ev.date;

    const lbStart = U.addDays(out.lastIncludedDate, -(lookbackDays - 1));
    out.lookback = {
      kind: 'evaluation', startDate: lbStart, endDate: out.lastIncludedDate,
      startMs: U.startOfDay(lbStart), endMs: out.cutoffMs,
      label_nl: 'Laatste ' + lookbackDays + ' dagen voor de evaluatie',
      provisional: false, ambiguousDate: null, strictStartMs: null, strictExclusive: false,
      evaluation_id: out.evaluation_id, notes_nl: []
    };

    if (!ev.announcement_date) return out;
    const annTimed = !!ev.announcement_time;
    const annDate = ev.announcement_date;
    out.announcement = {
      date: annDate, time: annTimed ? ev.announcement_time : null, dateOnly: !annTimed,
      ambiguousDate: annTimed ? null : annDate
    };
    const notes = [];
    let startMs, strictStartMs, strictExclusive, provisional, label;
    if (annTimed) {
      startMs = U.localToEpoch(annDate, ev.announcement_time);
      strictStartMs = startMs; strictExclusive = true; provisional = false;
      label = 'Rapportperiode vanaf aankondiging (' + U.fmtDate(annDate) + ' ' + ev.announcement_time + ')';
    } else {
      startMs = U.startOfDay(annDate);
      strictStartMs = U.startOfDay(U.addDays(annDate, 1)); strictExclusive = false; provisional = true;
      label = 'Rapportperiode vanaf aankondigingsdatum (inclusief, tijdstip onbekend)';
      notes.push('Dag van aankondiging: volgorde onbekend');
    }
    if (startMs >= out.cutoffMs) notes.push('Het rapportvenster is leeg: de aankondiging valt niet vóór de evaluatie.');
    out.report = {
      kind: 'evaluation', startDate: annDate, endDate: out.lastIncludedDate,
      startMs, endMs: out.cutoffMs, label_nl: label, provisional,
      ambiguousDate: annTimed ? null : annDate, strictStartMs, strictExclusive,
      evaluation_id: out.evaluation_id, notes_nl: notes
    };
    return out;
  }

  /** Zet `field` op `newValue` en voegt een change_log-regel toe als de waarde verschilt. */
  function logEvaluationChange(evaluation, field, newValue) {
    if (!evaluation) return;
    const from = evaluation[field] == null ? '' : evaluation[field];
    const to = newValue == null ? '' : newValue;
    if (String(from) === String(to)) return;
    evaluation[field] = newValue;
    if (!Array.isArray(evaluation.change_log)) evaluation.change_log = [];
    evaluation.change_log.push({ at: Date.now(), field, from, to });
  }

  DD.calendar = {
    PREFERENCE_LIMITS, EXCEPTION_TYPES,
    defaultConfig, normaliseConfig, validateConfig, timetableKnown, lessonIntervals, classifyMs,
    allocateInterval, reportWindow, evaluationWindow, logEvaluationChange, invalidate
  };
})(globalThis.DD = globalThis.DD || {});

/* Effectief leren programmeren - dashboard voor leraren — lesrooster, uitzonderingen, evaluatievensters en tijdsverdeling. */
(function (DD) {
  'use strict';

  const U = DD.util;

  /** Vaste analyseparameters (README, "Begrippen"). Niet instelbaar. */
  const PARAMS = Object.freeze({
    practice_window_days: 28,                    // periode zonder toets
    evaluation_lookback_days: 21,                // periode voor een toets zonder aankondigingsdatum
    max_announcement_lead_days: 365,             // een aankondiging ligt hoogstens zoveel dagen vóór de toets
    minimum_days_for_revisit: 2,                 // herhaald = op minstens zoveel datums ingediend (of al eerder opgelost)
    last_minute_window_days: 2,                  // laatste dagen voor de toets
    cluster_gap_minutes: 30,                     // nieuwe sessie na een langere pauze
    pre_first_submission_allowance_minutes: 5    // werk voor de eerste inzending van een sessie
  });
  const EXCEPTION_TYPES = {
    holiday: 'Vrije dag', cancelled: 'Les geschrapt', additional_lesson: 'Extra les', rescheduled: 'Verplaatste les'
  };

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
  function defaultConfig() {
    return { version: 5, classes: [], slots: [], exceptions: [], evaluations: [] };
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
    const known = ['version', 'classes', 'slots', 'exceptions', 'evaluations', 'preferences', 'preference_limits']; // oude velden worden stil genegeerd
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
      const date = normDate(e.date);
      let announcement = normDate(e.announcement_date);
      // Een aankondiging van meer dan een jaar vóór de toets is een half getypt jaartal (bv. 0002): weglaten.
      if (announcement && date && announcement < date && !isPlausibleAnnouncement(announcement, date)) {
        warnings.push('Evaluatie ' + (i + 1) + ': aankondigingsdatum ' + announcement + ' weggelaten (meer dan een jaar vóór de toets).');
        announcement = '';
      }
      cfg.evaluations.push({
        evaluation_id: mkId(e.evaluation_id, 'eval'), class_id: str(e.class_id),
        title: cleanText(e.title, warnings, 'Evaluatie ' + (i + 1)), date,
        announcement_date: announcement
      });
    });

    return { config: cfg, warnings };
  }

  /* ---------- Validatie ---------- */
  function rangesOverlap(aFrom, aUntil, bFrom, bUntil) {
    const af = aFrom || '0000-00-00', au = aUntil || '9999-99-99';
    const bf = bFrom || '0000-00-00', bu = bUntil || '9999-99-99';
    return af <= bu && bf <= au;
  }

  /** Kan deze datum de aankondiging van een toets op `testDate` zijn? Vóór de toets en hoogstens een jaar eerder.
   * Vangt ook een half getypt jaartal op (bv. 0002-12-14 terwijl je 2026 typt). */
  function isPlausibleAnnouncement(date, testDate) {
    return !!date && !!testDate && DATE_RE.test(date) && date < testDate &&
      date >= U.addDays(testDate, -PARAMS.max_announcement_lead_days);
  }

  /** Datumvolgorde-controles voor een evaluatie (gedeeld met evaluationWindow). */
  function evaluationChecks(ev) {
    const out = [];
    if (!ev || !ev.date) return out;
    if (ev.announcement_date && ev.announcement_date >= ev.date) {
      out.push({ level: 'error', field: 'announcement_date', message_nl: 'De aankondigingsdatum moet vóór de toetsdatum liggen.' });
    } else if (ev.announcement_date && !isPlausibleAnnouncement(ev.announcement_date, ev.date)) {
      out.push({ level: 'error', field: 'announcement_date', message_nl: 'De aankondigingsdatum ligt meer dan een jaar vóór de toets. Controleer het jaartal.' });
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

  /* ---------- Vensters ---------- */
  function reportWindow(opts) {
    const o = opts || {};
    const startDate = o.startDate || '', endDate = o.endDate || '';
    return {
      kind: o.kind || 'dates', startDate, endDate,
      startMs: startDate ? U.startOfDay(startDate) : null,
      endMs: endDate ? U.startOfDay(U.addDays(endDate, 1)) : null,
      label_nl: o.label_nl || (startDate && endDate ? 'Periode ' + U.fmtDate(startDate) + ' – ' + U.fmtDate(endDate) : 'Periode'),
      evaluation_id: o.evaluation_id || null
    };
  }


  /**
   * Periode voor een toets: van de aankondigingsdatum (inclusief) tot en met de dag vóór de toets.
   * Zonder aankondigingsdatum: de `evaluation_lookback_days` dagen vóór de toets.
   */
  function evaluationWindow(evaluation) {
    const ev = evaluation || {};
    const validation = evaluationChecks(ev).map((v) => ({ level: v.level, message_nl: v.message_nl }));
    const out = { evaluation_id: ev.evaluation_id || null, cutoffMs: null, lastIncludedDate: null, announcement: null, window: null, validation };
    if (!ev.date) {
      validation.push({ level: 'error', message_nl: 'Een evaluatie heeft een datum nodig.' });
      return out;
    }
    out.cutoffMs = U.startOfDay(ev.date);
    out.lastIncludedDate = U.addDays(ev.date, -1);
    const announced = isPlausibleAnnouncement(ev.announcement_date, ev.date);
    if (announced) out.announcement = { date: ev.announcement_date };
    const startDate = announced ? ev.announcement_date : U.addDays(out.lastIncludedDate, -(PARAMS.evaluation_lookback_days - 1));
    out.window = reportWindow({
      kind: 'evaluation', startDate, endDate: out.lastIncludedDate, evaluation_id: out.evaluation_id,
      label_nl: announced ? 'Van de aankondiging tot de toets' : 'Laatste ' + PARAMS.evaluation_lookback_days + ' dagen voor de toets'
    });
    return out;
  }

  DD.calendar = {
    PARAMS, EXCEPTION_TYPES, isPlausibleAnnouncement,
    defaultConfig, normaliseConfig, validateConfig, timetableKnown, lessonIntervals, classifyMs,
    reportWindow, evaluationWindow, invalidate
  };
})(globalThis.DD = globalThis.DD || {});

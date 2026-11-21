/* Effectief leren programmeren - dashboard voor leraren — lesrooster afleiden uit een Smartschool Planner-export.
   Uit de rijen halen we per klas de wekelijkse lesmomenten, toetsen (evaluaties) en vrije dagen.
   Privacy: de kolom Deelnemers kan namen van leerlingen of collega's bevatten. We gebruiken alleen
   tokens die exact een klascode zijn; ruwe rijen worden nergens bewaard. */
(function (DD) {
  'use strict';
  const U = DD.util;

  const LESSON_TYPE = /lesfiche|leeg moment|vervangles/i;
  const TEST_TYPE = /overhoring|toets|examen/i;
  const HOLIDAY_TITLE = /vakantie|vrije dag|vrijaf|verlof|facultatie|studiedag|pedagogische|lesvrij|geen les/i;
  const CLASS_LIKE = /^\d[A-Za-z0-9]{1,8}$/;

  const norm = (s) => String(s == null ? '' : s).trim();
  const lower = (s) => norm(s).toLowerCase();
  const empty = (s) => !norm(s) || lower(s) === 'undefined' || lower(s) === 'null';

  function parseDate(s) {
    const t = norm(s);
    let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
  }
  const hhmm = (h, m) => `${String(h).padStart(2, '0')}:${m}`;
  function parseTime(s) {
    const t = norm(s);
    let m = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(t);
    if (m) return { start: hhmm(m[1], m[2]), end: hhmm(m[3], m[4]) };
    m = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (m) return { start: hhmm(m[1], m[2]), end: null };
    return { allDay: true };
  }

  /** Zoekt de kopregel (Datum + Tijd) en geeft kolomindexen. */
  function findHeader(rows) {
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
      const cells = rows[i].map(lower);
      const col = (re) => cells.findIndex((c) => re.test(c));
      const date = col(/^datum$/), time = col(/^tijd$/);
      if (date >= 0 && time >= 0) {
        return { row: i, date, time, type: col(/^type$/), title: col(/^titel$/), who: col(/^deelnemers$/), subject: col(/^vak(ken)?$/) };
      }
    }
    return null;
  }

  /**
   * sheets: uitvoer van DD.xlsx.read. classCodes: klascodes/labels die in de import voorkomen.
   * Geeft een voorstel; er wordt niets aan de instellingen veranderd.
   */
  function fromSheets(sheets, { classCodes = [] } = {}) {
    let sheet = null, head = null;
    for (const s of sheets || []) { head = findHeader(s.rows); if (head) { sheet = s; break; } }
    if (!sheet) throw new Error('Geen Planner-export herkend: er ontbreekt een kopregel met "Datum" en "Tijd".');

    const known = new Map(classCodes.map((c) => [lower(c), norm(c)]));
    const matchClass = (tok) => {
      const k = lower(tok);
      if (known.size) return known.get(k) || null;
      return CLASS_LIKE.test(norm(tok)) ? norm(tok) : null;
    };

    const classes = new Map();
    const getClass = (code) => {
      const k = lower(code);
      if (!classes.has(k)) classes.set(k, { code, slots: new Map(), evaluations: new Map() });
      return classes.get(k);
    };
    const holidays = new Map();
    const lessonWeeks = new Set();
    const dates = [];
    let used = 0;

    for (const row of sheet.rows.slice(head.row + 1)) {
      const date = parseDate(row[head.date]);
      if (!date) continue;
      dates.push(date);
      const type = head.type >= 0 ? norm(row[head.type]) : '';
      const title = head.title >= 0 && !empty(row[head.title]) ? norm(row[head.title]) : '';
      const time = parseTime(row[head.time]);
      const who = head.who >= 0 && !empty(row[head.who]) ? norm(row[head.who]).split(/\s*,\s*/) : [];
      const subject = head.subject >= 0 && !empty(row[head.subject]) ? norm(row[head.subject]) : '';
      const codes = U.uniq(who.map(matchClass).filter(Boolean));

      if (LESSON_TYPE.test(type) && time.start && time.end && codes.length) {
        const week = U.isoWeek(date);
        lessonWeeks.add(week);
        const weekday = U.isoWeekday(date);
        for (const code of codes) {
          const key = `${lower(code)}|${weekday}|${time.start}|${time.end}`;
          const c = getClass(code);
          if (!c.slots.has(key)) c.slots.set(key, { key, class_code: code, weekday, start: time.start, end: time.end, dates: new Set(), weeks: new Set(), subjects: new Set(), substituteOnly: true });
          const s = c.slots.get(key);
          s.dates.add(date); s.weeks.add(week);
          if (subject) s.subjects.add(subject);
          if (!/vervangles/i.test(type)) s.substituteOnly = false;
        }
        used++;
      } else if (TEST_TYPE.test(type) && codes.length) {
        for (const code of codes) {
          const key = `${lower(code)}|${date}|${lower(title)}`;
          getClass(code).evaluations.set(key, { key, class_code: code, date, start_time: time.start || '', title: title || 'Toets' });
        }
        used++;
      } else if (/schoolkalender/i.test(type) && HOLIDAY_TITLE.test(title) && (time.allDay || /leerlingen/i.test(type))) {
        const grades = [...type.matchAll(/leerlingen\s+j(\d)/gi)].map((m) => Number(m[1]));
        const key = `${date}|${lower(title)}`;
        if (/leerlingen/i.test(type) || !/personeel/i.test(type)) holidays.set(key, { key, date, title, grades: grades.length ? U.uniq(grades) : null });
        used++;
      }
    }

    const weeksCovered = Math.max(1, lessonWeeks.size);
    const outClasses = [...classes.values()].map((c) => ({
      code: c.code,
      slots: [...c.slots.values()].map((s) => ({
        key: s.key, class_code: s.class_code, weekday: s.weekday, start: s.start, end: s.end,
        dates: [...s.dates].sort(), weeksSeen: s.weeks.size, subjects: [...s.subjects].sort(),
        regular: !s.substituteOnly && s.weeks.size >= Math.ceil(weeksCovered / 2)
      })).sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start)),
      evaluations: [...c.evaluations.values()].sort((a, b) => a.date.localeCompare(b.date))
    })).filter((c) => c.slots.length || c.evaluations.length)
      .sort((a, b) => a.code.localeCompare(b.code, 'nl', { numeric: true }));
    const sorted = dates.sort();
    return {
      sheetName: sheet.name,
      firstDate: sorted[0] || null, lastDate: sorted[sorted.length - 1] || null,
      weeksCovered: lessonWeeks.size, rowsUsed: used,
      classes: outClasses,
      holidays: [...holidays.values()].sort((a, b) => a.date.localeCompare(b.date))
    };
  }

  /** Standaardselectie: regelmatige lesmomenten, toetsen en vrije dagen staan aan. */
  function defaultSelection(proposal) {
    const sel = new Set();
    for (const c of proposal.classes) {
      c.slots.forEach((s) => { if (s.regular) sel.add(s.key); });
      c.evaluations.forEach((e) => sel.add(e.key));
    }
    proposal.holidays.forEach((x) => sel.add(x.key));
    return sel;
  }

  const overlaps = (a, b) => a.start < b.end && b.start < a.end;

  /**
   * Past de gekozen onderdelen toe op een (gekloonde) config. Maakt ontbrekende klassen aan.
   * Bestaande identieke of overlappende lesmomenten worden overgeslagen. Geeft tellingen terug.
   */
  function applyToConfig(config, proposal, selection) {
    const res = { classes: 0, slots: 0, evaluations: 0, holidays: 0, skipped: 0 };
    const today = U.todayDate();
    const classFor = (code) => {
      let c = config.classes.find((x) => lower(x.class_code) === lower(code) || lower(x.class_id) === lower(code));
      if (!c) {
        const base = lower(code).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'klas';
        let id = base, n = 2;
        while (config.classes.some((x) => x.class_id === id)) id = `${base}-${n++}`;
        c = { class_id: id, display_name: norm(code).toUpperCase(), class_code: norm(code), school_year: '', active: true, archived: false };
        config.classes.push(c);
        res.classes++;
      }
      return c;
    };
    const touched = new Map();
    for (const pc of proposal.classes) {
      for (const s of pc.slots) {
        if (!selection.has(s.key)) continue;
        const cls = classFor(pc.code);
        touched.set(cls.class_id, cls);
        const clash = config.slots.some((x) => x.class_id === cls.class_id && Number(x.weekday) === s.weekday && overlaps(x, s));
        if (clash) { res.skipped++; continue; }
        config.slots.push({ slot_id: U.uid('slot'), class_id: cls.class_id, weekday: s.weekday, start: s.start, end: s.end, effective_from: '', effective_until: '' });
        res.slots++;
      }
      for (const e of pc.evaluations) {
        if (!selection.has(e.key)) continue;
        const cls = classFor(pc.code);
        touched.set(cls.class_id, cls);
        if (config.evaluations.some((x) => x.class_id === cls.class_id && x.date === e.date && lower(x.title) === lower(e.title))) { res.skipped++; continue; }
        config.evaluations.push({
          evaluation_id: U.uid('eval'), class_id: cls.class_id, title: e.title, date: e.date, start_time: e.start_time,
          duration_minutes: null, internal_planned_on: '', announcement_date: '', announcement_time: '',
          status: e.date < today ? 'completed' : 'upcoming', change_log: []
        });
        res.evaluations++;
      }
    }
    for (const hd of proposal.holidays) {
      if (!selection.has(hd.key)) continue;
      const targets = touched.size ? [...touched.values()] : config.classes;
      for (const cls of targets) {
        const grade = Number((/^\d/.exec(norm(cls.class_code)) || [])[0]);
        if (hd.grades && grade && !hd.grades.includes(grade)) continue;
        if (config.exceptions.some((x) => x.class_id === cls.class_id && x.date === hd.date && x.type === 'holiday')) continue;
        config.exceptions.push({ exception_id: U.uid('exc'), class_id: cls.class_id, date: hd.date, type: 'holiday', slot_id: '', replacement_slots: [], note: hd.title });
        res.holidays++;
      }
    }
    return res;
  }

  DD.planner = { fromSheets, defaultSelection, applyToConfig, parseDate, parseTime };
})(globalThis.DD = globalThis.DD || {});

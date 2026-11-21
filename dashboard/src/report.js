/* Effectief leren programmeren - dashboard voor leraren — leerlingkaart (PDF + afdrukbare HTML) voor precies één leerling. */
(function (DD) {
  'use strict';

  const U = () => DD.util;
  const PT = 0.3528; // mm per punt
  const lh = (size) => size * PT * 1.3;
  const arr = (x) => (Array.isArray(x) ? x : []);
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : 0);

  const TITLE = 'Mijn oefenpatroon programmeren';
  const SPAN_LABEL = 'geschatte activiteitsspanne — geen gemeten studietijd';
  const FOOT_1 = 'Inzendingen tonen niet alle leeractiviteiten.';
  const FOOT_2 = 'Geen rangschikking of cijfer.';
  const COPY_NL = 'Buiten lesuren betekent niet noodzakelijk thuis; inzendingen tonen niet alle leeractiviteiten.';
  const CAUTION_NL = 'Tijdstip aankondiging onbekend: inzendingen op die dag voorlopig meegeteld.';
  const MAX_TIMELINE_DAYS = 120;
  // merkpalet
  const BRAND = '#5200FF', DARK = '#3700B3', INK = '#160033', TINT = '#EEE8FF', LIGHT = '#B9A6FF';
  const MUTED = '#625B70', LINE = '#E2DDEA', AMBER = '#B7791F', RED = '#B3261E';
  const COLORS = { inside: BRAND, outside: LIGHT, unknown: MUTED };
  const HEADTXT = { inside: '#ffffff', outside: INK, unknown: '#ffffff' };
  const FILLS = { inside: BRAND, outside: LIGHT, unknown: LINE };
  const CELLTXT = { inside: '#ffffff', outside: INK, unknown: INK };
  const LESSON_TINT = TINT;

  function clean(s, max) {
    const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1) + '…' : t;
  }

  /* ------------------------------------------------------------------ model */

  function tokenFor(studentId, classId) {
    let t = DD.util.hashString(String(studentId) + String(classId || '')).slice(0, 4);
    if (t === String(studentId)) t = DD.util.hashString('x' + studentId).slice(0, 4);
    return t;
  }

  function buildCardModel(engine, opts) {
    opts = opts || {};
    const u = DD.util;
    const sid = opts.studentId;
    const summary = engine.summary(sid, opts.window);
    const classId = summary.class_id || (engine.classOf ? engine.classOf(sid) : null);
    const cfg = engine.config || {};
    const cls = arr(cfg.classes).find((c) => c.class_id === classId) || {};
    const student = (engine.dataset && engine.dataset.students && engine.dataset.students[sid]) || {};
    const win = summary.window || opts.window || {};
    const generatedAt = typeof opts.generatedAt === 'number' ? opts.generatedAt : Date.now();

    const token = tokenFor(sid, classId);
    const pseudonym = 'Leerling ' + token;
    let displayName = pseudonym;
    if (opts.showName) {
      const real = clean(student.name || ((student.first_name || '') + ' ' + (student.last_name || '')), 200);
      if (real) displayName = real;
    } else if (typeof opts.pseudonym === 'string' && opts.pseudonym.trim()) {
      displayName = clean(opts.pseudonym, 60);
    }

    const rows = arr(summary.dailyRows);
    const rowByDate = {};
    rows.forEach((r) => { rowByDate[r.date] = r; });

    // window facts / evaluation
    let ea = null;
    const ev = opts.evaluation || null;
    if (ev && typeof engine.evaluationAnalysis === 'function') {
      try { ea = engine.evaluationAnalysis(classId, ev); } catch (e) { ea = null; }
    }
    const ann = ea && ea.window && ea.window.announcement ? ea.window.announcement : null;
    const annDate = (ann && ann.date) || (ev && ev.announcement_date) || '';
    const annTime = (ann && ann.time) || (ev && ev.announcement_time) || '';
    const annAmbiguous = !!(annDate && !annTime);

    // timeline
    const startDate = win.startDate || (rows[0] && rows[0].date) || '';
    const endDate = win.endDate || (rows.length ? rows[rows.length - 1].date : startDate);
    let dates = startDate && endDate && startDate <= endDate ? u.dateRange(startDate, endDate) : [];
    let truncatedFrom = null;
    if (dates.length > MAX_TIMELINE_DAYS) {
      truncatedFrom = dates[0];
      dates = dates.slice(dates.length - MAX_TIMELINE_DAYS);
    }
    const days = dates.map((date) => {
      const r = rowByDate[date];
      const bc = (r && r.byContext) || {};
      return {
        date,
        attempts: r ? num(r.attempts) : 0,
        inside: num(bc.inside), outside: num(bc.outside), unknown: num(bc.unknown),
        newlyAccepted: r ? num(r.newlyAccepted) : 0,
        isLessonDay: !!(r && r.isLessonDay),
        isHoliday: !!(r && r.isHoliday),
        isAnnouncement: !!annDate && date === annDate,
        isEvaluation: !!(ev && ev.date) && date === ev.date
      };
    });

    // daily evidence
    const activityOn = !!(opts.includeActivitySpan && summary.activity && summary.activity.enabled);
    const daily = rows.filter((r) => num(r.attempts) > 0).map((r) => {
      const bc = r.byContext || {};
      return {
        date: r.date, dateLabel: u.fmtDate(r.date),
        attempts: num(r.attempts),
        inside: num(bc.inside), outside: num(bc.outside), unknown: num(bc.unknown),
        newlyAccepted: num(r.newlyAccepted),
        modelledSeconds: activityOn && typeof r.modelledSeconds === 'number' ? r.modelledSeconds : null
      };
    });

    // comparison
    const A = summary.attempts || {};
    const pd = summary.practiceDays || {};
    const at = summary.attempted || {};
    const na = summary.newlyAccepted || {};
    const act = summary.activity || {};
    const mins = (k) => {
      if (!activityOn) return null;
      const dm = act.displayMinutes;
      if (dm && typeof dm[k] === 'number') return dm[k];
      const ms = act.modelledSeconds;
      return ms && typeof ms[k] === 'number' ? Math.round(ms[k] / 60) : null;
    };
    const col = (k) => ({
      key: k,
      label: k === 'inside' ? 'tijdens geplande lessen' : k === 'outside' ? 'buiten geplande lesmomenten' : 'lescontext onbekend',
      practiceDays: arr(pd[k]).length,
      attempted: arr(at[k]).length,
      newlyAccepted: arr(na[k]).length,
      activityMinutes: mins(k)
    });
    const knownSplit = num(A.inside) + num(A.outside) > 0 || num(A.unknown) === 0;
    const unknownCol = summary.timetableKnown === false || num(A.unknown) > 0;
    const columns = [];
    if (knownSplit) { columns.push(col('inside')); columns.push(col('outside')); }
    if (unknownCol) columns.push(col('unknown'));
    const comparison = {
      timetableKnown: summary.timetableKnown !== false,
      splitShown: knownSplit,
      columns,
      totalDistinctAttempted: arr(at.total).length,
      overlapCount: arr(at.overlapInsideOutside).length,
      totalPracticeDays: arr(pd.total).length,
      totalNewlyAccepted: arr(na.total).length
    };

    // evaluation panel
    let evaluation = null;
    if (ev) {
      const practiceDates = annDate ? arr(pd.total).filter((d) => d >= annDate) : [];
      const strictDates = annDate ? (annAmbiguous ? practiceDates.filter((d) => d > annDate) : practiceDates) : [];
      const incl = annDate ? daily.filter((r) => r.date >= annDate).reduce((t, r) => t + r.attempts, 0) : 0;
      let strictAtt = annDate ? daily.filter((r) => r.date > annDate || (!annAmbiguous && r.date === annDate)).reduce((t, r) => t + r.attempts, 0) : 0;
      if (summary.announcement && typeof summary.announcement.strictPostAttempts === 'number') strictAtt = summary.announcement.strictPostAttempts;
      evaluation = {
        title: clean(ev.title, 200),
        date: ev.date || '',
        announcedOn: annDate || '',
        announcedTime: annTime || '',
        announcementKnown: !!annDate,
        ambiguous: annAmbiguous,
        practiceDaysAfter: practiceDates.length,
        practiceDaysAfterStrict: strictDates.length,
        attemptsInclusive: incl,
        attemptsStrict: strictAtt,
        practiceDates: practiceDates.slice(0, 40)
      };
    }

    // feedback
    let fb = [];
    if (DD.feedback && typeof DD.feedback.select === 'function') {
      try { fb = arr(DD.feedback.select(summary, { evaluationAnalysis: ea || undefined, config: cfg })); } catch (e) { fb = []; }
    }
    const feedback = fb.slice(0, 2).map((f) => ({
      rule_id: clean(f.rule_id, 60), text_nl: clean(f.text_nl, 400), evidence_nl: clean(f.evidence_nl, 300)
    }));
    const planningPrompt = arr(summary.revisited).length === 0 && arr(pd.total).length > 0
      ? 'Plan een kort oefenmoment op een andere dag met een eerdere oefening.'
      : 'Plan je volgende oefenmomenten verspreid over dagen, ook kort, met een eerdere oefening.';

    // activity span
    let activity = null;
    if (activityOn) {
      activity = {
        label: SPAN_LABEL,
        caveat: 'Geschatte activiteitsspanne: modelmatig (' + num(act.gapMinutes) + ' min-regel + ' + num(act.allowanceMinutes) + ' min), geen gemeten studietijd.',
        totalMinutes: mins('total'),
        gapMinutes: num(act.gapMinutes), allowanceMinutes: num(act.allowanceMinutes)
      };
    }

    let lastDate = '';
    try { const c = engine.dataCoverage && engine.dataCoverage(); lastDate = (c && c.lastDate) || ''; } catch (e) { lastDate = ''; }
    const label = clean(win.label_nl || '', 200);
    const dm = (d, yr) => { const p = u.fmtDate(d).split(' ').slice(1); return yr ? p.join(' ') : p.slice(0, 2).join(' '); };
    const periodShort = !startDate ? '' : startDate === endDate ? dm(startDate, true)
      : (startDate.slice(0, 4) === endDate.slice(0, 4) ? dm(startDate, false) : dm(startDate, true)) + ' – ' + dm(endDate, true);
    const generatedShort = dm(u.localDate(generatedAt), true);
    const periodText = startDate ? (startDate === endDate ? u.fmtDate(startDate) : u.fmtDate(startDate) + ' t.e.m. ' + u.fmtDate(endDate)) : '';

    return {
      title: TITLE,
      displayName,
      pseudonymToken: token,
      showName: !!opts.showName,
      className: clean(cls.display_name || '', 120),
      classCode: clean(cls.class_code || cls.display_name || '', 60),
      window: {
        startDate, endDate, label, periodText, periodShort, generatedShort,
        provisional: !!win.provisional, ambiguousDate: win.ambiguousDate || null
      },
      generatedAt,
      generatedDate: u.localDate(generatedAt),
      caution: win.provisional || annAmbiguous && !!ev ? CAUTION_NL : '',
      overview: {
        practiceDays: arr(pd.total).length,
        isoWeeks: arr(summary.isoWeeks).filter((w) => num(w.practiceDays) > 0 || num(w.attempts) > 0).length,
        revisited: arr(summary.revisited).length,
        acceptedSecondary: arr(na.total).length
      },
      comparison,
      timeline: { days, truncatedFrom },
      daily,
      evaluation,
      feedback,
      planningPrompt,
      activity,
      footer: {
        sourcePeriod: lastDate ? 'Gegevens t.e.m. ' + u.fmtDate(lastDate) + '.' : '',
        asOf: '',
        notAll: FOOT_1,
        noRank: FOOT_2
      },
      copy_nl: COPY_NL,
      lens: { inside: !(opts.lens && opts.lens.inside === false), outside: !(opts.lens && opts.lens.outside === false) }
    };
  }

  /* ---------------------------------------------------------- shared helpers */

  function visibleColumns(m) {
    return m.comparison.columns.filter((c) => (c.key === 'inside' ? m.lens.inside : c.key === 'outside' ? m.lens.outside : true));
  }
  function lensNote(m) {
    return !m.lens.inside || !m.lens.outside
      ? 'Weergave beperkt tot één lens; alle berekeningen blijven volledig.' : '';
  }
  function totalsLines(m) {
    const c = m.comparison;
    const lines = [];
    lines.push(c.totalDistinctAttempted + ' uniek geprobeerd' + (c.splitShown ? ' · ' + c.overlapCount + ' in beide contexten (1× geteld)' : ''));
    const parts = c.columns.map((k) => k.newlyAccepted);
    lines.push(c.totalNewlyAccepted + ' voor het eerst correct' + (parts.length > 1 ? ' = ' + parts.join(' + ') : ''));
    if (!c.splitShown) lines.push('Lesrooster onbekend: lescontext onbekend, geen verdeling verzonnen.');
    return lines;
  }
  function ctxText(r) {
    const p = [];
    if (r.inside) p.push(r.inside + ' tijdens les');
    if (r.outside) p.push(r.outside + ' buiten les');
    if (r.unknown) p.push(r.unknown + ' lescontext onbekend');
    return p.join(' · ');
  }
  function ctxText2(m) {
    return 'Klas ' + (m.className || m.classCode || '—') + ' · ' + (m.window.periodShort || m.window.periodText) + ' · aangemaakt ' + m.window.generatedShort;
  }
  function minTxt(sec) { return sec == null ? '' : DD.util.fmtMinutes(sec); }

  function limitRows(rows, max) {
    if (rows.length <= max) return { shown: rows, other: null };
    const keep = Math.max(1, max - 1);
    const ranked = rows.slice().sort((a, b) => (b.attempts + b.newlyAccepted) - (a.attempts + a.newlyAccepted) || (a.date < b.date ? 1 : -1));
    const shownSet = new Set(ranked.slice(0, keep).map((r) => r.date));
    const shown = rows.filter((r) => shownSet.has(r.date));
    const rest = rows.filter((r) => !shownSet.has(r.date));
    const hasMin = rest.some((r) => r.modelledSeconds != null);
    return {
      shown,
      other: {
        days: rest.length,
        attempts: rest.reduce((t, r) => t + r.attempts, 0),
        newlyAccepted: rest.reduce((t, r) => t + r.newlyAccepted, 0),
        modelledSeconds: hasMin ? rest.reduce((t, r) => t + (r.modelledSeconds || 0), 0) : null
      }
    };
  }
  function otherText(o) {
    return o.days + ' andere dagen';
  }
  function evalLines(m) {
    const e = m.evaluation;
    if (!e) return [];
    const u = DD.util;
    const lines = [];
    lines.push('Toets: ' + e.title + (e.date ? ' (' + u.fmtDate(e.date) + ')' : ''));
    if (e.announcementKnown) {
      lines.push('Aangekondigd ' + u.fmtDate(e.announcedOn) + (e.announcedTime ? ' ' + e.announcedTime : ' (tijd onbekend)') +
        ' · oefendagen erna: ' + e.practiceDaysAfterStrict + ' strikt, ' + e.practiceDaysAfter + ' incl. aankondigingsdag · inzendingen: ' +
        e.attemptsStrict + ' strikt, ' + e.attemptsInclusive + ' incl.');
    } else {
      lines.push('Aankondigingsdatum niet ingesteld.');
    }
    return lines;
  }
  function feedbackLines(m) {
    const out = m.feedback.map((f) => ({ text: f.text_nl, evidence: f.evidence_nl }));
    return out;
  }
  function timelineLegend() {
    return 'Achtergrond = lesdag · getal = inzendingen · vinkje = voor het eerst correct · A = aankondiging · T = toets';
  }

  /* ------------------------------------------------- timeline as drawing ops */

  function timelineOps(m, x, y, w, h) {
    const u = DD.util;
    const ops = [];
    const days = m.timeline.days;
    const t = (tx, ty, s, o) => ops.push({ k: 'text', x: tx, y: ty, s, o });
    const sub = m.timeline.truncatedFrom ? ' (laatste ' + days.length + ' dagen)' : '';
    t(x, y + 3.6, 'Oefentijdlijn' + sub, { size: 10, bold: true, color: DARK });
    if (!days.length) {
      t(x, y + 9, 'Geen periode geselecteerd.', { size: 8, color: MUTED });
      return ops;
    }
    const gridTop = y + 5.5;
    const legendH = 4;
    const offset = u.isoWeekday(days[0].date) - 1;
    const cols = Math.ceil((offset + days.length) / 7);
    const labelW = 6;
    const cellW = Math.min(9, (w - labelW) / cols);
    const headH = 3;
    const cellH = Math.max(2.2, Math.min(5.5, (h - 5.5 - legendH - headH) / 7));
    const fs = Math.max(4.5, Math.min(7, cellH * 2));
    for (let r = 0; r < 7; r++) {
      t(x + labelW - 1, gridTop + headH + r * cellH + cellH / 2 + 0.8, u.weekdayName(r + 1).slice(0, 2), { size: 5.5, color: MUTED, align: 'right' });
    }
    const step = Math.max(1, Math.ceil(9 / cellW));
    for (let c = 0; c < cols; c += step) {
      const idx = c * 7 - offset;
      const d = idx >= 0 ? days[idx] : days[0];
      const mon = u.addDays(d.date, -(u.isoWeekday(d.date) - 1));
      t(x + labelW + c * cellW, gridTop + 2.2, u.fmtDateShort(mon), { size: 5.5, color: MUTED });
    }
    days.forEach((d, i) => {
      const gi = offset + i;
      const cx = x + labelW + Math.floor(gi / 7) * cellW;
      const cy = gridTop + headH + (gi % 7) * cellH;
      let fill = d.isHoliday ? '#F6F4F9' : d.isLessonDay ? LESSON_TINT : '#ffffff';
      let tc = INK;
      if (d.attempts > 0) {
        const best = ['inside', 'outside', 'unknown'].reduce((a, b) => (d[b] > d[a] ? b : a), 'unknown');
        const bk = d.inside + d.outside + d.unknown ? best : 'unknown';
        fill = FILLS[bk]; tc = CELLTXT[bk];
      }
      const mark = d.isAnnouncement || d.isEvaluation;
      ops.push({ k: 'rect', x: cx, y: cy, w: cellW, h: cellH, fill, stroke: mark ? (d.isEvaluation ? RED : AMBER) : LINE, lw: mark ? 0.5 : 0.15 });
      if (d.attempts > 0 && cellW >= 4.5 && cellH >= 3) {
        t(cx + cellW / 2, cy + cellH / 2 + fs * PT * 0.35, String(d.attempts), { size: fs, align: 'center', color: tc });
      }
      if (d.newlyAccepted > 0 && cellW >= 4 && cellH >= 3) {
        const tx = cx + cellW - 2.3; const ty = cy + 1.1;
        ops.push({ k: 'line', x1: tx, y1: ty + 0.8, x2: tx + 0.6, y2: ty + 1.5, stroke: tc, lw: 0.3 });
        ops.push({ k: 'line', x1: tx + 0.6, y1: ty + 1.5, x2: tx + 1.8, y2: ty, stroke: tc, lw: 0.3 });
        if (cellW >= 7) t(cx + cellW - 0.5, cy + cellH - 0.7, String(d.newlyAccepted), { size: 5, align: 'right', color: tc, bold: true });
      }
      if (mark && cellW >= 3.5 && cellH >= 3) {
        t(cx + 0.6, cy + 2.1, d.isEvaluation ? 'T' : 'A', { size: 5.5, bold: true, color: d.isEvaluation ? RED : AMBER });
      }
    });
    t(x, gridTop + headH + 7 * cellH + 3.2, timelineLegend(), { size: 6.5, color: MUTED });
    return ops;
  }

  /* -------------------------------------------------------------------- PDF */

  function wrapN(p, s, size, bold, w, maxLines) {
    let lines = p.wrap(String(s), size, bold, w) || [];
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = p.fit(lines[maxLines - 1] + ' …', size, bold, w);
    }
    return lines.length ? lines : [''];
  }

  function renderPdf(m) {
    const u = DD.util;
    const doc = new DD.pdf.Document({ title: 'Leerlingkaart' });
    const p = doc.addPage();
    const L = 12, W = 186, TOP = 12, BOT = 285;
    const GAP = 3;
    const T = (x, y, s, o) => p.text(x, y, s, o || {});

    // ---- header measure
    const ctxLine = ctxText2(m);
    const ctxLines = wrapN(p, ctxLine, 8.5, false, W, 1);
    const cautionLines = m.caution ? wrapN(p, m.caution, 8, false, W - 4, 1) : [];
    const cautionH = cautionLines.length ? cautionLines.length * lh(8) + 3 : 0;
    const headerH = 8 + 6 + ctxLines.length * lh(8.5) + 1 + (cautionH ? cautionH + 1.5 : 0);

    // ---- overview
    const overviewH = 17;
    // ---- comparison
    const cols = visibleColumns(m);
    const showMin = !!m.activity;
    const cRows = 3 + (showMin ? 1 : 0);
    const cNotes = [];
    totalsLines(m).forEach((s) => wrapN(p, s, 7.5, false, W, 1).forEach((l) => cNotes.push(l)));
    if (showMin) wrapN(p, m.activity.caveat, 7.5, false, W, 1).forEach((l) => cNotes.push(l));
    const ln = lensNote(m);
    if (ln) cNotes.push(ln);
    const compH = 5 + 5 + cRows * 4.4 + 1.5 + cNotes.length * lh(7.5);
    // ---- evaluation
    let evLines = [];
    if (m.evaluation) {
      evLines = [];
      evalLines(m).forEach((s, i) => wrapN(p, s, i === 0 ? 8.5 : 8, i === 0, W - 4, 1).forEach((l) => evLines.push({ s: l, b: i === 0 })));
    }
    const evH = m.evaluation ? 4 + evLines.length * lh(8) + 2 : 0;
    // ---- feedback
    const fbBlocks = feedbackLines(m).map((f) => ({
      text: wrapN(p, f.text, 8.5, true, W - 4, 2),
      ev: f.evidence ? wrapN(p, f.evidence, 7, false, W - 4, 1) : []
    }));
    const planLines = wrapN(p, 'Planningsvraag: ' + m.planningPrompt, 8.5, false, W - 4, 1);
    let fbH = 5;
    fbBlocks.forEach((b) => { fbH += b.text.length * lh(8.5) + b.ev.length * lh(7) + 1; });
    fbH += planLines.length * lh(8.5) + 2;
    // ---- footer
    const footLines = [];
    wrapN(p, m.copy_nl, 7, false, W, 1).forEach((l) => footLines.push(l));
    wrapN(p, m.footer.noRank + (m.footer.sourcePeriod ? ' ' + m.footer.sourcePeriod : ''), 7, false, W, 1).forEach((l) => footLines.push(l));
    const footH = 2 + footLines.length * lh(7);

    // ---- budget for timeline + table
    const sections = [headerH, overviewH, compH, evH ? evH : 0, fbH];
    const nGaps = 5 + (evH ? 1 : 0) + 1;
    const fixed = sections.reduce((a, b) => a + b, 0) + nGaps * GAP + footH;
    const avail = (BOT - TOP) - fixed; // timeline + table
    const ROW = 4.4;
    const TL_MIN = 22;
    let rowsMax = Math.floor((avail - TL_MIN - 10) / ROW);
    rowsMax = Math.max(2, Math.min(12, rowsMax));
    const data = m.daily;
    const lim = limitRows(data, rowsMax);
    const nShown = lim.shown.length + (lim.other ? 1 : 0);
    const tableH = data.length ? 5 + 5 + nShown * ROW : 5 + 6;
    const tlH = Math.max(14, Math.min(avail - tableH - GAP, m.evaluation ? 44 : 60));

    let y = TOP;
    // ---- header draw
    T(L, y + 6, m.title, { size: 16, bold: true, color: INK });
    y += 8;
    T(L, y + 4.5, p.fit(m.displayName, 12, true, W), { size: 12, bold: true, color: DARK });
    y += 6;
    ctxLines.forEach((l, i) => T(L, y + 3.4 + i * lh(8.5), l, { size: 8.5, color: MUTED }));
    y += ctxLines.length * lh(8.5) + 1;
    if (cautionH) {
      p.rect(L, y, W, cautionH, { fill: '#FFF6E0', stroke: AMBER, lineWidth: 0.3 });
      cautionLines.forEach((l, i) => T(L + 2, y + 3.6 + i * lh(8), l, { size: 8, color: AMBER }));
      y += cautionH + 1.5;
    }
    y += GAP;

    // ---- overview draw
    const bw = (W - 3 * 3) / 4;
    const stats = [
      [m.overview.practiceDays, 'Actieve oefendagen'],
      [m.overview.isoWeeks, 'ISO-weken met geregistreerde activiteit'],
      [m.overview.revisited, 'Oefeningen herbekeken op verschillende dagen'],
      [m.overview.acceptedSecondary, 'Voor het eerst correct in beschikbare gegevens (secundair)']
    ];
    stats.forEach((s, i) => {
      const bx = L + i * (bw + 3);
      p.rect(bx, y, bw, overviewH - 1, { fill: TINT, stroke: LINE, lineWidth: 0.2 });
      T(bx + 2, y + 6.5, String(s[0]), { size: 15, bold: true, color: DARK });
      wrapN(p, s[1], 7, false, bw - 4, 2).forEach((l, j) => T(bx + 2, y + 10.2 + j * lh(7), l, { size: 7, color: MUTED }));
    });
    y += overviewH + GAP;

    // ---- comparison draw
    T(L, y + 3.8, 'Oefenen tijdens en buiten geplande lesmomenten', { size: 10, bold: true, color: DARK });
    y += 5;
    const cn = Math.max(1, cols.length);
    const cw = (W - (cn - 1) * 3) / cn;
    const rowsDef = [['Oefendagen', 'practiceDays'], ['Oefeningen geprobeerd (uniek)', 'attempted'], ['Voor het eerst correct', 'newlyAccepted']];
    if (showMin) rowsDef.push(['Geschatte activiteitsspanne', 'activityMinutes']);
    cols.forEach((c, i) => {
      const cx = L + i * (cw + 3);
      p.rect(cx, y, cw, 5 + cRows * 4.4, { fill: '#ffffff', stroke: LINE, lineWidth: 0.2 });
      p.rect(cx, y, cw, 5, { fill: COLORS[c.key] });
      T(cx + 2, y + 3.6, p.fit(c.label, 8.5, true, cw - 4), { size: 8.5, bold: true, color: HEADTXT[c.key] });
      rowsDef.forEach((r, j) => {
        const v = c[r[1]];
        const val = r[1] === 'activityMinutes' ? (v == null ? '—' : v + ' min') : String(v);
        const ry = y + 5 + (j + 1) * 4.4 - 1.3;
        T(cx + 2, ry, p.fit(r[0], 8, false, cw - 4 - p.measure(val, 8.5, true) - 1), { size: 8, color: INK });
        T(cx + cw - 2, ry, val, { size: 8.5, bold: true, align: 'right', color: INK });
      });
    });
    y += 5 + cRows * 4.4 + 1.5;
    cNotes.forEach((l) => { T(L, y + 2.8, l, { size: 7.5, color: MUTED }); y += lh(7.5); });
    y += GAP;

    // ---- timeline draw
    drawOps(p, timelineOps(m, L, y, W, tlH));
    y += tlH + GAP;

    // ---- daily evidence
    T(L, y + 3.8, 'Dagoverzicht', { size: 10, bold: true, color: DARK });
    y += 5;
    if (!data.length) {
      T(L, y + 4, 'Geen inzendingen in deze periode.', { size: 8.5, color: MUTED });
      y += 6;
    } else {
      const cw5 = showMin ? [34, 56, 24, 38, 34] : [38, 74, 32, 42];
      const heads = ['Datum', 'Lescontext (inzendingen)', 'Inzendingen', 'Voor het eerst correct', 'Geschatte activiteitsspanne'];
      p.rect(L, y, W, 5, { fill: TINT });
      let hx = L;
      cw5.forEach((w, i) => { T(hx + 1.5, y + 3.5, p.fit(heads[i], 7.5, true, w - 3), { size: 7.5, bold: true, color: DARK }); hx += w; });
      y += 5;
      const drawRow = (vals, bold, shade) => {
        if (shade) p.rect(L, y, W, ROW, { fill: '#F7F4FF' });
        let rx = L;
        cw5.forEach((w, i) => {
          const s = p.fit(String(vals[i] == null ? '' : vals[i]), 8, bold, w - 3);
          T(rx + (i >= 2 ? w - 1.5 : 1.5), y + ROW - 1.2, s, { size: 8, bold, align: i >= 2 ? 'right' : 'left', color: INK });
          rx += w;
        });
        y += ROW;
      };
      lim.shown.forEach((r, i) => drawRow([r.dateLabel, ctxText(r), r.attempts, r.newlyAccepted, minTxt(r.modelledSeconds)], false, i % 2 === 1));
      if (lim.other) drawRow([otherText(lim.other), 'samengevat', lim.other.attempts, lim.other.newlyAccepted, minTxt(lim.other.modelledSeconds)], true, false);
      p.line(L, y, L + W, y, { stroke: LINE, lineWidth: 0.2 });
    }
    y += GAP;

    // ---- evaluation draw
    if (m.evaluation) {
      p.rect(L, y, W, evH, { fill: TINT, stroke: LINE, lineWidth: 0.2 });
      let ey = y + 3.8;
      evLines.forEach((l) => { T(L + 2, ey, l.s, { size: l.b ? 8.5 : 8, bold: l.b, color: l.b ? DARK : INK }); ey += lh(8); });
      y += evH + GAP;
    }

    // ---- feedback draw
    T(L, y + 3.8, 'Feedback', { size: 10, bold: true, color: DARK });
    let fy = y + 5;
    fbBlocks.forEach((b) => {
      b.text.forEach((l) => { T(L + 2, fy + 3, l, { size: 8.5, bold: true, color: INK }); fy += lh(8.5); });
      b.ev.forEach((l) => { T(L + 2, fy + 2.6, l, { size: 7, color: MUTED }); fy += lh(7); });
      fy += 1;
    });
    planLines.forEach((l) => { T(L + 2, fy + 3, l, { size: 8.5, color: DARK }); fy += lh(8.5); });

    // ---- footer (pinned to bottom)
    let fyy = BOT - footH;
    p.line(L, fyy, L + W, fyy, { stroke: LINE, lineWidth: 0.3 });
    footLines.forEach((l, i) => T(L, fyy + 2 + 2.6 + i * lh(7) - 1, l, { size: 7, color: MUTED }));

    return doc.toBytes();
  }

  function drawOps(p, ops) {
    ops.forEach((o) => {
      if (o.k === 'text') p.text(o.x, o.y, o.s, o.o || {});
      else if (o.k === 'rect') p.rect(o.x, o.y, o.w, o.h, { fill: o.fill, stroke: o.stroke, lineWidth: o.lw });
      else if (o.k === 'line') p.line(o.x1, o.y1, o.x2, o.y2, { stroke: o.stroke, lineWidth: o.lw });
    });
  }

  /* ------------------------------------------------------------------- HTML */

  function svgTimeline(m) {
    const E = DD.util.escapeHtml;
    const W = 186;
    const h = 52;
    const ops = timelineOps(m, 0, 0, W, h);
    const f = (n) => Math.round(n * 100) / 100;
    const body = ops.map((o) => {
      if (o.k === 'rect') {
        return '<rect x="' + f(o.x) + '" y="' + f(o.y) + '" width="' + f(o.w) + '" height="' + f(o.h) + '" fill="' + E(o.fill) + '" stroke="' + E(o.stroke) + '" stroke-width="' + o.lw + '"/>';
      }
      if (o.k === 'line') {
        return '<line x1="' + f(o.x1) + '" y1="' + f(o.y1) + '" x2="' + f(o.x2) + '" y2="' + f(o.y2) + '" stroke="' + E(o.stroke) + '" stroke-width="' + o.lw + '"/>';
      }
      const op = o.o || {};
      const anchor = op.align === 'center' ? 'middle' : op.align === 'right' ? 'end' : 'start';
      return '<text x="' + f(o.x) + '" y="' + f(o.y) + '" font-size="' + f((op.size || 9) * PT) + '" text-anchor="' + anchor + '" fill="' + E(op.color || '#000') + '"' +
        (op.bold ? ' font-weight="bold"' : '') + '>' + E(o.s) + '</text>';
    }).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + h + '" width="' + W + 'mm" height="' + h + 'mm" role="img" aria-label="Oefentijdlijn" font-family="Helvetica, Arial, sans-serif">' + body + '</svg>';
  }

  function renderPrintHtml(m) {
    const u = DD.util;
    const E = u.escapeHtml;
    const cols = visibleColumns(m);
    const showMin = !!m.activity;
    const lim = limitRows(m.daily, 12);
    const stat = (v, l) => '<div class="stat"><b>' + E(v) + '</b><span>' + E(l) + '</span></div>';
    const comp = cols.map((c) => {
      let rows = '<tr><td>Oefendagen</td><th>' + c.practiceDays + '</th></tr>' +
        '<tr><td>Oefeningen geprobeerd (uniek)</td><th>' + c.attempted + '</th></tr>' +
        '<tr><td>Voor het eerst correct</td><th>' + c.newlyAccepted + '</th></tr>';
      if (showMin) rows += '<tr><td>Geschatte activiteitsspanne</td><th>' + (c.activityMinutes == null ? '—' : c.activityMinutes + ' min') + '</th></tr>';
      return '<div class="col"><h3 style="background:' + COLORS[c.key] + ';color:' + HEADTXT[c.key] + '">' + E(c.label) + '</h3><table>' + rows + '</table></div>';
    }).join('');
    const notes = totalsLines(m).map((s) => '<p class="note">' + E(s) + '</p>').join('') +
      (showMin ? '<p class="note">' + E(m.activity.caveat) + '</p>' : '') +
      (lensNote(m) ? '<p class="note">' + E(lensNote(m)) + '</p>' : '');
    let table;
    if (!m.daily.length) table = '<p class="note">Geen inzendingen in deze periode.</p>';
    else {
      const head = '<tr><th>Datum</th><th>Lescontext (inzendingen)</th><th class="r">Inzendingen</th><th class="r">Voor het eerst correct</th>' + (showMin ? '<th class="r">Geschatte activiteitsspanne</th>' : '') + '</tr>';
      const trs = lim.shown.map((r) => '<tr><td>' + E(r.dateLabel) + '</td><td>' + E(ctxText(r)) + '</td><td class="r">' + r.attempts + '</td><td class="r">' + r.newlyAccepted + '</td>' +
        (showMin ? '<td class="r">' + E(minTxt(r.modelledSeconds)) + '</td>' : '') + '</tr>').join('');
      const o = lim.other ? '<tr class="sum"><td>' + E(otherText(lim.other)) + '</td><td>samengevat</td><td class="r">' + lim.other.attempts + '</td><td class="r">' + lim.other.newlyAccepted + '</td>' +
        (showMin ? '<td class="r">' + E(minTxt(lim.other.modelledSeconds)) + '</td>' : '') + '</tr>' : '';
      table = '<table class="daily">' + head + trs + o + '</table>';
    }
    const ev = m.evaluation ? '<section class="eval">' + evalLines(m).map((s, i) => '<p' + (i === 0 ? ' class="b"' : '') + '>' + E(s) + '</p>').join('') + '</section>' : '';
    const fb = '<section><h2>Feedback</h2>' + m.feedback.map((f) => '<p class="b">' + E(f.text_nl) + '</p>' + (f.evidence_nl ? '<p class="ev">' + E(f.evidence_nl) + '</p>' : '')).join('') +
      '<p class="plan">Planningsvraag: ' + E(m.planningPrompt) + '</p></section>';
    const css = '@page { size: A4 portrait; margin: 12mm }' +
      '*{box-sizing:border-box}html,body{margin:0;padding:0}body{font:9pt/1.3 Helvetica,Arial,sans-serif;color:' + INK + ';background:#fff}' +
      '.page{width:186mm;height:273mm;overflow:hidden;position:relative}' +
      'h1{font-size:16pt;margin:0 0 1mm;color:' + INK + '}h2{font-size:10pt;margin:3mm 0 1mm;color:' + DARK + '}.name{font-size:12pt;font-weight:bold;color:' + DARK + ';margin:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
      '.meta{font-size:8.5pt;color:' + MUTED + ';margin:1mm 0;overflow-wrap:anywhere}.caution{background:#FFF6E0;border:.3mm solid ' + AMBER + ';color:' + AMBER + ';font-size:8pt;padding:1.2mm 2mm;margin:1mm 0}' +
      '.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin-top:3mm}.stat{background:' + TINT + ';border:.2mm solid ' + LINE + ';padding:1.5mm 2mm}.stat b{display:block;font-size:15pt;color:' + DARK + '}.stat span{font-size:7pt;color:' + MUTED + '}' +
      '.cols{display:flex;gap:3mm}.col{flex:1;border:.2mm solid ' + LINE + '}.col h3{margin:0;font-size:8.5pt;padding:.8mm 2mm}.col table{width:100%;border-collapse:collapse}.col td,.col th{padding:.5mm 2mm;font-size:8pt;text-align:left}.col th{text-align:right;font-size:8.5pt}' +
      '.note{font-size:7.5pt;color:' + MUTED + ';margin:.6mm 0}.ev{font-size:7pt;color:' + MUTED + ';margin:.3mm 0 .8mm}.b{font-weight:bold;margin:.8mm 0;font-size:8.5pt}.plan{color:' + DARK + ';font-size:8.5pt;margin:1mm 0}' +
      '.daily{width:100%;border-collapse:collapse;font-size:8pt}.daily th{background:' + TINT + ';color:' + DARK + ';text-align:left;padding:.6mm 1.5mm;font-size:7.5pt}.daily td{padding:.5mm 1.5mm}.daily tr:nth-child(even) td{background:#F7F4FF}.r{text-align:right!important}.sum td{font-weight:bold}' +
      '.eval{background:' + TINT + ';border:.2mm solid ' + LINE + ';padding:1mm 2mm;margin-top:3mm}.eval p{margin:.4mm 0;font-size:8pt}.eval p.b{font-size:8.5pt;color:' + DARK + '}' +
      'footer{position:absolute;left:0;right:0;bottom:0;border-top:.3mm solid ' + LINE + ';font-size:7pt;color:' + MUTED + ';padding-top:1mm}footer p{margin:.3mm 0}svg{display:block;max-width:100%}';
    return '<!doctype html>\n<html lang="nl-BE"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + E(m.title) + '</title><style>' + css + '</style></head><body><div class="page">' +
      '<header><h1>' + E(m.title) + '</h1><p class="name">' + E(m.displayName) + '</p>' +
      '<p class="meta">' + E(ctxText2(m)) + '</p>' +
      (m.caution ? '<div class="caution">' + E(m.caution) + '</div>' : '') + '</header>' +
      '<section class="stats">' +
      stat(m.overview.practiceDays, 'Actieve oefendagen') +
      stat(m.overview.isoWeeks, 'ISO-weken met geregistreerde activiteit') +
      stat(m.overview.revisited, 'Oefeningen herbekeken op verschillende dagen') +
      stat(m.overview.acceptedSecondary, 'Voor het eerst correct in beschikbare gegevens (secundair)') + '</section>' +
      '<section><h2>Oefenen tijdens en buiten geplande lesmomenten</h2><div class="cols">' + comp + '</div>' + notes + '</section>' +
      '<section>' + svgTimeline(m) + '</section>' +
      '<section><h2>Dagoverzicht</h2>' + table + '</section>' + ev + fb +
      '<footer><p>' + E(m.copy_nl) + '</p><p>' + E(m.footer.noRank + (m.footer.sourcePeriod ? ' ' + m.footer.sourcePeriod : '')) + '</p></footer>' +
      '</div></body></html>';
  }

  /* --------------------------------------------------------------- filename */

  function filename(m) {
    const u = DD.util;
    const code = u.sanitizeFilenamePart(m.classCode || m.className || 'klas');
    const token = u.sanitizeFilenamePart(m.pseudonymToken || 'x');
    const date = m.generatedDate || u.localDate(m.generatedAt || Date.now());
    return 'leerlingkaart_' + code + '_' + token + '_' + date + '.pdf';
  }

  DD.report = { buildCardModel, renderPdf, renderPrintHtml, filename };
})(globalThis.DD = globalThis.DD || {});

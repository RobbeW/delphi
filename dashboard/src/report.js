/* Effectief leren programmeren - dashboard voor leraren — leerlingkaart (afdrukbare HTML) voor precies één leerling. */
(function (DD) {
  'use strict';

  const U = () => DD.util;
  const PT = 0.3528; // mm per punt
  const arr = (x) => (Array.isArray(x) ? x : []);
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : 0);

  const TITLE = 'Mijn oefenpatroon programmeren';
  const SPAN_LABEL = 'geschatte activiteitsspanne — geen gemeten studietijd';
  const FOOT_1 = 'Inzendingen tonen niet alle leeractiviteiten.';
  const FOOT_2 = 'Geen rangschikking of cijfer.';
  const COPY_NL = 'Buiten lesuren betekent niet noodzakelijk thuis; inzendingen tonen niet alle leeractiviteiten.';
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

    const displayName = clean(student.name || ((student.first_name || '') + ' ' + (student.last_name || '')), 200) || String(sid);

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
    const activityOn = !!(summary.activity && summary.activity.enabled);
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
      totalPracticeDays: arr(pd.total).length,
      totalNewlyAccepted: arr(na.total).length
    };

    // evaluation panel
    let evaluation = null;
    if (ev) {
      const practiceDates = annDate ? arr(pd.total).filter((d) => d >= annDate) : [];
      const after = annDate ? daily.filter((r) => r.date >= annDate).reduce((t, r) => t + r.attempts, 0) : 0;
      evaluation = {
        title: clean(ev.title, 200),
        date: ev.date || '',
        announcedOn: annDate || '',
        announcementKnown: !!annDate,
        practiceDaysAfter: practiceDates.length,
        attemptsAfter: after,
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
      className: clean(cls.display_name || '', 120),
      classCode: clean(cls.class_code || cls.display_name || '', 60),
      window: {
        startDate, endDate, label, periodText, periodShort, generatedShort
      },
      generatedAt,
      generatedDate: u.localDate(generatedAt),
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
      copy_nl: COPY_NL
    };
  }

  /* ---------------------------------------------------------- shared helpers */

  function totalsLines(m) {
    const c = m.comparison;
    const lines = [];
    lines.push(c.totalDistinctAttempted + ' uniek geprobeerd');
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
      lines.push('Aangekondigd ' + u.fmtDate(e.announcedOn) + ' · oefendagen sindsdien: ' + e.practiceDaysAfter + ' · inzendingen: ' + e.attemptsAfter);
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
    const cols = m.comparison.columns;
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
      (showMin ? '<p class="note">' + E(m.activity.caveat) + '</p>' : '');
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
      '.meta{font-size:8.5pt;color:' + MUTED + ';margin:1mm 0;overflow-wrap:anywhere}' +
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
      '</header>' +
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

  DD.report = { buildCardModel, renderPrintHtml };
})(globalThis.DD = globalThis.DD || {});

/* Effectief leren programmeren - dashboard voor leraren — inline SVG-grafieken. Raakt `document` alleen binnen functies. */
(function (DD) {
  'use strict';

  const S = (tag, attrs, ...kids) => DD.util.h('svg:' + tag, attrs, ...kids);
  const nf = new Intl.NumberFormat('nl-BE', { maximumFractionDigits: 0 });
  const num = (n) => nf.format(n || 0);
  const pct = (n, tot) => (tot ? nf.format((100 * n) / tot) : '0');
  const TXT_W = 6.6; // geschatte tekstbreedte per teken bij 12px

  const CTX = {
    inside: { v: '--ctx-inside', nl: 'Tijdens geplande lessen' },
    outside: { v: '--ctx-outside', nl: 'Buiten geplande lesmomenten' },
    unknown: { v: '--ctx-unknown', nl: 'Lescontext onbekend' }
  };
  const HALO = 'paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round';

  /** Basis-SVG: viewBox, responsive, role=img, title + desc. */
  function root(w, hgt, title, desc, extraClass) {
    const id = DD.util.uid('chart');
    const titleEl = S('title', { id: `${id}-t` }, title);
    const descEl = S('desc', { id: `${id}-d` }, desc);
    const svg = S('svg', {
      class: 'chart' + (extraClass ? ' ' + extraClass : ''),
      viewBox: `0 0 ${w} ${hgt}`, width: '100%', style: `max-width:${Math.round(w * 1.15)}px`, preserveAspectRatio: 'xMinYMin meet',
      role: 'img', 'aria-labelledby': `${id}-t ${id}-d`, focusable: 'false'
    }, titleEl, descEl);
    return { svg, id, descEl };
  }

  /** Patronen: diagonale arcering (buiten), stippen (onbekend), grijze arcering (toekomst). */
  function defs(id) {
    return S('defs', null,
      S('pattern', { id: `${id}-hatch`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        S('rect', { width: 2.2, height: 6, style: 'fill:#fff', 'fill-opacity': 0.75 })),
      S('pattern', { id: `${id}-hatchdark`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        S('rect', { width: 2, height: 6, style: 'fill:var(--ink)', 'fill-opacity': 0.55 })),
      S('pattern', { id: `${id}-dots`, width: 5, height: 5, patternUnits: 'userSpaceOnUse' },
        S('circle', { cx: 2.5, cy: 2.5, r: 0.9, style: 'fill:#fff', 'fill-opacity': 0.8 })),
      S('pattern', { id: `${id}-future`, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        S('rect', { width: 7, height: 7, style: 'fill:#F1EFF4' }),
        S('rect', { width: 1.6, height: 7, style: 'fill:#D3CEDB' })));
  }

  /** Gekleurd segment + overlay (buiten = arcering, onbekend = stippen + gestippelde rand). */
  function ctxRect(id, kind, x, y, w, hgt, opacity) {
    if (!(w > 0) || !(hgt > 0)) return [];
    const out = [S('rect', { x, y, width: w, height: hgt, style: `fill:var(${CTX[kind].v})`, 'fill-opacity': opacity == null ? 1 : opacity })];
    if (kind === 'outside') out.push(S('rect', { x, y, width: w, height: hgt, fill: `url(#${id}-hatch)` }));
    if (kind === 'unknown') {
      out.push(S('rect', { x, y, width: w, height: hgt, fill: `url(#${id}-dots)` }));
      out.push(S('rect', { x: x + 0.75, y: y + 0.75, width: Math.max(0, w - 1.5), height: Math.max(0, hgt - 1.5), fill: 'none', style: 'stroke:var(--ink)', 'stroke-width': 1, 'stroke-dasharray': '1.5 2' }));
    }
    return out;
  }

  function legendItems(id, items, x, y, maxW) {
    const g = S('g', { class: 'dd-legend' });
    let cx = x, cy = y;
    for (const it of items) {
      const w = 22 + it.label.length * TXT_W + 14;
      if (cx + w > maxW && cx > x) { cx = x; cy += 20; }
      const sw = S('g', { transform: `translate(${cx},${cy})` });
      if (it.kind === 'ctx') ctxRect(id, it.key, 0, 0, 14, 14).forEach((n) => sw.appendChild(n));
      else it.shape().forEach((n) => sw.appendChild(n));
      sw.appendChild(S('text', { x: 20, y: 11.5 }, it.label));
      g.appendChild(sw);
      cx += w;
    }
    return { g, height: cy - y + 18 };
  }
  const ctxLegend = () => ['inside', 'outside', 'unknown'].map((k) => ({ kind: 'ctx', key: k, label: CTX[k].nl }));

  /* ------------------------------------------------------------------ calendar */
  function calendar(opts) {
    const u = DD.util;
    const days = (opts && opts.days) || [];
    const onDayClick = opts && opts.onDayClick;
    const legend = !opts || opts.legend !== false;
    const byDate = new Map(days.map((d) => [d.date, d]));
    const sorted = days.map((d) => d.date).sort();
    const LABEL_W = 62, CW = 52, CH = 46, GAP = 3, HEAD = 20;
    const W = LABEL_W + 7 * (CW + GAP);
    const weeks = [];
    if (sorted.length) {
      const first = u.addDays(sorted[0], 1 - u.isoWeekday(sorted[0]));
      const last = sorted[sorted.length - 1];
      for (let ws = first; ws <= last; ws = u.addDays(ws, 7)) weeks.push(ws);
    }
    const tot = (d) => (d.isFuture ? 0 : (d.inside || 0) + (d.outside || 0) + (d.unknown || 0));
    const maxTotal = Math.max(1, ...days.map(tot));
    const totIn = u.sum(days.map((d) => d.inside)), totOut = u.sum(days.map((d) => d.outside)), totUnk = u.sum(days.map((d) => d.unknown));
    const desc = sorted.length
      ? `Kalender van ${u.fmtDate(sorted[0])} tot ${u.fmtDate(sorted[sorted.length - 1])}, ${weeks.length} weken. In totaal ${num(totIn + totOut + totUnk)} inzendingen: ${num(totIn)} tijdens geplande lessen, ${num(totOut)} buiten geplande lesmomenten, ${num(totUnk)} met onbekende lescontext. Elke dag heeft een tooltip met details.`
      : 'Kalender zonder dagen: er zijn geen gegevens in de gekozen periode.';
    const gridH = HEAD + Math.max(1, weeks.length) * (CH + GAP);
    const { svg, id } = root(W, gridH + 8, 'Kalender met inzendingen per dag', desc, 'chart-calendar');
    svg.appendChild(defs(id));
    ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'].forEach((n, i) => {
      svg.appendChild(S('text', { x: LABEL_W + i * (CW + GAP) + CW / 2, y: 13, 'text-anchor': 'middle', class: 'dd-muted' }, n));
    });
    if (!weeks.length) svg.appendChild(S('text', { x: W / 2, y: 50, 'text-anchor': 'middle', class: 'dd-muted' }, 'Geen dagen in de gekozen periode.'));
    weeks.forEach((ws, wi) => {
      const y0 = HEAD + wi * (CH + GAP);
      svg.appendChild(S('text', { x: LABEL_W - 8, y: y0 + CH / 2 - 1, 'text-anchor': 'end', class: 'dd-muted' }, 'wk ' + u.isoWeek(ws).slice(-2)));
      svg.appendChild(S('text', { x: LABEL_W - 8, y: y0 + CH / 2 + 12, 'text-anchor': 'end', class: 'dd-muted', style: 'font-size:11px' }, u.fmtDateShort(ws)));
      for (let i = 0; i < 7; i++) {
        const date = u.addDays(ws, i);
        const d = byDate.get(date);
        const g = S('g', { class: 'dd-cell', transform: `translate(${LABEL_W + i * (CW + GAP)},${y0})` });
        if (!d) {
          g.appendChild(S('rect', { width: CW, height: CH, rx: 3, style: 'fill:var(--surface);stroke:var(--line)', 'stroke-width': 1 }));
          g.appendChild(S('text', { x: 4, y: 13, class: 'dd-muted', style: 'font-size:11px' }, String(Number(date.slice(8)))));
          svg.appendChild(g);
          continue;
        }
        const inn = d.inside || 0, out = d.outside || 0, unk = d.unknown || 0, t = inn + out + unk;
        const parts = [];
        if (d.isLessonDay) parts.push('lesdag');
        if (d.isHoliday) parts.push('vrije dag');
        if (d.isEvaluation) parts.push('evaluatiemoment');
        if (d.isAnnouncement) parts.push('aankondiging');
        let label;
        if (d.isFuture) label = `${u.fmtDate(date)}: nog niet bereikt${parts.length ? ' (' + parts.join(', ') + ')' : ''}`;
        else {
          label = `${u.fmtDate(date)}: ${num(inn)} inzendingen tijdens geplande lessen, ${num(out)} buiten geplande lesmomenten`;
          if (unk) label += `, ${num(unk)} met onbekende lescontext`;
          label += `, ${num(d.newlyAccepted)} voor het eerst correct`;
          if (parts.length) label += ` (${parts.join(', ')})`;
          if (d.ambiguousOrder) label += '. Volgorde van de inzendingen is onzeker.';
        }
        g.appendChild(S('title', null, label));
        g.appendChild(S('rect', d.isFuture
          ? { width: CW, height: CH, rx: 3, fill: `url(#${id}-future)` }
          : { width: CW, height: CH, rx: 3, style: `fill:${d.isHoliday ? 'var(--holiday-bg)' : 'var(--surface)'}` }));
        if (!d.isFuture && !d.isHoliday && t > 0) {
          const op = 0.3 + 0.7 * Math.min(1, t / maxTotal);
          const ah = CH - 5; let yy = 5;
          for (const k of ['inside', 'outside', 'unknown']) {
            const v = k === 'inside' ? inn : k === 'outside' ? out : unk;
            if (!v) continue;
            const hh = ah * (v / t);
            ctxRect(id, k, 0, yy, CW, hh, op).forEach((n) => g.appendChild(n));
            yy += hh;
          }
        }
        if (d.isLessonDay) g.appendChild(S('rect', { x: 0, y: 0, width: CW, height: 5, rx: 1.5, style: 'fill:var(--lesson-bg);stroke:var(--ink)', 'stroke-width': 0.8 }));
        g.appendChild(S('rect', {
          width: CW, height: CH, rx: 3, fill: 'none',
          style: d.ambiguousOrder ? 'stroke:var(--mark-ann)' : 'stroke:var(--line)',
          'stroke-width': d.ambiguousOrder ? 2 : 1, 'stroke-dasharray': d.ambiguousOrder ? '4 2' : null
        }));
        g.appendChild(S('text', { x: 4, y: 17, style: `font-size:11px;${HALO}` }, String(Number(date.slice(8)))));
        if (d.isHoliday) g.appendChild(S('text', { x: CW / 2, y: CH / 2 + 8, 'text-anchor': 'middle', class: 'dd-muted' }, 'vrij'));
        else if (!d.isFuture && t > 0) g.appendChild(S('text', { x: CW / 2, y: CH / 2 + 6, 'text-anchor': 'middle', style: `font-weight:600;${HALO}` }, String(t)));
        if (!d.isFuture && d.newlyAccepted > 0) {
          const bw = 14 + String(d.newlyAccepted).length * 7;
          g.appendChild(S('rect', { x: CW - bw - 2, y: CH - 16, width: bw, height: 14, rx: 7, style: 'fill:var(--st-accepted)' }));
          g.appendChild(S('text', { x: CW - 2 - bw / 2, y: CH - 5.5, 'text-anchor': 'middle', style: 'fill:#fff;font-size:11px;font-weight:600' }, '✓' + d.newlyAccepted));
        }
        let mx = CW - 4;
        if (d.isEvaluation) {
          mx -= 7;
          g.appendChild(S('circle', { cx: mx, cy: 11, r: 8, style: 'fill:#fff;stroke:var(--mark-eval)', 'stroke-width': 2 }));
          g.appendChild(S('text', { x: mx, y: 15, 'text-anchor': 'middle', style: 'fill:var(--mark-eval);font-size:11px;font-weight:700' }, 'T'));
          mx -= 12;
        }
        if (d.isAnnouncement) {
          g.appendChild(S('path', { d: `M${mx - 7},19 L${mx},4 L${mx + 7},19 Z`, style: 'fill:var(--mark-ann);stroke:#fff', 'stroke-width': 1 }));
          g.appendChild(S('text', { x: mx, y: 17.5, 'text-anchor': 'middle', style: 'fill:#fff;font-size:11px;font-weight:700' }, 'A'));
        }
        g.appendChild(S('rect', { class: 'dd-cell-focus', width: CW, height: CH, rx: 3 }));
        if (typeof onDayClick === 'function') {
          g.setAttribute('tabindex', '0');
          g.setAttribute('role', 'button');
          g.setAttribute('aria-label', label);
          g.addEventListener('click', () => onDayClick(date));
          g.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); onDayClick(date); }
          });
        }
        svg.appendChild(g);
      }
    });
    if (legend) {
      const items = ctxLegend().concat([
        { label: 'Lesdag', shape: () => [S('rect', { x: 0, y: 0, width: 14, height: 5, style: 'fill:var(--lesson-bg);stroke:var(--ink)', 'stroke-width': 0.8 }), S('rect', { x: 0, y: 5, width: 14, height: 9, style: 'fill:var(--surface);stroke:var(--line)' })] },
        { label: 'Evaluatie (T)', shape: () => [S('circle', { cx: 7, cy: 7, r: 6, style: 'fill:#fff;stroke:var(--mark-eval)', 'stroke-width': 2 })] },
        { label: 'Aankondiging (A)', shape: () => [S('path', { d: 'M0,14 L7,1 L14,14 Z', style: 'fill:var(--mark-ann)' })] },
        { label: 'Volgorde onzeker', shape: () => [S('rect', { x: 1, y: 1, width: 12, height: 12, fill: 'none', style: 'stroke:var(--mark-ann)', 'stroke-width': 2, 'stroke-dasharray': '3 2' })] },
        { label: '✓n = voor het eerst correct', shape: () => [S('rect', { x: 0, y: 0, width: 14, height: 14, rx: 7, style: 'fill:var(--st-accepted)' })] },
        { label: 'Nog niet bereikt', shape: () => [S('rect', { x: 0, y: 0, width: 14, height: 14, fill: `url(#${id}-future)` })] }
      ]);
      const lg = legendItems(id, items, 4, gridH + 10, W);
      svg.appendChild(lg.g);
      svg.setAttribute('viewBox', `0 0 ${W} ${gridH + 10 + lg.height + 4}`);
    }
    return svg;
  }

  /* --------------------------------------------------------------- stackedWeeks */
  function niceStep(max, ticks) {
    const raw = max / ticks;
    const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
    return 10 * p;
  }

  function stackedWeeks(opts) {
    const u = DD.util;
    const weeks = (opts && opts.weeks) || [];
    const unit = (opts && opts.unitLabel_nl) || 'inzendingen';
    const secLabel = (opts && opts.secondaryLabel_nl) || 'actieve leerlingen';
    const legend = !opts || opts.legend !== false;
    const hasSec = weeks.some((w) => w.secondary != null);
    const W = 640, ML = 44, MR = 10, MT = hasSec ? 34 : 18, PH = 200, MB = 40;
    const tot = (w) => (w.inside || 0) + (w.outside || 0) + (w.unknown || 0);
    const maxV = Math.max(1, ...weeks.map(tot));
    const step = niceStep(maxV, 4);
    const top = Math.ceil(maxV / step) * step;
    const PW = W - ML - MR;
    const sum = (k) => u.sum(weeks.map((w) => w[k]));
    const desc = weeks.length
      ? `Gestapelde staafgrafiek van ${weeks.length} weken (${unit}). Totaal ${num(sum('inside') + sum('outside') + sum('unknown'))}: ${num(sum('inside'))} tijdens geplande lessen, ${num(sum('outside'))} buiten geplande lesmomenten, ${num(sum('unknown'))} onbekend.${hasSec ? ` Boven elke staaf staat het aantal ${secLabel}.` : ''}`
      : 'Geen weken om te tonen.';
    const { svg, id } = root(W, MT + PH + MB + 4, `${unit} per week`, desc, 'chart-weeks');
    svg.appendChild(defs(id));
    if (!weeks.length) {
      svg.appendChild(S('text', { x: W / 2, y: MT + PH / 2, 'text-anchor': 'middle', class: 'dd-muted' }, 'Geen gegevens in de gekozen periode.'));
      return svg;
    }
    const Y = (v) => MT + PH - (v / top) * PH;
    for (let v = 0; v <= top + 1e-9; v += step) {
      svg.appendChild(S('line', { x1: ML, x2: W - MR, y1: Y(v), y2: Y(v), class: v === 0 ? 'dd-axis' : 'dd-grid' }));
      svg.appendChild(S('text', { x: ML - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'dd-muted', style: 'font-size:11px' }, num(v)));
    }
    svg.appendChild(S('text', { x: 4, y: 10, class: 'dd-muted', style: 'font-size:11px' }, unit));
    const slot = PW / weeks.length;
    const bw = Math.min(46, slot * 0.7);
    weeks.forEach((w, i) => {
      const cx = ML + slot * i + slot / 2, x = cx - bw / 2;
      const inn = w.inside || 0, out = w.outside || 0, unk = w.unknown || 0, t = inn + out + unk;
      const g = S('g', { class: 'dd-bar' });
      g.appendChild(S('title', null, `${w.label}: ${num(inn)} tijdens geplande lessen, ${num(out)} buiten geplande lesmomenten, ${num(unk)} onbekend (totaal ${num(t)})${w.secondary != null ? `; ${num(w.secondary)} ${secLabel}` : ''}`));
      let yy = Y(0);
      for (const k of ['inside', 'outside', 'unknown']) {
        const v = k === 'inside' ? inn : k === 'outside' ? out : unk;
        if (!v) continue;
        const hh = (v / top) * PH;
        yy -= hh;
        ctxRect(id, k, x, yy, bw, hh).forEach((n) => g.appendChild(n));
        if (hh >= 14) g.appendChild(S('text', { x: cx, y: yy + hh / 2 + 4, 'text-anchor': 'middle', style: 'fill:#fff;font-size:11px;font-weight:600;paint-order:stroke;stroke:rgba(0,0,0,.55);stroke-width:2.5px;stroke-linejoin:round' }, num(v)));
      }
      if (t > 0) g.appendChild(S('text', { x: cx, y: yy - 4, 'text-anchor': 'middle', style: 'font-size:11px;font-weight:600' }, num(t)));
      if (w.secondary != null) {
        g.appendChild(S('circle', { cx: cx - 8, cy: 14, r: 5, style: 'fill:var(--ink)' }));
        g.appendChild(S('text', { x: cx - 1, y: 18, style: 'font-size:12px;font-weight:600' }, num(w.secondary)));
      }
      g.appendChild(S('text', { x: cx, y: MT + PH + 16, 'text-anchor': 'middle', style: 'font-size:11px' }, String(w.label)));
      svg.appendChild(g);
    });
    if (legend) {
      const items = ctxLegend();
      if (hasSec) items.push({ label: `Stip boven staaf: ${secLabel}`, shape: () => [S('circle', { cx: 7, cy: 7, r: 5, style: 'fill:var(--ink)' })] });
      const lg = legendItems(id, items, ML, MT + PH + 26, W);
      svg.appendChild(lg.g);
      svg.setAttribute('viewBox', `0 0 ${W} ${MT + PH + 26 + lg.height + 4}`);
    }
    return svg;
  }

  /* ----------------------------------------------------------------- contextBar */
  function contextBar(opts) {
    const o = opts || {};
    const vals = { inside: o.inside || 0, outside: o.outside || 0, unknown: o.unknown || 0 };
    const total = vals.inside + vals.outside + vals.unknown;
    const label = o.label_nl || 'inzendingen';
    const legend = o.legend !== false;
    const W = 420, BH = 30, X0 = 6, BW = W - 12;
    const desc = total
      ? `Horizontale balk van 100 %: ${['inside', 'outside', 'unknown'].map((k) => `${CTX[k].nl.toLowerCase()} ${num(vals[k])} (${pct(vals[k], total)} %)`).join(', ')}. Totaal ${num(total)} ${label}.`
      : `Geen ${label} in de gekozen periode.`;
    const { svg, id } = root(W, 140, `${label} per lescontext`, desc, 'chart-contextbar');
    svg.appendChild(defs(id));
    svg.appendChild(S('text', { x: X0, y: 14, style: 'font-weight:600' }, `Totaal: ${num(total)} ${label}`));
    if (!total) {
      svg.appendChild(S('rect', { x: X0, y: 24, width: BW, height: BH, rx: 4, style: 'fill:var(--surface);stroke:var(--line)' }));
      svg.appendChild(S('text', { x: W / 2, y: 24 + BH / 2 + 4, 'text-anchor': 'middle', class: 'dd-muted' }, `Geen ${label} in de gekozen periode.`));
      svg.setAttribute('viewBox', `0 0 ${W} ${24 + BH + 8}`);
      return svg;
    }
    let x = X0;
    for (const k of ['inside', 'outside', 'unknown']) {
      const v = vals[k];
      if (!v) continue;
      const w = BW * (v / total);
      const g = S('g', null, S('title', null, `${CTX[k].nl}: ${num(v)} (${pct(v, total)} %) van ${num(total)}`));
      ctxRect(id, k, x, 24, w, BH).forEach((n) => g.appendChild(n));
      const txt = `${num(v)} (${pct(v, total)} %)`;
      if (w >= txt.length * TXT_W + 10) g.appendChild(S('text', { x: x + w / 2, y: 24 + BH / 2 + 4, 'text-anchor': 'middle', style: 'fill:#fff;font-weight:600;paint-order:stroke;stroke:rgba(0,0,0,.6);stroke-width:3px;stroke-linejoin:round' }, txt));
      svg.appendChild(g);
      x += w;
    }
    let yEnd = 24 + BH + 8;
    if (legend) {
      const items = ['inside', 'outside', 'unknown'].map((k) => ({ kind: 'ctx', key: k, label: `${CTX[k].nl}: ${num(vals[k])} (${pct(vals[k], total)} %)` }));
      const lg = legendItems(id, items, X0, yEnd, W);
      svg.appendChild(lg.g);
      yEnd += lg.height + 2;
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${yEnd}`);
    return svg;
  }

  /* --------------------------------------------------------------- distribution */
  function distribution(opts) {
    const o = opts || {};
    const values = (o.values || []).filter((v) => typeof v === 'number' && !Number.isNaN(v)).map((v) => Math.round(v));
    const unit = o.unitLabel_nl || 'waarde';
    const W = 640, ML = 24, MR = 24, MT = 12, PH = 150;
    const { svg, descEl } = root(W, MT + PH + 56, `Verdeling: ${unit}`, '', 'chart-distribution');
    if (!values.length) {
      descEl.textContent = 'Geen leerlingen met een waarde in de gekozen periode.';
      svg.appendChild(S('text', { x: W / 2, y: MT + PH / 2, 'text-anchor': 'middle', class: 'dd-muted' }, 'Geen gegevens in de gekozen periode.'));
      return svg;
    }
    const min = Math.min(...values, 0), max = Math.max(...values);
    const counts = new Map();
    values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
    const maxStack = Math.max(...counts.values());
    const span = Math.max(1, max - min);
    const PW = W - ML - MR;
    const X = (v) => ML + 10 + ((PW - 20) * (v - min)) / span;
    const r = Math.max(2.5, Math.min(7, (PH - 4) / (2 * maxStack), (PW - 20) / span / 2.2));
    const med = DD.util.median(values);
    descEl.textContent = `Puntenwolk met ${values.length} leerlingen (één stip per leerling, zonder namen) voor ${unit}. Laagste waarde ${min}, hoogste ${max}, mediaan ${med == null ? '—' : nf.format(med)}.`;
    const base = MT + PH;
    svg.appendChild(S('line', { x1: ML, x2: W - MR, y1: base, y2: base, class: 'dd-axis' }));
    const tickStep = Math.max(1, Math.ceil(span / 15));
    for (let v = min; v <= max; v += tickStep) {
      svg.appendChild(S('line', { x1: X(v), x2: X(v), y1: base, y2: base + 4, class: 'dd-axis' }));
      svg.appendChild(S('text', { x: X(v), y: base + 18, 'text-anchor': 'middle', style: 'font-size:11px' }, String(v)));
    }
    svg.appendChild(S('text', { x: W / 2, y: base + 36, 'text-anchor': 'middle', class: 'dd-muted' }, unit));
    for (const [v, c] of counts) {
      const g = S('g', null, S('title', null, `${c} ${c === 1 ? 'leerling' : 'leerlingen'}: ${v} (${unit})`));
      for (let i = 0; i < c; i++) g.appendChild(S('circle', { cx: X(v), cy: base - r - i * 2 * r - 1, r: r - 0.5, style: 'fill:var(--brand);stroke:#fff', 'stroke-width': 1 }));
      svg.appendChild(g);
    }
    svg.appendChild(S('text', { x: W - MR, y: base + 52, 'text-anchor': 'end', class: 'dd-muted', style: 'font-size:11px' }, 'Elke stip is één leerling.'));
    return svg;
  }

  /* ------------------------------------------------------------------ dayTimeline */
  function dayTimeline(opts) {
    const u = DD.util;
    const o = opts || {};
    const date = o.date;
    const lessons = o.lessonIntervals || [];
    const attempts = o.attempts || [];
    const clusters = o.clusters || [];
    const legend = o.legend !== false;
    const t0 = u.startOfDay(date);
    const hr = (ms) => (ms - t0) / 3600000;
    let lo = 7, hi = 22;
    const ext = (ms) => { if (ms == null) return; const x = hr(ms); lo = Math.min(lo, Math.floor(x)); hi = Math.max(hi, Math.ceil(x)); };
    lessons.forEach(([s, e]) => { ext(s); ext(e); });
    attempts.forEach((a) => ext(a.ms));
    clusters.forEach((c) => { ext(c.assumedStartMs); ext(c.lastMs); });
    lo = Math.max(0, lo); hi = Math.min(24, Math.max(hi, lo + 1));
    const W = 720, ML = 100, MR = 14, MT = 14;
    const PW = W - ML - MR;
    const X = (ms) => ML + ((Math.min(hi, Math.max(lo, hr(ms))) - lo) / (hi - lo)) * PW;
    const rowL = MT, rowH = 26, rowC = rowL + rowH + 8, rowA = rowC + rowH + 8;
    const axisY = rowA + rowH + 6;
    const nAcc = attempts.filter((a) => a.status === 'accepted').length;
    const desc = `Tijdlijn van ${u.fmtDate(date)} van ${lo}:00 tot ${hi}:00. ${lessons.length} geplande lesinterval(len), ${clusters.length} oefenblok(ken) en ${attempts.length} inzendingen, waarvan ${nAcc} correct.`;
    const { svg, id } = root(W, axisY + 40, `Dagverloop ${u.fmtDate(date)}`, desc, 'chart-daytimeline');
    svg.appendChild(defs(id));
    for (let h = lo; h <= hi; h++) {
      const x = ML + ((h - lo) / (hi - lo)) * PW;
      svg.appendChild(S('line', { x1: x, x2: x, y1: rowL, y2: axisY, class: 'dd-grid' }));
      svg.appendChild(S('text', { x, y: axisY + 15, 'text-anchor': 'middle', style: 'font-size:11px' }, `${String(h).padStart(2, '0')}:00`));
    }
    svg.appendChild(S('line', { x1: ML, x2: W - MR, y1: axisY, y2: axisY, class: 'dd-axis' }));
    svg.appendChild(S('text', { x: ML - 8, y: rowL + rowH / 2 + 4, 'text-anchor': 'end' }, 'Lessen'));
    svg.appendChild(S('text', { x: ML - 8, y: rowC + rowH / 2 + 4, 'text-anchor': 'end' }, 'Oefenblokken'));
    svg.appendChild(S('text', { x: ML - 8, y: rowA + rowH / 2 + 4, 'text-anchor': 'end' }, 'Inzendingen'));
    lessons.forEach(([s, e]) => {
      const x1 = X(s), x2 = X(e);
      svg.appendChild(S('rect', { x: x1, y: rowC - 4, width: Math.max(2, x2 - x1), height: axisY - rowC + 4, style: 'fill:var(--lesson-bg)', 'fill-opacity': 0.5 }));
      svg.appendChild(S('g', null,
        S('title', null, `Geplande les ${u.fmtTime(s)}–${u.fmtTime(e)}`),
        S('rect', { x: x1, y: rowL, width: Math.max(2, x2 - x1), height: rowH, style: 'fill:var(--lesson-bg);stroke:var(--brand)', 'stroke-width': 1 })));
    });
    clusters.forEach((c) => {
      const xa = X(c.assumedStartMs), xf = X(c.firstMs != null ? c.firstMs : c.assumedStartMs), xl = X(c.lastMs);
      const g = S('g', null, S('title', null, `Oefenblok ${u.fmtTime(c.assumedStartMs)}–${u.fmtTime(c.lastMs)} (eerste inzending ${u.fmtTime(c.firstMs)}; gearceerd deel is de aangenomen aanloop vóór de eerste inzending)`));
      g.appendChild(S('rect', { x: xa, y: rowC + 4, width: Math.max(2, xl - xa), height: rowH - 8, rx: 3, style: 'fill:var(--ctx-unknown);stroke:var(--ink)', 'stroke-width': 1 }));
      if (xf > xa) g.appendChild(S('rect', { x: xa, y: rowC + 4, width: xf - xa, height: rowH - 8, rx: 3, fill: `url(#${id}-hatchdark)` }));
      svg.appendChild(g);
    });
    attempts.forEach((a) => {
      const x = X(a.ms), y = rowA + rowH / 2;
      const cl = a.context === 'outside' ? 'buiten geplande lesmomenten' : a.context === 'inside' ? 'tijdens geplande lessen' : 'lescontext onbekend';
      const g = S('g', null, S('title', null, `${u.fmtTime(a.ms)}: ${u.statusLabel(a.status)} (${cl})`));
      if (a.status === 'accepted') g.appendChild(S('circle', { cx: x, cy: y, r: 5, style: 'fill:var(--st-accepted);stroke:#fff', 'stroke-width': 1 }));
      else g.appendChild(S('path', { d: `M${x - 4},${y - 4} L${x + 4},${y + 4} M${x - 4},${y + 4} L${x + 4},${y - 4}`, fill: 'none', style: 'stroke:var(--st-error)', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
      svg.appendChild(g);
    });
    if (legend) {
      const items = [
        { label: 'Geplande les', shape: () => [S('rect', { width: 14, height: 14, style: 'fill:var(--lesson-bg);stroke:var(--brand)' })] },
        { label: 'Oefenblok (gearceerd = aangenomen aanloop)', shape: () => [S('rect', { width: 14, height: 14, style: 'fill:var(--ctx-unknown)' }), S('rect', { width: 14, height: 14, fill: `url(#${id}-hatchdark)` })] },
        { label: 'Correct (cirkel)', shape: () => [S('circle', { cx: 7, cy: 7, r: 5, style: 'fill:var(--st-accepted)' })] },
        { label: 'Fout (kruisje)', shape: () => [S('path', { d: 'M3,3 L11,11 M3,11 L11,3', fill: 'none', style: 'stroke:var(--st-error)', 'stroke-width': 2.2 })] }
      ];
      const lg = legendItems(id, items, 4, axisY + 26, W);
      svg.appendChild(lg.g);
      svg.setAttribute('viewBox', `0 0 ${W} ${axisY + 26 + lg.height + 4}`);
    }
    return svg;
  }

  DD.charts = { calendar, stackedWeeks, contextBar, distribution, dayTimeline };
})(globalThis.DD = globalThis.DD || {});

/* Beweging: merkteken, intro, import-overlay, schuivende navigatie en het onthullen van een scherm
   (kaarten, getallen, kalender, tabelrijen, aandachtspunten, feedback).
   Web Animations API, alleen transform/opacity. Bij prefers-reduced-motion blijft de timing gelijk en wordt elke
   beweging een gewone fade. In een verborgen tabblad of zonder DOM is alles een no-op; de eindtoestand is altijd
   de normale toestand van het element. */
(function (DD) {
  'use strict';

  const FAST = 150, MEDIUM = 260, SLOW = 520;
  const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
  const EASE_STANDARD = 'cubic-bezier(0.2, 0, 0, 1)';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function hidden() {
    return typeof document === 'undefined' || document.hidden;
  }
  function reduced() {
    if (hidden()) return true;
    if (typeof globalThis.matchMedia !== 'function') return false;
    return !!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  const can = (n) => !hidden() && n && typeof n.animate === 'function';
  /** Bij reduced motion: dezelfde timing, maar alleen een fade. */
  const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];
  const motionOr = (keyframes) => (reduced() ? FADE_IN : keyframes);

  function enter(node, { delay = 0, y = 8, duration = MEDIUM } = {}) {
    if (!can(node)) return null;
    return node.animate(motionOr([{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'translateY(0)' }]),
      { duration, delay, easing: EASE_OUT, fill: 'backwards' });
  }
  function stagger(nodes, step = 40, opts = {}) {
    [...nodes].forEach((n, i) => enter(n, { ...opts, delay: (opts.delay || 0) + Math.min(i, 12) * step }));
  }
  function popIn(nodes, { step = 20, delay = 0, max = 30 } = {}) {
    [...nodes].forEach((n, i) => {
      if (!can(n)) return;
      n.animate(motionOr([{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }]),
        { duration: MEDIUM, delay: delay + Math.min(i, max) * step, easing: EASE_OUT, fill: 'backwards' });
    });
  }
  function grow(nodes, { step = 12, delay = 0, axis = 'x' } = {}) {
    [...nodes].forEach((n, i) => {
      if (!can(n)) return;
      n.style.transformOrigin = axis === 'x' ? '0% 50%' : '50% 100%';
      const k = axis === 'x' ? 'scaleX' : 'scaleY';
      n.animate(motionOr([{ transform: `${k}(0)` }, { transform: `${k}(1)` }]),
        { duration: SLOW, delay: delay + Math.min(i, 40) * step, easing: EASE_OUT, fill: 'backwards' });
    });
  }

  /** Telt een getal op, met behoud van een eenheid ("122 min", "55 %", "5 dagen"). Schermlezers krijgen meteen de eindwaarde. */
  const NUMBER = /^(\d{1,6})(\s?(?:min|%|dagen|dag))?$/;
  function countUp(node, { duration = SLOW } = {}) {
    if (!node) return;
    const m = NUMBER.exec(node.textContent.trim());
    if (!m || reduced() || typeof requestAnimationFrame !== 'function') return;
    const to = Number(m[1]), unit = m[2] || '';
    if (!to) return;
    const finalText = node.textContent;
    const hidden = document.createElement('span');
    hidden.className = 'sr-only';
    hidden.textContent = finalText;
    const visible = document.createElement('span');
    visible.setAttribute('aria-hidden', 'true');
    visible.textContent = '0' + unit;
    node.replaceChildren(hidden, visible);
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      visible.textContent = Math.round(to * (1 - (1 - t) ** 3)) + unit;
      if (t < 1 && visible.isConnected) requestAnimationFrame(tick);
      else node.textContent = finalText;
    };
    requestAnimationFrame(tick);
    setTimeout(() => { if (visible.isConnected) node.textContent = finalText; }, duration + 400);
  }

  /** Na elke render; speelt alleen bij een echte inhoudswissel (ander scherm, klas, leerling, toets of export). */
  let lastSignature = null;
  function revealView(main, signature) {
    if (!main || signature === lastSignature) return;
    lastSignature = signature;
    if (hidden()) return;
    enter(main, { y: 10, duration: MEDIUM });
    // Kaarten en signaalkaarten na elkaar
    const cards = [...main.querySelectorAll('.card')].filter((c) => !c.parentElement.closest('.card'));
    stagger(cards, 45, { delay: 60 });
    // Getallen tellen op
    main.querySelectorAll('.stat-value').forEach((el) => countUp(el));
    [...main.querySelectorAll('.signal-table .cell-value')].slice(0, 120).forEach((el) => countUp(el, { duration: MEDIUM * 2 }));
    // Aandachtspunten: tellers en badges springen op
    popIn(main.querySelectorAll('.flag-count'), { step: 50, delay: 120 });
    popIn(main.querySelectorAll('.signal-card .badge, .signal-table .badge'), { step: 15, delay: 300, max: 40 });
    // Tabelrijen schuiven één voor één in
    stagger([...main.querySelectorAll('.signal-table tbody tr')].slice(0, 30), 25, { delay: 120, y: 6 });
    // Kalender: dagen verschijnen, balkjes groeien, A en T springen op
    popIn(main.querySelectorAll('.cal-day:not(.is-blank)'), { step: 12, delay: 150, max: 40 });
    grow(main.querySelectorAll('.cal-bar'), { delay: 450 });
    popIn(main.querySelectorAll('.cal-mark, .cal-solved'), { step: 30, delay: 650 });
    // Feedback schuift van links in, met de merkkleur als rand
    [...main.querySelectorAll('.feedback-item')].forEach((n, i) => {
      if (can(n)) n.animate(motionOr([{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'translateX(0)' }]),
        { duration: MEDIUM, delay: 400 + i * 120, easing: EASE_OUT, fill: 'backwards' });
    });
  }

  /** Kleine bevestiging op een element (bv. een opgeslagen aankondigingsdatum). */
  function pulse(node) {
    if (!can(node) || reduced()) return;
    node.animate([{ boxShadow: '0 0 0 0 rgba(82, 0, 255, .45)' }, { boxShadow: '0 0 0 8px rgba(82, 0, 255, 0)' }], { duration: SLOW, easing: EASE_OUT });
  }

  /* ---------- Merkteken: paarse tegel, stijgende lijn, eindpunt ---------- */
  function brandMark(size = 40, animated = false) {
    const h = DD.util.h;
    const line = h('svg:path', { d: 'M13 42 L24 34 L33 38 L45 22', fill: 'none', stroke: '#C9B8FF', 'stroke-width': 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    const dot = h('svg:circle', { cx: 47, cy: 19, r: 6, fill: '#FFFFFF' });
    const svg = h('svg:svg', { class: 'brand-mark', width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' },
      h('svg:rect', { width: 64, height: 64, rx: 14, fill: '#5200FF' }),
      h('svg:path', { d: 'M13 46 H51', stroke: '#C9B8FF', 'stroke-opacity': 0.4, 'stroke-width': 2 }),
      line, dot);
    if (animated && !hidden() && reduced()) {
      if (line.animate) line.animate(FADE_IN, { duration: 620, delay: 150, easing: EASE_STANDARD, fill: 'backwards' });
      if (dot.animate) dot.animate(FADE_IN, { duration: 420, delay: 700, easing: EASE_OUT, fill: 'backwards' });
    } else if (animated && !hidden()) {
      requestAnimationFrame(() => {
        if (line.getTotalLength && line.animate) {
          const len = line.getTotalLength();
          line.animate([{ strokeDasharray: `${len}`, strokeDashoffset: `${len}` }, { strokeDasharray: `${len}`, strokeDashoffset: '0' }],
            { duration: 620, delay: 150, easing: EASE_STANDARD, fill: 'backwards' });
        }
        if (dot.animate) {
          dot.style.transformBox = 'fill-box';
          dot.style.transformOrigin = 'center';
          dot.animate([{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }],
            { duration: 420, delay: 700, easing: EASE_OUT, fill: 'backwards' });
        }
      });
    }
    return svg;
  }

  /* ---------- Intro bij openen (één keer, overslaanbaar met een toets, klik of bestand) ---------- */
  function launchIntro() {
    if (hidden()) return;
    const h = DD.util.h;
    const title = h('h1', { class: 'intro__title', tabindex: '-1' }, 'Effectief leren programmeren');
    const sub = h('p', { class: 'intro__sub' }, 'dashboard voor leraren');
    const root = h('div', { class: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Effectief leren programmeren - dashboard voor leraren' },
      h('div', { class: 'intro__content' }, brandMark(112, true), title, sub));
    document.body.appendChild(root);
    title.focus({ preventScroll: true });
    [title, sub].forEach((n, i) => n.animate && n.animate(motionOr([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }]),
      { duration: 300, delay: 400 + i * 150, easing: EASE_OUT, fill: 'backwards' }));
    const events = ['keydown', 'pointerdown', 'dragenter', 'drop'];
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      events.forEach((e) => document.removeEventListener(e, close, true));
      root.style.pointerEvents = 'none';
      if (root.animate) root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: EASE_STANDARD, fill: 'forwards' });
      setTimeout(() => { root.remove(); const m = document.getElementById('main'); if (m) m.focus({ preventScroll: true }); }, 280);
    };
    events.forEach((e) => document.addEventListener(e, close, true));
    setTimeout(close, 1800);
  }

  /* ---------- Import-overlay met voortgangsbalk en stippenlader ---------- */
  const splash = (() => {
    let root = null, fill = null, step = null, row = null, openedAt = 0;
    function open(title) {
      close();
      if (typeof document === 'undefined') return;
      const intro = document.querySelector('.intro');
      if (intro) intro.remove();
      const h = DD.util.h;
      openedAt = Date.now();
      fill = h('span', { class: 'splash__fill' });
      step = h('p', { class: 'splash__step', role: 'status', 'aria-live': 'polite' }, 'Archief openen…');
      row = h('div', { class: 'splash__row' }, h('span', { class: 'splash__loader', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')), step);
      const titleEl = h('h2', { class: 'splash__title', tabindex: '-1' }, title || 'Export inlezen');
      const card = h('div', { class: 'splash__card' }, brandMark(48, true), titleEl,
        h('div', { class: 'splash__bar', role: 'progressbar', 'aria-label': 'Voortgang', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill), row);
      root = h('div', { class: 'splash', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Export inlezen' }, h('span', { class: 'splash__accent', 'aria-hidden': 'true' }), card);
      document.body.appendChild(root);
      titleEl.focus({ preventScroll: true });
      if (can(card)) card.animate(motionOr([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'scale(1)' }]), { duration: MEDIUM, easing: EASE_OUT, fill: 'backwards' });
      set(0.05);
    }
    function set(ratio, text) {
      if (!root) return;
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio))})`;
      root.querySelector('.splash__bar').setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      if (text) step.textContent = text;
    }
    /** Vertaalt importer-voortgang {phase, done, total} naar balk en tekst. */
    function update(p) {
      if (!p) return;
      const frac = p.total ? p.done / p.total : 0;
      if (/lezen/.test(p.phase)) set(0.2, 'info.csv lezen…');
      else if (/verwerken/.test(p.phase)) set(0.3, 'Inzendingen verwerken…');
      else if (/controleren/.test(p.phase)) set(0.3 + 0.4 * frac, `Rijen controleren… ${Math.round(frac * 100)} %`);
      else if (/klaar/.test(p.phase)) set(0.75, 'Klassen herkennen…');
    }
    async function finish(text) {
      if (!root) return;
      set(1, text || 'Klaar');
      row.replaceChild(DD.util.h('span', { class: 'splash__check', 'aria-hidden': 'true' }, '✓'), row.firstChild);
      await wait(Math.max(300, 800 - (Date.now() - openedAt)));
      if (!hidden() && root) { root.dataset.leaving = 'true'; await wait(FAST + 20); }
      close();
    }
    function close() { if (root) root.remove(); root = null; }
    return { open, set, update, finish, close };
  })();

  /* ---------- Schuivende pil onder het actieve navigatie-item ---------- */
  let lastIndicator = null;
  function slideIndicator(container, activeSelector) {
    if (!container || typeof container.getBoundingClientRect !== 'function') return;
    container.classList.add('has-indicator');
    let ind = container.querySelector(':scope > .slide-indicator');
    if (!ind) { ind = document.createElement('span'); ind.className = 'slide-indicator'; ind.setAttribute('aria-hidden', 'true'); container.appendChild(ind); }
    const active = container.querySelector(activeSelector);
    if (!active) { ind.style.opacity = '0'; lastIndicator = null; return; }
    const c = container.getBoundingClientRect(), a = active.getBoundingClientRect();
    const next = { x: a.left - c.left + container.scrollLeft, y: a.top - c.top, w: a.width, h: a.height };
    const paint = (p) => { ind.style.width = `${p.w}px`; ind.style.height = `${p.h}px`; ind.style.transform = `translate(${p.x}px, ${p.y}px)`; };
    ind.style.transition = 'none';
    if (lastIndicator && reduced() && (lastIndicator.x !== next.x || lastIndicator.y !== next.y)) {
      // Reduced motion: no slide; the pill fades in at the new item in the same time.
      ind.style.opacity = '0';
      paint(next);
      void ind.offsetWidth;
      ind.style.transition = '';
      ind.style.opacity = '1';
      lastIndicator = next;
      return;
    }
    ind.style.opacity = '1';
    if (lastIndicator && !reduced()) { paint(lastIndicator); void ind.offsetWidth; ind.style.transition = ''; }
    paint(next);
    void ind.offsetWidth;
    ind.style.transition = '';
    lastIndicator = next;
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    let t = null;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { lastIndicator = null; if (DD.app) DD.app.render(); }, 120); });
  }

  DD.motion = { reduced, enter, stagger, popIn, grow, countUp, revealView, pulse, brandMark, launchIntro, splash, slideIndicator, wait };
})(globalThis.DD = globalThis.DD || {});

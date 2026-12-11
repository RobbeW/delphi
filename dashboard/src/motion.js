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
    const max = opts.max || 12;
    [...nodes].forEach((n, i) => enter(n, { ...opts, delay: (opts.delay || 0) + Math.min(i, max) * step }));
  }
  function popIn(nodes, { step = 20, delay = 0, max = 30 } = {}) {
    [...nodes].forEach((n, i) => {
      if (!can(n)) return;
      n.animate(motionOr([{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }]),
        { duration: MEDIUM, delay: delay + Math.min(i, max) * step, easing: EASE_OUT, fill: 'backwards' });
    });
  }
  function grow(nodes, { step = 12, delay = 0, axis = 'x', duration = SLOW } = {}) {
    [...nodes].forEach((n, i) => {
      if (!can(n)) return;
      n.style.transformOrigin = axis === 'x' ? '0% 50%' : '50% 100%';
      const k = axis === 'x' ? 'scaleX' : 'scaleY';
      n.animate(motionOr([{ transform: `${k}(0)` }, { transform: `${k}(1)` }]),
        { duration, delay: delay + Math.min(i, 40) * step, easing: EASE_OUT, fill: 'backwards' });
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

  /** Na elke render; speelt alleen bij een echte inhoudswissel (ander scherm, klas, leerling, toets of export).
      Het scherm rijst 8 px in 260 ms; de onderdelen volgen kort na elkaar en alles staat binnen ongeveer 600 ms. */
  let lastSignature = null;
  function revealView(main, signature) {
    if (!main || signature === lastSignature) return;
    lastSignature = signature;
    if (hidden()) return;
    enter(main, { y: 8, duration: MEDIUM });
    // Kaarten en signaalkaarten na elkaar
    const cards = [...main.querySelectorAll('.card')].filter((c) => !c.parentElement.closest('.card'));
    stagger(cards, 20, { delay: 40 });
    // Getallen tellen op
    main.querySelectorAll('.stat-value').forEach((el) => countUp(el));
    [...main.querySelectorAll('.signal-table .cell-value')].slice(0, 120).forEach((el) => countUp(el, { duration: MEDIUM * 2 }));
    // Aandachtspunten: tellers en badges springen op
    popIn(main.querySelectorAll('.flag-count'), { step: 40, delay: 80 });
    popIn(main.querySelectorAll('.signal-card .badge, .signal-table .badge'), { step: 6, delay: 160, max: 20 });
    // Tabelrijen schuiven één voor één in
    stagger([...main.querySelectorAll('.signal-table tbody tr')].slice(0, 30), 18, { delay: 60, y: 6 });
    // Kalender: dagen verschijnen, balkjes groeien, A en T springen op
    popIn(main.querySelectorAll('.cal-day:not(.is-blank)'), { step: 6, delay: 60, max: 40 });
    grow(main.querySelectorAll('.cal-bar'), { delay: 200, step: 3, duration: MEDIUM });
    popIn(main.querySelectorAll('.cal-mark, .cal-solved'), { step: 8, delay: 280, max: 8 });
    // Feedback schuift van links in, met de merkkleur als rand
    [...main.querySelectorAll('.feedback-item')].forEach((n, i) => {
      if (can(n)) n.animate(motionOr([{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'translateX(0)' }]),
        { duration: MEDIUM, delay: 200 + i * 100, easing: EASE_OUT, fill: 'backwards' });
    });
  }

  /** Kleine bevestiging op een element (bv. een opgeslagen aankondigingsdatum). */
  function pulse(node) {
    if (!can(node) || reduced()) return;
    node.animate([{ boxShadow: '0 0 0 0 rgba(82, 0, 255, .45)' }, { boxShadow: '0 0 0 8px rgba(82, 0, 255, 0)' }], { duration: SLOW, easing: EASE_OUT });
  }

  /* ---------- Merkteken: oefenkalender ----------
     Een kalenderkaart met paarse kop en een omlijnde toetsdag, drie gespreide oefendagen en een witte accentstip.
     Opbouw: kaart, oefendag, oefendag, oefendag, stip (400 ms elk, 130 ms na elkaar; de stip landt na ongeveer 1,04 s).
     Kleuren via klassen, zodat ze uit de tokens in styles.css komen. */
  const CAL_COLS = [9.5, 21.5, 33.5, 45.5], CAL_ROWS = [27, 41];
  const CAL_PRACTICE = [[0, 0], [0, 2], [1, 1]], CAL_TEST = [1, 3];
  const POP = [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.18)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }];
  const POP_CARD = [{ transform: 'scale(0.4)', opacity: 0 }, { transform: 'scale(1.06)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }];

  function brandMark(size = 40, animated = false) {
    const h = DD.util.h;
    const cell = (r, c, cls) => h('svg:rect', { class: cls, x: CAL_COLS[c], y: CAL_ROWS[r], width: 9, height: 9, rx: 2.5 });
    const empty = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      if (!CAL_PRACTICE.some(([pr, pc]) => pr === r && pc === c) && !(CAL_TEST[0] === r && CAL_TEST[1] === c)) empty.push(cell(r, c, 'bm-day'));
    }
    // De toetsdag is een omlijnde cel, zoals de toetsrand in de oefenkalender van de app; ze hoort bij de kaart.
    const card = h('svg:g', { class: 'bm-cardgroup' },
      h('svg:rect', { class: 'bm-card', x: 5, y: 7, width: 54, height: 50, rx: 10 }),
      h('svg:path', { class: 'bm-head', d: 'M5 17 A10 10 0 0 1 15 7 H49 A10 10 0 0 1 59 17 V20 H5 Z' }),
      empty,
      h('svg:rect', { class: 'bm-test', x: CAL_COLS[CAL_TEST[1]] + 0.75, y: CAL_ROWS[CAL_TEST[0]] + 0.75, width: 7.5, height: 7.5, rx: 2 }));
    const practice = CAL_PRACTICE.map(([r, c]) => cell(r, c, 'bm-practice'));
    // Accent: een witte stip op de hoek van de kaart, met een inktrand die haar ook op een lichte achtergrond zichtbaar houdt.
    const dot = h('svg:circle', { class: 'bm-dot', cx: 55.5, cy: 10.5, r: 5 });
    const svg = h('svg:svg', { class: 'brand-mark', width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' },
      card, practice, dot);
    if (animated && !hidden()) {
      [card, ...practice, dot].forEach((n, i) => {
        if (typeof n.animate !== 'function') return;
        n.style.transformBox = 'fill-box';
        n.style.transformOrigin = 'center';
        n.animate(motionOr(i === 0 ? POP_CARD : POP), { duration: 400, delay: 120 + i * 130, easing: EASE_OUT, fill: 'backwards' });
      });
    }
    return svg;
  }

  /* ---------- Intro bij openen ----------
     Eén keer per tabbladsessie: het script in <head> (index.template.html) zet de vlag in sessionStorage en de klasse
     dd-launch-pending, die de pagina verbergt tot de intro er staat. Nooit in een verborgen tabblad. Een toets,
     klik, scroll of sleep sluit de intro meteen. De pagina erachter is inert zolang de intro staat; laden, opslaan
     en invoer lopen gewoon door. */
  const LAUNCH_PENDING = 'dd-launch-pending', LAUNCH_HOLD = 1350, LAUNCH_FADE = 240;
  const LAUNCH_SKIP = ['keydown', 'pointerdown', 'wheel', 'dragenter', 'drop'];
  let closeIntro = null;

  /** Geeft true terug als de intro getoond wordt. */
  function launchIntro() {
    if (typeof document === 'undefined') return false;
    const html = document.documentElement;
    if (!html.classList.contains(LAUNCH_PENDING)) return false;
    if (hidden() || !document.body) { html.classList.remove(LAUNCH_PENDING); return false; }
    const h = DD.util.h;
    const title = h('p', { class: 'intro__title' }, 'Effectief leren programmeren');
    const root = h('div', { class: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Effectief leren programmeren' },
      h('div', { class: 'intro__content' }, brandMark(112, true), title));
    const inerted = [...document.body.children].filter((n) => n.tagName !== 'SCRIPT' && !n.inert);
    inerted.forEach((n) => { n.inert = true; });
    document.body.appendChild(root);
    html.classList.remove(LAUNCH_PENDING);
    if (title.animate) title.animate(motionOr([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }]),
      { duration: SLOW, delay: 340, easing: EASE_OUT, fill: 'backwards' });

    let closed = false;
    const onSkip = () => close(false);
    const onVisibility = () => { if (document.hidden) close(true); };
    const timer = setTimeout(onSkip, LAUNCH_HOLD);
    function close(immediate) {
      if (closed) return;
      closed = true;
      closeIntro = null;
      clearTimeout(timer);
      LAUNCH_SKIP.forEach((e) => globalThis.removeEventListener(e, onSkip, true));
      document.removeEventListener('visibilitychange', onVisibility);
      // De pagina is meteen weer bruikbaar; de fade houdt niets tegen. De focus blijft waar de gebruiker hem zette.
      inerted.forEach((n) => { n.inert = false; });
      root.style.pointerEvents = 'none';
      if (immediate || typeof root.animate !== 'function') { root.remove(); return; }
      root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LAUNCH_FADE, easing: EASE_STANDARD, fill: 'forwards' });
      setTimeout(() => root.remove(), LAUNCH_FADE + 40);
    }
    closeIntro = close;
    LAUNCH_SKIP.forEach((e) => globalThis.addEventListener(e, onSkip, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    return true;
  }

  /* ---------- Import-overlay met voortgangsbalk en stippenlader ---------- */
  const splash = (() => {
    let root = null, fill = null, step = null, row = null, openedAt = 0;
    function open(title) {
      close();
      if (typeof document === 'undefined') return;
      if (closeIntro) closeIntro(true);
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
      const main = document.getElementById('main');
      if (main) main.setAttribute('aria-busy', 'true');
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
    function close() {
      if (root) root.remove();
      root = null;
      const main = typeof document !== 'undefined' && document.getElementById('main');
      if (main) main.removeAttribute('aria-busy');
    }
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
    // Gemeten vanaf de binnenkant van de rand: de pil staat absoluut binnen de padding-box van de lijst.
    const next = { x: a.left - c.left - container.clientLeft + container.scrollLeft, y: a.top - c.top - container.clientTop, w: a.width, h: a.height };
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

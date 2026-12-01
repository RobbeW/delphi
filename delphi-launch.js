/* Project Delphi - launch mark (Python, the serpent of Delphi).
   Load in <head> after delphi-launch.css. Shows once per tab session, never in a hidden tab.
   Any key, pointer press, wheel or drag-and-drop skips it at once. The page behind is inert
   while it shows; scripts, data loading and saving keep running. */
(function () {
  "use strict";

  var KEY = "delphi-launch-shown";
  var HOLD = 1300;
  var FADE = 240;
  var SAFETY = 3000;
  var SKIP_EVENTS = ["keydown", "pointerdown", "wheel", "dragenter", "drop"];
  var SVG = "http://www.w3.org/2000/svg";
  var root = document.documentElement;

  function alreadyShown() {
    try {
      if (window.sessionStorage.getItem(KEY) === "1") {
        return true;
      }
      window.sessionStorage.setItem(KEY, "1");
      return false;
    } catch (error) {
      // Without session storage the launch could repeat on every page; skip it instead.
      return true;
    }
  }

  if (document.visibilityState === "hidden" || alreadyShown()) {
    return;
  }

  root.classList.add("delphi-launch-pending");
  var safety = window.setTimeout(function () {
    root.classList.remove("delphi-launch-pending");
  }, SAFETY);

  function svg(tag, attrs) {
    var node = document.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (name) {
      node.setAttribute(name, attrs[name]);
    });
    return node;
  }

  function buildMark() {
    var mark = svg("svg", {
      "class": "delphi-launch__mark",
      viewBox: "0 0 96 96",
      "aria-hidden": "true",
      focusable: "false"
    });
    mark.appendChild(svg("path", { "class": "delphi-launch__coil", d: "M64 24 C54 12 30 14 31 32" }));
    mark.appendChild(svg("path", { "class": "delphi-launch__coil", d: "M31 32 C33 48 63 42 65 60" }));
    mark.appendChild(svg("path", { "class": "delphi-launch__coil", d: "M65 60 C67 80 38 84 30 70" }));
    mark.appendChild(svg("circle", { "class": "delphi-launch__eye", cx: "66", cy: "25", r: "4.5" }));
    return mark;
  }

  function mount() {
    window.clearTimeout(safety);
    if (!document.body || document.visibilityState === "hidden") {
      root.classList.remove("delphi-launch-pending");
      return;
    }

    var overlay = document.createElement("div");
    overlay.className = "delphi-launch";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Project Delphi");

    var content = document.createElement("div");
    content.className = "delphi-launch__content";
    var title = document.createElement("p");
    title.className = "delphi-launch__title";
    title.textContent = "Project Delphi";
    content.appendChild(buildMark());
    content.appendChild(title);
    overlay.appendChild(content);

    var inerted = [];
    Array.prototype.forEach.call(document.body.children, function (node) {
      if (node.tagName !== "SCRIPT" && !node.inert) {
        node.inert = true;
        inerted.push(node);
      }
    });
    var previousFocus = document.activeElement;

    document.body.appendChild(overlay);
    root.classList.remove("delphi-launch-pending");

    var closed = false;
    var timer = window.setTimeout(function () { close(false); }, HOLD);

    function onSkip() { close(false); }
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        close(true);
      }
    }

    function close(immediate) {
      if (closed) {
        return;
      }
      closed = true;
      window.clearTimeout(timer);
      SKIP_EVENTS.forEach(function (type) {
        window.removeEventListener(type, onSkip, true);
      });
      document.removeEventListener("visibilitychange", onVisibility);

      // Give the page back right away; the fade-out never blocks input.
      inerted.forEach(function (node) { node.inert = false; });
      if (previousFocus && previousFocus !== document.body && document.contains(previousFocus)
        && typeof previousFocus.focus === "function") {
        previousFocus.focus({ preventScroll: true });
      }

      if (immediate) {
        overlay.remove();
        return;
      }
      overlay.classList.add("is-leaving");
      window.setTimeout(function () { overlay.remove(); }, FADE + 40);
    }

    SKIP_EVENTS.forEach(function (type) {
      window.addEventListener(type, onSkip, { capture: true, passive: true });
    });
    document.addEventListener("visibilitychange", onVisibility);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  } else {
    mount();
  }
})();

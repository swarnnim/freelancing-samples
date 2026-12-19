// COPY — canonical source is ../shared/tier-routing.js (round7-3d-render/shared/).
// Kept in sync with the canonical file; edit the canonical copy first, then
// re-copy here. This copy exists because homepage/index.html is served at the
// site root, so its "./shared/tier-routing.js" import resolves to
// <site-root>/shared/tier-routing.js (i.e. this file when homepage/ is deployed
// to root). Do NOT change the import to ../shared/ — that would resolve above
// the site root on deploy and 404.
// tier-routing.js — Round 7 shared tier routing (Action 5, Gemini budget governs).
// Vanilla, no dependencies, no Three import. Used by the WebGL pages
// (homepage, innovator/*) BEFORE any Three.js code loads.
//
// Tiers (Gemini strict budget, shared/perf-budget.md):
//   Tier 1 — full 3D: desktop / capable mobile. DPR min(dpr,2) desktop, 1.5 phone.
//   Tier 2 — reduced 3D: low-end-but-WebGL2-capable. DPR <= 1.5, particles halved,
//            shadows off, 3D chunk still deferred after first paint.
//   Tier 3 — NO WebGL: static hero + CSS 3D tilt. Triggered by ANY of:
//            prefers-reduced-motion, saveData, hardwareConcurrency <= 2,
//            deviceMemory <= 2, or no WebGL2 context.
//   Tier 3 is a routing decision, not a failure: the poster/CSS hero is the
//   LCP element and must read complete without JavaScript 3D.
//
// Budget constants (gzipped unless noted):
export var TIER_BUDGETS = {
  htmlCssCoreJs: { tier1: 65 * 1024, tier3: 45 * 1024 },   // KB gz
  deferred3dChunk: 195 * 1024,                             // KB gz, dynamic import
  assets3d: { desktop: 350 * 1024, mobile: 200 * 1024 },   // target <120 KB procedural
  total: { desktop: 1.2 * 1024 * 1024, mobile: 850 * 1024, tier3: 350 * 1024 },
  drawCalls: { desktop: 20, mobile: 12 },
  triangles: { desktop: 25000, mobile: 10000 },
  dpr: { desktop: 2, phone: 1.5, degraded: 1.0 },
  fps: { desktop: 60, mobileMin: 50, degradeBelow: 38, degradeSustainMs: 2000 },
  lcp: { desktop: 1600, mobile: 2200 },                    // ms
  inp: { desktop: 100, mobile: 150 },                      // ms
  cls: { desktop: 0.02, mobile: 0.05 }
};

export function isReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isSaveData() {
  try {
    return !!(navigator.connection && navigator.connection.saveData);
  } catch (e) { return false; }
}

// WebGL2 only — WebGL1 is NOT enough for Round 7 (Gemini budget: no-WebGL2
// routes to Tier 3). A throwaway context, released at once.
export function webgl2OK() {
  try {
    var c = document.createElement('canvas');
    var gl = c.getContext('webgl2');
    if (!gl) return false;
    var lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch (e) { return false; }
}

// Route the device to a tier. Returns { tier: 1|2|3, reasons: [strings] }.
// Tier 3 triggers are OR-ed: any single one routes to static.
export function routeTier() {
  var reasons = [];
  if (isReducedMotion()) reasons.push('prefers-reduced-motion');
  if (isSaveData()) reasons.push('save-data');
  try {
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2)
      reasons.push('hardwareConcurrency<=' + navigator.hardwareConcurrency);
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2)
      reasons.push('deviceMemory<=' + navigator.deviceMemory + 'GB');
  } catch (e) { /* navigator fields unavailable — ignore */ }
  if (!webgl2OK()) reasons.push('no-webgl2');
  if (reasons.length) return { tier: 3, reasons: reasons };
  // Tier 2: capable of WebGL2 but weak — small viewport + coarse pointer is
  // the cheap proxy (GPU-name guess lives in adaptive-quality.js).
  var smallPhone = typeof window !== 'undefined' &&
    window.innerWidth < 640 &&
    window.matchMedia('(pointer: coarse)').matches;
  if (smallPhone) return { tier: 2, reasons: ['small-coarse-viewport'] };
  return { tier: 1, reasons: [] };
}

// Deferred 3D load: dynamic import after first paint — requestIdleCallback
// with a 300 ms setTimeout fallback (Gemini budget). Never blocks LCP.
export function scheduleAfterFirstPaint(fn) {
  if (typeof window === 'undefined') { fn(); return; }
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(function () { fn(); }, { timeout: 300 });
  } else {
    setTimeout(fn, 300);
  }
}

// Tier-3 static hero: mark the document, show the poster/CSS scene
// (pages key their fallback off html.no-webgl / html.tier-3), and enable
// CSS 3D tilt on [data-tilt] elements so the static hero still has depth.
// Call instead of booting WebGL. Returns the tier object for logging.
export function applyTier3Static(tier) {
  var root = document.documentElement;
  root.classList.add('tier-3');
  root.classList.add('no-webgl');
  try {
    var els = document.querySelectorAll('[data-tilt]');
    for (var i = 0; i < els.length; i++) enableCssTilt(els[i]);
  } catch (e) { /* tilt is decorative — never block the static hero */ }
  if (typeof console !== 'undefined' && tier && tier.reasons) {
    console.info('[tier] Tier 3 static hero — ' + tier.reasons.join(', '));
  }
  return tier;
}

// Pointer-driven CSS 3D tilt (transform-only, no WebGL, no rAF loop).
// Disabled under reduced motion (Tier 3 already implies it, but the guard
// keeps this safe if called directly).
export function enableCssTilt(el) {
  if (!el || isReducedMotion()) return;
  var MAX = 7; // degrees — subtle, never motion-sickness territory
  el.style.transformStyle = 'preserve-3d';
  el.style.willChange = 'transform';
  el.addEventListener('pointermove', function (e) {
    var r = el.getBoundingClientRect();
    var dx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
    var dy = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
    el.style.transform = 'perspective(900px) rotateY(' + (dx * MAX).toFixed(2) +
      'deg) rotateX(' + (-dy * MAX).toFixed(2) + 'deg)';
  }, { passive: true });
  el.addEventListener('pointerleave', function () { el.style.transform = ''; }, { passive: true });
}

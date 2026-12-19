// adaptive-quality.js — Round 7 shared adaptive quality (vanilla, no framework, no Three import).
// Implements Learning Lane 1 / Finding 5 (Cycle 1) + Finding 6 (Cycle 2, v2 below).
// Action 5 (19 Dec 2026): the GEMINI strict budget governs (shared/perf-budget.md);
// this module enforces its runtime half — DPR caps and the <38 FPS sustained
// degrade (DPR -> 1.0, transmissive materials -> transparent alpha via
// opts.onDegrade). Tier 3 never reaches this module: tier-routing.js routes
// those devices to the static hero before any WebGL is created.
// Cycle 1:
//  - 3-tier quality presets (high / medium / low) with boot-crash auto-step-down
//    via a localStorage in-flight marker, cleared after 3 healthy frames.
//  - Pause rendering off-screen: IntersectionObserver on the canvas +
//    document visibilitychange. start()/stop() control the loop.
//  - Callers must await renderer.compileAsync(scene, camera) before reveal.
// Cycle 2 v2 (extends Cycle 1 — do NOT rewrite from scratch):
//  - GPU-name first guess: guessTierFromGpu() reads UNMASKED_RENDERER_WEBGL from
//    a throwaway WebGL2 context (released at once) and picks the starting tier.
//  - Silent calibration: calibrateOnLiveScene() skips the first 2 s, averages
//    three 1-second FPS samples on the live scene, steps down once per bad
//    sample (<50 fps), persists the settled tier + GPU name.
//  - p90-window step-down REPLACES the pure-EMA scaler: judge frames one second
//    at a time on the 90th-percentile frame; p90 > budget x 1.2 steps one DPR
//    rung down (0.25 steps to minDpr, capped by a maxPixels budget); the next
//    window must improve mean frame time >= 10% or the step is undone and the
//    phase becomes 'cpu-bound' (stop lowering DPR — cut draw calls / shadows).
//    Step up only after 5 s on target.
//  - Halve-canvas diagnostic: halveCanvasDiagnostic() halves the canvas, measures
//    FPS before/after, restores it — FPS doubling+ means GPU/fill-bound, little
//    change means CPU-bound (decides DPR cut vs draw-call cut).
//
// Implementation choice (Cycle 2 F6, evaluated): three ships AdaptiveDpr.js
// (examples/jsm/utils) and @zkmake/three-quality implements the same p90 +
// CPU-bound-undo logic. Round 7 stays hand-rolled here: zero dependencies, no
// npm/bundler in staging, and the logic below mirrors the package's. Re-evaluate
// if a bundler lands or the scaler needs R3F parity.
//
// HDR / bloom guard (Finding 5, commented — apply if/when a bloom pass lands):
//   clamp any HDR shader output below 65000.0 — iOS half-float RGBA16F ceiling
//   is 65504; above it values overflow to Infinity/NaN = permanent black tiles
//   in bloom targets. e.g. in a custom shader: color = min(color, vec3(65000.0));
//
// Usage:
//   import { createAdaptiveQuality, guessTierFromGpu } from '../shared/adaptive-quality.js';
//   const gpu = guessTierFromGpu();            // before first render — no quality pop
//   const aq = createAdaptiveQuality(renderer, { canvas, targetMs: 16.7, initialTier: gpu.tier, onPauseChange });
//   aq.markBootStart();                        // before building heavy shaders/geometry
//   await renderer.compileAsync(scene, camera);
//   aq.start();                                // begins observation + frame-time tracking
//   aq.calibrateOnLiveScene();                 // silent title-screen calibration (optional)
//   // inside your frame loop, every frame:
//   aq.frame(frameMs);                         // pass the real frame delta in ms
//   // on teardown:
//   aq.dispose();                              // clears marker + observers; call renderer.dispose() too
//
// NOTE: this module never imports Three — it only calls renderer.getPixelRatio /
// setPixelRatio, so it works with any module build (r186/r187) and any loader.

export function isMobileViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

export function isReducedMotion() {
  return typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// --- Cycle 2 F6(a): GPU-name first guess -------------------------------------
// Throwaway WebGL2 context, read the renderer string, release at once.
// The name is a hint only — browsers may report a generic name (fingerprinting);
// empty name falls back to medium. Tiers: 0 = high, 1 = medium, 2 = low.
export function guessTierFromGpu() {
  var gpu = '', tier = 1, reason = 'empty-name';
  try {
    var c = document.createElement('canvas');
    var gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) {
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext(); // release the throwaway context at once
    }
  } catch (e) { /* no WebGL at all — caller falls back via webglOK() */ }
  var name = gpu.toLowerCase();
  if (!gpu) { tier = 1; reason = 'empty-name'; }
  else if (/swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(name)) {
    tier = 2; reason = 'software-renderer';
  }
  else if (/adreno\s*[34]|mali-t|powervr\s*sgx/i.test(name)) {
    tier = 2; reason = 'old-phone-gpu';
  }
  else if (/intel.*(hd|uhd)/i.test(name)) {
    // Intel HD/UHD: medium only at <=1366x768, else low.
    tier = (window.innerWidth <= 1366 && window.innerHeight <= 768) ? 1 : 2;
    reason = 'intel-hd-uhd';
  }
  else if (/iris|adreno|mali|powervr|apple|integrated/i.test(name)) {
    tier = 1; reason = 'integrated-or-mobile';
  }
  else { tier = 0; reason = 'discrete-or-unknown-desktop'; }
  return { tier: tier, tierName: ['high', 'medium', 'low'][tier], gpu: gpu, reason: reason };
}

// --- Cycle 2 F6(d) / F7(d): halve-canvas CPU-vs-GPU diagnostic ----------------
// measureFps(durationMs, cb) is caller-supplied (counts rAF ticks over the
// window). Halves the drawing buffer, measures, restores, reports the verdict.
// FPS doubling or more = GPU/fill-bound (cut pixels); little change = CPU-bound
// (cut draw calls / JS work). Call from ?diag=halve in dev only.
export function halveCanvasDiagnostic(renderer, measureFps, done) {
  var w = renderer.domElement.clientWidth || 800;
  var h = renderer.domElement.clientHeight || 600;
  measureFps(2000, function (before) {
    try { renderer.setSize(Math.max(2, Math.floor(w / 2)), Math.max(2, Math.floor(h / 2)), false); } catch (e) {}
    measureFps(2000, function (after) {
      try { renderer.setSize(w, h, false); } catch (e) {}
      var gpuBound = after >= before * 1.8;
      done({
        beforeFps: before, afterFps: after,
        verdict: gpuBound ? 'gpu/fill-bound — cut pixels/DPR' : 'cpu-bound — cut draw calls / JS work'
      });
    });
  });
}

export function createAdaptiveQuality(renderer, opts) {
  opts = opts || {};
  var targetMs = opts.targetMs || 16.7;          // 60fps; pass 33.3 for a 30fps target
  var canvas = opts.canvas || renderer.domElement;
  var onPauseChange = opts.onPauseChange || null; // fn(paused:boolean)
  var storageKey = opts.storageKey || 'r7-aq-boot';
  var maxDprMobile = opts.maxDprMobile || 1.5;   // Finding 2 budget: DPR <= 1.5 mobile
  var maxDprDesktop = opts.maxDprDesktop || 2;
  var mobile = isMobileViewport();
  var tierMax = mobile ? maxDprMobile : maxDprDesktop;
  var minDpr = opts.minDpr || 0.55;
  var maxPixels = opts.maxPixels || 2073600;     // ~1920x1080 budget; big monitors get a lower ratio

  // --- Starting tier: GPU guess vs boot-crash evidence — worse of the two wins.
  var gpuGuess = (opts.initialTier !== undefined)
    ? { tier: opts.initialTier, gpu: '', reason: 'caller-supplied' }
    : guessTierFromGpu();
  var tier = 0;
  var tierKey = storageKey + '-tier';
  var calibKey = storageKey + '-calibrated';
  try {
    if (window.localStorage.getItem(storageKey) === 'in-flight') {
      tier = Math.min(2, parseInt(window.localStorage.getItem(tierKey) || '0', 10) + 1);
      window.localStorage.setItem(tierKey, String(tier));
    }
    // A settled calibration from a previous visit beats the fresh guess.
    var prev = window.localStorage.getItem(calibKey);
    if (prev) {
      var settled = JSON.parse(prev);
      if (settled && typeof settled.tier === 'number') tier = Math.max(tier, settled.tier);
    }
  } catch (e) { /* storage unavailable (private mode) — stay on guess */ }
  tier = Math.max(tier, gpuGuess.tier);
  var TIER_DPR = [tierMax, Math.max(1, tierMax * 0.75), 1];
  var tierCap = TIER_DPR[tier];

  // --- Action 5 (Gemini budget): sustained low-FPS degrade ------------------
  // If mean FPS < 38 for > 2 s, degrade ONCE: DPR -> 1.0 and tell the scene
  // (opts.onDegrade) to swap transmissive materials to transparent alpha.
  // No full-res bloom exists to cut (bloom is OFF, always). The scene owns
  // the material swap; this module only owns the DPR cut + the signal.
  var onDegrade = opts.onDegrade || null;
  var degraded = false;
  var lowFpsSince = 0;             // performance.now() when the low run started
  var DEGR_FPS = 38, DEGR_MS = 2000;

  function degrade(reason) {
    if (degraded) return;
    degraded = true;
    phase = 'degraded';
    dpr = 1.0; applyDpr();
    try { window.localStorage.setItem(tierKey, '2'); } catch (e) {}
    if (typeof console !== 'undefined') console.info('[aq] degraded: ' + reason + ' — DPR -> 1.0, transmission -> alpha');
    if (onDegrade) { try { onDegrade({ reason: reason, dpr: 1.0, transmission: 'alpha' }); } catch (e) {} }
  }

  // --- Frame-time state ------------------------------------------------------
  var ALPHA = 0.12;                 // EMA smoothing (HUD only now — scaling is p90)
  var ema = targetMs;
  var frameCount = 0;
  var healthyFrames = 0;
  var dpr = Math.min(window.devicePixelRatio || 1, tierCap);
  var appliedDpr = dpr;
  var paused = false;
  var observedVisible = true;       // IntersectionObserver state
  var docVisible = !document.hidden;
  var phase = 'steady';             // 'steady' | 'calibrating' | 'cpu-bound'

  // --- Cycle 2 F6(c): p90-window step-down with CPU-bound undo ---------------
  var win = [];                     // frame times (ms) in the current 1 s window
  var winStart = (typeof performance !== 'undefined') ? performance.now() : 0;
  var pendingCheck = null;          // { meanBefore, dprBefore } — awaiting improvement proof
  var timeOnTargetMs = 0;

  // --- Cycle 2 F6(b): silent calibration state -------------------------------
  var calibrating = false;
  var calibStart = 0;
  var calibWindows = 0;             // good 1 s windows so far (need 3)
  var calibWin = [];                // frame times in the current calibration window
  var calibWinStart = 0;

  function applyDpr() {
    // maxPixels cap: dpr is also limited so w*h*dpr^2 stays inside the budget.
    var cw = (canvas && canvas.clientWidth) || 800;
    var ch = (canvas && canvas.clientHeight) || 600;
    var pixelCap = Math.sqrt(maxPixels / Math.max(1, cw * ch));
    appliedDpr = Math.min(dpr, pixelCap);
    renderer.setPixelRatio(appliedDpr);
  }
  applyDpr();

  function setTier(n) {
    tier = Math.max(0, Math.min(2, n));
    tierCap = TIER_DPR[tier];
    if (dpr > tierCap) { dpr = tierCap; applyDpr(); }
    try { window.localStorage.setItem(tierKey, String(tier)); } catch (e) {}
  }

  function markBootStart() {
    try { window.localStorage.setItem(storageKey, 'in-flight'); } catch (e) {}
    healthyFrames = 0;
  }
  function clearBootMarker() {
    try {
      window.localStorage.removeItem(storageKey);
      window.localStorage.setItem(tierKey, String(tier));
    } catch (e) {}
  }

  // Silent title-screen calibration: ignore the first 2 s (shader compile /
  // scene build), then average three 1-second FPS samples on the live scene;
  // below 50 fps step one tier down and measure again. Persists the settled
  // tier + GPU name for the next visit. Arm after aq.start().
  function calibrateOnLiveScene() {
    calibrating = true;
    phase = 'calibrating';
    calibStart = performance.now();
    calibWindows = 0;
    calibWin = [];
    calibWinStart = 0;
  }
  function finishCalibration() {
    calibrating = false;
    phase = 'steady';
    try {
      window.localStorage.setItem(calibKey, JSON.stringify({
        tier: tier, gpu: gpuGuess.gpu || '', reason: gpuGuess.reason, date: new Date().toISOString().slice(0, 10)
      }));
    } catch (e) {}
  }

  function p90Of(arr) {
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return s[Math.min(s.length - 1, Math.floor(0.9 * (s.length - 1)))] || 0;
  }
  function meanOf(arr) {
    var t = 0; for (var i = 0; i < arr.length; i++) t += arr[i];
    return arr.length ? t / arr.length : 0;
  }

  // Call once per rendered frame with the real frame time in ms.
  function frame(ms) {
    frameCount++;
    var now = (typeof performance !== 'undefined') ? performance.now() : 0;
    if (ms > 0 && ms < 1000) {      // ignore first-frame / tab-switch spikes
      ema = ema + ALPHA * (ms - ema);
      if (ema < targetMs * 1.5) {
        healthyFrames++;
        if (healthyFrames === 3) clearBootMarker(); // 3 healthy frames: boot survived
      } else {
        healthyFrames = 0;
      }

      // --- Calibration windows (run instead of p90 scaling while armed) -----
      if (calibrating) {
        if (now - calibStart >= 2000) {
          if (!calibWinStart) calibWinStart = now;
          calibWin.push(ms);
          if (now - calibWinStart >= 1000) {
            var fps = 1000 / Math.max(0.01, meanOf(calibWin));
            calibWin = []; calibWinStart = 0;
            if (fps < 50 && tier < 2) {
              setTier(tier + 1);    // step down one tier, measure again
              calibWindows = 0;
            } else {
              calibWindows++;
              if (calibWindows >= 3) finishCalibration();
            }
          }
        }
        return { ema: ema, dpr: appliedDpr, tier: tier, paused: paused, phase: phase };
      }

      // --- p90 window: one judgement per second ------------------------------
      win.push(ms);
      if (now - winStart >= 1000) {
        var winMs = now - winStart;
        var p90 = p90Of(win);
        var mean = meanOf(win);
        win = []; winStart = now;
        // Action 5 degrade: mean FPS < 38 sustained > 2 s -> DPR 1.0 + alpha.
        var winFps = 1000 / Math.max(0.01, mean);
        if (!degraded) {
          if (winFps < DEGR_FPS) {
            if (!lowFpsSince) lowFpsSince = now;
            else if (now - lowFpsSince >= DEGR_MS) degrade('fps<' + DEGR_FPS + ' for >2s (' + winFps.toFixed(1) + ' fps)');
          } else {
            lowFpsSince = 0;
          }
        }
        if (pendingCheck) {
          // The previous window's step-down must prove itself: mean frame time
          // down >= 10% or the frame is CPU-bound, not pixel-bound — undo.
          if (mean < pendingCheck.meanBefore * 0.9) {
            pendingCheck = null;
          } else {
            dpr = pendingCheck.dprBefore; applyDpr();
            pendingCheck = null;
            phase = 'cpu-bound';
            if (typeof console !== 'undefined') console.info('[aq] CPU-bound — cut draw calls / shadows, not pixels');
          }
        } else if (phase !== 'cpu-bound') {
          if (p90 > targetMs * 1.2 && dpr > minDpr) {
            pendingCheck = { meanBefore: mean, dprBefore: dpr };
            dpr = Math.max(minDpr, dpr - 0.25); // one rung down the 0.25 ladder
            applyDpr();
            timeOnTargetMs = 0;
          } else if (p90 <= targetMs) {
            timeOnTargetMs += winMs;
            if (timeOnTargetMs >= 5000 && dpr < tierCap) {
              dpr = Math.min(tierCap, dpr + 0.25); // step up only after 5 s on target
              applyDpr();
              timeOnTargetMs = 0;
            }
          } else {
            timeOnTargetMs = 0;
          }
        }
      }
    }
    return { ema: ema, dpr: appliedDpr, tier: tier, paused: paused, phase: phase };
  }

  // --- Pause off-screen / hidden --------------------------------------------
  function recomputePaused() {
    var next = !observedVisible || !docVisible;
    if (next !== paused) { paused = next; if (onPauseChange) onPauseChange(paused); }
  }
  var io = null;
  var onVis = function () { docVisible = !document.hidden; recomputePaused(); };

  function start() {
    if (canvas && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(function (es) {
        observedVisible = es[0] ? es[0].isIntersecting : true;
        recomputePaused();
      }, { threshold: 0 });
      io.observe(canvas);
    }
    document.addEventListener('visibilitychange', onVis);
    recomputePaused();
  }
  function stop() {
    if (io) { io.disconnect(); io = null; }
    document.removeEventListener('visibilitychange', onVis);
  }
  function dispose() {
    stop();
    clearBootMarker();
  }

  return {
    frame: frame,
    start: start,
    stop: stop,
    dispose: dispose,
    markBootStart: markBootStart,
    clearBootMarker: clearBootMarker,
    calibrateOnLiveScene: calibrateOnLiveScene,
    getTier: function () { return tier; },
    getTierName: function () { return ['high', 'medium', 'low'][tier]; },
    getDpr: function () { return appliedDpr; },
    getEma: function () { return ema; },
    getPhase: function () { return phase; },
    isDegraded: function () { return degraded; },
    getGpu: function () { return gpuGuess; },
    isPaused: function () { return paused; },
    isMobile: mobile
  };
}

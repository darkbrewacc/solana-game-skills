/*
 * idle-probe.js: is the game page truly at rest?
 * Part of the playtest skill in solana-game-skills (MIT, solana-game-skills contributors).
 *
 * Run it inside the game page with your browser tool's JavaScript action, after the page has been
 * still for about two seconds. It watches for five seconds, then returns a plain result. It changes no
 * game state, and it puts back every function it wraps.
 *
 * What it counts:
 *   - animation frames the page asks for (a sleeping Phaser loop asks for none);
 *   - 100 ms moments in which the page drew on a canvas (WebGL or 2D);
 *   - CSS and Web Animations that are still running.
 * A countdown that redraws once a second passes. A render loop that never sleeps, or an idle tween,
 * fails.
 *
 * The last expression is a Promise of the result. If your browser tool does not wait for promises,
 * run it, wait six seconds, then read window.__gameIdleProbe. To change the five-second window, set
 * window.__gameIdleProbeMs before running it.
 */
(async function idleProbe(win) {
  const FRAME_REQUESTS_PER_SECOND_LIMIT = 5;
  const BUSY_SHARE_LIMIT = 0.3;
  const SAMPLE_MS = 100;

  const durationMs = Number(win.__gameIdleProbeMs) > 0 ? Number(win.__gameIdleProbeMs) : 5000;
  const doc = win.document;
  const round = (n) => Math.round(n * 100) / 100;
  const result = {
    ok: null,
    seconds: durationMs / 1000,
    visible: !doc || doc.visibilityState === undefined || doc.visibilityState === 'visible',
    frameRequests: 0,
    frameRequestsPerSecond: 0,
    drawCalls: 0,
    busyShare: 0,
    runningAnimations: [],
    verdict: '',
  };

  if (!result.visible) {
    result.verdict =
      'Not measured: the page is hidden, and hidden pages stop drawing. Bring the browser window to the front and run this again.';
    win.__gameIdleProbe = result;
    return result;
  }

  const restore = [];
  const wrap = (owner, name, onCall) => {
    if (!owner) return;
    const original = owner[name];
    if (typeof original !== 'function') return;
    owner[name] = function wrapped(...args) {
      onCall();
      return original.apply(this, args);
    };
    restore.push(() => {
      owner[name] = original;
    });
  };

  let framesSinceSample = 0;
  let drawsSinceSample = 0;
  let samples = 0;
  let busySamples = 0;
  const countFrame = () => {
    result.frameRequests += 1;
    framesSinceSample += 1;
  };
  const countDraw = () => {
    result.drawCalls += 1;
    drawsSinceSample += 1;
  };

  const glMethods = [
    'drawArrays',
    'drawElements',
    'drawArraysInstanced',
    'drawElementsInstanced',
    'drawRangeElements',
    'clear',
  ];
  const canvas2dMethods = [
    'drawImage',
    'fillRect',
    'strokeRect',
    'clearRect',
    'fill',
    'stroke',
    'fillText',
    'strokeText',
    'putImageData',
  ];

  try {
    wrap(win, 'requestAnimationFrame', countFrame);
    for (const ctor of [win.WebGLRenderingContext, win.WebGL2RenderingContext]) {
      for (const method of glMethods) wrap(ctor && ctor.prototype, method, countDraw);
    }
    const ctx2d = win.CanvasRenderingContext2D && win.CanvasRenderingContext2D.prototype;
    for (const method of canvas2dMethods) wrap(ctx2d, method, countDraw);

    await new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        samples += 1;
        if (framesSinceSample > 0 || drawsSinceSample > 0) busySamples += 1;
        framesSinceSample = 0;
        drawsSinceSample = 0;
        if (Date.now() - started >= durationMs) resolve();
        else win.setTimeout(tick, SAMPLE_MS);
      };
      win.setTimeout(tick, SAMPLE_MS);
    });
  } finally {
    while (restore.length) restore.pop()();
  }

  const describeTarget = (el) => {
    if (!el || !el.tagName) return '';
    let text = String(el.tagName).toLowerCase();
    if (el.id) text += '#' + el.id;
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    if (cls.length) text += '.' + cls.slice(0, 2).join('.');
    return text;
  };
  const animations = doc && typeof doc.getAnimations === 'function' ? doc.getAnimations() : [];
  result.runningAnimations = animations
    .filter((a) => a && a.playState === 'running')
    .slice(0, 10)
    .map((a) => ({
      kind: (a.constructor && a.constructor.name) || 'Animation',
      name: a.animationName || a.transitionProperty || a.id || '',
      target: describeTarget(a.effect && a.effect.target),
    }));

  result.frameRequestsPerSecond = round(result.frameRequests / result.seconds);
  result.busyShare = samples ? round(busySamples / samples) : 0;

  const reasons = [];
  if (result.frameRequestsPerSecond > FRAME_REQUESTS_PER_SECOND_LIMIT) {
    reasons.push(
      `the page asked for ${result.frameRequestsPerSecond} animation frames a second, so a render loop is still running (put the Phaser loop to sleep while the board is still)`,
    );
  }
  if (result.busyShare > BUSY_SHARE_LIMIT) {
    reasons.push(
      `it drew on a canvas in ${Math.round(result.busyShare * 100)}% of moments, so something keeps redrawing`,
    );
  }
  if (result.runningAnimations.length) {
    const list = result.runningAnimations
      .map((a) => [a.name, a.target].filter(Boolean).join(' on ') || a.kind)
      .join(', ');
    reasons.push(`${result.runningAnimations.length} CSS or Web Animation(s) still running: ${list}`);
  }

  result.ok = reasons.length === 0;
  result.verdict = result.ok
    ? `At rest: nothing animated during ${result.seconds} seconds.`
    : `Still animating: ${reasons.join('; ')}.`;
  win.__gameIdleProbe = result;
  return result;
})(typeof window !== 'undefined' ? window : globalThis);

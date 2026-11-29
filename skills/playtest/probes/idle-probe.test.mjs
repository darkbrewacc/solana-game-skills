// Tests for idle-probe.js. Run with: node --test 'skills/playtest/probes/*.test.mjs'
// The probe is a browser snippet, so these tests run it in a sandbox with a small fake window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('./idle-probe.js', import.meta.url), 'utf8');

function makeWindow({ visibility = 'visible', animations = [] } = {}) {
  function WebGLRenderingContext() {}
  WebGLRenderingContext.prototype.drawArrays = function drawArrays() {};
  WebGLRenderingContext.prototype.clear = function clear() {};
  function CanvasRenderingContext2D() {}
  CanvasRenderingContext2D.prototype.fillRect = function fillRect() {};
  const timers = new Set();
  const win = {
    document: { visibilityState: visibility, getAnimations: () => animations },
    WebGLRenderingContext,
    CanvasRenderingContext2D,
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => {
        timers.delete(id);
        fn();
      }, ms);
      timers.add(id);
      return id;
    },
    requestAnimationFrame(cb) {
      return win.setTimeout(() => cb(Date.now()), 16);
    },
    stopAll() {
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
  };
  return win;
}

async function runProbe(win, ms) {
  win.__gameIdleProbeMs = ms;
  const context = vm.createContext({ window: win });
  const result = await vm.runInContext(code, context, { filename: 'idle-probe.js' });
  return JSON.parse(JSON.stringify(result));
}

// A render loop that never sleeps: asks for a frame and draws every frame, the way an always-on
// Phaser loop does. It looks up window.requestAnimationFrame on every call, like Phaser does.
function startRenderLoop(win) {
  const gl = new win.WebGLRenderingContext();
  let running = true;
  const step = () => {
    if (!running) return;
    gl.clear();
    gl.drawArrays();
    win.requestAnimationFrame(step);
  };
  win.requestAnimationFrame(step);
  return () => {
    running = false;
  };
}

test('a sleeping game passes', async () => {
  const win = makeWindow();
  const result = await runProbe(win, 400);
  assert.equal(result.ok, true, result.verdict);
  assert.equal(result.frameRequests, 0);
  assert.equal(result.drawCalls, 0);
  assert.match(result.verdict, /^At rest/);
});

test('a render loop that never sleeps fails, with a reason a beginner can act on', async () => {
  const win = makeWindow();
  const stop = startRenderLoop(win);
  try {
    const result = await runProbe(win, 500);
    assert.equal(result.ok, false);
    assert.ok(result.frameRequestsPerSecond > 5, `got ${result.frameRequestsPerSecond}`);
    assert.ok(result.busyShare > 0.3, `got ${result.busyShare}`);
    assert.match(result.verdict, /render loop is still running/);
  } finally {
    stop();
    win.stopAll();
  }
});

test('a loop that redraws with timers instead of animation frames still fails', async () => {
  const win = makeWindow();
  const ctx = new win.CanvasRenderingContext2D();
  let running = true;
  const step = () => {
    if (!running) return;
    ctx.fillRect();
    win.setTimeout(step, 16);
  };
  step();
  try {
    const result = await runProbe(win, 500);
    assert.equal(result.ok, false);
    assert.equal(result.frameRequests, 0);
    assert.ok(result.busyShare > 0.3, `got ${result.busyShare}`);
    assert.match(result.verdict, /keeps redrawing/);
  } finally {
    running = false;
    win.stopAll();
  }
});

test('a countdown that redraws once a second passes', async () => {
  const win = makeWindow();
  const gl = new win.WebGLRenderingContext();
  const tick = () => {
    win.requestAnimationFrame(() => gl.drawArrays());
  };
  const first = setTimeout(tick, 300);
  const second = setTimeout(tick, 1300);
  try {
    const result = await runProbe(win, 2000);
    assert.equal(result.ok, true, result.verdict);
    assert.ok(result.frameRequests >= 1);
  } finally {
    clearTimeout(first);
    clearTimeout(second);
    win.stopAll();
  }
});

test('a running CSS animation fails and is named', async () => {
  const pulse = {
    playState: 'running',
    animationName: 'pulse',
    constructor: { name: 'CSSAnimation' },
    effect: { target: { tagName: 'DIV', id: 'turn-badge', className: 'badge glow' } },
  };
  const finished = { playState: 'finished', animationName: 'fade-in' };
  const win = makeWindow({ animations: [pulse, finished] });
  const result = await runProbe(win, 300);
  assert.equal(result.ok, false);
  assert.equal(result.runningAnimations.length, 1);
  assert.equal(result.runningAnimations[0].name, 'pulse');
  assert.equal(result.runningAnimations[0].target, 'div#turn-badge.badge.glow');
  assert.match(result.verdict, /pulse on div#turn-badge/);
});

test('a hidden page is reported as not measured instead of passing', async () => {
  const win = makeWindow({ visibility: 'hidden' });
  const result = await runProbe(win, 300);
  assert.equal(result.ok, null);
  assert.match(result.verdict, /Not measured/);
});

test('everything it wraps is put back, and the result is kept on the window', async () => {
  const win = makeWindow();
  const raf = win.requestAnimationFrame;
  const draw = win.WebGLRenderingContext.prototype.drawArrays;
  const fill = win.CanvasRenderingContext2D.prototype.fillRect;
  await runProbe(win, 200);
  assert.equal(win.requestAnimationFrame, raf);
  assert.equal(win.WebGLRenderingContext.prototype.drawArrays, draw);
  assert.equal(win.CanvasRenderingContext2D.prototype.fillRect, fill);
  assert.equal(typeof win.__gameIdleProbe, 'object');
  assert.equal(win.__gameIdleProbe.ok, true);
});

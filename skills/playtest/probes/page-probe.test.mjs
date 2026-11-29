// Tests for page-probe.js. Run with: node --test 'skills/playtest/probes/*.test.mjs'
// The probe is a browser snippet, so these tests run it in a sandbox with a tiny fake DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('./page-probe.js', import.meta.url), 'utf8');

function el(tagName, { attrs = {}, text = '', rect = [120, 48], style = {}, children = [], labels } = {}) {
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? String(attrs[name]) : null),
    getBoundingClientRect: () => ({ width: rect[0], height: rect[1] }),
    computed: {
      display: 'block',
      visibility: 'visible',
      color: 'rgb(17, 17, 17)',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      backgroundImage: 'none',
      fontSize: '16px',
      fontWeight: '400',
      ...style,
    },
    children,
    childNodes: [...(text ? [{ nodeType: 3, textContent: text }] : []), ...children],
    parentElement: null,
    labels,
    get textContent() {
      return [text, ...children.map((c) => c.textContent)].filter(Boolean).join(' ');
    },
  };
  for (const child of children) child.parentElement = node;
  return node;
}

function flatten(node, out = []) {
  out.push(node);
  for (const child of node.children) flatten(child, out);
  return out;
}

function page(bodyChildren, { width = 360, contentWidth = width, head = [], computedStyle } = {}) {
  const body = el('body', { rect: [width, 800], style: { backgroundColor: 'rgb(255, 255, 255)' }, children: bodyChildren });
  Object.defineProperty(body, 'innerText', { get: () => body.textContent });
  const headEl = el('head', { rect: [0, 0], style: { display: 'none' }, children: head });
  const html = el('html', { rect: [width, 800], children: [headEl, body] });
  const elements = flatten(html);
  const win = {
    innerWidth: width,
    location: { origin: 'http://127.0.0.1:5173', href: 'http://127.0.0.1:5173/' },
    URL,
    getComputedStyle: computedStyle || ((node) => node.computed),
    document: {
      body,
      baseURI: 'http://127.0.0.1:5173/',
      documentElement: { scrollWidth: contentWidth },
      querySelectorAll: (selector) => {
        assert.equal(selector, '*');
        return elements;
      },
      getElementById: (id) => elements.find((node) => node.getAttribute('id') === id) || null,
    },
  };
  return win;
}

function goodParts() {
  return [
    el('div', { attrs: { id: 'banner', role: 'status' }, text: 'Practice — no blockchain', rect: [360, 44] }),
    el('canvas', { attrs: { tabindex: '0', 'aria-label': 'Game board' }, rect: [328, 328] }),
    el('button', { text: 'Play the bot', rect: [160, 48] }),
    el('div', { attrs: { 'aria-live': 'polite' }, text: 'Your turn.', rect: [328, 40] }),
    el('footer', { text: 'We will never ask for your seed phrase.', rect: [360, 40] }),
  ];
}

function run(win) {
  const result = vm.runInContext(code, vm.createContext({ window: win }), { filename: 'page-probe.js' });
  return JSON.parse(JSON.stringify(result));
}

test('a page that keeps the contract passes', () => {
  const head = [
    el('meta', { attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'" }, rect: [0, 0] }),
    el('script', { attrs: { type: 'module', src: '/assets/index.js' }, rect: [0, 0] }),
  ];
  const result = run(page(goodParts(), { head }));
  assert.deepEqual(result.failures, []);
  assert.equal(result.ok, true);
  assert.equal(result.checks.banner, 'Practice — no blockchain');
  assert.equal(result.checks.liveRegion, true);
  assert.equal(result.checks.cspMeta, true);
});

test('sideways scrolling at phone width fails', () => {
  const result = run(page(goodParts(), { width: 360, contentWidth: 420 }));
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /scrolls sideways at 360 px/);
});

test('small buttons fail, small links inside text only warn', () => {
  const parts = goodParts();
  parts.push(el('button', { text: 'Resign', rect: [30, 30] }));
  parts.push(
    el('p', {
      text: 'Read the rules before you play your first match.',
      rect: [300, 40],
      children: [el('a', { attrs: { href: '/rules' }, text: 'rules', rect: [40, 18] })],
    }),
  );
  const result = run(page(parts));
  assert.match(result.failures.join('\n'), /button "Resign" is 30 x 30 px/);
  assert.doesNotMatch(result.failures.join('\n'), /"rules"/);
  assert.match(result.warnings.join('\n'), /a "rules" is 40 x 18 px/);
});

test('an icon button with no name fails; one with aria-label passes', () => {
  const parts = goodParts();
  parts.push(el('button', { attrs: { class: 'icon close' }, rect: [48, 48] }));
  parts.push(el('button', { attrs: { 'aria-label': 'Settings' }, rect: [48, 48] }));
  const result = run(page(parts));
  assert.equal(result.checks.unnamedControls, 1);
  assert.match(result.failures.join('\n'), /no name a screen reader can read.*button\.icon\.close/);
});

test('a missing banner, live log and footer are reported', () => {
  const parts = [el('button', { text: 'Play', rect: [160, 48] })];
  const result = run(page(parts));
  const text = result.failures.join('\n');
  assert.match(text, /No network banner/);
  assert.match(text, /No aria-live move log/);
  assert.match(result.warnings.join('\n'), /never ask for your seed phrase/);
});

test('a mainnet banner fails in v0.1', () => {
  const parts = goodParts();
  parts[0] = el('div', { attrs: { role: 'status' }, text: 'Mainnet — real money', rect: [360, 44] });
  const result = run(page(parts));
  assert.match(result.failures.join('\n'), /banner says Mainnet/);
});

test('a seed-phrase field or prompt fails, but a puzzle seed field does not', () => {
  const parts = goodParts();
  parts.push(el('input', { attrs: { type: 'text', name: 'puzzle-seed', placeholder: 'Puzzle seed' }, rect: [200, 48] }));
  let result = run(page(parts));
  assert.equal(result.checks.secretFields, 0);

  parts.push(el('textarea', { attrs: { placeholder: 'Enter your 12-word seed phrase' }, rect: [300, 96] }));
  result = run(page(parts));
  assert.equal(result.ok, false);
  assert.match(result.failures.join('\n'), /asks for a seed phrase or private key/);

  const prompt = goodParts();
  prompt.push(el('p', { text: 'To claim your prize, paste your private key below.', rect: [300, 40] }));
  result = run(page(prompt));
  assert.match(result.failures.join('\n'), /page text asks players to enter a seed phrase or private key/);
});

test('scripts from other sites fail; extension scripts are ignored', () => {
  const head = [
    el('script', { attrs: { src: 'https://cdn.example.net/widget.js' }, rect: [0, 0] }),
    el('script', { attrs: { src: 'chrome-extension://abcdef/inject.js' }, rect: [0, 0] }),
    el('script', { attrs: { src: '/assets/index.js' }, rect: [0, 0] }),
  ];
  const result = run(page(goodParts(), { head }));
  assert.equal(result.checks.thirdPartyScripts, 1);
  assert.match(result.failures.join('\n'), /another site: https:\/\/cdn\.example\.net/);
});

test('contrast: 4.5:1 for normal text, 3:1 for large text', () => {
  const parts = goodParts();
  parts.push(el('span', { text: 'just passes', rect: [100, 20], style: { color: 'rgb(118, 118, 118)' } }));
  parts.push(el('span', { text: 'just fails', rect: [100, 20], style: { color: 'rgb(119, 119, 119)' } }));
  parts.push(el('h2', { text: 'Big title', rect: [200, 30], style: { color: 'rgb(148, 148, 148)', fontSize: '24px' } }));
  const result = run(page(parts));
  const text = result.failures.join('\n');
  assert.equal(result.checks.lowContrast, 1);
  assert.match(text, /"just fails" is 4\.48:1 \(needs 4\.5:1\)/);
  assert.doesNotMatch(text, /just passes|Big title/);
});

test('text over a background image is skipped and flagged for a manual look', () => {
  const parts = goodParts();
  parts.push(
    el('div', {
      rect: [300, 100],
      style: { backgroundImage: 'url(sky.png)' },
      children: [el('span', { text: 'Over the picture', rect: [120, 20], style: { color: 'rgb(200, 200, 200)' } })],
    }),
  );
  const result = run(page(parts));
  assert.equal(result.checks.lowContrast, 0);
  assert.ok(result.checks.contrastUnknown >= 1);
  assert.match(result.warnings.join('\n'), /check those by eye/);
});

test('one broken check becomes a warning and the others still run', () => {
  const win = page(goodParts());
  let calls = 0;
  win.getComputedStyle = (node) => {
    calls += 1;
    if (node.tagName === 'SPAN') throw new Error('boom');
    return node.computed;
  };
  win.document.body.children.push(el('span', { text: 'odd', rect: [40, 20] }));
  win.document.querySelectorAll = () => flatten(win.document.body);
  const result = run(win);
  assert.ok(calls > 0);
  assert.match(result.warnings.join('\n'), /Couldn't run the contrast check: boom/);
  assert.equal(result.checks.banner, 'Practice — no blockchain');
});

// Tests for check-link.mjs. Run with: node --test 'skills/ship/scripts/*.test.mjs'
// Everything runs against a throwaway server on 127.0.0.1; nothing leaves this computer.
// Keys used here are generated at run time and thrown away.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  analyzeCsp,
  base58Decode,
  base58Encode,
  checkLink,
  checkUrlAllowed,
  findChunkRefs,
  formatReport,
  isSolanaKeypair,
  parseArgs,
  scanText,
  sharedHostSuffix,
  UsageError,
} from './check-link.mjs';

const SCRIPT = fileURLToPath(new URL('./check-link.mjs', import.meta.url));
const GOOD_CSP =
  "default-src 'self'; script-src 'self'; connect-src 'self' https://api.devnet.solana.com; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'";

function throwawayKeypair() {
  const { privateKey } = generateKeyPairSync('ed25519');
  const jwk = privateKey.export({ format: 'jwk' });
  const bytes = new Uint8Array(64);
  bytes.set(Buffer.from(jwk.d, 'base64url'), 0);
  bytes.set(Buffer.from(jwk.x, 'base64url'), 32);
  return { bytes, address: base58Encode(Buffer.from(jwk.x, 'base64url')) };
}

// A tiny site: routes map a path to { body, type, headers, status }.
const servers = [];
async function serve(routes) {
  const server = http.createServer((req, res) => {
    const route = routes[new URL(req.url, 'http://x').pathname];
    if (!route) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    res.writeHead(route.status || 200, { 'content-type': route.type || 'text/html; charset=utf-8', ...(route.headers || {}) });
    res.end(route.body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/`;
}
after(() => {
  for (const s of servers) s.close();
});

function goodSite(extraJs = '') {
  const html =
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<script type="module" crossorigin src="/assets/index-a1.js"></script>' +
    '<link rel="stylesheet" crossorigin href="/assets/index-a1.css">' +
    '</head><body><div id="app"></div></body></html>';
  const js = `import("./chunk-b2.js");const rpc="https://api.devnet.solana.com";${extraJs}`;
  return {
    '/': { body: html, headers: { 'content-security-policy': GOOD_CSP } },
    '/assets/index-a1.js': { body: js, type: 'text/javascript' },
    '/assets/chunk-b2.js': { body: 'export const board=6;', type: 'text/javascript' },
    '/assets/index-a1.css': { body: 'body{margin:0}', type: 'text/css' },
  };
}

test('a well-built site passes, and plain http on this computer is only a warning', async () => {
  const link = await serve(goodSite());
  const report = await checkLink({ url: link });
  assert.deepEqual(report.failures, []);
  assert.equal(report.ok, true);
  assert.equal(report.filesChecked, 4);
  assert.match(report.warnings.join('\n'), /Plain http is fine on this computer only/);
  assert.match(report.passes.join('\n'), /limits scripts to your own site/);
  assert.match(formatReport(report), /Result: no problems/);
});

test('a keyed RPC link and a real private key are found, and neither secret is printed', async () => {
  const key = throwawayKeypair();
  const apiKey = randomBytes(12).toString('hex');
  const extra = `const url="https://devnet.helius-rpc.com/?api-key=${apiKey}";const k=Uint8Array.from([${Array.from(key.bytes).join(',')}]);`;
  const link = await serve(goodSite(extra));
  const report = await checkLink({ url: link });
  assert.equal(report.ok, false);
  const text = JSON.stringify(report);
  assert.match(text, /devnet\.helius-rpc\.com with a key in it \(key hidden\)/);
  assert.match(text, new RegExp(`a private key for the address ${key.address}`));
  assert.ok(!text.includes(apiKey), 'the API key must never be printed');
  assert.ok(!text.includes(Array.from(key.bytes.subarray(0, 8)).join(',')), 'key bytes must never be printed');
});

test('random 64-number lists and signatures are not mistaken for keys', () => {
  const randomList = `[${Array.from(randomBytes(64)).join(',')}]`;
  const signatureLike = base58Encode(randomBytes(64));
  assert.deepEqual(scanText(`const t=${randomList};const s="${signatureLike}";`), []);
});

test('keys written as base58, hex or PEM are found', () => {
  const key = throwawayKeypair();
  const b58 = base58Encode(key.bytes);
  assert.deepEqual(Array.from(base58Decode(b58)), Array.from(key.bytes));
  assert.equal(isSolanaKeypair(key.bytes), true);
  assert.match(scanText(`x="${b58}"`)[0].detail, new RegExp(key.address));
  assert.match(scanText(`x="${Buffer.from(key.bytes).toString('hex')}"`)[0].detail, new RegExp(key.address));
  assert.equal(scanText(`-----BEGIN ${'PRIVATE'} KEY-----\nabc\n-----END ${'PRIVATE'} KEY-----`)[0].kind, 'private-key');
});

test('no content security policy is a problem; a loose one is a problem; no frame protection warns', async () => {
  const site = goodSite();
  site['/'] = { body: site['/'].body };
  let report = await checkLink({ url: await serve(site) });
  assert.match(report.failures.join('\n'), /No content security policy/);
  assert.match(report.warnings.join('\n'), /inside a frame/);

  const loose = goodSite();
  loose['/'] = { body: loose['/'].body, headers: { 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'" } };
  report = await checkLink({ url: await serve(loose) });
  assert.match(report.failures.join('\n'), /lets scripts in too freely \('unsafe-inline', 'unsafe-eval'\)/);
});

test('a meta-tag policy counts for scripts but not for framing', () => {
  const result = analyzeCsp({ meta: ["default-src 'self'"] });
  assert.equal(result.scriptsLocked, true);
  assert.equal(result.frameProtected, false);
  assert.equal(analyzeCsp({ header: "frame-ancestors 'none'; script-src 'self'" }).frameProtected, true);
  assert.equal(analyzeCsp({ frameOptions: 'DENY' }).frameProtected, true);
  assert.equal(analyzeCsp({ header: "script-src 'self' 'nonce-abc' 'unsafe-inline'" }).scriptsLocked, true);
  assert.equal(analyzeCsp({ header: "default-src 'self'; connect-src *" }).connectLimited, false);
});

test('scripts from other sites are a problem; a stylesheet from another site only warns', async () => {
  const site = goodSite();
  site['/'] = {
    body:
      '<html><head><script src="https://cdn.example.net/widget.js"></script>' +
      '<link rel="stylesheet" href="https://fonts.example.org/css?family=Pixel">' +
      '<script type="module" src="/assets/index-a1.js"></script></head><body></body></html>',
    headers: { 'content-security-policy': GOOD_CSP },
  };
  const report = await checkLink({ url: await serve(site) });
  assert.match(report.failures.join('\n'), /Scripts load from other sites: https:\/\/cdn\.example\.net/);
  assert.match(report.warnings.join('\n'), /Stylesheets load from other sites: https:\/\/fonts\.example\.org/);
});

test('--dist confirms the host serves the scanned build, and catches a different or extra file', async () => {
  const site = goodSite();
  const link = await serve(site);
  const dist = mkdtempSync(path.join(tmpdir(), 'check-link-dist-'));
  try {
    mkdirSync(path.join(dist, 'assets'));
    writeFileSync(path.join(dist, 'index.html'), site['/'].body);
    for (const name of ['index-a1.js', 'chunk-b2.js', 'index-a1.css']) {
      writeFileSync(path.join(dist, 'assets', name), site[`/assets/${name}`].body);
    }
    let report = await checkLink({ url: link, dist });
    assert.equal(report.ok, true, report.failures.join('\n'));
    assert.match(report.passes.join('\n'), /same files as/);

    writeFileSync(path.join(dist, 'assets', 'chunk-b2.js'), 'export const board=8;');
    rmSync(path.join(dist, 'assets', 'index-a1.css'));
    report = await checkLink({ url: link, dist });
    assert.equal(report.ok, false);
    assert.match(report.failures.join('\n'), /different from your build: \/assets\/chunk-b2\.js/);
    assert.match(report.failures.join('\n'), /not in your build folder: \/assets\/index-a1\.css/);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('an error page is reported in plain words', async () => {
  const link = await serve({ '/': { status: 503, body: 'down' } });
  const report = await checkLink({ url: link });
  assert.equal(report.ok, false);
  assert.match(report.failures[0], /HTTP 503/);
});

test('refuses the faucet, links with passwords, and non-web links', () => {
  assert.throws(() => checkUrlAllowed('https://faucet.solana.com/'), UsageError);
  assert.throws(() => checkUrlAllowed('https://user:secret@my-game.example/'), /Never put secrets in a link/);
  assert.throws(() => checkUrlAllowed('file:///etc/hosts'), UsageError);
  assert.throws(() => checkUrlAllowed('not a link'), UsageError);
  assert.equal(checkUrlAllowed('https://my-game.example/').hostname, 'my-game.example');
});

test('shared hosting subdomains are recognised', () => {
  assert.equal(sharedHostSuffix('rune-duel.vercel.app'), 'vercel.app');
  assert.equal(sharedHostSuffix('someone.github.io'), 'github.io');
  assert.equal(sharedHostSuffix('play.rune-duel.example'), null);
  assert.equal(sharedHostSuffix('vercel.app'), null);
});

test('chunk discovery follows relative imports and Vite preload lists', () => {
  const page = new URL('https://g.example/game/');
  const file = new URL('https://g.example/game/assets/index.js');
  const refs = findChunkRefs('import("./a.js");import{b}from"../shared/b.js";__vitePreload(()=>0,["assets/c.js","assets/c.css"])', file, page);
  assert.deepEqual(refs.sort(), [
    'https://g.example/game/assets/a.js',
    'https://g.example/game/assets/c.css',
    'https://g.example/game/assets/c.js',
    'https://g.example/game/shared/b.js',
  ]);
});

test('arguments are read plainly', () => {
  assert.deepEqual(parseArgs(['https://g.example', '--dist', 'dist', '--json']), {
    url: 'https://g.example',
    dist: 'dist',
    json: true,
    help: false,
  });
  assert.throws(() => parseArgs([]), /Give the link to check/);
  assert.throws(() => parseArgs(['--dist']), /--dist needs a folder/);
  assert.throws(() => parseArgs(['https://a.example', 'https://b.example']), /one link only/);
});

test('the command line exits 2 with usage when no link is given, and prints JSON with --json', async () => {
  const none = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(none.status, 2);
  assert.match(none.stderr, /Usage: node check-link\.mjs/);

  const link = await serve(goodSite());
  const child = await new Promise((resolve) => {
    const proc = spawn(process.execPath, [SCRIPT, link, '--json']);
    let out = '';
    proc.stdout.on('data', (d) => {
      out += d;
    });
    proc.on('close', (status) => resolve({ status, out }));
  });
  assert.equal(child.status, 0);
  assert.equal(JSON.parse(child.out).ok, true);
});

test('runs (and prints its usage) when started through a symlinked folder', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'check-link-link-'));
  const link = path.join(dir, 'scripts');
  symlinkSync(path.dirname(SCRIPT), link, 'dir');
  const r = spawnSync(process.execPath, [path.join(link, 'check-link.mjs'), '--help'], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  assert.match(r.stdout + r.stderr, /Usage: node check-link\.mjs/);
});

#!/usr/bin/env node
/*
 * check-link.mjs: a read-only check of a hosted game link, before you invite anyone.
 * Part of the ship skill in solana-game-skills (MIT, solana-game-skills contributors).
 *
 *   node check-link.mjs <link> [--dist <folder>] [--json]
 *
 * It sends GET requests to the link you give it and to files on the same site, nothing else. It checks:
 *   - https (plain http is accepted only for localhost, while testing);
 *   - a content security policy that locks scripts down, and protection from being framed;
 *   - scripts loaded from other sites;
 *   - keyed RPC links and real private keys in the served files (keys are verified, then hidden);
 *   - a shared hosting subdomain, which some wallet scam filters distrust;
 *   - with --dist, that the host serves the same files as the build you scanned.
 * Exit codes: 0 no problems (warnings allowed), 1 problems found, 2 could not run.
 * It never opens faucet.solana.com, never prints a secret, and needs Node 22.20 or later.
 */
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE = `Usage: node check-link.mjs <link> [--dist <folder>] [--json]
  <link>          the hosted game, for example https://my-game.example
  --dist <folder> also confirm the host serves the files in this build folder
  --json          print the result as JSON`;

export const SHARED_HOST_SUFFIXES = [
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'workers.dev',
  'github.io',
  'gitlab.io',
  'web.app',
  'firebaseapp.com',
  'onrender.com',
  'surge.sh',
  'glitch.me',
  'replit.app',
  'herokuapp.com',
  'fly.dev',
  'up.railway.app',
  'azurestaticapps.net',
  'amplifyapp.com',
  'itch.io',
  'itch.zone',
  'neocities.org',
  'codeberg.page',
];

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const MAX_FILES = 40;
const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export class UsageError extends Error {}
export class FetchError extends Error {}

export function parseArgs(argv) {
  const opts = { url: null, dist: null, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--dist') {
      opts.dist = argv[i + 1] || null;
      i += 1;
      if (!opts.dist) throw new UsageError('--dist needs a folder, for example --dist dist');
    } else if (arg.startsWith('--dist=')) opts.dist = arg.slice('--dist='.length);
    else if (arg.startsWith('-')) throw new UsageError(`Unknown option ${arg}.`);
    else if (!opts.url) opts.url = arg;
    else throw new UsageError('Give one link only.');
  }
  if (!opts.help && !opts.url) {
    throw new UsageError('Give the link to check, for example: node check-link.mjs https://my-game.example');
  }
  return opts;
}

const printable = (url) => `${url.origin}${url.pathname}`;
const isLoopback = (url) => LOOPBACK.has(url.hostname.toLowerCase());
const isFaucet = (url) => {
  const host = url.hostname.toLowerCase();
  return host === 'faucet.solana.com' || host.endsWith('.faucet.solana.com');
};

export function checkUrlAllowed(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new UsageError(`"${raw}" is not a link. Give the full address, starting with https://`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UsageError('Only http and https links can be checked.');
  }
  if (url.username || url.password) {
    throw new UsageError('The link has a username or password in it. Never put secrets in a link: remove them and try again.');
  }
  if (isFaucet(url)) {
    throw new UsageError('faucet.solana.com asks AI agents not to use it, so this script never opens it.');
  }
  return url;
}

export function sharedHostSuffix(hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  return SHARED_HOST_SUFFIXES.find((suffix) => host.endsWith('.' + suffix)) || null;
}

export function parseCsp(policy) {
  const directives = new Map();
  for (const part of String(policy || '').split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens[0].toLowerCase();
    if (!directives.has(name)) directives.set(name, tokens.slice(1).map((t) => t.toLowerCase()));
  }
  return directives;
}

export function analyzeCsp({ header = null, meta = [], frameOptions = null } = {}) {
  const policies = [];
  if (header) {
    for (const p of header.split(',')) if (p.trim()) policies.push({ from: 'header', directives: parseCsp(p) });
  }
  for (const m of meta) if (m && m.trim()) policies.push({ from: 'meta', directives: parseCsp(m) });
  const out = {
    present: policies.length > 0,
    restrictsScripts: false,
    scriptsLocked: false,
    scriptProblems: [],
    connectLimited: false,
    frameProtected: /^(deny|sameorigin)$/i.test(String(frameOptions || '').trim()),
  };
  const WIDE = new Set(['*', 'http:', 'https:', 'ws:', 'wss:']);
  for (const policy of policies) {
    const scripts = policy.directives.get('script-src') || policy.directives.get('default-src');
    if (scripts) {
      out.restrictsScripts = true;
      const hasNonceOrHash = scripts.some((t) => /^'(nonce|sha256|sha384|sha512)-/.test(t));
      const problems = scripts.filter(
        (t) =>
          t === "'unsafe-eval'" ||
          (t === "'unsafe-inline'" && !hasNonceOrHash) ||
          t === 'data:' ||
          t === 'blob:' ||
          WIDE.has(t),
      );
      if (problems.length === 0) out.scriptsLocked = true;
      else out.scriptProblems.push(...problems.filter((p) => !out.scriptProblems.includes(p)));
    }
    const connect = policy.directives.get('connect-src') || policy.directives.get('default-src');
    if (connect && !connect.some((t) => WIDE.has(t))) out.connectLimited = true;
    if (policy.from === 'header' && policy.directives.has('frame-ancestors')) out.frameProtected = true;
  }
  return out;
}

function parseAttrs(text) {
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(text))) {
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[m[1].toLowerCase()] = value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  }
  return attrs;
}

export function findHtmlAssets(html, pageUrl) {
  const assets = [];
  const metaCsp = [];
  const seen = new Set();
  const add = (href, kind) => {
    try {
      const url = new URL(href, pageUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      url.hash = '';
      if (seen.has(url.href)) return;
      seen.add(url.href);
      assets.push({ url, kind });
    } catch {
      // Not a usable address; ignore it.
    }
  };
  const re = /<(script|link|meta)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(html))) {
    const name = m[1].toLowerCase();
    const attrs = parseAttrs(m[2]);
    if (name === 'script' && attrs.src) add(attrs.src, 'script');
    else if (name === 'link' && attrs.href) {
      const rel = String(attrs.rel || '').toLowerCase();
      if (/\bmodulepreload\b/.test(rel) || (/\bpreload\b/.test(rel) && attrs.as === 'script')) add(attrs.href, 'script');
      else if (/\bstylesheet\b/.test(rel)) add(attrs.href, 'style');
    } else if (name === 'meta' && String(attrs['http-equiv'] || '').toLowerCase() === 'content-security-policy') {
      if (attrs.content) metaCsp.push(attrs.content);
    }
  }
  return { assets, metaCsp };
}

export function findChunkRefs(js, fileUrl, pageUrl) {
  const refs = new Set();
  const relative = /(?:import\s*\(\s*|from\s*|import\s*)["'`](\.{1,2}\/[^"'`\s]+?\.(?:m?js|css))["'`]/g;
  const viteDeps = /["'`]((?:\.\/)?assets\/[^"'`\s]+?\.(?:m?js|css))["'`]/g;
  for (const m of js.matchAll(relative)) refs.add(new URL(m[1], fileUrl).href);
  for (const m of js.matchAll(viteDeps)) refs.add(new URL(m[1], pageUrl).href);
  return [...refs];
}

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = '1' + out;
    else break;
  }
  return out;
}

export function base58Decode(text) {
  let n = 0n;
  for (const ch of text) {
    const i = B58.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const ch of text) {
    if (ch === '1') bytes.unshift(0);
    else break;
  }
  return Uint8Array.from(bytes);
}

// True only when the first 32 bytes are an ed25519 secret whose public key is the last 32 bytes:
// the shape of a Solana keypair file. Signatures and random bytes never pass.
export function isSolanaKeypair(bytes) {
  if (!bytes || bytes.length !== 64) return false;
  try {
    const secret = createPrivateKey({
      key: Buffer.concat([PKCS8_ED25519_PREFIX, Buffer.from(bytes.subarray(0, 32))]),
      format: 'der',
      type: 'pkcs8',
    });
    const spki = createPublicKey(secret).export({ format: 'der', type: 'spki' });
    return Buffer.from(spki.subarray(spki.length - 32)).equals(Buffer.from(bytes.subarray(32)));
  } catch {
    return false;
  }
}

const KEYED_LINKS = [
  /(?:https?|wss?):\/\/[^\s"'`<>\\]*[?&](?:api[-_]?key|apikey|access[-_]?token|auth[-_]?token|token)=[A-Za-z0-9._~-]{16,}/gi,
  /https?:\/\/[a-z0-9.-]*\.quiknode\.pro\/[A-Za-z0-9]{16,}/gi,
  /https?:\/\/[a-z0-9.-]*rpcpool\.com\/[A-Za-z0-9-]{16,}/gi,
  /https?:\/\/[a-z0-9.-]*\.alchemy\.com\/v2\/[A-Za-z0-9_-]{16,}/gi,
  /https?:\/\/rpc\.ankr\.com\/[a-z0-9_]+\/[A-Za-z0-9]{16,}/gi,
];

export function scanText(text) {
  const findings = [];
  const seen = new Set();
  const add = (kind, detail) => {
    const id = `${kind}:${detail}`;
    if (!seen.has(id)) {
      seen.add(id);
      findings.push({ kind, detail });
    }
  };
  for (const re of KEYED_LINKS) {
    for (const m of text.matchAll(re)) {
      let host = 'a link';
      try {
        host = new URL(m[0]).host;
      } catch {
        // Keep the generic label.
      }
      add('keyed-link', `a link to ${host} with a key in it (key hidden)`);
    }
  }
  const keyFound = (bytes) => add('private-key', `a private key for the address ${base58Encode(bytes.subarray(32))}`);
  for (const m of text.matchAll(/\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/g)) {
    const nums = m[0].slice(1, -1).split(',').map((s) => Number(s.trim()));
    if (nums.every((n) => n <= 255)) {
      const bytes = Uint8Array.from(nums);
      if (isSolanaKeypair(bytes)) keyFound(bytes);
    }
  }
  for (const m of text.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{86,90}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const bytes = base58Decode(m[0]);
    if (bytes && isSolanaKeypair(bytes)) keyFound(bytes);
  }
  for (const m of text.matchAll(/(?<![0-9a-fA-F])[0-9a-fA-F]{128}(?![0-9a-fA-F])/g)) {
    const bytes = Uint8Array.from(Buffer.from(m[0], 'hex'));
    if (isSolanaKeypair(bytes)) keyFound(bytes);
  }
  if (/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(text)) add('private-key', 'a PEM private key block');
  return findings;
}

async function get(url, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'solana-game-skills-check-link' },
    });
  } catch (error) {
    const reason = (error && error.cause && error.cause.code) || (error && error.name === 'TimeoutError' ? 'timed out' : error && error.message);
    throw new FetchError(`Couldn't reach ${printable(url)} (${reason}). Check the link and your connection, then try again.`);
  }
  const finalUrl = new URL(res.url || url.href);
  if (isFaucet(finalUrl)) throw new FetchError('The link redirects to faucet.solana.com, which this script never opens.');
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) {
    try {
      await res.body?.cancel();
    } catch {
      // The body is unread either way; nothing else to do.
    }
    return { res, finalUrl, bytes: null };
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  return { res, finalUrl, bytes: bytes.length > MAX_BYTES ? null : bytes };
}

function localFileFor(distDir, assetUrl) {
  let pathname = decodeURIComponent(assetUrl.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const parts = pathname.split('/').filter(Boolean);
  const root = path.resolve(distDir);
  for (let i = 0; i < parts.length; i += 1) {
    const candidate = path.resolve(root, ...parts.slice(i));
    if (!candidate.startsWith(root + path.sep)) continue;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function checkLink({ url: rawUrl, dist = null }, { fetchImpl = globalThis.fetch } = {}) {
  const url = checkUrlAllowed(rawUrl);
  if (dist && !(existsSync(dist) && statSync(dist).isDirectory())) {
    throw new UsageError(`The build folder "${dist}" doesn't exist. Run the production build first, or leave out --dist.`);
  }
  const report = { link: printable(url), finalLink: null, ok: false, failures: [], warnings: [], passes: [], filesChecked: 0 };
  const fail = (s) => report.failures.push(s);
  const warn = (s) => report.warnings.push(s);
  const pass = (s) => report.passes.push(s);

  const page = await get(url, fetchImpl);
  report.finalLink = printable(page.finalUrl);
  if (!page.res.ok) {
    fail(`The page answered with HTTP ${page.res.status}. Check that the upload finished and the link is right.`);
    return report;
  }
  if (!page.bytes) {
    fail('The page is too big to check (over 15 MB). A game page should be small; look at what the host is serving.');
    return report;
  }
  const finalUrl = page.finalUrl;

  // Transport and address.
  if (finalUrl.protocol === 'https:') pass('Served over https.');
  else if (isLoopback(finalUrl)) warn('Plain http is fine on this computer only. The link you share must be https.');
  else fail('The link is not https. Wallets and players need https: turn it on in the host settings.');
  if (finalUrl.origin !== url.origin) warn(`The link redirects to ${finalUrl.origin}. Share that address instead.`);
  const shared = sharedHostSuffix(finalUrl.hostname);
  if (shared) {
    warn(
      `Shared domain (${shared}). Anyone can host a site there, so some wallet scam filters distrust these addresses. ` +
        'Open the link in a wallet before inviting friends; if it warns, a custom domain you own helps, because it builds its own reputation and can be sent for wallet domain review.',
    );
  } else if (!isLoopback(finalUrl)) pass(`Own domain (${finalUrl.hostname}).`);
  const type = String(page.res.headers.get('content-type') || '');
  if (!/text\/html/i.test(type)) warn(`The page is served as "${type || 'unknown'}" instead of text/html.`);

  // Content security policy.
  const html = page.bytes.toString('utf8');
  const { assets, metaCsp } = findHtmlAssets(html, finalUrl);
  const csp = analyzeCsp({
    header: page.res.headers.get('content-security-policy'),
    meta: metaCsp,
    frameOptions: page.res.headers.get('x-frame-options'),
  });
  if (!csp.present) {
    fail('No content security policy (no header and no meta tag). Add the strict policy from the game-client skill to index.html or the host headers.');
  } else if (!csp.restrictsScripts) {
    fail('The content security policy does not restrict scripts. Add script-src \'self\' (or default-src \'self\').');
  } else if (!csp.scriptsLocked) {
    fail(`The content security policy lets scripts in too freely (${csp.scriptProblems.join(', ')}). Allow only 'self'.`);
  } else pass('The content security policy limits scripts to your own site.');
  if (csp.present && !csp.connectLimited) {
    warn('The policy lets the page call any site. List only your own site and your RPC address in connect-src.');
  }
  if (!csp.frameProtected) {
    warn("Other sites can show your game inside a frame. Add frame-ancestors 'none' to the content security policy header in the host settings (a meta tag can't set it).");
  }

  // Files from other sites.
  const foreignScripts = [...new Set(assets.filter((a) => a.kind === 'script' && a.url.origin !== finalUrl.origin).map((a) => a.url.origin))];
  const foreignStyles = [...new Set(assets.filter((a) => a.kind === 'style' && a.url.origin !== finalUrl.origin).map((a) => a.url.origin))];
  if (foreignScripts.length) {
    fail(`Scripts load from other sites: ${foreignScripts.join(', ')}. A third-party script can read guest keys and the whole page: bundle what you need, or remove it.`);
  } else pass('No scripts from other sites.');
  if (foreignStyles.length) {
    warn(`Stylesheets load from other sites: ${foreignStyles.join(', ')}. They can't read keys, but they tell that site who is playing; host them yourself if you can.`);
  }

  // Fetch and scan same-origin files.
  const files = [{ url: finalUrl, bytes: page.bytes, kind: 'page' }];
  const queue = assets.filter((a) => a.url.origin === finalUrl.origin);
  const queued = new Set([finalUrl.href, ...queue.map((a) => a.url.href)]);
  while (queue.length && files.length < MAX_FILES) {
    const asset = queue.shift();
    let fetched;
    try {
      fetched = await get(asset.url, fetchImpl);
    } catch (error) {
      warn(`Couldn't fetch ${asset.url.pathname}: ${error.message}`);
      continue;
    }
    if (!fetched.res.ok) {
      fail(`${asset.url.pathname} answered with HTTP ${fetched.res.status}. The upload may be incomplete.`);
      continue;
    }
    if (!fetched.bytes) {
      warn(`${asset.url.pathname} is over 15 MB and was not scanned.`);
      continue;
    }
    files.push({ url: asset.url, bytes: fetched.bytes, kind: asset.kind });
    if (/\.m?js$/i.test(asset.url.pathname)) {
      for (const href of findChunkRefs(fetched.bytes.toString('utf8'), asset.url, finalUrl)) {
        const ref = new URL(href);
        if (ref.origin === finalUrl.origin && !queued.has(ref.href)) {
          queued.add(ref.href);
          queue.push({ url: ref, kind: /\.css$/i.test(ref.pathname) ? 'style' : 'script' });
        }
      }
    }
  }
  if (queue.length) warn(`Stopped after ${MAX_FILES} files; the rest were not scanned. npm run scan -- --dist covers the whole build.`);
  report.filesChecked = files.length;

  const secrets = [];
  for (const file of files) {
    for (const finding of scanText(file.bytes.toString('utf8'))) secrets.push(`${finding.detail} in ${file.url.pathname}`);
  }
  if (secrets.length) {
    fail(
      `Secrets in the served files: ${secrets.join('; ')}. Take the site down, remove the secret from the code, rotate it ` +
        '(a leaked key or RPC key: run the incident steps), rebuild, scan and redeploy.',
    );
  } else pass(`No keyed RPC links or private keys in ${files.length} served file(s).`);

  // Same files as the scanned build?
  if (dist) {
    const changedHtml = [];
    const changed = [];
    const missing = [];
    for (const file of files) {
      const local = localFileFor(dist, file.url);
      if (!local) {
        missing.push(file.url.pathname);
        continue;
      }
      if (sha256(readFileSync(local)) === sha256(file.bytes)) continue;
      if (file.kind === 'page') changedHtml.push(file.url.pathname);
      else changed.push(file.url.pathname);
    }
    if (changed.length || missing.length) {
      const parts = [];
      if (changed.length) parts.push(`different from your build: ${changed.join(', ')}`);
      if (missing.length) parts.push(`not in your build folder: ${missing.join(', ')}`);
      fail(`The host is not serving the build you scanned (${parts.join('; ')}). Redeploy the scanned dist/ folder, then run this again.`);
    } else pass(`The host serves the same files as ${dist} (${files.length - changedHtml.length} compared).`);
    if (changedHtml.length) {
      warn(`The host's ${changedHtml.join(', ')} differs from your build. Some hosts add their own scripts to pages; look at what changed before inviting anyone.`);
    }
  }

  report.ok = report.failures.length === 0;
  return report;
}

export function formatReport(report) {
  const lines = [`Checked ${report.finalLink || report.link} (${report.filesChecked} file(s)).`];
  for (const f of report.failures) lines.push(`  Problem  ${f}`);
  for (const w of report.warnings) lines.push(`  Warning  ${w}`);
  for (const p of report.passes) lines.push(`  OK       ${p}`);
  const problems = report.failures.length;
  const warnings = report.warnings.length;
  if (problems) {
    lines.push(
      `Result: ${problems} problem(s) to fix and ${warnings} warning(s). Fix the problems, redeploy, then run this again.`,
    );
  } else {
    lines.push(
      `Result: no problems${warnings ? `, ${warnings} warning(s) to read` : ''}. Next, open the link in a wallet app and on a real phone before you invite anyone.`,
    );
  }
  return lines.join('\n');
}

export async function main(argv, out = console) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    out.error(error.message);
    out.error(USAGE);
    return 2;
  }
  if (opts.help) {
    out.log(USAGE);
    return 0;
  }
  try {
    const report = await checkLink(opts);
    out.log(opts.json ? JSON.stringify(report, null, 2) : formatReport(report));
    return report.ok ? 0 : 1;
  } catch (error) {
    if (!(error instanceof UsageError) && !(error instanceof FetchError)) throw error;
    if (opts.json) out.log(JSON.stringify({ ok: false, error: error.message }, null, 2));
    else out.error(error.message);
    return 2;
  }
}

// Compare real paths: Node resolves import.meta.url through symlinks (a symlinked skill folder,
// macOS /tmp), so a plain comparison would silently skip the whole check.
function isMain() {
  try {
    return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`check-link stopped unexpectedly: ${error && error.message ? error.message : error}`);
      process.exitCode = 2;
    },
  );
}

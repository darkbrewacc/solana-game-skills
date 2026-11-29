// Looks for secrets before they leave this computer: real private keys (checked, not guessed),
// seed phrases with a valid checksum, PEM keys, keyed RPC URLs and committed .env files.
//
//   npm run scan                  files git would track (or every file, outside a git repo)
//   npm run scan -- --staged      what is about to be committed (the pre-commit hook runs this)
//   npm run scan -- --dist        the built game in dist/ (run after a production build)
//   npm run scan -- --history     every version of every file in git history (before going public)
//   add --json for machine output
//
// It never prints a secret: only where it is and what kind it is. Exit 1 when it finds something.

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, base58Decode, isKeypairBytes, parseFlags, rel } from './lib/game.mjs';

const SKIP_DIRS = new Set(['node_modules', 'target', '.git', '.keys', '.surfpool', 'test-ledger', '.anchor']);
const MAX_BYTES = 2_000_000;

function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: ROOT, encoding: opts.encoding ?? 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

function isGitRepo() {
  try {
    return git(['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.isFile()) out.push(full);
  }
}

let wordlist;
function bip39Words() {
  if (wordlist !== undefined) return wordlist;
  const candidates = [path.join(ROOT, 'scripts', 'guard', 'data', 'bip39-english.txt'), path.join(ROOT, '..', '..', 'guards', 'data', 'bip39-english.txt')];
  const file = candidates.find((f) => fs.existsSync(f));
  wordlist = file ? fs.readFileSync(file, 'utf8').split(/\r?\n/).map((w) => w.trim()).filter(Boolean) : null;
  return wordlist;
}

function validMnemonic(words) {
  const list = bip39Words();
  if (!list || ![12, 15, 18, 21, 24].includes(words.length)) return false;
  let bits = '';
  for (const w of words) {
    const i = list.indexOf(w);
    if (i < 0) return false;
    bits += i.toString(2).padStart(11, '0');
  }
  const entBits = (words.length * 11 * 32) / 33;
  const entropy = Buffer.alloc(entBits / 8);
  for (let i = 0; i < entropy.length; i += 1) entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const hash = crypto.createHash('sha256').update(entropy).digest();
  const hashBits = [...hash].map((b) => b.toString(2).padStart(8, '0')).join('');
  return hashBits.slice(0, entBits / 32) === bits.slice(entBits);
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

/** Findings in one text blob: [{ line, kind }]. Never includes the secret itself. */
export function findSecrets(text, name = '') {
  const found = [];
  for (const m of text.matchAll(/\[\s*(?:\d{1,3}\s*,\s*){63}\d{1,3}\s*\]/g)) {
    const bytes = JSON.parse(m[0]);
    if (bytes.every((b) => b <= 255) && isKeypairBytes(Uint8Array.from(bytes))) found.push({ line: lineOf(text, m.index), kind: 'a private key (keypair numbers)' });
  }
  for (const m of text.matchAll(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{86,90}(?![1-9A-HJ-NP-Za-km-z])/g)) {
    const bytes = base58Decode(m[0]);
    if (bytes && bytes.length === 64 && isKeypairBytes(bytes)) found.push({ line: lineOf(text, m.index), kind: 'a private key (base58)' });
  }
  for (const m of text.matchAll(/-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED |DSA )?PRIVATE KEY-----/g)) {
    found.push({ line: lineOf(text, m.index), kind: 'a PEM private key' });
  }
  if (bip39Words()) {
    for (const m of text.matchAll(/\b[a-z]{3,8}(?:[ \t]+[a-z]{3,8}){11,23}\b/g)) {
      const words = m[0].trim().split(/[ \t]+/);
      for (const size of [24, 21, 18, 15, 12]) {
        let hit = false;
        for (let i = 0; i + size <= words.length; i += 1) {
          if (validMnemonic(words.slice(i, i + size))) {
            found.push({ line: lineOf(text, m.index), kind: `a ${size}-word seed phrase` });
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
    }
  }
  const keyed = /https?:\/\/[^\s'"`<>]*?(?:[?&](?:api[-_]?key|apikey|token|access[-_]?token)=([A-Za-z0-9_-]{16,})|\/v2\/([A-Za-z0-9_-]{20,})|quiknode\.pro\/([A-Za-z0-9]{20,}))/gi;
  for (const m of text.matchAll(keyed)) found.push({ line: lineOf(text, m.index), kind: 'an RPC URL with an API key in it (use the RPC proxy; keep keys server-side)' });
  const base = path.basename(name);
  if (/^\.env(\..+)?$/.test(base) && base !== '.env.example') found.push({ line: 1, kind: `a ${base} file (secrets files never belong in git)` });
  return found;
}

function scanBlob(label, buffer, findings) {
  if (buffer.length > MAX_BYTES) return;
  if (buffer.subarray(0, 8000).includes(0)) return; // binary
  for (const f of findSecrets(buffer.toString('utf8'), label)) findings.push({ file: label, ...f });
}

function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { staged: 'boolean', dist: 'boolean', history: 'boolean', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (flags.help) {
    console.log('Usage: npm run scan -- [--staged | --dist | --history] [--json]');
    return 0;
  }
  const findings = [];
  let what;
  if (flags.staged) {
    what = 'the files staged for commit';
    if (!isGitRepo()) {
      console.log('Not a git repository, so nothing is staged.');
      return 0;
    }
    for (const name of git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean)) {
      try {
        scanBlob(name, git(['show', `:${name}`], { encoding: 'buffer' }), findings);
      } catch {
        // unreadable (submodule or deleted)
      }
    }
  } else if (flags.history) {
    what = 'every file in git history';
    if (!isGitRepo()) {
      console.log('Not a git repository, so there is no history.');
      return 0;
    }
    const seen = new Set();
    for (const line of git(['rev-list', '--objects', '--all']).split('\n')) {
      const [sha, ...rest] = line.split(' ');
      if (!sha || seen.has(sha) || !rest.length) continue;
      seen.add(sha);
      let type;
      try {
        type = git(['cat-file', '-t', sha]).trim();
      } catch {
        continue;
      }
      if (type !== 'blob') continue;
      scanBlob(`${rest.join(' ')} (${sha.slice(0, 8)})`, git(['cat-file', '-p', sha], { encoding: 'buffer' }), findings);
    }
  } else if (flags.dist) {
    what = 'the built game in dist/';
    const files = [];
    walk(path.join(ROOT, 'dist'), files);
    if (!files.length) {
      console.log('dist/ is empty. Build the game first (npm run build, or npm run share builds it for devnet).');
      return 1;
    }
    for (const f of files) scanBlob(rel(f), fs.readFileSync(f), findings);
  } else {
    what = 'the game folder';
    let files;
    if (isGitRepo()) files = git(['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean).map((f) => path.join(ROOT, f));
    else {
      files = [];
      walk(ROOT, files);
    }
    for (const f of files) {
      if (!fs.existsSync(f)) continue;
      scanBlob(rel(f), fs.readFileSync(f), findings);
    }
  }

  if (flags.json) console.log(JSON.stringify({ ok: findings.length === 0, scanned: what, findings }, null, 2));
  else if (!findings.length) console.log(`No secrets found in ${what}.${bip39Words() ? '' : ' (Seed-phrase check skipped: the word list is not installed.)'}`);
  else {
    console.log(`Found ${findings.length} possible secret(s) in ${what}. Nothing was printed or changed:`);
    for (const f of findings) console.log(`  ${f.file}:${f.line}: ${f.kind}`);
    console.log('Move keys into .keys/ (ignored by git) and RPC keys into .env.local or your host\'s secret store (npm run secret-set, typed by you).');
    console.log('If a real key was ever committed or pushed, treat it as leaked: move its funds to a new wallet now (/solana-games:incident).');
  }
  return findings.length ? 1 : 0;
}

process.exitCode = main();

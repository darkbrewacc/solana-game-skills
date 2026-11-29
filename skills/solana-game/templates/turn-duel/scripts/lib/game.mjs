// Shared helpers for the game scripts: paths, the stack file, run.json, ports, plain JSON-RPC,
// base58, keys and the watched-path hash. Plain Node with no dependencies (Node 22.20+).

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const rel = (p) => path.relative(ROOT, p) || '.';

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** The stack this game was made with: .solana-game/stack.json, else the package copy next to the template. */
export function loadStack() {
  const candidates = [path.join(ROOT, '.solana-game', 'stack.json'), path.join(ROOT, '..', '..', 'stack.json')];
  for (const file of candidates) {
    const stack = readJson(file);
    if (stack && stack.id) return stack;
  }
  return null;
}

export const RUN_FILE = path.join(ROOT, '.solana-game', 'run.json');
export const STATE_FILE = path.join(ROOT, '.solana-game', 'state.json');

export function readRun() {
  return readJson(RUN_FILE, {}) || {};
}

export function updateRun(patch) {
  const next = { ...readRun(), ...patch };
  for (const [key, value] of Object.entries(next)) if (value == null) delete next[key];
  writeJson(RUN_FILE, next);
  return next;
}

export function updateState(patch) {
  const current = readJson(STATE_FILE, null);
  if (!current) return null; // only games made by new-game have a state file
  const next = { ...current, ...patch };
  writeJson(STATE_FILE, next);
  return next;
}

export function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** The command line of a running process, or '' (used so we never kill a reused pid). */
export function processCommand(pid) {
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function canBind(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen({ port, host, exclusive: true });
  });
}

function somethingListens(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Free means: nothing answers on it (any address) and we can bind it on 127.0.0.1 and the wildcard. */
export async function portIsFree(port, host = '127.0.0.1') {
  if (await somethingListens(port, '127.0.0.1')) return false;
  if (await somethingListens(port, '::1')) return false;
  return (await canBind(port, host)) && (await canBind(port, '0.0.0.0'));
}

/** The first port at or after `start` (stepping by `step`) where every port in `group` offsets is free. */
export async function findFreePorts(start, group = [0], step = 10, tries = 40) {
  for (let i = 0; i < tries; i += 1) {
    const base = start + i * step;
    let ok = true;
    for (const offset of group) {
      if (!(await portIsFree(base + offset))) {
        ok = false;
        break;
      }
    }
    if (ok) return base;
  }
  throw new Error(`No free ports found near ${start}. Close other local chains or dev servers and try again.`);
}

export const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1', '0.0.0.0']);

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isLocalUrl(url) {
  return LOCAL_HOSTS.has(hostOf(url));
}

export async function rpcCall(url, method, params = [], timeoutMs = 15000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await res.json();
  if (body.error) {
    const err = new Error(body.error.message || JSON.stringify(body.error));
    err.rpcError = body.error;
    throw err;
  }
  return body.result;
}

/** 'mainnet' | 'devnet' | 'testnet' | 'local' | 'unknown', from the genesis hash and the RPC host. */
export function clusterFrom(genesisHash, url, stack = loadStack()) {
  const clusters = (stack && stack.clusters) || {};
  for (const name of ['mainnet', 'devnet', 'testnet']) {
    if (clusters[name] && clusters[name].genesisHash === genesisHash) return name;
  }
  if (isLocalUrl(url)) return 'local';
  return 'unknown';
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function base58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

export function base58Decode(text) {
  let n = 0n;
  for (const ch of text) {
    const v = B58.indexOf(ch);
    if (v < 0) return null;
    n = n * 58n + BigInt(v);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const ch of text) {
    if (ch !== '1') break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

/** True when 64 bytes are an ed25519 seed followed by its own public key (a real Solana keypair). */
export function isKeypairBytes(bytes) {
  if (!bytes || bytes.length !== 64) return false;
  try {
    const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(bytes.slice(0, 32))]);
    const pub = crypto.createPublicKey(crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }));
    const raw = pub.export({ format: 'der', type: 'spki' }).subarray(-32);
    return Buffer.compare(raw, Buffer.from(bytes.slice(32))) === 0;
  } catch {
    return false;
  }
}

/** The public key (base58) of a keypair file, without printing or returning any secret bytes. */
export function publicKeyOfFile(file) {
  const bytes = readJson(file);
  if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error(`${rel(file)} is not a keypair file.`);
  return base58Encode(Uint8Array.from(bytes.slice(32)));
}

/** Makes a new keypair file (mode 600). Refuses to overwrite. Returns the public key only. */
export function createKeypairFile(file) {
  if (fs.existsSync(file)) throw new Error(`${rel(file)} already exists; it was not changed.`);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify([...seed, ...pub]), { mode: 0o600, flag: 'wx' });
  return base58Encode(pub);
}

export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function listFiles(root, relDir, out) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(root, relDir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'target') continue;
    const child = relDir ? `${relDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) listFiles(root, child, out);
    else if (entry.isFile()) out.push(child);
  }
}

/** docs/architecture.md §7a: sha256 over sorted "<path>\0<sha256 of bytes>\n" lines. */
export function hashPaths(root, relPaths) {
  const files = [];
  for (const p of relPaths) {
    const full = path.join(root, p);
    let stat;
    try {
      stat = fs.lstatSync(full); // symbolic links are skipped (architecture §7a)
    } catch {
      continue;
    }
    if (stat.isDirectory()) listFiles(root, p.replace(/\/$/, ''), files);
    else if (stat.isFile()) files.push(p);
  }
  files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(`${f}\0${sha256Hex(fs.readFileSync(path.join(root, f)))}\n`);
  return hash.digest('hex');
}

export const WATCHED_PATHS = ['programs/turn_duel/src', 'src/kernel', 'src/generated'];
export const watchedHash = (root = ROOT) => hashPaths(root, WATCHED_PATHS);
export const GUARD_PATHS = ['scripts/guard', '.claude/settings.json', '.githooks/pre-commit', 'scripts/scan.mjs', 'scripts/check.mjs', 'scripts/lib/game.mjs', '.claude/skills', '.claude/commands', '.claude/agents'];
export const guardsHash = (root = ROOT) => hashPaths(root, GUARD_PATHS);

/** A program on PATH (or null). */
export function which(cmd) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, cmd);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {
      // keep looking
    }
  }
  return null;
}

/** Synced folders where a game should not live (they can wipe or lock build folders). */
export function syncedFolderReason(dir) {
  const home = os.homedir();
  const p = path.resolve(dir);
  const rules = [
    [path.join(home, 'Library', 'Mobile Documents'), 'iCloud Drive'],
    [path.join(home, 'Library', 'CloudStorage'), 'a cloud storage folder'],
    [path.join(home, 'Dropbox'), 'Dropbox'],
    [path.join(home, 'OneDrive'), 'OneDrive'],
    [path.join(home, 'Google Drive'), 'Google Drive'],
  ];
  for (const [prefix, name] of rules) if (p === prefix || p.startsWith(prefix + path.sep)) return name;
  return null;
}

export function parseFlags(argv, spec) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      out._.push(arg);
      continue;
    }
    const [name, inline] = arg.slice(2).split('=', 2);
    if (spec[name] === 'boolean') out[name] = true;
    else if (spec[name] === 'string') {
      const value = inline ?? argv[i + 1];
      if (inline === undefined) i += 1;
      if (value === undefined) throw new Error(`--${name} needs a value.`);
      out[name] = value;
    } else throw new Error(`Unknown option --${name}.`);
  }
  return out;
}

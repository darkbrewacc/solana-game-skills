// Path and file helpers shared by the guards. Nothing here writes files or
// touches the network. Reads are size-capped and refuse key locations.
import { statSync, readFileSync, realpathSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export function homeDir() {
  return process.env.HOME || homedir();
}

export function expandHome(p, home = homeDir()) {
  const s = String(p);
  if (s === '~') return home;
  if (s.startsWith('~/')) return path.join(home, s.slice(2));
  return s.replace(/^\$\{?HOME\}?(?=\/|$)/, home);
}

// Resolve a path the way a shell would see it from `cwd`.
export function resolveFrom(cwd, p, home = homeDir()) {
  if (p === undefined || p === null || p === '') return null;
  return path.resolve(cwd || '/', expandHome(p, home));
}

// realpath of the deepest existing ancestor plus the rest, so a symlink or
// `..` cannot hide where a path really points.
export function realish(abs) {
  if (!abs) return abs;
  let cur = path.resolve(abs);
  const rest = [];
  for (let i = 0; i < 256; i++) {
    try {
      const real = realpathSync(cur);
      return rest.length ? path.join(real, ...rest.reverse()) : real;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return path.resolve(abs);
      rest.push(path.basename(cur));
      cur = parent;
    }
  }
  return path.resolve(abs);
}

export function isInside(child, parent) {
  if (!child || !parent) return false;
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function isDir(p) {
  try { return statSync(p).isDirectory(); } catch { return false; }
}

export function isFile(p) {
  try { return statSync(p).isFile(); } catch { return false; }
}

export function fileSize(p) {
  try { const s = statSync(p); return s.isFile() ? s.size : -1; } catch { return -1; }
}

// Walk up from `start` to the folder that holds `.solana-game/`.
export function findGameRoot(start) {
  if (!start) return null;
  let cur = path.resolve(String(start));
  for (let i = 0; i < 256; i++) {
    if (isDir(path.join(cur, '.solana-game'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
  return null;
}

// Game roots for a list of paths (files or folders), checking both the path
// as written and where it really points.
export function gameRootsFor(paths) {
  const roots = new Set();
  for (const p of paths) {
    if (!p) continue;
    for (const candidate of [p, realish(p)]) {
      const r = findGameRoot(candidate);
      if (r) roots.add(r);
    }
  }
  return [...roots];
}

export function toPosix(p) {
  return String(p).split(path.sep).join('/');
}

// ---- key locations -------------------------------------------------------

export function solanaConfigDir(home = homeDir()) {
  return path.join(home, '.config', 'solana');
}

export function isUnderSolanaConfig(abs, home = homeDir()) {
  if (!abs) return false;
  const dir = solanaConfigDir(home);
  return isInside(abs, dir) || isInside(realish(abs), realish(dir));
}

export function hasKeysSegment(abs) {
  if (!abs) return false;
  return toPosix(abs).split('/').includes('.keys') || toPosix(realish(abs)).split('/').includes('.keys');
}

export function keypairNameLike(abs) {
  const b = path.basename(String(abs)).toLowerCase();
  return b.includes('keypair') || b === 'id.json' || /^deployer[^/]*\.json$/.test(b);
}

export function isEnvProduction(abs) {
  const b = path.basename(String(abs));
  return b === '.env.production' || b.startsWith('.env.production.');
}

export function looksLikeKeyPath(abs, home = homeDir()) {
  return isUnderSolanaConfig(abs, home) || hasKeysSegment(abs) || keypairNameLike(abs);
}

// ---- reads ---------------------------------------------------------------

function readCapped(abs, maxBytes) {
  let fd;
  try {
    const size = fileSize(abs);
    if (size < 0 || size > maxBytes) return null;
    fd = openSync(abs, 'r');
    const buf = Buffer.alloc(size);
    let off = 0;
    while (off < size) {
      const n = readSync(fd, buf, off, size - off, off);
      if (n <= 0) break;
      off += n;
    }
    if (buf.subarray(0, off).includes(0)) return null; // binary
    return buf.subarray(0, off).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) { try { closeSync(fd); } catch { /* ignore */ } }
  }
}

// Read a text file the analysis needs (package.json, Anchor.toml, a script).
// Never reads key locations.
export function safeReadText(abs, maxBytes = 512 * 1024) {
  if (!abs || looksLikeKeyPath(abs) || isEnvProduction(abs)) return null;
  return readCapped(abs, maxBytes);
}

// key-guard only: open a small file to decide whether it holds a key. The
// caller keeps a yes/no answer and never prints the text.
export function readForKeyCheck(abs, maxBytes = 16 * 1024) {
  return readCapped(abs, maxBytes);
}

export function readJsonFile(abs, maxBytes = 2 * 1024 * 1024) {
  const text = readCapped(abs, maxBytes);
  if (text === null) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function readTextFile(abs, maxBytes = 2 * 1024 * 1024) {
  return readCapped(abs, maxBytes);
}

export function readFileBytes(abs) {
  try { return readFileSync(abs); } catch { return null; }
}

// Expand a shell glob in an absolute path against the real file system
// (*, ? and [...] within one folder name; dotfiles match too, to be safe).
export function expandGlob(absPattern, limit = 200) {
  const parts = toPosix(absPattern).split('/');
  let paths = [parts[0] === '' ? '/' : parts[0]];
  for (const seg of parts.slice(1)) {
    if (!seg) continue;
    const next = [];
    if (!/[*?[]/.test(seg)) {
      for (const p of paths) next.push(path.join(p, seg));
    } else {
      const re = new RegExp(`^${seg.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^')}$`);
      for (const p of paths) {
        let names = [];
        try { names = readdirSync(p); } catch { continue; }
        for (const n of names) if (re.test(n)) next.push(path.join(p, n));
      }
    }
    paths = next.slice(0, limit);
    if (!paths.length) break;
  }
  return paths;
}

// Synced-folder check used by session-status (iCloud, Dropbox, OneDrive, Google Drive).
export function syncedFolderName(abs, home = homeDir()) {
  const p = toPosix(abs);
  const h = toPosix(home);
  if (p.startsWith(`${h}/Library/Mobile Documents/`)) return 'iCloud Drive';
  if (p.startsWith(`${h}/Library/CloudStorage/`)) {
    const vendor = p.slice(`${h}/Library/CloudStorage/`.length).split('/')[0] || '';
    if (/^GoogleDrive/i.test(vendor)) return 'Google Drive';
    if (/^OneDrive/i.test(vendor)) return 'OneDrive';
    if (/^Dropbox/i.test(vendor)) return 'Dropbox';
    if (/^Box/i.test(vendor)) return 'Box';
    return 'a cloud-storage app';
  }
  if (/\/Dropbox(\/|$)/.test(p)) return 'Dropbox';
  if (/\/OneDrive[^/]*(\/|$)/.test(p)) return 'OneDrive';
  if (/\/Google Drive(\/|$)/.test(p)) return 'Google Drive';
  return null;
}

// The watched-hash algorithm from docs/architecture.md section 7a.
//
// List every watched file as its game-root-relative POSIX path, sort the list (plain string
// sort), then compute sha256 over the concatenation of "<path>\0<sha256 hex of file bytes>\n"
// for each file. Output lowercase hex. Missing folders contribute nothing.
//
// Folders are walked recursively, skipping node_modules/, target/ and dotfiles. A path listed
// explicitly (such as .claude/settings.json) is included even when it starts with a dot.
// Only regular files count: symbolic links are skipped.
//
// check.mjs and done-guard in each game implement the same algorithm on their own, because
// games do not get this lib folder. Keep all three in step with architecture.md.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Paths that check.mjs and done-guard watch. */
export const WATCHED_PATHS = Object.freeze(['programs/turn_duel/src/', 'src/kernel/', 'src/generated/']);
/** Paths behind lock.json "guardsHash". */
export const GUARD_PATHS = Object.freeze(['scripts/guard/', '.claude/settings.json', '.githooks/pre-commit', 'scripts/scan.mjs', 'scripts/check.mjs', 'scripts/lib/game.mjs', '.claude/skills/', '.claude/commands/', '.claude/agents/']);
/** Paths behind lock.json "kernelHash": the template kernel, so an upgrade can tell whether it was edited. */
export const KERNEL_PATHS = Object.freeze(['src/kernel/']);

const SKIP_DIRS = new Set(['node_modules', 'target']);

/** sha256 of a buffer or string, lowercase hex. */
export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

function walk(root, relDir, out) {
  let entries;
  try {
    entries = fs.readdirSync(path.join(root, relDir), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const rel = relDir ? path.join(relDir, entry.name) : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(root, rel, out);
    } else if (entry.isFile()) {
      out.add(toPosix(rel));
    }
  }
}

/**
 * Every file the algorithm covers, as sorted game-root-relative POSIX paths.
 * @param {string} root game root
 * @param {readonly string[]} entries folders (walked) or files (taken as they are)
 */
export function listWatchedFiles(root, entries) {
  const out = new Set();
  for (const raw of entries) {
    const rel = raw.replace(/\\/g, '/').replace(/\/+$/, '');
    if (!rel) continue;
    const abs = path.join(root, ...rel.split('/'));
    let st;
    try {
      st = fs.lstatSync(abs);
    } catch {
      continue; // missing paths contribute nothing
    }
    if (st.isDirectory()) walk(root, path.join(...rel.split('/')), out);
    else if (st.isFile()) out.add(rel);
  }
  return [...out].sort();
}

/**
 * The watched hash of `entries` under `root`.
 * @param {string} root
 * @param {readonly string[]} [entries]
 */
export function watchedHash(root, entries = WATCHED_PATHS) {
  const files = listWatchedFiles(root, entries);
  let text = '';
  for (const rel of files) {
    const bytes = fs.readFileSync(path.join(root, ...rel.split('/')));
    text += `${rel}\0${sha256Hex(bytes)}\n`;
  }
  return sha256Hex(Buffer.from(text, 'utf8'));
}

/** lock.json "guardsHash" for a game root. */
export function guardsHash(root) {
  return watchedHash(root, GUARD_PATHS);
}

/** lock.json "kernelHash" for a game root. */
export function kernelHash(root) {
  return watchedHash(root, KERNEL_PATHS);
}

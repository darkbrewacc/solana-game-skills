// The watched-hash format from docs/architecture.md section 7a. check.mjs
// computes the same value; done-guard and session-status compare against it.
//
//   1. List every file under the watched folders (recursively), skipping
//      node_modules/, target/ and dotfiles, plus any single files named.
//   2. Use game-root-relative POSIX paths and sort them with a plain string sort.
//   3. sha256 over the concatenation of "<path>\0<sha256 hex of file bytes>\n".
//   4. Lowercase hex. Missing folders and files contribute nothing.
//
// Symbolic links are skipped everywhere (files, folders and named entries), the
// same in all three implementations (architecture section 7a).
import { createHash } from 'node:crypto';
import { readdirSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const WATCHED_DIRS = ['programs/turn_duel/src', 'src/kernel', 'src/generated'];
export const GUARD_ENTRIES = [{ dir: 'scripts/guard' }, { file: '.claude/settings.json' }, { file: '.githooks/pre-commit' }, { file: 'scripts/scan.mjs' }, { file: 'scripts/check.mjs' }, { file: 'scripts/lib/game.mjs' }, { dir: '.claude/skills' }, { dir: '.claude/commands' }, { dir: '.claude/agents' }];

function walk(root, relDir, out) {
  let entries;
  try { entries = readdirSync(path.join(root, relDir), { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'target') continue;
    const rel = relDir ? `${relDir}/${e.name}` : e.name;
    if (e.isDirectory()) { walk(root, rel, out); continue; }
    if (e.isFile()) out.push(rel);
  }
}

export function listEntries(root, entries) {
  const files = [];
  for (const e of entries) {
    if (e.dir) {
      const rel = e.dir.replace(/\/+$/, '');
      try { if (lstatSync(path.join(root, rel)).isDirectory()) walk(root, rel, files); } catch { /* missing */ }
    } else if (e.file) {
      try { if (lstatSync(path.join(root, e.file)).isFile()) files.push(e.file); } catch { /* missing */ }
    }
  }
  return [...new Set(files)].sort();
}

export function hashEntries(root, entries) {
  const h = createHash('sha256');
  for (const rel of listEntries(root, entries)) {
    let bytes;
    try { bytes = readFileSync(path.join(root, rel)); } catch { continue; }
    h.update(`${rel}\0${createHash('sha256').update(bytes).digest('hex')}\n`);
  }
  return h.digest('hex');
}

export function watchedHash(root) {
  return hashEntries(root, WATCHED_DIRS.map((dir) => ({ dir })));
}

export function guardsHash(root) {
  return hashEntries(root, GUARD_ENTRIES);
}

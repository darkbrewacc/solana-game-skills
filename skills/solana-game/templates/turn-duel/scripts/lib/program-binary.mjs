// Which program binary to load (bots, tests, the local chain): a build of your own in
// target/deploy/ wins; otherwise the shipped prebuilt/turn_duel.so, after checking it against
// prebuilt/SHA256SUMS. Plain Node so every script can share it; types in program-binary.d.mts.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const TARGET_SO = 'target/deploy/turn_duel.so';
const PREBUILT_SO = 'prebuilt/turn_duel.so';
const SOURCE_DIR = 'programs/turn_duel/src';

/** sha256 of a file, lowercase hex. */
export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function rustFiles(root) {
  const out = [];
  const walk = (rel) => {
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const child = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && entry.name.endsWith('.rs')) out.push(child);
    }
  };
  walk(SOURCE_DIR);
  // Byte order, like `LC_ALL=C sort` (the paths are plain ASCII).
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The program source hash, computed the way prebuilt/BUILD-INFO.json "sourceSha256Method" says:
 * find programs/turn_duel/src -type f -name '*.rs' | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
 */
export function sourceSha256(root) {
  const lines = rustFiles(root).map((rel) => `${sha256File(path.join(root, rel))}  ${rel}\n`);
  return crypto.createHash('sha256').update(lines.join('')).digest('hex');
}

function newestSource(root) {
  let newest = null;
  for (const rel of rustFiles(root)) {
    const mtimeMs = fs.statSync(path.join(root, rel)).mtimeMs;
    if (!newest || mtimeMs > newest.mtimeMs) newest = { rel, mtimeMs };
  }
  return newest;
}

function expectedPrebuiltHash(root) {
  const sums = path.join(root, 'prebuilt', 'SHA256SUMS');
  if (!fs.existsSync(sums)) return null;
  for (const line of fs.readFileSync(sums, 'utf8').split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?turn_duel\.so$/.exec(line.trim());
    if (match) return match[1];
  }
  return null;
}

/**
 * @param {string} root the game (or template) folder
 * @returns {{ path: string, source: 'target' | 'prebuilt', notes: string[] }}
 */
export function findProgramBinary(root) {
  const notes = [];
  const target = path.join(root, TARGET_SO);
  if (fs.existsSync(target)) {
    const newest = newestSource(root);
    if (newest && newest.mtimeMs > fs.statSync(target).mtimeMs) {
      notes.push(
        `${newest.rel} changed after ${TARGET_SO} was built, so this runs your last build, not your latest change. Rebuild with npm run build:program.`,
      );
    }
    return { path: target, source: 'target', notes };
  }

  const prebuilt = path.join(root, PREBUILT_SO);
  if (!fs.existsSync(prebuilt)) {
    throw new Error(`There is no program binary: neither ${TARGET_SO} nor ${PREBUILT_SO} exists. Restore prebuilt/ from the template, or build the program (npm run build:program).`);
  }
  const expected = expectedPrebuiltHash(root);
  if (!expected) throw new Error('prebuilt/SHA256SUMS is missing or has no line for turn_duel.so, so the shipped binary cannot be checked.');
  if (sha256File(prebuilt) !== expected) {
    throw new Error(`${PREBUILT_SO} does not match prebuilt/SHA256SUMS. Restore it from the template, or build the program yourself (npm run build:program).`);
  }
  try {
    const info = JSON.parse(fs.readFileSync(path.join(root, 'prebuilt', 'BUILD-INFO.json'), 'utf8'));
    if (info.sourceSha256 && info.sourceSha256 !== sourceSha256(root)) {
      notes.push(`The program source changed since ${PREBUILT_SO} was built, so this runs the shipped program, not your changes. Rebuild with npm run build:program.`);
    }
  } catch {
    notes.push('prebuilt/BUILD-INFO.json is missing or unreadable, so I could not check that the shipped binary matches the source.');
  }
  return { path: prebuilt, source: 'prebuilt', notes };
}

// Stack file loading and version helpers shared by doctor, new-game and the repo tools.
// Plain Node, no dependencies. Kept to syntax that older Node versions can still parse,
// so doctor can run on an old Node and tell the person to upgrade.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** skills/solana-game/scripts */
export const SCRIPTS_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** skills/solana-game */
export const SKILL_ROOT = path.dirname(SCRIPTS_DIR);
/** skills */
export const SKILLS_DIR = path.dirname(SKILL_ROOT);
/** The package stack file: skills/solana-game/stack.json */
export const STACK_FILE = path.join(SKILL_ROOT, 'stack.json');

/**
 * Read and parse a stack file. Throws a plain-English error when it is missing or broken.
 * @param {string} [file]
 */
export function loadStack(file = STACK_FILE) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`Could not read the stack file at ${file} (${err.code || err.message}).`);
  }
  let stack;
  try {
    stack = JSON.parse(text);
  } catch (err) {
    throw new Error(`The stack file at ${file} is not valid JSON (${err.message}).`);
  }
  if (!stack || typeof stack !== 'object' || typeof stack.id !== 'string') {
    throw new Error(`The file at ${file} does not look like a stack file (it has no "id").`);
  }
  return stack;
}

const VERSION_IN_TEXT = /(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?/;
const VERSION_EXACT = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Parse an exact version such as "4.2.2", "v1.2.2" or "2.0.0-rc.4".
 * @param {string} text
 * @returns {{major:number, minor:number, patch:number, pre:string[], raw:string} | null}
 */
export function parseVersion(text) {
  if (typeof text !== 'string') return null;
  const m = VERSION_EXACT.exec(text.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ''}`,
  };
}

/**
 * Find the first x.y.z (with an optional pre-release tag) inside a line of tool output.
 * @param {string} text
 * @returns {string | null}
 */
export function extractVersion(text) {
  if (typeof text !== 'string') return null;
  const m = VERSION_IN_TEXT.exec(text);
  if (!m) return null;
  return `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ''}`;
}

function comparePre(a, b) {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1; // a release is newer than its pre-releases
  if (b.length === 0) return -1;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    const an = /^\d+$/.test(a[i]);
    const bn = /^\d+$/.test(b[i]);
    if (an && bn) {
      const d = Number(a[i]) - Number(b[i]);
      if (d !== 0) return d < 0 ? -1 : 1;
    } else if (an !== bn) {
      return an ? -1 : 1;
    } else if (a[i] !== b[i]) {
      return a[i] < b[i] ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Compare two versions with semver precedence. Returns -1, 0 or 1.
 * Throws when either side is not a version.
 */
export function compareVersions(a, b) {
  const va = typeof a === 'string' ? parseVersion(a) : a;
  const vb = typeof b === 'string' ? parseVersion(b) : b;
  if (!va || !vb) throw new Error(`Cannot compare versions "${a}" and "${b}".`);
  for (const key of ['major', 'minor', 'patch']) {
    if (va[key] !== vb[key]) return va[key] < vb[key] ? -1 : 1;
  }
  return comparePre(va.pre, vb.pre);
}

/** True when `found` is the same as or newer than `min`. */
export function versionAtLeast(found, min) {
  return compareVersions(found, min) >= 0;
}

/**
 * Parse a platform-tools tag such as "v1.57" into [1, 57].
 * @param {string} tag
 * @returns {number[] | null}
 */
export function parseToolsTag(tag) {
  if (typeof tag !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/.exec(tag.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0)];
}

/** Compare two platform-tools tags ("v1.43" < "v1.57"). */
export function compareToolsTags(a, b) {
  const pa = parseToolsTag(a);
  const pb = parseToolsTag(b);
  if (!pa || !pb) throw new Error(`Cannot compare platform-tools versions "${a}" and "${b}".`);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * The owner/repo part of a GitHub URL, or null.
 * @param {string} url
 */
export function githubRepo(url) {
  if (typeof url !== 'string') return null;
  const m = /^https:\/\/github\.com\/([^/\s]+\/[^/\s#?]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? m[1] : null;
}

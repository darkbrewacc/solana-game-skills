// Shared helpers for the maintainer tools in tools/. Not shipped to games.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Pull `--root <dir>` out of argv. Tests use it to point a tool at a fixture repo. */
export function takeRoot(argv) {
  const rest = [];
  let root = REPO_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root') {
      root = path.resolve(argv[i + 1] || '.');
      i += 1;
    } else if (argv[i].startsWith('--root=')) {
      root = path.resolve(argv[i].slice('--root='.length));
    } else {
      rest.push(argv[i]);
    }
  }
  return { root, rest };
}

export function stackPath(root) {
  return path.join(root, 'skills', 'solana-game', 'stack.json');
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Escape a value for a Markdown table cell. */
export function mdCell(value) {
  if (value === null || value === undefined || value === '') return '';
  const text = Array.isArray(value) ? value.join(', ') : String(value);
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** True when running inside GitHub Actions, where annotations show up on the pull request. */
export function inGitHubActions() {
  return process.env.GITHUB_ACTIONS === 'true';
}

/** A GitHub Actions annotation line. */
export function annotation(level, file, line, message) {
  const props = [file ? `file=${file}` : null, line ? `line=${line}` : null].filter(Boolean).join(',');
  const clean = String(message).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return `::${level}${props ? ` ${props}` : ''}::${clean}`;
}

/** "^1.69.0" -> 1, "1.x" -> 1, "~1.95" -> 1, "latest" -> null. */
export function specMajor(spec) {
  if (spec === undefined || spec === null) return null;
  const m = /^\s*(?:[\^~=v]|>=|<=|>|<)?\s*(\d+)(?:[.\s]|$)/.exec(String(spec));
  return m ? Number(m[1]) : null;
}

/** "@scope/name@1.2.3" -> { name: "@scope/name", spec: "1.2.3" }; "name" -> { name, spec: null }. */
export function splitPackageSpec(arg) {
  const text = String(arg).trim();
  const at = text.lastIndexOf('@');
  if (at > 0) return { name: text.slice(0, at), spec: text.slice(at + 1) || null };
  return { name: text, spec: null };
}

const STOP_WORDS = new Set(['npm', 'cargo', 'crates', 'rust', 'node']);

/**
 * Turn stack.json "avoid" entries into package names an install could name.
 * "@solana/web3.js@1.x in new client code" -> { name: "@solana/web3.js", major: 1 }
 * "BOLT ECS (bolt-lang, bolt-cli, @magicblock-labs/bolt-sdk)" -> three names
 * "Homebrew solana" -> { name: "solana", installers: ["brew"] }
 * "@magicblock-labs/ephemeral-rollups-sdk (npm)" -> npm installs only
 */
export function avoidTargets(stack) {
  const out = [];
  for (const entry of (stack && stack.avoid) || []) {
    const raw = String(entry.name || '');
    const brew = /^homebrew\s+(\S+)/i.exec(raw);
    if (brew) {
      out.push({ name: brew[1].toLowerCase(), major: null, installers: ['brew'], entry });
      continue;
    }
    const paren = /\(([^)]*)\)/.exec(raw);
    const main = raw.replace(/\([^)]*\)/g, ' ').trim().split(/\s+(?:in|at)\s+/)[0].trim();
    const npmOnly = !!(paren && /^\s*npm\s*$/i.test(paren[1]));
    const tokens = [main, ...(paren ? paren[1].split(',') : [])].map((s) => s.trim()).filter(Boolean);
    for (const token of tokens) {
      const m = /^(@?[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)?)(?:@(\S+))?$/i.exec(token);
      if (!m) continue;
      const name = m[1].toLowerCase();
      if (STOP_WORDS.has(name)) continue;
      out.push({ name, major: m[2] ? specMajor(m[2]) : null, installers: npmOnly ? ['npm'] : null, entry });
    }
  }
  return out;
}

/** Walk a folder for files, skipping build output, dependencies, keys and dot-folders. */
export function walkFiles(dir, { skip = ['node_modules', 'target', 'dist', '.git', '.keys', 'test-ledger', '.anchor', '.surfpool'], match = () => true } = {}) {
  const out = [];
  const visit = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (skip.includes(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && match(full)) out.push(full);
    }
  };
  visit(dir);
  return out.sort();
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

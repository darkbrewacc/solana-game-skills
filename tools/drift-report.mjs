#!/usr/bin/env node
// drift-report.mjs: compares the pins in stack.json with the newest releases. Read-only and
// informational: it always exits 0, so the nightly "latest" lane reports drift without failing.
//
//   node tools/drift-report.mjs [--markdown | --json] [--root <dir>]
//
// Sources (public, read-only): GitHub releases for the Solana CLI (Agave), Anchor and Surfpool,
// the npm registry for npm pins, and crates.io for crate pins. Set GITHUB_TOKEN or GH_TOKEN to
// avoid GitHub's anonymous rate limit.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

import { compareVersions, githubRepo, parseVersion } from '../skills/solana-game/scripts/lib/stack.mjs';
import { mdCell, readJson, stackPath, takeRoot } from './lib/common.mjs';

/** stack.json has no repo for the Solana CLI; Anza publishes it as Agave. */
export const SOLANA_REPO = 'anza-xyz/agave';
const USER_AGENT = 'solana-game-skills-drift-report (https://github.com/darkbrewacc/solana-game-skills)';
const DAY = 86400000;

/** What to compare: [{ kind, name, pinned, source }]. */
export function driftTargets(stack) {
  const tc = stack.toolchain || {};
  const out = [];
  if (tc.solana && tc.solana.pinned) out.push({ kind: 'tool', name: 'Solana CLI (Agave)', pinned: tc.solana.pinned, source: { type: 'github', repo: SOLANA_REPO } });
  if (tc.anchor && tc.anchor.pinned) out.push({ kind: 'tool', name: 'Anchor CLI', pinned: tc.anchor.pinned, source: { type: 'github', repo: githubRepo(tc.anchor.repo) || 'otter-sec/anchor' } });
  if (tc.surfpool && tc.surfpool.pinned) out.push({ kind: 'tool', name: 'Surfpool', pinned: tc.surfpool.pinned, source: { type: 'github', repo: githubRepo(tc.surfpool.repo) || 'solana-foundation/surfpool' } });
  for (const [name, pinned] of Object.entries(stack.npm || {})) out.push({ kind: 'npm', name, pinned, source: { type: 'npm', name } });
  for (const [name, pinned] of Object.entries(stack.crates || {})) out.push({ kind: 'crate', name, pinned, source: { type: 'crate', name } });
  return out;
}

/** Compare one pin with its newest release. */
export function classify(target, newest, { now = Date.now(), minAgeDays = 14 } = {}) {
  if (!newest || newest.error) return { ...target, newest: null, published: null, ageDays: null, status: 'unknown', note: newest && newest.error ? newest.error : 'no data' };
  const ageDays = newest.published ? Math.floor((now - Date.parse(newest.published)) / DAY) : null;
  const base = { ...target, newest: newest.version, published: newest.published || null, ageDays };
  const pinIsExact = !!parseVersion(target.pinned);
  if (!pinIsExact) {
    const pinParts = String(target.pinned).split('.');
    const newParts = String(newest.version).split('.');
    const same = pinParts.every((p, i) => newParts[i] === p);
    return { ...base, status: same ? 'within pin' : 'newer line', note: same ? `the pin "${target.pinned}" already allows ${newest.version}` : `a newer line than "${target.pinned}"` };
  }
  if (!parseVersion(newest.version)) return { ...base, status: 'unknown', note: `could not read "${newest.version}"` };
  const cmp = compareVersions(newest.version, target.pinned);
  if (cmp === 0) return { ...base, status: 'current', note: '' };
  if (cmp < 0) return { ...base, status: 'pin is ahead', note: 'the pin is newer than the latest release tag' };
  if (ageDays === null) return { ...base, status: 'newer', note: 'release date unknown' };
  const age = `${ageDays} day${ageDays === 1 ? '' : 's'} old`;
  return { ...base, status: 'newer', note: ageDays >= minAgeDays ? `${age}: old enough for the ${minAgeDays}-day rule` : `${age}: too new for the ${minAgeDays}-day rule` };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${new URL(url).host}`);
  return res.json();
}

/**
 * Newest release for one source: { version, published } or { error }.
 * For npm it reads the small dist-tags document first and fetches the full package document
 * (for the release date) only when the newest version differs from the pin.
 */
export async function fetchNewest(source, env = process.env, pinned = null) {
  try {
    if (source.type === 'github') {
      const token = env.GITHUB_TOKEN || env.GH_TOKEN;
      const data = await getJson(`https://api.github.com/repos/${source.repo}/releases/latest`, {
        Accept: 'application/vnd.github+json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      });
      return { version: String(data.tag_name || '').replace(/^v/, ''), published: data.published_at || null };
    }
    if (source.type === 'npm') {
      const encoded = source.name.startsWith('@') ? `@${encodeURIComponent(source.name.slice(1))}` : encodeURIComponent(source.name);
      const tags = await getJson(`https://registry.npmjs.org/-/package/${encoded}/dist-tags`);
      const version = tags.latest;
      if (!version) return { error: 'no "latest" dist-tag' };
      if (version === pinned) return { version, published: null };
      const doc = await getJson(`https://registry.npmjs.org/${encoded}`);
      return { version, published: (doc.time && doc.time[version]) || null };
    }
    if (source.type === 'crate') {
      const data = await getJson(`https://crates.io/api/v1/crates/${encodeURIComponent(source.name)}`);
      const version = data.crate && (data.crate.max_stable_version || data.crate.newest_version);
      const entry = (data.versions || []).find((v) => v.num === version);
      return { version, published: entry ? entry.created_at : null };
    }
    return { error: `unknown source ${source.type}` };
  } catch (err) {
    return { error: err.message };
  }
}

export function renderMarkdown(stack, rows, { date = new Date().toISOString().slice(0, 10) } = {}) {
  const lines = [`## Stack drift report (stack ${stack.id}, ${date})`, ''];
  lines.push('Informational only: this report never fails the build. A newer release joins the stack only after the 14-day rule and a green pinned lane.');
  lines.push('');
  lines.push('| Kind | Name | Pinned | Newest | Published | Status | Note |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const r of rows) lines.push(`| ${mdCell(r.kind)} | ${mdCell(r.name)} | ${mdCell(r.pinned)} | ${mdCell(r.newest || '?')} | ${mdCell(r.published ? r.published.slice(0, 10) : '')} | ${mdCell(r.status)} | ${mdCell(r.note)} |`);
  const behind = rows.filter((r) => r.status === 'newer' || r.status === 'newer line').length;
  const unknown = rows.filter((r) => r.status === 'unknown').length;
  lines.push('');
  lines.push(`${behind} pin${behind === 1 ? ' has' : 's have'} a newer release${unknown ? `; ${unknown} could not be checked` : ''}.`);
  const latestLane = stack.toolchain && stack.toolchain.solana && stack.toolchain.solana.latestLane;
  if (latestLane) lines.push(`stack.json names Solana ${latestLane} as its latest lane.`);
  return `${lines.join('\n')}\n`;
}

export async function main(argv = process.argv.slice(2)) {
  const { root, rest } = takeRoot(argv);
  const asJson = rest.includes('--json');
  const unknownFlags = rest.filter((a) => !['--json', '--markdown'].includes(a));
  if (unknownFlags.length) {
    process.stderr.write('Usage: node tools/drift-report.mjs [--markdown | --json] [--root <dir>]\n');
    return 2;
  }
  let stack;
  try {
    stack = readJson(stackPath(root));
  } catch (err) {
    process.stdout.write(`Drift report skipped: could not read stack.json (${err.message}).\n`);
    return 0;
  }
  const minAgeDays = (stack.policy && stack.policy.minReleaseAgeDays) || 14;
  const targets = driftTargets(stack);
  const rows = [];
  for (const target of targets) rows.push(classify(target, await fetchNewest(target.source, process.env, target.pinned), { minAgeDays }));
  process.stdout.write(asJson ? `${JSON.stringify({ stack: stack.id, rows }, null, 2)}\n` : renderMarkdown(stack, rows));
  return 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) main().then((code) => (process.exitCode = code));

#!/usr/bin/env node
// check-store-rules.mjs: lists the dated store-rule entries in ../references/store-rules.md and
// flags any whose re-check date has passed. Plain Node (22.20+), no dependencies, no network.
//
// Usage:
//   node check-store-rules.mjs [--platform <id>] [--today YYYY-MM-DD] [--file <path>] [--json]
//
// Exit codes: 0 every listed entry is current, 1 at least one is past its re-check date,
//             2 the file is missing or malformed, or the command was wrong.

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const RECHECK_DAYS = 90;
export const STATUSES = ['verified', 'read', 'guidance'];
const STATUS_NOTE = {
  verified: 'confirmed by the fact-check round',
  read: 'read from the primary source, not yet fact-checked: re-read it before relying on it',
  guidance: 'no store policy to check: this is our advice',
};

export const DEFAULT_FILE = fileURLToPath(new URL('../references/store-rules.md', import.meta.url));

export function isValidIsoDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Parses store-rules.md. Each `## ` section with an `Id:` field is an entry.
 * Returns { entries: [{ id, title, checked, recheck, status, source, line }], problems: [string] }.
 */
export function parseStoreRules(text) {
  const lines = text.split(/\r?\n/);
  const sections = [];
  let current = null;
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && /^## /.test(line)) {
      current = { title: line.slice(3).trim(), line: i + 1, body: [] };
      sections.push(current);
    } else if (current) {
      current.body.push(line);
    }
  });

  const entries = [];
  const problems = [];
  const seen = new Set();
  for (const s of sections) {
    const body = s.body.join('\n');
    const id = body.match(/\bId:\s*`?([a-z0-9][a-z0-9-]*)`?/i)?.[1]?.toLowerCase();
    if (!id) continue;
    const checked = body.match(/\bChecked:\s*(\S+)/)?.[1] ?? null;
    const recheck = body.match(/\bRe-check by:\s*(\S+)/i)?.[1] ?? null;
    const status = body.match(/\bStatus:\s*([a-z]+)/i)?.[1]?.toLowerCase() ?? null;
    const source = body.match(/^Sources?:\s*(.+)$/im)?.[1]?.trim() ?? null;
    const where = `"${s.title}" (line ${s.line})`;

    if (seen.has(id)) problems.push(`${where}: the id "${id}" is used twice.`);
    seen.add(id);
    if (!isValidIsoDate(checked)) problems.push(`${where}: "Checked:" must be a date written as YYYY-MM-DD.`);
    if (!isValidIsoDate(recheck)) problems.push(`${where}: "Re-check by:" must be a date written as YYYY-MM-DD.`);
    if (isValidIsoDate(checked) && isValidIsoDate(recheck) && addDays(checked, RECHECK_DAYS) !== recheck) {
      problems.push(
        `${where}: "Re-check by" should be ${RECHECK_DAYS} days after "Checked", which is ${addDays(checked, RECHECK_DAYS)}.`,
      );
    }
    if (!STATUSES.includes(status)) {
      problems.push(`${where}: "Status:" must start with one of: ${STATUSES.join(', ')}.`);
    }
    if (!source) problems.push(`${where}: add a "Source:" line (write "none" and why if no policy applies).`);
    entries.push({ id, title: s.title, checked, recheck, status, source, line: s.line });
  }
  if (entries.length === 0) problems.push('No entries found. Each entry is a "## " section with an "Id:" line.');
  return { entries, problems };
}

/** Marks each entry current or stale for the given day (YYYY-MM-DD). */
export function evaluate(entries, today) {
  return entries.map((e) => ({ ...e, stale: isValidIsoDate(e.recheck) ? today > e.recheck : true }));
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function readArgs(args) {
  const opts = { json: false, platform: null, today: null, file: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') opts.json = true;
    else if (a === '--platform' || a === '--today' || a === '--file') {
      const value = args[i + 1];
      if (!value || value.startsWith('--')) return { error: `"${a}" needs a value.` };
      opts[a.slice(2)] = value;
      i++;
    } else if (a === '--help' || a === '-h') opts.help = true;
    else return { error: `Unknown option "${a}".` };
  }
  return opts;
}

const USAGE = 'Usage: node check-store-rules.mjs [--platform <id>] [--today YYYY-MM-DD] [--file <path>] [--json]';

function main(argv) {
  const opts = readArgs(argv.slice(2));
  if (opts.error) {
    console.error(`${opts.error} ${USAGE}`);
    return 2;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  const today = opts.today ?? todayUtc();
  if (!isValidIsoDate(today)) {
    console.error(`"--today" must be a date written as YYYY-MM-DD. ${USAGE}`);
    return 2;
  }
  const file = opts.file ?? DEFAULT_FILE;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    console.error(`Couldn't read ${file}.`);
    return 2;
  }

  const { entries, problems } = parseStoreRules(text);
  if (problems.length > 0) {
    if (opts.json) console.log(JSON.stringify({ ok: false, file, today, problems }, null, 2));
    else {
      console.error(`The store rules file has ${problems.length} format problem${problems.length === 1 ? '' : 's'}:`);
      for (const p of problems) console.error(`  ${p}`);
    }
    return 2;
  }

  let listed = evaluate(entries, today);
  if (opts.platform) {
    const id = opts.platform.toLowerCase();
    listed = listed.filter((e) => e.id === id);
    if (listed.length === 0) {
      console.error(`No store entry with the id "${opts.platform}". Known ids: ${entries.map((e) => e.id).join(', ')}.`);
      return 2;
    }
  }
  const stale = listed.filter((e) => e.stale);

  if (opts.json) {
    console.log(JSON.stringify({ ok: stale.length === 0, file, today, recheckDays: RECHECK_DAYS, entries: listed }, null, 2));
    return stale.length === 0 ? 0 : 1;
  }

  console.log(`Store rules, checked against ${today}:`);
  const width = Math.max(...listed.map((e) => e.id.length));
  for (const e of listed) {
    const state = e.stale ? 'STALE  ' : 'current';
    console.log(
      `  ${e.id.padEnd(width)}  ${state}  checked ${e.checked}, re-check by ${e.recheck} (${e.status}: ${STATUS_NOTE[e.status]})`,
    );
  }
  for (const e of stale) {
    const action = /^none\b/i.test(e.source)
      ? 'Review this guidance (there is no store policy to re-read)'
      : `Re-read ${e.source}`;
    console.log(`Re-check needed: "${e.title}" was due on ${e.recheck}. ${action} and update the entry before relying on it.`);
  }
  if (stale.length === 0) {
    console.log(
      listed.length === 1 ? 'This entry is current.' : `All ${listed.length} entries are current.`,
    );
  }
  return stale.length === 0 ? 0 : 1;
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) process.exitCode = main(process.argv);

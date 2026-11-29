#!/usr/bin/env node
// check-authority.mjs: checks a game's AUTHORITY.md against the format in
// ../references/authority-map.md. Plain Node (22.20+), no dependencies, no network.
//
// Usage:
//   node check-authority.mjs [path/to/AUTHORITY.md] [--json]
// With no path, it walks up from the current folder to the game root (the folder that holds
// `.solana-game/`) and checks AUTHORITY.md there.
//
// Exit codes: 0 no problems (warnings may remain), 1 problems found, 2 file missing or bad usage.

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLACES = ['chain', 'rollup', 'server', 'device', 'fenced'];
export const REQUIRED_POWERS = ['upgrade authority', 'pause switch', 'server admin', 'rollup operator'];
export const THING_COLUMNS = [
  'thing',
  'lives in',
  'decided by',
  'held by',
  'can override',
  'if the operator disappears',
  'enforced by',
];
// How each column is written in the file, for messages.
const TITLE = {
  thing: 'Thing',
  'lives in': 'Lives in',
  'decided by': 'Decided by',
  'held by': 'Held by',
  'can override': 'Can override',
  'if the operator disappears': 'If the operator disappears',
  'enforced by': 'Enforced by',
};

// Words people often write in "Lives in", and the place they mean.
const PLACE_HINTS = {
  'on-chain': 'chain',
  onchain: 'chain',
  solana: 'chain',
  program: 'chain',
  account: 'chain',
  client: 'device',
  browser: 'device',
  phone: 'device',
  local: 'device',
  localstorage: 'device',
  backend: 'server',
  referee: 'server',
  database: 'server',
  db: 'server',
  er: 'rollup',
  ephemeral: 'rollup',
  magicblock: 'rollup',
};

const NOBODY = new Set(['nobody', 'no one', 'no-one', 'noone', 'none']);
const PLAYER = new Set(['player', 'players', 'each player']);
const EMPTY_RE = /^(|-+|—|–|\?+|\.\.\.|…|todo\b.*|tbd\b.*|n\/a|na)$/i;
const NO_TEST_RE = /^(none|nothing|no tests?|not yet|untested|n\/a)\b/i;
const NOBODY_HELD_RE = /^(nobody|none|no one|no-one|n\/a)\b/i;
const VALUE_WORDS_RE =
  /\b(rewards?|prizes?|payouts?|balances?|currenc(?:y|ies)|coins?|tokens?|nfts?|loot|items?|scores?|ranks?|rankings?|ratings?|wins?|winners?|money|sol|gems?|gold|xp)\b/i;
const HIDDEN_WORDS_RE = /\b(hands?|hidden|secrets?|private|fog|sealed|unrevealed|face-down)\b/i;
const COMMIT_WORDS_RE = /commit|hash|reveal/i;

// ---------- small text helpers ----------

/** Removes markdown emphasis, code ticks and link syntax, and trims. */
export function stripMd(text) {
  return String(text ?? '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_]([^*_]+)[*_](?=\s|$)/g, '$1$2')
    .trim();
}

/** Lowercases, drops parenthetical asides and leading articles, collapses spaces. */
export function normName(text) {
  return stripMd(text)
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/[:.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an|our|your)\s+/, '')
    .trim();
}

function isEmptyCell(cell) {
  return EMPTY_RE.test(stripMd(cell));
}

// ---------- markdown tables ----------

/** Splits one markdown table row into cells. `\|` is a literal pipe, as in GitHub tables. */
export function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function isSeparatorRow(line) {
  if (!/^\s*\|/.test(line)) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c));
}

/** Finds every markdown table outside code fences. */
export function parseTables(text) {
  const lines = text.split(/\r?\n/);
  const tables = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || !/^\s*\|/.test(line)) continue;
    if (i + 1 >= lines.length || !isSeparatorRow(lines[i + 1])) continue;
    const header = splitRow(line).map((h) => normName(h));
    const rows = [];
    let j = i + 2;
    while (j < lines.length && /^\s*\|/.test(lines[j])) {
      rows.push({ line: j + 1, cells: splitRow(lines[j]) });
      j++;
    }
    tables.push({ line: i + 1, header, rows });
    i = j - 1;
  }
  return tables;
}

/** Reads `Game:`, `Architecture:` and `Reviewed:` lines outside tables and code fences. */
export function parseHeaderFields(text) {
  const fields = {};
  let inFence = false;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || /^\s*\|/.test(raw)) continue;
    const plain = raw.replace(/\*\*|__/g, '').trim().replace(/^[-*]\s+/, '');
    const m = plain.match(/^(game|architecture|reviewed)\s*:\s*(.+)$/i);
    if (m && !(m[1].toLowerCase() in fields)) fields[m[1].toLowerCase()] = m[2].trim();
  }
  return fields;
}

function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ---------- the check ----------

/**
 * Checks the text of an AUTHORITY.md file.
 * Returns { ok, architecture, powers, things, errors: [{where, message}], warnings: [...] }.
 */
export function checkAuthorityText(text) {
  const errors = [];
  const warnings = [];
  const problem = (where, message) => errors.push({ where, message });
  const warn = (where, message) => warnings.push({ where, message });

  // Header lines.
  const fields = parseHeaderFields(text);
  let architecture = null;
  const archMatch = (fields.architecture ?? '').match(/^([ABC])(?![A-Za-z])/i);
  if (archMatch) {
    architecture = archMatch[1].toUpperCase();
  } else {
    problem(
      'header',
      'Add an "Architecture:" line that starts with A (fully on-chain), B (real-time rollup) or C (hybrid).',
    );
  }
  if (!fields.reviewed) {
    warn('header', 'Add a "Reviewed: YYYY-MM-DD" line so readers know when the map was last checked.');
  } else if (!isValidIsoDate(fields.reviewed.split(/\s/)[0])) {
    warn('header', `"Reviewed:" should be a date written as YYYY-MM-DD, not "${fields.reviewed}".`);
  }

  // Find the two tables.
  const tables = parseTables(text);
  const powerTables = tables.filter((t) => t.header.includes('power') && t.header.includes('held by'));
  const thingTables = tables.filter((t) => t.header.includes('thing') && t.header.includes('lives in'));
  if (powerTables.length > 1) warn('powers table', 'There is more than one powers table. Only the first is checked.');
  if (thingTables.length > 1) warn('things table', 'There is more than one things table. Only the first is checked.');

  // Powers.
  const powers = [];
  if (powerTables.length === 0) {
    problem(
      'powers table',
      'No powers table found. Add one with the columns "Power | Held by | Notes" and rows for upgrade authority, pause switch, server admin and rollup operator.',
    );
  } else {
    const t = powerTables[0];
    const iPower = t.header.indexOf('power');
    const iHeld = t.header.indexOf('held by');
    t.rows.forEach((row, n) => {
      const name = row.cells[iPower] ?? '';
      const heldBy = row.cells[iHeld] ?? '';
      const norm = normName(name);
      if (!norm) return;
      powers.push({ name: stripMd(name), norm, heldBy: stripMd(heldBy) });
      if (isEmptyCell(heldBy)) {
        problem(
          `powers row ${n + 1} ("${stripMd(name)}")`,
          '"Held by" is empty. Say who holds this power, or write "Nobody" and why.',
        );
      }
    });
    for (const req of REQUIRED_POWERS) {
      if (!powers.some((p) => p.norm.startsWith(req) || p.norm.includes(req))) {
        problem(
          'powers table',
          `There is no "${req}" row. Add one, even if the answer is "Nobody".`,
        );
      }
    }
  }
  const findPower = (req) => powers.find((p) => p.norm.startsWith(req) || p.norm.includes(req));
  // "Nobody", or a program made immutable ("Immutable: ..."), means nobody holds the power.
  const heldByNobody = (p) => !!p && (NOBODY_HELD_RE.test(p.heldBy) || /^immutable\b/i.test(p.heldBy));

  // Things.
  let thingCount = 0;
  if (thingTables.length === 0) {
    problem(
      'things table',
      `No things table found. Add one with the columns: ${THING_COLUMNS.map((c) => `"${TITLE[c]}"`).join(', ')}.`,
    );
  } else {
    const t = thingTables[0];
    const idx = Object.fromEntries(THING_COLUMNS.map((c) => [c, t.header.indexOf(c)]));
    const missing = THING_COLUMNS.filter((c) => idx[c] < 0);
    if (missing.length > 0) {
      problem(
        'things table',
        `The things table is missing ${missing.length === 1 ? 'the column' : 'the columns'} ${missing
          .map((c) => `"${TITLE[c]}"`)
          .join(', ')}.`,
      );
    }
    if (t.rows.length === 0) problem('things table', 'The things table has no rows. Add one row per thing the game stores or decides.');

    const places = new Set();
    t.rows.forEach((row, n) => {
      thingCount++;
      const cell = (col) => (idx[col] >= 0 ? row.cells[idx[col]] ?? '' : '');
      const label = stripMd(cell('thing')) || `row ${n + 1}`;
      const where = `row ${n + 1} ("${label}")`;

      if (row.cells.length < t.header.length) {
        problem(where, `This row has ${row.cells.length} cells but the header has ${t.header.length}. Fill every column.`);
      } else if (row.cells.length > t.header.length) {
        problem(
          where,
          `This row has ${row.cells.length} cells but the header has ${t.header.length}. Write a "|" inside a cell as "\\|".`,
        );
      }

      // Lives in.
      const livesRaw = stripMd(cell('lives in')).toLowerCase();
      const place = livesRaw.split(/[\s:(,;]/)[0] ?? '';
      if (!PLACES.includes(place)) {
        const hint = PLACE_HINTS[place];
        problem(
          where,
          `"Lives in" is "${stripMd(cell('lives in'))}". Start it with one of: ${PLACES.join(', ')}${
            hint ? ` (did you mean "${hint}"?)` : ''
          }, then a colon and exactly where.`,
        );
      }
      places.add(place);
      const fenced = place === 'fenced';

      // Empty cells.
      if (!fenced) {
        for (const col of THING_COLUMNS) {
          if (idx[col] < 0 || col === 'lives in') continue;
          if (isEmptyCell(cell(col))) {
            const extra =
              col === 'enforced by' && place === 'device'
                ? ' For something that is only feel and fun, write "nothing (cosmetic only)".'
                : '';
            problem(where, `"${TITLE[col]}" is empty.${extra}`);
          }
        }
      }

      // Enforced by, for anything that isn't only on the device.
      if (['chain', 'rollup', 'server'].includes(place)) {
        const enforced = stripMd(cell('enforced by'));
        if (!isEmptyCell(enforced) && NO_TEST_RE.test(enforced)) {
          problem(
            where,
            `"Enforced by" says "${enforced}". Name the test that fails if this rule breaks, or write that test first.`,
          );
        }
      }

      // Can override.
      if (!fenced && idx['can override'] >= 0 && !isEmptyCell(cell('can override'))) {
        const tokens = stripMd(cell('can override'))
          .replace(/\([^)]*\)/g, ' ')
          .split(/,|;|\/|\+|\band\b|\bor\b/i)
          .map((s) => normName(s))
          .filter(Boolean);
        const unknown = tokens.filter(
          (tok) =>
            !NOBODY.has(tok) &&
            !PLAYER.has(tok) &&
            !powers.some((p) => tok === p.norm || tok.includes(p.norm) || (tok.length >= 4 && p.norm.includes(tok))),
        );
        for (const tok of unknown) {
          problem(
            where,
            `"Can override" names "${tok}", which is not in the powers table. Add it there, or use one of: ${[
              ...powers.map((p) => p.norm),
              'nobody',
              'the player',
            ].join(', ')}.`,
          );
        }
        const saysNobody = tokens.length > 0 && tokens.every((tok) => NOBODY.has(tok));
        if (saysNobody && place === 'chain') {
          const upgrade = findPower('upgrade authority');
          if (upgrade && !heldByNobody(upgrade)) {
            warn(
              where,
              'Says nobody can override it, but the program has an upgrade authority, which can replace the rules. Name the upgrade authority, or make the program immutable and say so.',
            );
          }
        }
        if (saysNobody && place === 'server') {
          warn(where, 'Says nobody can override it, but whoever runs the server (the server admin) can change anything it stores.');
        }
        if (saysNobody && place === 'rollup') {
          warn(where, 'Says nobody can override it, but the rollup operator controls the rollup during a session.');
        }
      }

      // The value-boundary rule and the hidden-information check.
      if (place === 'device' && VALUE_WORDS_RE.test(label)) {
        warn(
          where,
          'This lives only on the device, where players can change anything. If it can be sold, cashed out or traded, or decides a prize, move it to the chain or to a server that re-computes it.',
        );
      }
      if ((place === 'chain' || place === 'rollup') && HIDDEN_WORDS_RE.test(label)) {
        const rowText = row.cells.join(' ');
        if (!COMMIT_WORDS_RE.test(rowText)) {
          warn(
            where,
            'Sounds hidden, but all on-chain state is public. Store only a commitment (a hash) until the reveal, or keep it on a server.',
          );
        }
      }
    });

    // Consistency between the tables.
    if (places.has('server') && heldByNobody(findPower('server admin'))) {
      problem('powers table', 'A thing lives on a server, but the server admin is "Nobody". Say who runs the server.');
    }
    if (places.has('rollup') && heldByNobody(findPower('rollup operator'))) {
      problem('powers table', 'A thing lives in a rollup, but the rollup operator is "Nobody". Name the operator.');
    }
    if (architecture === 'A' && (places.has('server') || places.has('rollup'))) {
      warn('header', 'Architecture is A (fully on-chain), but some things live on a server or in a rollup. Is the game really A?');
    }
    if (architecture === 'B' && !places.has('rollup')) {
      warn('header', 'Architecture is B (real-time rollup), but nothing lives in a rollup.');
    }
  }

  return {
    ok: errors.length === 0,
    architecture,
    powers: powers.length,
    things: thingCount,
    errors,
    warnings,
  };
}

// ---------- command line ----------

/** Walks up from `start` to the folder that holds `.solana-game/`. Returns null if none. */
export function findGameRoot(start) {
  let dir = resolve(start);
  for (;;) {
    const marker = join(dir, '.solana-game');
    if (existsSync(marker) && statSync(marker).isDirectory()) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function formatReport(file, result) {
  const lines = [];
  lines.push(
    `Checked ${file}: ${plural(result.things, 'thing')}, ${plural(result.powers, 'power')}, architecture ${
      result.architecture ?? 'unknown'
    }.`,
  );
  for (const e of result.errors) lines.push(`Problem: ${e.where}: ${e.message}`);
  for (const w of result.warnings) lines.push(`Warning: ${w.where}: ${w.message}`);
  if (result.errors.length > 0) {
    lines.push(
      `Result: ${plural(result.errors.length, 'problem')}${
        result.warnings.length ? `, ${plural(result.warnings.length, 'warning')}` : ''
      }. Fix the problems, then run this check again.`,
    );
  } else if (result.warnings.length > 0) {
    lines.push(`Result: no problems. Read the ${plural(result.warnings.length, 'warning')} above and decide.`);
  } else {
    lines.push('Result: all good.');
  }
  return lines.join('\n');
}

function main(argv) {
  const args = argv.slice(2);
  const json = args.includes('--json');
  const rest = args.filter((a) => a !== '--json');
  if (rest.some((a) => a === '--help' || a === '-h')) {
    console.log('Usage: node check-authority.mjs [path/to/AUTHORITY.md] [--json]');
    return 0;
  }
  const unknownFlag = rest.find((a) => a.startsWith('-'));
  if (unknownFlag || rest.length > 1) {
    console.error(
      `${unknownFlag ? `Unknown option "${unknownFlag}".` : 'Give at most one file.'} Usage: node check-authority.mjs [path/to/AUTHORITY.md] [--json]`,
    );
    return 2;
  }
  let file = rest[0];
  if (!file) {
    const root = findGameRoot(process.cwd());
    file = join(root ?? process.cwd(), 'AUTHORITY.md');
  }
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    const message = `Couldn't read ${file}. Run this from inside a game folder, or pass the path to its AUTHORITY.md.`;
    if (json) console.log(JSON.stringify({ ok: false, file, error: message }, null, 2));
    else console.error(message);
    return 2;
  }
  const result = checkAuthorityText(text);
  if (json) console.log(JSON.stringify({ file, ...result }, null, 2));
  else console.log(formatReport(file, result));
  return result.ok ? 0 : 1;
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

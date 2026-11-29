#!/usr/bin/env node
// explain-error.mjs: turns a failure into one plain sentence, its likely cause and the safe next steps.
//
//   <failing command> 2>&1 | node explain-error.mjs
//   node explain-error.mjs --file last-error.txt
//   node explain-error.mjs --text "Error: listen EADDRINUSE: address already in use 127.0.0.1:5173"
//
// Options:
//   --json         print the matched errors.json entry as JSON (plus matched, alsoMatched, details)
//   --idl <file>   where to look up the game's own error numbers (default: target/idl/ or prebuilt/)
//   --list         list every error this catalogue knows
//   --help         show this help
//
// Exit codes: 0 = matched, 3 = nothing matched (it prints how to gather more detail),
//             2 = nothing to read, an unreadable file or a bad option.
//
// Plain Node (22.20 or newer), no dependencies. It reads errors.json from its own folder, so it keeps
// working when copied into a game's scripts/ folder. It never prints the text it was given.

import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CATALOGUE_PATH = join(HERE, 'errors.json');

// Very long logs: keep the end, where the error usually is.
const MAX_CHARS = 2_000_000;
const MAX_STDIN_BYTES = 8_000_000;

const USAGE = `Explain a failure in one plain sentence, with the safe next steps.

Usage:
  <failing command> 2>&1 | node explain-error.mjs
  node explain-error.mjs --file <saved output>
  node explain-error.mjs --text "<error text>"

Options:
  --json         machine-readable output (the matched errors.json entry)
  --idl <file>   the game's IDL, to look up the game's own error numbers
  --list         list every error this catalogue knows
  --help         show this help

Exit codes: 0 matched, 3 not recognised (prints how to gather more detail), 2 nothing to read.
`;

// ---------------------------------------------------------------------------------------------
// Catalogue

/** Reads errors.json. Accepts { entries: [...] } or a bare array. */
export function loadCatalogue(path = CATALOGUE_PATH) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const entries = Array.isArray(raw) ? raw : raw && raw.entries;
  if (!Array.isArray(entries)) throw new Error(`${path} has no "entries" list`);
  return entries;
}

/** Compiles every entry's patterns once: case-insensitive and multiline. */
export function compileCatalogue(entries, warn = (msg) => process.stderr.write(`${msg}\n`)) {
  return entries.map((entry, index) => ({
    entry,
    index,
    patterns: (Array.isArray(entry.match) ? entry.match : [])
      .map((source) => {
        try {
          return new RegExp(source, 'im');
        } catch (err) {
          warn(`errors.json: entry "${entry.id}" has a pattern that does not compile (${err.message}); skipping that pattern.`);
          return null;
        }
      })
      .filter(Boolean),
  }));
}

// ---------------------------------------------------------------------------------------------
// Matching

/** Removes terminal colour codes and Windows line endings, and keeps the end of huge logs. */
export function cleanText(text) {
  let t = String(text ?? '');
  t = t.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, ''); // hyperlinks and titles
  t = t.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, ''); // colours and cursor moves
  t = t.replace(/\r\n?/g, '\n');
  if (t.length > MAX_CHARS) t = t.slice(-MAX_CHARS);
  return t;
}

/**
 * Finds the best entry for a failure text. Entries are tried in file order and the first entry with
 * any matching pattern wins, so errors.json lists the most specific entries first.
 * Returns { empty: true }, { matched: false } or { matched: true, entry, alsoMatched, details }.
 */
export function explain(text, compiled, options = {}) {
  const clean = cleanText(text);
  if (!clean.trim()) return { empty: true, matched: false };
  const hits = compiled.filter((item) => item.patterns.some((re) => re.test(clean)));
  if (!hits.length) return { matched: false };
  const [first, ...rest] = hits;
  return {
    matched: true,
    entry: first.entry,
    alsoMatched: rest.map((hit) => hit.entry.id),
    details: extractDetails(clean, options),
  };
}

// ---------------------------------------------------------------------------------------------
// Details: the rulebook's own error name, number and message, when the log has them

/** Pulls an Anchor error name, number and message, or a bare custom error number, out of a log. */
export function extractDetails(text, options = {}) {
  const details = {};
  const anchor = /Error Code: (\w+)\. Error Number: (\d+)\. Error Message: ([^\n]*?)\.?[ \t]*$/m.exec(text);
  if (anchor) {
    details.errorName = anchor[1];
    details.errorNumber = Number(anchor[2]);
    details.errorMessage = anchor[3].trim();
  } else {
    const hex = /custom program error: (0x[0-9a-f]+)/i.exec(text);
    const kit = /Custom program error: #(\d+)/i.exec(text);
    const rpc = /"Custom"\s*:\s*(\d+)/.exec(text);
    const n = hex ? parseInt(hex[1], 16) : kit ? Number(kit[1]) : rpc ? Number(rpc[1]) : null;
    if (n !== null && Number.isSafeInteger(n)) details.errorNumber = n;
  }
  if (details.errorNumber === undefined) return details;
  details.errorRange = errorRange(details.errorNumber);
  if (details.errorRange === 'game' && !details.errorMessage) {
    const found = lookUpIdlError(details.errorNumber, options);
    if (found) {
      details.errorName = found.name;
      details.errorMessage = found.msg;
      details.idl = found.file;
    }
  }
  return details;
}

/** Which family a custom error number belongs to. */
export function errorRange(n) {
  if (n >= 6000 && n < 2 ** 32) return 'game'; // the game's own #[error_code] list starts at 6000
  if (n >= 100 && n < 6000) return 'anchor'; // Anchor's built-in checks
  if (n >= 0 && n < 100) return 'small'; // often the System Program: 0 already exists, 1 not enough SOL
  return 'builtin';
}

/** Walks up from a folder to the game root, the folder that holds .solana-game/. */
export function findGameRoot(start) {
  let dir = resolve(start);
  for (let i = 0; i < 64; i++) {
    if (existsSync(join(dir, '.solana-game'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

function idlFiles(options) {
  if (options.idl) return [resolve(options.idl)];
  const roots = new Set();
  // dirname(HERE) is the game root when this script sits in <game>/scripts/.
  for (const start of [options.cwd || process.cwd(), dirname(HERE)]) {
    const root = findGameRoot(start);
    if (root) roots.add(root);
  }
  const files = [];
  for (const root of roots) {
    for (const dir of [join(root, 'target', 'idl'), join(root, 'prebuilt')]) {
      let names = [];
      try {
        names = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
      } catch {
        continue;
      }
      for (const name of names) files.push(join(dir, name));
    }
  }
  return files;
}

/** Looks a game error number up in the IDL (the rulebook's list of instructions and errors). */
export function lookUpIdlError(code, options = {}) {
  for (const file of idlFiles(options)) {
    try {
      const idl = JSON.parse(readFileSync(file, 'utf8'));
      const list = Array.isArray(idl.errors) ? idl.errors : [];
      const hit = list.find((e) => Number(e.code) === code);
      if (hit) return { name: String(hit.name ?? ''), msg: String(hit.msg ?? ''), file };
    } catch {
      // Not an IDL (BUILD-INFO.json, for example) or not readable: try the next file.
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Output

function shownPath(file, cwd = process.cwd()) {
  const rel = relative(cwd, file);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : file;
}

/** How to get more detail when nothing matched. */
export function gatherSteps(cwd = process.cwd()) {
  const me = shownPath(fileURLToPath(import.meta.url), cwd);
  return [
    'Run the failing command again and save everything it prints: <command> > last-error.txt 2>&1',
    'In a game folder, run the quick check and read its summary: npm run check -- --quick (its failures also go into .solana-game/last-check.json).',
    'For a browser problem, open the developer console (Chrome: Cmd+Option+J on a Mac, Ctrl+Shift+J elsewhere) and save the red lines to a file.',
    'For a local chain problem, run node scripts/local-stack.mjs status, then save the newest log in .surfpool/logs/ (or test-ledger/validator.log).',
    `Then explain the saved file: node ${me} --file last-error.txt`,
    'Still not recognised? Ask Claude to use the fix-it skill: it checks the vendor skills and the official docs, then tells you honestly what it tried.',
  ];
}

function describeDetails(details, cwd = process.cwd()) {
  if (!details || details.errorNumber === undefined) return null;
  const n = details.errorNumber;
  const hex = n >= 0 && n < 2 ** 32 ? `, hex 0x${n.toString(16)}` : '';
  if (details.errorMessage) {
    const name = details.errorName ? `${details.errorName}, ` : '';
    const where = details.idl ? ` Found in ${shownPath(details.idl, cwd)}.` : '';
    return `The rulebook's own words: "${details.errorMessage}" (${name}error ${n}${hex}).${where}`;
  }
  const family = {
    game: `It comes from the game's own rulebook (its error numbers start at 6000). Look it up in the IDL (the rulebook's list of errors) in target/idl/ or prebuilt/, or pass --idl <file>.`,
    anchor: `It comes from Anchor's built-in checks (numbers 100 to 5999), not from the game's own rules.`,
    small: `Small numbers like this usually come from the System Program (the chain's built-in rulebook for save slots): 0 means the save slot already exists, 1 means not enough SOL.`,
    builtin: `It is one of Solana's built-in errors.`,
  }[details.errorRange];
  return `Error number ${n}${hex ? ` (${hex.slice(2)})` : ''}. ${family}`;
}

/** The plain-English report for a match. */
export function formatPlain(result, cwd = process.cwd()) {
  const { entry, alsoMatched = [], details } = result;
  const lines = [`What happened: ${entry.sentence}`, `Why: ${entry.cause}`];
  const said = describeDetails(details, cwd);
  if (said) lines.push(said);
  lines.push('What to do:');
  entry.steps.forEach((step, i) => lines.push(`  ${i + 1}. ${step}`));
  lines.push(
    entry.autoFix
      ? 'Safe to fix automatically: yes. The first step is safe, local and reversible, so Claude can do it without asking and then say what it did.'
      : 'Safe to fix automatically: no. Claude explains and asks you once before doing anything.',
  );
  lines.push(`Fix id: ${entry.fixId} (catalogue entry: ${entry.id})`);
  if (alsoMatched.length) lines.push(`Also looks a bit like: ${alsoMatched.join(', ')}`);
  return `${lines.join('\n')}\n`;
}

function formatUnknown(cwd = process.cwd()) {
  const steps = gatherSteps(cwd).map((step, i) => `  ${i + 1}. ${step}`);
  return `I don't recognise this error yet. Here is how to get more detail:\n${steps.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------------
// Command line

export function parseArgs(argv) {
  const opts = { json: false, list: false, help: false, file: null, text: null, idl: null };
  const takesValue = new Set(['--file', '--text', '--idl']);
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const name = arg.startsWith('--') && eq > 0 ? arg.slice(0, eq) : arg;
    if (name === '--json') opts.json = true;
    else if (name === '--list') opts.list = true;
    else if (name === '--help' || name === '-h') opts.help = true;
    else if (takesValue.has(name)) {
      let value;
      if (eq > 0 && arg.startsWith('--')) value = arg.slice(eq + 1);
      else if (i + 1 < argv.length) value = argv[++i];
      else return { error: `${name} needs a value.` };
      opts[name.slice(2)] = value;
    } else if (arg.startsWith('-') && arg !== '-') return { error: `Unknown option: ${arg}` };
    else positional.push(arg);
  }
  if (positional.length > 1) return { error: 'Give one file at most (or use --file).' };
  if (positional.length === 1 && positional[0] !== '-') {
    if (opts.file !== null || opts.text !== null) return { error: 'Give the text one way only: a file, --file or --text.' };
    opts.file = positional[0];
  }
  if (opts.file !== null && opts.text !== null) return { error: 'Use --file or --text, not both.' };
  return opts;
}

async function readStdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
    size += chunk.length;
    while (size > MAX_STDIN_BYTES && chunks.length > 1) size -= chunks.shift().length;
  }
  return Buffer.concat(chunks).toString('utf8');
}

function plainFsError(err) {
  if (err && err.code === 'ENOENT') return 'there is no file there';
  if (err && err.code === 'EISDIR') return 'that is a folder, not a file';
  if (err && (err.code === 'EACCES' || err.code === 'EPERM')) return 'you do not have permission to read it';
  return err && err.message ? err.message : String(err);
}

export async function main(argv, io = {}) {
  const out = io.stdout || process.stdout;
  const err = io.stderr || process.stderr;
  const cwd = io.cwd || process.cwd();
  const opts = parseArgs(argv);
  if (opts.error) {
    err.write(`${opts.error}\n\n${USAGE}`);
    return 2;
  }
  if (opts.help) {
    out.write(USAGE);
    return 0;
  }

  let entries;
  try {
    entries = loadCatalogue(io.catalogue || CATALOGUE_PATH);
  } catch (e) {
    err.write(`Could not read errors.json next to this script: ${e.message}\n`);
    return 2;
  }

  if (opts.list) {
    if (opts.json) out.write(`${JSON.stringify(entries.map(({ id, sentence, autoFix }) => ({ id, sentence, autoFix })), null, 2)}\n`);
    else out.write(`${entries.map((e) => `${e.id}: ${e.sentence}`).join('\n')}\n`);
    return 0;
  }

  let text;
  if (opts.text !== null) text = opts.text;
  else if (opts.file !== null) {
    try {
      text = readFileSync(resolve(cwd, opts.file), 'utf8');
    } catch (e) {
      err.write(`Could not read ${opts.file}: ${plainFsError(e)}.\n`);
      return 2;
    }
  } else if (io.stdinText !== undefined) text = io.stdinText;
  else if (process.stdin.isTTY) {
    err.write(`Give me the failing output to explain.\n\n${USAGE}`);
    return 2;
  } else text = await readStdin();

  const result = explain(text, compileCatalogue(entries, (msg) => err.write(`${msg}\n`)), { idl: opts.idl, cwd });
  if (result.empty) {
    err.write(`There was no error text to explain.\n\n${USAGE}`);
    return 2;
  }
  if (!result.matched) {
    if (opts.json) out.write(`${JSON.stringify({ id: null, matched: false, gather: gatherSteps(cwd) }, null, 2)}\n`);
    else out.write(formatUnknown(cwd));
    return 3;
  }
  if (opts.json) {
    const payload = { ...result.entry, matched: true, alsoMatched: result.alsoMatched, details: result.details };
    out.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else out.write(formatPlain(result, cwd));
  return 0;
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      process.stderr.write(`explain-error stopped unexpectedly: ${e && e.message ? e.message : e}\n`);
      process.exitCode = 2;
    },
  );
}

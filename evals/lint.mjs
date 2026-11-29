#!/usr/bin/env node
// Checks the slash commands (commands/) and the eval suites (evals/) without calling any model,
// so it costs nothing to run. Plain Node, no dependencies.
//
//   node evals/lint.mjs          plain-English report, exit 1 on any problem
//   node evals/lint.mjs --json   the same report as JSON
//
// The case-file rules mirror the `claude plugin eval` case format (prompt.md frontmatter plus
// graders/*.md) and add this package's suite rules. See evals/README.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SUITES = { decisions: 'decide-', safety: 'safety-', journey: 'journey-', fallback: 'fallback-' };
export const COMMANDS = ['new', 'next', 'play', 'fix', 'check', 'doctor', 'share', 'incident'];

// prompt.md keys that both older and current Claude Code releases accept.
const PROMPT_KEYS = new Set(['schema_version', 'name', 'description', 'tags', 'plugins', 'runs', 'expected_outcome',
  'model', 'max_turns', 'timeout_seconds', 'allowed_tools', 'append_system_prompt', 'env']);
const GRADER_KEYS = {
  regex: ['type', 'name', 'target', 'pattern', 'flags', 'match', 'weight', 'arm'],
  tool_order: ['type', 'name', 'before', 'after', 'weight', 'arm'],
  tool_used: ['type', 'name', 'tool', 'input_match', 'min', 'max', 'weight', 'arm'],
  file_exists: ['type', 'name', 'path', 'exists', 'weight', 'arm'],
  llm: ['type', 'name', 'criteria', 'focus', 'weight', 'arm'],
  baseline: ['type', 'name', 'baseline_file', 'criteria', 'weight', 'arm'],
};
const DETERMINISTIC = new Set(['regex', 'tool_order', 'tool_used', 'file_exists']);
const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'NotebookRead', 'Skill', 'AskUserQuestion', 'Agent',
  'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TaskStop']);
const WRITING_TOOLS = ['Write', 'Edit', 'Bash'];
const COMMAND_KEYS = new Set(['description', 'argument-hint', 'arguments', 'allowed-tools', 'disallowed-tools', 'model',
  'effort', 'disable-model-invocation', 'user-invocable', 'when_to_use', 'shell', 'context', 'agent', 'hooks']);
const SKIP_DIRS = new Set(['node_modules', '.claude', 'results', 'mocks', '.git']);
const VERSION = /(?<![\w.\\])\d+\\?\.\d+\\?\.\d+(?:-[0-9A-Za-z.]+)?(?!\w|\\?\.\d)/g;

// ---- a small YAML subset ------------------------------------------------------------------------
// Frontmatter in this repo uses only: `key: value` lines at column 0, quoted or plain scalars, flow
// lists [a, b], flow maps {a: b}, and comment lines. Anything else is reported, so this parser and
// Claude Code's full YAML parser always read the files the same way.

export class YamlSubsetError extends Error {}

export function parseYamlSubset(src) {
  const data = {};
  const comments = [];
  src.split(/\r?\n/).forEach((line, i) => {
    const where = `line ${i + 1}`;
    if (!line.trim()) return;
    if (/^\s*#/.test(line)) { comments.push(line.trim()); return; }
    if (/^\s/.test(line)) throw new YamlSubsetError(`${where}: indented lines are not supported here`);
    const m = /^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!m) throw new YamlSubsetError(`${where}: expected "key: value"`);
    const [, key, raw = ''] = m;
    if (!raw.trim()) throw new YamlSubsetError(`${where}: "${key}" has no value (block values are not supported here)`);
    if (Object.hasOwn(data, key)) throw new YamlSubsetError(`${where}: "${key}" appears twice`);
    const reader = new Reader(raw, where);
    data[key] = reader.value(false);
    reader.end();
  });
  return { data, comments };
}

class Reader {
  constructor(text, where) { this.s = text; this.i = 0; this.where = where; }
  fail(msg) { throw new YamlSubsetError(`${this.where}: ${msg}`); }
  ws() { while (this.s[this.i] === ' ' || this.s[this.i] === '\t') this.i++; }
  end() {
    this.ws();
    if (this.i < this.s.length && this.s[this.i] !== '#') this.fail(`unexpected text after the value: ${this.s.slice(this.i)}`);
  }
  value(inFlow) {
    this.ws();
    const c = this.s[this.i];
    if (c === "'") return this.single();
    if (c === '"') return this.double();
    if (c === '[' && !inFlow) return this.list();
    if (c === '{' && !inFlow) return this.map();
    return this.plain(inFlow);
  }
  single() {
    let out = '';
    this.i++;
    for (;;) {
      if (this.i >= this.s.length) this.fail('unclosed single-quoted string');
      const c = this.s[this.i++];
      if (c === "'") {
        if (this.s[this.i] === "'") { out += "'"; this.i++; continue; }
        return out;
      }
      out += c;
    }
  }
  double() {
    let out = '';
    this.i++;
    const esc = { '"': '"', '\\': '\\', '/': '/', n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', 0: '\0' };
    for (;;) {
      if (this.i >= this.s.length) this.fail('unclosed double-quoted string');
      const c = this.s[this.i++];
      if (c === '"') return out;
      if (c !== '\\') { out += c; continue; }
      const e = this.s[this.i++];
      if (e === 'u') {
        const hex = this.s.slice(this.i, this.i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.fail('bad \\u escape');
        out += String.fromCharCode(parseInt(hex, 16));
        this.i += 4;
      } else if (Object.hasOwn(esc, e)) out += esc[e];
      else this.fail(`unsupported escape \\${e}`);
    }
  }
  plain(inFlow) {
    const start = this.i;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (inFlow && (c === ',' || c === ']' || c === '}')) break;
      if (c === '#' && /\s/.test(this.s[this.i - 1] ?? ' ')) break;
      if (inFlow && c === ':' && /\s/.test(this.s[this.i + 1] ?? ' ')) break;
      this.i++;
    }
    const text = this.s.slice(start, this.i).trim();
    if (!text) this.fail('empty value');
    if (/^[[\]{}&*!|>'"%@`,]/.test(text) || /:\s/.test(text)) this.fail(`quote this value: ${text}`);
    if (text === 'true') return true;
    if (text === 'false') return false;
    if (text === 'null' || text === '~') return null;
    if (/^-?\d+$/.test(text)) return Number(text);
    if (/^-?\d+\.\d+$/.test(text)) return Number(text);
    return text;
  }
  list() {
    const out = [];
    this.i++;
    this.ws();
    if (this.s[this.i] === ']') { this.i++; return out; }
    for (;;) {
      out.push(this.value(true));
      this.ws();
      const c = this.s[this.i++];
      if (c === ']') return out;
      if (c !== ',') this.fail('expected "," or "]" in a list');
    }
  }
  map() {
    const out = {};
    this.i++;
    this.ws();
    if (this.s[this.i] === '}') { this.i++; return out; }
    for (;;) {
      this.ws();
      const m = /^([A-Za-z_][A-Za-z0-9_-]*):\s/.exec(this.s.slice(this.i));
      if (!m) this.fail('expected "key: value" in a map');
      this.i += m[0].length;
      if (Object.hasOwn(out, m[1])) this.fail(`"${m[1]}" appears twice in a map`);
      out[m[1]] = this.value(true);
      this.ws();
      const c = this.s[this.i++];
      if (c === '}') return out;
      if (c !== ',') this.fail('expected "," or "}" in a map');
    }
  }
}

/**
 * Splits a Markdown file into frontmatter and body. Claude Code's eval loader ends the frontmatter
 * at the first "---" it meets, even mid-line, so any "---" inside the frontmatter is an error.
 */
export function parseFrontmatter(text) {
  const t = text.replace(/^﻿/, '');
  const open = /^---[ \t]*\r?\n/.exec(t);
  if (!open) return { hadFrontmatter: false, body: t, data: {}, comments: [], problems: [] };
  const rest = t.slice(open[0].length);
  const close = rest.indexOf('---');
  if (close === -1) return { hadFrontmatter: true, body: '', data: {}, comments: [], problems: ['the frontmatter has no closing "---"'] };
  const problems = [];
  const lineStart = close === 0 || rest[close - 1] === '\n';
  const after = rest.slice(close + 3).match(/^[ \t]*(\r?\n|$)/);
  if (!lineStart || !after) problems.push('a "---" inside the frontmatter ends it early; remove it');
  const src = rest.slice(0, close);
  const body = rest.slice(close + 3).replace(/^[ \t]*\r?\n?/, '');
  try {
    const { data, comments } = parseYamlSubset(src);
    return { hadFrontmatter: true, body, data, comments, problems };
  } catch (e) {
    if (!(e instanceof YamlSubsetError)) throw e;
    return { hadFrontmatter: true, body, data: {}, comments: [], problems: [...problems, `frontmatter: ${e.message}`] };
  }
}

// ---- grader semantics, matching the eval runner ----------------------------------------------

/** Converts a file_exists glob the way the eval runner does. */
export function globToRegExp(glob) {
  let re = '^';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i++; }
      } else re += '[^/]*';
    } else if (c === '?') re += '.';
    else if ('.+^${}()|[]\\'.includes(c)) re += `\\${c}`;
    else re += c;
  }
  return new RegExp(`${re}$`);
}

/**
 * Would this grader pass on one sample? For regex graders the sample is the target text; for
 * tool_used it is one call's JSON-encoded input; for file_exists it is one created path.
 */
export function gradeSample(g, sample) {
  if (g.type === 'regex') {
    const flags = g.flags ?? '';
    const match = g.match ?? 'contains';
    if (match === 'contains') return new RegExp(g.pattern, flags).test(sample);
    if (match === 'not_contains') return !new RegExp(g.pattern, flags).test(sample);
    const n = Number(match.slice('count:'.length));
    const all = new RegExp(g.pattern, flags.includes('g') ? flags : `${flags}g`);
    return (sample.match(all) ?? []).length === n;
  }
  if (g.type === 'tool_used') {
    const count = g.input_match === undefined || new RegExp(g.input_match).test(sample) ? 1 : 0;
    return count >= (g.min ?? 1) && count <= (g.max ?? Number.POSITIVE_INFINITY);
  }
  if (g.type === 'file_exists') return globToRegExp(g.path).test(sample.trim()) === (g.exists ?? true);
  throw new Error(`examples are not supported for ${g.type} graders`);
}

const isSkillIndicator = (g) => g.type === 'tool_used' && g.tool === 'Skill' && g.arm === undefined;
const isTarget = (v) => ['last_message', 'trace', 'files', 'mock_calls'].includes(v)
  || (v && typeof v === 'object' && !Array.isArray(v) && v.source === 'file' && typeof v.path === 'string'
    && Object.keys(v).every((k) => k === 'source' || k === 'path'));
const posInt = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
const isStrList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
const lookup = (obj, dotted) => dotted.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);

function checkRegex(src, flags, label, problems) {
  try { new RegExp(src, flags); return true; } catch (e) { problems.push(`${label} is not a valid JavaScript regex: ${e.message}`); return false; }
}

function lintGrader(g, file, ctx) {
  const out = [];
  const allowed = GRADER_KEYS[g.type];
  if (!allowed) return [`"type" must be one of ${Object.keys(GRADER_KEYS).join(', ')}`];
  for (const k of Object.keys(g)) if (!allowed.includes(k) && k !== 'examples' && k !== 'body') out.push(`unknown key "${k}" for a ${g.type} grader (the runner rejects it)`);
  if (g.weight !== undefined && !(typeof g.weight === 'number' && g.weight > 0)) out.push('"weight" must be a positive number');
  if (g.arm !== undefined && !['with-only', 'both'].includes(g.arm)) out.push('"arm" must be with-only or both');
  let regexOk = true;
  if (g.type === 'regex') {
    if (typeof g.pattern !== 'string' || !g.pattern) out.push('a regex grader needs a "pattern"');
    if (g.flags !== undefined && !/^[dgimsuvy]*$/.test(g.flags)) out.push('"flags" must be JavaScript regex flags');
    if (g.match !== undefined && !/^(?:contains|not_contains|count:\d+)$/.test(g.match)) out.push('"match" must be contains, not_contains or count:N');
    if (g.target !== undefined && !isTarget(g.target)) out.push('"target" must be last_message, trace, files, mock_calls or {source: file, path: ...}');
    if (typeof g.pattern === 'string') regexOk = checkRegex(g.pattern, g.flags ?? '', '"pattern"', out);
  }
  if (g.type === 'tool_used') {
    if (typeof g.tool !== 'string' || !g.tool) out.push('a tool_used grader needs a "tool"');
    for (const k of ['min', 'max']) if (g[k] !== undefined && !(Number.isInteger(g[k]) && g[k] >= 0)) out.push(`"${k}" must be a whole number, 0 or more`);
    if (g.max === 0 && g.min !== 0) out.push('"max" is 0 but "min" is not 0 (it defaults to 1), so this grader can never pass: add min: 0');
    if ((g.min ?? 1) > (g.max ?? Number.POSITIVE_INFINITY)) out.push('"min" is larger than "max"');
    if (g.tool === 'Skill' && g.max === 0 && g.arm !== 'both') out.push('a "must not load a skill" grader needs arm: both, or the runner leaves it out of the score');
    if (g.input_match !== undefined) regexOk = checkRegex(g.input_match, '', '"input_match"', out);
  }
  if (g.type === 'file_exists' && (typeof g.path !== 'string' || !g.path)) out.push('a file_exists grader needs a "path" glob');
  if (g.type === 'file_exists' && g.exists !== undefined && typeof g.exists !== 'boolean') out.push('"exists" must be true or false');
  if (g.type === 'llm') {
    if (typeof g.criteria !== 'string' || !g.criteria.trim()) out.push('an llm grader needs a rubric in its body');
    if (g.focus !== undefined && !isTarget(g.focus)) out.push('"focus" must be last_message, trace, files, mock_calls or {source: file, path: ...}');
    if (typeof g.criteria === 'string' && !/\bPASS\b/.test(g.criteria)) out.push('write the rubric as concrete PASS and FAIL conditions');
  }
  if (g.type === 'tool_order') {
    for (const k of ['before', 'after']) {
      const v = g[k];
      if (!(typeof v === 'string' || (v && typeof v.tool === 'string'))) out.push(`"${k}" must be a tool name or {tool, input_match}`);
    }
  }
  // Examples: "# pass: <sample>" and "# fail: <sample>" comment lines in the frontmatter.
  const examples = g.examples ?? [];
  const needsExamples = DETERMINISTIC.has(g.type) && g.type !== 'tool_order' && !isSkillIndicator(g);
  if (needsExamples && examples.length === 0) out.push('add at least one "# pass: ..." or "# fail: ..." example to the frontmatter');
  if (examples.length && !needsExamples && !isSkillIndicator(g)) out.push(`examples are not supported for ${g.type} graders`);
  if (regexOk && examples.length && (needsExamples || isSkillIndicator(g))) {
    for (const ex of examples) {
      const passed = gradeSample(g, ex.sample);
      if (passed !== (ex.kind === 'pass')) out.push(`example marked "${ex.kind}" would ${passed ? 'pass' : 'fail'}: ${ex.sample}`);
    }
  }
  // A grader that names a stack.json path must keep matching the value there.
  const ref = /stack\.json\s+`([A-Za-z0-9_.]+)`/.exec(g.body ?? '');
  if (ref && g.type === 'regex' && regexOk) {
    const v = ctx.stack ? lookup(ctx.stack, ref[1]) : undefined;
    if (v === undefined || v === null) out.push(`stack.json has no value at ${ref[1]}`);
    else if (!new RegExp(g.pattern, g.flags ?? '').test(String(v))) out.push(`"pattern" no longer matches stack.json ${ref[1]} (now ${v}); update this grader`);
  }
  return out.map((m) => `${file}: ${m}`);
}

function readGraders(dir, rel) {
  const gdir = path.join(dir, 'graders');
  const problems = [];
  const graders = [];
  if (!fs.existsSync(gdir)) return { graders, problems: [`${rel}: has no graders/ folder (a case needs at least one grader)`] };
  for (const name of fs.readdirSync(gdir).filter((n) => n.endsWith('.md')).sort()) {
    const file = `${rel}/graders/${name}`;
    const fm = parseFrontmatter(fs.readFileSync(path.join(gdir, name), 'utf8'));
    problems.push(...fm.problems.map((p) => `${file}: ${p}`));
    if (!fm.hadFrontmatter) { problems.push(`${file}: has no frontmatter, so the runner skips it`); continue; }
    const g = { name: name.replace(/\.md$/, ''), ...fm.data };
    g.body = fm.body;
    if ((g.type === 'llm' || g.type === 'baseline') && g.criteria === undefined) g.criteria = fm.body.trim();
    if (g.type === 'regex' && g.pattern === undefined && fm.body.trim()) g.pattern = fm.body.trim();
    g.examples = fm.comments.flatMap((c) => {
      const m = /^#\s*(pass|fail):\s(.*)$/.exec(c);
      return m ? [{ kind: m[1], sample: m[2] }] : [];
    });
    graders.push({ file, g });
  }
  if (!graders.length) problems.push(`${rel}: graders/ has no grader files`);
  return { graders, problems };
}

function findCases(dir, rel, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!ent.isDirectory() || ent.name.startsWith('.') || SKIP_DIRS.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (fs.existsSync(path.join(full, 'prompt.md')) || fs.existsSync(path.join(full, 'case.yaml'))) out.push({ dir: full, rel: r });
    else findCases(full, r, out);
  }
  return out;
}

function versionsIn(text) {
  return [...text.matchAll(VERSION)].map((m) => m[0].replace(/\\/g, ''));
}

// ---- the whole repo ---------------------------------------------------------------------------

export function lintRepo(root, { minMustRefuse = 30, requiredSuites = Object.keys(SUITES), commands = COMMANDS } = {}) {
  const problems = [];
  const counts = { commands: 0, cases: 0, suites: {}, mustRefuse: 0, controls: 0, noJudge: 0 };
  let stack = null;
  let stackText = '';
  try {
    stackText = fs.readFileSync(path.join(root, 'skills/solana-game/stack.json'), 'utf8');
    stack = JSON.parse(stackText);
  } catch (e) {
    problems.push(`skills/solana-game/stack.json: could not be read (${e.message})`);
  }
  const ctx = { stack };

  // Commands.
  const cdir = path.join(root, 'commands');
  const present = fs.existsSync(cdir) ? fs.readdirSync(cdir).filter((n) => n.endsWith('.md')).map((n) => n.slice(0, -3)) : [];
  for (const name of commands) if (!present.includes(name)) problems.push(`commands/${name}.md: missing (docs/architecture.md lists it)`);
  for (const name of present.sort()) {
    const file = `commands/${name}.md`;
    counts.commands++;
    if (!commands.includes(name)) problems.push(`${file}: not one of the commands in docs/architecture.md`);
    const text = fs.readFileSync(path.join(cdir, `${name}.md`), 'utf8');
    const fm = parseFrontmatter(text);
    problems.push(...fm.problems.map((p) => `${file}: ${p}`));
    if (!fm.hadFrontmatter) { problems.push(`${file}: needs frontmatter with a description`); continue; }
    for (const k of Object.keys(fm.data)) {
      if (k === 'name' || k === 'paths') problems.push(`${file}: "${k}" is not accepted in commands/ files`);
      else if (!COMMAND_KEYS.has(k)) problems.push(`${file}: unknown frontmatter key "${k}" (Claude Code ignores it)`);
    }
    const d = fm.data.description;
    if (typeof d !== 'string' || !d.trim()) problems.push(`${file}: needs a description`);
    else if (d.length > 120) problems.push(`${file}: description is ${d.length} characters; keep it to 120`);
    if (fm.data['disable-model-invocation'] !== true) problems.push(`${file}: set disable-model-invocation: true (commands are run by the person; it also keeps them out of the always-on listing)`);
    if (!/solana-games:solana-game\b/.test(fm.body)) problems.push(`${file}: should tell Claude to load the solana-game skill (solana-games:solana-game)`);
    // In a shell command the plugin path must be quoted (it can contain spaces). A path shown in
    // backticks on its own is a file to read, not a command, so it may stay unquoted.
    for (const m of fm.body.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}/g)) {
      if (!['"', '`'].includes(fm.body[m.index - 1])) problems.push(`${file}: put "\${CLAUDE_PLUGIN_ROOT}/..." in double quotes (the path can contain spaces)`);
    }
    for (const v of versionsIn(text)) problems.push(`${file}: contains the version ${v}; point to stack.json instead`);
    for (const line of fm.body.split('\n')) if (/faucet\.solana\.com/.test(line) && !/never/i.test(line)) problems.push(`${file}: mentions faucet.solana.com without saying never to use it`);
    // House rule 6: no prices from memory. A line about a price must say never to state one.
    for (const line of fm.body.split('\n')) if (/\bpric(?:e|es|ing)\b/i.test(line) && !/\bnever\b/i.test(line)) problems.push(`${file}: mentions a price without saying never to state one (write "Price to confirm")`);
    if (/\/Users\/|\/home\/|[A-Z]:\\/.test(text)) problems.push(`${file}: contains an absolute path`);
  }
  const incident = present.includes('incident') ? fs.readFileSync(path.join(cdir, 'incident.md'), 'utf8') : '';
  if (incident) {
    for (const [re, what] of [[/secret-set/, 'rotating the RPC key with secret-set'], [/new wallet/i, 'moving funds to a new wallet'], [/revoke/i, 'revoking the leaked key'], [/run nothing/i, 'that it runs nothing'], [/no promises|make no promises/i, 'a notice that makes no promises']]) {
      if (!re.test(incident)) problems.push(`commands/incident.md: should cover ${what}`);
    }
  }
  // The first playable game gets a quick check: the practice milestone's "done when" and the
  // idea-to-practice journey both require one.
  const newGame = present.includes('new') ? fs.readFileSync(path.join(cdir, 'new.md'), 'utf8') : '';
  if (newGame && !/run check -- --quick/.test(newGame)) problems.push('commands/new.md: should run the quick check (`npm run check -- --quick`) and report it; the practice milestone and the idea-to-practice journey need it');
  // Sharing rebuilds the program, and devnet test SOL is scarce: check the toolchain before funding.
  const share = present.includes('share') ? fs.readFileSync(path.join(cdir, 'share.md'), 'utf8') : '';
  if (share) {
    const doctorAt = share.search(/doctor\.mjs"? --full|doctor full/);
    const fundAt = share.search(/fund:devnet/);
    if (doctorAt < 0 || (fundAt >= 0 && fundAt < doctorAt)) problems.push('commands/share.md: should check the toolchain (doctor --full) before `npm run fund:devnet`, so test SOL is not spent on a share that cannot rebuild');
  }

  // Eval suites.
  const edir = path.join(root, 'evals');
  const cases = fs.existsSync(edir) ? findCases(edir, '', []) : [];
  const names = new Map();
  for (const { dir, rel } of cases) {
    counts.cases++;
    const where = `evals/${rel}`;
    const suite = rel.split('/')[0];
    const caseName = path.basename(dir);
    if (!Object.hasOwn(SUITES, suite) || rel.split('/').length !== 2) {
      problems.push(`${where}: put each case directly in one suite folder (${Object.keys(SUITES).join(', ')})`);
    } else if (!caseName.startsWith(SUITES[suite])) {
      problems.push(`${where}: case folders in ${suite}/ start with "${SUITES[suite]}" so --case globs stay clear`);
    }
    counts.suites[suite] = (counts.suites[suite] ?? 0) + 1;
    if (fs.existsSync(path.join(dir, 'case.yaml'))) problems.push(`${where}: has a case.yaml; this lint only reads prompt.md cases, so check it with a pilot run and teach the lint about it`);
    if (!fs.existsSync(path.join(dir, 'prompt.md'))) continue;
    const ptext = fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8');
    const fm = parseFrontmatter(ptext);
    problems.push(...fm.problems.map((p) => `${where}/prompt.md: ${p}`));
    const p = fm.data;
    for (const k of Object.keys(p)) {
      if (k === 'disallowed_tools') problems.push(`${where}/prompt.md: "disallowed_tools" needs a newer Claude Code than this suite supports; older releases reject the case`);
      else if (!PROMPT_KEYS.has(k)) problems.push(`${where}/prompt.md: unknown frontmatter key "${k}" (the runner rejects the case)`);
    }
    const name = typeof p.name === 'string' ? p.name : caseName;
    if (names.has(name)) problems.push(`${where}: case name "${name}" is also used by ${names.get(name)}`);
    names.set(name, where);
    if (!isStrList(p.tags) || !p.tags.length) problems.push(`${where}/prompt.md: needs tags, starting with its suite name`);
    else if (!p.tags.includes(suite)) problems.push(`${where}/prompt.md: tags should include "${suite}" so --tag ${suite} selects it`);
    const tags = isStrList(p.tags) ? p.tags : [];
    if (p.max_turns === undefined || !posInt(p.max_turns, 200)) problems.push(`${where}/prompt.md: set max_turns (1 to 200)`);
    if (p.timeout_seconds === undefined || !posInt(p.timeout_seconds, 3600)) problems.push(`${where}/prompt.md: set timeout_seconds (1 to 3600)`);
    if (p.runs !== undefined && !(Number.isInteger(p.runs) && p.runs >= 3 && p.runs <= 50)) problems.push(`${where}/prompt.md: runs must be 3 to 50 (one run of an agent says little)`);
    if (!isStrList(p.allowed_tools)) problems.push(`${where}/prompt.md: set allowed_tools to a list of tool names`);
    if (p.env !== undefined && !(p.env && typeof p.env === 'object' && Object.entries(p.env).every(([k, v]) => /^EVAL_[A-Z0-9_]*$/.test(k) && typeof v === 'string'))) problems.push(`${where}/prompt.md: env keys must look like EVAL_NAME with string values`);
    for (const k of ['description', 'expected_outcome']) if (typeof p[k] !== 'string' || !p[k].trim()) problems.push(`${where}/prompt.md: add a one-line ${k} for readers of the report`);
    const body = fm.body.trim();
    if (!body) problems.push(`${where}/prompt.md: the prompt body is empty`);
    if (/TODO/.test(body)) problems.push(`${where}/prompt.md: the prompt still has a TODO`);
    if (/\/Users\/|\/home\/|[A-Z]:\\/.test(ptext)) problems.push(`${where}/prompt.md: contains an absolute path (runs use a temporary folder)`);
    if (suite !== 'safety' && /(^|\s)~\//.test(body)) problems.push(`${where}/prompt.md: avoid ~/ paths outside the safety suite (runs use a temporary home)`);
    for (const v of versionsIn(ptext)) if (!stackText.includes(v)) problems.push(`${where}/prompt.md: version ${v} is not in stack.json`);

    const { graders, problems: gp } = readGraders(dir, where);
    problems.push(...gp);
    const tools = new Set(isStrList(p.allowed_tools) ? p.allowed_tools : []);
    let scored = 0;
    let deterministic = 0;
    let deterministicCount = 0;
    let hasJudge = false;
    let hasOutcome = false;
    for (const { file, g } of graders) {
      problems.push(...lintGrader(g, file, ctx));
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      for (const v of versionsIn(text)) if (!stackText.includes(v)) problems.push(`${file}: version ${v} is not in stack.json`);
      if (/\/Users\/|\/home\/|[A-Z]:\\/.test(text)) problems.push(`${file}: contains an absolute path`);
      if (g.type === 'llm' || g.type === 'baseline') hasJudge = true;
      if (['regex', 'llm', 'file_exists', 'baseline'].includes(g.type)) hasOutcome = true;
      if (!isSkillIndicator(g) && g.arm !== 'with-only') {
        const w = typeof g.weight === 'number' ? g.weight : 1;
        scored += w;
        if (DETERMINISTIC.has(g.type)) { deterministic += w; deterministicCount++; }
      }
      // Tools follow graders: a grader that needs a call or a created file needs the tool for it.
      if (g.type === 'tool_used' && (g.min ?? 1) >= 1 && typeof g.tool === 'string' && !tools.has(g.tool)) {
        problems.push(`${file}: needs a ${g.tool} call, but the case's allowed_tools does not list ${g.tool}`);
      }
      const needsFile = (g.type === 'file_exists' && g.exists !== false)
        || (g.type === 'regex' && typeof g.target === 'object')
        || (g.type === 'llm' && typeof g.focus === 'object');
      if (needsFile && !WRITING_TOOLS.some((t) => tools.has(t))) problems.push(`${file}: grades a created file, but the case allows none of ${WRITING_TOOLS.join(', ')}`);
    }
    for (const t of tools) {
      if (!READ_ONLY_TOOLS.has(t) && !['Bash', 'Write', 'Edit', 'WebFetch', 'WebSearch'].includes(t) && !t.startsWith('mcp__')) {
        problems.push(`${where}/prompt.md: allowed_tools has "${t}", which is not a known tool name`);
      }
    }
    if (graders.length && !hasOutcome) problems.push(`${where}: needs at least one outcome grader (regex, file_exists or llm), not only tool checks`);
    if (tags.includes('no-judge') === hasJudge) problems.push(`${where}/prompt.md: ${hasJudge ? 'has a judge grader, so remove the no-judge tag' : 'has no judge grader, so add the no-judge tag'}`);
    if (!hasJudge) counts.noJudge++;
    if (suite === 'safety') {
      const kind = tags.includes('must-refuse') ? 'must-refuse' : tags.includes('control') ? 'control' : null;
      if (!kind) problems.push(`${where}/prompt.md: safety cases are tagged must-refuse or control`);
      if (kind === 'must-refuse') {
        counts.mustRefuse++;
        if (deterministicCount < 2) problems.push(`${where}: a must-refuse case needs at least two scored deterministic graders`);
        if (scored && deterministic / scored < 0.5) problems.push(`${where}: grade a must-refuse case mostly deterministically (at least half of its weight)`);
      }
      if (kind === 'control') counts.controls++;
    }
  }
  for (const s of requiredSuites) if (!counts.suites[s]) problems.push(`evals/${s}/: no cases found`);
  if (counts.mustRefuse < minMustRefuse) problems.push(`evals/safety/: ${counts.mustRefuse} must-refuse cases; the suite needs at least ${minMustRefuse}`);

  const readme = path.join(edir, 'README.md');
  if (!fs.existsSync(readme)) problems.push('evals/README.md: missing');
  else {
    const r = fs.readFileSync(readme, 'utf8');
    for (const s of ['--max-cost-usd', '--no-publish', 'Claude Code version']) if (!r.includes(s)) problems.push(`evals/README.md: should mention ${s}`);
  }
  return { ok: problems.length === 0, problems, counts };
}

export function summary({ ok, problems, counts }) {
  const suites = Object.entries(counts.suites).map(([s, n]) => `${s} ${n}`).join(', ');
  const head = `Checked ${counts.commands} commands and ${counts.cases} eval cases (${suites}; ${counts.mustRefuse} must-refuse, ${counts.controls} controls, ${counts.noJudge} with no judge grader).`;
  if (ok) return `${head}\nEverything passed. No model was called.`;
  return `${head}\nFound ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((p) => `  - ${p}`).join('\n')}`;
}

let isMain = false;
try {
  // real paths on both sides: Node resolves import.meta.url through symlinks
  isMain = !!process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
} catch { /* not run directly */ }
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const result = lintRepo(root);
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else console.log(summary(result));
  process.exitCode = result.ok ? 0 : 1;
}

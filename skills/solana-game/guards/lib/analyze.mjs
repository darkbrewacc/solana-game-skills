// Static analysis of shell commands for the guards. It never runs anything.
// It expands what can be known (variables set in the command, $HOME, simple
// $(echo ...)/printf/base64 tricks), follows bash -c, eval, sh <<EOF, pipes
// into a shell, npm/pnpm/yarn/bun script names, Anchor.toml [scripts], find
// -exec, xargs and common wrappers, and returns one flat list of the commands
// that would run. Anything it cannot work out is marked with UNKNOWN.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lstatSync, realpathSync } from 'node:fs';
import { parse, lexDoubleQuoted, lex, staticWordText } from './shell.mjs';
import { resolveFrom, safeReadText, readJsonFile, isFile, homeDir, findGameRoot, isInside } from './fsutil.mjs';
import { findAnchorConfig, anchorProviderUrl } from './cluster.mjs';

export const UNKNOWN = '\u0001';
const PROC = '\u0002';
const MAX_DEPTH = 8;

export function hasUnknown(s) {
  return typeof s === 'string' && s.includes(UNKNOWN);
}

const unknownMarker = (label) => `${UNKNOWN}${label}${UNKNOWN}`;

export function shellQuote(s) {
  const str = String(s);
  if (/^[A-Za-z0-9_\-+=.,/:@%^]+$/.test(str)) return str;
  return `'${str.replace(/'/g, `'\\''`)}'`;
}

export function cmdName(a0) {
  if (a0 === undefined || a0 === null) return '';
  let s = String(a0);
  const slash = s.lastIndexOf('/');
  if (slash !== -1 && !hasUnknown(s.slice(slash + 1))) s = s.slice(slash + 1);
  s = s.toLowerCase();
  if (s.endsWith('.exe')) s = s.slice(0, -4);
  return s;
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'fish', 'yash', 'posh', 'rbash']);

// ---- context ----------------------------------------------------------------

function baseCtx(opts) {
  const vars = new Map();
  for (const [k, v] of Object.entries(opts.env || {})) if (typeof v === 'string') vars.set(k, v);
  const home = opts.home || homeDir();
  vars.set('HOME', home);
  return {
    vars,
    scriptEnv: new Map(),
    exported: new Set(),
    cwd: opts.cwd || process.cwd(),
    cwdUnknown: false,
    home,
    aliases: new Map(),
    funcs: new Map(),
    positional: null, // $1, $2 ... ($@) when known
    arg0: null,
    base: opts.env || {},
  };
}

function cloneCtx(ctx) {
  return {
    ...ctx,
    vars: new Map(ctx.vars),
    scriptEnv: new Map(ctx.scriptEnv),
    exported: new Set(ctx.exported),
    aliases: new Map(ctx.aliases),
    funcs: new Map(ctx.funcs),
  };
}

// The context a child process sees: exported variables only, no aliases.
function processCtx(ctx, { env = {}, cwd, positional = null, arg0 = null } = {}) {
  const vars = new Map();
  for (const [k, v] of Object.entries(ctx.base || {})) if (typeof v === 'string') vars.set(k, v);
  vars.set('HOME', ctx.home);
  for (const [k, v] of Object.entries(env)) vars.set(k, v);
  return {
    vars,
    scriptEnv: new Map(Object.entries(env)),
    exported: new Set(Object.keys(env)),
    cwd: cwd || ctx.cwd,
    cwdUnknown: false,
    home: ctx.home,
    aliases: new Map(),
    funcs: new Map(),
    positional,
    arg0,
    base: ctx.base,
  };
}

const child = (meta, label) => ({ ...meta, depth: meta.depth + 1, via: [...meta.via, label] });

// ---- entry point -------------------------------------------------------------

export function analyzeShell(src, opts = {}) {
  const st = {
    records: [],
    truncated: false,
    maxRecords: opts.maxRecords ?? 3000,
    bytesLeft: opts.maxBytes ?? 4 * 1024 * 1024,
    procOutputs: new Map(),
    procSeq: 0,
    vfs: new Map(), // files written earlier in the same command: path -> text
    funcDefs: [], // { name, body, ctx, meta, called }
  };
  const ctx = baseCtx(opts);
  const meta = { depth: 0, via: opts.via ? [...opts.via] : [], remote: false };
  runScript(String(src ?? ''), ctx, st, meta);
  // Functions whose call we could not see are checked once with unknown arguments.
  for (const f of st.funcDefs) {
    if (f.called || st.truncated) continue;
    f.called = true;
    walkCommand(f.body, cloneCtx(f.ctx), st, child(f.meta, `function ${f.name}`), { index: 0, length: 1, id: 0 });
  }
  return { records: st.records, truncated: st.truncated, files: st.vfs };
}

function runScript(src, ctx, st, meta) {
  if (st.truncated) return null;
  if (meta.depth > MAX_DEPTH) { st.truncated = true; return null; }
  st.bytesLeft -= src.length;
  if (st.bytesLeft < 0) { st.truncated = true; return null; }
  let ast;
  try { ast = parse(src); } catch { st.truncated = true; return null; }
  return walkList(ast, ctx, st, meta);
}

function addRecord(st, rec) {
  if (st.records.length >= st.maxRecords) { st.truncated = true; return; }
  st.records.push(rec);
}

// ---- walking the tree ---------------------------------------------------------

function walkList(list, ctx, st, meta) {
  let out = '';
  let known = true;
  for (const item of list.items) {
    const o = walkAndOr(item, ctx, st, meta);
    if (o === null || o === undefined) known = false; else out += o;
    if (st.truncated) return null;
  }
  return known ? out : null;
}

function walkAndOr(ao, ctx, st, meta) {
  let acc = '';
  let known = true;
  for (const pl of [ao.first, ...ao.rest.map((r) => r.pipeline)]) {
    const o = walkPipeline(pl, ctx, st, meta);
    if (o === null || o === undefined) known = false; else acc += o;
  }
  return known ? acc : null;
}

let pipeCounter = 0;

function walkPipeline(pl, ctx, st, meta) {
  const n = pl.cmds.length;
  const id = ++pipeCounter;
  let stdin;
  let out = null;
  for (let i = 0; i < n; i++) {
    const scope = n > 1 ? cloneCtx(ctx) : ctx;
    out = walkCommand(pl.cmds[i], scope, st, meta, { index: i, length: n, id, stdin: i > 0 ? stdin : undefined });
    stdin = out === undefined ? null : out;
  }
  return out === undefined ? null : out;
}

function walkCommand(node, ctx, st, meta, pipe) {
  if (!node || st.truncated) return null;
  switch (node.type) {
    case 'simple':
      return processSimple(node, ctx, st, meta, pipe);
    case 'subshell': {
      const out = walkList(node.body, cloneCtx(ctx), st, meta);
      return compoundRedirects(node, out, ctx, st, meta, pipe);
    }
    case 'group': {
      const out = walkList(node.body, ctx, st, meta);
      return compoundRedirects(node, out, ctx, st, meta, pipe);
    }
    case 'compound':
      for (const l of node.lists) walkList(l, ctx, st, meta);
      compoundRedirects(node, null, ctx, st, meta, pipe);
      return null;
    case 'for': {
      const values = [];
      let allKnown = true;
      for (const w of node.words) for (const f of expandWord(w, ctx, st, meta)) { values.push(f); if (hasUnknown(f)) allKnown = false; }
      if (node.varName && allKnown && values.length && values.length <= 6) {
        for (const v of values) { ctx.vars.set(node.varName, v); walkList(node.body, ctx, st, meta); }
      } else {
        if (node.varName) ctx.vars.set(node.varName, unknownMarker(node.varName));
        walkList(node.body, ctx, st, meta);
      }
      compoundRedirects(node, null, ctx, st, meta, pipe);
      return null;
    }
    case 'func': {
      // Checked where it is called, with the real arguments.
      const def = { name: node.name || '', body: node.body, ctx: cloneCtx(ctx), meta, called: false };
      st.funcDefs.push(def);
      if (node.name) ctx.funcs.set(node.name, def);
      return '';
    }
    default:
      return null;
  }
}

function compoundRedirects(node, out, ctx, st, meta, pipe) {
  if (!node.redirs || !node.redirs.length) return out;
  const redirects = node.redirs.map((r) => expandRedirect(r, ctx, st, meta));
  for (const r of redirects) if (isOutputRedirect(r) && out !== null) r.content = out;
  addRecord(st, baseRecord([], ctx, meta, pipe, redirects, {}));
  return redirects.some((r) => isOutputRedirect(r) && (r.fd === null || r.fd === 1)) ? null : out;
}

// ---- expansion ------------------------------------------------------------------

function lookupVar(name, ctx) {
  if (name === 'HOME') return ctx.vars.get('HOME') ?? ctx.home;
  if (name === 'PWD') return ctx.cwdUnknown ? undefined : ctx.cwd;
  if (ctx.positional) {
    if (name === '0') return ctx.arg0 ?? undefined;
    if (/^[1-9][0-9]*$/.test(name)) return ctx.positional[Number(name) - 1] ?? '';
    if (name === '@' || name === '*') return ctx.positional.join(' ');
    if (name === '#') return String(ctx.positional.length);
  }
  if (/^([0-9]+|[@*#?$!-])$/.test(name)) return undefined;
  return ctx.vars.get(name);
}

function globToRegex(glob) {
  let re = '';
  for (const ch of glob) {
    if (ch === '*') re += '[\\s\\S]*';
    else if (ch === '?') re += '[\\s\\S]';
    else re += ch.replace(/[.+^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function trimPattern(val, pat, mod) {
  const re = globToRegex(pat);
  if (mod === '#' || mod === '##') {
    const order = mod === '#' ? [...Array(val.length + 1).keys()] : [...Array(val.length + 1).keys()].reverse();
    for (const i of order) if (re.test(val.slice(0, i))) return val.slice(i);
    return val;
  }
  const order = mod === '%' ? [...Array(val.length + 1).keys()].reverse() : [...Array(val.length + 1).keys()];
  for (const i of order) if (re.test(val.slice(i))) return val.slice(0, i);
  return val;
}

function varValue(part, ctx, st, meta) {
  const { name, mod } = part;
  const val = lookupVar(name, ctx);
  const arg = () => partsToString(lexDoubleQuoted(part.arg ?? ''), ctx, st, meta);
  switch (mod) {
    case undefined: return val === undefined ? unknownMarker(name) : val;
    case 'len': return val === undefined || hasUnknown(val) ? unknownMarker(name) : String(val.length);
    case ':-': return val === undefined || val === '' ? arg() : val;
    case '-': return val === undefined ? arg() : val;
    case ':=':
    case '=': {
      if (val === undefined || (mod === ':=' && val === '')) { const v = arg(); ctx.vars.set(name, v); return v; }
      return val;
    }
    case ':+': return val !== undefined && val !== '' ? arg() : '';
    case '+': return val !== undefined ? arg() : '';
    case ':?':
    case '?': return val === undefined ? unknownMarker(name) : val;
    case '#': case '##': case '%': case '%%': {
      if (val === undefined || hasUnknown(val)) return unknownMarker(name);
      const pat = arg();
      if (hasUnknown(pat) || /\[/.test(pat)) return unknownMarker(name);
      return trimPattern(val, pat, mod);
    }
    case '/': case '//': case '/#': case '/%': {
      if (val === undefined || hasUnknown(val)) return unknownMarker(name);
      const pat = partsToString(lexDoubleQuoted(part.arg ?? ''), ctx, st, meta);
      const rep = partsToString(lexDoubleQuoted(part.rep ?? ''), ctx, st, meta);
      if (hasUnknown(pat) || /[*?[]/.test(pat) || !pat) return hasUnknown(pat) ? unknownMarker(name) : val;
      if (mod === '//') return val.split(pat).join(rep);
      if (mod === '/#') return val.startsWith(pat) ? rep + val.slice(pat.length) : val;
      if (mod === '/%') return val.endsWith(pat) ? val.slice(0, val.length - pat.length) + rep : val;
      return val.replace(pat, rep);
    }
    case 'slice': {
      if (val === undefined || hasUnknown(val)) return unknownMarker(name);
      const off = part.off < 0 ? Math.max(0, val.length + part.off) : part.off;
      return part.len === undefined ? val.slice(off) : (part.len < 0 ? val.slice(off, val.length + part.len) : val.slice(off, off + part.len));
    }
    case '^^': return val === undefined ? unknownMarker(name) : val.toUpperCase();
    case ',,': return val === undefined ? unknownMarker(name) : val.toLowerCase();
    case '^': return val === undefined ? unknownMarker(name) : val.charAt(0).toUpperCase() + val.slice(1);
    case ',': return val === undefined ? unknownMarker(name) : val.charAt(0).toLowerCase() + val.slice(1);
    default: return unknownMarker(name);
  }
}

function evalSubstitution(src, ctx, st, meta) {
  const out = runScript(src, cloneCtx(ctx), st, child(meta, '$(...)'));
  if (out === null || out === undefined) return unknownMarker('$(...)');
  return out.replace(/\n+$/, '');
}

function partSegments(parts, ctx, st, meta, { tilde = true } = {}) {
  const segs = [];
  parts.forEach((part, idx) => {
    if (part.k === 'lit') {
      let v = part.v;
      if (idx === 0 && tilde && part.q === 0 && (v === '~' || v.startsWith('~/'))) v = ctx.home + v.slice(1);
      segs.push({ text: v, split: false, quoted: part.q > 0 });
    } else if (part.k === 'var') {
      // "$@" still becomes one word per argument
      segs.push({ text: varValue(part, ctx, st, meta), split: part.q === 0 || (part.name === '@' && !part.mod), quoted: part.q > 0 });
    } else if (part.k === 'sub') {
      segs.push({ text: evalSubstitution(part.src, ctx, st, meta), split: part.q === 0, quoted: part.q > 0 });
    } else if (part.k === 'arith') {
      // commands inside $(( ... )) still run
      for (const p of lexDoubleQuoted(part.src)) if (p.k === 'sub') evalSubstitution(p.src, ctx, st, meta);
      const simple = part.src.trim();
      segs.push({ text: /^\d+$/.test(simple) ? simple : unknownMarker('$((...))'), split: false, quoted: part.q > 0 });
    } else if (part.k === 'proc') {
      const id = ++st.procSeq;
      const out = runScript(part.src, cloneCtx(ctx), st, child(meta, `${part.dir}(...)`));
      st.procOutputs.set(id, out);
      segs.push({ text: `${PROC}proc:${id}${PROC}`, split: false, quoted: false });
    }
  });
  return segs;
}

function ifsRegex(ctx) {
  const ifs = ctx.vars.has('IFS') ? ctx.vars.get('IFS') : ' \t\n';
  if (!ifs || ifs.includes(UNKNOWN)) return ifs ? /[^\s\S]/ : null;
  return new RegExp(`[${[...new Set(ifs)].map((c) => c.replace(/[\]\\^-]/g, '\\$&')).join('')}]+`);
}

function segsToFields(segs, ctx) {
  const fields = [];
  let cur = '';
  let has = false;
  const re = ctx ? ifsRegex(ctx) : /[ \t\n]+/;
  for (const s of segs) {
    if (!s.split || !re) { cur += s.text; has = has || s.quoted || s.text !== ''; continue; }
    const pieces = s.text.split(re);
    pieces.forEach((pc, i) => {
      if (i > 0) { if (has) fields.push(cur); cur = ''; has = false; }
      if (pc) { cur += pc; has = true; }
    });
  }
  if (has) fields.push(cur);
  return fields;
}

function partsToString(parts, ctx, st, meta) {
  return partSegments(parts, ctx, st, meta, { tilde: false }).map((s) => s.text).join('');
}

// Brace expansion on unquoted text: {a,b} and {1..3} / {a..c}.
function braceSplit(text) {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        const inner = text.slice(start + 1, i);
        const alts = [];
        let d = 0;
        let last = 0;
        for (let k = 0; k < inner.length; k++) {
          if (inner[k] === '{') d++;
          else if (inner[k] === '}') d--;
          else if (inner[k] === ',' && d === 0) { alts.push(inner.slice(last, k)); last = k + 1; }
        }
        alts.push(inner.slice(last));
        let range = null;
        const num = inner.match(/^(-?\d+)\.\.(-?\d+)$/);
        const chr = inner.match(/^([a-zA-Z])\.\.([a-zA-Z])$/);
        if (num) { const a = Number(num[1]); const b = Number(num[2]); if (Math.abs(b - a) < 64) { range = []; for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? 1 : -1) range.push(String(v)); } }
        else if (chr) { const a = chr[1].charCodeAt(0); const b = chr[2].charCodeAt(0); range = []; for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? 1 : -1) range.push(String.fromCharCode(v)); }
        if (range || alts.length > 1) return [text.slice(0, start), range || alts, text.slice(i + 1)];
        start = -1;
      }
    }
  }
  return null;
}

function braceExpand(parts, limit = 64) {
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.k !== 'lit' || p.q !== 0 || !p.v.includes('{')) continue;
    const split = braceSplit(p.v);
    if (!split) continue;
    const [pre, alts, post] = split;
    const out = [];
    for (const alt of alts) {
      for (const v of braceExpand([...parts.slice(0, i), { k: 'lit', v: pre + alt + post, q: 0 }, ...parts.slice(i + 1)], limit)) {
        out.push(v);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }
  return [parts];
}

export function expandWord(tok, ctx, st, meta) {
  const out = [];
  for (const variant of braceExpand(tok.parts)) out.push(...segsToFields(partSegments(variant, ctx, st, meta), ctx));
  return out;
}

function expandToString(tok, ctx, st, meta) {
  return partSegments(tok.parts, ctx, st, meta).map((s) => s.text).join('');
}

function expandRedirect(r, ctx, st, meta) {
  const out = { op: r.v, fd: r.fd, target: null, body: null };
  if (r.target) out.target = expandToString(r.target, ctx, st, meta);
  if (r.heredoc) {
    out.body = r.heredoc.expand ? partsToString(lexDoubleQuoted(r.heredoc.body), ctx, st, meta) : r.heredoc.body;
  }
  return out;
}

export function isOutputRedirect(r) {
  if (!r) return false;
  if (['>', '>>', '>|', '&>', '&>>', '<>'].includes(r.op)) return true;
  if (r.op === '>&') return !!r.target && !/^(\d+|-)$/.test(r.target);
  return false;
}

// ---- simple commands --------------------------------------------------------

// A renamed or symlinked CLI (for example ~/bin/sol -> solana) is still that CLI: resolve a
// symbolic link found at the path or on PATH, and use the target's name when it is a chain tool.
const LINK_TARGETS = new Set(['solana', 'solana-keygen', 'spl-token', 'anchor', 'sugar', 'metaboss', 'mplx', 'surfpool', 'solana-test-validator', 'cargo-build-sbf', 'node', 'python3', 'python', 'bash', 'sh', 'zsh']);
function linkedName(a0, env, cwd) {
  if (typeof a0 !== 'string' || !a0 || hasUnknown(a0)) return null;
  const candidates = a0.includes('/') ? [resolveFrom(cwd, a0)] : String((env && env.PATH) || process.env.PATH || '').split(path.delimiter).filter(Boolean).slice(0, 40).map((d) => path.join(d, a0));
  for (const c of candidates) {
    try {
      if (!lstatSync(c).isSymbolicLink()) { if (a0.includes('/')) return null; continue; }
      const target = cmdName(realpathSync(c));
      return LINK_TARGETS.has(target) ? target : null;
    } catch { /* not here */ }
  }
  return null;
}

function baseRecord(argv, ctx, meta, pipe, redirects, env) {
  const plain = argv.length ? cmdName(argv[0]) : '';
  const linked = plain && !LINK_TARGETS.has(plain) ? linkedName(argv[0], { ...(ctx.env || {}), ...(env || {}) }, ctx.cwd) : null;
  return {
    argv,
    name: linked || plain,
    linkedFrom: linked ? plain : undefined,
    env,
    cwd: ctx.cwd,
    cwdUnknown: !!ctx.cwdUnknown,
    redirects,
    stdinText: null,
    stdinFrom: null,
    via: meta.via,
    depth: meta.depth,
    pipe: pipe ? { index: pipe.index, length: pipe.length, id: pipe.id } : null,
    wrappers: [],
    remote: !!meta.remote,
  };
}

function processSimple(node, ctx, st, meta, pipe) {
  const assigns = {};
  for (const a of node.assigns) {
    let v = a.array ? a.array.map((w) => expandToString(w, ctx, st, meta)).join(' ') : expandToString(a.value, ctx, st, meta);
    if (a.append) v = (lookupVar(a.name, ctx) ?? '') + v;
    assigns[a.name] = v;
  }
  const argv = [];
  for (const w of node.words) argv.push(...expandWord(w, ctx, st, meta));
  const redirects = node.redirs.map((r) => expandRedirect(r, ctx, st, meta));
  if (argv.length === 0) {
    for (const [k, v] of Object.entries(assigns)) {
      ctx.vars.set(k, v);
      if (ctx.exported.has(k)) ctx.scriptEnv.set(k, v);
    }
    if (redirects.length) {
      addRecord(st, baseRecord([], ctx, meta, pipe, redirects, {}));
      // $(< file) reads a file
      const only = redirects.length === 1 && redirects[0].op === '<' ? redirects[0] : null;
      if (only && only.target && !hasUnknown(only.target)) return readMaybe(only.target, ctx.cwd, st);
    }
    return null;
  }
  return processArgv(argv, ctx, st, meta, { pipe, redirects, assigns, stdin: pipe ? pipe.stdin : undefined });
}

function readMaybe(target, cwd, st) {
  if (target.startsWith(PROC)) {
    const id = Number(target.split(PROC).join('').split(':')[1]);
    return st.procOutputs.get(id) ?? null;
  }
  const abs = resolveFrom(cwd, target);
  if (st.vfs.has(abs)) return st.vfs.get(abs);
  return safeReadText(abs, 256 * 1024);
}

// Remember text written to files earlier in the same command, so
// `printf '...' > x.sh; sh x.sh` is checked like the script itself.
function rememberWrites(rec, st, text) {
  if (text === null || text === undefined) return;
  for (const r of rec.redirects || []) {
    if (!isOutputRedirect(r) || !r.target || hasUnknown(r.target) || /^\/dev\//.test(r.target)) continue;
    const abs = resolveFrom(rec.cwd, r.target);
    const before = r.op.includes('>>') ? (st.vfs.get(abs) ?? safeReadText(abs, 256 * 1024) ?? '') : '';
    st.vfs.set(abs, before + text);
  }
}

function setVarsFromWords(words, ctx, exportThem) {
  for (const a of words) {
    if (a.startsWith('-') || a.startsWith('+')) continue;
    const m = a.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:=([\s\S]*))?$/);
    if (!m) continue;
    if (m[2] !== undefined) ctx.vars.set(m[1], m[2]);
    if (exportThem) {
      ctx.exported.add(m[1]);
      ctx.scriptEnv.set(m[1], ctx.vars.get(m[1]) ?? unknownMarker(m[1]));
    }
  }
}

function processArgv(argv, ctx, st, meta, extra) {
  if (st.truncated || !argv.length) return null;
  const a0 = argv[0];
  // aliases defined earlier in the same command
  if (ctx.aliases.has(a0) && !(meta.aliasSeen && meta.aliasSeen.has(a0))) {
    const text = `${ctx.aliases.get(a0)} ${argv.slice(1).map(shellQuote).join(' ')}`;
    return runScript(text, ctx, st, { ...meta, aliasSeen: new Set([...(meta.aliasSeen || []), a0]) });
  }
  const name0 = cmdName(a0);
  switch (name0) {
    case 'cd':
    case 'pushd': {
      const target = argv.length === 1 ? ctx.home : argv.find((a, i) => i > 0 && !/^-[LPe@]*$/.test(a));
      if (target && target !== '-' && !hasUnknown(target)) { ctx.cwd = resolveFrom(ctx.cwd, target, ctx.home); ctx.cwdUnknown = false; } else ctx.cwdUnknown = true;
      return '';
    }
    case 'popd':
      ctx.cwdUnknown = true;
      return '';
    case 'export':
      setVarsFromWords(argv.slice(1), ctx, true);
      return '';
    case 'declare':
    case 'typeset':
    case 'local':
    case 'readonly':
      setVarsFromWords(argv.slice(1), ctx, argv.slice(1).some((a) => /^-[a-zA-Z]*x/.test(a)));
      return '';
    case 'unset':
      for (const a of argv.slice(1)) if (!a.startsWith('-')) { ctx.vars.delete(a); ctx.scriptEnv.delete(a); }
      return '';
    case 'alias':
      for (const a of argv.slice(1)) { const m = a.match(/^([^=]+)=([\s\S]*)$/); if (m) ctx.aliases.set(m[1], m[2]); }
      return '';
    case 'trap': {
      // trap 'commands' EXIT: the commands run later
      const action = argv[1];
      if (action && action !== '-' && !action.startsWith('-') && argv.length > 2) runScript(action, ctx, st, child(meta, 'trap'));
      return '';
    }
    case 'shift':
      if (ctx.positional) ctx.positional = ctx.positional.slice(Number(argv[1] || 1) || 1);
      return '';
    case 'set':
      if (argv[1] === '--') ctx.positional = argv.slice(2);
      return '';
    case 'shopt':
    case 'return':
    case 'exit':
    case 'break':
    case 'continue':
    case 'wait':
      return '';
    default:
  }
  if (ctx.funcs.has(a0)) {
    // A shell function: check its body with the arguments it was given.
    const def = ctx.funcs.get(a0);
    if ((meta.funcStack || []).includes(a0)) return null;
    def.called = true;
    const fctx = cloneCtx(ctx);
    fctx.positional = argv.slice(1);
    walkCommand(def.body, fctx, st, { ...child(meta, `function ${a0}`), funcStack: [...(meta.funcStack || []), a0] }, { index: 0, length: 1, id: 0, stdin: extra.stdin });
    return null;
  }

  let stdinText = extra.stdin === undefined ? null : extra.stdin;
  let stdinFrom = extra.stdin === undefined ? null : 'pipe';
  for (const r of extra.redirects || []) {
    if ((r.op === '<<' || r.op === '<<-') && (r.fd === null || r.fd === 0)) { stdinText = r.body ?? ''; stdinFrom = 'heredoc'; }
    else if (r.op === '<<<' && (r.fd === null || r.fd === 0)) { stdinText = r.target === null ? null : `${r.target}\n`; stdinFrom = 'herestring'; }
    else if (r.op === '<' && (r.fd === null || r.fd === 0)) { stdinText = r.target && !hasUnknown(r.target) ? readMaybe(r.target, ctx.cwd, st) : null; stdinFrom = 'file'; }
  }
  const env = { ...Object.fromEntries(ctx.scriptEnv), ...(extra.assigns || {}) };
  let rec = baseRecord([...argv], ctx, meta, extra.pipe, extra.redirects || [], env);
  rec.stdinText = stdinText;
  rec.stdinFrom = stdinFrom;
  rec = unwrap(rec, ctx, st, meta);
  if (!rec) return null;
  rec.name = cmdName(rec.argv[0]);
  addRecord(st, rec);
  return follow(rec, ctx, st, meta);
}

// ---- wrappers ---------------------------------------------------------------

function splitOpt(a) {
  const i = a.indexOf('=');
  return i === -1 ? [a, undefined] : [a.slice(0, i), a.slice(i + 1)];
}

// Index of the first positional argument. `valueShort` lists short options
// that take a value; `valueLong` lists long ones.
function firstPositional(args, valueShort = '', valueLong = []) {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === '--') return i + 1;
    if (a.startsWith('--')) {
      const [name, val] = splitOpt(a);
      i += val === undefined && valueLong.includes(name) ? 2 : 1;
      continue;
    }
    if (a.startsWith('-') && a.length > 1 && !hasUnknown(a)) {
      let takesNext = false;
      for (let k = 1; k < a.length; k++) {
        if (valueShort.includes(a[k])) { takesNext = k === a.length - 1; break; }
      }
      i += takesNext ? 2 : 1;
      continue;
    }
    return i;
  }
  return i;
}

function parseDotenvText(text) {
  const env = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

function binFromSpec(spec) {
  let s = String(spec);
  if (s.startsWith('@')) { const at = s.indexOf('@', 1); if (at !== -1) s = s.slice(0, at); const slash = s.indexOf('/'); return slash === -1 ? s : s.slice(slash + 1); }
  const at = s.indexOf('@');
  return at > 0 ? s.slice(0, at) : s;
}

function runnerUnwrap(args, label, valueShort, valueLong) {
  // npx-like: collect -p/--package values, -c/--call as a shell string
  const packages = [];
  let call = null;
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === '--') { i++; break; }
    if (!a.startsWith('-') || a.length === 1) break;
    const [name, val] = splitOpt(a);
    if (name === '-p' || name === '--package') { const v = val ?? args[++i]; if (v) packages.push(v); i++; continue; }
    if (name === '-c' || name === '--call') { call = val ?? args[++i]; i++; continue; }
    if (val === undefined && (valueLong.includes(name) || (name.length === 2 && valueShort.includes(name[1])))) { i += 2; continue; }
    i++;
  }
  const rest = args.slice(i);
  if (call !== null) return { script: call, runner: label, runnerPackages: packages };
  if (!rest.length) return packages.length ? { argv: [binFromSpec(packages[0])], runner: label, runnerPackages: packages, runnerSpec: packages[0] } : null;
  return { argv: [binFromSpec(rest[0]), ...rest.slice(1)], runner: label, runnerPackages: packages, runnerSpec: rest[0] };
}

function unwrapOnce(rec, ctx, st, meta) {
  const name = cmdName(rec.argv[0]);
  const args = rec.argv.slice(1);
  const sub = (k) => ({ argv: args.slice(k) });
  switch (name) {
    case 'env': {
      const env = {};
      let cwd;
      let i = 0;
      const out = [];
      while (i < args.length) {
        const a = args[i];
        if (a === '--') { i++; break; }
        const [opt, val] = splitOpt(a);
        if (a === '-i' || a === '-0' || a === '-v' || a === '--ignore-environment' || a === '--null' || a === '--debug' || a === '-') { i++; continue; }
        if (opt === '-u' || opt === '--unset') { i += val === undefined ? 2 : 1; continue; }
        if (opt === '-C' || opt === '--chdir') { cwd = val ?? args[i + 1]; i += val === undefined ? 2 : 1; continue; }
        if (opt === '-S' || opt === '--split-string' || a.startsWith('-S')) {
          const str = val ?? (a.length > 2 && a.startsWith('-S') && opt !== '--split-string' ? a.slice(2) : args[++i]);
          const words = lex(str || '').filter((t) => t.t === 'word').map((t) => staticWordText(t) ?? unknownMarker('-S'));
          out.push(...words);
          i++;
          continue;
        }
        if (/^-[A-Za-z]+$/.test(a)) { i++; continue; }
        const m = a.match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/);
        if (m) { env[m[1]] = m[2]; i++; continue; }
        break;
      }
      const argv = [...out, ...args.slice(i)];
      return argv.length ? { argv, env, cwd } : null;
    }
    case 'sudo': return { argv: args.slice(firstPositional(args, 'CDghpRrTtUu', ['--user', '--group', '--chdir', '--prompt', '--host', '--role', '--type', '--other-user', '--close-from', '--chroot', '--command-timeout'])) };
    case 'doas': return { argv: args.slice(firstPositional(args, 'aCu')) };
    case 'nohup':
    case 'builtin':
    case 'noglob':
    case 'nocorrect':
    case 'chronic':
    case 'unbuffer':
      return { argv: args[0] === '--' ? args.slice(1) : args.filter((a, i) => !(i === 0 && a === '-p' && name === 'unbuffer')) };
    case 'nice': return { argv: args.slice(firstPositional(args.map((a) => (/^-\d+$/.test(a) ? '-n0' : a)), 'n', ['--adjustment'])) };
    case 'time': return { argv: args.slice(firstPositional(args, 'of', ['--output', '--format'])) };
    case 'timeout': { const k = firstPositional(args, 'sk', ['--signal', '--kill-after']); return { argv: args.slice(k + 1) }; }
    case 'stdbuf': return { argv: args.slice(firstPositional(args, 'ioe', ['--input', '--output', '--error'])) };
    case 'caffeinate': return { argv: args.slice(firstPositional(args, 'tw')) };
    case 'exec': { const rest = args.slice(firstPositional(args, 'a')); return rest.length ? { argv: rest } : null; }
    case 'command': {
      if (args[0] === '-v' || args[0] === '-V') return null;
      return sub(args[0] === '-p' ? 1 : 0);
    }
    case 'ionice': return { argv: args.slice(firstPositional(args, 'cnpt')) };
    case 'taskset': { const k = firstPositional(args, 'c'); return { argv: args.slice(args.includes('-c') ? k : k + 1) }; }
    case 'arch': return { argv: args.slice(firstPositional(args, 'de')) };
    case 'xargs': {
      const k = firstPositional(args, 'adEILnPsJRS', ['--arg-file', '--delimiter', '--max-args', '--max-procs', '--max-chars', '--process-slot-var']);
      const rest = args.slice(k);
      return { argv: rest.length ? rest : ['echo'], unknownArgs: true };
    }
    case 'watch': {
      const exec = args.some((a) => a === '-x' || a === '--exec');
      const rest = args.slice(firstPositional(args, 'nq', ['--interval']));
      if (!rest.length) return null;
      return exec ? { argv: rest } : { script: rest.join(' ') };
    }
    case 'script': {
      const ci = args.findIndex((a) => a === '-c' || a === '--command' || a.startsWith('--command='));
      if (ci !== -1) { const [, val] = splitOpt(args[ci]); return { script: val ?? args[ci + 1] ?? '' }; }
      const rest = args.slice(firstPositional(args, 'Ft'));
      return rest.length > 1 ? { argv: rest.slice(1) } : null;
    }
    case 'su': {
      const ci = args.findIndex((a) => a === '-c' || a === '--command' || a.startsWith('--command='));
      if (ci === -1) return null;
      const [, val] = splitOpt(args[ci]);
      return { script: val ?? args[ci + 1] ?? '' };
    }
    case 'ssh': {
      const k = firstPositional(args, 'BbcDEeFIiJLlmOoPpQRSWw');
      const rest = args.slice(k + 1);
      return rest.length ? { script: rest.join(' '), remote: true } : null;
    }
    case 'docker':
    case 'podman':
    case 'nerdctl': {
      const s = args[0];
      if (s !== 'run' && s !== 'exec') return null;
      const valueLong = ['--env', '--volume', '--publish', '--workdir', '--name', '--entrypoint', '--user', '--network', '--platform', '--memory', '--mount', '--label', '--env-file', '--cpus', '--hostname', '--add-host', '--device', '--gpus', '--ipc', '--pid', '--restart', '--runtime', '--security-opt', '--shm-size', '--ulimit', '--volumes-from'];
      const rest = args.slice(1);
      const k = firstPositional(rest, 'evpwuhmlL', valueLong);
      const after = rest.slice(k + 1);
      return after.length ? { argv: after, remote: true } : null;
    }
    case 'busybox': return args.length ? { argv: args } : null;
    case 'coproc': {
      // coproc [NAME] command: try without NAME when NAME looks like one
      const rest = /^[A-Z_][A-Z0-9_]*$/.test(args[0] || '') && args.length > 1 ? args.slice(1) : args;
      return rest.length ? { argv: rest } : null;
    }
    case 'npx':
    case 'bunx':
    case 'pnpx':
      return runnerUnwrap(args, name, 'pc', ['--package', '--call', '--registry', '--cache', '--userconfig']);
    case 'npm':
      if (args[0] === 'exec' || args[0] === 'x') return runnerUnwrap(args.slice(1), 'npm exec', 'pcw', ['--package', '--call', '--workspace', '--prefix']);
      return null;
    case 'pnpm':
      if (args[0] === 'dlx') return runnerUnwrap(args.slice(1), 'pnpm dlx', 'pc', ['--package']);
      if (args[0] === 'exec') return args.length > 1 ? { argv: args.slice(1 + firstPositional(args.slice(1), 'C', ['--dir', '--filter'])) } : null;
      return null;
    case 'yarn':
      if (args[0] === 'dlx') return runnerUnwrap(args.slice(1), 'yarn dlx', 'p', ['--package']);
      if (args[0] === 'exec') return args.length > 1 ? { argv: args.slice(1) } : null;
      return null;
    case 'bun':
      if (args[0] === 'x') return runnerUnwrap(args.slice(1), 'bun x', '', []);
      if (args[0] === 'exec' && args[1] !== undefined) return { script: args.slice(1).join(' ') };
      return null;
    case 'cross-env': {
      const env = {};
      let i = 0;
      while (i < args.length) { const m = args[i].match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/); if (!m) break; env[m[1]] = m[2]; i++; }
      return args.length > i ? { argv: args.slice(i), env } : null;
    }
    case 'cross-env-shell': {
      const env = {};
      let i = 0;
      while (i < args.length) { const m = args[i].match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/); if (!m) break; env[m[1]] = m[2]; i++; }
      return { script: args.slice(i).join(' '), env };
    }
    case 'dotenv':
    case 'env-cmd': {
      const env = {};
      let i = 0;
      const files = [];
      while (i < args.length) {
        const a = args[i];
        if (a === '--') { i++; break; }
        if (!a.startsWith('-')) break;
        const [opt, val] = splitOpt(a);
        if (opt === '-e' || opt === '-f' || opt === '--file') { files.push(val ?? args[i + 1]); i += val === undefined ? 2 : 1; continue; }
        if (opt === '-v') { const kv = val ?? args[i + 1]; const m = String(kv).match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/); if (m) env[m[1]] = m[2]; i += val === undefined ? 2 : 1; continue; }
        if (opt === '-c' || opt === '-p' || opt === '-r' || opt === '--environments') { i += val === undefined && opt !== '-c' ? 2 : 1; continue; }
        i++;
      }
      if (!files.length && name === 'dotenv') files.push('.env');
      for (const f of files) {
        if (!f || hasUnknown(f)) continue;
        Object.assign(env, parseDotenvText(safeReadText(resolveFrom(rec.cwd, f), 64 * 1024)));
      }
      return args.length > i ? { argv: args.slice(i), env } : null;
    }
    case 'direnv':
      return args[0] === 'exec' && args.length > 2 ? { argv: args.slice(2), cwd: args[1] } : null;
    case 'devbox':
    case 'uv':
    case 'poetry':
    case 'pipenv':
      return args[0] === 'run' && args.length > 1 ? { argv: args.slice(1 + firstPositional(args.slice(1), '', [])) } : null;
    case 'mise':
    case 'rtx': {
      if (args[0] !== 'exec' && args[0] !== 'x') return null;
      const dd = args.indexOf('--');
      return dd !== -1 && args.length > dd + 1 ? { argv: args.slice(dd + 1) } : null;
    }
    case 'asdf':
      return args[0] === 'exec' && args.length > 1 ? { argv: args.slice(1) } : null;
    case 'nix-shell': {
      const ri = args.findIndex((a) => a === '--run' || a === '--command');
      return ri !== -1 && args[ri + 1] !== undefined ? { script: args[ri + 1] } : null;
    }
    default:
      return null;
  }
}

function unwrap(rec, ctx, st, meta) {
  for (let guard = 0; guard < 12; guard++) {
    if (!rec.argv.length) return null;
    const res = unwrapOnce(rec, ctx, st, meta);
    if (!res) return rec;
    rec.wrappers.push(cmdName(rec.argv[0]) + (res.runner && res.runner.includes(' ') ? res.runner.slice(res.runner.indexOf(' ')) : ''));
    if (res.env) rec.env = { ...rec.env, ...res.env };
    if (res.cwd && !hasUnknown(res.cwd)) rec.cwd = resolveFrom(rec.cwd, res.cwd, ctx.home);
    if (res.remote) rec.remote = true;
    if (res.unknownArgs) rec.extraArgsUnknown = true;
    if (res.runner) { rec.runner = res.runner; rec.runnerSpec = res.runnerSpec ?? null; rec.runnerPackages = res.runnerPackages || []; }
    if (res.script !== undefined) {
      // record the wrapper so guards can still see packages it fetches
      if (res.runner) { rec.argv = []; rec.name = ''; addRecord(st, rec); }
      const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd });
      runScript(String(res.script ?? ''), c, st, { ...child(meta, rec.wrappers[rec.wrappers.length - 1]), remote: meta.remote || !!res.remote });
      return null;
    }
    rec.argv = res.argv;
  }
  return rec;
}

// ---- following indirections ------------------------------------------------------

// The interpreter named by a script's #! line ('' when there is none).
function shebangOf(text) {
  const m = String(text).match(/^#!\s*(\S+)(?:\s+(.*))?/);
  if (!m) return '';
  let prog = cmdName(m[1]);
  if (prog === 'env' && m[2]) prog = cmdName(m[2].split(/\s+/).find((w) => !w.startsWith('-') && !w.includes('=')) || '');
  return prog;
}

// A script started by its path (./deploy.sh, scripts/tool.mjs).
function followDirectScript(rec, ctx, st, meta) {
  const p = rec.argv[0];
  const abs = resolveFrom(rec.cwd, p, ctx.home);
  const text = st.vfs.has(abs) ? st.vfs.get(abs) : safeReadText(abs, 256 * 1024);
  if (text === null) return false;
  const interp = shebangOf(text);
  rec.scriptFile = abs;
  rec.scriptArgs = rec.argv.slice(1);
  if (st.vfs.has(abs)) rec.scriptText = text;
  if (!interp || SHELLS.has(interp)) {
    runScript(text, processCtx(ctx, { env: rec.env, cwd: rec.cwd, positional: rec.argv.slice(1), arg0: p }), st, child(meta, p));
    return true;
  }
  if (INTERPRETERS[interp]) { rec.interpreterLang = INTERPRETERS[interp].lang; return true; }
  return false;
}

function followGit(rec, ctx, st, meta) {
  // `git -c alias.x='!cmd' x` and [alias] entries in the repo's .git/config run shell commands
  const args = rec.argv.slice(1);
  const aliases = new Map();
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === '-c' && args[i + 1]) {
      const m = args[i + 1].match(/^alias\.([^=]+)=([\s\S]*)$/i);
      if (m) aliases.set(m[1], m[2]);
      i += 2;
      continue;
    }
    if (a === '-C' || a === '--git-dir' || a === '--work-tree') { i += 2; continue; }
    if (a.startsWith('-')) { i++; continue; }
    break;
  }
  const sub = args[i];
  if (!sub) return;
  if (!aliases.has(sub)) {
    let dir = rec.cwd;
    for (let k = 0; k < 64 && dir; k++) {
      const cfg = safeReadText(path.join(dir, '.git', 'config'), 256 * 1024);
      if (cfg !== null) {
        let inAlias = false;
        for (const line of cfg.split(/\r?\n/)) {
          const sec = line.match(/^\s*\[([^\]]+)\]/);
          if (sec) { inAlias = sec[1].trim().toLowerCase() === 'alias'; continue; }
          const kv = inAlias && line.match(/^\s*([\w.-]+)\s*=\s*(.*)$/);
          if (kv) aliases.set(kv[1], kv[2].replace(/^"(.*)"$/, '$1'));
        }
        break;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  const value = aliases.get(sub);
  if (typeof value === 'string' && value.startsWith('!')) {
    runScript(`${value.slice(1)} ${args.slice(i + 1).map(shellQuote).join(' ')}`, processCtx(ctx, { env: rec.env, cwd: rec.cwd }), st, child(meta, `git ${sub} (alias)`));
  }
}

function followMake(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  let dir = rec.cwd;
  let file = null;
  const targets = [];
  const vars = new Map();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-C' || a === '--directory') { dir = resolveFrom(dir, args[++i] || '.', ctx.home); continue; }
    if (a.startsWith('-C') && a.length > 2) { dir = resolveFrom(dir, a.slice(2), ctx.home); continue; }
    if (a === '-f' || a === '--file' || a === '--makefile') { file = args[++i]; continue; }
    if (a.startsWith('-')) { if (/^-[jlo]$/.test(a)) i++; continue; }
    const m = a.match(/^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/);
    if (m) { vars.set(m[1], m[2]); continue; }
    targets.push(a);
  }
  const candidates = file ? [file] : ['GNUmakefile', 'makefile', 'Makefile'];
  let text = null;
  for (const f of candidates) { text = readMaybe(f, dir, st); if (text !== null) break; }
  if (text === null) return;
  const rules = new Map();
  let first = null;
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('\t')) { if (current) current.recipe.push(line.slice(1).replace(/^[@+-]+/, '')); continue; }
    const v = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*[:?+]?=\s*(.*)$/);
    if (v) { if (!vars.has(v[1])) vars.set(v[1], v[2]); current = null; continue; }
    const r = line.match(/^([^:#=\s][^:#=]*?)\s*::?\s*([^=]*)$/);
    if (r) {
      for (const t of r[1].split(/\s+/).filter(Boolean)) {
        const rule = { deps: r[2].split(/\s+/).filter(Boolean), recipe: [] };
        rules.set(t, rule);
        if (!first && !t.startsWith('.')) first = t;
        current = rule;
      }
      continue;
    }
    if (line.trim()) current = null;
  }
  const seen = new Set();
  const subst = (s) => s.replace(/\$\(([A-Za-z_][A-Za-z0-9_]*)\)|\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, a, b) => vars.get(a || b) ?? unknownMarker(a || b)).replace(/\$\$/g, '$');
  const run = (t, depth) => {
    if (seen.has(t) || depth > 8 || !rules.has(t)) return;
    seen.add(t);
    const rule = rules.get(t);
    for (const d of rule.deps) run(d, depth + 1);
    for (const line of rule.recipe) runScript(subst(line), processCtx(ctx, { env: rec.env, cwd: dir }), st, child(meta, `make ${t}`));
  };
  for (const t of targets.length ? targets : [first].filter(Boolean)) run(t, 0);
}

// Programs that run another command given as their arguments (or as one quoted string) and that
// the main unwrappers above do not know. The inner command is analysed too, so wrapping
// `solana transfer` in `setsid` or `tmux new-session` hides nothing.
const EXTRA_WRAPPERS = new Set(['setsid', 'caffeinate', 'nice', 'ionice', 'chrt', 'taskset', 'stdbuf', 'unbuffer', 'firejail', 'doas', 'strace', 'ltrace', 'flock', 'parallel', 'nvm', 'volta', 'fnm', 'tmux', 'screen', 'at', 'batch', 'dtruss', 'proxychains', 'proxychains4', 'torsocks']);
const INNER_START = new Set(['solana', 'spl-token', 'anchor', 'sugar', 'metaboss', 'mplx', 'solana-keygen', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'node', 'tsx', 'deno', 'python', 'python3', 'git', 'curl', 'wget', 'cat', 'cp', 'mv', 'rm', 'tar', 'zip', 'rsync', 'scp', 'make', 'just', 'env', 'xargs', 'sudo', 'sh', 'bash', 'zsh', 'dash']);

function followExtraWrapper(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd });
  const k = args.findIndex((a) => INNER_START.has(path.basename(a)));
  if (k >= 0) runScript(args.slice(k).map(shellQuote).join(' '), c, st, child(meta, `${rec.name} (wrapped)`));
  // tmux, screen, parallel and at often take the whole command as one quoted string.
  for (const a of args) if (/\s/.test(a) && [...INNER_START].some((w) => new RegExp(`(^|[\\s;&|(])${w}(\\s|$)`).test(a))) runScript(a, c, st, child(meta, `${rec.name} (command string)`));
  if ((rec.name === 'at' || rec.name === 'batch') && rec.stdinText) runScript(rec.stdinText, c, st, child(meta, `${rec.name} (stdin)`));
}

// Commands that never run their arguments as a command (so "grep solana notes.txt" is not
// treated as running solana). Anything else that names a chain tool, shell or interpreter in its
// arguments is followed as if it ran it: a wrapper the analyzer has no rule for.
const NON_RUNNERS = new Set(['echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'cat', 'bat', 'less', 'more', 'head', 'tail', 'ls', 'man', 'info', 'which', 'whereis', 'type', 'command', 'hash', 'help', 'whatis', 'apropos', 'file', 'stat', 'wc', 'sort', 'uniq', 'cut', 'tr', 'diff', 'cmp', 'comm', 'test', '[', '[[', 'true', 'false', 'basename', 'dirname', 'realpath', 'readlink', 'mkdir', 'touch', 'chmod', 'ls', 'tree', 'du', 'df', 'open', 'code', 'jq', 'yq', 'sed', 'tee', 'brew', 'apt', 'apt-get', 'pip', 'pip3', 'cargo', 'rustup', 'avm', 'pkill', 'kill', 'killall', 'pgrep', 'ps', 'lsof', 'history', 'alias', 'unalias', 'export', 'set', 'unset', 'read', 'cd', 'pushd', 'popd', 'claude', 'gh', 'docker', 'ssh', 'mv', 'cp', 'rm', 'ln', 'tar', 'zip', 'unzip', 'gzip', 'curl', 'wget', 'git', 'find', 'xargs', 'env', 'sudo', 'nohup', 'time', 'timeout', 'watch', 'script', 'exec']);
const RUN_TARGETS = new Set(['solana', 'solana-keygen', 'spl-token', 'anchor', 'sugar', 'metaboss', 'mplx', 'surfpool', 'solana-test-validator', ...SHELLS, 'node', 'tsx', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl', 'npx', 'npm', 'pnpm', 'yarn']);
function followUnknownRunner(rec, ctx, st, meta) {
  if (!rec.name || NON_RUNNERS.has(rec.name) || rec.name.startsWith('-')) return;
  const args = rec.argv.slice(1);
  const k = args.findIndex((a) => typeof a === 'string' && !a.startsWith('-') && RUN_TARGETS.has(cmdName(a)));
  if (k >= 0) runScript(args.slice(k).map(shellQuote).join(' '), processCtx(ctx, { env: rec.env, cwd: rec.cwd }), st, child(meta, `${rec.name} (runs its arguments)`));
}

// awk prints, except system("...") and "cmd" | getline / print | "cmd", which run commands.
const AWK_NAMES = new Set(['awk', 'gawk', 'mawk', 'nawk']);
function followAwk(rec, ctx, st, meta) {
  const prog = rec.argv.slice(1).filter((a) => typeof a === 'string' && !a.startsWith('-')).join('\n');
  const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd });
  const cmds = [];
  for (const m of prog.matchAll(/system\s*\(\s*"((?:[^"\\]|\\.)*)"/g)) cmds.push(m[1]);
  for (const m of prog.matchAll(/"((?:[^"\\]|\\.)*)"\s*\|\s*getline/g)) cmds.push(m[1]);
  for (const m of prog.matchAll(/print[^;|]*\|\s*"((?:[^"\\]|\\.)*)"/g)) cmds.push(m[1]);
  for (const cmd of cmds) runScript(cmd.replace(/\\(.)/g, '$1'), c, st, child(meta, `${rec.name} system()`));
  if (/system\s*\(\s*[^"\s)]|\|\s*getline/.test(prog) && !cmds.length) rec.unknownScript = true;
}

function follow(rec, ctx, st, meta) {
  const name = rec.name;
  if (AWK_NAMES.has(name)) followAwk(rec, ctx, st, meta);
  if (SHELLS.has(name)) return followShell(rec, ctx, st, meta);
  if (rec.argv[0] && rec.argv[0].includes('/') && !hasUnknown(rec.argv[0]) && !INTERPRETERS[name] && followDirectScript(rec, ctx, st, meta)) return null;
  if (name === 'eval') { runScript(rec.argv.slice(1).join(' '), ctx, st, child(meta, 'eval')); return null; }
  if (name === 'source' || name === '.') {
    const f = rec.argv[1];
    if (f && !hasUnknown(f)) {
      const text = readMaybe(f, rec.cwd, st);
      if (text !== null) {
        rec.scriptFile = f.startsWith(PROC) ? null : resolveFrom(rec.cwd, f, ctx.home);
        const saved = ctx.positional;
        if (rec.argv.length > 2) ctx.positional = rec.argv.slice(2);
        runScript(text, ctx, st, child(meta, `source ${f.startsWith(PROC) ? '<(...)' : f}`));
        ctx.positional = saved;
      } else rec.unknownScript = true;
    } else rec.unknownScript = true;
    return null;
  }
  if (EXTRA_WRAPPERS.has(name)) followExtraWrapper(rec, ctx, st, meta);
  if (name === 'git') followGit(rec, ctx, st, meta);
  if (name === 'make' || name === 'gmake') { followMake(rec, ctx, st, meta); return null; }
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) { followPackageManager(rec, ctx, st, meta); return null; }
  if (['npm-run-all', 'run-s', 'run-p'].includes(name)) { followRunAll(rec, ctx, st, meta); return null; }
  if (name === 'concurrently') {
    const k = firstPositional(rec.argv.slice(1), 'ncpPtl', ['--names', '--prefix-colors', '--prefix', '--timestamp-format', '--max-processes', '--success', '--restart-tries', '--restart-after', '--default-input-target']);
    for (const s of rec.argv.slice(1 + k)) runScript(s.replace(/^npm:([\w:-]+)$/, 'npm run $1'), processCtx(ctx, { env: rec.env, cwd: rec.cwd }), st, child(meta, 'concurrently'));
    return null;
  }
  if (name === 'anchor') followAnchor(rec, ctx, st, meta);
  if (name === 'find') { followFind(rec, ctx, st, meta); return null; }
  if (INTERPRETERS[name]) { attachInterpreter(rec, ctx, st, meta); return null; }
  if (name === 'osascript') {
    const code = [];
    rec.argv.forEach((a, i) => { if (rec.argv[i - 1] === '-e') code.push(a); });
    const text = code.join('\n');
    rec.inlineCode = { lang: 'applescript', code: text };
    for (const m of text.matchAll(/do shell script\s+"((?:[^"\\]|\\.)*)"/g)) runScript(m[1].replace(/\\(.)/g, '$1'), processCtx(ctx, { env: rec.env, cwd: rec.cwd }), st, child(meta, 'osascript'));
    return null;
  }
  if (!EXTRA_WRAPPERS.has(name) && !AWK_NAMES.has(name)) followUnknownRunner(rec, ctx, st, meta);
  return computeOutput(rec, st);
}

// Paths that mean "read the script from standard input".
const STDIN_PATHS = new Set(['/dev/stdin', '/dev/fd/0', '/proc/self/fd/0']);

function followShell(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  let i = 0;
  let hasC = false;
  let readStdin = false;
  while (i < args.length) {
    const a = args[i];
    if (a === '--' || a === '-') { i++; break; }
    if (/^[-+][A-Za-z]+$/.test(a)) {
      const letters = a.slice(1);
      if (letters.includes('c')) hasC = true;
      if (letters.includes('s')) readStdin = true;
      i += /[oO]$/.test(letters) ? 2 : 1;
      continue;
    }
    if (a.startsWith('--')) { i += a === '--rcfile' || a === '--init-file' ? 2 : 1; continue; }
    break;
  }
  const rest = args.slice(i);
  if (hasC) {
    // bash -c 'script' $0 $1 $2 ...
    const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd, positional: rest.slice(2), arg0: rest[1] ?? rec.name });
    if (rest.length) runScript(rest[0], c, st, child(meta, `${rec.name} -c`));
    else rec.unknownScript = true;
    return null;
  }
  if (rest.length && STDIN_PATHS.has(rest[0])) { readStdin = true; rest.shift(); }
  if (rest.length && !readStdin) {
    const f = rest[0];
    const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd, positional: rest.slice(1), arg0: f });
    const text = hasUnknown(f) ? null : readMaybe(f, rec.cwd, st);
    rec.scriptFile = f.startsWith(PROC) || hasUnknown(f) ? null : resolveFrom(rec.cwd, f, ctx.home);
    rec.scriptArgs = rest.slice(1);
    if (text !== null) runScript(text, c, st, child(meta, `${rec.name} ${f.startsWith(PROC) ? '<(...)' : f}`));
    else rec.unknownScript = true;
    return null;
  }
  const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd, positional: rest, arg0: rec.name });
  if (rec.stdinText !== null && rec.stdinText !== undefined) runScript(rec.stdinText, c, st, child(meta, `${rec.name} (stdin)`));
  else rec.unknownScript = true;
  return null;
}

const NPM_RUN = new Set(['run', 'run-script', 'rum', 'urn']);
const NPM_LIFECYCLE_SHORT = { test: 'test', t: 'test', tst: 'test', start: 'start', stop: 'stop', restart: 'restart' };
export const NPM_INSTALL = new Set(['install', 'i', 'in', 'ins', 'inst', 'insta', 'instal', 'isnt', 'isnta', 'isntal', 'isntall', 'add', 'install-test', 'it', 'install-clean-test', 'cit', 'ci', 'clean-install', 'update', 'up', 'upgrade', 'udpate']);
const PNPM_BUILTINS = new Set(['add', 'install', 'i', 'update', 'up', 'upgrade', 'remove', 'rm', 'uninstall', 'un', 'link', 'ln', 'unlink', 'import', 'rebuild', 'rb', 'prune', 'fetch', 'patch', 'patch-commit', 'patch-remove', 'audit', 'list', 'ls', 'll', 'la', 'outdated', 'why', 'publish', 'pack', 'store', 'init', 'create', 'dlx', 'exec', 'env', 'setup', 'config', 'c', 'get', 'set', 'root', 'bin', 'licenses', 'deploy', 'server', 'recursive', 'multi', 'm', 'help', 'doctor', 'cat-file', 'cat-index', 'find-hash', 'self-update', 'approve-builds', 'ignored-builds', 'install-test', 'it', 'dedupe', 'run', 'test', 't', 'start', 'stop', 'restart', 'version', 'login', 'logout', 'whoami', 'cache', 'sbom', 'search', 'view', 'info', 'show', 'owner', 'dist-tag', 'deprecate', 'unpublish', 'access', 'team', 'token', 'stars', 'star', 'unstar', 'ping', 'docs', 'home', 'bugs', 'repo', 'issues']);
const YARN_BUILTINS = new Set(['add', 'install', 'remove', 'upgrade', 'up', 'upgrade-interactive', 'why', 'info', 'init', 'create', 'dlx', 'exec', 'config', 'cache', 'set', 'plugin', 'workspace', 'workspaces', 'node', 'bin', 'link', 'unlink', 'pack', 'publish', 'npm', 'constraints', 'dedupe', 'explain', 'patch', 'patch-commit', 'rebuild', 'search', 'stage', 'version', 'help', 'run', 'global', 'login', 'logout', 'outdated', 'owner', 'policies', 'tag', 'team', 'licenses', 'list', 'import', 'generate-lock-entry', 'audit', 'autoclean', 'check', 'unplug']);
const BUN_BUILTINS = new Set(['install', 'i', 'add', 'a', 'remove', 'rm', 'update', 'link', 'unlink', 'pm', 'x', 'create', 'c', 'init', 'build', 'test', 'upgrade', 'repl', 'exec', 'outdated', 'publish', 'audit', 'patch', 'patch-commit', 'info', 'why', 'feedback', 'completions', 'help']);
const PM_DIR_OPTS = { npm: ['--prefix'], pnpm: ['-C', '--dir'], yarn: ['--cwd'], bun: ['--cwd'] };
const PM_VALUE_OPTS = {
  npm: ['-w', '--workspace', '--registry', '--cache', '--userconfig', '--loglevel', '--tag', '--omit', '--include', '--install-strategy', '--save-prefix', '--otp', '--script-shell'],
  pnpm: ['-F', '--filter', '--registry', '--reporter', '--loglevel', '--store-dir', '--workspace-concurrency'],
  yarn: ['--registry', '--cache-folder', '--modules-folder', '--mutex', '--network-timeout'],
  bun: ['--filter', '--registry', '--cache-dir'],
};

function findUp(dir, file) {
  let cur = dir;
  for (let i = 0; i < 64 && cur; i++) {
    if (isFile(path.join(cur, file))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
  return null;
}

function runPackageScripts(rec, ctx, st, meta, pm, pkgDir, names, extra, main = null) {
  const pkg = readJsonFile(path.join(pkgDir, 'package.json'), 1024 * 1024);
  const scripts = pkg && typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts : {};
  for (const nm of names) {
    const body = scripts[nm];
    if (typeof body !== 'string') continue;
    // extra arguments (npm run x -- --url m) go to the named script only
    const text = extra && extra.length && (main === null || nm === main) ? `${body} ${extra.map(shellQuote).join(' ')}` : body;
    runScript(text, processCtx(ctx, { env: { ...rec.env, npm_lifecycle_event: nm }, cwd: pkgDir }), st, child(meta, `${pm} run ${nm}`));
  }
  return scripts;
}

function followPackageManager(rec, ctx, st, meta) {
  const pm = rec.name;
  const args = rec.argv.slice(1);
  if (pm === 'bun' && args.some((a) => ['-e', '--eval', '-p', '--print'].includes(a))) { attachInterpreter(rec, ctx, st, meta, JS_INTERP); return; }
  let dir = rec.cwd;
  const pos = [];
  let afterDD = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { afterDD = args.slice(i + 1); break; }
    if (a.startsWith('-') && a.length > 1) {
      const [opt, val] = splitOpt(a);
      if (PM_DIR_OPTS[pm].includes(opt)) {
        const v = val ?? args[++i];
        if (v && !hasUnknown(v)) dir = resolveFrom(rec.cwd, v, ctx.home);
        continue;
      }
      if (val === undefined && PM_VALUE_OPTS[pm].includes(opt)) i++;
      continue;
    }
    pos.push(a);
  }
  rec.pmArgs = { dir, pos, afterDD };
  const subName = pos[0];
  let scriptName = null;
  let extra = [];
  let lifecycle = false;
  if (pm === 'npm') {
    if (NPM_RUN.has(subName)) { scriptName = pos[1] ?? null; extra = [...pos.slice(2), ...afterDD]; }
    else if (NPM_LIFECYCLE_SHORT[subName]) { scriptName = NPM_LIFECYCLE_SHORT[subName]; extra = [...pos.slice(1), ...afterDD]; }
    else if (NPM_INSTALL.has(subName) && pos.length === 1) lifecycle = true;
  } else if (pm === 'pnpm') {
    if (subName === 'run' || subName === 'run-script') { scriptName = pos[1] ?? null; extra = [...pos.slice(2), ...afterDD]; }
    else if (NPM_LIFECYCLE_SHORT[subName]) { scriptName = NPM_LIFECYCLE_SHORT[subName]; extra = [...pos.slice(1), ...afterDD]; }
    else if ((subName === 'install' || subName === 'i') && pos.length === 1) lifecycle = true;
    else if (subName && !PNPM_BUILTINS.has(subName)) { scriptName = subName; extra = [...pos.slice(1), ...afterDD]; }
  } else if (pm === 'yarn') {
    if (subName === undefined || (subName === 'install' && pos.length === 1)) lifecycle = true;
    else if (subName === 'run') { scriptName = pos[1] ?? null; extra = [...pos.slice(2), ...afterDD]; }
    else if (!YARN_BUILTINS.has(subName)) { scriptName = subName; extra = [...pos.slice(1), ...afterDD]; }
  } else if (pm === 'bun') {
    const target = subName === 'run' ? pos[1] : subName;
    const looksFile = target && (/\.(m|c)?[jt]sx?$/.test(target) || target.includes('/'));
    if (looksFile && (subName === 'run' || !BUN_BUILTINS.has(subName))) {
      rec.inlineCode = null;
      rec.scriptFile = resolveFrom(rec.cwd, target, ctx.home);
      rec.scriptArgs = pos.slice(subName === 'run' ? 2 : 1);
      rec.interpreterLang = 'js';
      return;
    }
    if (subName === 'run') { scriptName = pos[1] ?? null; extra = [...pos.slice(2), ...afterDD]; }
    else if ((subName === 'install' || subName === 'i') && pos.length === 1) lifecycle = true;
    else if (subName && !BUN_BUILTINS.has(subName)) { scriptName = subName; extra = [...pos.slice(1), ...afterDD]; }
  }
  const pkgDir = findUp(dir, 'package.json');
  if (!pkgDir) return;
  if (lifecycle) {
    rec.packageScript = '(install lifecycle)';
    runPackageScripts(rec, ctx, st, meta, pm, pkgDir, ['preinstall', 'install', 'postinstall', 'prepare'], []);
    return;
  }
  if (!scriptName || hasUnknown(scriptName)) { if (scriptName) rec.unknownScript = true; return; }
  rec.packageScript = scriptName;
  rec.packageDir = pkgDir;
  runPackageScripts(rec, ctx, st, meta, pm, pkgDir, [`pre${scriptName}`, scriptName, `post${scriptName}`], extra, scriptName);
}

function followRunAll(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  const names = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') break;
    if (a.startsWith('-')) { if (['--npm-path', '--max-parallel'].includes(a)) i++; continue; }
    names.push(a);
  }
  const pkgDir = findUp(rec.cwd, 'package.json');
  if (!pkgDir) return;
  const pkg = readJsonFile(path.join(pkgDir, 'package.json'), 1024 * 1024);
  const scripts = pkg && pkg.scripts ? pkg.scripts : {};
  const all = Object.keys(scripts);
  const picked = [];
  for (const n of names) {
    const pattern = n.split(' ')[0];
    const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^:]*')}$`);
    for (const s of all) if (re.test(s) && !picked.includes(s)) picked.push(s);
  }
  for (const s of picked.slice(0, 50)) runPackageScripts(rec, ctx, st, meta, rec.name, pkgDir, [s], []);
}

function followAnchor(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  const sub0 = args.find((a) => !a.startsWith('-'));
  if (sub0 !== 'run' && sub0 !== 'test') return;
  const conf = findAnchorConfig(rec.cwd);
  if (!conf) return;
  let name = 'test';
  let extra = [];
  if (sub0 === 'run') {
    const k = args.indexOf('run');
    name = args.slice(k + 1).find((a) => !a.startsWith('-'));
    const dd = args.indexOf('--');
    extra = dd === -1 ? [] : args.slice(dd + 1);
  }
  const scripts = conf.toml.scripts || {};
  const body = name ? scripts[name] : undefined;
  if (typeof body !== 'string') { if (sub0 === 'run') rec.unknownScript = true; return; }
  const flagCluster = flagValue(args, ['--provider.cluster']);
  const url = anchorProviderUrl(flagCluster ?? conf.toml.provider?.cluster);
  const env = { ...rec.env };
  if (url) env.ANCHOR_PROVIDER_URL = url;
  const wallet = flagValue(args, ['--provider.wallet']) ?? conf.toml.provider?.wallet;
  if (wallet) env.ANCHOR_WALLET = String(wallet);
  const text = extra.length ? `${body} ${extra.map(shellQuote).join(' ')}` : body;
  runScript(text, processCtx(ctx, { env, cwd: conf.dir }), st, child(meta, `anchor run ${name}`));
}

function flagValue(args, names) {
  let found;
  for (let i = 0; i < args.length; i++) {
    const [opt, val] = splitOpt(args[i]);
    if (names.includes(opt)) found = val ?? args[i + 1];
  }
  return found;
}

function followFind(rec, ctx, st, meta) {
  const args = rec.argv.slice(1);
  const roots = [];
  let i = 0;
  while (i < args.length && !/^[-(!]/.test(args[i])) roots.push(args[i++]);
  if (!roots.length) roots.push('.');
  rec.findRoots = roots.map((r) => (hasUnknown(r) ? null : resolveFrom(rec.cwd, r, ctx.home)));
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '-delete') rec.findDelete = true;
    if (['-exec', '-execdir', '-ok', '-okdir'].includes(a)) {
      const inner = [];
      let j = i + 1;
      for (; j < args.length && args[j] !== ';' && args[j] !== '+'; j++) inner.push(args[j]);
      i = j;
      const placeholder = path.join(rec.findRoots[0] || rec.cwd, unknownMarker('find'));
      const argv = inner.map((x) => x.split('{}').join(placeholder));
      if (argv.length) processArgv(argv, processCtx(ctx, { env: rec.env, cwd: rec.cwd }), st, child(meta, `find ${a}`), { pipe: null, redirects: [], assigns: {}, stdin: undefined });
    }
  }
}

// ---- interpreters with inline code or a script file ---------------------------------

const JS_INTERP = { lang: 'js', code: ['-e', '--eval', '-p', '--print'], cluster: /^-[pe]{2}$/, values: ['-r', '--require', '--import', '--loader', '--experimental-loader', '-C', '--conditions', '--input-type', '--env-file', '--env-file-if-exists', '--inspect-port', '--title', '--tsconfig'] };
const INTERPRETERS = {
  node: JS_INTERP, nodejs: JS_INTERP, tsx: JS_INTERP, 'ts-node': JS_INTERP, 'ts-node-esm': JS_INTERP, esno: JS_INTERP, 'vite-node': JS_INTERP, jiti: JS_INTERP, 'babel-node': JS_INTERP,
  deno: { lang: 'js', deno: true },
  python: { lang: 'py', code: ['-c'], values: ['-W', '-X'], module: '-m' },
  python3: { lang: 'py', code: ['-c'], values: ['-W', '-X'], module: '-m' },
  python2: { lang: 'py', code: ['-c'], values: ['-W', '-X'], module: '-m' },
  py: { lang: 'py', code: ['-c'], values: ['-W', '-X'], module: '-m' },
  ruby: { lang: 'rb', code: ['-e'], values: ['-I', '-r'] },
  perl: { lang: 'pl', code: ['-e', '-E'], values: ['-I', '-M', '-m'] },
  php: { lang: 'php', code: ['-r'], values: ['-c', '-d'] },
  lua: { lang: 'lua', code: ['-e'], values: ['-l'] },
  rscript: { lang: 'r', code: ['-e'], values: [] },
  pwsh: { lang: 'ps', code: ['-c', '-command'], file: ['-f', '-file'], values: [], shellish: true },
  powershell: { lang: 'ps', code: ['-c', '-command'], file: ['-f', '-file'], values: [], shellish: true },
};

function attachInterpreter(rec, ctx, st, meta, specOverride = null) {
  const spec = specOverride || INTERPRETERS[rec.name];
  const args = rec.argv.slice(1);
  const code = [];
  let file = null;
  let fileIndex = -1;
  rec.interpreterLang = spec.lang;
  if (spec.deno) {
    const s = args.find((a) => !a.startsWith('-'));
    if (s === 'eval') { const k = args.indexOf('eval'); const c = args.slice(k + 1).find((a) => !a.startsWith('-')); if (c !== undefined) code.push(c); }
    else if (s === 'run') { const k = args.indexOf('run'); const rest = args.slice(k + 1); const f = rest.find((a) => !a.startsWith('-')); if (f) { file = f; fileIndex = k + 1 + rest.indexOf(f); } }
  } else {
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const low = a.toLowerCase();
      if (spec.code && (spec.code.includes(a) || (spec.shellish && spec.code.includes(low)) || (spec.cluster && spec.cluster.test(a)))) { if (args[i + 1] !== undefined) code.push(args[i + 1]); i++; continue; }
      if (spec.code && spec.code.some((c) => c.startsWith('--') && a.startsWith(`${c}=`))) { code.push(a.slice(a.indexOf('=') + 1)); continue; }
      if (spec.file && spec.file.includes(low)) { file = args[i + 1] ?? null; fileIndex = i + 1; i++; continue; }
      if (spec.module && a === spec.module) { rec.module = args[i + 1] ?? null; break; }
      if (a === '-' || STDIN_PATHS.has(a)) { file = '-'; break; }
      if (a.startsWith('-')) {
        const [opt, val] = splitOpt(a);
        if (PRELOAD_OPTS.has(opt) && spec.lang === 'js') {
          const v = val !== undefined ? val : args[i + 1];
          if (typeof v === 'string' && v && !hasUnknown(v) && /^[./~]|\.[cm]?[jt]s$/.test(v)) (rec.preloadFiles = rec.preloadFiles || []).push(resolveFrom(rec.cwd, v, ctx.home));
        }
        if (val === undefined && spec.values && spec.values.includes(opt)) i++;
        continue;
      }
      if (!code.length) { file = a; fileIndex = i; }
      break;
    }
  }
  if (code.length) rec.inlineCode = { lang: spec.lang, code: code.join('\n') };
  else if ((file === null || file === '-') && !rec.module && rec.stdinText !== null && rec.stdinText !== undefined) rec.inlineCode = { lang: spec.lang, code: rec.stdinText };
  else if (file && file !== '-') {
    if (file.startsWith(PROC)) {
      const text = readMaybe(file, rec.cwd, st);
      if (text !== null) rec.inlineCode = { lang: spec.lang, code: text };
    } else if (!hasUnknown(file)) {
      rec.scriptFile = resolveFrom(rec.cwd, file, ctx.home);
      rec.scriptArgs = args.slice(fileIndex + 1);
      if (st.vfs.has(rec.scriptFile)) rec.scriptText = st.vfs.get(rec.scriptFile);
    } else rec.unknownScript = true;
  }
  if (rec.inlineCode) {
    const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd });
    if (spec.shellish) runScript(rec.inlineCode.code, c, st, child(meta, `${rec.name} -c`));
    for (const cmd of shellCommandsInCode(rec.inlineCode.code, spec.lang)) runScript(cmd, c, st, child(meta, `${rec.name} code`));
  }
  // A script file (or a preloaded one) that Claude may have just written: the shell commands it
  // starts are checked like inline code. The game's own scripts/ and the package's scripts are
  // trusted, as key-guard trusts them, so `npm run chain` and friends are not second-guessed.
  const files = [...(rec.scriptFile ? [rec.scriptFile] : []), ...(rec.preloadFiles || [])];
  for (const f of files) {
    if (trustedScriptFile(f)) continue;
    const text = st.vfs.has(f) ? st.vfs.get(f) : safeReadText(f, 512 * 1024);
    if (!text) continue;
    if (f !== rec.scriptFile) rec.preloadText = (rec.preloadText || '') + text;
    const c = processCtx(ctx, { env: rec.env, cwd: rec.cwd });
    for (const cmd of shellCommandsInCode(text, spec.lang)) runScript(cmd, c, st, child(meta, `${rec.name} ${path.basename(f)}`));
  }
}

const PRELOAD_OPTS = new Set(['-r', '--require', '--import', '--loader', '--experimental-loader']);
const PACKAGE_SKILLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export function trustedScriptFile(file) {
  if (!file) return false;
  const root = findGameRoot(file);
  if (root) return isInside(file, path.join(root, 'scripts'));
  const rel = path.relative(PACKAGE_SKILLS, file).split(path.sep);
  return rel.length >= 3 && rel[0] !== '..' && rel[1] === 'scripts';
}

// Shell commands a program would start: exec/spawn/system/subprocess calls
// with literal strings or arrays of literals. Non-literal parts become UNKNOWN.
const EXEC_CALL = /(?:\bexec(?:Sync|File|FileSync)?|\bspawn(?:Sync)?|\bexeca(?:Sync|Command|CommandSync)?|\bsystem|\bpopen|\bcheck_(?:output|call)|\bsubprocess\.(?:run|call|Popen|check_output|check_call)|\bos\.(?:system|popen|exec[lv]p?e?)|\bBun\.spawn(?:Sync)?|\bDeno\.Command|\bCommand::new|\bshell\.exec|\bqx)\s*\(/g;

function readLiteral(code, i) {
  const q = code[i];
  if (q !== '"' && q !== "'" && q !== '`') return null;
  let out = '';
  let j = i + 1;
  while (j < code.length && code[j] !== q) {
    if (code[j] === '\\' && j + 1 < code.length) {
      const e = code[j + 1];
      out += e === 'n' ? '\n' : e === 't' ? '\t' : e;
      j += 2;
      continue;
    }
    if (q === '`' && code[j] === '$' && code[j + 1] === '{') {
      const end = code.indexOf('}', j);
      out += unknownMarker('${}');
      j = end === -1 ? code.length : end + 1;
      continue;
    }
    out += code[j++];
  }
  return { text: out, end: j + 1 };
}

function readArgExpr(code, i) {
  // a literal, an array of literals, or something else (UNKNOWN)
  while (/\s/.test(code[i] || '')) i++;
  const lit0 = readLiteral(code, i);
  if (lit0) return { parts: [lit0.text], end: lit0.end };
  if (code[i] === '[') {
    const parts = [];
    let j = i + 1;
    for (let guard = 0; guard < 200 && j < code.length; guard++) {
      while (/[\s,]/.test(code[j] || '')) j++;
      if (code[j] === ']') return { parts, end: j + 1 };
      const l = readLiteral(code, j);
      if (l) { parts.push(shellQuote(l.text)); j = l.end; continue; }
      let k = j;
      while (k < code.length && !/[,\]]/.test(code[k])) k++;
      parts.push(unknownMarker('arg'));
      j = k;
    }
    return { parts, end: j };
  }
  return null;
}

export function shellCommandsInCode(code, lang = 'js') {
  const out = [];
  const src = String(code || '');
  // Ruby, Perl and PHP run `backticks`, %x(...) and qx(...) through the shell
  if (lang === 'rb' || lang === 'pl' || lang === 'php') {
    for (const m of src.matchAll(/`((?:[^`\\]|\\.)*)`|%x\(([^)]*)\)|qx\{([^}]*)\}|qx\(([^)]*)\)/g)) out.push((m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/#\{[^}]*\}/g, unknownMarker('#{}')));
  }
  for (const m of src.matchAll(EXEC_CALL)) {
    const first = readArgExpr(src, m.index + m[0].length);
    if (!first) continue;
    let cmd = first.parts.join(' ');
    // execFile('solana', ['transfer', ...]) / spawn('solana', [...])
    let j = first.end;
    while (/\s/.test(src[j] || '')) j++;
    if (src[j] === ',' && first.parts.length === 1) {
      let k = j + 1;
      while (/\s/.test(src[k] || '')) k++;
      if (src[k] === '[') {
        const second = readArgExpr(src, k);
        if (second) cmd = `${shellQuote(first.parts[0])} ${second.parts.join(' ')}`;
      }
    }
    if (cmd.trim()) out.push(cmd);
    if (out.length > 50) break;
  }
  // zx / Bun shell: $`solana transfer ...`
  for (const m of src.matchAll(/\$`((?:[^`\\]|\\.)*)`/g)) out.push(m[1].replace(/\$\{[^}]*\}/g, unknownMarker('${}')));
  return out;
}

// ---- output of data commands (echo, printf, base64 ...) -------------------------------

function interpretEscapes(s, { printfOctal = false } = {}) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\' || i + 1 >= s.length) { out += c; continue; }
    const e = s[++i];
    const simple = { a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\' };
    if (e in simple) { out += simple[e]; continue; }
    if (e === 'c') return { text: out, stop: true };
    if (e === '0' || (printfOctal && /[1-7]/.test(e))) {
      let digits = e === '0' && !printfOctal ? '' : e;
      while (digits.length < 3 && /[0-7]/.test(s[i + 1] || '')) digits += s[++i];
      out += String.fromCharCode(parseInt(digits || '0', 8) & 0xff);
      continue;
    }
    if (e === 'x') {
      let hex = '';
      while (hex.length < 2 && /[0-9a-fA-F]/.test(s[i + 1] || '')) hex += s[++i];
      out += hex ? String.fromCharCode(parseInt(hex, 16)) : '\\x';
      continue;
    }
    if (e === 'u' || e === 'U') {
      let hex = '';
      const max = e === 'u' ? 4 : 8;
      while (hex.length < max && /[0-9a-fA-F]/.test(s[i + 1] || '')) hex += s[++i];
      try { out += hex ? String.fromCodePoint(parseInt(hex, 16)) : `\\${e}`; } catch { /* ignore */ }
      continue;
    }
    out += `\\${e}`;
  }
  return { text: out, stop: false };
}

function echoOut(args) {
  let i = 0;
  let newline = true;
  let escapes = false;
  while (i < args.length && /^-[neE]+$/.test(args[i])) {
    if (args[i].includes('n')) newline = false;
    if (args[i].includes('e')) escapes = true;
    if (args[i].includes('E')) escapes = false;
    i++;
  }
  let text = args.slice(i).join(' ');
  if (escapes) { const r = interpretEscapes(text); text = r.text; if (r.stop) return text; }
  return newline ? `${text}\n` : text;
}

function printfOut(args) {
  if (!args.length) return null;
  const fmt = args[0];
  const rest = args.slice(1);
  let out = '';
  let argi = 0;
  for (let pass = 0; pass < 64; pass++) {
    let consumed = false;
    let i = 0;
    while (i < fmt.length) {
      const c = fmt[i];
      if (c === '\\') {
        const m = fmt.slice(i).match(/^(\\[0-7]{1,3}|\\x[0-9a-fA-F]{1,2}|\\u[0-9a-fA-F]{1,4}|\\[\s\S])/);
        const seq = m ? m[0] : '\\';
        out += interpretEscapes(seq, { printfOctal: true }).text;
        i += seq.length;
        continue;
      }
      if (c !== '%') { out += c; i++; continue; }
      const m = fmt.slice(i).match(/^%([-+ #0]*)(\d*|\*)(?:\.(\d*|\*))?([a-zA-Z%])/);
      if (!m) { out += c; i++; continue; }
      i += m[0].length;
      const conv = m[4];
      if (conv === '%') { out += '%'; continue; }
      const arg = argi < rest.length ? rest[argi++] : '';
      consumed = consumed || argi <= rest.length;
      const prec = m[3] !== undefined && m[3] !== '*' && m[3] !== '' ? Number(m[3]) : undefined;
      if (conv === 's' || conv === 'q') out += prec !== undefined ? arg.slice(0, prec) : arg;
      else if (conv === 'b') { const r = interpretEscapes(arg); out += prec !== undefined ? r.text.slice(0, prec) : r.text; }
      else if (conv === 'c') out += arg.charAt(0);
      else if ('diu'.includes(conv)) out += String(Number.parseInt(arg || '0', 10) || 0);
      else if (conv === 'x') out += (Number.parseInt(arg || '0', 10) || 0).toString(16);
      else if (conv === 'X') out += (Number.parseInt(arg || '0', 10) || 0).toString(16).toUpperCase();
      else if (conv === 'o') out += (Number.parseInt(arg || '0', 10) || 0).toString(8);
      else out += arg;
    }
    if (!consumed || argi >= rest.length) break;
  }
  return out;
}

function inputText(rec, fileArg, st) {
  if (fileArg && fileArg !== '-') {
    if (hasUnknown(fileArg)) return null;
    return readMaybe(fileArg, rec.cwd, st);
  }
  return rec.stdinText ?? null;
}

function base64Out(rec, st) {
  const args = rec.argv.slice(1);
  const decode = args.some((a) => a === '-d' || a === '--decode' || a === '-D' || /^-[a-zA-Z]*d[a-zA-Z]*$/.test(a));
  let file = null;
  for (let i = 0; i < args.length; i++) {
    const [opt, val] = splitOpt(args[i]);
    if (opt === '-i' || opt === '--input') { file = val ?? args[i + 1]; i++; continue; }
    if (!args[i].startsWith('-')) file = args[i];
  }
  const text = inputText(rec, file, st);
  if (text === null) return null;
  if (!decode) return `${Buffer.from(text, 'utf8').toString('base64')}\n`;
  const clean = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean)) return null;
  return Buffer.from(clean.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function opensslOut(rec, st) {
  const args = rec.argv.slice(1);
  const isB64 = args[0] === 'base64' || (args[0] === 'enc' && args.some((a) => a === '-base64' || a === '-a' || a === '-A'));
  if (!isB64 || !args.includes('-d')) return null;
  const inI = args.indexOf('-in');
  const text = inputText(rec, inI === -1 ? null : args[inI + 1], st);
  if (text === null) return null;
  const clean = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  return Buffer.from(clean, 'base64').toString('utf8');
}

function xxdOut(rec, st) {
  const args = rec.argv.slice(1);
  const reverse = args.some((a) => /^-[a-z]*r/.test(a) || a === '-revert');
  const plain = args.some((a) => /^-[a-z]*p/.test(a) || a === '-ps' || a === '-plain' || a === '-postscript');
  if (!reverse || !plain) return null;
  const file = args.find((a) => !a.startsWith('-'));
  const text = inputText(rec, file, st);
  if (text === null) return null;
  const hex = text.replace(/[^0-9a-fA-F]/g, '');
  return Buffer.from(hex.length % 2 ? hex.slice(0, -1) : hex, 'hex').toString('utf8');
}

function expandTrSet(set) {
  const classes = { '[:upper:]': 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '[:lower:]': 'abcdefghijklmnopqrstuvwxyz', '[:digit:]': '0123456789', '[:space:]': ' \t\n\r\f\v' };
  let s = set;
  for (const [k, v] of Object.entries(classes)) s = s.split(k).join(v);
  if (s.includes('[:')) return null;
  s = interpretEscapes(s, { printfOctal: true }).text;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i + 1] === '-' && i + 2 < s.length) {
      const a = s.charCodeAt(i);
      const b = s.charCodeAt(i + 2);
      if (b >= a && b - a < 512) { for (let c = a; c <= b; c++) out += String.fromCharCode(c); i += 2; continue; }
    }
    out += s[i];
  }
  return out;
}

function trOut(rec) {
  const args = rec.argv.slice(1);
  if (rec.stdinText === null || rec.stdinText === undefined) return null;
  const flags = args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join('');
  const sets = args.filter((a) => !/^-[a-zA-Z]+$/.test(a));
  if (flags.includes('c') || flags.includes('C')) return null;
  const s1 = expandTrSet(sets[0] ?? '');
  if (s1 === null) return null;
  if (flags.includes('d')) return [...rec.stdinText].filter((ch) => !s1.includes(ch)).join('');
  const s2 = expandTrSet(sets[1] ?? '');
  if (s2 === null || !s2.length) return null;
  let out = '';
  for (const ch of rec.stdinText) {
    const k = s1.indexOf(ch);
    out += k === -1 ? ch : s2[Math.min(k, s2.length - 1)];
  }
  return out;
}

function catOut(rec, st) {
  const args = rec.argv.slice(1);
  if (args.some((a) => a.startsWith('-') && a !== '-')) return null;
  if (!args.length || (args.length === 1 && args[0] === '-')) return rec.stdinText ?? null;
  let out = '';
  for (const a of args) {
    const t = a === '-' ? rec.stdinText : (hasUnknown(a) ? null : readMaybe(a, rec.cwd, st));
    if (t === null || t === undefined) return null;
    out += t;
  }
  return out;
}

function computeOutput(rec, st) {
  let out = null;
  switch (rec.name) {
    case 'echo': out = echoOut(rec.argv.slice(1)); break;
    case 'printf': out = printfOut(rec.argv.slice(1)); break;
    case 'cat': out = catOut(rec, st); break;
    case 'base64':
    case 'gbase64': out = base64Out(rec, st); break;
    case 'openssl': out = opensslOut(rec, st); break;
    case 'xxd': out = xxdOut(rec, st); break;
    case 'rev': out = rec.stdinText === null || rec.stdinText === undefined ? null : rec.stdinText.split('\n').map((l) => [...l].reverse().join('')).join('\n'); break;
    case 'tr': out = trOut(rec); break;
    case 'tee': out = rec.stdinText ?? null; break;
    case 'true':
    case ':': out = ''; break;
    default: out = null;
  }
  rec.output = out;
  for (const r of rec.redirects) if (isOutputRedirect(r) && out !== null) r.content = out;
  rememberWrites(rec, st, out);
  if (rec.name === 'tee' && rec.stdinText !== null && rec.stdinText !== undefined) {
    for (const f of rec.argv.slice(1).filter((a) => !a.startsWith('-') && !hasUnknown(a))) {
      const abs = resolveFrom(rec.cwd, f);
      st.vfs.set(abs, (rec.argv.includes('-a') ? (st.vfs.get(abs) ?? '') : '') + rec.stdinText);
    }
  }
  const away = rec.redirects.some((r) => isOutputRedirect(r) && (r.fd === null || r.fd === 1));
  return away ? null : out;
}

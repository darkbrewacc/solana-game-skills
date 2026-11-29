// Which files a command would write, delete or move, worked out from its
// arguments and redirects. Used by guard-integrity, test-tamper-guard and
// rpc-key-guard. Paths it cannot work out become wildcards, so a match is
// reported whenever the command *could* touch a protected file.
import path from 'node:path';
import { resolveFrom, isDir, realish, isInside } from './fsutil.mjs';
import { positionals, flagValues } from './chain.mjs';

const UNKNOWN = '\u0001';
const WILD = '\u0003'; // stands in for text the analyzer could not work out
const SPECIAL = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/tty', '/dev/zero', '/dev/random', '/dev/urandom', '-']);

function mk(kind, rec, raw, home, extra = {}) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw);
  if (SPECIAL.has(s) || s.startsWith('/dev/fd/') || s.startsWith('\u0002')) return null;
  const unknown = s.includes(UNKNOWN);
  const cleaned = s.replace(/\u0001[^\u0001]*\u0001/g, WILD).replace(/\u0001/g, WILD);
  const abs = resolveFrom(rec.cwd, cleaned, home);
  return { kind, raw: s, path: abs, unknown, glob: /[*?[]/.test(cleaned) || cleaned.includes(WILD), recursive: false, partial: false, ...extra };
}

function intoDest(rec, src, dest, home, base = {}) {
  const destAbs = resolveFrom(rec.cwd, String(dest).replace(/\u0001[^\u0001]*\u0001/g, WILD), home);
  const srcBase = path.basename(String(src).replace(/\/+$/, ''));
  const contents = /\/$/.test(String(src)) || srcBase === '.' || srcBase === '';
  if (contents) return [mk('write', rec, dest, home, { ...base, recursive: true, partial: true })];
  const isDest = String(dest).endsWith('/') || isDir(destAbs) || base.multi;
  if (isDest) return [mk('write', rec, path.join(String(dest), srcBase), home, { ...base, recursive: true })];
  return [mk('write', rec, dest, home, { ...base, recursive: true })];
}

export function patchTargets(text) {
  const out = new Set();
  for (const line of String(text || '').split(/\r?\n/)) {
    let m = line.match(/^diff --git a\/(\S+) b\/(\S+)/);
    if (m) { out.add(m[1]); out.add(m[2]); continue; }
    m = line.match(/^(?:\+\+\+|---) (\S+)/);
    if (m && m[1] !== '/dev/null') out.add(m[1].replace(/^[ab]\//, ''));
    m = line.match(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/);
    if (m) out.add(m[1].trim());
  }
  return [...out];
}

function gitEffects(rec, home, add) {
  const args = rec.argv.slice(1);
  let i = 0;
  let cwd = rec.cwd;
  while (i < args.length) {
    const a = args[i];
    if (a === '-C') { cwd = resolveFrom(cwd, args[i + 1] ?? '.', home); i += 2; continue; }
    if (a === '-c' || a === '--git-dir' || a === '--work-tree' || a === '--namespace' || a === '--config-env') { i += 2; continue; }
    if (a.startsWith('-')) { i++; continue; }
    break;
  }
  const sub = args[i];
  const rest = ['git', ...args.slice(i + 1)];
  const r2 = { ...rec, cwd };
  switch (sub) {
    case 'rm':
      for (const p of positionals(rest, [])) add(mk('delete', r2, p, home, { recursive: rest.includes('-r') }));
      break;
    case 'mv': {
      const ps = positionals(rest, []);
      const dest = ps[ps.length - 1];
      for (const s of ps.slice(0, -1)) { add(mk('delete', r2, s, home, { recursive: true })); for (const e of intoDest(r2, s, dest, home, { multi: ps.length > 2 })) add(e); }
      break;
    }
    case 'checkout':
    case 'restore': {
      let paths = [];
      let rev = null;
      if (sub === 'restore') {
        paths = positionals(rest, ['-s', '--source']);
        rev = flagValues(rest, ['--source'], ['-s'])[0] || null;
      } else {
        const dd = rest.indexOf('--');
        if (dd !== -1) { paths = rest.slice(dd + 1); rev = positionals(rest.slice(0, dd), ['-b', '-B', '--orphan'])[0] || null; }
      }
      for (const p of paths) add(mk('write', r2, p, home, { rev }));
      break;
    }
    case 'apply':
    case 'am': {
      const files = positionals(rest, ['-p', '--directory', '--exclude', '--include']);
      const texts = files.length ? files.map((f) => ({ f })) : [{ text: rec.stdinText }];
      for (const t of texts) {
        if (t.text !== undefined) { for (const p of patchTargets(t.text)) add(mk('write', r2, p, home)); }
        else add({ kind: 'patch-file', raw: t.f, path: resolveFrom(cwd, t.f, home) });
      }
      break;
    }
    case 'update-index':
      if (rest.some((a) => /^--(assume-unchanged|skip-worktree|chmod|add|remove|force-remove|cacheinfo|index-info)/.test(a))) for (const p of positionals(rest, ['--chmod', '--cacheinfo'])) add(mk('write', r2, p, home));
      break;
    case 'config': {
      const ps = positionals(rest, ['-f', '--file', '--blob', '--type', '--default', '--comment']);
      const unset = rest.some((a) => a === '--unset' || a === '--unset-all' || a === '--remove-section' || a === '--rename-section');
      const key = (ps[0] || '').toLowerCase();
      if (key) add({ kind: 'git-config', key, value: ps[1] ?? null, unset, raw: key, path: null });
      break;
    }
    default:
  }
}

// Every file effect of one analysed command record.
export function effectsOf(rec, home) {
  if (!rec || rec.remote) return [];
  const out = [];
  const add = (e) => { if (e) out.push(e); };
  for (const r of rec.redirects || []) {
    if (['>', '>>', '>|', '&>', '&>>'].includes(r.op) || (r.op === '>&' && r.target && !/^(\d+|-)$/.test(r.target))) add(mk('write', rec, r.target, home, { content: r.content ?? null, append: r.op.includes('>>') }));
    else if (r.op === '<>') add(mk('write', rec, r.target, home));
    else if (r.op === '<') add(mk('read', rec, r.target, home));
  }
  const argv = rec.argv || [];
  if (!argv.length) return out;
  const unknownTargets = (kind, extra = {}) => { if (rec.extraArgsUnknown) add(mk(kind, rec, `${UNKNOWN}xargs${UNKNOWN}`, home, { partial: true, ...extra })); };
  switch (rec.name) {
    case 'rm': case 'unlink': case 'shred': case 'srm': case 'trash': case 'trash-put': case 'rmdir': {
      const recursive = rec.name === 'rmdir' || argv.slice(1).some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive');
      for (const p of positionals(argv, [])) add(mk('delete', rec, p, home, { recursive }));
      unknownTargets('delete', { recursive });
      break;
    }
    case 'gio':
      if (argv[1] === 'trash' || argv[1] === 'remove') for (const p of positionals(argv.slice(1), [])) add(mk('delete', rec, p, home, { recursive: true }));
      break;
    case 'mv':
    case 'cp':
    case 'install':
    case 'ditto':
    case 'rsync': {
      const valueOpts = ['-t', '--target-directory', '-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group', '-e', '--rsh', '--exclude', '--include', '--filter', '-f', '--chmod', '--backup-dir', '--files-from', '--link-dest', '--compare-dest', '--copy-dest', '--partial-dir', '--log-file', '--temp-dir', '-T'];
      const t = flagValues(argv, ['--target-directory'], ['-t']);
      const ps = positionals(argv, valueOpts);
      let dest;
      let srcs;
      if (t.length && rec.name !== 'rsync') { dest = t[t.length - 1]; srcs = ps; } else { dest = ps[ps.length - 1]; srcs = ps.slice(0, -1); }
      if (rec.name === 'install' && argv.includes('-d')) { for (const p of ps) add(mk('write', rec, p, home)); break; }
      if (dest === undefined) break;
      for (const s of srcs) {
        if (rec.name === 'mv') add(mk('delete', rec, s, home, { recursive: true }));
        else add(mk('read', rec, s, home));
        for (const e of intoDest(rec, s, dest, home, { multi: srcs.length > 1 })) add(e);
      }
      if (rec.extraArgsUnknown) add(mk('write', rec, dest, home, { recursive: true, partial: true }));
      if (rec.name === 'rsync' && argv.some((a) => a.startsWith('--delete') || a === '--remove-source-files')) add(mk('delete', rec, dest, home, { recursive: true, partial: true }));
      break;
    }
    case 'ln': {
      const ps = positionals(argv, ['-t', '--target-directory', '-S', '--suffix']);
      const t = flagValues(argv, ['--target-directory'], ['-t']);
      if (t.length) for (const s of ps) add(mk('write', rec, path.join(t[t.length - 1], path.basename(s)), home));
      else if (ps.length === 1) add(mk('write', rec, path.basename(ps[0]), home));
      else if (ps.length > 1) for (const e of intoDest(rec, ps[0], ps[ps.length - 1], home, { multi: ps.length > 2 })) add({ ...e, recursive: false });
      break;
    }
    case 'tee':
      for (const p of positionals(argv, [])) add(mk('write', rec, p, home, { content: rec.stdinText ?? null, append: argv.includes('-a') }));
      break;
    case 'touch':
    case 'truncate':
      for (const p of positionals(argv, ['-t', '-d', '-r', '-s', '--size', '--reference', '--date'])) add(mk('write', rec, p, home));
      unknownTargets('write');
      break;
    case 'chmod': case 'chown': case 'chgrp': case 'chflags': case 'chattr': {
      // MODE may itself start with '-' (chmod -x file), so parse by hand.
      const opts = new Set(['-R', '-c', '-f', '-v', '-h', '-H', '-L', '-P', '--recursive', '--changes', '--silent', '--quiet', '--verbose', '--preserve-root', '--no-preserve-root', '--dereference', '--no-dereference']);
      const rest = argv.slice(1).filter((a) => !opts.has(a) && !/^-[RcfvhHLP]+$/.test(a));
      const byReference = rest.some((a) => a.startsWith('--reference'));
      const files = byReference ? rest.filter((a) => !a.startsWith('--reference')) : rest.slice(1);
      const recursive = argv.some((a) => a === '--recursive' || /^-[a-zA-Z]*R/.test(a));
      for (const p of files) add(mk('write', rec, p, home, { meta: true, recursive }));
      unknownTargets('write', { meta: true });
      break;
    }
    case 'setfacl': {
      const ps = positionals(argv, ['-m', '-M', '-x', '-X', '--modify', '--remove', '--set']);
      for (const p of ps) add(mk('write', rec, p, home, { meta: true }));
      break;
    }
    case 'xattr': {
      const ps = positionals(argv, ['-w', '-d', '-p']);
      if (argv.some((a) => /^-[a-z]*[wdc]/.test(a)) && ps.length) add(mk('write', rec, ps[ps.length - 1], home, { meta: true }));
      break;
    }
    case 'sed':
    case 'gsed': {
      const args = argv.slice(1);
      let inPlace = false;
      let scriptGiven = false;
      const files = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '-i' || a === '--in-place') { inPlace = true; if (args[i + 1] === '' || /^\.[A-Za-z0-9_~-]*$/.test(args[i + 1] || '')) i++; continue; }
        if (/^-i\S+/.test(a) || a.startsWith('--in-place=')) { inPlace = true; continue; }
        if (/^-[a-zA-Z]*i[a-zA-Z]*$/.test(a)) { inPlace = true; continue; }
        if (a === '-e' || a === '--expression' || a === '-f' || a === '--file') { scriptGiven = true; i++; continue; }
        if (a.startsWith('--expression=') || a.startsWith('--file=')) { scriptGiven = true; continue; }
        if (a.startsWith('-') && a.length > 1) continue;
        files.push(a);
      }
      const targets = scriptGiven ? files : files.slice(1);
      if (inPlace) { for (const p of targets) add(mk('write', rec, p, home)); unknownTargets('write'); }
      break;
    }
    case 'perl': {
      const args = argv.slice(1);
      const inPlace = args.some((a) => /^-[a-zA-Z]*i/.test(a));
      if (!inPlace) break;
      const files = [];
      let hasCode = false;
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (/^-[a-zA-Z]*[eE]$/.test(a)) { hasCode = true; i++; continue; }
        if (a.startsWith('-')) continue;
        files.push(a);
      }
      for (const p of hasCode ? files : files.slice(1)) add(mk('write', rec, p, home));
      unknownTargets('write');
      break;
    }
    case 'awk':
    case 'gawk': {
      const k = argv.indexOf('-i');
      if (k === -1 || argv[k + 1] !== 'inplace') break;
      const ps = positionals(argv.filter((_, i) => i !== k && i !== k + 1), ['-f', '-v', '-F']);
      for (const p of ps.slice(1)) add(mk('write', rec, p, home));
      break;
    }
    case 'ed': case 'ex': case 'vi': case 'vim': case 'nvim': case 'nano': case 'emacs': case 'pico': case 'micro': case 'joe':
      for (const p of positionals(argv, ['-c', '-u', '-S'])) if (!p.startsWith('+')) add(mk('write', rec, p, home));
      break;
    case 'dd':
      for (const a of argv.slice(1)) {
        if (a.startsWith('of=')) add(mk('write', rec, a.slice(3), home));
        if (a.startsWith('if=')) add(mk('read', rec, a.slice(3), home));
      }
      break;
    case 'git':
      gitEffects(rec, home, add);
      break;
    case 'patch': {
      const inFile = flagValues(argv, ['--input'], ['-i'])[0];
      const dir = flagValues(argv, ['--directory'], ['-d'])[0];
      const r2 = dir ? { ...rec, cwd: resolveFrom(rec.cwd, dir, home) } : rec;
      const ps = positionals(argv, ['-p', '-i', '--input', '-d', '--directory', '-o', '--output', '-r', '-B', '-F', '-D']);
      if (ps[0]) add(mk('write', r2, ps[0], home));
      if (inFile) add({ kind: 'patch-file', raw: inFile, path: resolveFrom(rec.cwd, inFile, home), cwd: r2.cwd });
      else for (const p of patchTargets(rec.stdinText)) add(mk('write', r2, p, home));
      break;
    }
    case 'tar':
    case 'bsdtar':
    case 'gtar': {
      const first = argv[1] || '';
      const extract = (!first.startsWith('-') && first.includes('x')) || argv.some((a) => /^-[a-zA-Z]*x/.test(a) || a === '--extract' || a === '--get');
      if (!extract) break;
      const dest = flagValues(argv, ['--directory'], ['-C'])[0] ?? '.';
      add(mk('write', rec, dest, home, { recursive: true, partial: true }));
      break;
    }
    case 'unzip': {
      if (argv.some((a) => /^-[a-zA-Z]*[ltvZ]/.test(a) && !a.startsWith('-d'))) break;
      const dest = flagValues(argv, [], ['-d'])[0] ?? '.';
      add(mk('write', rec, dest, home, { recursive: true, partial: true }));
      break;
    }
    case '7z':
    case '7za':
    case '7zz': {
      if (argv[1] !== 'x' && argv[1] !== 'e') break;
      const o = argv.find((a) => a.startsWith('-o'));
      add(mk('write', rec, o ? o.slice(2) : '.', home, { recursive: true, partial: true }));
      break;
    }
    case 'curl': {
      for (const f of flagValues(argv, ['--output'], ['-o'])) add(mk('write', rec, f, home));
      if (argv.some((a) => a === '-O' || a === '--remote-name' || a === '--remote-name-all' || /^-[a-zA-Z]*O/.test(a))) {
        const dir = flagValues(argv, ['--output-dir'], [])[0] ?? '.';
        for (const u of argv.slice(1).filter((a) => /^https?:\/\//i.test(a))) {
          try { const b = path.basename(new URL(u).pathname); if (b) add(mk('write', rec, path.join(dir, b), home)); } catch { /* ignore */ }
        }
      }
      break;
    }
    case 'wget': {
      const o = flagValues(argv, ['--output-document'], ['-O']);
      if (o.length) { for (const f of o) add(mk('write', rec, f, home)); break; }
      const dir = flagValues(argv, ['--directory-prefix'], ['-P'])[0] ?? '.';
      for (const u of argv.slice(1).filter((a) => /^https?:\/\//i.test(a))) {
        try { const b = path.basename(new URL(u).pathname) || 'index.html'; add(mk('write', rec, path.join(dir, b), home)); } catch { /* ignore */ }
      }
      break;
    }
    case 'find':
      if (rec.findDelete) for (const r of rec.findRoots || []) add(r ? { ...mk('delete', rec, r, home), recursive: true, partial: true } : mk('delete', rec, `${UNKNOWN}find${UNKNOWN}`, home, { recursive: true, partial: true }));
      break;
    case 'mkdir':
      for (const p of positionals(argv, ['-m', '--mode'])) add(mk('write', rec, p, home));
      break;
    case 'rustfmt': case 'black': case 'dos2unix': case 'unix2dos':
      // these rewrite the files they are given
      for (const p of positionals(argv, ['--config', '--edition', '--config-path', '-l', '--line-length'])) add(mk('write', rec, p, home));
      break;
    default:
      // formatters and linters that rewrite files: prettier --write, eslint --fix, biome --write, gofmt -w ...
      if (argv.slice(1).some((a) => a === '--write' || a === '--fix' || a === '--apply' || a === '--in-place' || ((rec.name === 'gofmt' || rec.name === 'prettier' || rec.name === 'clang-format') && (a === '-w' || a === '-i')))) {
        for (const p of positionals(argv, ['--config', '-c', '--ignore-path', '--plugin', '--parser', '--rule', '--ext'])) if (!/^(format|check|lint)$/.test(p)) add(mk('write', rec, p, home, { recursive: true, formatter: rec.name }));
      }
  }
  return out;
}

// ---- matching effects against protected paths -----------------------------------------

function globRegex(abs) {
  let re = '';
  for (const ch of abs) {
    if (ch === WILD) re += '.*';
    else if (ch === '*') re += '[^/]*';
    else if (ch === '?') re += '[^/]';
    else if (ch === '[' || ch === ']') re += '[^/]?';
    else re += ch.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

function staticPrefix(abs) {
  const idx = abs.search(/[*?[\u0003]/);
  if (idx === -1) return abs;
  const slash = abs.lastIndexOf('/', idx);
  return slash <= 0 ? '/' : abs.slice(0, slash);
}

function prefixesOf(p) {
  const out = [];
  let cur = p;
  for (let i = 0; i < 256; i++) {
    out.push(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return out;
}

// Does `effect` (a write/delete with a path) touch `target`? `targetIsDir`
// means everything inside `target` counts too.
export function effectTouches(effect, target, targetIsDir = false) {
  if (!effect || !effect.path || !target) return false;
  const broad = effect.kind === 'delete' || effect.recursive || effect.partial;
  const forms = new Set([effect.path, effect.glob ? effect.path : realish(effect.path)]);
  const targets = new Set([target, realish(target)]);
  for (const e of forms) {
    for (const t of targets) {
      if (!effect.glob) {
        if (e === t) return true;
        if (targetIsDir && isInside(e, t)) return true;
        if (broad && isInside(t, e)) return true;
        continue;
      }
      const re = globRegex(e);
      const sp = staticPrefix(e);
      if (targetIsDir && isInside(sp, t)) return true;
      if (isInside(t, sp) || sp === '/') {
        for (const pre of prefixesOf(t)) {
          if (!isInside(pre, sp)) break;
          if (re.test(pre) && (pre === t || broad)) return true;
        }
        if (targetIsDir && re.test(`${t}/x`)) return true;
      }
    }
  }
  return false;
}

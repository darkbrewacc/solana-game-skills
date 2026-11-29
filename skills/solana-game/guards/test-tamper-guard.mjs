// test-tamper-guard (PreToolUse: Edit, Write, MultiEdit, NotebookEdit, Bash, MCP tools)
// Inside a game, the security tests (tests/security/**,
// programs/*/tests/security*.rs, *.security.test.ts ...) may never be deleted,
// skipped or loosened to get a green result. It blocks:
//   deleting or moving them, or overwriting them from the shell;
//   edits that remove tests or assertions, or add skip/ignore/only markers
//   or always-true assertions; lowering the baseline in MANIFEST.json;
//   `cargo test --skip security` and similar filters.
// Adding tests, and edits that keep every test and assertion, are fine.
import path from 'node:path';
import { readdirSync } from 'node:fs';
import { runGuard } from './lib/io.mjs';
import { fileTargets, analyzeCommands, gameRootsForCall, unknownSensitiveReason } from './lib/context.mjs';
import { effectsOf, effectTouches } from './lib/effects.mjs';
import { findGameRoot, toPosix, readTextFile, isFile } from './lib/fsutil.mjs';
import { looksSensitive } from './lib/sensitive.mjs';
import { isSecurityTest, loosening, manifestProblem, securityTestNames, configDropsSecurityTests } from './lib/sectests.mjs';

const MSG_TAIL = "Security tests are how the game proves attackers and cheaters are stopped, so they are never deleted, skipped or loosened to get a green result. Fix the code so the test passes, or explain to the human why the test is wrong. Adding new tests is always fine.";

function applyEdits(text, edits) {
  let cur = text;
  for (const e of edits) {
    if (!e.old) return null;
    if (!cur.includes(e.old)) return null;
    cur = e.replaceAll ? cur.split(e.old).join(e.new) : cur.replace(e.old, () => e.new);
  }
  return cur;
}

function securityFiles(root) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6 || out.length > 500) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === 'target' || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      const rel = toPosix(path.relative(root, p));
      if (e.isDirectory()) walk(p, depth + 1);
      else if (isSecurityTest(rel)) out.push(p);
    }
  };
  walk(path.join(root, 'tests'), 0);
  try { for (const d of readdirSync(path.join(root, 'programs'))) walk(path.join(root, 'programs', d, 'tests'), 0); } catch { /* none */ }
  walk(path.join(root, 'src'), 0);
  return out;
}

const TEST_CONFIG = /(^|\/)(vitest|vite|jest|mocha|playwright)\.config\.[cm]?[jt]s$|(^|\/)\.mocharc(\.\w+)?$|(^|\/)package\.json$|(^|\/)Cargo\.toml$/;

function namesIn(root) {
  const names = new Set();
  for (const p of securityFiles(root)) for (const n of securityTestNames(readTextFile(p, 1024 * 1024) || '')) names.add(n);
  return names;
}

function relIn(root, p) {
  return toPosix(path.relative(root, p));
}

function checkWrite(root, p, before, after) {
  const rel = relIn(root, p);
  if (/MANIFEST\.json$/i.test(rel)) {
    if (before === null) return null;
    const prob = manifestProblem(before, after);
    return prob ? `That edit to ${rel} is blocked because ${prob}. ${MSG_TAIL}` : null;
  }
  const probs = loosening(before ?? '', after);
  return probs.length ? `That change to ${rel} ${probs.join(' and ')}. ${MSG_TAIL}` : null;
}

runGuard('test-tamper-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  const files = fileTargets(toolName, toolInput, cwd).filter((f) => f.kind === 'write' || f.kind === 'delete');
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'test-tamper-guard'); if (why) return ctx.deny(why); }
  const roots = gameRootsForCall({ cwd, files, analyses, home });
  if (!roots.length) return 0;

  for (const f of files) {
    const root = findGameRoot(f.path);
    if (!root) continue;
    const rel = relIn(root, f.path);
    if (TEST_CONFIG.test(rel) && f.kind === 'write') {
      const before = isFile(f.path) ? readTextFile(f.path, 1024 * 1024) : '';
      const after = Array.isArray(f.edits) ? (applyEdits(before || '', f.edits) ?? f.edits.map((e) => e.new).join('\n')) : String(f.content ?? '');
      const line = configDropsSecurityTests(before, after);
      if (line) return ctx.deny(`That change to ${rel} would leave security tests out of the test run (${line.slice(0, 80)}). ${MSG_TAIL}`);
      continue;
    }
    if (!isSecurityTest(rel)) continue;
    if (f.kind === 'delete') return ctx.deny(`That would delete or move the security test ${rel}. ${MSG_TAIL}`);
    const before = isFile(f.path) ? readTextFile(f.path, 4 * 1024 * 1024) : null;
    let after;
    if (Array.isArray(f.edits)) {
      after = before === null ? null : applyEdits(before, f.edits);
      if (after === null) {
        const v = checkWrite(root, f.path, f.edits.map((e) => e.old).join('\n'), f.edits.map((e) => e.new).join('\n'));
        if (v) return ctx.deny(v);
        continue;
      }
    } else after = typeof f.content === 'string' ? f.content : '';
    const v = checkWrite(root, f.path, before, after);
    if (v) return ctx.deny(v);
  }

  const targetsByRoot = new Map(roots.map((root) => [root, securityFiles(root).map((p) => ({ path: p, dir: false })).concat([{ path: path.join(root, 'tests', 'security'), dir: true }])]));
  for (const a of analyses) {
    if (a.truncated && looksSensitive(a.command, 'test-tamper-guard')) return ctx.deny(`That command is too long or nested for the security-test check to follow. Split it into smaller commands. ${MSG_TAIL}`);
    for (const rec of a.records) {
      if (rec.name === 'cargo' && rec.argv.includes('test')) {
        const skips = rec.argv.filter((x, i) => rec.argv[i - 1] === '--skip' || x.startsWith('--skip=')).map((s) => s.replace(/^--skip=/, ''));
        // cargo's --skip drops every test whose name contains the text
        const names = skips.length ? [...new Set(roots.flatMap((r) => [...namesIn(r)]))] : [];
        if (skips.some((s) => /secur/i.test(s) || names.some((n) => n.includes(s)))) return ctx.deny(`That skips security tests while testing. ${MSG_TAIL}`);
      }
      if (['vitest', 'jest', 'mocha'].includes(rec.name) || (['npx', 'pnpm', 'yarn', 'bun'].includes(rec.wrappers[0]) && ['vitest', 'jest'].includes(rec.name))) {
        const vals = rec.argv.filter((x, i) => /^--(exclude|testPathIgnorePatterns|ignore)/.test(rec.argv[i - 1] || '') || /^--(exclude|testPathIgnorePatterns|ignore)=/.test(x));
        const secRels = vals.length ? roots.flatMap((r) => securityFiles(r).map((p) => relIn(r, p))) : [];
        const hits = (v) => {
          const pat = v.replace(/^--[\w-]+=/, '').replace(/^\.\//, '').replace(/\/$/, '');
          if (pat.replace(/[*?]/g, '').length < 2) return pat.includes('*') || pat.includes('?');
          const re = new RegExp(`(^|/)${pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*')}(/|$)`);
          return secRels.some((rel) => re.test(rel) || rel.includes(pat));
        };
        if (vals.some((s) => /secur/i.test(s) || hits(s))) return ctx.deny(`That leaves the security tests out of the run. ${MSG_TAIL}`);
      }
      for (const e of effectsOf(rec, home)) {
        if (e.kind !== 'write' && e.kind !== 'delete') continue;
        // making a folder, touching a file or changing permissions changes no test
        if (e.kind === 'write' && (e.meta || rec.name === 'mkdir' || rec.name === 'touch')) continue;
        for (const root of roots) {
          const hit = targetsByRoot.get(root).find((t) => effectTouches(e, t.path, t.dir));
          if (!hit) continue; // not a security test (a brand-new test file elsewhere is fine)
          const rel = relIn(root, hit.dir ? e.path : hit.path);
          if (e.kind === 'delete') return ctx.deny(`That would delete or move the security test ${rel}. ${MSG_TAIL}`);
          if (rec.name === 'git' && e.rev === null) continue; // git restore/checkout back to the committed version
          if (typeof e.content === 'string' && !e.glob && !e.partial) {
            const before = isFile(e.path) ? readTextFile(e.path, 4 * 1024 * 1024) : null;
            const after = e.append ? `${before ?? ''}${e.content}` : e.content;
            const v = checkWrite(root, e.path, before, after);
            if (v) return ctx.deny(v);
            continue;
          }
          return ctx.deny(`That would change the security test ${rel} from the shell, where the change can't be checked. Use the Edit tool for test changes. ${MSG_TAIL}`);
        }
      }
    }
  }
  return 0;
});

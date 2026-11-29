// commit-guard (PreToolUse: Bash, Monitor, MCP command tools)
// Stops `git add`, `git commit` and `git push` from putting secrets into git:
//  - everywhere: files in a .keys/ folder, private keys (verified keypairs),
//    PEM private keys and seed phrases;
//  - inside a game, also: .env files (except .env.example), RPC URLs with API
//    keys, and `--no-verify`, which skips the game's pre-commit secret scan.
// It asks git (locally, read-only) which files would be staged, committed or
// pushed. A git pre-commit hook and CI scan back this up outside Claude.
import path from 'node:path';
import { runGuard } from './lib/io.mjs';
import { analyzeCommands, unknownSensitiveReason } from './lib/context.mjs';
import { positionals } from './lib/chain.mjs';
import { findSecrets } from './lib/keys.mjs';
import { findKeyedRpcUrls } from './lib/rpc.mjs';
import { findGameRoot, resolveFrom, readTextFile, fileSize } from './lib/fsutil.mjs';
import { git, gitLines0, gitTop, statusPaths, showBlob } from './lib/git.mjs';

const MAX_FILES = 3000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

function parseGit(rec, home) {
  const args = rec.argv.slice(1);
  let cwd = rec.cwd;
  let hooksOff = false;
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === '-C') { cwd = resolveFrom(cwd, args[i + 1] ?? '.', home); i += 2; continue; }
    if (a === '-c') {
      const m = String(args[i + 1] || '').match(/^core\.hookspath=(.*)$/i);
      if (m && !/^\.?\/?\.githooks\/?$/.test(m[1])) hooksOff = true;
      i += 2;
      continue;
    }
    if (a === '--git-dir' || a === '--work-tree' || a === '--namespace' || a === '--config-env') { i += 2; continue; }
    if (a.startsWith('-')) { i++; continue; }
    break;
  }
  return { sub: args[i], args: ['git', ...args.slice(i + 1)], cwd, hooksOff };
}

function hasShortFlag(argv, letter) {
  return argv.slice(1).some((a) => /^-[a-zA-Z]+$/.test(a) && a.includes(letter));
}

function candidates(g, top) {
  const out = []; // { rel, from: 'worktree' | 'index' | 'head' }
  const add = (list, from) => { for (const rel of list || []) out.push({ rel, from }); };
  if (g.sub === 'add' || g.sub === 'stage') {
    if (g.args.includes('-n') || g.args.includes('--dry-run')) return [];
    const all = g.args.includes('-A') || g.args.includes('--all') || g.args.includes('--no-ignore-removal');
    const update = g.args.includes('-u') || g.args.includes('--update');
    const force = g.args.includes('-f') || g.args.includes('--force');
    const fromFile = g.args.some((a) => a.startsWith('--pathspec-from-file'));
    const specs = positionals(g.args, ['--chmod', '--pathspec-from-file']);
    if (!specs.length && !all && !update && !fromFile) return [];
    if (update) add(gitLines0(top, ['diff', '--name-only', '-z', '--diff-filter=ACMRT', '--', ...specs]), 'worktree');
    else add(statusPaths(top, fromFile ? [] : specs, { ignored: force }), 'worktree');
    return out;
  }
  if (g.sub === 'commit') {
    add(gitLines0(top, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMRT']), 'index');
    const all = g.args.includes('--all') || hasShortFlag(g.args, 'a');
    const specs = positionals(g.args, ['-m', '--message', '-F', '--file', '-C', '--reuse-message', '-c', '--reedit-message', '--author', '--date', '--fixup', '--squash', '-t', '--template', '--cleanup', '--trailer', '--pathspec-from-file']);
    if (all) add(gitLines0(top, ['diff', '--name-only', '-z', '--diff-filter=ACMRT']), 'worktree');
    if (specs.length) add(statusPaths(top, specs, { trackedOnly: true }), 'worktree');
    return out;
  }
  if (g.sub === 'push') {
    const up = git(top, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
    if (up) add(gitLines0(top, ['diff', '--name-only', '-z', '--diff-filter=ACMRT', '@{u}...HEAD']), 'head');
    else add(gitLines0(top, ['ls-tree', '-r', '-z', '--name-only', 'HEAD']), 'head');
    return out;
  }
  return out;
}

function contentOf(top, c) {
  if (c.from === 'worktree') {
    const p = path.join(top, c.rel);
    const size = fileSize(p);
    if (size < 0 || size > MAX_FILE_BYTES) return null;
    return readTextFile(p, MAX_FILE_BYTES);
  }
  const blob = showBlob(top, c.from === 'index' ? `:${c.rel}` : `HEAD:${c.rel}`, MAX_FILE_BYTES + 1);
  if (!blob || blob.length > MAX_FILE_BYTES || blob.includes(0)) return null;
  return blob.toString('utf8');
}

function inspect(list, top, inGame) {
  const problems = [];
  const seen = new Set();
  let budget = MAX_TOTAL_BYTES;
  for (const c of list.slice(0, MAX_FILES)) {
    if (seen.has(c.rel)) continue;
    seen.add(c.rel);
    const parts = c.rel.split('/');
    const base = parts[parts.length - 1];
    if (parts.includes('.keys')) { problems.push(`${c.rel} (in a .keys/ key folder)`); continue; }
    if (inGame && /^\.env(\..+)?$/.test(base) && base !== '.env.example') { problems.push(`${c.rel} (an env file)`); continue; }
    if (budget <= 0) continue;
    const text = contentOf(top, c);
    if (text === null) continue;
    budget -= text.length;
    const kinds = findSecrets(text);
    if (kinds.length) { problems.push(`${c.rel} (contains ${kinds.join(' and ')})`); continue; }
    if (inGame) {
      const keyed = findKeyedRpcUrls(text);
      if (keyed.length) problems.push(`${c.rel} (an RPC URL with an API key for ${keyed[0].host})`);
    }
    if (problems.length >= 8) break;
  }
  return problems;
}

runGuard('commit-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'commit-guard'); if (why) return ctx.deny(why); }
  for (const a of analyses) {
    for (const rec of a.records) {
      if (rec.name !== 'git' || rec.remote) continue;
      const g = parseGit(rec, home);
      if (['update-index', 'hash-object', 'commit-tree', 'update-ref', 'mktree', 'fast-import', 'replace', 'filter-branch'].includes(g.sub)) {
        const top0 = gitTop(g.cwd);
        if (findGameRoot(g.cwd) || (top0 && findGameRoot(top0))) {
          return ctx.deny(`Low-level git commands such as \`git ${g.sub}\` skip the game's secret scan. Use git add and git commit instead, so the scan runs.`);
        }
        continue;
      }
      if (!['add', 'stage', 'commit', 'push'].includes(g.sub)) continue;
      const top = gitTop(g.cwd);
      if (!top) continue;
      const inGame = !!(findGameRoot(g.cwd) || findGameRoot(top));
      if (inGame && (g.sub === 'commit' || g.sub === 'push') && g.hooksOff) {
        return ctx.deny('Setting core.hooksPath for this command switches off the game\'s pre-commit secret scan. Run the git command without it.');
      }
      if (inGame && g.sub === 'commit' && (g.args.includes('--no-verify') || hasShortFlag(g.args, 'n'))) {
        return ctx.deny('`git commit --no-verify` skips the game\'s pre-commit secret scan. Commit without it; if the scan flags something, fix that instead.');
      }
      if (inGame && g.sub === 'push' && g.args.includes('--no-verify')) {
        return ctx.deny('`git push --no-verify` skips the game\'s git hooks. Push without it.');
      }
      const problems = inspect(candidates(g, top), top, inGame);
      if (problems.length) {
        const verb = g.sub === 'push' ? 'publish' : g.sub === 'commit' ? 'commit' : 'stage';
        const fix = g.sub === 'push'
          ? 'Remove the secret from the commits before pushing, and treat any key that was committed as exposed: move its funds to a new wallet.'
          : 'Unstage with `git restore --staged <file>`, and make sure .gitignore lists .keys/ and .env*.';
        return ctx.deny(`This would ${verb} secrets: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; and more' : ''}. Keys and env files never go into git, because anyone who gets the repo could use them. ${fix}`);
      }
    }
  }
  return 0;
});

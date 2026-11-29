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
import { effectsOf } from './lib/effects.mjs';
import { git, gitLines0, gitTop, statusPaths, showBlob } from './lib/git.mjs';

const MAX_FILES = 3000;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

function parseGit(rec, home) {
  const args = rec.argv.slice(1);
  let cwd = rec.cwd;
  let hooksOff = false;
  let otherRepo = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY'].some((k) => rec.env && typeof rec.env[k] === 'string');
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
    if (a === '--git-dir' || a === '--work-tree') { otherRepo = true; i += 2; continue; }
    if (a.startsWith('--git-dir=') || a.startsWith('--work-tree=')) { otherRepo = true; i++; continue; }
    if (a === '--namespace' || a === '--config-env') { i += 2; continue; }
    if (a.startsWith('-')) { i++; continue; }
    break;
  }
  const sub = args[i];
  let rest = args.slice(i + 1);
  // `git add -fA` is `git add -f -A`: none of add's short options take a value.
  if (sub === 'add' || sub === 'stage') rest = rest.flatMap((a) => (/^-[a-zA-Z]{2,}$/.test(a) ? [...a.slice(1)].map((ch) => `-${ch}`) : [a]));
  return { sub, args: ['git', ...rest], cwd, hooksOff, otherRepo };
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
    // Every commit the push could send: the named refs (or all branches and tags), not yet on
    // any remote. Each commit's changed files are read from that commit.
    const pos = positionals(g.args, ['--repo', '--receive-pack', '--exec', '-o', '--push-option', '--signed', '--force-with-lease']);
    const refs = [];
    if (g.args.includes('--all') || g.args.includes('--mirror')) refs.push('--branches');
    if (g.args.includes('--tags') || g.args.includes('--mirror')) refs.push('--tags');
    for (const spec of pos.slice(1)) {
      const src = spec.replace(/^\+/, '').split(':')[0];
      if (src) refs.push(src);
    }
    if (!refs.length) refs.push('HEAD');
    const list = (git(top, ['rev-list', '--max-count=200', ...refs, '--not', '--remotes']) || Buffer.from('')).toString('utf8').split('\n').filter(Boolean);
    for (const sha of list) {
      const files = gitLines0(top, ['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', '--root', '--diff-filter=ACMRT', sha]) || [];
      for (const rel of files) out.push({ rel, from: 'commit', sha });
    }
    if (!out.length && !list.length) add(gitLines0(top, ['ls-tree', '-r', '-z', '--name-only', 'HEAD']), 'head');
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
  const spec = c.from === 'index' ? `:${c.rel}` : c.from === 'commit' ? `${c.sha}:${c.rel}` : `HEAD:${c.rel}`;
  const blob = showBlob(top, spec, MAX_FILE_BYTES + 1);
  if (!blob || blob.length > MAX_FILE_BYTES || blob.includes(0)) return null;
  return blob.toString('utf8');
}

function inspect(list, top, inGame) {
  const problems = [];
  const seen = new Set();
  let budget = MAX_TOTAL_BYTES;
  for (const c of list.slice(0, MAX_FILES)) {
    const id = `${c.sha || ''}:${c.rel}`;
    if (seen.has(id)) continue;
    seen.add(id);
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
    // Files this same command writes before it stages or commits: their new text is not on disk
    // yet when the guard runs, so look at what the command writes.
    const written = [];
    for (const rec of a.records) {
      if (rec.name !== 'git' || rec.remote) {
        for (const e of effectsOf(rec, home)) if (e.kind === 'write') written.push(e);
        continue;
      }
      const g = parseGit(rec, home);
      if (['add', 'stage', 'commit', 'push'].includes(g.sub) && written.length && (findGameRoot(g.cwd) || findGameRoot(rec.cwd))) {
        const bad = written.find((e) => (e.path && (/(^|\/)\.keys\//.test(e.path) || /(^|\/)\.env(\.(?!example$)[^/]+)?$/.test(e.path))) || (typeof e.content === 'string' && findSecrets(e.content).length));
        if (bad) return ctx.deny(`This command writes ${path.basename(bad.path || 'a file')} and then puts it into git, and it holds a key, a seed phrase or env secrets. Keys and env files never go into git.`);
      }
      if (g.otherRepo && ['add', 'stage', 'commit', 'push'].includes(g.sub) && (findGameRoot(g.cwd) || findGameRoot(rec.cwd))) {
        return ctx.deny('Pointing git at another repository or index (--git-dir, --work-tree, GIT_DIR, GIT_WORK_TREE or GIT_INDEX_FILE) inside a game means the secret check looks at the wrong files. Run the git command plainly in the game folder.');
      }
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

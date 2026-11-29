// done-guard (Stop)
// Inside a game, Claude can't end its turn as "done" while the program, the
// kernel or the generated client changed since the last passing
// `npm run check -- --quick` (or --full). It compares the watched-hash
// (docs/architecture.md section 7a) with .solana-game/last-check.json.
// It blocks once: when Claude is already continuing because of a Stop hook
// (stop_hook_active), it lets the turn end, so it can never loop.
import { runGuard, blockStop } from './lib/io.mjs';
import { findGameRoot } from './lib/fsutil.mjs';
import { watchedHash, WATCHED_DIRS } from './lib/hash.mjs';
import { readGame } from './lib/game.mjs';
import { git } from './lib/git.mjs';

function cleanInGit(root) {
  const out = git(root, ['status', '--porcelain=v1', '--untracked-files=all', '--', ...WATCHED_DIRS]);
  return out !== null && out.toString('utf8').trim() === '';
}

function checkRoot(root) {
  const current = watchedHash(root);
  const game = readGame(root);
  const lc = game.lastCheck && typeof game.lastCheck === 'object' ? game.lastCheck : null;
  const codeCheck = lc && (lc.mode === 'quick' || lc.mode === 'full');
  if (codeCheck && lc.watchedHash === current) {
    if (lc.ok === true) return null;
    const failures = Array.isArray(lc.failures) ? lc.failures.filter((f) => typeof f === 'string').slice(0, 3).map((f) => (f.length > 160 ? `${f.slice(0, 157)}...` : f)) : [];
    return `The last check (${lc.mode}) failed and the game code hasn't changed since${failures.length ? `: ${failures.join(' / ')}` : '.'} Fix it and run \`npm run check -- --quick\` again, or tell the human plainly that the check is failing and why before you finish.`;
  }
  if (!codeCheck) {
    // No code check yet: fine if the code is still exactly what new-game created (lock.json
    // startHash, architecture section 7a).
    if (game.lock && typeof game.lock.startHash === 'string' && game.lock.startHash === current) return null;
    if (cleanInGit(root)) return null;
  }
  return 'The program, kernel or generated client code changed since the last passing check. Run `npm run check -- --quick` and tell the human the result before you finish (if it fails, say so plainly).';
}

runGuard('done-guard', (ctx) => {
  if (ctx.input.stop_hook_active === true) return 0;
  const roots = new Set();
  for (const p of [ctx.cwd, process.env.CLAUDE_PROJECT_DIR]) {
    const r = p ? findGameRoot(p) : null;
    if (r) roots.add(r);
  }
  for (const root of roots) {
    const reason = checkRoot(root);
    if (reason) return blockStop('done-guard', reason);
  }
  return 0;
}, { protective: false });

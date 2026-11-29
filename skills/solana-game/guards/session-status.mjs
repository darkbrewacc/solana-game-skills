// session-status (SessionStart)
// Inside a game: adds one status line for Claude (name, milestone, network,
// stack, guard integrity from lock.json's guardsHash, last check).
// Outside one: if ~/Games holds games, one line listing them; otherwise nothing.
import path from 'node:path';
import { readdirSync } from 'node:fs';
import { runGuard, addContext } from './lib/io.mjs';
import { findGameRoot, isDir, syncedFolderName, readJsonFile } from './lib/fsutil.mjs';
import { readGame, shortDate } from './lib/game.mjs';
import { guardsHash, watchedHash } from './lib/hash.mjs';

function statusLine(root, home) {
  const g = readGame(root);
  const parts = [`solana-games: "${g.name}"`];
  const st = g.state || {};
  parts.push(`milestone ${typeof st.milestone === 'string' ? st.milestone : 'unknown'}`);
  parts.push(`network ${typeof st.network === 'string' ? st.network : 'unknown'}`);
  const stackCopy = readJsonFile(path.join(root, '.solana-game', 'stack.json'), 512 * 1024);
  const stack = (g.lock && g.lock.stack) || (stackCopy && stackCopy.id) || 'unknown';
  parts.push(`stack ${stack}`);
  if (g.lock && typeof g.lock.guardsHash === 'string') {
    parts.push(g.lock.guardsHash === guardsHash(root) ? 'guards intact' : 'guards CHANGED since the game was made (tell the human, and run `npm run check -- --full`)');
  } else parts.push('guards not recorded');
  const lc = g.lastCheck;
  if (lc && typeof lc === 'object' && typeof lc.ok === 'boolean') {
    let s = `last check ${lc.ok ? 'passed' : 'FAILED'} (${lc.mode || 'unknown mode'}${shortDate(lc.at) ? `, ${shortDate(lc.at)} UTC` : ''})`;
    if ((lc.mode === 'quick' || lc.mode === 'full') && typeof lc.watchedHash === 'string' && lc.watchedHash !== watchedHash(root)) s += ', code changed since';
    parts.push(s);
  } else parts.push('last check never');
  const synced = syncedFolderName(root, home);
  if (synced) parts.push(`warning: this folder is synced by ${synced}, which can corrupt a game; keep games in ~/Games`);
  return parts.join(' · ');
}

function listGames(home) {
  const base = path.join(home, 'Games');
  let names = [];
  try { names = readdirSync(base); } catch { return []; }
  return names.filter((n) => !n.startsWith('.') && isDir(path.join(base, n, '.solana-game'))).sort();
}

runGuard('session-status', (ctx) => {
  const candidates = [ctx.cwd, process.env.CLAUDE_PROJECT_DIR].filter(Boolean);
  const root = candidates.map((p) => findGameRoot(p)).find(Boolean);
  if (root) {
    let line = statusLine(root, ctx.home);
    // Claude Code loads project hooks only from the folder it was opened in, so a session in a
    // game subfolder runs without the game's own guards and deny rules.
    const launch = path.resolve(process.env.CLAUDE_PROJECT_DIR || ctx.cwd);
    if (launch !== path.resolve(root)) line += ` · warning: this session was opened in ${path.relative(root, launch) || '.'} inside the game, so the game's own guards did not load. Open Claude Code in ${root} before any chain or devnet step`;
    return addContext('SessionStart', line);
  }
  const games = listGames(ctx.home);
  if (games.length) {
    const shown = games.slice(0, 8).join(', ');
    return addContext('SessionStart', `solana-games: games found in ~/Games: ${shown}${games.length > 8 ? ', and more' : ''}. To keep building one, open Claude Code in its folder (for example ~/Games/${games[0]}).`);
  }
  return 0;
}, { protective: false });

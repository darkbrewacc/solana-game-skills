// Reading a game's own files (.solana-game/*.json, game.config.json, GAME.md).
import path from 'node:path';
import { readJsonFile, readTextFile } from './fsutil.mjs';

export function readGame(root) {
  const sg = (f) => path.join(root, '.solana-game', f);
  const state = readJsonFile(sg('state.json'), 256 * 1024);
  const lock = readJsonFile(sg('lock.json'), 256 * 1024);
  const lastCheck = readJsonFile(sg('last-check.json'), 256 * 1024);
  const config = readJsonFile(path.join(root, 'game.config.json'), 256 * 1024);
  let name = config && typeof config.name === 'string' && config.name.trim() ? config.name.trim() : null;
  if (!name) {
    const md = readTextFile(path.join(root, 'GAME.md'), 64 * 1024);
    const m = md && md.match(/^#\s+(.+)$/m);
    if (m) name = m[1].trim();
  }
  if (!name) name = path.basename(root);
  return { root, state, lock, lastCheck, config, name: name.slice(0, 60) };
}

export function shortDate(iso) {
  if (typeof iso !== 'string') return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

// The browser entry point: reads game.config.json, picks the mode from the address
// (?mode=practice|local|devnet, ?match=<address>, ?fund=<address>), starts its session and
// mounts the page. Chain modes are loaded only when used, and only in builds that include them.

import './styles.css';

import rawConfig from '../game.config.json';
import { readGameConfig, type GameConfig } from './config/game-config';
import { PracticeSession } from './modes/practice';
import type { GameSession, ModeName } from './modes/session';
import { mountApp } from './ui/app';

const MODES: readonly ModeName[] = ['practice', ...(__MODE_LOCAL__ ? (['local'] as const) : []), ...(__MODE_DEVNET__ ? (['devnet'] as const) : [])];

function safeStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    storage.setItem('turn-duel.probe', '1');
    storage.removeItem('turn-duel.probe');
    return storage;
  } catch {
    return null;
  }
}

/** The players' colours as CSS tokens, so the page's glyphs match the canvas. */
function applyPieceColours(config: GameConfig): void {
  const root = document.documentElement.style;
  root.setProperty('--piece-x', config.pieces.x.color);
  root.setProperty('--piece-o', config.pieces.o.color);
}

function pickMode(params: URLSearchParams): ModeName {
  const asked = params.get('mode');
  if (asked && (MODES as readonly string[]).includes(asked)) return asked as ModeName;
  if (params.has('fund') && MODES.includes('devnet')) return 'devnet';
  if (params.has('match')) {
    if (__DEFAULT_MODE__ !== 'practice' && MODES.includes(__DEFAULT_MODE__)) return __DEFAULT_MODE__;
    if (MODES.includes('local')) return 'local';
    if (MODES.includes('devnet')) return 'devnet';
  }
  return MODES.includes(__DEFAULT_MODE__) ? __DEFAULT_MODE__ : 'practice';
}

async function createSession(mode: ModeName, config: GameConfig, params: URLSearchParams): Promise<GameSession> {
  const location = {
    href: window.location.href,
    replace: (url: string) => window.history.replaceState(null, '', url),
  };
  const base = new URL('./', document.baseURI).toString();
  if (__MODE_LOCAL__ && mode === 'local') {
    const { createLocalSession } = await import('./modes/local');
    return createLocalSession({ config, base, location, initialMatch: params.get('match') });
  }
  if (__MODE_DEVNET__ && mode === 'devnet') {
    const { createDevnetSession } = await import('./modes/devnet');
    return createDevnetSession({ config, base, location, initialMatch: params.get('match'), fundRecipient: params.get('fund') });
  }
  return new PracticeSession({ config, storage: safeStorage() });
}

function switchMode(mode: ModeName): void {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('mode', mode);
  window.location.assign(url.toString());
}

async function main(): Promise<void> {
  const mount = document.getElementById('app');
  if (!mount) throw new Error('index.html has no #app element.');
  const { config, problems } = readGameConfig(rawConfig);
  for (const problem of problems) console.warn(`game.config.json: ${problem}`);
  applyPieceColours(config);
  const params = new URLSearchParams(window.location.search);
  const mode = pickMode(params);
  const session = await createSession(mode, config, params);
  mountApp({ mount, config, session, modes: MODES, configProblems: problems, onMode: switchMode });
  await session.start();
}

main().catch((err: unknown) => {
  const mount = document.getElementById('app');
  const message = err instanceof Error ? err.message : String(err);
  if (mount) {
    const p = document.createElement('p');
    p.className = 'fatal';
    p.textContent = `The game could not start: ${message}`;
    mount.replaceChildren(p);
  }
  console.error(err);
});

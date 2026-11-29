// Puts the screens together and keeps them in step with the session: one render per session
// change, screens shown or hidden, and the move log fed line by line.

import type { GameConfig } from '../config/game-config';
import type { GameSession, ModeName, Screen } from '../modes/session';
import { h } from './dom';
import { LobbyScreen } from './lobby-screen';
import { LogView } from './log-view';
import { PlayScreen } from './play-screen';
import { FundScreen, PlayerScreen } from './player-screen';
import { createShell } from './shell';

export interface AppOptions {
  readonly mount: HTMLElement;
  readonly config: GameConfig;
  readonly session: GameSession;
  readonly modes: readonly ModeName[];
  /** One plain sentence per bad value in game.config.json. */
  readonly configProblems: readonly string[];
  readonly onMode: (mode: ModeName) => void;
}

export function mountApp(options: AppOptions): () => void {
  const { session, config } = options;
  const shell = createShell({
    config,
    mode: session.mode,
    modes: options.modes,
    onScreen: (screen: Screen) => {
      session.showScreen(screen);
      shell.main.focus({ preventScroll: true });
    },
    onMode: options.onMode,
  });

  const log = new LogView(session.mode === 'devnet');
  for (const entry of session.logEntries()) log.add(entry);
  const stopLog = session.onLog((entry) => log.add(entry));

  const announce = (text: string) => shell.announce(text);
  const play = new PlayScreen({ config, session, log, announce });
  const screens: Partial<Record<Screen, { root: HTMLElement; update: (s: ReturnType<GameSession['snapshot']>) => void }>> = { play };
  if (session.screens.includes('lobby')) screens.lobby = new LobbyScreen(session);
  if (session.screens.includes('player')) {
    screens.player = new PlayerScreen(session, announce);
    screens.fund = new FundScreen(session);
  }

  const starting = h('div', { className: 'card empty-state' }, h('p', { className: 'meta', text: 'Connecting…' }));
  const unavailable = h(
    'section',
    { className: 'card empty-state', attrs: { 'aria-labelledby': 'unavailable-title' } },
    h('h1', { id: 'unavailable-title', className: 'title', text: 'This mode is not ready yet' }),
    h('p', { className: 'meta', text: 'The message above says why. Practice mode works right away, with no blockchain.' }),
    h(
      'div',
      { className: 'actions' },
      h('button', { className: 'button button--primary', text: 'Play practice instead', attrs: { type: 'button' }, on: { click: () => options.onMode('practice') } }),
      h('button', { className: 'button button--secondary', text: 'Try again', attrs: { type: 'button' }, on: { click: () => window.location.reload() } }),
    ),
  );
  // Only the screen in use is in the page, so there is exactly one h1 at a time (screen readers
  // and page checks look for the first one).
  const stage = h('div', { className: 'stage' });
  shell.main.append(stage);
  if (options.configProblems.length > 0) {
    shell.main.prepend(
      h(
        'div',
        { className: 'notice notice--problem config-problems' },
        h('p', { text: 'Some values in game.config.json were out of range, so defaults are used:' }),
        h('ul', {}, ...options.configProblems.map((p) => h('li', { text: p }))),
      ),
    );
  }
  options.mount.replaceChildren(shell.root);

  let lastScreen: Screen | null = null;
  const render = () => {
    const snapshot = session.snapshot();
    const navScreens = snapshot.fund ? [...session.screens, 'fund' as const] : session.screens;
    shell.setScreens(snapshot.status === 'ready' ? navScreens : [], snapshot.screen);
    shell.setChainHost(snapshot.chainHost);
    shell.setNotice(snapshot.notice, snapshot.noticeKind);
    shell.setBusy(snapshot.screen === 'play' ? null : snapshot.busy);
    const current = snapshot.status === 'ready' || (snapshot.status === 'starting' && snapshot.match) ? screens[snapshot.screen] : undefined;
    const wanted: HTMLElement[] =
      snapshot.status === 'unavailable' ? [unavailable] : current ? [current.root] : snapshot.status === 'starting' ? [starting] : [];
    if (wanted.length !== stage.children.length || wanted.some((el, i) => stage.children[i] !== el)) stage.replaceChildren(...wanted);
    current?.update(snapshot);
    if (lastScreen !== snapshot.screen) {
      lastScreen = snapshot.screen;
      document.title = `${config.name} · ${snapshot.screen === 'play' ? 'Play' : snapshot.screen === 'lobby' ? 'Lobby' : snapshot.screen === 'player' ? 'Player' : 'Fund a friend'}`;
    }
  };
  const stopRender = session.subscribe(render);
  render();

  return () => {
    stopRender();
    stopLog();
    play.dispose();
    session.dispose();
  };
}

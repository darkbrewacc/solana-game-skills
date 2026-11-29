// The frame around every screen: the network banner (always visible, it says what kind of money
// is involved), the top bar with the game's mark and navigation, the footer, and the dialog that
// switches mode.

import type { GameConfig } from '../config/game-config';
import type { ModeName, Screen } from '../modes/session';
import { h, setText } from './dom';
import { gameMark } from './glyphs';

export const MODE_LABELS: Record<ModeName, { banner: string; summary: string }> = {
  practice: { banner: 'Practice — no blockchain', summary: 'Play the bot in this browser. No wallet, nothing to sign.' },
  local: {
    banner: 'Local test chain — fake money',
    summary: 'Every move is saved on a test blockchain running on this computer. Start it with npm run chain.',
  },
  devnet: {
    banner: 'Devnet — test money',
    summary: "Solana's public practice network. Test SOL has no value; a friend funds your guest player.",
  },
};

const SCREEN_LABELS: Record<Screen, string> = { play: 'Play', lobby: 'Lobby', player: 'Player', fund: 'Fund a friend' };

export interface ShellOptions {
  readonly config: GameConfig;
  readonly mode: ModeName;
  readonly modes: readonly ModeName[];
  readonly onScreen: (screen: Screen) => void;
  readonly onMode: (mode: ModeName) => void;
}

export interface Shell {
  readonly root: HTMLElement;
  readonly main: HTMLElement;
  readonly notice: HTMLElement;
  /** A polite live region for short spoken updates (cursor square, timer warnings). */
  readonly announcer: HTMLElement;
  setScreens(screens: readonly Screen[], current: Screen): void;
  setChainHost(host: string | null): void;
  setNotice(text: string | null, kind: 'info' | 'problem'): void;
  /** What is in flight on screens without their own progress line ("Opening a match…"). */
  setBusy(text: string | null): void;
  announce(text: string): void;
}

export function createShell(options: ShellOptions): Shell {
  const { config, mode } = options;

  const bannerHost = h('span', { className: 'banner__host' });
  const switchButton = h('button', {
    className: 'banner__switch',
    text: 'Switch mode',
    attrs: { type: 'button', 'aria-haspopup': 'dialog' },
  });
  const banner = h(
    'div',
    { className: `banner banner--${mode}` },
    h('div', { className: 'banner__inner' }, h('p', { className: 'banner__text' }, h('strong', { text: MODE_LABELS[mode].banner }), bannerHost), switchButton),
  );

  const nav = h('nav', { className: 'nav', attrs: { 'aria-label': 'Screens' } });
  const topbar = h(
    'header',
    { className: 'topbar' },
    h(
      'div',
      { className: 'topbar__inner' },
      h('a', { className: 'brand', attrs: { href: './', 'aria-label': `${config.name} home` } }, gameMark(config.pieces.x.shape, config.pieces.o.shape), h('span', { className: 'brand__name', text: config.name })),
      nav,
    ),
  );

  // Always in the page (empty when there is nothing to say), so screen readers hear each new notice.
  const notice = h('p', { className: 'notice', attrs: { role: 'status' } });
  // Progress words while a transaction runs; the move log announces the result.
  const busy = h('p', { className: 'busy-line' });
  busy.hidden = true;
  const main = h('main', { id: 'main', className: 'page', attrs: { tabindex: '-1' } }, notice, busy);
  const announcer = h('p', { className: 'visually-hidden', attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } });

  const footer = h(
    'footer',
    { className: 'footer' },
    h(
      'div',
      { className: 'footer__inner' },
      h('p', { className: 'footer__safety', text: 'We never DM you or ask for your seed phrase.' }),
      h('p', { className: 'footer__about', text: `${config.name} is an original game. Pieces and board are drawn in code.` }),
    ),
  );

  // Mode dialog (native <dialog>: Escape closes it and focus returns to the button).
  const dialogList = h('div', { className: 'mode-list' });
  const closeButton = h('button', { className: 'button button--text', text: 'Close', attrs: { type: 'button' } });
  const dialog = h(
    'dialog',
    { className: 'dialog', attrs: { 'aria-labelledby': 'mode-title' } },
    h('h2', { id: 'mode-title', className: 'dialog__title', text: 'Choose how to play' }),
    dialogList,
    h('div', { className: 'dialog__foot' }, closeButton),
  );
  for (const m of ['practice', 'local', 'devnet'] as const) {
    const available = options.modes.includes(m);
    const current = m === mode;
    const button = h(
      'button',
      {
        className: `mode-option${current ? ' is-current' : ''}`,
        attrs: { type: 'button', 'aria-current': current ? 'true' : null, disabled: !available },
        on: { click: () => (current ? dialog.close() : options.onMode(m)) },
      },
      h('span', { className: 'mode-option__name', text: MODE_LABELS[m].banner }),
      h('span', { className: 'mode-option__summary', text: available ? MODE_LABELS[m].summary : 'Not part of this build.' }),
    );
    dialogList.append(button);
  }
  switchButton.addEventListener('click', () => dialog.showModal());
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => switchButton.focus());

  const skip = h('a', { className: 'skip-link', text: 'Skip to the game', attrs: { href: '#main' } });
  const root = h('div', { className: 'app' }, skip, banner, topbar, main, footer, dialog, announcer);

  let lastAnnouncement = '';
  return {
    root,
    main,
    notice,
    announcer,
    setScreens(screens, current) {
      const links = screens.filter((s) => s !== 'fund' || current === 'fund');
      const key = links.join(',');
      if (nav.dataset.key !== key) {
        // Rebuild only when the set of screens changes, so a focused link keeps its focus.
        nav.dataset.key = key;
        nav.replaceChildren(
          ...links.map((screen) =>
            h('button', { className: 'nav__link', text: SCREEN_LABELS[screen], attrs: { type: 'button', 'data-screen': screen }, on: { click: () => options.onScreen(screen) } }),
          ),
        );
      }
      nav.hidden = links.length < 2;
      for (const child of Array.from(nav.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (child.dataset.screen === current) child.setAttribute('aria-current', 'page');
        else child.removeAttribute('aria-current');
      }
    },
    setChainHost(host) {
      setText(bannerHost, host ? ` · ${host}` : '');
    },
    setBusy(text) {
      busy.hidden = !text;
      setText(busy, text ?? '');
    },
    setNotice(text, kind) {
      notice.className = `notice notice--${kind}`;
      setText(notice, text ?? '');
    },
    announce(text) {
      // Repeat announcements still need a change to be read again.
      const next = text === lastAnnouncement ? `${text} ` : text;
      lastAnnouncement = next;
      announcer.textContent = next;
    },
  };
}

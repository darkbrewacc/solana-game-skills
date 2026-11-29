// The move log: the session's plain-English lines in an aria-live list, so screen-reader players
// hear each move once ("Saved on chain: X placed a ring at C4 (fee paid in test SOL)").

import type { SessionLogEntry } from '../modes/session';
import { h } from './dom';
import { shortAddress } from './format';

const KEEP = 80;

export class LogView {
  readonly root: HTMLOListElement;
  private readonly devnet: boolean;

  constructor(devnet: boolean) {
    this.devnet = devnet;
    this.root = h('ol', {
      className: 'log',
      attrs: { role: 'log', 'aria-live': 'polite', 'aria-relevant': 'additions', 'aria-label': 'Move log' },
    });
  }

  add(entry: SessionLogEntry): void {
    const item = h('li', { className: `log__item log__item--${entry.kind}` }, h('span', { className: 'log__text', text: entry.text }));
    if (entry.signature && this.devnet) {
      item.append(
        ' ',
        h('a', {
          className: 'log__link',
          text: `View ${shortAddress(entry.signature)}`,
          attrs: {
            href: `https://explorer.solana.com/tx/${encodeURIComponent(entry.signature)}?cluster=devnet`,
            target: '_blank',
            rel: 'noopener noreferrer',
            'aria-label': 'View this transaction on the devnet explorer (opens a new tab)',
          },
        }),
      );
    }
    this.root.append(item);
    while (this.root.children.length > KEEP) this.root.firstElementChild?.remove();
    // Keep the newest line in view without moving the page.
    const scroller = this.root.parentElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }
}

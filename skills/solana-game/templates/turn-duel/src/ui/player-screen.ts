// The player screen (chain modes) and the devnet "fund a friend" page.
//
// local:  the test player this browser made for itself, its fake SOL and a top-up button.
// devnet: join as a guest (a test key in this browser) or use a Wallet Standard wallet. A guest
//         shows a link and a QR code that carry only its public address, for the person who
//         shared the game to open and send test SOL ("fund a friend"). No faucet is involved.

import type { GameSession, SessionSnapshot } from '../modes/session';
import { h, setText, svg, syncButtons, type ButtonSpec } from './dom';
import { formatSol, shortAddress } from './format';
import { encodeQr, qrPath } from './qr';

export class PlayerScreen {
  readonly root: HTMLElement;
  private readonly session: GameSession;
  private readonly announce: (text: string) => void;
  private readonly title = h('h1', { id: 'player-title', className: 'title' });
  private readonly meta = h('p', { className: 'meta' });
  private readonly facts = h('dl', { className: 'facts' });
  private readonly actions = h('div', { className: 'actions' });
  private readonly wallets = h('div', { className: 'wallet-list' });
  private readonly walletCard: HTMLElement;
  private readonly fundCard: HTMLElement;
  private readonly fundLink = h('input', { className: 'link-field', attrs: { type: 'text', readonly: true, 'aria-label': 'Fund-a-friend link' } });
  private readonly qr = h('div', { className: 'qr' });
  private qrText = '';

  constructor(session: GameSession, announce: (text: string) => void) {
    this.session = session;
    this.announce = announce;
    const copy = h('button', {
      className: 'button button--secondary',
      text: 'Copy link',
      attrs: { type: 'button' },
      on: { click: () => void this.copyFundLink() },
    });
    this.fundCard = h(
      'section',
      { className: 'card fund-card', attrs: { 'aria-labelledby': 'fund-title' } },
      h('h2', { id: 'fund-title', className: 'card-title', text: 'Fund a friend' }),
      h('p', { className: 'meta', text: 'Send this to the person who shared the game. It holds only your public address; they open it and send you test SOL.' }),
      h('div', { className: 'link-row' }, this.fundLink, copy),
      this.qr,
      h('p', { className: 'fine', text: 'Private windows and clearing site data remove this guest. It only ever holds test SOL.' }),
    );
    this.walletCard = h(
      'section',
      { className: 'card', attrs: { 'aria-labelledby': 'wallet-title' } },
      h('h2', { id: 'wallet-title', className: 'card-title', text: 'Use my wallet (Devnet)' }),
      h('p', { className: 'meta', text: 'Wallets this page found. Set the wallet to Devnet; the game refuses to send on any other network.' }),
      this.wallets,
    );
    this.root = h(
      'section',
      { className: 'screen screen--player', attrs: { 'aria-labelledby': 'player-title' } },
      h('div', { className: 'title-row' }, h('div', {}, this.title, this.meta), this.actions),
      h('div', { className: 'player-grid' }, h('section', { className: 'card', attrs: { 'aria-label': 'Player details' } }, this.facts), this.fundCard, this.walletCard),
    );
  }

  update(snapshot: SessionSnapshot): void {
    const player = snapshot.player;
    const devnet = snapshot.mode === 'devnet';
    const busy = snapshot.busy !== null || snapshot.status !== 'ready';
    const kind = player?.kind ?? 'none';

    setText(this.title, kind === 'wallet' ? 'Your wallet' : kind === 'guest' ? 'Guest player' : kind === 'burner' ? 'Your test player' : 'Choose a player');
    setText(
      this.meta,
      kind === 'burner'
        ? 'A test key this browser made for itself. localhost and 127.0.0.1 keep separate keys, so two windows are two players.'
        : kind === 'guest'
          ? 'A test key kept in this browser. It holds only test SOL.'
          : kind === 'wallet'
            ? 'Your own wallet, set to Devnet. It asks you to approve each move.'
            : 'Join as a guest to play right away, or connect your own wallet set to Devnet.',
    );

    const rows: Array<[string, string]> = [];
    if (player?.address) {
      rows.push(['Address', player.address]);
      rows.push(['Balance', player.balance === null ? 'Checking…' : `${formatSol(player.balance)} test SOL${snapshot.mode === 'local' ? ' (fake money)' : ''}`]);
      rows.push(['Player list', player.registered ? 'Joined' : 'Not yet (it happens on your first match)']);
      if (player.walletName) rows.push(['Wallet', player.walletName]);
      if (devnet && player.suggestedFunding !== null) rows.push(['Enough for a few matches', `about ${formatSol(player.suggestedFunding)} test SOL`]);
    }
    this.facts.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { className: k === 'Address' ? 'mono-ok' : '', text: v })]));
    this.facts.parentElement!.hidden = rows.length === 0;

    const buttons: ButtonSpec[] = [];
    if (snapshot.mode === 'local' && player?.address) {
      buttons.push({ key: 'topup', label: 'Get more test SOL', kind: 'secondary', disabled: busy, onClick: () => void this.session.playerAction({ kind: 'topUp' }) });
    }
    if (devnet && kind === 'none') {
      buttons.push({ key: 'guest', label: 'Join as a guest', kind: 'primary', disabled: busy, onClick: () => void this.session.playerAction({ kind: 'createGuest' }) });
    }
    if (devnet && kind === 'guest') {
      buttons.push({ key: 'forget', label: 'Forget this guest', kind: 'danger', disabled: busy, onClick: () => void this.session.playerAction({ kind: 'forgetGuest' }) });
    }
    if (devnet && kind === 'wallet') {
      buttons.push({ key: 'disconnect', label: 'Disconnect', kind: 'secondary', disabled: busy, onClick: () => void this.session.playerAction({ kind: 'disconnectWallet' }) });
    }
    if (player?.address) buttons.push({ key: 'refresh', label: 'Refresh balance', kind: 'text', disabled: busy, onClick: () => void this.session.playerAction({ kind: 'refresh' }) });
    syncButtons(this.actions, buttons);

    this.fundCard.hidden = !(devnet && kind === 'guest' && player?.fundUrl);
    if (player?.fundUrl && this.qrText !== player.fundUrl) {
      this.qrText = player.fundUrl;
      this.fundLink.value = player.fundUrl;
      this.renderQr(player.fundUrl);
    }

    this.walletCard.hidden = !devnet || kind === 'wallet';
    const found = player?.wallets ?? [];
    if (found.length === 0) {
      this.wallets.replaceChildren(h('p', { className: 'fine', text: 'No wallet found on this page. On a phone, open the game inside your wallet app, or play as a guest.' }));
    } else {
      syncButtons(
        this.wallets,
        found.map((name) => ({ key: name, label: `Connect ${name}`, kind: 'secondary' as const, disabled: busy, onClick: () => void this.session.playerAction({ kind: 'connectWallet', name }) })),
      );
    }
  }

  private renderQr(text: string): void {
    try {
      const code = encodeQr(text, 'M');
      const size = code.size + 8;
      const picture = svg(
        'svg',
        { viewBox: `0 0 ${size} ${size}`, class: 'qr__svg', role: 'img', 'aria-label': 'QR code of the fund-a-friend link', 'shape-rendering': 'crispEdges' },
        svg('rect', { width: size, height: size, fill: '#ffffff' }),
        svg('path', { d: qrPath(code), fill: '#000000' }),
      );
      this.qr.replaceChildren(picture);
    } catch {
      this.qr.replaceChildren(h('p', { className: 'fine', text: 'This link is too long for a QR code. Copy the link instead.' }));
    }
  }

  private async copyFundLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.fundLink.value);
      this.announce('Link copied.');
    } catch {
      this.fundLink.select();
      this.announce('Select the link and copy it.');
    }
  }
}

/** The devnet host's page: send test SOL to the guest in the link (?fund=<address>). */
export class FundScreen {
  readonly root: HTMLElement;
  private readonly session: GameSession;
  private readonly lines = h('dl', { className: 'facts' });
  private readonly status = h('p', { className: 'meta' });
  private readonly actions = h('div', { className: 'actions' });

  constructor(session: GameSession) {
    this.session = session;
    this.root = h(
      'section',
      { className: 'screen screen--fund', attrs: { 'aria-labelledby': 'fund-page-title' } },
      h('div', { className: 'title-row' }, h('div', {}, h('h1', { id: 'fund-page-title', className: 'title', text: 'Send test SOL to a friend' }), h('p', { className: 'meta', text: 'Devnet only. Test SOL has no value. Fund people you know.' })), this.actions),
      h('section', { className: 'card', attrs: { 'aria-label': 'Transfer' } }, this.lines, this.status),
    );
  }

  update(snapshot: SessionSnapshot): void {
    const fund = snapshot.fund;
    if (!fund) return;
    const rows: Array<[string, string]> = [
      ['To', fund.recipient],
      ['Their balance', fund.recipientBalance === null ? 'Checking…' : `${formatSol(fund.recipientBalance)} test SOL`],
      ['Amount', fund.amount === null ? 'Working it out from live rent and fees…' : `${formatSol(fund.amount)} test SOL`],
    ];
    this.lines.replaceChildren(...rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })]));
    setText(this.status, fund.sent ? 'Sent. Your friend’s screen updates within a few seconds.' : (fund.problem ?? 'This sends test SOL from your player on this page.'));
    const label = fund.amount === null ? 'Send test SOL' : `Send ${formatSol(fund.amount)} test SOL to ${shortAddress(fund.recipient)}`;
    syncButtons(this.actions, [
      { key: 'send', label, kind: 'primary', disabled: !fund.canSend, onClick: () => void this.session.playerAction({ kind: 'sendFunding' }) },
      { key: 'player', label: 'Your player', kind: 'secondary', onClick: () => this.session.showScreen('player') },
    ]);
  }
}

// The lobby (chain modes): create a match, play the bot on chain, join an open match, and resume
// or close your own matches. Open matches come from getProgramAccounts, filtered by the game's
// settings account and the "waiting" status (src/kernel/program.ts).

import type { GameSession, LobbyRow, SessionSnapshot } from '../modes/session';
import { h, setText, syncButtons, type ButtonSpec } from './dom';
import { ago, formatClock, formatSol, shortAddress } from './format';

const ROW_ACTION_LABELS: Record<LobbyRow['actions'][number], string> = { join: 'Join', open: 'Open', cancel: 'Cancel', close: 'Close' };

export class LobbyScreen {
  readonly root: HTMLElement;
  private readonly session: GameSession;
  private readonly meta = h('p', { className: 'meta' });
  private readonly actions = h('div', { className: 'actions' });
  private readonly playerLine = h('p', { className: 'player-line__text' });
  private readonly playerActions = h('div', { className: 'actions actions--compact' });
  private readonly openList = h('ul', { className: 'rows', attrs: { 'aria-labelledby': 'open-title' } });
  private readonly mineList = h('ul', { className: 'rows', attrs: { 'aria-labelledby': 'mine-title' } });
  private readonly openCount = h('span', { className: 'count' });
  private readonly mineCount = h('span', { className: 'count' });
  private readonly status = h('p', { className: 'list-status' });

  constructor(session: GameSession) {
    this.session = session;
    this.root = h(
      'section',
      { className: 'screen screen--lobby', attrs: { 'aria-labelledby': 'lobby-title' } },
      h('div', { className: 'title-row' }, h('div', {}, h('h1', { id: 'lobby-title', className: 'title', text: 'Lobby' }), this.meta), this.actions),
      h('div', { className: 'card player-line' }, this.playerLine, this.playerActions),
      this.status,
      h('div', { className: 'lobby-grid' },
        h('section', { className: 'card list-card', attrs: { 'aria-labelledby': 'open-title' } }, h('h2', { id: 'open-title', className: 'card-title' }, 'Open matches', this.openCount), this.openList),
        h('section', { className: 'card list-card', attrs: { 'aria-labelledby': 'mine-title' } }, h('h2', { id: 'mine-title', className: 'card-title' }, 'Your matches', this.mineCount), this.mineList),
      ),
    );
  }

  update(snapshot: SessionSnapshot): void {
    const lobby = snapshot.lobby;
    const player = snapshot.player;
    const where = snapshot.mode === 'local' ? 'the local test chain' : 'devnet';
    setText(this.meta, snapshot.chainHost ? `Matches on ${where} at ${snapshot.chainHost}.` : `Matches on ${where}.`);

    const busy = snapshot.busy !== null || snapshot.status !== 'ready';
    const buttons: ButtonSpec[] = [
      { key: 'create', label: 'Create a match', kind: 'primary', disabled: busy || lobby?.paused === true, onClick: () => void this.session.playerAction({ kind: 'createMatch' }) },
    ];
    if (snapshot.mode === 'local') {
      buttons.push({ key: 'bot', label: 'Play the bot on chain', kind: 'secondary', disabled: busy || lobby?.paused === true, onClick: () => void this.session.playerAction({ kind: 'playBotOnChain' }) });
    }
    syncButtons(this.actions, buttons);

    if (player?.address) {
      const balance = player.balance === null ? 'checking balance' : `${formatSol(player.balance)} test SOL`;
      const who = player.kind === 'wallet' ? `Your wallet ${shortAddress(player.address)}` : player.kind === 'guest' ? `Guest ${shortAddress(player.address)}` : `Your test player ${shortAddress(player.address)}`;
      setText(this.playerLine, `${who} · ${balance}${player.registered ? '' : ' · not on the player list yet'}`);
    } else {
      setText(this.playerLine, snapshot.mode === 'devnet' ? 'No player yet. Join as a guest or connect a wallet to play.' : 'Loading your test player…');
    }
    syncButtons(this.playerActions, [{ key: 'player', label: player?.address ? 'Player details' : 'Set up a player', kind: 'secondary', onClick: () => this.session.showScreen('player') }]);

    if (lobby?.paused) setText(this.status, 'New matches are paused by the game owner. Running matches carry on.');
    else if (lobby?.error) setText(this.status, lobby.error);
    else if (lobby?.loading) setText(this.status, 'Loading matches…');
    else setText(this.status, '');
    this.status.hidden = this.status.textContent === '';

    this.renderRows(this.openList, lobby?.open ?? [], snapshot, 'No open matches right now. Create one and send the invite link to a friend.');
    this.renderRows(this.mineList, lobby?.mine ?? [], snapshot, "You haven't created or joined a match on this chain yet.");
    setText(this.openCount, ` (${lobby?.open.length ?? 0})`);
    setText(this.mineCount, ` (${lobby?.mine.length ?? 0})`);
  }

  private renderRows(list: HTMLElement, rows: readonly LobbyRow[], snapshot: SessionSnapshot, empty: string): void {
    const now = this.session.now();
    const busy = snapshot.busy !== null;
    // Rebuild only when something a player can see changed, so a button is never swapped out
    // under a finger or a mouse in the middle of a click.
    const signature = JSON.stringify([busy, rows.map((r) => [r.match, r.phase, r.result, r.actions, ago(r.createdAt, now)])]);
    if (list.dataset.signature === signature) return;
    list.dataset.signature = signature;
    const focusedKey = (document.activeElement as HTMLElement | null)?.dataset?.rowAction ?? null;
    if (rows.length === 0) {
      list.replaceChildren(h('li', { className: 'rows__empty', text: empty }));
      return;
    }
    let toFocus: HTMLElement | null = null;
    const items = rows.map((row) => {
      const who = row.createdByYou ? 'You' : shortAddress(row.creator);
      const state =
        row.phase === 'waiting' ? 'waiting for a player' : row.phase === 'active' ? 'in play' : row.phase === 'revealing' ? 'coin flip' : row.result === 'Draw' ? 'draw' : row.result === 'Cancelled' ? 'cancelled' : 'finished';
      const buttons = h('div', { className: 'row__actions' });
      for (const action of row.actions) {
        const key = `${action}:${row.match}`;
        const button = h('button', {
          className: `button ${action === 'join' ? 'button--primary' : action === 'cancel' ? 'button--danger' : 'button--secondary'} button--small`,
          text: ROW_ACTION_LABELS[action],
          attrs: { type: 'button', 'data-row-action': key, 'aria-label': `${ROW_ACTION_LABELS[action]} the match created by ${row.createdByYou ? 'you' : shortAddress(row.creator)} ${ago(row.createdAt, now)}`, disabled: busy },
          on: { click: () => void this.session.lobbyAction(action, row.match) },
        });
        if (key === focusedKey) toFocus = button;
        buttons.append(button);
      }
      return h(
        'li',
        { className: 'row' },
        h(
          'div',
          { className: 'row__text' },
          h('p', { className: 'row__title', text: `${who} · ${state}` }),
          h('p', { className: 'row__meta', text: `${row.boardW} × ${row.boardH}, ${row.winLen} in a row · ${formatClock(row.turnSeconds)} turns · ${ago(row.createdAt, now)}` }),
        ),
        buttons,
      );
    });
    list.replaceChildren(...items);
    (toFocus as HTMLElement | null)?.focus();
  }
}

// The match screen: the match header, the board card (whose move, the clock, the board) and the
// side column (players and the move log). The board itself is the Phaser canvas in
// src/game/board-view.ts; everything around it is real DOM, so it is focusable and readable.

import type { GameConfig } from '../config/game-config';
import { BoardView } from '../game/board-view';
import { readBoardTheme } from '../game/theme';
import type { GameSession, MatchAction, MatchView, PieceLetter, SeatView, SessionSnapshot } from '../modes/session';
import { Countdown } from './countdown';
import { h, setText, syncButtons, type ButtonSpec } from './dom';
import { formatClock, shortAddress, squareName } from './format';
import { pieceGlyph } from './glyphs';
import type { LogView } from './log-view';

export interface PlayScreenOptions {
  readonly config: GameConfig;
  readonly session: GameSession;
  readonly log: LogView;
  readonly announce: (text: string) => void;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
}

export class PlayScreen {
  readonly root: HTMLElement;
  private readonly options: PlayScreenOptions;
  private readonly title = h('h1', { id: 'play-title', className: 'title' });
  private readonly meta = h('p', { className: 'meta' });
  private readonly actions = h('div', { className: 'actions' });
  private readonly turnLine = h('p', { id: 'turn-line', className: 'turn-line' });
  private readonly note = h('p', { className: 'turn-note' });
  private readonly clockRoot = h('div', { className: 'clock', attrs: { role: 'timer', 'aria-live': 'off' } });
  private readonly clockLabel = h('span', { className: 'clock__label' });
  private readonly clockFigure = h('span', { className: 'clock__figure' });
  private readonly clockBar = h('div', { className: 'clock-bar', attrs: { 'aria-hidden': 'true' } });
  private readonly clockFill = h('span', { className: 'clock-bar__fill' });
  private readonly boardHost: HTMLElement;
  private readonly placeHere: HTMLButtonElement;
  private readonly seats = h('ul', { className: 'seats' });
  private readonly empty: HTMLElement;
  private readonly content: HTMLElement;
  private readonly countdown: Countdown;
  private readonly board: BoardView;
  private lastKey = '';
  private lastMoves = -1;
  /** A button that needs a second press to confirm (resign, cancel), and when the offer ends. */
  private confirming: { action: MatchAction; until: number } | null = null;
  private lastSnapshot: SessionSnapshot | null = null;
  private selectMode = false;
  private current: MatchView | null = null;

  constructor(options: PlayScreenOptions) {
    this.options = options;
    const { config } = options;
    this.clockRoot.append(this.clockLabel, this.clockFigure);
    this.clockBar.append(this.clockFill);

    const colLabels = h('div', { className: 'board-cols', attrs: { 'aria-hidden': 'true' } });
    const rowLabels = h('div', { className: 'board-rows', attrs: { 'aria-hidden': 'true' } });
    this.boardHost = h('div', {
      className: 'board',
      attrs: { tabindex: '0', role: 'application', 'aria-roledescription': 'game board', 'aria-describedby': 'board-help turn-line' },
    });
    const slot = h('div', { className: 'board-slot' }, this.boardHost);
    const frame = h('div', { className: 'board-frame' }, h('div', { className: 'board-corner' }), colLabels, rowLabels, slot);

    this.placeHere = h('button', { className: 'button button--primary place-here', text: 'Place here', attrs: { type: 'button' } });
    this.placeHere.hidden = true;
    this.placeHere.addEventListener('click', () => this.board.placeAtCursor());
    const readBoard = h('button', {
      className: 'button button--secondary',
      text: 'Read the board',
      attrs: { type: 'button' },
      on: { click: () => this.readBoard() },
    });

    const help = h('p', { id: 'board-help', className: 'board-help' });
    help.textContent = `Arrow keys move the cursor and Enter or Space places a piece. Columns are letters from the left, rows are numbers from the top.`;

    const header = h('div', { className: 'card match-header' }, h('div', { className: 'match-header__text' }, this.title, this.meta), this.actions);
    const boardCard = h(
      'section',
      { className: 'card board-card', attrs: { 'aria-labelledby': 'turn-line' } },
      h('div', { className: 'board-card__head' }, h('div', { className: 'board-card__status' }, this.turnLine, this.note), this.clockRoot),
      this.clockBar,
      frame,
      h('div', { className: 'board-tools' }, this.placeHere, readBoard),
      help,
    );
    const players = h('section', { className: 'card side-card', attrs: { 'aria-labelledby': 'players-title' } }, h('h2', { id: 'players-title', className: 'card-title', text: 'Players' }), this.seats);
    const logCard = h(
      'section',
      { className: 'card side-card log-card', attrs: { 'aria-labelledby': 'log-title' } },
      h('h2', { id: 'log-title', className: 'card-title', text: 'Moves' }),
      h('div', { className: 'log-scroll' }, options.log.root),
    );

    this.empty = h(
      'div',
      { className: 'card empty-state' },
      h('h1', { className: 'title', text: 'No match open' }),
      h('p', { className: 'meta', text: 'Open the lobby to create a match or join one.' }),
      h('div', { className: 'actions' }, h('button', { className: 'button button--primary', text: 'Go to the lobby', attrs: { type: 'button' }, on: { click: () => options.session.showScreen('lobby') } })),
    );
    this.empty.hidden = true;
    this.content = h('div', { className: 'play' }, header, h('div', { className: 'play-grid' }, boardCard, h('div', { className: 'side' }, players, logCard)));
    this.root = h('section', { className: 'screen screen--play', attrs: { 'aria-labelledby': 'play-title' } }, this.content, this.empty);

    this.countdown = new Countdown(
      { figure: this.clockFigure, label: this.clockLabel, bar: this.clockBar, fill: this.clockFill, root: this.clockRoot },
      () => options.session.now(),
      options.announce,
      () => {
        const whose = this.current ? this.whose(this.current) : 'the turn';
        options.announce(`Time is up on ${whose}.`);
      },
    );

    this.board = new BoardView({
      host: this.boardHost,
      colLabels,
      rowLabels,
      theme: readBoardTheme(config.pieces),
      onPlace: (x, y) => void options.session.place(x, y),
      announce: options.announce,
      onSelectMode: (selectMode) => {
        this.selectMode = selectMode;
        this.updatePlaceHere();
      },
      describe: (x, y, value) => `${squareName(x, y)}, ${value === 1 ? config.pieces.x.name : value === 2 ? config.pieces.o.name : 'empty'}`,
    });
  }

  update(snapshot: SessionSnapshot): void {
    this.lastSnapshot = snapshot;
    const match = snapshot.match;
    this.current = match;
    this.content.hidden = !match;
    this.empty.hidden = !!match || snapshot.status === 'starting';
    if (!match) {
      this.countdown.set(null);
      return;
    }
    const { config } = this.options;
    const yours = match.you === 'X' ? config.pieces.x.name : match.you === 'O' ? config.pieces.o.name : null;

    setText(this.title, match.key.startsWith('practice-') ? match.title : `${match.title} ${shortAddress(match.key)}`);
    const parts = [`${match.boardW} × ${match.boardH} board`, `${match.winLen} in a row`, `${formatClock(match.turnSeconds)} per turn`];
    if (yours) parts.push(`you play the ${yours}s`);
    setText(this.meta, parts.join(' · '));

    setText(this.turnLine, this.turnText(match));
    setText(this.note, snapshot.busy ?? match.note ?? '');
    this.note.classList.toggle('is-busy', snapshot.busy !== null);
    this.boardHost.setAttribute('aria-label', `Game board, ${match.boardW} columns by ${match.boardH} rows. ${this.turnText(match)}.`);

    syncButtons(this.actions, this.buttons(match, snapshot));
    this.renderSeats(match);

    const animate = this.lastKey === match.key && match.moveCount === this.lastMoves + 1;
    this.lastKey = match.key;
    this.lastMoves = match.moveCount;
    this.board.update(
      {
        cols: match.boardW,
        rows: match.boardH,
        board: match.board,
        lastMove: match.lastMove,
        winLine: match.winLine,
        canPlace: match.canPlace,
        yourPiece: match.you === 'X' ? 1 : match.you === 'O' ? 2 : null,
      },
      animate,
    );
    this.updatePlaceHere();

    this.countdown.set(
      match.deadline === null
        ? null
        : { turnKey: `${match.key}:${match.moveCount}:${match.phase}`, deadline: match.deadline, turnSeconds: match.turnSeconds, whose: this.whose(match), yours: match.turn === match.you && match.you !== null },
    );
  }

  private rerender(): void {
    if (this.lastSnapshot) this.update(this.lastSnapshot);
  }

  /** Moves keyboard focus to the board (after a new game starts, for example). */
  focusBoard(): void {
    this.board.focus();
  }

  dispose(): void {
    this.countdown.dispose();
    this.board.destroy();
  }

  // ---------------------------------------------------------------------------------------------

  private seatFor(match: MatchView, piece: PieceLetter): SeatView | null {
    return piece === 'X' ? match.seats.X : match.seats.O;
  }

  private whose(match: MatchView): string {
    if (match.phase === 'revealing') return 'the coin flip';
    if (!match.turn) return 'the turn';
    if (match.turn === match.you) return 'your turn';
    const seat = this.seatFor(match, match.turn);
    if (seat?.name === 'Bot') return "the bot's turn";
    return match.you ? "the other player's turn" : `${match.turn}'s turn`;
  }

  private turnText(match: MatchView): string {
    const { config } = this.options;
    if (match.phase === 'waiting') return 'Waiting for a player';
    if (match.phase === 'revealing') return 'Coin flip';
    if (match.phase === 'over') {
      if (match.result === 'Draw') return 'Draw';
      if (match.result === 'Cancelled') return 'Cancelled';
      const winner: PieceLetter = match.result === 'XWon' ? 'X' : 'O';
      if (match.you) return winner === match.you ? 'You won' : 'You lost';
      return `${winner === 'X' ? config.pieces.x.name : config.pieces.o.name}s won`;
    }
    if (match.turn === match.you) return 'Your move';
    const seat = match.turn ? this.seatFor(match, match.turn) : null;
    if (seat?.name === 'Bot') return "Bot's move";
    if (match.you) return "Other player's move";
    return `${match.turn === 'X' ? config.pieces.x.name : config.pieces.o.name} to move`;
  }

  private buttons(match: MatchView, snapshot: SessionSnapshot): ButtonSpec[] {
    const practice = snapshot.mode === 'practice';
    const busy = snapshot.busy !== null;
    const labels: Record<MatchAction, string> = {
      newGame: practice ? 'New game' : 'New match',
      resign: 'Resign',
      claimTimeout: 'Claim the win',
      closeMatch: 'Close match',
      cancelMatch: 'Cancel match',
      joinMatch: 'Join this match',
      playBot: 'Let the bot join',
      copyInvite: 'Copy invite link',
      backToLobby: 'Lobby',
    };
    const primaryOrder: MatchAction[] = ['claimTimeout', 'joinMatch', 'newGame', 'copyInvite'];
    const primary = primaryOrder.find((a) => match.actions.includes(a) && (a !== 'newGame' || match.phase === 'over'));
    const needsConfirm = (action: MatchAction) => action === 'resign' || action === 'cancelMatch';
    const confirming = this.confirming && this.confirming.until > Date.now() ? this.confirming.action : null;
    return match.actions.map((action) => ({
      key: action,
      label: confirming === action ? (action === 'resign' ? 'Yes, resign' : 'Yes, cancel it') : labels[action],
      kind: action === primary ? 'primary' : action === 'backToLobby' ? 'text' : needsConfirm(action) ? 'danger' : 'secondary',
      disabled: busy && action !== 'backToLobby' && action !== 'copyInvite',
      onClick: () => {
        // Losing a match takes two presses: the first asks, the second (within 8 seconds) does it.
        if (needsConfirm(action) && confirming !== action) {
          this.confirming = { action, until: Date.now() + 8000 };
          this.options.announce(action === 'resign' ? 'Press again to resign. The other player wins.' : 'Press again to cancel the match.');
          this.rerender();
          setTimeout(() => {
            if (this.confirming?.action === action && this.confirming.until <= Date.now()) {
              this.confirming = null;
              this.rerender();
            }
          }, 8100);
          return;
        }
        this.confirming = null;
        if (action === 'newGame' && practice) this.board.focus();
        void this.options.session.act(action);
      },
    }));
  }

  private renderSeats(match: MatchView): void {
    const { config } = this.options;
    const rows: HTMLElement[] = [];
    for (const piece of ['X', 'O'] as const) {
      const seat = this.seatFor(match, piece);
      const style = piece === 'X' ? config.pieces.x : config.pieces.o;
      const toMove = match.phase === 'active' && match.turn === piece;
      const won = (match.result === 'XWon' && piece === 'X') || (match.result === 'OWon' && piece === 'O');
      const status = toMove ? 'To move' : won ? 'Winner' : '';
      const record = seat?.record ? `${plural(seat.record.wins, 'win')} · ${plural(seat.record.losses, 'loss')} · ${plural(seat.record.draws, 'draw')}` : null;
      rows.push(
        h(
          'li',
          { className: `seat${toMove ? ' is-turn' : ''}` },
          pieceGlyph(style.shape, piece, 'glyph seat__glyph'),
          h(
            'div',
            { className: 'seat__text' },
            h('p', { className: 'seat__name' }, seat ? seat.name : 'Waiting for a player', seat?.address && seat.name !== 'You' ? h('span', { className: 'seat__address', text: ` ${shortAddress(seat.address)}` }) : null),
            h('p', { className: 'seat__meta', text: [`${style.name}s (${piece})`, record].filter(Boolean).join(' · ') }),
          ),
          status ? h('span', { className: 'seat__status', text: status }) : null,
        ),
      );
    }
    this.seats.replaceChildren(...rows);
  }

  private updatePlaceHere(): void {
    const match = this.current;
    this.placeHere.hidden = !(this.selectMode && match && match.you && match.phase === 'active');
    this.placeHere.disabled = !match?.canPlace;
  }

  private readBoard(): void {
    const match = this.current;
    if (!match) return;
    const { config } = this.options;
    const lines: string[] = [];
    for (let y = 0; y < match.boardH; y += 1) {
      const cells: string[] = [];
      for (let x = 0; x < match.boardW; x += 1) {
        const v = match.board[y * match.boardW + x] ?? 0;
        cells.push(`${String.fromCharCode(65 + x)} ${v === 1 ? config.pieces.x.name : v === 2 ? config.pieces.o.name : 'empty'}`);
      }
      lines.push(`Row ${y + 1}: ${cells.join(', ')}.`);
    }
    this.options.announce(`${this.turnText(match)}. ${lines.join(' ')}`);
  }
}

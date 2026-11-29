// Practice mode: the same rules as the program, in TypeScript, against the bot. No network, no
// wallet, nothing to sign. It imports only chain-free code (the rules, the bot and the kernel's
// plain-English log), so a practice-only build contains no chain or burner code at all.
//
// The turn timer works like the chain's: when it runs out, the other side claims the win.

import { chooseMove } from '../bot/strategy';
import type { GameConfig } from '../config/game-config';
import { findWinLine } from '../game/win-line';
import { TxLog, practiceLine, type LogEntry, type PieceNames } from '../kernel/log';
import { Game, O, X, type GameStatus } from '../rules';
import {
  Emitter,
  type GameSession,
  type MatchAction,
  type MatchView,
  type PieceLetter,
  type PlayerAction,
  type Record3,
  type Screen,
  type SessionLogEntry,
  type SessionSnapshot,
  type Square,
} from './session';

export interface PracticeTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PracticeOptions {
  readonly config: GameConfig;
  /** Milliseconds since 1970 (default Date.now). */
  readonly clock?: () => number;
  readonly timers?: PracticeTimers;
  /** How long the bot "thinks" before it moves (default 650 ms). */
  readonly botDelayMs?: number;
  /** Bot seed per game (default: random). */
  readonly seed?: () => number;
  /** Keeps the win/loss/draw tally between visits (default: none). */
  readonly storage?: SimpleStorage | null;
}

const RECORD_KEY = 'turn-duel.practice.v1.record';

const defaultTimers: PracticeTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
}

function letter(piece: number): PieceLetter {
  return piece === O ? 'O' : 'X';
}

export class PracticeSession implements GameSession {
  readonly mode = 'practice' as const;
  readonly banner = 'Practice — no blockchain';
  readonly screens: readonly Screen[] = ['play'];

  private readonly config: GameConfig;
  private readonly names: PieceNames;
  private readonly clock: () => number;
  private readonly timers: PracticeTimers;
  private readonly botDelayMs: number;
  private readonly seedFor: () => number;
  private readonly storage: SimpleStorage | null;
  private readonly log = new TxLog();
  private readonly changed = new Emitter();

  private game: Game;
  private gameNumber = 0;
  private you: PieceLetter = 'X';
  private botSeed = 1;
  private lastMove: Square | null = null;
  private deadline: number | null = null;
  private resignedBy: PieceLetter | null = null;
  private timedOut: PieceLetter | null = null;
  private record: Record3 = { wins: 0, losses: 0, draws: 0 };
  private botTimer: unknown = null;
  private clockTimer: unknown = null;
  private disposed = false;
  private notice: string | null = null;

  constructor(options: PracticeOptions) {
    this.config = options.config;
    this.names = { X: options.config.pieces.x.name, O: options.config.pieces.o.name };
    this.clock = options.clock ?? (() => Date.now());
    this.timers = options.timers ?? defaultTimers;
    this.botDelayMs = options.botDelayMs ?? 650;
    this.seedFor = options.seed ?? randomSeed;
    this.storage = options.storage ?? null;
    this.record = this.loadRecord();
    this.game = this.freshGame();
  }

  async start(): Promise<void> {
    this.newGame('X');
  }

  now(): number {
    return this.clock() / 1000;
  }

  snapshot(): SessionSnapshot {
    return {
      mode: 'practice',
      status: 'ready',
      screen: 'play',
      notice: this.notice,
      noticeKind: 'info',
      busy: null,
      match: this.matchView(),
      lobby: null,
      player: null,
      fund: null,
      chainHost: null,
    };
  }

  subscribe(listener: () => void): () => void {
    return this.changed.on(listener);
  }

  logEntries(): readonly SessionLogEntry[] {
    return this.log.entries;
  }

  onLog(listener: (entry: SessionLogEntry) => void): () => void {
    return this.log.subscribe((entry: LogEntry) => listener(entry));
  }

  showScreen(_screen: Screen): void {
    // Practice has one screen.
  }

  async place(x: number, y: number): Promise<void> {
    if (this.disposed || this.game.status !== 'Active') return;
    if (letter(this.game.turn) !== this.you) {
      this.say("It's the bot's turn. Your move comes next.");
      return;
    }
    const result = this.game.play(x, y);
    if (!result.ok) {
      this.say(result.error === 'CellTaken' ? 'That square is already taken.' : result.error === 'OffBoard' ? 'That square is off the board.' : 'This game is over. Start a new one.');
      return;
    }
    this.notice = null;
    this.afterMove({ x, y }, 'You');
  }

  async act(action: MatchAction): Promise<void> {
    if (this.disposed) return;
    if (action === 'newGame') {
      this.newGame(this.you === 'X' ? 'O' : 'X');
    } else if (action === 'resign' && this.game.status === 'Active') {
      this.resignedBy = this.you;
      this.finish(this.you === 'X' ? 'OWon' : 'XWon');
      this.log.add('info', 'You resigned. The bot wins this one.');
      this.emit();
    }
  }

  async lobbyAction(): Promise<void> {
    // No lobby in practice.
  }

  async playerAction(_action: PlayerAction): Promise<void> {
    // No player key in practice.
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTimers();
    this.changed.clear();
  }

  // ---------------------------------------------------------------------------------------------

  private freshGame(): Game {
    const { width, height, winLength } = this.config.board;
    const created = Game.create(width, height, winLength, X);
    if (!created.ok) throw new Error('The board settings in game.config.json are out of range.');
    return created.value;
  }

  private newGame(you: PieceLetter): void {
    this.cancelTimers();
    this.game = this.freshGame();
    this.gameNumber += 1;
    this.you = you;
    this.botSeed = this.seedFor();
    this.lastMove = null;
    this.resignedBy = null;
    this.timedOut = null;
    this.notice = null;
    const yours = you === 'X' ? this.names.X : this.names.O;
    this.log.add('info', `Practice game ${this.gameNumber}: you play the ${yours}s and ${you === 'X' ? 'move first' : 'the bot moves first'}.`);
    this.startClock();
    this.emit();
    this.scheduleBot();
  }

  private say(text: string): void {
    this.notice = text;
    this.emit();
  }

  private afterMove(square: Square, who: string): void {
    const piece = this.game.status === 'Active' ? letter(this.game.turn === X ? O : X) : letter(this.game.turn);
    this.lastMove = square;
    this.log.add('saved', practiceLine({ kind: 'place', piece, x: square.x, y: square.y, who }, this.names));
    if (this.game.status !== 'Active') {
      this.finish(this.game.status);
      this.log.add('info', this.resultSentence());
    } else {
      this.startClock();
      this.scheduleBot();
    }
    this.emit();
  }

  private finish(status: Exclude<GameStatus, 'Active'>): void {
    this.game.status = status;
    this.deadline = null;
    this.cancelTimers();
    if (status === 'Draw') this.record = { ...this.record, draws: this.record.draws + 1 };
    else if ((status === 'XWon') === (this.you === 'X')) this.record = { ...this.record, wins: this.record.wins + 1 };
    else this.record = { ...this.record, losses: this.record.losses + 1 };
    this.saveRecord();
  }

  private resultSentence(): string {
    const status = this.game.status;
    if (status === 'Draw') return 'A draw: the board is full and nobody lined up enough pieces.';
    const youWon = (status === 'XWon') === (this.you === 'X');
    const winner = status === 'XWon' ? this.names.X : this.names.O;
    return youWon
      ? `You won with ${this.config.board.winLength} ${winner}s in a row.`
      : `The bot won with ${this.config.board.winLength} ${winner}s in a row.`;
  }

  private startClock(): void {
    if (this.clockTimer !== null) this.timers.clearTimeout(this.clockTimer);
    const seconds = this.config.turnSeconds;
    this.deadline = Math.floor(this.clock() / 1000) + seconds;
    const turnAtStart = this.game.turn;
    const movesAtStart = this.game.moveCount;
    // One check just after the deadline: the player on the clock loses, like claim_timeout on chain.
    this.clockTimer = this.timers.setTimeout(() => {
      this.clockTimer = null;
      if (this.disposed || this.game.status !== 'Active' || this.game.turn !== turnAtStart || this.game.moveCount !== movesAtStart) return;
      const late = letter(turnAtStart);
      this.timedOut = late;
      this.finish(late === 'X' ? 'OWon' : 'XWon');
      this.log.add(
        'info',
        late === this.you ? 'Your turn timer ran out, so the bot claimed the win.' : "The bot's turn timer ran out, so you claimed the win.",
      );
      this.emit();
    }, (this.deadline - this.clock() / 1000) * 1000 + 250);
  }

  private scheduleBot(): void {
    if (this.game.status !== 'Active' || letter(this.game.turn) === this.you) return;
    if (this.botTimer !== null) this.timers.clearTimeout(this.botTimer);
    this.botTimer = this.timers.setTimeout(() => {
      this.botTimer = null;
      if (this.disposed || this.game.status !== 'Active' || letter(this.game.turn) === this.you) return;
      const move = chooseMove(this.game, { seed: this.botSeed });
      if (!move) return;
      const result = this.game.play(move.x, move.y);
      if (result.ok) this.afterMove({ x: move.x, y: move.y }, 'Bot');
    }, this.botDelayMs);
  }

  private cancelTimers(): void {
    if (this.botTimer !== null) this.timers.clearTimeout(this.botTimer);
    if (this.clockTimer !== null) this.timers.clearTimeout(this.clockTimer);
    this.botTimer = null;
    this.clockTimer = null;
  }

  private matchView(): MatchView {
    const g = this.game;
    const cells = g.boardW * g.boardH;
    const board = Array.from(g.board.slice(0, cells));
    const over = g.status !== 'Active';
    const result = over ? (g.status as Exclude<GameStatus, 'Active'>) : null;
    const turn = over ? null : letter(g.turn);
    const winLine = result === 'XWon' || result === 'OWon' ? findWinLine(board, g.boardW, g.boardH, g.winLen, this.lastMove) : null;
    const actions: MatchAction[] = over ? ['newGame'] : ['resign', 'newGame'];
    const youName = this.you === 'X' ? 'X' : 'O';
    return {
      key: `practice-${this.gameNumber}`,
      title: 'Practice against the bot',
      boardW: g.boardW,
      boardH: g.boardH,
      winLen: g.winLen,
      board,
      phase: over ? 'over' : 'active',
      result,
      turn,
      moveCount: g.moveCount,
      lastMove: this.lastMove,
      winLine,
      deadline: over ? null : this.deadline,
      turnSeconds: this.config.turnSeconds,
      you: youName,
      seats: {
        X: { piece: 'X', name: this.you === 'X' ? 'You' : 'Bot', isYou: this.you === 'X', address: null, record: this.you === 'X' ? this.record : null },
        O: { piece: 'O', name: this.you === 'O' ? 'You' : 'Bot', isYou: this.you === 'O', address: null, record: this.you === 'O' ? this.record : null },
      },
      canPlace: !over && turn === this.you,
      actions,
      inviteUrl: null,
      note: this.noteFor(over, turn),
    };
  }

  private noteFor(over: boolean, turn: PieceLetter | null): string | null {
    if (over) {
      if (this.resignedBy) return 'You resigned.';
      if (this.timedOut) return this.timedOut === this.you ? 'Your timer ran out.' : "The bot's timer ran out.";
      return this.resultSentence();
    }
    if (this.game.moveCount === 0) {
      return turn === this.you ? `Line up ${this.game.winLen} in a row: across, down or diagonally.` : 'The bot moves first this game.';
    }
    return null;
  }

  private loadRecord(): Record3 {
    try {
      const raw = this.storage?.getItem(RECORD_KEY);
      if (!raw) return { wins: 0, losses: 0, draws: 0 };
      const parsed = JSON.parse(raw) as Partial<Record3>;
      const n = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0);
      return { wins: n(parsed.wins), losses: n(parsed.losses), draws: n(parsed.draws) };
    } catch {
      return { wins: 0, losses: 0, draws: 0 };
    }
  }

  private saveRecord(): void {
    try {
      this.storage?.setItem(RECORD_KEY, JSON.stringify(this.record));
    } catch {
      // Private windows can refuse storage; the tally then lasts for this visit only.
    }
  }

  private emit(): void {
    if (!this.disposed) this.changed.emit();
  }
}

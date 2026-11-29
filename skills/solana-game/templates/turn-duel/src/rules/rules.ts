// The game rules as plain functions: a TypeScript copy of programs/turn_duel/src/rules.rs.
//
// Practice mode and the bots use this file; the program on the chain uses rules.rs. Both must
// give the same answer for every scenario in tests/vectors/rules.json. When you change a rule,
// change rules.rs, this file and the vectors together.
//
// The board is a flat array: the square at column `x`, row `y` is `board[y * boardW + x]`.
// Row 0 is the top row. Nothing here touches the network or the chain.

/** An empty square. */
export const EMPTY = 0;
/** A square taken by player X (the match creator). */
export const X = 1;
/** A square taken by player O (the player who joined). */
export const O = 2;

/** Smallest allowed board width or height. */
export const MIN_SIDE = 5;
/** Largest allowed board width or height. */
export const MAX_SIDE = 8;
/** Shortest allowed winning line. */
export const MIN_WIN_LEN = 3;
/** Longest allowed winning line (never more than the larger board side). */
export const MAX_WIN_LEN = 6;
/** Shortest allowed turn or reveal timer, in seconds. */
export const MIN_SECONDS = 15;
/** Longest allowed turn or reveal timer, in seconds. */
export const MAX_SECONDS = 3_600;
/** The board array always has room for the largest board (8 x 8). */
export const BOARD_CELLS = 64;

/** A real piece: X (1) or O (2). */
export type Piece = typeof X | typeof O;

/** Why a move or a setting was refused (the same names as `RuleError` in rules.rs). */
export type RuleError = 'BadSettings' | 'OffBoard' | 'CellTaken' | 'GameOver';

/** What a legal move led to. */
export type Outcome = 'Continue' | 'Win' | 'Draw';

/** Where a game stands, as far as the rules are concerned. */
export type GameStatus = 'Active' | 'XWon' | 'OWon' | 'Draw';

/** Either a value or the rule that refused it. */
export type RuleResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: RuleError };

/** A readable board: the game's own array or the bytes read from a match account. */
export type BoardView = ArrayLike<number>;

function ok<T>(value: T): RuleResult<T> {
  return { ok: true, value };
}

function refused<T>(error: RuleError): RuleResult<T> {
  return { ok: false, error };
}

function isWhole(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

/**
 * True when the board size and win length are allowed: each side 5 to 8, win length 3 to 6,
 * and the win length never longer than the larger side.
 */
export function settingsOk(boardW: number, boardH: number, winLen: number): boolean {
  return (
    isWhole(boardW, MIN_SIDE, MAX_SIDE) &&
    isWhole(boardH, MIN_SIDE, MAX_SIDE) &&
    isWhole(winLen, MIN_WIN_LEN, MAX_WIN_LEN) &&
    winLen <= Math.max(boardW, boardH)
  );
}

/** True when a turn or reveal timer is allowed (15 to 3,600 seconds). */
export function secondsOk(seconds: number): boolean {
  return isWhole(seconds, MIN_SECONDS, MAX_SECONDS);
}

/** The array index of square (x, y), or `null` when it is off the board. */
export function cellIndex(boardW: number, boardH: number, x: number, y: number): number | null {
  if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < boardW && y < boardH) {
    return y * boardW + x;
  }
  return null;
}

/** The other player's piece. */
export function other(piece: number): Piece {
  return piece === X ? O : X;
}

/** The four line directions: across, down, down-right and up-right. */
export const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

/** Names for `DIRECTIONS`, in the same order. */
export const DIRECTION_NAMES = ['across', 'down', 'down-right', 'up-right'] as const;

/**
 * The longest unbroken line of the piece on (x, y) in direction (dx, dy), counting both ways
 * from (x, y). Lines never wrap around the edge of the board.
 */
export function lineLength(board: BoardView, boardW: number, boardH: number, x: number, y: number, dx: number, dy: number): number {
  const start = cellIndex(boardW, boardH, x, y);
  if (start === null) return 0;
  const piece = board[start];
  if (piece === undefined || piece === EMPTY) return 0;
  let length = 1;
  for (const sign of [1, -1]) {
    let cx = x + dx * sign;
    let cy = y + dy * sign;
    while (cx >= 0 && cy >= 0 && cx < boardW && cy < boardH && board[cy * boardW + cx] === piece) {
      length += 1;
      cx += dx * sign;
      cy += dy * sign;
    }
  }
  return length;
}

/**
 * True when the piece on (x, y) is part of a line of `winLen` or more in any direction.
 * A line longer than `winLen` also wins.
 */
export function winsThrough(board: BoardView, boardW: number, boardH: number, winLen: number, x: number, y: number): boolean {
  return DIRECTIONS.some(([dx, dy]) => lineLength(board, boardW, boardH, x, y, dx, dy) >= winLen);
}

/** True when every square on the board has a piece. */
export function boardFull(board: BoardView, boardW: number, boardH: number): boolean {
  const cells = Math.min(boardW * boardH, BOARD_CELLS);
  for (let i = 0; i < cells; i += 1) {
    if (board[i] === EMPTY || board[i] === undefined) return false;
  }
  return true;
}

/**
 * Places `piece` on (x, y), then checks for a win through the new piece, then for a draw.
 * On an error the board is unchanged.
 */
export function place(
  board: Uint8Array,
  boardW: number,
  boardH: number,
  winLen: number,
  piece: number,
  x: number,
  y: number,
): RuleResult<Outcome> {
  // A bad size could index past the array, and only X and O are real pieces.
  if (!settingsOk(boardW, boardH, winLen) || (piece !== X && piece !== O) || board.length < BOARD_CELLS) {
    return refused('BadSettings');
  }
  const index = cellIndex(boardW, boardH, x, y);
  if (index === null) return refused('OffBoard');
  if (board[index] !== EMPTY) return refused('CellTaken');
  board[index] = piece;
  if (winsThrough(board, boardW, boardH, winLen, x, y)) return ok('Win');
  if (boardFull(board, boardW, boardH)) return ok('Draw');
  return ok('Continue');
}

/**
 * Coin-flip start: X moves first when the lowest bits of the first bytes of both revealed
 * secrets are equal, otherwise O moves first. Neither player alone can choose the result.
 */
export function firstMover(secretX: BoardView, secretO: BoardView): Piece {
  return (((secretX[0] ?? 0) ^ (secretO[0] ?? 0)) & 1) === 0 ? X : O;
}

/** Names a square for people: columns are letters from the left, rows are numbers from the top. "A1" is the top-left square. */
export function squareName(x: number, y: number): string {
  if (Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < 26 && y >= 0) {
    return `${String.fromCharCode(65 + x)}${y + 1}`;
  }
  return `(${x}, ${y})`;
}

/** The fields a game needs, as stored in a match account. */
export interface GameState {
  readonly board: BoardView;
  readonly boardW: number;
  readonly boardH: number;
  readonly winLen: number;
  readonly turn: number;
  readonly moveCount: number;
  readonly status: GameStatus;
}

/**
 * A whole game in memory. The program keeps the same fields in its `Match` account; practice
 * mode, the bots and the rules vectors use this.
 */
export class Game {
  readonly board: Uint8Array;
  readonly boardW: number;
  readonly boardH: number;
  readonly winLen: number;
  /** Whose move it is: `X` or `O`. */
  turn: Piece;
  moveCount: number;
  status: GameStatus;

  private constructor(state: GameState) {
    this.board = new Uint8Array(BOARD_CELLS);
    for (let i = 0; i < BOARD_CELLS; i += 1) this.board[i] = state.board[i] ?? EMPTY;
    this.boardW = state.boardW;
    this.boardH = state.boardH;
    this.winLen = state.winLen;
    this.turn = state.turn === O ? O : X;
    this.moveCount = state.moveCount;
    this.status = state.status;
  }

  /** A new game. `first` is `X` normally, or the result of `firstMover` after a coin flip. */
  static create(boardW: number, boardH: number, winLen: number, first: number = X): RuleResult<Game> {
    if (!settingsOk(boardW, boardH, winLen) || (first !== X && first !== O)) return refused('BadSettings');
    return ok(new Game({ board: new Uint8Array(BOARD_CELLS), boardW, boardH, winLen, turn: first, moveCount: 0, status: 'Active' }));
  }

  /** Rebuilds a game from saved fields, for example a match read from the chain. */
  static fromState(state: GameState): RuleResult<Game> {
    if (!settingsOk(state.boardW, state.boardH, state.winLen)) return refused('BadSettings');
    return ok(new Game(state));
  }

  /** A separate copy, so trying a move never changes this game. */
  clone(): Game {
    return new Game(this);
  }

  /** What is on square (x, y): `EMPTY`, `X` or `O` (`EMPTY` when off the board). */
  cell(x: number, y: number): number {
    const index = cellIndex(this.boardW, this.boardH, x, y);
    return index === null ? EMPTY : (this.board[index] ?? EMPTY);
  }

  /** Every empty square, row by row from the top-left. */
  emptySquares(): Array<{ x: number; y: number }> {
    const squares: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < this.boardH; y += 1) {
      for (let x = 0; x < this.boardW; x += 1) {
        if (this.board[y * this.boardW + x] === EMPTY) squares.push({ x, y });
      }
    }
    return squares;
  }

  /**
   * The player whose turn it is places a piece on (x, y). On an error nothing changes and the
   * same player is still to move.
   */
  play(x: number, y: number): RuleResult<GameStatus> {
    if (this.status !== 'Active') return refused('GameOver');
    const outcome = place(this.board, this.boardW, this.boardH, this.winLen, this.turn, x, y);
    if (!outcome.ok) return outcome;
    this.moveCount = Math.min(this.moveCount + 1, 0xffff);
    if (outcome.value === 'Continue') {
      this.turn = other(this.turn);
      this.status = 'Active';
    } else if (outcome.value === 'Win') {
      this.status = this.turn === X ? 'XWon' : 'OWon';
    } else {
      this.status = 'Draw';
    }
    return ok(this.status);
  }
}

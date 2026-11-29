// Runs every scenario in tests/vectors/rules.json against the TypeScript rules. The Rust rules
// (cargo test --lib) and the program on the chain run the same file, so all three must agree.

import { describe, expect, it } from 'vitest';

import vectors from '../../tests/vectors/rules.json';
import {
  DIRECTIONS,
  DIRECTION_NAMES,
  EMPTY,
  Game,
  O,
  X,
  boardFull,
  cellIndex,
  firstMover,
  lineLength,
  place,
  secondsOk,
  settingsOk,
  squareName,
  winsThrough,
  type GameStatus,
  type RuleError,
} from './index';

type VectorMove = { x: number; y: number; ok?: boolean; error?: string; status: string };
type Scenario = {
  name: string;
  board_w: number;
  board_h: number;
  win_len: number;
  first?: string;
  settingsError?: string;
  moves: VectorMove[];
};

const scenarios = (vectors as { version: number; scenarios: Scenario[] }).scenarios;

/** Facts collected while running the scenarios, for the coverage check. */
interface Seen {
  sizes: Set<string>;
  nonSquare: boolean;
  winningLengths: Set<number>;
  directions: Set<string>;
  errors: Set<RuleError>;
  draws: number;
  lastSquareWins: number;
  oFirst: number;
}

function runScenario(s: Scenario, seen: Seen): void {
  const first = (s.first ?? 'X') === 'O' ? O : X;
  const created = Game.create(s.board_w, s.board_h, s.win_len, first);
  if (s.settingsError !== undefined) {
    expect(created.ok, `${s.name}: expected the settings to be refused`).toBe(false);
    if (!created.ok) expect(created.error, `${s.name}: wrong settings error`).toBe(s.settingsError);
    expect(s.moves, `${s.name}: a scenario with bad settings has no moves`).toHaveLength(0);
    seen.errors.add('BadSettings');
    return;
  }
  expect(created.ok, `${s.name}: settings refused`).toBe(true);
  if (!created.ok) return;
  const game = created.value;
  seen.sizes.add(`${s.board_w}x${s.board_h}`);
  if (s.board_w !== s.board_h) seen.nonSquare = true;
  if (first === O) seen.oFirst += 1;

  s.moves.forEach((m, i) => {
    const where = `${s.name} move ${i} (${m.x},${m.y})`;
    const before = game.clone();
    const result = game.play(m.x, m.y);
    if (m.error === undefined) {
      expect(m.ok, `${where}: vectors mark legal moves with ok: true`).toBe(true);
      expect(result, `${where}: expected the move to be allowed`).toEqual({ ok: true, value: m.status });
      const status = (result.ok ? result.value : 'Active') as GameStatus;
      if (status === 'XWon' || status === 'OWon') {
        seen.winningLengths.add(s.win_len);
        DIRECTIONS.forEach(([dx, dy], d) => {
          if (lineLength(game.board, s.board_w, s.board_h, m.x, m.y, dx, dy) >= s.win_len) seen.directions.add(DIRECTION_NAMES[d] ?? '?');
        });
        if (game.moveCount === s.board_w * s.board_h) seen.lastSquareWins += 1;
      }
      if (status === 'Draw') seen.draws += 1;
    } else {
      expect(result, `${where}: expected ${m.error}`).toEqual({ ok: false, error: m.error });
      expect(game.status, `${where}: wrong status after a refused move`).toBe(m.status);
      expect(game, `${where}: a refused move must change nothing`).toEqual(before);
      seen.errors.add(m.error as RuleError);
    }
  });
}

function runAll(): Seen {
  const seen: Seen = {
    sizes: new Set(),
    nonSquare: false,
    winningLengths: new Set(),
    directions: new Set(),
    errors: new Set(),
    draws: 0,
    lastSquareWins: 0,
    oFirst: 0,
  };
  for (const s of scenarios) runScenario(s, seen);
  return seen;
}

describe('rules parity vectors (tests/vectors/rules.json)', () => {
  it('uses the version of the file the Rust tests read', () => {
    expect((vectors as { version: number }).version).toBe(1);
    expect(scenarios.length).toBeGreaterThanOrEqual(25);
  });

  for (const s of scenarios) {
    it(s.name, () => {
      runScenario(s, {
        sizes: new Set(),
        nonSquare: false,
        winningLengths: new Set(),
        directions: new Set(),
        errors: new Set(),
        draws: 0,
        lastSquareWins: 0,
        oFirst: 0,
      });
    });
  }

  it('still covers every edge the spec names (same check as rules.rs)', () => {
    const seen = runAll();
    expect(seen.sizes.has('5x5') && seen.sizes.has('8x8')).toBe(true);
    expect(seen.nonSquare).toBe(true);
    for (const len of [3, 4, 5, 6]) expect(seen.winningLengths.has(len), `a win with win_len ${len}`).toBe(true);
    for (const direction of DIRECTION_NAMES) expect(seen.directions.has(direction), `a win ${direction}`).toBe(true);
    for (const error of ['BadSettings', 'OffBoard', 'CellTaken', 'GameOver'] as const) expect(seen.errors.has(error), error).toBe(true);
    expect(seen.draws).toBeGreaterThanOrEqual(2);
    expect(seen.lastSquareWins).toBeGreaterThanOrEqual(2);
    expect(seen.oFirst).toBeGreaterThanOrEqual(1);
  });
});

describe('rules functions (the same cases as the unit tests in rules.rs)', () => {
  it('checks the settings edges', () => {
    expect(settingsOk(5, 5, 3)).toBe(true);
    expect(settingsOk(8, 8, 6)).toBe(true);
    expect(settingsOk(5, 6, 6)).toBe(true);
    expect(settingsOk(5, 5, 6)).toBe(false);
    expect(settingsOk(4, 6, 3)).toBe(false);
    expect(settingsOk(6, 9, 3)).toBe(false);
    expect(settingsOk(6, 6, 2)).toBe(false);
    expect(settingsOk(8, 8, 7)).toBe(false);
    expect(settingsOk(6.5, 6, 4)).toBe(false);
    expect(secondsOk(15) && secondsOk(3_600)).toBe(true);
    expect(secondsOk(14) || secondsOk(3_601) || secondsOk(0)).toBe(false);
  });

  it('never wraps a line around the edge', () => {
    const board = new Uint8Array(64);
    for (const [x, y] of [
      [3, 0],
      [4, 0],
      [5, 0],
      [0, 1],
    ] as const) {
      board[cellIndex(6, 6, x, y) ?? 0] = X;
    }
    expect(winsThrough(board, 6, 6, 4, 0, 1)).toBe(false);
    expect(winsThrough(board, 6, 6, 4, 5, 0)).toBe(false);
    expect(lineLength(board, 6, 6, 5, 0, 1, 0)).toBe(3);
  });

  it('changes nothing when a move is refused', () => {
    const board = new Uint8Array(64);
    expect(place(board, 6, 6, 4, X, 2, 2)).toEqual({ ok: true, value: 'Continue' });
    const snapshot = board.slice();
    expect(place(board, 6, 6, 4, O, 2, 2)).toEqual({ ok: false, error: 'CellTaken' });
    expect(place(board, 6, 6, 4, O, 6, 0)).toEqual({ ok: false, error: 'OffBoard' });
    expect(place(board, 6, 6, 4, O, 0, 255)).toEqual({ ok: false, error: 'OffBoard' });
    expect(place(board, 6, 6, 4, O, -1, 0)).toEqual({ ok: false, error: 'OffBoard' });
    expect(place(board, 9, 6, 4, O, 0, 0)).toEqual({ ok: false, error: 'BadSettings' });
    expect(place(board, 6, 6, 4, EMPTY, 0, 0)).toEqual({ ok: false, error: 'BadSettings' });
    expect(board).toEqual(snapshot);
  });

  it('uses both secrets for the first mover', () => {
    const a = new Uint8Array(32);
    const b = new Uint8Array(32);
    expect(firstMover(a, b)).toBe(X);
    b[0] = 1;
    expect(firstMover(a, b)).toBe(O);
    a[0] = 3;
    expect(firstMover(a, b)).toBe(X);
    a[0] = 0xfe;
    expect(firstMover(a, b)).toBe(O);
    a[1] = 0xff;
    expect(firstMover(a, b)).toBe(O);
  });

  it('knows a full board', () => {
    const board = new Uint8Array(64).fill(X, 0, 25);
    expect(boardFull(board, 5, 5)).toBe(true);
    board[24] = EMPTY;
    expect(boardFull(board, 5, 5)).toBe(false);
  });

  it('names squares from the top-left', () => {
    expect(squareName(0, 0)).toBe('A1');
    expect(squareName(2, 3)).toBe('C4');
    expect(squareName(7, 7)).toBe('H8');
    expect(squareName(-1, 0)).toBe('(-1, 0)');
  });

  it('rebuilds a game from saved fields and keeps copies separate', () => {
    const created = Game.create(6, 6, 4);
    if (!created.ok) throw new Error('settings refused');
    const game = created.value;
    game.play(0, 0);
    const copy = game.clone();
    copy.play(1, 1);
    expect(game.moveCount).toBe(1);
    expect(copy.moveCount).toBe(2);
    const rebuilt = Game.fromState(copy);
    expect(rebuilt.ok && rebuilt.value.cell(1, 1)).toBe(O);
    expect(game.emptySquares()).toHaveLength(35);
  });
});

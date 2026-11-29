import { describe, expect, it } from 'vitest';

import { Game, O, X } from '../rules';
import { chooseMove, seededRandom, winningSquares } from './strategy';

function game(boardW = 6, boardH = 6, winLen = 4, first: number = X): Game {
  const created = Game.create(boardW, boardH, winLen, first);
  if (!created.ok) throw new Error(created.error);
  return created.value;
}

/** Plays the moves in order (alternating, starting with whoever's turn it is). */
function playAll(g: Game, moves: Array<[number, number]>): Game {
  for (const [x, y] of moves) {
    const result = g.play(x, y);
    if (!result.ok) throw new Error(`move (${x},${y}) refused: ${result.error}`);
  }
  return g;
}

describe('bot strategy', () => {
  it('takes a winning square when it has one', () => {
    // X: (0,0) (1,0) (2,0); O: (0,5) (1,5) (2,5). X to move: (3,0) wins.
    const g = playAll(game(), [[0, 0], [0, 5], [1, 0], [1, 5], [2, 0], [2, 5]]);
    expect(chooseMove(g, { seed: 1 })).toEqual({ x: 3, y: 0, reason: 'win' });
  });

  it('prefers winning over blocking', () => {
    const g = playAll(game(), [[0, 0], [0, 5], [1, 0], [1, 5], [2, 0], [2, 5]]);
    expect(winningSquares(g, O)).toEqual([{ x: 3, y: 5 }]);
    expect(chooseMove(g, { seed: 99 })?.reason).toBe('win');
  });

  it('blocks the other player when it cannot win', () => {
    // X: (0,0) (1,0) (2,0); O: (5,5) (5,4). O to move must block (3,0).
    const g = playAll(game(), [[0, 0], [5, 5], [1, 0], [5, 4], [2, 0]]);
    expect(g.turn).toBe(O);
    expect(chooseMove(g, { seed: 3 })).toEqual({ x: 3, y: 0, reason: 'block' });
  });

  it('opens near the centre', () => {
    const move = chooseMove(game(), { seed: 5 });
    expect(move?.reason).toBe('centre');
    expect([2, 3]).toContain(move?.x);
    expect([2, 3]).toContain(move?.y);
    expect(chooseMove(game(7, 7, 4), { seed: 5 })).toEqual({ x: 3, y: 3, reason: 'centre' });
  });

  it('gives the same move for the same seed and position, and varies with the seed', () => {
    const g = game();
    const first = chooseMove(g, { seed: 'abc' });
    for (let i = 0; i < 5; i += 1) expect(chooseMove(g.clone(), { seed: 'abc' })).toEqual(first);
    const openings = new Set<string>();
    for (let seed = 0; seed < 40; seed += 1) {
      const m = chooseMove(g, { seed });
      openings.add(`${m?.x},${m?.y}`);
    }
    expect(openings.size).toBeGreaterThan(1);
  });

  it('never changes the game it looks at', () => {
    const g = playAll(game(), [[0, 0], [1, 1]]);
    const before = g.clone();
    chooseMove(g, { seed: 7 });
    expect(g).toEqual(before);
  });

  it('returns null when the game is over', () => {
    const g = playAll(game(5, 5, 3), [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]]);
    expect(g.status).toBe('XWon');
    expect(chooseMove(g, { seed: 1 })).toBeNull();
  });

  it('always finishes bot-vs-bot games with legal moves on every board size', () => {
    for (const [w, h, len] of [
      [5, 5, 3],
      [6, 6, 4],
      [8, 8, 5],
      [7, 5, 4],
      [5, 8, 6],
    ] as const) {
      for (let seed = 0; seed < 25; seed += 1) {
        const g = game(w, h, len, seed % 2 === 0 ? X : O);
        let moves = 0;
        while (g.status === 'Active') {
          const move = chooseMove(g, { seed });
          expect(move).not.toBeNull();
          if (!move) break;
          expect(g.play(move.x, move.y).ok).toBe(true);
          moves += 1;
          expect(moves).toBeLessThanOrEqual(w * h);
        }
        expect(['XWon', 'OWon', 'Draw']).toContain(g.status);
      }
    }
  });

  it('has a repeatable random number generator', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    const values = Array.from({ length: 5 }, () => a());
    expect(values).toEqual(Array.from({ length: 5 }, () => b()));
    for (const v of values) expect(v >= 0 && v < 1).toBe(true);
  });
});

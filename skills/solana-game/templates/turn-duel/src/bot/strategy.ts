// The bot: practice mode plays against it, and scripts/bots.ts makes two of them play each other
// on the chain. It is simple on purpose:
//
//   1. win now if it can;
//   2. otherwise block a square where the other player would win next turn;
//   3. otherwise take the free square nearest the centre.
//
// Ties are broken with a seeded random number generator mixed with the position, so the same
// seed and the same position always give the same move (repeatable bot games and tests).

import { Game, other, place, type Piece } from '../rules';

export type MoveReason = 'win' | 'block' | 'centre';

export interface BotMove {
  readonly x: number;
  readonly y: number;
  readonly reason: MoveReason;
}

export interface BotOptions {
  /** Any number or text; the same seed replays the same games. */
  readonly seed: number | string;
}

/** A small seeded random number generator (mulberry32): numbers from 0 (included) to 1 (excluded). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a: mixes the seed with the whole position into one 32-bit number. */
function positionSeed(seed: number | string, game: Game): number {
  let hash = 0x811c9dc5;
  const mix = (byte: number) => {
    hash ^= byte & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  };
  for (const ch of String(seed)) mix(ch.charCodeAt(0));
  mix(0x7c);
  mix(game.boardW);
  mix(game.boardH);
  mix(game.winLen);
  mix(game.turn);
  for (let i = 0; i < game.boardW * game.boardH; i += 1) mix(game.board[i] ?? 0);
  return hash;
}

/** Squares where `piece` would complete a winning line right now. */
export function winningSquares(game: Game, piece: Piece): Array<{ x: number; y: number }> {
  return game.emptySquares().filter(({ x, y }) => {
    const board = game.board.slice();
    const result = place(board, game.boardW, game.boardH, game.winLen, piece, x, y);
    return result.ok && result.value === 'Win';
  });
}

/** Among `squares`, the ones nearest the centre of the board, then one of those at random. */
function nearestCentre(squares: ReadonlyArray<{ x: number; y: number }>, game: Game, random: () => number): { x: number; y: number } {
  // Twice the distance, squared, so the centre of an even board needs no fractions.
  const distance = ({ x, y }: { x: number; y: number }) => (2 * x - (game.boardW - 1)) ** 2 + (2 * y - (game.boardH - 1)) ** 2;
  const best = Math.min(...squares.map(distance));
  const candidates = squares.filter((square) => distance(square) === best);
  const pick = candidates[Math.floor(random() * candidates.length)] ?? candidates[0];
  if (!pick) throw new Error('The bot was asked to choose from no squares.');
  return pick;
}

/** The bot's move for whoever's turn it is, or null when the game is over. Never changes `game`. */
export function chooseMove(game: Game, options: BotOptions = { seed: 0 }): BotMove | null {
  if (game.status !== 'Active') return null;
  const free = game.emptySquares();
  if (free.length === 0) return null;
  const random = seededRandom(positionSeed(options.seed, game));
  const me = game.turn;

  const wins = winningSquares(game, me);
  if (wins.length > 0) return { ...nearestCentre(wins, game, random), reason: 'win' };

  const threats = winningSquares(game, other(me));
  if (threats.length > 0) return { ...nearestCentre(threats, game, random), reason: 'block' };

  return { ...nearestCentre(free, game, random), reason: 'centre' };
}

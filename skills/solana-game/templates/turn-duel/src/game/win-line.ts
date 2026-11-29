// Which squares make the winning line, so the board can mark them. Display only: who won is
// decided by the rules (src/rules/ in practice, the program on chain), never here.

import { DIRECTIONS, EMPTY, cellIndex } from '../rules';

export interface Cell {
  readonly x: number;
  readonly y: number;
}

/** The whole run of `piece` through (x, y) in direction (dx, dy), from one end to the other. */
function runThrough(board: ArrayLike<number>, w: number, h: number, x: number, y: number, dx: number, dy: number): Cell[] {
  const start = cellIndex(w, h, x, y);
  if (start === null) return [];
  const piece = board[start];
  if (piece === undefined || piece === EMPTY) return [];
  let sx = x;
  let sy = y;
  while (cellIndex(w, h, sx - dx, sy - dy) !== null && board[(sy - dy) * w + (sx - dx)] === piece) {
    sx -= dx;
    sy -= dy;
  }
  const cells: Cell[] = [];
  let cx = sx;
  let cy = sy;
  while (cellIndex(w, h, cx, cy) !== null && board[cy * w + cx] === piece) {
    cells.push({ x: cx, y: cy });
    cx += dx;
    cy += dy;
  }
  return cells;
}

/**
 * The winning line: the longest run of `winLen` or more, through `through` when given (the last
 * move), otherwise anywhere on the board. Null when there is none.
 */
export function findWinLine(board: ArrayLike<number>, w: number, h: number, winLen: number, through: Cell | null = null): Cell[] | null {
  const starts: Cell[] = [];
  if (through && cellIndex(w, h, through.x, through.y) !== null) starts.push(through);
  else for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) starts.push({ x, y });
  let best: Cell[] | null = null;
  for (const { x, y } of starts) {
    for (const [dx, dy] of DIRECTIONS) {
      const run = runThrough(board, w, h, x, y, dx, dy);
      if (run.length >= winLen && (best === null || run.length > best.length)) best = run;
    }
  }
  return best;
}

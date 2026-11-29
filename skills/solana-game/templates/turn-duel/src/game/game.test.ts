// Display helpers for the board: where squares are (taps must land on the square under the
// finger), when small squares switch to tap-then-place, and which squares make the winning line.

import { describe, expect, it } from 'vitest';

import { BOARD_GAP, BOARD_PAD, MIN_TAP_CELL, cellAt, cellCentre, layoutFor } from './board-layout';
import { hexToNumber } from './theme';
import { findWinLine } from './win-line';

describe('board layout', () => {
  it('maps every square centre back to the same square', () => {
    for (const [cols, rows, width] of [
      [6, 6, 560],
      [8, 8, 300],
      [5, 8, 420],
      [8, 5, 333],
    ] as const) {
      const layout = layoutFor(cols, rows, width);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const { cx, cy } = cellCentre(layout, x, y);
          expect(cellAt(layout, cx, cy)).toEqual({ x, y });
          // The corners of a square belong to it too.
          expect(cellAt(layout, cx - layout.cell / 2 + 0.5, cy - layout.cell / 2 + 0.5)).toEqual({ x, y });
        }
      }
      expect(layout.height).toBeCloseTo(2 * BOARD_PAD + rows * layout.cell + (rows - 1) * BOARD_GAP);
    }
  });

  it('treats the outer padding as off the board', () => {
    const layout = layoutFor(6, 6, 360);
    expect(cellAt(layout, 0, 0)).toBeNull();
    expect(cellAt(layout, layout.width - 0.5, layout.height - 0.5)).toBeNull();
  });

  it('switches to tap-then-place below 44 px squares (an 8 x 8 board on a 360 px phone)', () => {
    expect(layoutFor(6, 6, 308).cell).toBeGreaterThanOrEqual(MIN_TAP_CELL);
    expect(layoutFor(8, 8, 308).cell).toBeLessThan(MIN_TAP_CELL);
  });
});

describe('winning line', () => {
  const W = 6;
  const empty = () => new Array<number>(36).fill(0);

  it('finds lines across, down and on both diagonals, through the last move', () => {
    const across = empty();
    for (let x = 1; x <= 4; x += 1) across[2 * W + x] = 1;
    expect(findWinLine(across, W, 6, 4, { x: 3, y: 2 })).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ]);
    const down = empty();
    for (let y = 0; y < 4; y += 1) down[y * W + 5] = 2;
    expect(findWinLine(down, W, 6, 4, null)?.length).toBe(4);
    const diag = empty();
    for (let i = 0; i < 4; i += 1) diag[(i + 1) * W + (i + 1)] = 1;
    expect(findWinLine(diag, W, 6, 4, { x: 4, y: 4 })?.[0]).toEqual({ x: 1, y: 1 });
    const anti = empty();
    for (let i = 0; i < 4; i += 1) anti[(5 - i) * W + i] = 2;
    expect(findWinLine(anti, W, 6, 4, { x: 0, y: 5 })?.length).toBe(4);
  });

  it('includes an overline in full, and never wraps around the edge', () => {
    const over = empty();
    for (let x = 0; x < 6; x += 1) over[x] = 1;
    expect(findWinLine(over, W, 6, 4, { x: 2, y: 0 })?.length).toBe(6);
    const wrap = empty();
    wrap[4] = 1;
    wrap[5] = 1;
    wrap[6] = 1;
    wrap[7] = 1; // the end of row 1 and the start of row 2 are not a line
    expect(findWinLine(wrap, W, 6, 4, null)).toBeNull();
  });
});

describe('theme colours', () => {
  it('reads #rrggbb and falls back on anything else', () => {
    expect(hexToNumber('#ffc53d')).toBe(0xffc53d);
    expect(hexToNumber('ffc53d')).toBe(0xffc53d);
    expect(hexToNumber('rgb(1,2,3)', 0x123456)).toBe(0x123456);
  });
});

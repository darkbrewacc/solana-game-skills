// Where each square sits on the board, in CSS pixels. The canvas draws with these numbers and
// the pointer is mapped back with them, so a tap always lands on the square under the finger.
// The column letters and row numbers around the board use the same padding and gap in CSS.

/** Space around the squares, in CSS pixels. */
export const BOARD_PAD = 6;
/** Space between squares, in CSS pixels. */
export const BOARD_GAP = 4;
/** Below this square size (CSS pixels) a tap selects a square and a "Place here" button places. */
export const MIN_TAP_CELL = 44;

export interface BoardLayout {
  readonly cols: number;
  readonly rows: number;
  /** Width and height of one square. */
  readonly cell: number;
  readonly pad: number;
  readonly gap: number;
  readonly width: number;
  readonly height: number;
}

/** The layout for a board `width` CSS pixels wide. The height follows from the square size. */
export function layoutFor(cols: number, rows: number, width: number): BoardLayout {
  const cell = Math.max(1, (width - 2 * BOARD_PAD - (cols - 1) * BOARD_GAP) / cols);
  const height = 2 * BOARD_PAD + rows * cell + (rows - 1) * BOARD_GAP;
  return { cols, rows, cell, pad: BOARD_PAD, gap: BOARD_GAP, width, height };
}

/** Top-left corner of square (x, y). */
export function cellOrigin(layout: BoardLayout, x: number, y: number): { left: number; top: number } {
  return { left: layout.pad + x * (layout.cell + layout.gap), top: layout.pad + y * (layout.cell + layout.gap) };
}

/** Centre of square (x, y). */
export function cellCentre(layout: BoardLayout, x: number, y: number): { cx: number; cy: number } {
  const { left, top } = cellOrigin(layout, x, y);
  return { cx: left + layout.cell / 2, cy: top + layout.cell / 2 };
}

/**
 * The square under a point (CSS pixels from the board's top-left), or null in the padding. A point
 * in a gap counts for the nearer square, so taps between squares still land somewhere sensible.
 */
export function cellAt(layout: BoardLayout, px: number, py: number): { x: number; y: number } | null {
  const pitch = layout.cell + layout.gap;
  const fx = (px - layout.pad + layout.gap / 2) / pitch;
  const fy = (py - layout.pad + layout.gap / 2) / pitch;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  if (x < 0 || y < 0 || x >= layout.cols || y >= layout.rows) return null;
  return { x, y };
}

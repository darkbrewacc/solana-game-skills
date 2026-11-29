// The board's colours. They come from the page's CSS tokens (src/styles.css :root) and from the
// piece colours in game.config.json, so the canvas and the rest of the page always match.

import type { PieceStyle } from '../config/game-config';

export interface BoardTheme {
  /** Behind the squares (the board card). */
  readonly surface: number;
  /** An empty square. */
  readonly cell: number;
  /** The square of the last move: one lightness step up, so it reads without colour. */
  readonly cellLast: number;
  /** Focus cursor, winning line. */
  readonly ink: number;
  readonly x: PieceStyle;
  readonly o: PieceStyle;
  readonly xColor: number;
  readonly oColor: number;
}

/** "#ffc53d" to 0xffc53d. Anything else gives `fallback`. */
export function hexToNumber(hex: string, fallback = 0xffffff): number {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return match?.[1] ? Number.parseInt(match[1], 16) : fallback;
}

/** Reads a CSS custom property from :root (empty string when it is not set). */
function token(name: string): string {
  if (typeof document === 'undefined') return '';
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function readBoardTheme(pieces: { x: PieceStyle; o: PieceStyle }): BoardTheme {
  return {
    surface: hexToNumber(token('--surface'), 0x111111),
    cell: hexToNumber(token('--raised'), 0x2a2a2a),
    cellLast: hexToNumber(token('--raised-2'), 0x3d3d3d),
    ink: hexToNumber(token('--text'), 0xffffff),
    x: pieces.x,
    o: pieces.o,
    xColor: hexToNumber(pieces.x.color, 0xffc53d),
    oColor: hexToNumber(pieces.o.color, 0x4d9fff),
  };
}

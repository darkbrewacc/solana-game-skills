// The game's tunables from game.config.json: its name, board, turn timer, and what the two pieces
// are called and look like. Renaming a piece or changing a colour never needs a rebuild of the
// program; changing the board or the timer changes the settings the local chain is set up with
// (npm run chain reads this same file).
//
// readGameConfig() never throws: a bad value is replaced by the default and reported as one plain
// sentence, so a typo in the file shows a message on screen instead of a blank page.

import { MAX_SECONDS, MAX_SIDE, MAX_WIN_LEN, MIN_SECONDS, MIN_SIDE, MIN_WIN_LEN, secondsOk, settingsOk } from '../rules';

/** Shapes the board can draw. Shapes and colours both mark the players (SPEC.md section 5). */
export const PIECE_SHAPES = ['ring', 'diamond', 'square', 'triangle', 'cross'] as const;
export type PieceShape = (typeof PIECE_SHAPES)[number];

export interface PieceStyle {
  /** What players call it on screen and in the move log ("ring"). */
  readonly name: string;
  readonly shape: PieceShape;
  /** A #rrggbb colour. */
  readonly color: string;
}

export interface GameConfig {
  readonly name: string;
  /** The short id the local chain uses for the game's settings account (1 to 32 bytes). */
  readonly slug: string;
  readonly tagline: string;
  readonly board: { readonly width: number; readonly height: number; readonly winLength: number };
  readonly turnSeconds: number;
  readonly pieces: { readonly x: PieceStyle; readonly o: PieceStyle };
}

export const DEFAULT_GAME_CONFIG: GameConfig = Object.freeze({
  name: 'Grid Duel',
  slug: 'grid-duel',
  tagline: 'Take turns placing pieces. Line them up to win.',
  board: Object.freeze({ width: 6, height: 6, winLength: 4 }),
  turnSeconds: 120,
  pieces: Object.freeze({
    x: Object.freeze({ name: 'ring', shape: 'ring' as const, color: '#ffc53d' }),
    o: Object.freeze({ name: 'diamond', shape: 'diamond' as const, color: '#4d9fff' }),
  }),
});

export interface ConfigReport {
  readonly config: GameConfig;
  /** One plain sentence per value that was replaced by its default. */
  readonly problems: readonly string[];
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_NAME = 32;
const MAX_PIECE_NAME = 16;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= max ? trimmed : null;
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** A slug made from the name, for configs that have none: "Space Duel!" becomes "space-duel". */
export function slugFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return slug || DEFAULT_GAME_CONFIG.slug;
}

function piece(raw: unknown, fallback: PieceStyle, label: string, problems: string[]): PieceStyle {
  if (!isRecord(raw)) {
    if (raw !== undefined) problems.push(`pieces.${label} in game.config.json is not an object, so the default ${fallback.name} is used.`);
    return fallback;
  }
  const name = raw.name === undefined ? fallback.name : text(raw.name, MAX_PIECE_NAME);
  if (name === null) problems.push(`pieces.${label}.name must be 1 to ${MAX_PIECE_NAME} characters, so "${fallback.name}" is used.`);
  const shape = raw.shape === undefined ? fallback.shape : (PIECE_SHAPES as readonly unknown[]).includes(raw.shape) ? (raw.shape as PieceShape) : null;
  if (shape === null) problems.push(`pieces.${label}.shape must be one of ${PIECE_SHAPES.join(', ')}, so "${fallback.shape}" is used.`);
  const color = raw.color === undefined ? fallback.color : typeof raw.color === 'string' && HEX.test(raw.color) ? raw.color.toLowerCase() : null;
  if (color === null) problems.push(`pieces.${label}.color must look like #ffc53d, so ${fallback.color} is used.`);
  return { name: name ?? fallback.name, shape: shape ?? fallback.shape, color: color ?? fallback.color };
}

/** Checks a parsed game.config.json and fills every bad or missing value with its default. */
export function readGameConfig(raw: unknown): ConfigReport {
  const problems: string[] = [];
  const d = DEFAULT_GAME_CONFIG;
  if (!isRecord(raw)) {
    return { config: d, problems: ['game.config.json is not a JSON object, so the defaults are used.'] };
  }

  const name = raw.name === undefined ? d.name : text(raw.name, MAX_NAME);
  if (name === null) problems.push(`name must be 1 to ${MAX_NAME} characters, so "${d.name}" is used.`);
  const finalName = name ?? d.name;

  let slug: string;
  if (raw.slug === undefined) slug = slugFromName(finalName);
  else if (typeof raw.slug === 'string' && /^[a-z0-9-]+$/.test(raw.slug) && utf8Length(raw.slug) <= 32) slug = raw.slug;
  else {
    slug = slugFromName(finalName);
    problems.push(`slug must be 1 to 32 lowercase letters, digits or dashes, so "${slug}" is used.`);
  }

  const tagline = raw.tagline === undefined ? d.tagline : text(raw.tagline, 120);
  if (tagline === null) problems.push('tagline must be 1 to 120 characters, so the default is used.');

  let board = d.board;
  if (raw.board !== undefined) {
    const b = isRecord(raw.board) ? raw.board : {};
    const width = b.width ?? d.board.width;
    const height = b.height ?? d.board.height;
    const winLength = b.winLength ?? d.board.winLength;
    if (typeof width === 'number' && typeof height === 'number' && typeof winLength === 'number' && settingsOk(width, height, winLength)) {
      board = { width, height, winLength };
    } else {
      problems.push(
        `board must be ${MIN_SIDE} to ${MAX_SIDE} squares on each side with a winning line of ${MIN_WIN_LEN} to ${MAX_WIN_LEN} (never longer than the larger side), so ${d.board.width} × ${d.board.height} with ${d.board.winLength} in a row is used.`,
      );
    }
  }

  let turnSeconds = d.turnSeconds;
  if (raw.turnSeconds !== undefined) {
    if (typeof raw.turnSeconds === 'number' && secondsOk(raw.turnSeconds)) turnSeconds = raw.turnSeconds;
    else problems.push(`turnSeconds must be a whole number from ${MIN_SECONDS} to ${MAX_SECONDS}, so ${d.turnSeconds} is used.`);
  }

  const pieces = isRecord(raw.pieces) ? raw.pieces : {};
  if (raw.pieces !== undefined && !isRecord(raw.pieces)) problems.push('pieces in game.config.json is not an object, so the default pieces are used.');
  const x = piece(pieces.x, d.pieces.x, 'x', problems);
  let o = piece(pieces.o, d.pieces.o, 'o', problems);
  if (o.shape === x.shape) {
    problems.push(`The two pieces need different shapes so colour-blind players can tell them apart, so O is drawn as a ${x.shape === 'diamond' ? 'ring' : 'diamond'}.`);
    o = { ...o, shape: x.shape === 'diamond' ? 'ring' : 'diamond' };
  }
  if (o.name.toLowerCase() === x.name.toLowerCase()) {
    problems.push('The two pieces need different names, so O is called "the other piece".');
    o = { ...o, name: 'other piece' };
  }

  return {
    config: Object.freeze({ name: finalName, slug, tagline: tagline ?? d.tagline, board: Object.freeze(board), turnSeconds, pieces: Object.freeze({ x, o }) }),
    problems,
  };
}

/** "6 × 6 board, 4 in a row" */
export function boardSummary(width: number, height: number, winLength: number): string {
  return `${width} × ${height} board, ${winLength} in a row`;
}

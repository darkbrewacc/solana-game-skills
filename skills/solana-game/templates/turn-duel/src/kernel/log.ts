// The plain-English transaction log: one sentence per saved (or refused) move, such as
// "Saved on chain: X placed a ring at C4 (fee paid in test SOL)". The game's move log (an
// aria-live region) reuses these sentences, so screen-reader users hear the same thing.
//
// Nothing here talks to the chain; practice mode can use it too.

import { squareName } from '../rules';
import type { ClusterInfo } from './network';

export type PieceLetter = 'X' | 'O';

/** What each piece is called on screen (game.config.json can rename them). */
export interface PieceNames {
  readonly X: string;
  readonly O: string;
}

export const DEFAULT_PIECE_NAMES: PieceNames = Object.freeze({ X: 'ring', O: 'diamond' });

/** Something a player did that becomes a transaction. `who` names the player (default: X or O, or "You"). */
export type LogAction = { readonly who?: string } & (
  | { readonly kind: 'initConfig'; readonly slug: string }
  | { readonly kind: 'updateConfig' }
  | { readonly kind: 'setPaused'; readonly paused: boolean }
  | { readonly kind: 'register' }
  | { readonly kind: 'createMatch'; readonly coinFlip: boolean }
  | { readonly kind: 'joinMatch' }
  | { readonly kind: 'cancelMatch' }
  | { readonly kind: 'reveal' }
  | { readonly kind: 'place'; readonly piece: PieceLetter; readonly x: number; readonly y: number }
  | { readonly kind: 'claimTimeout' }
  | { readonly kind: 'resign' }
  | { readonly kind: 'closeMatch' }
);

function article(word: string): string {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}

/** "X placed a ring at C4", "You joined the match", ... */
export function describeAction(action: LogAction, names: PieceNames = DEFAULT_PIECE_NAMES): string {
  const who = action.who ?? (action.kind === 'place' ? action.piece : 'You');
  switch (action.kind) {
    case 'initConfig':
      return `${who} set up the game "${action.slug}"`;
    case 'updateConfig':
      return `${who} changed the game settings for new matches`;
    case 'setPaused':
      return action.paused ? `${who} paused new matches` : `${who} resumed new matches`;
    case 'register':
      return `${who} joined the game's player list`;
    case 'createMatch':
      return action.coinFlip ? `${who} opened a match (a coin flip decides who starts)` : `${who} opened a match`;
    case 'joinMatch':
      return `${who} joined the match`;
    case 'cancelMatch':
      return `${who} cancelled the match and got the rent back`;
    case 'reveal':
      return `${who} revealed a coin-flip secret`;
    case 'place':
      return `${who} placed ${article(names[action.piece])} at ${squareName(action.x, action.y)}`;
    case 'claimTimeout':
      return `${who} claimed the match because a timer ran out`;
    case 'resign':
      return `${who} resigned`;
    case 'closeMatch':
      return `${who} closed the finished match (the rent went back to its creator)`;
  }
}

/** "X tried to place a ring at C4", used when a move is refused. */
export function describeAttempt(action: LogAction, names: PieceNames = DEFAULT_PIECE_NAMES): string {
  const who = action.who ?? (action.kind === 'place' ? action.piece : 'You');
  if (action.kind === 'place') return `${who} tried to place ${article(names[action.piece])} at ${squareName(action.x, action.y)}`;
  const done = describeAction(action, names);
  return done.startsWith(`${who} `) ? `${who} tried to ${toInfinitive(done.slice(who.length + 1))}` : `Tried: ${done}`;
}

const INFINITIVES: ReadonlyArray<[RegExp, string]> = [
  [/^set up /, 'set up '],
  [/^changed /, 'change '],
  [/^paused /, 'pause '],
  [/^resumed /, 'resume '],
  [/^joined /, 'join '],
  [/^opened /, 'open '],
  [/^cancelled /, 'cancel '],
  [/^revealed /, 'reveal '],
  [/^claimed /, 'claim '],
  [/^resigned/, 'resign'],
  [/^closed /, 'close '],
];

function toInfinitive(phrase: string): string {
  for (const [pattern, replacement] of INFINITIVES) if (pattern.test(phrase)) return phrase.replace(pattern, replacement);
  return phrase;
}

/** What kind of SOL paid the fee, so nobody mistakes test money for real money. */
export function feeNote(cluster: Pick<ClusterInfo, 'name'>): string {
  switch (cluster.name) {
    case 'local':
    case 'devnet':
    case 'testnet':
      return '(fee paid in test SOL)';
    case 'mainnet':
      return '(fee paid in real SOL)';
    default:
      return '(fee paid in SOL on an unknown network)';
  }
}

/** "Saved on chain: X placed a ring at C4 (fee paid in test SOL)" */
export function savedLine(action: LogAction, cluster: Pick<ClusterInfo, 'name'>, names: PieceNames = DEFAULT_PIECE_NAMES): string {
  return `Saved on chain: ${describeAction(action, names)} ${feeNote(cluster)}`;
}

/** "Not saved: X tried to place a ring at C4. That square is already taken." */
export function failedLine(action: LogAction, reason: string, names: PieceNames = DEFAULT_PIECE_NAMES): string {
  return `Not saved: ${describeAttempt(action, names)}. ${reason}`;
}

/** "Practice move: X placed a ring at C4 (no blockchain)" */
export function practiceLine(action: LogAction, names: PieceNames = DEFAULT_PIECE_NAMES): string {
  return `Practice move: ${describeAction(action, names)} (no blockchain)`;
}

export type LogKind = 'saved' | 'failed' | 'info';

export interface LogEntry {
  readonly id: number;
  /** Milliseconds since 1970, from the computer's clock. */
  readonly at: number;
  readonly kind: LogKind;
  readonly text: string;
  readonly signature?: string;
}

/** A short list of recent log lines that the screen (or a bot script) can follow. */
export class TxLog {
  private readonly items: LogEntry[] = [];
  private readonly listeners = new Set<(entry: LogEntry) => void>();
  private nextId = 1;
  private readonly maxEntries: number;

  constructor(maxEntries = 200) {
    this.maxEntries = maxEntries;
  }

  add(kind: LogKind, text: string, signature?: string): LogEntry {
    const entry: LogEntry = Object.freeze({ id: this.nextId++, at: Date.now(), kind, text, ...(signature ? { signature } : {}) });
    this.items.push(entry);
    if (this.items.length > this.maxEntries) this.items.splice(0, this.items.length - this.maxEntries);
    for (const listener of this.listeners) listener(entry);
    return entry;
  }

  /** Oldest first. */
  get entries(): readonly LogEntry[] {
    return [...this.items];
  }

  /** Calls `listener` for every new line; returns a function that stops it. */
  subscribe(listener: (entry: LogEntry) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clear(): void {
    this.items.length = 0;
  }
}

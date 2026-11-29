// Turns a match account (as the kernel reads it) into what the screen shows. Pure functions, so
// they are easy to test and the session file stays about behaviour.

import type { GameConfig } from '../config/game-config';
import { findWinLine } from '../game/win-line';
import { MatchStatus, NO_MOVE, hasOpponent, isFinalStatus, type MatchView as ChainMatch } from '../kernel';
import type { LobbyRow, MatchAction, MatchPhase, MatchResult, MatchView, PieceLetter, Record3, SeatView, Square } from './session';

export interface Viewer {
  /** This screen's player address, or null when no player key is loaded yet. */
  readonly me: string | null;
  /** The on-chain bot's address (local mode), so its seat says "Bot". */
  readonly bot: string | null;
  readonly mode: 'local' | 'devnet';
  readonly botAvailable: boolean;
}

export function phaseOf(status: MatchStatus): MatchPhase {
  if (status === MatchStatus.WaitingForOpponent) return 'waiting';
  if (status === MatchStatus.Revealing) return 'revealing';
  if (status === MatchStatus.Active) return 'active';
  return 'over';
}

export function resultOf(status: MatchStatus): MatchResult | null {
  switch (status) {
    case MatchStatus.XWon:
      return 'XWon';
    case MatchStatus.OWon:
      return 'OWon';
    case MatchStatus.Draw:
      return 'Draw';
    case MatchStatus.Cancelled:
      return 'Cancelled';
    default:
      return null;
  }
}

export function lastMoveOf(match: ChainMatch): Square | null {
  const x = match.lastMove[0] ?? NO_MOVE;
  const y = match.lastMove[1] ?? NO_MOVE;
  return x === NO_MOVE || y === NO_MOVE ? null : { x, y };
}

export function boardOf(match: ChainMatch): number[] {
  return Array.from(match.board.slice(0, match.boardW * match.boardH));
}

/** Which piece `who` plays in this match, or null. */
export function pieceOf(match: ChainMatch, who: string | null): PieceLetter | null {
  if (!who) return null;
  if (match.playerX === who) return 'X';
  if (hasOpponent(match) && match.playerO === who) return 'O';
  return null;
}

function seat(piece: PieceLetter, address: string, viewer: Viewer, record: Record3 | null): SeatView {
  const isYou = address === viewer.me;
  const name = isYou ? 'You' : address === viewer.bot ? 'Bot' : 'Other player';
  return { piece, name, isYou, address, record };
}

export interface MatchContext {
  readonly match: ChainMatch;
  readonly viewer: Viewer;
  readonly config: GameConfig;
  /** Seconds on the chain clock. */
  readonly now: number;
  readonly busy: boolean;
  readonly records: ReadonlyMap<string, Record3>;
  readonly inviteUrl: string;
}

/** The match screen for one match account. */
export function matchViewFor(ctx: MatchContext): MatchView {
  const { match, viewer, config, now } = ctx;
  const phase = phaseOf(match.status);
  const result = resultOf(match.status);
  const you = pieceOf(match, viewer.me);
  const turn: PieceLetter | null = phase === 'active' ? (match.turn === 2 ? 'O' : 'X') : null;
  const board = boardOf(match);
  const lastMove = lastMoveOf(match);
  const deadline = phase === 'active' || phase === 'revealing' ? Number(match.deadline) : null;
  const expired = deadline !== null && now > deadline;
  const opponentJoined = hasOpponent(match);
  const names = { X: config.pieces.x.name, O: config.pieces.o.name };

  const actions: MatchAction[] = [];
  if (phase === 'waiting') {
    if (you === 'X') {
      actions.push('copyInvite');
      if (viewer.botAvailable) actions.push('playBot');
      actions.push('cancelMatch');
    } else {
      actions.push('joinMatch');
    }
  } else if (phase === 'revealing' || phase === 'active') {
    if (expired) actions.push('claimTimeout');
    if (you) actions.push('resign');
  } else {
    actions.push('closeMatch', 'newGame');
  }
  actions.push('backToLobby');

  let note: string | null = null;
  if (phase === 'waiting') {
    note = you === 'X' ? 'Waiting for someone to join. Send them the invite link, or let the bot join.' : `This match is waiting for a player. Join to play the ${names.O}s.`;
  } else if (phase === 'revealing') {
    note = expired ? 'The coin-flip time ran out. Anyone can settle the match now.' : 'Settling the coin flip: both players reveal their secret to decide who starts.';
  } else if (phase === 'active') {
    if (expired) {
      note = turn === you ? 'Your turn timer ran out. The other player can claim the win.' : you ? "The other player's timer ran out. You can claim the win." : 'The timer ran out. Anyone can settle the match.';
    } else if (turn === you) note = match.moveCount === 0 ? `Your move. Line up ${match.winLen} in a row to win.` : 'Your move.';
    else if (you) note = "Waiting for the other player's move.";
    else note = 'You are watching this match.';
  } else if (result === 'Draw') note = 'A draw: the board is full.';
  else if (result === 'Cancelled') note = 'Nobody revealed in time, so the match was cancelled.';
  else if (result) {
    const winner: PieceLetter = result === 'XWon' ? 'X' : 'O';
    const winnerAddress = winner === 'X' ? match.playerX : match.playerO;
    note = winner === you ? 'You won.' : winnerAddress === viewer.bot ? 'The bot won.' : you ? 'The other player won.' : `${winner} won.`;
  }

  const record = (address: string) => ctx.records.get(address) ?? null;
  return {
    key: match.address,
    title: phase === 'waiting' ? 'Open match' : 'Match',
    boardW: match.boardW,
    boardH: match.boardH,
    winLen: match.winLen,
    board,
    phase,
    result,
    turn,
    moveCount: match.moveCount,
    lastMove,
    winLine: result === 'XWon' || result === 'OWon' ? findWinLine(board, match.boardW, match.boardH, match.winLen, lastMove) : null,
    deadline,
    turnSeconds: phase === 'revealing' ? match.revealSeconds : match.turnSeconds,
    you,
    seats: {
      X: seat('X', match.playerX, viewer, record(match.playerX)),
      O: opponentJoined ? seat('O', match.playerO, viewer, record(match.playerO)) : null,
    },
    canPlace: phase === 'active' && turn !== null && turn === you && !expired && !ctx.busy,
    actions,
    inviteUrl: phase === 'waiting' && you === 'X' ? ctx.inviteUrl : null,
    note,
  };
}

/** One lobby row. */
export function lobbyRowFor(match: ChainMatch, viewer: Viewer): LobbyRow {
  const phase = phaseOf(match.status);
  const createdByYou = match.playerX === viewer.me;
  const youArePlayer = createdByYou || (hasOpponent(match) && match.playerO === viewer.me);
  const actions: LobbyRow['actions'][number][] = [];
  if (phase === 'waiting') {
    if (createdByYou) actions.push('open', 'cancel');
    else actions.push('join');
  } else if (isFinalStatus(match.status)) {
    actions.push('open', 'close');
  } else {
    actions.push('open');
  }
  return {
    match: match.address,
    creator: match.playerX,
    createdByYou,
    youArePlayer,
    boardW: match.boardW,
    boardH: match.boardH,
    winLen: match.winLen,
    turnSeconds: match.turnSeconds,
    phase,
    result: resultOf(match.status),
    createdAt: Number(match.createdAt),
    actions,
  };
}

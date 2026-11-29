// One interface for the three ways to play (SPEC.md section 5):
//
//   practice  the TypeScript rules and a bot, no network at all;
//   local     a test chain on this computer (fake money);
//   devnet    Solana's public practice network (test money).
//
// The screen (src/ui/) only talks to a GameSession: it reads snapshots and calls actions. Chain
// sessions reach the chain through src/kernel/ and nothing else.
//
// This file has no imports from the kernel on purpose, so practice builds never pull in chain code.

export type ModeName = 'practice' | 'local' | 'devnet';
export type PieceLetter = 'X' | 'O';
export type Screen = 'play' | 'lobby' | 'player' | 'fund';

export interface Square {
  readonly x: number;
  readonly y: number;
}

export interface Record3 {
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
}

/** One side of the board. */
export interface SeatView {
  readonly piece: PieceLetter;
  /** "You", "Bot", "Other player" or a shortened address. */
  readonly name: string;
  readonly isYou: boolean;
  /** Public address on chain modes (safe to show, shortened by the screen). */
  readonly address: string | null;
  readonly record: Record3 | null;
}

/** waiting: nobody has joined yet; revealing: the coin flip is being settled; active: moves; over: final. */
export type MatchPhase = 'waiting' | 'revealing' | 'active' | 'over';
export type MatchResult = 'XWon' | 'OWon' | 'Draw' | 'Cancelled';

/** A button the match screen may show. The session decides which apply right now. */
export type MatchAction =
  | 'newGame'
  | 'resign'
  | 'claimTimeout'
  | 'closeMatch'
  | 'cancelMatch'
  | 'joinMatch'
  | 'playBot'
  | 'copyInvite'
  | 'backToLobby';

export interface MatchView {
  /** Practice game number, or the match account address on chain modes. */
  readonly key: string;
  readonly title: string;
  readonly boardW: number;
  readonly boardH: number;
  readonly winLen: number;
  /** Row by row from the top-left: 0 empty, 1 X, 2 O. Exactly boardW * boardH entries. */
  readonly board: readonly number[];
  readonly phase: MatchPhase;
  readonly result: MatchResult | null;
  /** Whose move it is while active. */
  readonly turn: PieceLetter | null;
  readonly moveCount: number;
  readonly lastMove: Square | null;
  /** The squares of the winning line, when there is one. */
  readonly winLine: readonly Square[] | null;
  /** When the player on the clock must act, in Unix seconds on the session clock (see GameSession.now). */
  readonly deadline: number | null;
  readonly turnSeconds: number;
  /** Which piece this screen plays, or null when only watching. */
  readonly you: PieceLetter | null;
  readonly seats: { readonly X: SeatView; readonly O: SeatView | null };
  /** True when the player on this screen may place a piece now. */
  readonly canPlace: boolean;
  readonly actions: readonly MatchAction[];
  /** A link that opens this match (chain modes). */
  readonly inviteUrl: string | null;
  /** One plain sentence about where the match stands, shown under the turn line. */
  readonly note: string | null;
}

export interface LobbyRow {
  readonly match: string;
  readonly creator: string;
  readonly createdByYou: boolean;
  readonly youArePlayer: boolean;
  readonly boardW: number;
  readonly boardH: number;
  readonly winLen: number;
  readonly turnSeconds: number;
  readonly phase: MatchPhase;
  readonly result: MatchResult | null;
  /** Unix seconds (chain clock). */
  readonly createdAt: number;
  /** Which buttons this row offers. */
  readonly actions: readonly ('join' | 'open' | 'cancel' | 'close')[];
}

export interface LobbyView {
  readonly open: readonly LobbyRow[];
  readonly mine: readonly LobbyRow[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly paused: boolean;
}

/** Who is playing on this screen: a burner (test key in this browser) or a connected wallet. */
export interface PlayerView {
  readonly kind: 'burner' | 'guest' | 'wallet' | 'none';
  readonly address: string | null;
  /** Lamports, or null while unknown. */
  readonly balance: bigint | null;
  readonly registered: boolean;
  /** devnet guests: the link the host opens to send test SOL. */
  readonly fundUrl: string | null;
  /** devnet: wallets the page found, by name. */
  readonly wallets: readonly string[];
  readonly walletName: string | null;
  /** The least this player needs for a few matches, in lamports, worked out live (devnet). */
  readonly suggestedFunding: bigint | null;
}

/** The devnet host's page for funding a friend's guest (?fund=<address>). */
export interface FundView {
  readonly recipient: string;
  readonly amount: bigint | null;
  readonly recipientBalance: bigint | null;
  readonly canSend: boolean;
  readonly sent: boolean;
  readonly problem: string | null;
}

export type SessionStatus = 'starting' | 'ready' | 'unavailable';

export interface SessionSnapshot {
  readonly mode: ModeName;
  readonly status: SessionStatus;
  readonly screen: Screen;
  /** One plain sentence when something needs the player's attention (or why the mode is unavailable). */
  readonly notice: string | null;
  readonly noticeKind: 'info' | 'problem';
  /** What is in flight, such as "Saving your move…", or null. */
  readonly busy: string | null;
  readonly match: MatchView | null;
  readonly lobby: LobbyView | null;
  readonly player: PlayerView | null;
  readonly fund: FundView | null;
  /** The game's display name for the chain this session talks to, such as "127.0.0.1:8899". */
  readonly chainHost: string | null;
}

/** A plain-English line for the move log (the aria-live region). */
export interface SessionLogEntry {
  readonly id: number;
  readonly at: number;
  readonly kind: 'saved' | 'failed' | 'info';
  readonly text: string;
  readonly signature?: string;
}

export interface GameSession {
  readonly mode: ModeName;
  /** The network banner: "Practice — no blockchain", "Local test chain — fake money", "Devnet — test money". */
  readonly banner: string;
  /** Screens this mode has, in navigation order. */
  readonly screens: readonly Screen[];

  start(): Promise<void>;
  snapshot(): SessionSnapshot;
  subscribe(listener: () => void): () => void;
  /** The log so far (oldest first) and new lines as they come. */
  logEntries(): readonly SessionLogEntry[];
  onLog(listener: (entry: SessionLogEntry) => void): () => void;
  /** Now, in Unix seconds, on the clock deadlines are measured against (the chain's clock on chain modes). */
  now(): number;

  showScreen(screen: Screen): void;
  /** Place this player's piece on (x, y). */
  place(x: number, y: number): Promise<void>;
  /** Run one of the match buttons. */
  act(action: MatchAction): Promise<void>;
  /** Lobby row buttons. */
  lobbyAction(action: 'join' | 'open' | 'cancel' | 'close', match: string): Promise<void>;
  /** Player screen buttons (chain modes). */
  playerAction(action: PlayerAction): Promise<void>;
  dispose(): void;
}

export type PlayerAction =
  | { readonly kind: 'createGuest' }
  | { readonly kind: 'forgetGuest' }
  | { readonly kind: 'topUp' }
  | { readonly kind: 'refresh' }
  | { readonly kind: 'connectWallet'; readonly name: string }
  | { readonly kind: 'disconnectWallet' }
  | { readonly kind: 'sendFunding' }
  | { readonly kind: 'createMatch' }
  | { readonly kind: 'playBotOnChain' };

/** A tiny listener set shared by the sessions. */
export class Emitter<T = void> {
  private readonly listeners = new Set<(value: T) => void>();

  on(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(value: T): void {
    for (const listener of [...this.listeners]) listener(value);
  }

  clear(): void {
    this.listeners.clear();
  }
}

// The chain modes (local and devnet) share this session: a player key, the lobby, a match, and
// polling to see the other player's moves (no websocket needed). Every chain call goes through
// src/kernel/, which simulates first, sets transaction version 0 and confirms by polling.
//
// local:  a burner per browser origin that funds itself from the local chain, plus "play the bot
//         on chain" (a second burner in this tab).
// devnet: a guest burner funded by the host ("fund a friend"), or a Wallet Standard wallet.

import type { GameConfig as UiConfig } from '../config/game-config';
import {
  ChainPlayer,
  MatchStatus,
  TxLog,
  createBurner,
  describeAction,
  estimateFunding,
  explainFailure,
  fetchBalance,
  fetchMatchView,
  fetchPlayerStats,
  findPlayerStatsAddress,
  forgetBurner,
  listOpenMatches,
  listPlayerMatches,
  loadBurner,
  loadOrCreateBurner,
  newMatchId,
  newSecret,
  revealedBy,
  sendTestSol,
  usesCoinFlip,
  type Address,
  type FundingEstimate,
  type FundingRpc,
  type GameChain,
  type GameConfig as ChainSettings,
  type KeyValueStorage,
  type MatchView as ChainMatch,
  type PieceNames,
  type SendStage,
  type WalletConnector,
} from '../kernel';
import { formatSol, shortAddress } from '../ui/format';
import { OnChainBot } from './chain-bot';
import { boardOf, lobbyRowFor, matchViewFor, pieceOf, type Viewer } from './chain-view';
import { SecretStore } from './secrets';
import {
  Emitter,
  type FundView,
  type GameSession,
  type LobbyView,
  type MatchAction,
  type PlayerAction,
  type PlayerView,
  type Record3,
  type Screen,
  type SessionLogEntry,
  type SessionSnapshot,
  type SessionStatus,
} from './session';

export type ConnectResult =
  | { readonly ok: true; readonly chain: GameChain; readonly configAddress: Address; readonly settings: ChainSettings; readonly fundingRpc?: FundingRpc }
  | { readonly ok: false; readonly reason: string };

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PageLocation {
  /** The page address, for invite and fund links. */
  readonly href: string;
  /** Updates the address bar without reloading (history.replaceState). */
  replace(url: string): void;
}

export interface ChainSessionOptions {
  readonly mode: 'local' | 'devnet';
  readonly config: UiConfig;
  readonly storage: KeyValueStorage;
  readonly connect: () => Promise<ConnectResult>;
  readonly location: PageLocation;
  readonly initialMatch?: string | null;
  /** devnet: the friend's address from a fund link (?fund=...). */
  readonly fundRecipient?: string | null;
  /** devnet: Wallet Standard wallets. */
  readonly wallets?: () => WalletConnector;
  readonly timers?: Timers;
  /** Milliseconds since 1970 (default Date.now). */
  readonly clock?: () => number;
  readonly pollMs?: { readonly match: number; readonly lobby: number; readonly account: number };
  readonly visible?: () => boolean;
  /** How long the on-chain bot waits before it moves (default 500 ms). */
  readonly botDelayMs?: number;
}

const LOCAL_TOP_UP = 2_000_000_000n;
const LOCAL_LOW = 300_000_000n;
const TICK_MS = 400;

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

type PlayerKind = PlayerView['kind'];

export class ChainSession implements GameSession {
  readonly mode: 'local' | 'devnet';
  readonly banner: string;
  readonly screens: readonly Screen[];

  private readonly options: ChainSessionOptions;
  private readonly names: PieceNames;
  private readonly timers: Timers;
  private readonly clock: () => number;
  private readonly poll: { match: number; lobby: number; account: number };
  private readonly log = new TxLog();
  private readonly changed = new Emitter();
  private readonly secrets: SecretStore;

  private status: SessionStatus = 'starting';
  private screen: Screen = 'lobby';
  private notice: string | null = null;
  private noticeKind: 'info' | 'problem' = 'info';
  private busy: string | null = null;

  private chain: GameChain | null = null;
  private fundingRpc: FundingRpc | null = null;
  private configAddress: Address | null = null;
  private settings: ChainSettings | null = null;
  private clockOffset = 0;

  private player: ChainPlayer | null = null;
  private playerKind: PlayerKind = 'none';
  private balance: bigint | null = null;
  private registered = false;
  private funding: FundingEstimate | null = null;
  private wallets: WalletConnector | null = null;
  private walletName: string | null = null;

  private matchAddress: Address | null = null;
  private match: ChainMatch | null = null;
  private matchGone = false;
  private records = new Map<string, Record3>();
  private lobbyOpen: ChainMatch[] = [];
  private lobbyMine: ChainMatch[] = [];
  private lobbyLoaded = false;
  private lobbyError: string | null = null;

  private fund: { recipient: Address; recipientBalance: bigint | null; sent: boolean; problem: string | null } | null = null;

  private bot: OnChainBot | null = null;
  private botNextMoveAt = 0;
  private tickHandle: unknown = null;
  private nextMatchPoll = 0;
  private nextLobbyPoll = 0;
  private nextAccountPoll = 0;
  private lastExpired = false;
  private ticking = false;
  private disposed = false;

  constructor(options: ChainSessionOptions) {
    this.options = options;
    this.mode = options.mode;
    this.banner = options.mode === 'local' ? 'Local test chain — fake money' : 'Devnet — test money';
    this.screens = ['lobby', 'play', 'player'];
    this.names = { X: options.config.pieces.x.name, O: options.config.pieces.o.name };
    this.timers = options.timers ?? defaultTimers;
    this.clock = options.clock ?? (() => Date.now());
    this.poll = options.pollMs ?? (options.mode === 'local' ? { match: 1000, lobby: 4000, account: 10_000 } : { match: 2500, lobby: 8000, account: 10_000 });
    this.secrets = new SecretStore(options.storage, 'player');
  }

  // --- GameSession -------------------------------------------------------------------------------

  async start(): Promise<void> {
    this.emit();
    let result: ConnectResult;
    try {
      result = await this.options.connect();
    } catch (err) {
      result = { ok: false, reason: explainFailure(err).message };
    }
    if (this.disposed) return;
    if (!result.ok) {
      this.status = 'unavailable';
      this.setNotice(result.reason, 'problem');
      return;
    }
    this.chain = result.chain;
    this.configAddress = result.configAddress;
    this.settings = result.settings;
    this.fundingRpc = result.fundingRpc ?? null;
    this.log.add('info', `Connected to ${result.chain.cluster.host}. ${result.chain.cluster.reason}`);
    await this.refreshClock();

    try {
      await this.loadPlayer();
    } catch (err) {
      this.setNotice(explainFailure(err).message, 'problem');
    }

    const fundRecipient = this.options.fundRecipient;
    if (this.mode === 'devnet' && fundRecipient) {
      this.fund = { recipient: fundRecipient as Address, recipientBalance: null, sent: false, problem: null };
      this.screen = 'fund';
      await this.refreshFund();
    } else if (this.options.initialMatch) {
      await this.openMatch(this.options.initialMatch as Address);
    } else {
      this.screen = 'lobby';
      await this.refreshLobby();
    }
    this.status = 'ready';
    this.emit();
    this.scheduleTick();
  }

  snapshot(): SessionSnapshot {
    const chain = this.chain;
    return {
      mode: this.mode,
      status: this.status,
      screen: this.screen,
      notice: this.notice,
      noticeKind: this.noticeKind,
      busy: this.busy,
      match: this.match && this.screen === 'play' ? matchViewFor(this.matchContext(this.match)) : null,
      lobby: this.lobbyView(),
      player: this.playerView(),
      fund: this.fundView(),
      chainHost: chain?.cluster.host ?? null,
    };
  }

  subscribe(listener: () => void): () => void {
    return this.changed.on(listener);
  }

  logEntries(): readonly SessionLogEntry[] {
    return this.log.entries;
  }

  onLog(listener: (entry: SessionLogEntry) => void): () => void {
    return this.log.subscribe(listener);
  }

  now(): number {
    return this.clock() / 1000 + this.clockOffset;
  }

  showScreen(screen: Screen): void {
    if (screen === 'fund' && !this.fund) return;
    this.screen = screen;
    this.notice = null;
    if (screen === 'lobby') {
      this.matchAddress = null;
      this.match = null;
      this.matchGone = false;
      this.updateUrl(null);
      this.nextLobbyPoll = 0;
    }
    this.emit();
    if (screen === 'lobby') void this.refreshLobby();
    if (screen === 'player') void this.refreshAccount();
  }

  async place(x: number, y: number): Promise<void> {
    const match = this.match;
    if (!match || !this.player || this.busy) return;
    const view = matchViewFor(this.matchContext(match));
    if (!view.canPlace) {
      if (view.phase === 'active' && view.turn !== view.you && view.you) this.setNotice("It's not your turn yet.", 'info');
      else if (view.phase === 'active' && view.you && this.now() > (view.deadline ?? 0)) this.setNotice('Your turn timer ran out.', 'info');
      return;
    }
    if ((view.board[y * view.boardW + x] ?? 0) !== 0) {
      this.setNotice('That square is already taken.', 'info');
      return;
    }
    const player = this.player;
    await this.run('Saving your move…', async () => {
      await player.play(match, x, y);
      this.botNextMoveAt = this.clock() + (this.options.botDelayMs ?? 500);
      await this.refreshMatch();
    });
  }

  async act(action: MatchAction): Promise<void> {
    const player = this.player;
    const match = this.match;
    switch (action) {
      case 'newGame':
        return this.createMatch(false);
      case 'playBot':
        if (match) await this.botJoin(match.address);
        return;
      case 'copyInvite':
        return this.copyInvite();
      case 'backToLobby':
        this.showScreen('lobby');
        return;
      case 'joinMatch':
        if (this.matchAddress) await this.joinMatch(this.matchAddress);
        return;
      default:
        break;
    }
    if (!match) return;
    if (!player) {
      this.needPlayer();
      return;
    }
    if (action === 'resign') {
      await this.run('Resigning…', async () => {
        await player.resign(match);
        await this.refreshMatch();
      });
    } else if (action === 'claimTimeout') {
      await this.run('Claiming the win…', async () => {
        await player.claimTimeout(match);
        await this.refreshMatch();
      });
    } else if (action === 'closeMatch') {
      await this.closeMatch(match);
    } else if (action === 'cancelMatch') {
      await this.run('Cancelling the match…', async () => {
        await player.cancelMatch(match.address);
        this.afterRemoved('Match cancelled. The rent went back to you.');
      });
    }
  }

  async lobbyAction(action: 'join' | 'open' | 'cancel' | 'close', match: string): Promise<void> {
    const address = match as Address;
    if (action === 'open') return this.openMatch(address);
    if (action === 'join') return this.joinMatch(address);
    const player = this.player;
    if (!player) {
      this.needPlayer();
      return;
    }
    const chain = this.chain;
    if (!chain) return;
    if (action === 'cancel') {
      await this.run('Cancelling the match…', async () => {
        await player.cancelMatch(address);
        this.log.add('info', 'Match cancelled. The rent went back to you.');
        await this.refreshLobby();
      });
    } else {
      const view = await fetchMatchView(chain.rpc, address);
      if (!view) {
        this.setNotice("That match isn't on this chain any more.", 'info');
        await this.refreshLobby();
        return;
      }
      await this.closeMatch(view);
    }
  }

  async playerAction(action: PlayerAction): Promise<void> {
    const chain = this.chain;
    if (!chain) return;
    switch (action.kind) {
      case 'createMatch':
        return this.createMatch(false);
      case 'playBotOnChain':
        return this.createMatch(true);
      case 'refresh':
        return this.refreshAccount();
      case 'topUp':
        if (this.mode !== 'local' || !this.player) return;
        await this.run('Getting test SOL from the local chain…', async () => {
          await this.topUp(true);
        });
        return;
      case 'createGuest':
        if (this.mode !== 'devnet') return;
        await this.run('Making a guest player…', async () => {
          const burner = await createBurner({ cluster: chain.cluster, storage: this.options.storage, slot: 'player' });
          this.usePlayer(ChainPlayer.fromBurner(chain, burner, this.playerOptions()), 'guest');
          this.log.add('info', `You're playing as a guest (${shortAddress(burner.address)}). It holds only test SOL.`);
          await this.refreshAccount();
        });
        return;
      case 'forgetGuest':
        if (this.mode !== 'devnet' || this.playerKind !== 'guest') return;
        forgetBurner({ cluster: chain.cluster, storage: this.options.storage, slot: 'player' });
        this.player = null;
        this.playerKind = 'none';
        this.balance = null;
        this.registered = false;
        this.log.add('info', 'Forgot this guest player. Its test SOL is gone with it.');
        this.emit();
        return;
      case 'connectWallet': {
        const wallets = this.ensureWallets();
        if (!wallets) return;
        await this.run('Waiting for your wallet…', async () => {
          await wallets.connect(action.name);
          this.adoptWallet();
          await this.refreshAccount();
        });
        return;
      }
      case 'disconnectWallet': {
        const wallets = this.wallets;
        if (!wallets) return;
        await wallets.disconnect();
        this.walletName = null;
        this.player = null;
        this.playerKind = 'none';
        await this.loadPlayer();
        this.emit();
        return;
      }
      case 'sendFunding':
        return this.sendFunding();
    }
  }

  /** Runs every poll right away (the clock, the account, the lobby or match, the bot) and waits for it. */
  async pollNow(): Promise<void> {
    if (this.tickHandle !== null) this.timers.clearTimeout(this.tickHandle);
    this.tickHandle = null;
    this.nextAccountPoll = 0;
    this.nextLobbyPoll = 0;
    this.nextMatchPoll = 0;
    this.botNextMoveAt = 0;
    await this.tick();
  }

  dispose(): void {
    this.disposed = true;
    if (this.tickHandle !== null) this.timers.clearTimeout(this.tickHandle);
    this.wallets?.dispose();
    this.changed.clear();
  }

  // --- players ------------------------------------------------------------------------------------

  private playerOptions() {
    return {
      label: 'You',
      log: this.log,
      names: this.names,
      sendOptions: { onStage: (stage: SendStage) => this.onStage(stage) },
    };
  }

  private onStage(stage: SendStage): void {
    if (!this.busy) return;
    const words: Record<SendStage, string> = {
      build: 'Preparing…',
      simulate: 'Checking it with the rulebook…',
      sign: this.playerKind === 'wallet' ? 'Waiting for your wallet…' : 'Signing…',
      send: 'Sending…',
      confirm: 'Waiting for the chain to save it…',
    };
    this.busy = words[stage];
    this.emit();
  }

  private usePlayer(player: ChainPlayer, kind: PlayerKind): void {
    this.player = player;
    this.playerKind = kind;
    this.balance = null;
    this.registered = false;
    this.funding = null;
  }

  private async loadPlayer(): Promise<void> {
    const chain = this.chain;
    if (!chain) return;
    if (this.mode === 'local') {
      const burner = await loadOrCreateBurner({ cluster: chain.cluster, storage: this.options.storage, slot: 'player' });
      this.usePlayer(ChainPlayer.fromBurner(chain, burner, this.playerOptions()), 'burner');
      // The bot's burner from an earlier visit, so a reload carries on a match against it.
      const config = this.configAddress;
      if (config && !this.bot) {
        this.bot = new OnChainBot({ chain, config, storage: this.options.storage, log: this.log, names: this.names });
        await this.bot.loadExisting();
      }
      await this.topUp(false);
      await this.ensureRegistered();
      return;
    }
    // devnet: a connected wallet wins, then a saved guest; otherwise the player picks one.
    const wallets = this.ensureWallets();
    if (wallets && this.adoptWallet()) {
      await this.refreshAccount();
      return;
    }
    const guest = await loadBurner({ cluster: chain.cluster, storage: this.options.storage, slot: 'player' });
    if (guest) {
      this.usePlayer(ChainPlayer.fromBurner(chain, guest, this.playerOptions()), 'guest');
      await this.refreshAccount();
    }
  }

  private ensureWallets(): WalletConnector | null {
    if (this.mode !== 'devnet' || !this.options.wallets) return null;
    if (!this.wallets) {
      this.wallets = this.options.wallets();
      this.wallets.subscribe(() => {
        // A wallet that connects (or switches account) by itself becomes the player.
        const connected = this.wallets?.summary().connected ?? null;
        if (connected && (this.playerKind !== 'wallet' || this.player?.address !== connected.address)) {
          if (this.adoptWallet()) void this.refreshAccount();
        } else if (!connected && this.playerKind === 'wallet') {
          this.player = null;
          this.playerKind = 'none';
          this.walletName = null;
          void this.loadPlayer().then(() => this.emit());
        }
        this.emit();
      });
    }
    return this.wallets;
  }

  /** Makes the connected wallet the player, if one is connected and allowed on this chain. */
  private adoptWallet(): boolean {
    const chain = this.chain;
    const wallets = this.wallets;
    const connected = wallets?.summary().connected;
    if (!chain || !wallets || !connected) return false;
    try {
      const signer = wallets.signerFor(chain);
      this.usePlayer(new ChainPlayer(chain, signer, this.playerOptions()), 'wallet');
      this.walletName = connected.name;
      return true;
    } catch (err) {
      this.setNotice(explainFailure(err).message, 'problem');
      return false;
    }
  }

  private needPlayer(): void {
    this.screen = 'player';
    this.setNotice(this.mode === 'devnet' ? 'Join as a guest or connect a wallet first.' : 'Your test player is still loading.', 'info');
  }

  /** Local chain: tops the burner up with fake SOL when it runs low (or always when asked). */
  private async topUp(always: boolean): Promise<void> {
    const chain = this.chain;
    const player = this.player;
    if (!chain || !player || this.mode !== 'local') return;
    const balance = await fetchBalance(chain.rpc, player.address);
    if (always || balance < LOCAL_LOW) {
      await chain.airdrop(player.address, LOCAL_TOP_UP);
      this.log.add('info', `Your test key got ${formatSol(LOCAL_TOP_UP)} SOL from the local chain (fake money).`);
      this.balance = await fetchBalance(chain.rpc, player.address);
    } else {
      this.balance = balance;
    }
  }

  private async ensureRegistered(): Promise<void> {
    const chain = this.chain;
    const player = this.player;
    const config = this.configAddress;
    if (!chain || !player || !config || this.registered) return;
    const statsAddress = await findPlayerStatsAddress(config, player.address, chain.programAddress);
    const stats = await fetchPlayerStats(chain.rpc, statsAddress);
    if (!stats) {
      await player.register(config);
      this.balance = await fetchBalance(chain.rpc, player.address);
    }
    this.registered = true;
  }

  private async refreshAccount(): Promise<void> {
    const chain = this.chain;
    const player = this.player;
    if (!chain || !player) {
      this.emit();
      return;
    }
    try {
      const before = this.balance;
      this.balance = await fetchBalance(chain.rpc, player.address);
      if (this.mode === 'devnet') {
        if (!this.funding && this.fundingRpc && this.settings) {
          this.funding = await estimateFunding(this.fundingRpc, player.signer, { cells: this.settings.boardW * this.settings.boardH });
        }
        const enough = this.balance >= this.minimumToPlay();
        if (enough && !this.registered) {
          if (before !== null && before < this.balance) this.log.add('info', "You're funded. Create or join a match.");
          await this.ensureRegistered();
        }
      }
    } catch (err) {
      this.setNotice(explainFailure(err).message, 'problem');
    }
    this.emit();
  }

  /** The least a devnet player needs before the game tries to send anything for them. */
  private minimumToPlay(): bigint {
    const estimate = this.funding;
    if (!estimate) return 10_000_000n;
    return estimate.rentLamports / 2n;
  }

  private async ensureReady(): Promise<boolean> {
    const chain = this.chain;
    if (!chain) return false;
    if (!this.player) {
      this.needPlayer();
      return false;
    }
    if (this.mode === 'local') {
      await this.topUp(false);
    } else {
      this.balance = await fetchBalance(chain.rpc, this.player.address);
      if (this.balance < this.minimumToPlay()) {
        this.screen = 'player';
        this.setNotice(
          this.playerKind === 'guest'
            ? 'Your guest has no test SOL yet. Send the fund-a-friend link to the person who shared the game.'
            : 'Your wallet needs a little devnet SOL first. Ask the person who shared the game to fund it.',
          'info',
        );
        return false;
      }
    }
    await this.ensureRegistered();
    return true;
  }

  // --- matches ------------------------------------------------------------------------------------

  private viewer(): Viewer {
    return { me: this.player?.address ?? null, bot: this.bot?.address ?? null, mode: this.mode, botAvailable: this.mode === 'local' };
  }

  private inviteUrl(match: string): string {
    const url = new URL(this.options.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('mode', this.mode);
    url.searchParams.set('match', match);
    return url.toString();
  }

  private updateUrl(match: string | null): void {
    const url = new URL(this.options.location.href);
    if (match) url.searchParams.set('match', match);
    else url.searchParams.delete('match');
    url.searchParams.delete('fund');
    url.searchParams.set('mode', this.mode);
    this.options.location.replace(url.toString());
  }

  private matchContext(match: ChainMatch) {
    return {
      match,
      viewer: this.viewer(),
      config: this.options.config,
      now: this.now(),
      busy: this.busy !== null,
      records: this.records,
      inviteUrl: this.inviteUrl(match.address),
    };
  }

  private async openMatch(address: Address): Promise<void> {
    this.screen = 'play';
    this.matchAddress = address;
    this.match = null;
    this.matchGone = false;
    this.notice = null;
    this.updateUrl(address);
    this.emit();
    await this.refreshMatch();
    this.nextMatchPoll = this.clock() + this.poll.match;
  }

  private async refreshMatch(): Promise<void> {
    const chain = this.chain;
    const address = this.matchAddress;
    if (!chain || !address) return;
    let view: ChainMatch | null;
    try {
      view = await fetchMatchView(chain.rpc, address);
    } catch (err) {
      this.setNotice(explainFailure(err, { host: chain.cluster.host }).message, 'problem');
      return;
    }
    if (this.matchAddress !== address) return; // the player moved on while this was loading
    if (!view) {
      if (!this.matchGone) {
        this.matchGone = true;
        this.match = null;
        this.setNotice("That match isn't on this chain any more. It may have been closed, or the local chain restarted.", 'info');
      }
      return;
    }
    const previous = this.match;
    this.logChanges(previous, view);
    this.match = view;
    await this.refreshRecords(view, previous);
    this.emit();
  }

  /** Writes plain lines for what the other player did, found by comparing two reads of the match. */
  private logChanges(previous: ChainMatch | null, next: ChainMatch): void {
    if (!previous || previous.address !== next.address) return;
    const me = this.player?.address ?? null;
    const bot = this.bot?.address ?? null;
    const isOther = (address: string) => address !== me && address !== bot;
    if (previous.status === MatchStatus.WaitingForOpponent && next.status !== MatchStatus.WaitingForOpponent && isOther(next.playerO)) {
      this.log.add('info', 'On chain: the other player joined the match.');
    }
    const before = boardOf(previous);
    const after = boardOf(next);
    after.forEach((piece, index) => {
      if (piece === 0 || before[index] !== 0) return;
      const owner = piece === 1 ? next.playerX : next.playerO;
      if (!isOther(owner)) return;
      const x = index % next.boardW;
      const y = Math.floor(index / next.boardW);
      this.log.add('info', `On chain: ${describeAction({ kind: 'place', piece: piece === 1 ? 'X' : 'O', x, y, who: 'the other player' }, this.names)}.`);
    });
    if (previous.status !== next.status) {
      const mine = pieceOf(next, me);
      if (next.status === MatchStatus.XWon || next.status === MatchStatus.OWon) {
        const winner = next.status === MatchStatus.XWon ? 'X' : 'O';
        const winnerIsBot = (winner === 'X' ? next.playerX : next.playerO) === bot;
        this.log.add(
          'info',
          winner === mine ? 'The match is over: you won.' : winnerIsBot ? 'The match is over: the bot won.' : mine ? 'The match is over: the other player won.' : `The match is over: ${winner} won.`,
        );
      } else if (next.status === MatchStatus.Draw) {
        this.log.add('info', 'The match is over: a draw.');
      } else if (next.status === MatchStatus.Active && previous.status === MatchStatus.Revealing) {
        const first = next.turn === 1 ? 'X' : 'O';
        this.log.add('info', `The coin flip is settled: ${first === mine ? 'you move' : first === 'X' ? 'X moves' : 'O moves'} first.`);
      }
    }
  }

  private async refreshRecords(view: ChainMatch, previous: ChainMatch | null): Promise<void> {
    const chain = this.chain;
    const config = this.configAddress;
    if (!chain || !config) return;
    const players = [view.playerX, ...(view.status !== MatchStatus.WaitingForOpponent ? [view.playerO] : [])];
    const ended = previous && previous.status !== view.status && view.status >= MatchStatus.XWon;
    const wanted = players.filter((p) => ended || !this.records.has(p));
    if (wanted.length === 0) return;
    try {
      await Promise.all(
        wanted.map(async (p) => {
          const stats = await fetchPlayerStats(chain.rpc, await findPlayerStatsAddress(config, p as Address, chain.programAddress));
          if (stats) this.records.set(p, { wins: stats.wins, losses: stats.losses, draws: stats.draws });
        }),
      );
    } catch {
      // Records are a nice extra; the match still works without them.
    }
  }

  private async createMatch(withBot: boolean): Promise<void> {
    const chain = this.chain;
    const config = this.configAddress;
    if (!chain || !config || this.busy) return;
    if (withBot && this.mode !== 'local') return;
    await this.run(withBot ? 'Opening a match for you and the bot…' : 'Opening a match…', async () => {
      if (!(await this.ensureReady())) return;
      const player = this.player;
      if (!player) return;
      if (this.settings?.paused) throw new Error('New matches are paused for now.');
      let secret: Uint8Array | undefined;
      if (this.settings?.coinFlip) secret = newSecret();
      const address = await player.createMatch(config, newMatchId(), secret ? { secret } : {});
      if (secret) this.secrets.save(address, secret);
      await this.openMatchInside(address);
      if (withBot) await this.botJoinInside(address);
    });
  }

  /** openMatch without the busy check (used inside run()). */
  private async openMatchInside(address: Address): Promise<void> {
    this.screen = 'play';
    this.matchAddress = address;
    this.match = null;
    this.matchGone = false;
    this.updateUrl(address);
    await this.refreshMatch();
  }

  private async joinMatch(address: Address): Promise<void> {
    const chain = this.chain;
    if (!chain || this.busy) return;
    await this.run('Joining the match…', async () => {
      if (!(await this.ensureReady())) return;
      const player = this.player;
      if (!player) return;
      const view = await fetchMatchView(chain.rpc, address);
      if (!view) throw new Error("That match isn't on this chain any more.");
      let secret: Uint8Array | undefined;
      if (usesCoinFlip(view)) secret = newSecret();
      await player.joinMatch(view, secret ? { secret } : {});
      if (secret) this.secrets.save(address, secret);
      await this.openMatchInside(address);
    });
  }

  private async botJoin(address: Address): Promise<void> {
    if (this.mode !== 'local' || this.busy) return;
    await this.run('The bot is joining your match…', async () => {
      await this.botJoinInside(address);
    });
  }

  private async botJoinInside(address: Address): Promise<void> {
    const chain = this.chain;
    const config = this.configAddress;
    if (!chain || !config) return;
    if (!this.bot) this.bot = new OnChainBot({ chain, config, storage: this.options.storage, log: this.log, names: this.names });
    const view = await fetchMatchView(chain.rpc, address);
    if (!view) throw new Error("That match isn't on this chain any more.");
    await this.bot.join(view);
    this.botNextMoveAt = this.clock() + (this.options.botDelayMs ?? 500);
    await this.refreshMatch();
  }

  private async closeMatch(match: ChainMatch): Promise<void> {
    const player = this.player;
    if (!player) {
      this.needPlayer();
      return;
    }
    await this.run('Closing the match…', async () => {
      await player.closeMatch(match);
      if (this.screen === 'play' && this.matchAddress === match.address) this.afterRemoved('Match closed. The rent went back to its creator.');
      else await this.refreshLobby();
    });
  }

  private afterRemoved(sentence: string): void {
    this.matchAddress = null;
    this.match = null;
    this.screen = 'lobby';
    this.updateUrl(null);
    this.notice = sentence;
    this.noticeKind = 'info';
    this.nextLobbyPoll = 0;
  }

  private async copyInvite(): Promise<void> {
    const match = this.match;
    if (!match) return;
    const url = this.inviteUrl(match.address);
    try {
      await navigator.clipboard.writeText(url);
      this.setNotice('Invite link copied. Open it in another browser window or send it to a friend.', 'info');
    } catch {
      this.setNotice(`Copy this invite link: ${url}`, 'info');
    }
  }

  // --- lobby and funding views --------------------------------------------------------------------

  private async refreshLobby(): Promise<void> {
    const chain = this.chain;
    const config = this.configAddress;
    if (!chain || !config) return;
    try {
      const me = this.player?.address ?? null;
      const [open, mine] = await Promise.all([
        listOpenMatches(chain.rpc, config, chain.programAddress),
        me ? listPlayerMatches(chain.rpc, config, me, chain.programAddress) : Promise.resolve([]),
      ]);
      this.lobbyOpen = open.filter((m) => m.playerX !== me).sort((a, b) => Number(b.createdAt - a.createdAt));
      this.lobbyMine = mine;
      this.lobbyError = null;
    } catch (err) {
      this.lobbyError = explainFailure(err, { host: chain.cluster.host }).message;
    }
    this.lobbyLoaded = true;
    this.nextLobbyPoll = this.clock() + this.poll.lobby;
    this.emit();
  }

  private lobbyView(): LobbyView | null {
    if (!this.chain) return null;
    const viewer = this.viewer();
    return {
      open: this.lobbyOpen.map((m) => lobbyRowFor(m, viewer)),
      mine: this.lobbyMine.map((m) => lobbyRowFor(m, viewer)),
      loading: !this.lobbyLoaded,
      error: this.lobbyError,
      paused: this.settings?.paused ?? false,
    };
  }

  private playerView(): PlayerView | null {
    if (!this.chain) return null;
    const summary = this.wallets?.summary();
    const address = this.player?.address ?? null;
    let fundUrl: string | null = null;
    if (this.mode === 'devnet' && this.playerKind === 'guest' && address) {
      const url = new URL(this.options.location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('mode', 'devnet');
      url.searchParams.set('fund', address);
      fundUrl = url.toString();
    }
    return {
      kind: this.playerKind,
      address,
      balance: this.balance,
      registered: this.registered,
      fundUrl,
      wallets: summary?.wallets ?? [],
      walletName: this.walletName,
      suggestedFunding: this.funding?.lamports ?? null,
    };
  }

  private async refreshFund(): Promise<void> {
    const chain = this.chain;
    const fund = this.fund;
    if (!chain || !fund) return;
    try {
      fund.recipientBalance = await fetchBalance(chain.rpc, fund.recipient);
      if (!this.funding && this.fundingRpc && this.settings && this.player) {
        this.funding = await estimateFunding(this.fundingRpc, this.player.signer, { cells: this.settings.boardW * this.settings.boardH });
      }
      fund.problem = null;
    } catch (err) {
      fund.problem = explainFailure(err).message;
    }
    this.emit();
  }

  private fundView(): FundView | null {
    const fund = this.fund;
    if (!fund) return null;
    const amount = this.funding?.lamports ?? null;
    const problem =
      fund.problem ??
      (!this.player
        ? 'To send test SOL, use a funded guest or connect a wallet first (Player).'
        : this.player.address === fund.recipient
          ? 'This is your own player. Send the link to the person who shared the game instead.'
          : amount !== null && this.balance !== null && this.balance < amount + 10_000n
            ? `Your player has ${formatSol(this.balance)} test SOL, which is not enough to send ${formatSol(amount)}.`
            : null);
    return {
      recipient: fund.recipient,
      amount,
      recipientBalance: fund.recipientBalance,
      canSend: problem === null && amount !== null && !fund.sent && this.busy === null,
      sent: fund.sent,
      problem,
    };
  }

  private async sendFunding(): Promise<void> {
    const chain = this.chain;
    const fund = this.fund;
    const player = this.player;
    const view = this.fundView();
    if (!chain || !fund || !player || !view?.canSend || view.amount === null) return;
    const amount = view.amount;
    await this.run('Sending test SOL…', async () => {
      await sendTestSol({
        chain,
        signer: player.signer,
        recipient: fund.recipient,
        lamports: amount,
        log: this.log,
        describe: `You sent ${formatSol(amount)} test SOL to ${shortAddress(fund.recipient)}`,
      });
      fund.sent = true;
      await this.refreshFund();
      await this.refreshAccount();
    });
  }

  // --- polling ------------------------------------------------------------------------------------

  private async refreshClock(): Promise<void> {
    const chain = this.chain;
    if (!chain) return;
    try {
      const chainNow = Number(await chain.now());
      this.clockOffset = chainNow - this.clock() / 1000;
    } catch {
      // Keep the last offset; the countdown is an estimate and the chain decides anyway.
    }
  }

  private scheduleTick(): void {
    if (this.disposed) return;
    this.tickHandle = this.timers.setTimeout(() => void this.tick(), TICK_MS);
  }

  private async tick(): Promise<void> {
    if (this.disposed) return;
    if (this.ticking || (this.options.visible && !this.options.visible())) {
      this.scheduleTick();
      return;
    }
    this.ticking = true;
    try {
      const now = this.clock();
      if (now >= this.nextAccountPoll) {
        this.nextAccountPoll = now + this.poll.account;
        await this.refreshClock();
        if (this.screen === 'player' || this.mode === 'devnet') await this.refreshAccount();
        if (this.screen === 'fund') await this.refreshFund();
      }
      if (this.screen === 'play' && this.matchAddress && !this.busy && now >= this.nextMatchPoll) {
        this.nextMatchPoll = now + this.poll.match;
        await this.refreshMatch();
      }
      if (this.screen === 'lobby' && !this.busy && now >= this.nextLobbyPoll) await this.refreshLobby();
      await this.autoReveal();
      await this.botTurn();
      this.checkExpiry();
    } finally {
      this.ticking = false;
      this.scheduleTick();
    }
  }

  /** Shows the claim button the moment a deadline passes (the chain decides; this only redraws). */
  private checkExpiry(): void {
    const match = this.match;
    const deadline = match && (match.status === MatchStatus.Active || match.status === MatchStatus.Revealing) ? Number(match.deadline) : null;
    const expired = deadline !== null && this.now() > deadline;
    if (expired !== this.lastExpired) {
      this.lastExpired = expired;
      this.emit();
    }
  }

  /** Reveals this player's coin-flip secret as soon as the match asks for it. */
  private async autoReveal(): Promise<void> {
    const match = this.match;
    const player = this.player;
    if (!match || !player || this.busy || match.status !== MatchStatus.Revealing) return;
    const mine = pieceOf(match, player.address);
    if (!mine || revealedBy(match, mine) || this.now() > Number(match.deadline)) return;
    const secret = this.secrets.load(match.address);
    if (!secret) return;
    await this.run('Revealing your coin-flip secret…', async () => {
      await player.reveal(match.address, secret);
      this.secrets.forget(match.address);
      await this.refreshMatch();
    });
  }

  private async botTurn(): Promise<void> {
    const bot = this.bot;
    const match = this.match;
    if (!bot || !match || this.busy || this.clock() < this.botNextMoveAt) return;
    if (pieceOf(match, bot.address) === null) return;
    try {
      const acted = await bot.act(match, this.now());
      if (acted) {
        this.botNextMoveAt = this.clock() + (this.options.botDelayMs ?? 500);
        await this.refreshMatch();
      } else if (match.status === MatchStatus.Active && match.turn === (match.playerX === bot.address ? 1 : 2)) {
        this.botNextMoveAt = this.clock() + 250;
      }
    } catch (err) {
      this.setNotice(`The bot couldn't move: ${explainFailure(err).message}`, 'problem');
      this.botNextMoveAt = this.clock() + 3000;
    }
  }

  // --- helpers ------------------------------------------------------------------------------------

  /** Runs one player action with a busy line, turning any failure into a plain sentence. */
  private async run(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = label;
    this.notice = null;
    this.emit();
    try {
      await fn();
      // Every action costs a fee (and closing gives rent back), so show the new balance.
      const chain = this.chain;
      const player = this.player;
      if (chain && player) this.balance = await fetchBalance(chain.rpc, player.address).catch(() => this.balance);
    } catch (err) {
      const chain = this.chain;
      this.notice = explainFailure(err, chain ? { host: chain.cluster.host, programAddress: chain.programAddress } : {}).message;
      this.noticeKind = 'problem';
    } finally {
      this.busy = null;
      if (!this.disposed) this.emit();
    }
  }

  private setNotice(text: string, kind: 'info' | 'problem'): void {
    this.notice = text;
    this.noticeKind = kind;
    this.emit();
  }

  private emit(): void {
    if (!this.disposed) this.changed.emit();
  }
}

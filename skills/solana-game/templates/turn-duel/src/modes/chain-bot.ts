// "Play the bot on chain" (local mode): a second burner in the same tab joins your match and
// plays with the same strategy as practice mode (src/bot/strategy.ts). Every bot move is a real
// transaction checked by the program, so one window is enough to try the whole chain flow.

import { chooseMove } from '../bot/strategy';
import {
  ChainPlayer,
  MatchStatus,
  computeCommitment,
  fetchBalance,
  fetchPlayerStats,
  findPlayerStatsAddress,
  loadBurner,
  loadOrCreateBurner,
  newSecret,
  revealedBy,
  toGameState,
  usesCoinFlip,
  type Address,
  type GameChain,
  type KeyValueStorage,
  type MatchView as ChainMatch,
  type PieceNames,
  type TxLog,
} from '../kernel';
import { Game } from '../rules';
import { SecretStore } from './secrets';

const BOT_FUNDS = 2_000_000_000n;
const LOW_BALANCE = 200_000_000n;

export class OnChainBot {
  private readonly chain: GameChain;
  private readonly config: Address;
  private readonly storage: KeyValueStorage;
  private readonly log: TxLog;
  private readonly names: PieceNames;
  private readonly secrets: SecretStore;
  private player: ChainPlayer | null = null;
  private registered = false;
  private busy = false;

  constructor(input: { chain: GameChain; config: Address; storage: KeyValueStorage; log: TxLog; names: PieceNames }) {
    this.chain = input.chain;
    this.config = input.config;
    this.storage = input.storage;
    this.log = input.log;
    this.names = input.names;
    this.secrets = new SecretStore(input.storage, 'bot');
  }

  get address(): Address | null {
    return this.player?.address ?? null;
  }

  /** Loads the bot's saved burner without making one, so a reload can carry on a running match. */
  async loadExisting(): Promise<void> {
    if (this.player) return;
    const burner = await loadBurner({ cluster: this.chain.cluster, storage: this.storage, slot: 'bot' });
    if (burner) this.player = ChainPlayer.fromBurner(this.chain, burner, { label: 'Bot', log: this.log, names: this.names });
  }

  /** Loads the bot's burner (the same one each visit), funds it on the local chain and registers it. */
  async prepare(): Promise<ChainPlayer> {
    if (!this.player) {
      const burner = await loadOrCreateBurner({ cluster: this.chain.cluster, storage: this.storage, slot: 'bot' });
      this.player = ChainPlayer.fromBurner(this.chain, burner, { label: 'Bot', log: this.log, names: this.names });
    }
    const player = this.player;
    const balance = await fetchBalance(this.chain.rpc, player.address);
    if (balance < LOW_BALANCE) await this.chain.airdrop(player.address, BOT_FUNDS);
    if (!this.registered) {
      const stats = await fetchPlayerStats(this.chain.rpc, await findPlayerStatsAddress(this.config, player.address, this.chain.programAddress));
      if (!stats) await player.register(this.config);
      this.registered = true;
    }
    return player;
  }

  /** Joins an open match as O. */
  async join(match: ChainMatch): Promise<void> {
    const player = await this.prepare();
    let secret: Uint8Array | undefined;
    if (usesCoinFlip(match)) {
      secret = newSecret();
      this.secrets.save(match.address, secret);
    }
    await player.joinMatch(match, secret ? { secret } : {});
  }

  /** Takes the bot's turn (or reveals its coin-flip secret) when it is due. Returns true if it sent something. */
  async act(match: ChainMatch, now: number): Promise<boolean> {
    const player = this.player;
    if (!player || this.busy) return false;
    const piece = match.playerX === player.address ? 1 : match.playerO === player.address ? 2 : 0;
    if (piece === 0) return false;
    this.busy = true;
    try {
      if (match.status === MatchStatus.Revealing && now <= Number(match.deadline)) {
        const already = revealedBy(match, piece === 1 ? 'X' : 'O');
        const secret = this.secrets.load(match.address);
        if (already || !secret) return false;
        const commitment = await computeCommitment(secret, match.address, player.address);
        const stored = piece === 1 ? match.commitX : match.commitO;
        if (!commitment.every((byte, i) => byte === stored[i])) return false;
        await player.reveal(match.address, secret);
        this.secrets.forget(match.address);
        return true;
      }
      // The other player let their timer run out: claim the win, like any player may (with a
      // little slack, because this clock is only an estimate of the chain's).
      const expired = now > Number(match.deadline) + 2;
      const otherOnClock =
        match.status === MatchStatus.Active ? match.turn !== piece : match.status === MatchStatus.Revealing && revealedBy(match, piece === 1 ? 'X' : 'O');
      if (expired && otherOnClock) {
        await player.claimTimeout(match);
        return true;
      }
      if (match.status !== MatchStatus.Active || match.turn !== piece || now > Number(match.deadline)) return false;
      const game = Game.fromState(toGameState(match));
      if (!game.ok) return false;
      const move = chooseMove(game.value, { seed: match.address });
      if (!move) return false;
      await player.play(match, move.x, move.y);
      return true;
    } finally {
      this.busy = false;
    }
  }
}

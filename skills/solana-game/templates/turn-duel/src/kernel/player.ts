// One player key acting on a chain: every game action as one call that builds the instruction,
// sends it through the simulate-first pipeline (send.ts) and writes a plain-English log line.
//
// The browser game and the bots both use this, so a bot match exercises the same code a human
// player does.

import type { Address, Instruction, ReadonlyUint8Array, TransactionSigner } from '@solana/kit';

import type { Burner } from './burner';
import type { GameChain } from './chain';
import { GameTxError, explainFailure } from './errors';
import { DEFAULT_PIECE_NAMES, failedLine, savedLine, type LogAction, type PieceNames, type TxLog } from './log';
import type { ClusterInfo } from './network';
import {
  DEFAULT_SETTINGS,
  cancelMatchInstruction,
  claimTimeoutInstruction,
  closeMatchInstruction,
  computeCommitment,
  createMatchInstruction,
  fetchMatchView,
  findMatchAddress,
  initConfigInstruction,
  joinMatchInstruction,
  playInstruction,
  registerPlayerInstruction,
  resignInstruction,
  revealInstruction,
  setPausedInstruction,
  updateConfigInstruction,
  type GameSettings,
  type MatchRef,
} from './program';
import { sendAndConfirm, type SendOptions, type SentTransaction } from './send';

export interface ChainPlayerOptions {
  /** How log lines name this player, such as "bot X" (default: X or O for moves, "You" otherwise). */
  readonly label?: string;
  readonly log?: TxLog;
  readonly names?: PieceNames;
  /** The network the wallet belongs to (a burner's cluster). Sending to another network is refused. */
  readonly walletCluster?: ClusterInfo;
  readonly sendOptions?: SendOptions;
}

export class ChainPlayer {
  readonly chain: GameChain;
  readonly signer: TransactionSigner;
  private readonly options: ChainPlayerOptions;

  constructor(chain: GameChain, signer: TransactionSigner, options: ChainPlayerOptions = {}) {
    this.chain = chain;
    this.signer = signer;
    this.options = options;
  }

  /** A player backed by a burner wallet; it refuses to send on any network but the burner's own. */
  static fromBurner(chain: GameChain, burner: Burner, options: Omit<ChainPlayerOptions, 'walletCluster'> = {}): ChainPlayer {
    return new ChainPlayer(chain, burner.signer, { ...options, walletCluster: burner.cluster });
  }

  get address(): Address {
    return this.signer.address;
  }

  private assertSameNetwork(): void {
    const wallet = this.options.walletCluster;
    if (!wallet) return;
    const here = this.chain.cluster;
    if (wallet.name !== here.name || wallet.genesisHash !== here.genesisHash) {
      throw new GameTxError(
        { kind: 'refused', message: `This wallet belongs to another network (${wallet.host}), but the game is connected to ${here.host}. Nothing was sent.` },
        'build',
      );
    }
  }

  /** Sends instructions as one transaction and logs the result in plain English. */
  async send(action: LogAction, instructions: readonly Instruction[]): Promise<SentTransaction> {
    const names = this.options.names ?? DEFAULT_PIECE_NAMES;
    const labelled: LogAction = this.options.label && action.who === undefined ? { ...action, who: this.options.label } : action;
    try {
      this.assertSameNetwork();
      const sent = await sendAndConfirm(this.chain.transport, this.signer, instructions, {
        programAddress: this.chain.programAddress,
        host: this.chain.cluster.host,
        ...this.options.sendOptions,
      });
      this.options.log?.add('saved', savedLine(labelled, this.chain.cluster, names), sent.signature);
      return sent;
    } catch (err) {
      const failure = explainFailure(err, { programAddress: this.chain.programAddress, host: this.chain.cluster.host });
      this.options.log?.add('failed', failedLine(labelled, failure.message, names));
      throw err instanceof GameTxError ? err : new GameTxError(failure, 'build', { cause: err });
    }
  }

  private get program() {
    return { programAddress: this.chain.programAddress };
  }

  /** The match fields the move instructions need, read from the chain when only an address is given. */
  async matchRef(match: Address | MatchRef): Promise<MatchRef> {
    if (typeof match !== 'string') return match;
    const view = await fetchMatchView(this.chain.rpc, match);
    if (!view) {
      throw new GameTxError({ kind: 'chain', message: "That match doesn't exist on this chain (it may have been closed)." }, 'build');
    }
    return view;
  }

  private pieceIn(match: MatchRef): 'X' | 'O' {
    return match.playerX === this.address ? 'X' : 'O';
  }

  /** Sets up a game (the signer becomes its authority). Returns the config address. */
  async initConfig(slug: string, settings: GameSettings = DEFAULT_SETTINGS): Promise<Address> {
    const { instruction, config } = await initConfigInstruction({ authority: this.signer, slug, settings, ...this.program });
    await this.send({ kind: 'initConfig', slug }, [instruction]);
    return config;
  }

  async updateConfig(config: Address, settings: GameSettings): Promise<void> {
    await this.send({ kind: 'updateConfig' }, [updateConfigInstruction({ authority: this.signer, config, settings, ...this.program })]);
  }

  async setPaused(config: Address, paused: boolean): Promise<void> {
    await this.send({ kind: 'setPaused', paused }, [setPausedInstruction({ authority: this.signer, config, paused, ...this.program })]);
  }

  /** Creates this player's stats for the game. Returns the stats address. */
  async register(config: Address): Promise<Address> {
    const { instruction, stats } = await registerPlayerInstruction({ player: this.signer, config, ...this.program });
    await this.send({ kind: 'register' }, [instruction]);
    return stats;
  }

  /** Opens a match as player X. With a coin flip, pass this player's secret (it is only hashed here). */
  async createMatch(config: Address, matchId: bigint, options: { secret?: ReadonlyUint8Array } = {}): Promise<Address> {
    let commitment: Uint8Array | null = null;
    if (options.secret) {
      const match = await findMatchAddress(config, this.address, matchId, this.chain.programAddress);
      commitment = await computeCommitment(options.secret, match, this.address);
    }
    const { instruction, match } = await createMatchInstruction({ playerX: this.signer, config, matchId, commitment, ...this.program });
    await this.send({ kind: 'createMatch', coinFlip: commitment !== null }, [instruction]);
    return match;
  }

  /** Joins an open match as player O. With a coin flip, pass this player's secret. */
  async joinMatch(match: Address | MatchRef, options: { secret?: ReadonlyUint8Array } = {}): Promise<void> {
    const ref = await this.matchRef(match);
    const commitment = options.secret ? await computeCommitment(options.secret, ref.address, this.address) : null;
    const instruction = await joinMatchInstruction({ playerO: this.signer, match: ref, commitment, ...this.program });
    await this.send({ kind: 'joinMatch' }, [instruction]);
  }

  async reveal(match: Address, secret: ReadonlyUint8Array): Promise<void> {
    await this.send({ kind: 'reveal' }, [revealInstruction({ player: this.signer, match, secret, ...this.program })]);
  }

  /** Places this player's piece on (x, y). */
  async play(match: Address | MatchRef, x: number, y: number): Promise<SentTransaction> {
    const ref = await this.matchRef(match);
    const instruction = await playInstruction({ player: this.signer, match: ref, x, y, ...this.program });
    const piece = this.pieceIn(ref);
    return this.send({ kind: 'place', piece, x, y, ...(this.options.label ? { who: this.options.label } : {}) }, [instruction]);
  }

  async claimTimeout(match: Address | MatchRef): Promise<void> {
    const ref = await this.matchRef(match);
    await this.send({ kind: 'claimTimeout' }, [await claimTimeoutInstruction({ match: ref, ...this.program })]);
  }

  async resign(match: Address | MatchRef): Promise<void> {
    const ref = await this.matchRef(match);
    await this.send({ kind: 'resign' }, [await resignInstruction({ player: this.signer, match: ref, ...this.program })]);
  }

  async cancelMatch(match: Address): Promise<void> {
    await this.send({ kind: 'cancelMatch' }, [cancelMatchInstruction({ playerX: this.signer, match, ...this.program })]);
  }

  /** Closes a finished match (anyone may); the rent goes back to the match creator. */
  async closeMatch(match: Address | MatchRef): Promise<void> {
    const ref = await this.matchRef(match);
    await this.send({ kind: 'closeMatch' }, [closeMatchInstruction({ match: ref.address, playerX: ref.playerX, ...this.program })]);
  }
}

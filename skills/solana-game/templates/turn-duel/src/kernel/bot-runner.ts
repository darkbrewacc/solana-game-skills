// Bot-vs-bot matches on a real chain (in-process LiteSVM or a local validator), through the
// generated client and the same send pipeline the browser uses. After every move the chain's
// board, status, turn and move count are compared with the TypeScript rules, so a rules
// mismatch shows up as a "stuck" match with a plain-English reason.

import { chooseMove } from '../bot/strategy';
import { Game, O, X, firstMover, squareName, type GameStatus } from '../rules';
import { createBurner, memoryStorage } from './burner';
import type { GameChain } from './chain';
import { explainFailure } from './errors';
import { TxLog, type LogEntry } from './log';
import { ChainPlayer } from './player';
import {
  DEFAULT_SETTINGS,
  MatchStatus,
  checkSettings,
  fetchMatchView,
  fetchPlayerStats,
  findPlayerStatsAddress,
  matchStatusName,
  type Address,
  type GameSettings,
  type MatchView,
} from './program';

export interface BotRunOptions {
  readonly matches: number;
  readonly coinFlip?: boolean;
  /** The same seed replays the same games (coin-flip secrets included). */
  readonly seed: number;
  readonly settings?: Partial<Omit<GameSettings, 'coinFlip'>>;
  /** Progress lines, one per match. */
  readonly onLine?: (line: string) => void;
  /** Every transaction log line ("Saved on chain: ..."). */
  readonly onLog?: (entry: LogEntry) => void;
  /** Test SOL given to each bot key (default 1 SOL). */
  readonly fundLamports?: bigint;
}

export type MatchResult = 'XWon' | 'OWon' | 'Draw' | 'stuck';

export interface MatchReport {
  readonly index: number;
  readonly match: Address | null;
  readonly result: MatchResult;
  readonly moves: number;
  readonly firstMover: 'X' | 'O' | null;
  readonly closed: boolean;
  /** Why the match got stuck, in plain English. */
  readonly problem?: string;
}

export interface BotRunReport {
  readonly chain: string;
  readonly config: Address;
  readonly slug: string;
  readonly seed: number;
  readonly settings: GameSettings;
  readonly matches: readonly MatchReport[];
  readonly counts: Readonly<Record<MatchResult, number>>;
  /** Problems with the players' on-chain win/loss/draw counts. */
  readonly statsProblems: readonly string[];
  /** True when every match reached a final state and the stats agree. */
  readonly ok: boolean;
}

const RESULT_WORDS: Record<GameStatus, string> = { XWon: 'X won', OWon: 'O won', Draw: 'a draw', Active: 'still going' };

/** A deterministic 32-byte coin-flip secret for one bot in one match. */
async function botSecret(seed: number, index: number, role: 'X' | 'O'): Promise<Uint8Array> {
  const label = new TextEncoder().encode(`turn-duel bots|${seed}|${index}|${role}`);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', label));
}

function letter(piece: number): 'X' | 'O' {
  return piece === O ? 'O' : 'X';
}

/** Compares the chain's match with the TypeScript game; returns the first difference, or null. */
function parityProblem(view: MatchView, game: Game): string | null {
  for (let i = 0; i < 64; i += 1) {
    if ((view.board[i] ?? 0) !== (game.board[i] ?? 0)) return `the chain's board differs from the rules at square index ${i}`;
  }
  const chainStatus = matchStatusName(view.status);
  const rulesStatus = game.status;
  if (chainStatus !== rulesStatus) return `the chain says ${chainStatus} but the TypeScript rules say ${rulesStatus}`;
  if (view.moveCount !== game.moveCount) return `the chain counted ${view.moveCount} moves but the rules counted ${game.moveCount}`;
  if (rulesStatus === 'Active' && view.turn !== game.turn) return `the chain says it is ${letter(view.turn)}'s turn but the rules say ${letter(game.turn)}'s`;
  return null;
}

/** Sets up a game, registers two bots and plays `options.matches` full matches. */
export async function runBotMatches(chain: GameChain, options: BotRunOptions): Promise<BotRunReport> {
  const say = options.onLine ?? (() => {});
  const settings: GameSettings = { ...DEFAULT_SETTINGS, ...options.settings, coinFlip: options.coinFlip ?? false };
  const problem = checkSettings(settings);
  if (problem) throw new Error(problem);
  const seed = options.seed >>> 0;
  const fund = options.fundLamports ?? 1_000_000_000n;

  const log = new TxLog(500);
  if (options.onLog) log.subscribe(options.onLog);
  const storage = memoryStorage();
  const newBot = async (slot: string, label: string) => {
    const burner = await createBurner({ cluster: chain.cluster, storage, slot });
    await chain.airdrop(burner.address, fund);
    return ChainPlayer.fromBurner(chain, burner, { label, log });
  };
  const host = await newBot('game-master', 'the game master');
  const botX = await newBot('bot-x', 'bot X');
  const botO = await newBot('bot-o', 'bot O');

  const slug = `bots-${seed.toString(36)}`;
  const config = await host.initConfig(slug, settings);
  await botX.register(config);
  await botO.register(config);
  say(
    `Set up the game "${slug}" (${settings.boardW}x${settings.boardH} board, ${settings.winLen} in a row, coin flip ${settings.coinFlip ? 'on' : 'off'}) and registered two bot players.`,
  );

  const reports: MatchReport[] = [];
  for (let index = 1; index <= options.matches; index += 1) {
    let match: Address | null = null;
    let moves = 0;
    let first: 'X' | 'O' | null = null;
    let closed = false;
    let step = 'creating the match';
    try {
      const secretX = settings.coinFlip ? await botSecret(seed, index, 'X') : undefined;
      const secretO = settings.coinFlip ? await botSecret(seed, index, 'O') : undefined;
      match = await botX.createMatch(config, BigInt(index), secretX ? { secret: secretX } : {});
      step = 'joining the match';
      await botO.joinMatch(match, secretO ? { secret: secretO } : {});
      if (secretX && secretO) {
        step = 'revealing the coin-flip secrets';
        await botX.reveal(match, secretX);
        await botO.reveal(match, secretO);
      }

      let view = await fetchMatchView(chain.rpc, match);
      if (!view) throw new Error('the match account disappeared after joining');
      if (view.status !== MatchStatus.Active) throw new Error(`after joining, the match is ${matchStatusName(view.status)} instead of Active`);
      const expectedFirst = secretX && secretO ? firstMover(secretX, secretO) : X;
      if (view.turn !== expectedFirst) {
        throw new Error(`the chain picked ${letter(view.turn)} to move first, but the rules say ${letter(expectedFirst)}`);
      }
      first = letter(view.turn);

      const created = Game.create(view.boardW, view.boardH, view.winLen, view.turn);
      if (!created.ok) throw new Error(`the match has settings the rules refuse (${created.error})`);
      const game = created.value;
      const botSeedX = `${seed}:${index}:X`;
      const botSeedO = `${seed}:${index}:O`;

      while (game.status === 'Active') {
        if (moves >= view.boardW * view.boardH) throw new Error('the board is full but the match never ended');
        const piece = game.turn;
        const move = chooseMove(game, { seed: piece === X ? botSeedX : botSeedO });
        if (!move) throw new Error('the bot found no move although the game is still on');
        step = `move ${moves + 1} (${letter(piece)} at ${squareName(move.x, move.y)})`;
        await (piece === X ? botX : botO).play(view, move.x, move.y);
        const local = game.play(move.x, move.y);
        if (!local.ok) throw new Error(`the chain accepted a move the TypeScript rules refuse (${local.error})`);
        moves += 1;
        const next = await fetchMatchView(chain.rpc, match);
        if (!next) throw new Error('the match account disappeared during play');
        view = next;
        const mismatch = parityProblem(view, game);
        if (mismatch) throw new Error(mismatch);
      }

      step = 'closing the finished match';
      // Anyone may close a finished match; bot O does it (and pays the fee) to show the rent
      // still goes back to X, the creator.
      const rent = (await chain.rpc.getBalance(match).send()).value;
      const before = (await chain.rpc.getBalance(botX.address).send()).value;
      await botO.closeMatch(view);
      closed = (await fetchMatchView(chain.rpc, match)) === null;
      if (!closed) throw new Error('the match account still exists after closing');
      const returned = (await chain.rpc.getBalance(botX.address).send()).value - before;
      if (returned !== rent) throw new Error(`closing should give X back ${rent} lamports of rent, but X got ${returned}`);

      const result = game.status as Exclude<GameStatus, 'Active'>;
      reports.push({ index, match, result, moves, firstMover: first, closed });
      say(`Match ${index}: ${RESULT_WORDS[result]} in ${moves} moves (${first} moved first). Closed; the rent went back to X.`);
    } catch (err) {
      const reason = explainFailure(err).message;
      reports.push({ index, match, result: 'stuck', moves, firstMover: first, closed, problem: `while ${step}: ${reason}` });
      say(`Match ${index}: STUCK while ${step}: ${reason}`);
    }
  }

  const counts: Record<MatchResult, number> = { XWon: 0, OWon: 0, Draw: 0, stuck: 0 };
  for (const r of reports) counts[r.result] += 1;

  // Each bot's on-chain record must match the finished games exactly.
  const statsProblems: string[] = [];
  const [statsX, statsO] = await Promise.all([
    findPlayerStatsAddress(config, botX.address, chain.programAddress).then((a) => fetchPlayerStats(chain.rpc, a)),
    findPlayerStatsAddress(config, botO.address, chain.programAddress).then((a) => fetchPlayerStats(chain.rpc, a)),
  ]);
  const expect = (name: string, got: number | undefined, want: number) => {
    if (got !== want) statsProblems.push(`${name} is ${got ?? 'missing'} on chain, but the finished matches say ${want}.`);
  };
  expect("bot X's wins", statsX?.wins, counts.XWon);
  expect("bot X's losses", statsX?.losses, counts.OWon);
  expect("bot X's draws", statsX?.draws, counts.Draw);
  expect("bot O's wins", statsO?.wins, counts.OWon);
  expect("bot O's losses", statsO?.losses, counts.XWon);
  expect("bot O's draws", statsO?.draws, counts.Draw);

  return {
    chain: chain.cluster.host,
    config,
    slug,
    seed,
    settings,
    matches: reports,
    counts,
    statsProblems,
    ok: counts.stuck === 0 && statsProblems.length === 0 && reports.length === options.matches,
  };
}

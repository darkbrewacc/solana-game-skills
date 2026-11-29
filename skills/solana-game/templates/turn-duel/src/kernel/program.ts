// The game's program (the rulebook on the chain), seen from TypeScript: addresses of its save
// slots (PDAs), thin wrappers that build its instructions from the generated client, readers
// for its accounts, and the coin-flip commitment.
//
// Every address is worked out here and passed explicitly, so a wrapper never guesses an account.

import {
  getAddressEncoder,
  getBase58Decoder,
  getUtf8Encoder,
  isSome,
  parseBase64RpcAccount,
  type Address,
  type Base58EncodedBytes,
  type GetAccountInfoApi,
  type GetProgramAccountsApi,
  type Instruction,
  type ReadonlyUint8Array,
  type Rpc,
  type TransactionSigner,
} from '@solana/kit';

import {
  MATCH_CONFIG_OFFSET,
  MATCH_DISCRIMINATOR,
  MATCH_STATUS_OFFSET,
  MAX_SLUG_LEN,
  MatchStatus,
  NO_MOVE,
  NO_TURN,
  TURN_DUEL_PROGRAM_ADDRESS,
  decodeMatch,
  fetchMaybeGameConfig,
  fetchMaybeMatch,
  fetchMaybePlayerStats,
  findConfigPda,
  findMatchAccountPda,
  findStatsPda,
  getCancelMatchInstruction,
  getClaimTimeoutInstruction,
  getCloseMatchInstruction,
  getCreateMatchInstruction,
  getInitConfigInstruction,
  getJoinMatchInstruction,
  getPlayInstruction,
  getRegisterPlayerInstruction,
  getResignInstruction,
  getRevealInstruction,
  getSetPausedInstruction,
  getUpdateConfigInstruction,
  type GameConfig,
  type Match,
  type PlayerStats,
} from '../generated';
import { secondsOk, settingsOk, type GameState, type GameStatus } from '../rules';

export { MatchStatus, NO_MOVE, NO_TURN, TURN_DUEL_PROGRAM_ADDRESS };
export type { Address, GameConfig, Match, PlayerStats };

/** The program address in the IDL (the fixed template address until you share on devnet). */
export const PROGRAM_ADDRESS: Address = TURN_DUEL_PROGRAM_ADDRESS;

/** A game's settings, as `init_config` and `update_config` take them. */
export interface GameSettings {
  readonly boardW: number;
  readonly boardH: number;
  readonly winLen: number;
  readonly turnSeconds: number;
  readonly revealSeconds: number;
  readonly coinFlip: boolean;
}

/** The defaults from SPEC.md section 1: a 6 x 6 board, four in a row, two minutes a turn. */
export const DEFAULT_SETTINGS: GameSettings = Object.freeze({
  boardW: 6,
  boardH: 6,
  winLen: 4,
  turnSeconds: 120,
  revealSeconds: 120,
  coinFlip: false,
});

/** Same checks as the program, so a bad setting is caught before any transaction. */
export function checkSettings(settings: GameSettings): string | null {
  if (!settingsOk(settings.boardW, settings.boardH, settings.winLen)) {
    return 'Board sides must be 5 to 8 squares, and the winning line 3 to 6 long (never longer than the larger side).';
  }
  if (!secondsOk(settings.turnSeconds) || !secondsOk(settings.revealSeconds)) return 'Turn and reveal timers must be 15 to 3,600 seconds.';
  return null;
}

/** A slug is part of the config address, so it must be 1 to 32 bytes. */
export function checkSlug(slug: string): string | null {
  const bytes = getUtf8Encoder().encode(slug).length;
  return bytes >= 1 && bytes <= MAX_SLUG_LEN ? null : `The game's short name (slug) must be 1 to ${MAX_SLUG_LEN} bytes long.`;
}

function settingsError(message: string): Error {
  return new Error(message);
}

// ---------------------------------------------------------------------------------------------
// Addresses (PDAs)
// ---------------------------------------------------------------------------------------------

/** The game's settings account: seeds `["config", authority, slug]`. */
export async function findConfigAddress(authority: Address, slug: string, programAddress: Address = PROGRAM_ADDRESS): Promise<Address> {
  const problem = checkSlug(slug);
  if (problem) throw settingsError(problem);
  const [address] = await findConfigPda({ authority, slug }, { programAddress });
  return address;
}

/** A player's stats in one game: seeds `["player", config, player]`. */
export async function findPlayerStatsAddress(config: Address, player: Address, programAddress: Address = PROGRAM_ADDRESS): Promise<Address> {
  const [address] = await findStatsPda({ config, player }, { programAddress });
  return address;
}

/** A match: seeds `["match", config, player_x, match_id as 8 little-endian bytes]`. */
export async function findMatchAddress(
  config: Address,
  playerX: Address,
  matchId: bigint,
  programAddress: Address = PROGRAM_ADDRESS,
): Promise<Address> {
  const [address] = await findMatchAccountPda({ config, playerX, matchId }, { programAddress });
  return address;
}

// ---------------------------------------------------------------------------------------------
// Instructions (thin wrappers over src/generated)
// ---------------------------------------------------------------------------------------------

type ProgramOption = { readonly programAddress?: Address };

function programConfig(options: ProgramOption) {
  return { programAddress: options.programAddress ?? PROGRAM_ADDRESS };
}

function toParams(settings: GameSettings) {
  const problem = checkSettings(settings);
  if (problem) throw settingsError(problem);
  return { ...settings };
}

/** The players and settings the move wrappers need from a match account. */
export interface MatchRef {
  readonly address: Address;
  readonly config: Address;
  readonly playerX: Address;
  readonly playerO: Address;
}

export async function initConfigInstruction(input: { authority: TransactionSigner; slug: string; settings: GameSettings } & ProgramOption) {
  const options = programConfig(input);
  const config = await findConfigAddress(input.authority.address, input.slug, options.programAddress);
  const instruction = getInitConfigInstruction(
    { authority: input.authority, config, slug: input.slug, params: toParams(input.settings) },
    options,
  );
  return { instruction: instruction as Instruction, config };
}

export function updateConfigInstruction(input: { authority: TransactionSigner; config: Address; settings: GameSettings } & ProgramOption): Instruction {
  return getUpdateConfigInstruction({ authority: input.authority, config: input.config, params: toParams(input.settings) }, programConfig(input));
}

export function setPausedInstruction(input: { authority: TransactionSigner; config: Address; paused: boolean } & ProgramOption): Instruction {
  return getSetPausedInstruction({ authority: input.authority, config: input.config, paused: input.paused }, programConfig(input));
}

export async function registerPlayerInstruction(input: { player: TransactionSigner; config: Address } & ProgramOption) {
  const options = programConfig(input);
  const stats = await findPlayerStatsAddress(input.config, input.player.address, options.programAddress);
  const instruction = getRegisterPlayerInstruction({ player: input.player, config: input.config, stats }, options);
  return { instruction: instruction as Instruction, stats };
}

/** `commitment` is required when the game uses the coin flip, and must be left out otherwise. */
export async function createMatchInstruction(
  input: { playerX: TransactionSigner; config: Address; matchId: bigint; commitment?: ReadonlyUint8Array | null } & ProgramOption,
) {
  const options = programConfig(input);
  const statsX = await findPlayerStatsAddress(input.config, input.playerX.address, options.programAddress);
  const match = await findMatchAddress(input.config, input.playerX.address, input.matchId, options.programAddress);
  const instruction = getCreateMatchInstruction(
    { playerX: input.playerX, config: input.config, statsX, matchAccount: match, matchId: input.matchId, commitment: input.commitment ?? null },
    options,
  );
  return { instruction: instruction as Instruction, match };
}

export async function joinMatchInstruction(
  input: { playerO: TransactionSigner; match: Pick<MatchRef, 'address' | 'config'>; commitment?: ReadonlyUint8Array | null } & ProgramOption,
): Promise<Instruction> {
  const options = programConfig(input);
  const statsO = await findPlayerStatsAddress(input.match.config, input.playerO.address, options.programAddress);
  return getJoinMatchInstruction(
    { playerO: input.playerO, matchAccount: input.match.address, statsO, commitment: input.commitment ?? null },
    options,
  );
}

export function revealInstruction(input: { player: TransactionSigner; match: Address; secret: ReadonlyUint8Array } & ProgramOption): Instruction {
  if (input.secret.length !== 32) throw settingsError('A coin-flip secret must be exactly 32 bytes.');
  return getRevealInstruction({ player: input.player, matchAccount: input.match, secret: input.secret }, programConfig(input));
}

async function bothStats(match: MatchRef, programAddress: Address) {
  const [statsX, statsO] = await Promise.all([
    findPlayerStatsAddress(match.config, match.playerX, programAddress),
    findPlayerStatsAddress(match.config, match.playerO, programAddress),
  ]);
  return { statsX, statsO };
}

export async function playInstruction(input: { player: TransactionSigner; match: MatchRef; x: number; y: number } & ProgramOption): Promise<Instruction> {
  const options = programConfig(input);
  const { statsX, statsO } = await bothStats(input.match, options.programAddress);
  return getPlayInstruction({ player: input.player, matchAccount: input.match.address, statsX, statsO, x: input.x, y: input.y }, options);
}

export async function claimTimeoutInstruction(input: { match: MatchRef } & ProgramOption): Promise<Instruction> {
  const options = programConfig(input);
  const { statsX, statsO } = await bothStats(input.match, options.programAddress);
  return getClaimTimeoutInstruction({ matchAccount: input.match.address, statsX, statsO }, options);
}

export async function resignInstruction(input: { player: TransactionSigner; match: MatchRef } & ProgramOption): Promise<Instruction> {
  const options = programConfig(input);
  const { statsX, statsO } = await bothStats(input.match, options.programAddress);
  return getResignInstruction({ player: input.player, matchAccount: input.match.address, statsX, statsO }, options);
}

export function cancelMatchInstruction(input: { playerX: TransactionSigner; match: Address } & ProgramOption): Instruction {
  return getCancelMatchInstruction({ playerX: input.playerX, matchAccount: input.match }, programConfig(input));
}

/** Anyone may close a finished match; the rent always goes back to the creator (`playerX`). */
export function closeMatchInstruction(input: { match: Address; playerX: Address } & ProgramOption): Instruction {
  return getCloseMatchInstruction({ matchAccount: input.match, playerX: input.playerX }, programConfig(input));
}

// ---------------------------------------------------------------------------------------------
// Reading accounts
// ---------------------------------------------------------------------------------------------

/** A match account with its address. */
export type MatchView = Match & { readonly address: Address };

export type MatchStatusName = 'WaitingForOpponent' | 'Revealing' | 'Active' | 'XWon' | 'OWon' | 'Draw' | 'Cancelled';

export function matchStatusName(status: MatchStatus): MatchStatusName {
  return MatchStatus[status] as MatchStatusName;
}

/** True once a match is over (it can then be closed). */
export function isFinalStatus(status: MatchStatus): boolean {
  return status === MatchStatus.XWon || status === MatchStatus.OWon || status === MatchStatus.Draw || status === MatchStatus.Cancelled;
}

/** True while nobody has joined: `player_o` is still the all-zeros default key. */
export function hasOpponent(match: Pick<Match, 'playerO'>): boolean {
  return match.playerO !== '11111111111111111111111111111111';
}

export async function fetchMatchView(rpc: Rpc<GetAccountInfoApi>, address: Address): Promise<MatchView | null> {
  const account = await fetchMaybeMatch(rpc, address);
  return account.exists ? { ...account.data, address } : null;
}

export async function fetchConfig(rpc: Rpc<GetAccountInfoApi>, address: Address): Promise<GameConfig | null> {
  const account = await fetchMaybeGameConfig(rpc, address);
  return account.exists ? account.data : null;
}

export async function fetchPlayerStats(rpc: Rpc<GetAccountInfoApi>, address: Address): Promise<PlayerStats | null> {
  const account = await fetchMaybePlayerStats(rpc, address);
  return account.exists ? account.data : null;
}

/** The match as the TypeScript rules see it (for an Active or finished match). */
export function toGameState(match: Match): GameState {
  const status: GameStatus =
    match.status === MatchStatus.XWon ? 'XWon' : match.status === MatchStatus.OWon ? 'OWon' : match.status === MatchStatus.Draw ? 'Draw' : 'Active';
  return { board: match.board, boardW: match.boardW, boardH: match.boardH, winLen: match.winLen, turn: match.turn, moveCount: match.moveCount, status };
}

/** The revealed secrets, once both are in (coin-flip matches only). */
export function revealedSecrets(match: Match): { x: ReadonlyUint8Array; o: ReadonlyUint8Array } | null {
  return isSome(match.secretX) && isSome(match.secretO) ? { x: match.secretX.value, o: match.secretO.value } : null;
}

/**
 * getProgramAccounts filters for the open lobby: match accounts of this game still waiting for
 * an opponent. Offsets come from the program's constants (checked against real account bytes in
 * the tests).
 */
export function openMatchFilters(config: Address) {
  const base58 = getBase58Decoder();
  const memcmp = (offset: number, bytes: ReadonlyUint8Array) => ({
    memcmp: { offset: BigInt(offset), bytes: base58.decode(bytes) as Base58EncodedBytes, encoding: 'base58' as const },
  });
  return [
    memcmp(0, MATCH_DISCRIMINATOR),
    memcmp(MATCH_CONFIG_OFFSET, getAddressEncoder().encode(config)),
    memcmp(MATCH_STATUS_OFFSET, new Uint8Array([MatchStatus.WaitingForOpponent])),
  ];
}

/** Matches in this game that are waiting for an opponent. */
export async function listOpenMatches(rpc: Rpc<GetProgramAccountsApi>, config: Address, programAddress: Address = PROGRAM_ADDRESS): Promise<MatchView[]> {
  const accounts = await rpc.getProgramAccounts(programAddress, { encoding: 'base64', filters: openMatchFilters(config) }).send();
  return accounts.map(({ pubkey, account }) => ({ ...decodeMatch(parseBase64RpcAccount(pubkey, account)).data, address: pubkey }));
}

// ---------------------------------------------------------------------------------------------
// Coin flip
// ---------------------------------------------------------------------------------------------

/** 32 random bytes for a coin-flip secret. Keep it until you reveal; never reuse it. */
export function newSecret(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

/**
 * The coin-flip commitment: `sha256(secret ‖ match address ‖ player address)`, the same hash
 * as programs/turn_duel/src/commitment.rs (WebCrypto, so it works in the browser and in Node).
 */
export async function computeCommitment(secret: ReadonlyUint8Array, match: Address, player: Address): Promise<Uint8Array> {
  if (secret.length !== 32) throw settingsError('A coin-flip secret must be exactly 32 bytes.');
  const encoder = getAddressEncoder();
  const input = new Uint8Array(96);
  input.set(secret, 0);
  input.set(encoder.encode(match), 32);
  input.set(encoder.encode(player), 64);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input));
}

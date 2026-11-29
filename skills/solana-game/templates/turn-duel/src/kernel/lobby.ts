// The lobby's second list: the matches a player is in (created or joined), in any state, so they
// can resume a game or close a finished one and get the rent back. The open-matches list lives in
// program.ts (listOpenMatches).

import {
  getAddressEncoder,
  getBase58Decoder,
  isSome,
  parseBase64RpcAccount,
  type Address,
  type Base58EncodedBytes,
  type GetProgramAccountsApi,
  type ReadonlyUint8Array,
  type Rpc,
} from '@solana/kit';

import { MATCH_CONFIG_OFFSET, MATCH_DISCRIMINATOR, MATCH_PLAYER_O_OFFSET, MATCH_PLAYER_X_OFFSET, decodeMatch } from '../generated';
import { PROGRAM_ADDRESS, type Match, type MatchView } from './program';

function memcmp(offset: number, bytes: ReadonlyUint8Array) {
  return { memcmp: { offset: BigInt(offset), bytes: getBase58Decoder().decode(bytes) as Base58EncodedBytes, encoding: 'base58' as const } };
}

/** getProgramAccounts filters for the matches of `config` where `player` sits on `side`. */
export function playerMatchFilters(config: Address, player: Address, side: 'X' | 'O') {
  const encoder = getAddressEncoder();
  return [
    memcmp(0, MATCH_DISCRIMINATOR),
    memcmp(MATCH_CONFIG_OFFSET, encoder.encode(config)),
    memcmp(side === 'X' ? MATCH_PLAYER_X_OFFSET : MATCH_PLAYER_O_OFFSET, encoder.encode(player)),
  ];
}

/** Every match of this game that `player` created or joined, newest first. */
export async function listPlayerMatches(
  rpc: Rpc<GetProgramAccountsApi>,
  config: Address,
  player: Address,
  programAddress: Address = PROGRAM_ADDRESS,
): Promise<MatchView[]> {
  const [asX, asO] = await Promise.all(
    (['X', 'O'] as const).map((side) => rpc.getProgramAccounts(programAddress, { encoding: 'base64', filters: playerMatchFilters(config, player, side) }).send()),
  );
  const byAddress = new Map<string, MatchView>();
  for (const { pubkey, account } of [...(asX ?? []), ...(asO ?? [])]) {
    if (byAddress.has(pubkey)) continue;
    byAddress.set(pubkey, { ...decodeMatch(parseBase64RpcAccount(pubkey, account)).data, address: pubkey });
  }
  return [...byAddress.values()].sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt > b.createdAt ? -1 : 1));
}

/** A fresh match number for this player: 8 random bytes, so two tabs never pick the same one. */
export function newMatchId(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let id = 0n;
  for (const byte of bytes) id = (id << 8n) | BigInt(byte);
  return id;
}

/** True once `side` has revealed its coin-flip secret in this match. */
export function revealedBy(match: Pick<Match, 'secretX' | 'secretO'>, side: 'X' | 'O'): boolean {
  return isSome(side === 'X' ? match.secretX : match.secretO);
}

/** True when the match started with a coin flip (X's commitment is not all zeros). */
export function usesCoinFlip(match: Pick<Match, 'commitX'>): boolean {
  return match.commitX.some((byte) => byte !== 0);
}

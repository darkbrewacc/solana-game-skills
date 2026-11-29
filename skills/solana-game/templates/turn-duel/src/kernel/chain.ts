// A connected chain, whatever runs it: a local validator or devnet over RPC (rpc.ts), or the
// in-process LiteSVM chain used by the bots and tests (litesvm.ts).

import {
  address,
  getBase64Encoder,
  getI64Decoder,
  type Address,
  type GetAccountInfoApi,
  type GetBalanceApi,
  type GetMultipleAccountsApi,
  type GetProgramAccountsApi,
  type Rpc,
} from '@solana/kit';

import type { ClusterInfo } from './network';
import type { TxTransport } from './send';

/** The Clock sysvar: slot, epoch start time, epoch, leader schedule epoch, unix_timestamp (8 bytes each). */
const CLOCK_SYSVAR = address('SysvarC1ock11111111111111111111111111111111');

/** The chain's clock (the same one the program checks deadlines against), in Unix seconds. */
export async function fetchChainClock(rpc: Rpc<GetAccountInfoApi>): Promise<bigint> {
  const { value } = await rpc.getAccountInfo(CLOCK_SYSVAR, { encoding: 'base64' }).send();
  if (!value) throw new Error("The chain did not return its clock (the Clock sysvar account).");
  const bytes = getBase64Encoder().encode(value.data[0]);
  if (bytes.length < 40) throw new Error('The Clock sysvar account is shorter than expected.');
  return getI64Decoder().decode(bytes, 32);
}

/** The RPC methods the readers use. LiteSVM's RPC subset provides all of them too. */
export type ReaderRpc = Rpc<GetAccountInfoApi & GetMultipleAccountsApi & GetProgramAccountsApi & GetBalanceApi>;

export interface GameChain {
  readonly cluster: ClusterInfo;
  /** Where the game's program lives on this chain. */
  readonly programAddress: Address;
  /** For reading accounts. */
  readonly rpc: ReaderRpc;
  /** For sending transactions (see send.ts). */
  readonly transport: TxTransport;
  /** Free test SOL. Only the local chain and LiteSVM allow it. */
  airdrop(recipient: Address, amount: bigint): Promise<void>;
  /** The chain's clock, in Unix seconds (deadlines are measured against this, not the computer's clock). */
  now(): Promise<bigint>;
}

/** Fails with a plain sentence when the game's program is not on this chain. */
export async function assertProgramLoaded(chain: Pick<GameChain, 'rpc' | 'programAddress' | 'cluster'>): Promise<void> {
  const { value } = await chain.rpc.getAccountInfo(chain.programAddress, { encoding: 'base64' }).send();
  if (!value || !value.executable) {
    throw new Error(
      `The game's program (${chain.programAddress}) is not loaded on the chain at ${chain.cluster.host}. ` +
        'Start the local chain with npm run chain, which loads it at that address.',
    );
  }
}

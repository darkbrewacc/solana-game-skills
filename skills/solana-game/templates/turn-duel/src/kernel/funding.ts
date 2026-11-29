// Test SOL for players: balances, how much a player needs (worked out live from rent and fees,
// never a typed-in number; docs/network-facts.md), and the devnet "fund a friend" transfer.
//
// The transfer only works on devnet, checked by the chain's genesis hash, so a "send SOL to this
// address" page can never send on mainnet. On the local chain players fund themselves with free
// airdrops instead (burner.ts).

import {
  AccountRole,
  address,
  compileTransaction,
  getBase64Decoder,
  getStructEncoder,
  getU32Encoder,
  getU64Encoder,
  type AccountSignerMeta,
  type Address,
  type GetBalanceApi,
  type GetFeeForMessageApi,
  type GetLatestBlockhashApi,
  type GetMinimumBalanceForRentExemptionApi,
  type Instruction,
  type Rpc,
  type TransactionMessageBytesBase64,
  type TransactionSigner,
} from '@solana/kit';

import { getMatchEncoder, getPlayerStatsSize } from '../generated';
import type { GameChain } from './chain';
import { GameTxError, explainFailure } from './errors';
import { feeNote, type TxLog } from './log';
import { isMainnet } from './network';
import { buildMessage, sendAndConfirm, type SentTransaction } from './send';

const SYSTEM_PROGRAM = address('11111111111111111111111111111111');

/** A player's balance in lamports (0 when the address has never been funded). */
export async function fetchBalance(rpc: Rpc<GetBalanceApi>, owner: Address): Promise<bigint> {
  const { value } = await rpc.getBalance(owner, { commitment: 'confirmed' }).send();
  return value;
}

/** The System program's Transfer instruction (index 2: a u32 tag, then the lamports as u64). */
export function transferSolInstruction(from: TransactionSigner, to: Address, lamports: bigint): Instruction {
  const data = getStructEncoder([
    ['instruction', getU32Encoder()],
    ['lamports', getU64Encoder()],
  ]).encode({ instruction: 2, lamports });
  const payer: AccountSignerMeta = { address: from.address, role: AccountRole.WRITABLE_SIGNER, signer: from };
  return {
    programAddress: SYSTEM_PROGRAM,
    accounts: [payer, { address: to, role: AccountRole.WRITABLE }],
    data,
  };
}

/** Bytes a match account takes on chain (its largest size; the program allocates that much). */
export function matchAccountSpace(): number {
  const encoder = getMatchEncoder() as { fixedSize?: number; maxSize?: number };
  return encoder.fixedSize ?? encoder.maxSize ?? 340;
}

export interface FundingEstimate {
  /** Total suggested, in lamports. */
  readonly lamports: bigint;
  readonly rentLamports: bigint;
  readonly feeLamports: bigint;
  /** What the estimate assumes, in one sentence. */
  readonly basis: string;
}

export type FundingRpc = Rpc<GetMinimumBalanceForRentExemptionApi & GetFeeForMessageApi & GetLatestBlockhashApi>;

/**
 * How much test SOL a new player needs for `matches` matches on a `cells`-square board: rent for
 * their player record and for the matches they open at once (rent comes back when a match is
 * closed), plus fees for every move they might make, plus a margin of a fifth.
 */
export async function estimateFunding(
  rpc: FundingRpc,
  payer: TransactionSigner,
  options: { readonly cells: number; readonly matches?: number; readonly openAtOnce?: number },
): Promise<FundingEstimate> {
  const matches = options.matches ?? 5;
  const openAtOnce = options.openAtOnce ?? 2;
  const [statsRent, matchRent, latest] = await Promise.all([
    rpc.getMinimumBalanceForRentExemption(BigInt(getPlayerStatsSize())).send(),
    rpc.getMinimumBalanceForRentExemption(BigInt(matchAccountSpace())).send(),
    rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
  ]);
  // A sample one-signature message, to read the fee per transaction live.
  const sample = buildMessage(payer, [transferSolInstruction(payer, payer.address, 0n)], latest.value, 1_000);
  const messageBytes = getBase64Decoder().decode(compileTransaction(sample).messageBytes) as TransactionMessageBytesBase64;
  const { value: feePerTransaction } = await rpc.getFeeForMessage(messageBytes, { commitment: 'confirmed' }).send();
  const fee = feePerTransaction ?? 5_000n;
  // Each player makes at most half the moves, plus create or join, a possible claim and a close.
  const transactionsPerMatch = BigInt(Math.ceil(options.cells / 2) + 3);
  const rentLamports = statsRent + matchRent * BigInt(openAtOnce);
  const feeLamports = fee * transactionsPerMatch * BigInt(matches);
  const lamports = ((rentLamports + feeLamports) * 6n) / 5n;
  return {
    lamports,
    rentLamports,
    feeLamports,
    basis: `Rent for a player record and ${openAtOnce} open matches (it comes back when they close), fees for ${matches} matches, plus a fifth extra.`,
  };
}

/**
 * Sends test SOL from `signer` to `recipient`. Devnet only: refused when the chain's genesis
 * hash is not devnet's or anything about it looks like mainnet. Logs one plain line.
 */
export async function sendTestSol(input: {
  readonly chain: GameChain;
  readonly signer: TransactionSigner;
  readonly recipient: Address;
  readonly lamports: bigint;
  readonly log?: TxLog;
  readonly describe?: string;
}): Promise<SentTransaction> {
  const { chain, signer, recipient, lamports } = input;
  const what = input.describe ?? 'You sent test SOL to a friend';
  try {
    if (isMainnet(chain.cluster)) throw new GameTxError({ kind: 'refused', message: 'This never sends on mainnet. Nothing was sent.' }, 'build');
    if (chain.cluster.name !== 'devnet') {
      throw new GameTxError({ kind: 'refused', message: `Funding a friend only works on devnet, and this is ${chain.cluster.host}. Nothing was sent.` }, 'build');
    }
    if (lamports <= 0n) throw new GameTxError({ kind: 'refused', message: 'The amount must be more than zero.' }, 'build');
    const sent = await sendAndConfirm(chain.transport, signer, [transferSolInstruction(signer, recipient, lamports)], {
      programAddress: chain.programAddress,
      host: chain.cluster.host,
    });
    input.log?.add('saved', `Saved on chain: ${what} ${feeNote(chain.cluster)}`, sent.signature);
    return sent;
  } catch (err) {
    const failure = explainFailure(err, { host: chain.cluster.host });
    input.log?.add('failed', `Not sent: ${failure.message}`);
    throw err instanceof GameTxError ? err : new GameTxError(failure, 'build', { cause: err });
  }
}

/** A link to a devnet transaction on the public explorer (only for devnet). */
export function explorerTxUrl(signature: string, clusterName: string): string | null {
  return clusterName === 'devnet' ? `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet` : null;
}

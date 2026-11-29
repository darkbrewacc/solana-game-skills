// Reading transactions back from the chain. Since 2026-09-15 the network carries version 1
// transactions, and an RPC refuses to return one unless the reader says it understands it. Every
// reader here passes maxSupportedTransactionVersion: 1 (stack.json "transactions.read").

import type { GetTransactionApi, Rpc, Signature } from '@solana/kit';

import { explainFailure, type PlainFailure } from './errors';

/** The settings every transaction reader passes. */
export const READ_TRANSACTION_CONFIG = Object.freeze({
  maxSupportedTransactionVersion: 1,
  commitment: 'confirmed',
} as const);

/** What the game shows about one saved transaction. */
export interface TransactionSummary {
  readonly signature: Signature;
  readonly slot: bigint;
  readonly blockTime: bigint | null;
  readonly version: 'legacy' | 0 | 1 | null;
  readonly feeLamports: bigint | null;
  readonly computeUnits: bigint | null;
  readonly logs: readonly string[];
  /** Why it failed on chain, or `null` when it succeeded. */
  readonly failure: PlainFailure | null;
}

/** Reads one transaction (any version up to 1). Returns null when the chain does not know it. */
export async function fetchTransactionSummary(rpc: Rpc<GetTransactionApi>, signature: Signature): Promise<TransactionSummary | null> {
  const tx = await rpc.getTransaction(signature, { encoding: 'json', ...READ_TRANSACTION_CONFIG }).send();
  if (!tx) return null;
  const meta = tx.meta;
  return {
    signature,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
    version: tx.version ?? null,
    feeLamports: meta ? meta.fee : null,
    computeUnits: meta?.computeUnitsConsumed ?? null,
    logs: meta?.logMessages ?? [],
    failure: meta && meta.err !== null ? explainFailure(meta.err) : null,
  };
}

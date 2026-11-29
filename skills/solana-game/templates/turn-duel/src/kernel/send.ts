// Sending a transaction (a saved move), the same way every time:
//
//   1. build a message with transaction version 0, set explicitly (stack.json "transactions");
//   2. simulate it first and stop with the plain-English reason if the chain would refuse it,
//      before anything is signed or sent;
//   3. set a compute-unit limit from the simulation (always set one: see docs/network-facts.md);
//   4. sign, send;
//   5. confirm by polling getSignatureStatuses until "confirmed", or until the blockhash
//      expires (lastValidBlockHeight passes).
//
// The steps talk to a small `TxTransport`, so the same code runs against a real RPC
// (`rpcTransport`) and the in-process LiteSVM chain used by the bots (`liteSvmTransport`).

import {
  appendTransactionMessageInstructions,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageComputeUnitLimit,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
  type Address,
  type Base64EncodedWireTransaction,
  type Blockhash,
  type Commitment,
  type GetBlockHeightApi,
  type GetLatestBlockhashApi,
  type GetSignatureStatusesApi,
  type Instruction,
  type Rpc,
  type SendTransactionApi,
  type Signature,
  type SimulateTransactionApi,
  type TransactionSigner,
} from '@solana/kit';

import { GameTxError, explainFailure, type ExplainContext, type SendStage } from './errors';

/** Every message the game builds uses this version, set explicitly. */
export const TRANSACTION_VERSION = 0;

/** The most compute units one transaction may use; the limit used while simulating. */
export const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;

/** A recent blockhash and the last block height at which a transaction using it is valid. */
export interface BlockhashLifetime {
  readonly blockhash: Blockhash;
  readonly lastValidBlockHeight: bigint;
}

/** What a simulation said. `err` is `null` when the transaction would succeed. */
export interface SimulationResult {
  readonly err: unknown;
  readonly logs: readonly string[];
  readonly unitsConsumed: bigint | null;
}

/** The part of a signature status the confirmation loop needs. `err` is `null` on success. */
export interface SignatureStatusView {
  readonly err: unknown;
  readonly confirmationStatus: Commitment | null;
  readonly slot: bigint;
}

/** The five things the send pipeline needs from a chain. */
export interface TxTransport {
  readonly name: string;
  getLatestBlockhash(): Promise<BlockhashLifetime>;
  /** Simulates an unsigned transaction (signatures are not checked). */
  simulate(wireTransaction: Base64EncodedWireTransaction): Promise<SimulationResult>;
  send(wireTransaction: Base64EncodedWireTransaction): Promise<Signature>;
  getSignatureStatus(signature: Signature): Promise<SignatureStatusView | null>;
  getBlockHeight(): Promise<bigint>;
}

/** The RPC methods `rpcTransport` uses. */
export type TransportRpc = Rpc<GetLatestBlockhashApi & SimulateTransactionApi & SendTransactionApi & GetSignatureStatusesApi & GetBlockHeightApi>;

/** A transport over a real Solana RPC. */
export function rpcTransport(rpc: TransportRpc, options: { commitment?: Commitment } = {}): TxTransport {
  const commitment = options.commitment ?? 'confirmed';
  return {
    name: 'rpc',
    async getLatestBlockhash() {
      const { value } = await rpc.getLatestBlockhash({ commitment }).send();
      return value;
    },
    async simulate(wireTransaction) {
      const { value } = await rpc
        .simulateTransaction(wireTransaction, { encoding: 'base64', commitment, sigVerify: false, replaceRecentBlockhash: false })
        .send();
      return { err: value.err, logs: value.logs ?? [], unitsConsumed: value.unitsConsumed ?? null };
    },
    async send(wireTransaction) {
      return rpc.sendTransaction(wireTransaction, { encoding: 'base64', preflightCommitment: commitment }).send();
    },
    async getSignatureStatus(signature) {
      const { value } = await rpc.getSignatureStatuses([signature]).send();
      const status = value[0];
      return status ? { err: status.err, confirmationStatus: status.confirmationStatus, slot: status.slot } : null;
    },
    async getBlockHeight() {
      return rpc.getBlockHeight({ commitment }).send();
    },
  };
}

/** Builds a version 0 message: fee payer, blockhash lifetime, instructions and a compute-unit limit. */
export function buildMessage(
  feePayer: TransactionSigner,
  instructions: readonly Instruction[],
  lifetime: BlockhashLifetime,
  computeUnitLimit: number = MAX_COMPUTE_UNIT_LIMIT,
) {
  return pipe(
    createTransactionMessage({ version: TRANSACTION_VERSION }),
    (m) => setTransactionMessageFeePayerSigner(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
    (m) => setTransactionMessageComputeUnitLimit(computeUnitLimit, m),
  );
}

/** The limit to set after a simulation: the units it used plus a margin (at least 300 units, or 10%). */
export function computeUnitLimitFor(unitsConsumed: bigint | null): number {
  if (unitsConsumed === null) return 200_000;
  const units = Number(unitsConsumed);
  return Math.min(MAX_COMPUTE_UNIT_LIMIT, units + Math.max(300, Math.ceil(units / 10)));
}

export interface SendOptions {
  /** The game's program address, so its errors are explained with its own messages. */
  readonly programAddress?: Address;
  /** Host of the chain, for connection errors. */
  readonly host?: string;
  /** How often to ask whether the transaction is confirmed (default 500 ms). */
  readonly pollIntervalMs?: number;
  /** Give up waiting after this long even if the blockhash has not expired (default 90 s). */
  readonly maxWaitMs?: number;
  /** Replaceable for tests. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Called as each step starts, for progress messages. */
  readonly onStage?: (stage: SendStage) => void;
}

export interface SentTransaction {
  readonly signature: Signature;
  readonly slot: bigint;
  readonly unitsConsumed: bigint | null;
  readonly computeUnitLimit: number;
  readonly logs: readonly string[];
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function isDone(status: SignatureStatusView | null): status is SignatureStatusView {
  return status !== null && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized');
}

/** Polls until the transaction is confirmed, fails on chain, or can no longer land. */
async function waitForConfirmation(
  transport: TxTransport,
  signature: Signature,
  lastValidBlockHeight: bigint,
  options: SendOptions,
  context: ExplainContext,
): Promise<SignatureStatusView> {
  const sleep = options.sleep ?? defaultSleep;
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  const giveUpAt = Date.now() + (options.maxWaitMs ?? 90_000);
  const failed = (err: unknown) => new GameTxError(explainFailure(err, context), 'confirm', { signature, cause: err });

  for (;;) {
    let status: SignatureStatusView | null;
    let height: bigint;
    try {
      status = await transport.getSignatureStatus(signature);
      if (status && status.err !== null && status.err !== undefined) throw failed(status.err);
      if (isDone(status)) return status;
      height = await transport.getBlockHeight();
    } catch (err) {
      if (err instanceof GameTxError) throw err;
      throw new GameTxError(explainFailure(err, context), 'confirm', { signature, cause: err });
    }
    if (height > lastValidBlockHeight) {
      // One last look, in case it landed just before the blockhash expired.
      const last = await transport.getSignatureStatus(signature).catch(() => null);
      if (last && last.err !== null && last.err !== undefined) throw failed(last.err);
      if (isDone(last)) return last;
      throw new GameTxError(
        { kind: 'expired', message: 'The move expired before the network saved it. Nothing was saved; try again.' },
        'confirm',
        { signature },
      );
    }
    if (Date.now() > giveUpAt) {
      throw new GameTxError(
        {
          kind: 'network',
          message: `The chain${context.host ? ` at ${context.host}` : ''} did not confirm the move in time. It may still land: check again before retrying.`,
        },
        'confirm',
        { signature },
      );
    }
    await sleep(pollIntervalMs);
  }
}

/**
 * Builds, simulates, signs, sends and confirms one transaction. Throws a `GameTxError` with a
 * plain-English reason when any step fails; nothing is sent if the simulation fails.
 */
export async function sendAndConfirm(
  transport: TxTransport,
  feePayer: TransactionSigner,
  instructions: readonly Instruction[],
  options: SendOptions = {},
): Promise<SentTransaction> {
  const baseContext: ExplainContext = {
    ...(options.programAddress ? { programAddress: options.programAddress } : {}),
    ...(options.host ? { host: options.host } : {}),
  };
  const stage = (name: SendStage) => options.onStage?.(name);
  if (instructions.length === 0) throw new GameTxError({ kind: 'unknown', message: 'There was nothing to send.' }, 'build');

  stage('build');
  let lifetime: BlockhashLifetime;
  try {
    lifetime = await transport.getLatestBlockhash();
  } catch (err) {
    throw new GameTxError(explainFailure(err, baseContext), 'build', { cause: err });
  }
  const draft = buildMessage(feePayer, instructions, lifetime, MAX_COMPUTE_UNIT_LIMIT);
  const context: ExplainContext = { ...baseContext, instructionPrograms: draft.instructions.map((ix) => ix.programAddress) };

  stage('simulate');
  let simulation: SimulationResult;
  try {
    simulation = await transport.simulate(getBase64EncodedWireTransaction(compileTransaction(draft)));
  } catch (err) {
    throw new GameTxError(explainFailure(err, context), 'simulate', { cause: err });
  }
  if (simulation.err !== null && simulation.err !== undefined) {
    throw new GameTxError(explainFailure(simulation.err, context), 'simulate', { logs: simulation.logs, cause: simulation.err });
  }

  stage('sign');
  const computeUnitLimit = computeUnitLimitFor(simulation.unitsConsumed);
  const message = setTransactionMessageComputeUnitLimit(computeUnitLimit, draft);
  let signed: Awaited<ReturnType<typeof signTransactionMessageWithSigners>>;
  try {
    signed = await signTransactionMessageWithSigners(message);
  } catch (err) {
    throw new GameTxError(explainFailure(err, context), 'sign', { cause: err });
  }
  const signature = getSignatureFromTransaction(signed);

  stage('send');
  try {
    await transport.send(getBase64EncodedWireTransaction(signed));
  } catch (err) {
    throw new GameTxError(explainFailure(err, context), 'send', { signature, cause: err });
  }

  stage('confirm');
  const status = await waitForConfirmation(transport, signature, lifetime.lastValidBlockHeight, options, context);
  return { signature, slot: status.slot, unitsConsumed: simulation.unitsConsumed, computeUnitLimit, logs: simulation.logs };
}

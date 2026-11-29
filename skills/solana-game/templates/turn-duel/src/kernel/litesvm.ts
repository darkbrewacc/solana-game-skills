// NODE ONLY. The in-process test chain (LiteSVM) for the bots and the tests: the real program
// binary runs inside this process, with no validator, no network and no faucet.
//
// Never import this file from browser code: LiteSVM is a native Node module.

import {
  createClient,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  lamports,
  type Address,
  type Base64EncodedWireTransaction,
} from '@solana/kit';
import { getSolanaErrorFromLiteSvmFailure, isFailedTransaction, litesvmConnection, type LiteSVM } from '@solana/kit-plugin-litesvm';

import { TURN_DUEL_PROGRAM_ADDRESS } from '../generated/programs';
import type { GameChain } from './chain';
import { inProcessCluster } from './network';
import type { SignatureStatusView, TxTransport } from './send';

/** LiteSVM has no blocks; this many "slots" stand in for a blockhash lifetime. */
const BLOCKHASH_LIFETIME_SLOTS = 150n;

/**
 * The send pipeline's transport over LiteSVM. It behaves like an RPC with preflight on: `send`
 * simulates first and throws the same kind of error an RPC would, and every sent transaction is
 * final at once.
 */
export function liteSvmTransport(svm: LiteSVM): TxTransport {
  const statuses = new Map<string, SignatureStatusView>();
  const decode = (wire: Base64EncodedWireTransaction) => getTransactionDecoder().decode(getBase64Encoder().encode(wire));

  return {
    name: 'litesvm',
    async getLatestBlockhash() {
      return { blockhash: svm.latestBlockhash(), lastValidBlockHeight: svm.getClock().slot + BLOCKHASH_LIFETIME_SLOTS };
    },
    async simulate(wire) {
      const transaction = decode(wire);
      // The pipeline simulates before signing, like an RPC with sigVerify: false.
      svm.withSigverify(false);
      let result: ReturnType<LiteSVM['simulateTransaction']>;
      try {
        result = svm.simulateTransaction(transaction);
      } finally {
        svm.withSigverify(true);
      }
      const meta = result.meta();
      return {
        err: isFailedTransaction(result) ? getSolanaErrorFromLiteSvmFailure(result) : null,
        logs: meta.logs(),
        unitsConsumed: meta.computeUnitsConsumed(),
      };
    },
    async send(wire) {
      const transaction = decode(wire);
      const preflight = svm.simulateTransaction(transaction);
      if (isFailedTransaction(preflight)) throw getSolanaErrorFromLiteSvmFailure(preflight);
      const result = svm.sendTransaction(transaction);
      const signature = getSignatureFromTransaction(transaction);
      statuses.set(signature, {
        err: isFailedTransaction(result) ? getSolanaErrorFromLiteSvmFailure(result) : null,
        confirmationStatus: 'finalized',
        slot: svm.getClock().slot,
      });
      // A fresh blockhash for the next transaction, so an identical retry is not dropped as a duplicate.
      svm.expireBlockhash();
      return signature;
    },
    async getSignatureStatus(signature) {
      return statuses.get(signature) ?? null;
    },
    async getBlockHeight() {
      return svm.getClock().slot;
    },
  };
}

export interface LiteSvmChain extends GameChain {
  readonly svm: LiteSVM;
  /** Moves the chain clock forward, for timeout tests. */
  advanceClock(seconds: number): void;
}

/** Starts an in-process chain with the game's program loaded at its address. */
export function startLiteSvmChain(options: { programPath: string; programAddress?: Address }): LiteSvmChain {
  const client = createClient().use(litesvmConnection());
  const svm = client.svm;
  const programAddress = options.programAddress ?? TURN_DUEL_PROGRAM_ADDRESS;
  svm.addProgramFromFile(programAddress, options.programPath);

  // LiteSVM's clock starts at 0; start it at the computer's time so match times look real.
  const clock = svm.getClock();
  clock.unixTimestamp = BigInt(Math.floor(Date.now() / 1000));
  svm.setClock(clock);

  return {
    cluster: inProcessCluster(),
    programAddress,
    rpc: client.rpc,
    transport: liteSvmTransport(svm),
    svm,
    async airdrop(recipient, amount) {
      const result = svm.airdrop(recipient, lamports(amount));
      svm.expireBlockhash();
      if (!result) throw new Error(`The in-process chain could not airdrop to ${recipient}.`);
      if (isFailedTransaction(result)) throw getSolanaErrorFromLiteSvmFailure(result);
    },
    async now() {
      return svm.getClock().unixTimestamp;
    },
    advanceClock(seconds) {
      const next = svm.getClock();
      next.unixTimestamp += BigInt(seconds);
      svm.setClock(next);
      svm.expireBlockhash();
    },
  };
}

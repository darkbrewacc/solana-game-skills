// The send pipeline against a mock RPC that records every call: the message version is 0 and
// explicit, simulation always comes before sending (on the unsigned transaction), a failed
// simulation stops everything with the program's plain-English reason, and confirmation polls
// getSignatureStatuses until "confirmed" or until the blockhash expires.

import {
  address,
  blockhash,
  compileTransaction,
  decompileTransactionMessage,
  generateKeyPairSigner,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getSolanaErrorFromJsonRpcError,
  getTransactionDecoder,
  getTransactionMessageComputeUnitLimit,
  type Base64EncodedWireTransaction,
  type Instruction,
  type KeyPairSigner,
} from '@solana/kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { GameTxError } from './errors';
import { TURN_DUEL_PROGRAM_ADDRESS } from '../generated/programs';
import { buildMessage, computeUnitLimitFor, rpcTransport, sendAndConfirm, TRANSACTION_VERSION, type TransportRpc } from './send';

const LIFETIME = { blockhash: blockhash('11111111111111111111111111111111'), lastValidBlockHeight: 100n };
const noSleep = async () => {};

function gameInstruction(signer: KeyPairSigner): Instruction {
  return {
    programAddress: TURN_DUEL_PROGRAM_ADDRESS,
    accounts: [{ address: signer.address, role: 3, signer } as never],
    data: new Uint8Array([213, 157, 193, 142, 228, 56, 248, 150, 1, 2]),
  };
}

function decodeWire(wire: string) {
  const transaction = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
  const compiled = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
  return { transaction, compiled, message: decompileTransactionMessage(compiled) };
}

type Call = { method: string; params: unknown[] };

interface MockSetup {
  simulateErr?: unknown;
  unitsConsumed?: bigint;
  sendThrows?: unknown;
  statuses?: Array<unknown>;
  blockHeights?: bigint[];
}

/** A fake RPC: every method returns `{ send }` like kit's, and records its call. */
function mockRpc(setup: MockSetup = {}) {
  const calls: Call[] = [];
  const statuses = [...(setup.statuses ?? [{ err: null, confirmationStatus: 'confirmed', slot: 42n, confirmations: 0n, status: { Ok: null } }])];
  const heights = [...(setup.blockHeights ?? [50n])];
  const respond = (method: string, value: () => unknown) => (...params: unknown[]) => {
    calls.push({ method, params });
    return { send: async () => value() };
  };
  const rpc = {
    getLatestBlockhash: respond('getLatestBlockhash', () => ({ context: { slot: 1n }, value: LIFETIME })),
    simulateTransaction: respond('simulateTransaction', () => ({
      context: { slot: 1n },
      value: { err: setup.simulateErr ?? null, logs: ['Program log: test'], unitsConsumed: setup.unitsConsumed ?? 12_345n, accounts: null },
    })),
    sendTransaction: (...params: unknown[]) => {
      calls.push({ method: 'sendTransaction', params });
      return {
        send: async () => {
          if (setup.sendThrows) throw setup.sendThrows;
          return decodeSignature(params[0] as string);
        },
      };
    },
    getSignatureStatuses: respond('getSignatureStatuses', () => ({ context: { slot: 1n }, value: [statuses.length > 1 ? statuses.shift() : statuses[0]] })),
    getBlockHeight: respond('getBlockHeight', () => (heights.length > 1 ? heights.shift() : heights[0])),
  };
  return { rpc: rpc as unknown as TransportRpc, calls };
}

function decodeSignature(wire: string): string {
  const { transaction } = decodeWire(wire);
  const [first] = Object.values(transaction.signatures);
  return first ? 'sig-' + Array.from(first.slice(0, 4)).join('-') : 'unsigned';
}

let signer: KeyPairSigner;
beforeAll(async () => {
  signer = await generateKeyPairSigner();
});

describe('transaction version 0 is explicit', () => {
  it('builds every message with version 0', () => {
    const message = buildMessage(signer, [gameInstruction(signer)], LIFETIME);
    expect(TRANSACTION_VERSION).toBe(0);
    expect(message.version).toBe(0);
    // A version 0 message starts with the byte 0x80 (the "versioned" bit plus version 0).
    expect(compileTransaction(message).messageBytes[0]).toBe(0x80);
  });

  it('simulates and sends version 0 bytes', async () => {
    const { rpc, calls } = mockRpc();
    await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep });
    for (const method of ['simulateTransaction', 'sendTransaction']) {
      const call = calls.find((c) => c.method === method);
      expect(call, method).toBeDefined();
      const { compiled } = decodeWire(call?.params[0] as Base64EncodedWireTransaction);
      expect(compiled.version, method).toBe(0);
    }
  });
});

describe('simulate runs before send', () => {
  it('calls simulateTransaction before sendTransaction, on the unsigned transaction', async () => {
    const { rpc, calls } = mockRpc({ unitsConsumed: 20_000n });
    const sent = await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep });
    const order = calls.map((c) => c.method);
    expect(order.indexOf('simulateTransaction')).toBeGreaterThan(-1);
    expect(order.indexOf('simulateTransaction')).toBeLessThan(order.indexOf('sendTransaction'));
    expect(order.filter((m) => m === 'sendTransaction')).toHaveLength(1);

    const simulateCall = calls.find((c) => c.method === 'simulateTransaction');
    expect(simulateCall?.params[1]).toMatchObject({ encoding: 'base64', sigVerify: false, replaceRecentBlockhash: false });
    const simulated = decodeWire(simulateCall?.params[0] as string);
    expect(Object.values(simulated.transaction.signatures).every((s) => s === null || s.every((b) => b === 0))).toBe(true);

    const sendCall = calls.find((c) => c.method === 'sendTransaction');
    const sentTx = decodeWire(sendCall?.params[0] as string);
    expect(Object.values(sentTx.transaction.signatures).some((s) => s !== null && s.some((b) => b !== 0))).toBe(true);
    // The compute-unit limit comes from the simulation (20,000 used, plus a 10% margin).
    expect(getTransactionMessageComputeUnitLimit(sentTx.message)).toBe(22_000);
    expect(sent.computeUnitLimit).toBe(22_000);
  });

  it("stops before sending when the simulation fails, with the program's own words", async () => {
    // Real RPC responses carry bigints here.
    const { rpc, calls } = mockRpc({ simulateErr: { InstructionError: [0n, { Custom: 6001n }] } });
    const error = await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GameTxError);
    const txError = error as GameTxError;
    expect(txError.stage).toBe('simulate');
    expect(txError.message).toBe('That square is already taken.');
    expect(txError.failure).toMatchObject({ kind: 'program', code: 6001, name: 'CellTaken' });
    expect(txError.logs).toEqual(['Program log: test']);
    expect(calls.some((c) => c.method === 'sendTransaction')).toBe(false);
  });

  it('explains a failed preflight check when sending', async () => {
    const preflight = getSolanaErrorFromJsonRpcError({
      code: -32002,
      message: 'Transaction simulation failed',
      data: { err: { InstructionError: [0, { Custom: 6000 }] }, logs: [], accounts: null, unitsConsumed: 0 },
    });
    const { rpc } = mockRpc({ sendThrows: preflight });
    const error = (await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep }).catch((e: unknown) => e)) as GameTxError;
    expect(error.stage).toBe('send');
    expect(error.message).toBe("It's not your turn.");
  });
});

describe('confirmation by polling', () => {
  it('polls getSignatureStatuses until the transaction is confirmed', async () => {
    const { rpc, calls } = mockRpc({
      statuses: [null, { err: null, confirmationStatus: 'processed', slot: 7n }, { err: null, confirmationStatus: 'confirmed', slot: 8n }],
    });
    const sent = await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep });
    expect(calls.filter((c) => c.method === 'getSignatureStatuses')).toHaveLength(3);
    expect(sent.slot).toBe(8n);
  });

  it('gives up with a plain message once the blockhash has expired', async () => {
    const { rpc } = mockRpc({ statuses: [null], blockHeights: [99n, 101n] });
    const error = (await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep }).catch((e: unknown) => e)) as GameTxError;
    expect(error).toBeInstanceOf(GameTxError);
    expect(error.stage).toBe('confirm');
    expect(error.failure.kind).toBe('expired');
    expect(error.message).toMatch(/expired before the network saved it/);
  });

  it('reports a transaction that landed but failed on chain', async () => {
    const { rpc } = mockRpc({ statuses: [{ err: { InstructionError: [0n, { Custom: 6003n }] }, confirmationStatus: 'confirmed', slot: 9n }] });
    const error = (await sendAndConfirm(rpcTransport(rpc), signer, [gameInstruction(signer)], { sleep: noSleep }).catch((e: unknown) => e)) as GameTxError;
    expect(error.stage).toBe('confirm');
    expect(error.message).toBe('Your turn timer ran out. The other player can claim the win.');
  });

  it('refuses to send nothing', async () => {
    const { rpc, calls } = mockRpc();
    await expect(sendAndConfirm(rpcTransport(rpc), signer, [])).rejects.toBeInstanceOf(GameTxError);
    expect(calls).toHaveLength(0);
  });
});

describe('compute-unit limit', () => {
  it('adds a margin to what the simulation used, within the per-transaction maximum', () => {
    expect(computeUnitLimitFor(1_000n)).toBe(1_300);
    expect(computeUnitLimitFor(100_000n)).toBe(110_000);
    expect(computeUnitLimitFor(1_399_000n)).toBe(1_400_000);
    expect(computeUnitLimitFor(null)).toBe(200_000);
  });

  it('keeps the program instruction first so error indexes point at it', () => {
    const message = buildMessage(signer, [gameInstruction(signer)], LIFETIME);
    expect(message.instructions[0]?.programAddress).toBe(TURN_DUEL_PROGRAM_ADDRESS);
    expect(message.instructions.some((ix) => ix.programAddress === address('ComputeBudget111111111111111111111111111111'))).toBe(true);
  });
});

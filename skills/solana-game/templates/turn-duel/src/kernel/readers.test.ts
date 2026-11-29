// Readers that fetch transactions must accept version 1 transactions
// (maxSupportedTransactionVersion: 1), or an RPC refuses to return them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { signature, type GetTransactionApi, type Rpc } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { fetchTransactionSummary, READ_TRANSACTION_CONFIG } from './readers';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIG = signature('5j7s6NiJS3JAkvgkoc18WVAsiSaci2pxB2A6ueCJP4tprA2TFg9wSyTLeYouxPBJEMzJinENTkpA52YStRW5Dia7');

function mockGetTransaction(response: unknown) {
  const calls: unknown[][] = [];
  const rpc = {
    getTransaction: (...params: unknown[]) => {
      calls.push(params);
      return { send: async () => response };
    },
  } as unknown as Rpc<GetTransactionApi>;
  return { rpc, calls };
}

describe('transaction readers accept version 1', () => {
  it('passes maxSupportedTransactionVersion: 1 on every getTransaction call', async () => {
    const { rpc, calls } = mockGetTransaction({
      slot: 12n,
      blockTime: 1_700_000_000n,
      version: 1,
      meta: { err: null, fee: 5_000n, logMessages: ['Program log: hi'], computeUnitsConsumed: 3_210n },
      transaction: {},
    });
    const summary = await fetchTransactionSummary(rpc, SIG);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe(SIG);
    expect(calls[0]?.[1]).toMatchObject({ maxSupportedTransactionVersion: 1, encoding: 'json', commitment: 'confirmed' });
    expect(summary).toMatchObject({ slot: 12n, version: 1, feeLamports: 5_000n, computeUnits: 3_210n, failure: null });
  });

  it('explains a transaction that failed on chain', async () => {
    const { rpc } = mockGetTransaction({
      slot: 3n,
      blockTime: null,
      version: 0,
      meta: { err: { InstructionError: [0n, { Custom: 6001n }] }, fee: 5_000n, logMessages: [], computeUnitsConsumed: 100n },
      transaction: {},
    });
    const summary = await fetchTransactionSummary(rpc, SIG);
    expect(summary?.failure?.message).toBe('That square is already taken.');
  });

  it('returns null for an unknown transaction', async () => {
    const { rpc } = mockGetTransaction(null);
    expect(await fetchTransactionSummary(rpc, SIG)).toBeNull();
  });

  it('keeps the shared reader settings at version 1', () => {
    expect(READ_TRANSACTION_CONFIG.maxSupportedTransactionVersion).toBe(1);
  });

  it('has no transaction reader in src/ that leaves out maxSupportedTransactionVersion', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'generated') walk(full);
        } else if (/\.ts$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
          const text = fs.readFileSync(full, 'utf8');
          for (const match of text.matchAll(/\.(getTransaction|getBlock)\(/g)) {
            const call = text.slice(match.index, match.index + 300);
            if (!/maxSupportedTransactionVersion|READ_TRANSACTION_CONFIG/.test(call)) offenders.push(`${path.relative(SRC, full)}: ${match[1]}`);
          }
        }
      }
    };
    walk(SRC);
    expect(offenders).toEqual([]);
  });
});

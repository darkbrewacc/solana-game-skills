// Program helpers: the coin-flip commitment matches the Rust program (shared vectors), the
// open-lobby filters point at the right bytes of a real encoded Match account, and bad
// settings are caught before any transaction.

import { address, getAddressEncoder, getBase58Encoder } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { getMatchEncoder } from '../generated';
import vectors from '../../tests/vectors/commitment.json';
import idl from '../../prebuilt/turn_duel.json';
import { firstMover, O, X } from '../rules';
import {
  DEFAULT_SETTINGS,
  MatchStatus,
  checkSettings,
  checkSlug,
  computeCommitment,
  findConfigAddress,
  newSecret,
  openMatchFilters,
} from './program';

function hex(text: string): Uint8Array {
  return new Uint8Array(text.match(/../g)?.map((b) => parseInt(b, 16)) ?? []);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

describe('coin-flip commitment (tests/vectors/commitment.json)', () => {
  for (const c of vectors.commitments) {
    it(c.name, async () => {
      expect(toHex(new Uint8Array(getAddressEncoder().encode(address(c.matchAddress))))).toBe(c.matchHex);
      expect(toHex(new Uint8Array(getAddressEncoder().encode(address(c.playerAddress))))).toBe(c.playerHex);
      const got = await computeCommitment(hex(c.secretHex), address(c.matchAddress), address(c.playerAddress));
      expect(toHex(got)).toBe(c.commitmentHex);
    });
  }

  it('picks the first mover like the program', () => {
    for (const c of vectors.firstMover) {
      const x = new Uint8Array(32);
      const o = new Uint8Array(32);
      x[0] = c.secretX0;
      o[0] = c.secretO0;
      expect(firstMover(x, o)).toBe(c.first === 'X' ? X : O);
    }
  });

  it('makes fresh 32-byte secrets and refuses other lengths', async () => {
    expect(newSecret()).toHaveLength(32);
    expect(toHex(newSecret())).not.toBe(toHex(newSecret()));
    await expect(computeCommitment(new Uint8Array(31), address(vectors.commitments[0]!.matchAddress), address(vectors.commitments[0]!.playerAddress))).rejects.toThrow(
      /32 bytes/,
    );
  });
});

describe('open-lobby filters', () => {
  it('match the bytes of a real encoded Match account', () => {
    const config = address('7ML3DCVsqRDEJugs5dCs7NWQfjj82JRQcXKsSgemv4D3');
    const playerX = address('2YWq6ZSfaaa4RWbkCh31edwSwY6eNcHuUoLL9koS833G');
    const fields = {
      config,
      matchId: 7n,
      playerX,
      playerO: address('11111111111111111111111111111111'),
      board: new Uint8Array(64),
      boardW: 6,
      boardH: 6,
      winLen: 4,
      turnSeconds: 120,
      revealSeconds: 120,
      status: MatchStatus.WaitingForOpponent,
      turn: 0,
      moveCount: 0,
      deadline: 0n,
      lastMove: new Uint8Array([255, 255]),
      commitX: new Uint8Array(32),
      commitO: new Uint8Array(32),
      secretX: null,
      secretO: null,
      createdAt: 1n,
      bump: 255,
    };
    const bytes = getMatchEncoder().encode(fields);
    // An empty Option is 1 byte, so a match without secrets encodes shorter; the program
    // allocates the largest size (8 + 332 = 340 bytes, both secrets present) and pads with zeros.
    expect(bytes.length).toBe(276);
    expect(getMatchEncoder().encode({ ...fields, secretX: new Uint8Array(32), secretO: new Uint8Array(32) }).length).toBe(340);
    const base58 = getBase58Encoder();
    for (const { memcmp } of openMatchFilters(config)) {
      const needle = base58.encode(memcmp.bytes);
      const offset = Number(memcmp.offset);
      expect(Array.from(bytes.slice(offset, offset + needle.length))).toEqual(Array.from(needle));
    }
  });

  it('use the offsets from the IDL', () => {
    const constant = (name: string) => Number(idl.constants.find((c) => c.name === name)?.value);
    const offsets = openMatchFilters(address('7ML3DCVsqRDEJugs5dCs7NWQfjj82JRQcXKsSgemv4D3')).map((f) => Number(f.memcmp.offset));
    expect(offsets).toEqual([0, constant('MATCH_CONFIG_OFFSET'), constant('MATCH_STATUS_OFFSET')]);
  });
});

describe('settings checks before any transaction', () => {
  it('accepts the defaults and refuses out-of-range values', () => {
    expect(checkSettings(DEFAULT_SETTINGS)).toBeNull();
    expect(checkSettings({ ...DEFAULT_SETTINGS, boardW: 9 })).toMatch(/Board sides/);
    expect(checkSettings({ ...DEFAULT_SETTINGS, turnSeconds: 10 })).toMatch(/15 to 3,600/);
  });

  it('checks the slug length in bytes', async () => {
    expect(checkSlug('a')).toBeNull();
    expect(checkSlug('')).toMatch(/1 to 32/);
    expect(checkSlug('é'.repeat(17))).toMatch(/1 to 32/);
    await expect(findConfigAddress(address('7ML3DCVsqRDEJugs5dCs7NWQfjj82JRQcXKsSgemv4D3'), 'x'.repeat(33))).rejects.toThrow(/1 to 32/);
  });
});

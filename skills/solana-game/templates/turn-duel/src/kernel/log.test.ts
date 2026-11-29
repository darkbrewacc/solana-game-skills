import { describe, expect, it } from 'vitest';

import { DEFAULT_PIECE_NAMES, TxLog, describeAttempt, failedLine, feeNote, practiceLine, savedLine } from './log';
import { classifyCluster } from './network';

const local = classifyCluster({ genesisHash: 'FAKEgenesisHash1111111111111111111111111111', rpcUrl: 'http://127.0.0.1:8899' });

describe('plain-English transaction log', () => {
  it('writes the saved line the spec shows', () => {
    expect(savedLine({ kind: 'place', piece: 'X', x: 2, y: 3 }, local)).toBe('Saved on chain: X placed a ring at C4 (fee paid in test SOL)');
    expect(savedLine({ kind: 'place', piece: 'O', x: 0, y: 0 }, local)).toBe('Saved on chain: O placed a diamond at A1 (fee paid in test SOL)');
  });

  it('says what was refused and why', () => {
    expect(failedLine({ kind: 'place', piece: 'X', x: 2, y: 3 }, 'That square is already taken.')).toBe(
      'Not saved: X tried to place a ring at C4. That square is already taken.',
    );
    expect(describeAttempt({ kind: 'joinMatch', who: 'bot O' })).toBe('bot O tried to join the match');
    expect(describeAttempt({ kind: 'resign' })).toBe('You tried to resign');
  });

  it('uses renamed pieces and the right article', () => {
    expect(savedLine({ kind: 'place', piece: 'X', x: 1, y: 1 }, local, { X: 'orb', O: 'star' })).toBe('Saved on chain: X placed an orb at B2 (fee paid in test SOL)');
    expect(DEFAULT_PIECE_NAMES).toEqual({ X: 'ring', O: 'diamond' });
  });

  it('names the kind of money for every network', () => {
    expect(feeNote({ name: 'devnet' })).toBe('(fee paid in test SOL)');
    expect(feeNote({ name: 'mainnet' })).toBe('(fee paid in real SOL)');
    expect(feeNote({ name: 'unknown' })).toMatch(/unknown network/);
  });

  it('describes practice moves without the chain', () => {
    expect(practiceLine({ kind: 'place', piece: 'O', x: 4, y: 4 })).toBe('Practice move: O placed a diamond at E5 (no blockchain)');
  });

  it('keeps a bounded list and tells listeners', () => {
    const log = new TxLog(3);
    const heard: string[] = [];
    const stop = log.subscribe((entry) => heard.push(entry.text));
    for (const n of [1, 2, 3, 4]) log.add('info', `line ${n}`);
    expect(log.entries.map((e) => e.text)).toEqual(['line 2', 'line 3', 'line 4']);
    stop();
    log.add('saved', 'line 5', 'sig');
    expect(heard).toEqual(['line 1', 'line 2', 'line 3', 'line 4']);
    expect(log.entries.at(-1)).toMatchObject({ kind: 'saved', signature: 'sig' });
  });
});

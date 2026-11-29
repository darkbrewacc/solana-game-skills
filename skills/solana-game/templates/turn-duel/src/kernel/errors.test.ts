import { address, getSolanaErrorFromJsonRpcError } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { TURN_DUEL_ERROR_MESSAGES } from '../generated/errorMessages';
import idl from '../../prebuilt/turn_duel.json';
import { GameTxError, explainFailure, toSolanaError } from './errors';

const SYSTEM = address('11111111111111111111111111111111');
const GAME = address(idl.address);

describe('plain-English failures', () => {
  it('uses the program #[msg] text for its own errors (bigint values, as the RPC returns them)', () => {
    expect(explainFailure({ InstructionError: [0n, { Custom: 6001n }] })).toEqual({
      kind: 'program',
      code: 6001,
      name: 'CellTaken',
      message: 'That square is already taken.',
    });
  });

  it('accepts plain numbers too (LiteSVM shape)', () => {
    expect(explainFailure({ InstructionError: [0, { Custom: 6000 }] }).message).toBe("It's not your turn.");
  });

  it('has a message for every error in the IDL', () => {
    for (const e of idl.errors) {
      expect(TURN_DUEL_ERROR_MESSAGES[e.code]).toEqual({ name: e.name, message: e.msg });
      expect(explainFailure({ InstructionError: [0, { Custom: e.code }] }).message).toBe(e.msg);
    }
  });

  it("explains Anchor's account checks", () => {
    expect(explainFailure({ InstructionError: [0, { Custom: 3012 }] })).toMatchObject({ kind: 'framework', name: 'AccountNotInitialized' });
    expect(explainFailure({ InstructionError: [0, { Custom: 2006 }] }).message).toMatch(/doesn't belong to this game or match/);
  });

  it('explains an account that already exists (System program error 0 during init)', () => {
    expect(explainFailure({ InstructionError: [0, { Custom: 0 }] }).message).toBe('That save slot already exists.');
    expect(explainFailure({ InstructionError: [1, { Custom: 0 }] }, { instructionPrograms: [GAME, SYSTEM] }).message).toBe(
      'That save slot already exists.',
    );
  });

  it('does not blame the game for another program', () => {
    const other = address('ComputeBudget111111111111111111111111111111');
    expect(explainFailure({ InstructionError: [1, { Custom: 6001 }] }, { programAddress: GAME, instructionPrograms: [GAME, other] }).message).toMatch(
      /Another program/,
    );
  });

  it('explains fee and expiry problems', () => {
    expect(explainFailure('InsufficientFundsForFee').message).toMatch(/enough SOL to pay the fee/);
    expect(explainFailure('BlockhashNotFound').kind).toBe('expired');
    expect(explainFailure('ProgramAccountNotFound').message).toMatch(/npm run chain/);
  });

  it('unwraps a failed preflight check', () => {
    const preflight = getSolanaErrorFromJsonRpcError({
      code: -32002,
      message: 'Transaction simulation failed',
      data: { err: { InstructionError: [0, { Custom: 6012 }] }, logs: [], accounts: null, unitsConsumed: 0 },
    });
    expect(explainFailure(preflight).message).toBe('New matches are paused.');
  });

  it('explains a chain that cannot be reached, without the full address', () => {
    const failure = explainFailure(new TypeError('fetch failed'), { host: '127.0.0.1:8899' });
    expect(failure).toMatchObject({ kind: 'network' });
    expect(failure.message).toMatch(/127\.0\.0\.1:8899/);
  });

  it('points to codegen for an error number it does not know', () => {
    expect(explainFailure({ InstructionError: [0, { Custom: 6999 }] }).message).toMatch(/npm run codegen/);
  });

  it('passes a GameTxError through', () => {
    const error = new GameTxError({ kind: 'refused', message: 'No.' }, 'build');
    expect(explainFailure(error)).toEqual({ kind: 'refused', message: 'No.' });
  });

  it('leaves unrelated values alone', () => {
    expect(toSolanaError('hello')).toBeNull();
    expect(toSolanaError({ a: 1 })).toBeNull();
    expect(explainFailure('hello').message).toBe('hello');
  });
});

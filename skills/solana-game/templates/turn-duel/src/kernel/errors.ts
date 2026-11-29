// Turns any failure (a refused move, a missing account, a dead connection) into one plain
// sentence a player can read. The program's own reasons come from its #[msg] texts in the IDL
// (src/generated/errorMessages.ts), so they stay right when you change the program and run
// `npm run codegen`.

import {
  SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED,
  SOLANA_ERROR__INSTRUCTION_ERROR__COMPUTATIONAL_BUDGET_EXCEEDED,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__INSTRUCTION_ERROR__INSUFFICIENT_FUNDS,
  SOLANA_ERROR__INSTRUCTION_ERROR__MISSING_REQUIRED_SIGNATURE,
  SOLANA_ERROR__INSTRUCTION_ERROR__UNSUPPORTED_PROGRAM_ID,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_UNSUPPORTED_TRANSACTION_VERSION,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__ACCOUNT_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE,
  SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT,
  SOLANA_ERROR__TRANSACTION_ERROR__INVALID_PROGRAM_FOR_EXECUTION,
  SOLANA_ERROR__TRANSACTION_ERROR__PROGRAM_ACCOUNT_NOT_FOUND,
  SOLANA_ERROR__TRANSACTION_ERROR__SIGNATURE_FAILURE,
  SOLANA_ERROR__TRANSACTION_ERROR__UNSUPPORTED_VERSION,
  getSolanaErrorFromTransactionError,
  isSolanaError,
  type Address,
  type SolanaError,
  type SolanaErrorCode,
} from '@solana/kit';

import { TURN_DUEL_ERROR_MESSAGES } from '../generated/errorMessages';
import { TURN_DUEL_PROGRAM_ADDRESS } from '../generated/programs';

/** Where a failure came from. */
export type FailureKind = 'program' | 'framework' | 'chain' | 'expired' | 'network' | 'refused' | 'unknown';

/** A failure, explained. `message` is always one or two plain sentences. */
export interface PlainFailure {
  readonly kind: FailureKind;
  readonly message: string;
  /** The program's error number (6000 and up), Anchor's (100 to 5999) or the System program's. */
  readonly code?: number;
  /** The program's error name, such as "CellTaken". */
  readonly name?: string;
}

/** Which step of sending failed. */
export type SendStage = 'build' | 'simulate' | 'sign' | 'send' | 'confirm';

/** Thrown by the kernel when a transaction (a saved move) does not go through. */
export class GameTxError extends Error {
  readonly failure: PlainFailure;
  readonly stage: SendStage;
  readonly logs: readonly string[];
  readonly signature: string | undefined;

  constructor(failure: PlainFailure, stage: SendStage, extra: { logs?: readonly string[]; signature?: string; cause?: unknown } = {}) {
    super(failure.message, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'GameTxError';
    this.failure = failure;
    this.stage = stage;
    this.logs = extra.logs ?? [];
    this.signature = extra.signature;
  }
}

/** The chain could not be reached; `failure.message` already says where and what to do. */
export class ChainUnreachableError extends Error {
  readonly failure: PlainFailure;

  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'ChainUnreachableError';
    this.failure = { kind: 'network', message };
  }
}

/** What the explainer needs to know about the transaction that failed. */
export interface ExplainContext {
  /** The game's program address (defaults to the one in the IDL). */
  readonly programAddress?: Address;
  /** The program each instruction in the failed transaction called, in order. */
  readonly instructionPrograms?: readonly Address[];
  /** Host of the chain, for connection errors (never the full RPC address). */
  readonly host?: string;
}

const SYSTEM_PROGRAM = '11111111111111111111111111111111';

/** Anchor's own checks (codes 100 to 5999) that a player can run into. */
const ANCHOR_ERRORS: Readonly<Record<number, { name: string; message: string }>> = {
  100: { name: 'InstructionMissing', message: "The game's program got no instruction." },
  101: { name: 'InstructionFallbackNotFound', message: "The game's program doesn't know this action. The client and the program are out of step: run npm run codegen." },
  102: { name: 'InstructionDidNotDeserialize', message: "The game's program couldn't read this action. The client and the program are out of step: run npm run codegen." },
  2000: { name: 'ConstraintMut', message: 'An account that must change was passed as read-only.' },
  2001: { name: 'ConstraintHasOne', message: "An account doesn't match the one saved in the game or match." },
  2002: { name: 'ConstraintSigner', message: 'A required signature is missing.' },
  2003: { name: 'ConstraintRaw', message: 'An account check failed.' },
  2006: { name: 'ConstraintSeeds', message: "An account doesn't belong to this game or match." },
  2040: { name: 'ConstraintDuplicateMutableAccount', message: 'The same account was passed twice.' },
  3001: { name: 'AccountDiscriminatorNotFound', message: "An account is empty, so it isn't a game save slot." },
  3002: { name: 'AccountDiscriminatorMismatch', message: 'An account of the wrong kind was passed.' },
  3003: { name: 'AccountDidNotDeserialize', message: "A game save slot couldn't be read. If you changed the program, restart the local chain." },
  3007: { name: 'AccountOwnedByWrongProgram', message: "An account doesn't belong to this game's program." },
  3010: { name: 'AccountNotSigner', message: 'A required signature is missing.' },
  3012: { name: 'AccountNotInitialized', message: "That save slot doesn't exist yet, or it was closed." },
  4100: { name: 'DeclaredProgramIdMismatch', message: 'The program on this chain was built for a different address.' },
};

/** System program errors, which reach us when the program creates an account for a player. */
const SYSTEM_ERRORS: Readonly<Record<number, { name: string; message: string }>> = {
  0: { name: 'AccountAlreadyInUse', message: 'That save slot already exists.' },
  1: { name: 'ResultWithNegativeLamports', message: "This player key doesn't have enough SOL for that." },
};

const TRANSACTION_ERRORS: ReadonlyArray<[SolanaErrorCode, FailureKind, string]> = [
  [SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_FEE, 'chain', "This player key doesn't have enough SOL to pay the fee. On the local chain, fund it with an airdrop."],
  [SOLANA_ERROR__TRANSACTION_ERROR__ACCOUNT_NOT_FOUND, 'chain', 'This player key has no SOL yet, so it cannot pay the fee. On the local chain, fund it with an airdrop.'],
  [SOLANA_ERROR__TRANSACTION_ERROR__INSUFFICIENT_FUNDS_FOR_RENT, 'chain', "There isn't enough SOL to keep the new save slot open (rent)."],
  [SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND, 'expired', 'The move took too long to reach the chain and expired. Nothing was saved; try again.'],
  [SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED, 'chain', 'That exact move was already saved.'],
  [SOLANA_ERROR__TRANSACTION_ERROR__PROGRAM_ACCOUNT_NOT_FOUND, 'chain', "The game's program isn't on this chain. Start the local chain with the program loaded (npm run chain)."],
  [SOLANA_ERROR__TRANSACTION_ERROR__INVALID_PROGRAM_FOR_EXECUTION, 'chain', "The game's program isn't on this chain. Start the local chain with the program loaded (npm run chain)."],
  [SOLANA_ERROR__TRANSACTION_ERROR__SIGNATURE_FAILURE, 'chain', "A signature didn't check out, so the chain refused the move."],
  [SOLANA_ERROR__TRANSACTION_ERROR__UNSUPPORTED_VERSION, 'chain', "This chain can't read this transaction version."],
  [SOLANA_ERROR__INSTRUCTION_ERROR__MISSING_REQUIRED_SIGNATURE, 'chain', 'A required signature is missing.'],
  [SOLANA_ERROR__INSTRUCTION_ERROR__INSUFFICIENT_FUNDS, 'chain', "This player key doesn't have enough SOL for that."],
  [SOLANA_ERROR__INSTRUCTION_ERROR__COMPUTATIONAL_BUDGET_EXCEEDED, 'chain', 'This move needed more computing than the transaction allowed.'],
  [SOLANA_ERROR__INSTRUCTION_ERROR__UNSUPPORTED_PROGRAM_ID, 'chain', "The game's program isn't on this chain. Start the local chain with the program loaded (npm run chain)."],
  [SOLANA_ERROR__JSON_RPC__SERVER_ERROR_UNSUPPORTED_TRANSACTION_VERSION, 'chain', "This RPC can't return version 1 transactions. Readers must pass maxSupportedTransactionVersion: 1."],
];

const TRANSACTION_ERROR_NAMES = new Set([
  'AccountBorrowOutstanding', 'AccountInUse', 'AccountLoadedTwice', 'AccountNotFound', 'AddressLookupTableNotFound',
  'AlreadyProcessed', 'BlockhashNotFound', 'CallChainTooDeep', 'ClusterMaintenance', 'InsufficientFundsForFee',
  'InvalidAccountForFee', 'InvalidAccountIndex', 'InvalidAddressLookupTableData', 'InvalidAddressLookupTableIndex',
  'InvalidAddressLookupTableOwner', 'InvalidLoadedAccountsDataSizeLimit', 'InvalidProgramForExecution',
  'InvalidRentPayingAccount', 'InvalidWritableAccount', 'MaxLoadedAccountsDataSizeExceeded', 'MissingSignatureForFee',
  'ProgramAccountNotFound', 'ResanitizationNeeded', 'SanitizeFailure', 'SignatureFailure', 'TooManyAccountLocks',
  'UnbalancedTransaction', 'UnsupportedVersion', 'WouldExceedAccountDataBlockLimit', 'WouldExceedAccountDataTotalLimit',
  'WouldExceedMaxAccountCostLimit', 'WouldExceedMaxBlockCostLimit', 'WouldExceedMaxVoteCostLimit',
]);

/** True for the error shapes the RPC returns in `err` fields (a name, or `{ InstructionError: [...] }` and friends). */
function isRawTransactionError(value: unknown): value is Parameters<typeof getSolanaErrorFromTransactionError>[0] {
  if (typeof value === 'string') return TRANSACTION_ERROR_NAMES.has(value);
  if (typeof value !== 'object' || value === null) return false;
  const keys = Object.keys(value);
  return (
    keys.length === 1 &&
    ['InstructionError', 'DuplicateInstruction', 'InsufficientFundsForRent', 'ProgramExecutionTemporarilyRestricted'].includes(keys[0] ?? '')
  );
}

/** Converts an RPC `err` value into a kit SolanaError (other values pass through unchanged). */
export function toSolanaError(value: unknown): SolanaError | null {
  if (isSolanaError(value)) return value;
  if (isRawTransactionError(value)) return getSolanaErrorFromTransactionError(value);
  return null;
}

function explainCustom(code: number, index: number, context: ExplainContext): PlainFailure {
  const programAddress = context.programAddress ?? TURN_DUEL_PROGRAM_ADDRESS;
  const calledProgram = context.instructionPrograms?.[index];
  const fromGame = calledProgram === undefined || calledProgram === programAddress;
  if (fromGame && code >= 6000) {
    const known = TURN_DUEL_ERROR_MESSAGES[code];
    if (known) return { kind: 'program', code, name: known.name, message: known.message };
    return { kind: 'program', code, message: `The game's program refused this move (error ${code}). The client may be out of step with the program: run npm run codegen.` };
  }
  if (fromGame && code >= 100) {
    const known = ANCHOR_ERRORS[code];
    if (known) return { kind: 'framework', code, name: known.name, message: known.message };
    return { kind: 'framework', code, message: `The game's program refused one of the accounts (Anchor error ${code}).` };
  }
  if (fromGame || calledProgram === SYSTEM_PROGRAM) {
    const known = SYSTEM_ERRORS[code];
    if (known) return { kind: 'chain', code, name: known.name, message: known.message };
  }
  return { kind: 'chain', code, message: `Another program in this transaction refused it (error ${code}).` };
}

function explainSolana(error: SolanaError, context: ExplainContext): PlainFailure {
  if (isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) {
    const cause = toSolanaError(error.cause);
    if (cause) return explainSolana(cause, context);
    return { kind: 'chain', message: "The chain's test run of this move failed, so it was not sent." };
  }
  if (isSolanaError(error, SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM)) {
    return explainCustom(error.context.code, error.context.index, context);
  }
  if (isSolanaError(error, SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED)) {
    return { kind: 'expired', message: 'The move expired before the network saved it. Nothing was saved; try again.' };
  }
  if (isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
    const where = context.host ? ` at ${context.host}` : '';
    return { kind: 'network', message: `The chain${where} answered with an error (HTTP ${error.context.statusCode}). Try again in a moment.` };
  }
  for (const [code, kind, message] of TRANSACTION_ERRORS) {
    if (isSolanaError(error, code)) return { kind, message };
  }
  return { kind: 'chain', message: `The chain refused this move: ${error.message}` };
}

function looksLikeConnectionFailure(error: Error): boolean {
  return /fetch failed|failed to fetch|networkerror|econnrefused|enotfound|socket hang up|load failed/i.test(`${error.message} ${String(error.cause ?? '')}`);
}

/** Explains any failure in plain English. Never throws. */
export function explainFailure(error: unknown, context: ExplainContext = {}): PlainFailure {
  if (error instanceof GameTxError || error instanceof ChainUnreachableError) return error.failure;
  const solanaError = toSolanaError(error);
  if (solanaError) return explainSolana(solanaError, context);
  if (error instanceof Error) {
    if (looksLikeConnectionFailure(error)) {
      const where = context.host ? ` at ${context.host}` : '';
      return { kind: 'network', message: `Couldn't reach the chain${where}. Is it running? For the local chain, start it with npm run chain.` };
    }
    return { kind: 'unknown', message: error.message };
  }
  return { kind: 'unknown', message: String(error) };
}

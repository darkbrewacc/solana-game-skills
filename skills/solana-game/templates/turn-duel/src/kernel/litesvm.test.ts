// End to end on the real program, in-process (LiteSVM): bot matches through the generated
// client and the simulate-first send pipeline, plus the kernel actions a player uses.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { findProgramBinary } from '../../scripts/lib/program-binary.mjs';
import { runBotMatches } from './bot-runner';
import { createBurner, memoryStorage } from './burner';
import { GameTxError } from './errors';
import { startLiteSvmChain, type LiteSvmChain } from './litesvm';
import { TxLog } from './log';
import { ChainPlayer } from './player';
import { DEFAULT_SETTINGS, MatchStatus, fetchMatchView, fetchPlayerStats, findPlayerStatsAddress, listOpenMatches } from './program';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function newChain(): LiteSvmChain {
  return startLiteSvmChain({ programPath: findProgramBinary(ROOT).path });
}

async function players(chain: LiteSvmChain, log = new TxLog()) {
  const storage = memoryStorage();
  const make = async (slot: string, label: string) => {
    const burner = await createBurner({ cluster: chain.cluster, storage, slot });
    await chain.airdrop(burner.address, 1_000_000_000n);
    return ChainPlayer.fromBurner(chain, burner, { label, log });
  };
  const host = await make('host', 'the host');
  const x = await make('x', 'X');
  const o = await make('o', 'O');
  const config = await host.initConfig('kernel-test', DEFAULT_SETTINGS);
  await x.register(config);
  await o.register(config);
  return { host, x, o, config, log };
}

describe('bot matches on LiteSVM', () => {
  it('plays one full bot match to a final state through the generated client', async () => {
    const lines: string[] = [];
    const report = await runBotMatches(newChain(), { matches: 1, seed: 11, onLine: (l) => lines.push(l) });
    expect(report.ok).toBe(true);
    expect(report.matches).toHaveLength(1);
    const [match] = report.matches;
    expect(['XWon', 'OWon', 'Draw']).toContain(match?.result);
    expect(match?.closed).toBe(true);
    expect(report.statsProblems).toEqual([]);
    expect(lines.at(-1)).toMatch(/^Match 1: /);
  });

  it('plays a coin-flip match (commit, reveal, first mover from both secrets)', async () => {
    const report = await runBotMatches(newChain(), { matches: 1, seed: 12, coinFlip: true });
    expect(report.ok).toBe(true);
    expect(report.settings.coinFlip).toBe(true);
    expect(['X', 'O']).toContain(report.matches[0]?.firstMover);
  });
});

describe('kernel actions against the real program', () => {
  it("refuses a taken square with the program's own words and changes nothing", async () => {
    const chain = newChain();
    const { x, o, config, log } = await players(chain);
    const match = await x.createMatch(config, 1n);
    await o.joinMatch(match);
    await x.play(match, 0, 0);

    const error = await o.play(match, 0, 0).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GameTxError);
    expect((error as GameTxError).failure).toMatchObject({ name: 'CellTaken', message: 'That square is already taken.' });
    expect((error as GameTxError).stage).toBe('simulate');
    expect(log.entries.at(-1)?.text).toBe('Not saved: O tried to place a diamond at A1. That square is already taken.');
    expect(log.entries.some((e) => e.text === 'Saved on chain: X placed a ring at A1 (fee paid in test SOL)')).toBe(true);

    const outOfTurn = await x.play(match, 1, 1).catch((e: unknown) => e);
    expect((outOfTurn as GameTxError).failure.name).toBe('NotYourTurn');
    expect((await fetchMatchView(chain.rpc, match))?.moveCount).toBe(1);
  });

  it('lets anyone claim a timeout after the deadline, and records it in the stats', async () => {
    const chain = newChain();
    const { host, x, o, config } = await players(chain);
    const match = await x.createMatch(config, 2n);
    await o.joinMatch(match);

    const early = await host.claimTimeout(match).catch((e: unknown) => e);
    expect((early as GameTxError).failure.name).toBe('DeadlineNotReached');

    chain.advanceClock(DEFAULT_SETTINGS.turnSeconds + 1);
    await host.claimTimeout(match);
    expect((await fetchMatchView(chain.rpc, match))?.status).toBe(MatchStatus.OWon);
    const stats = await fetchPlayerStats(chain.rpc, await findPlayerStatsAddress(config, o.address));
    expect(stats?.wins).toBe(1);
  });

  it('handles resigning, cancelling and the open-match lobby', async () => {
    const chain = newChain();
    const { x, o, config } = await players(chain);
    const waiting = await x.createMatch(config, 3n);
    const playing = await x.createMatch(config, 4n);
    await o.joinMatch(playing);

    const open = await listOpenMatches(chain.rpc, config);
    expect(open.map((m) => m.address)).toEqual([waiting]);

    await o.resign(playing);
    expect((await fetchMatchView(chain.rpc, playing))?.status).toBe(MatchStatus.XWon);
    await x.closeMatch(playing);
    expect(await fetchMatchView(chain.rpc, playing)).toBeNull();

    const notYours = await o.cancelMatch(waiting).catch((e: unknown) => e);
    expect((notYours as GameTxError).failure.name).toBe('NotCreator');
    await x.cancelMatch(waiting);
    expect(await fetchMatchView(chain.rpc, waiting)).toBeNull();
    expect(await listOpenMatches(chain.rpc, config)).toEqual([]);
  });

  it('refuses to send with a wallet from another network', async () => {
    const chain = newChain();
    const other = await createBurner({ cluster: { ...chain.cluster, genesisHash: 'SomeOtherChain111111111111111111111111111111', name: 'local' }, storage: memoryStorage() });
    const player = ChainPlayer.fromBurner(chain, other);
    const error = await player.initConfig('x').catch((e: unknown) => e);
    expect((error as GameTxError).failure.kind).toBe('refused');
  });

  it('reads the chain clock', async () => {
    const chain = newChain();
    const before = await chain.now();
    chain.advanceClock(30);
    expect((await chain.now()) - before).toBe(30n);
  });
});

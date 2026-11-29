// The chain session (local mode) end to end on the real program, in-process (LiteSVM): two
// browser players with separate storage, the lobby, a full match seen through polling, closing,
// "play the bot on chain", a timeout claim and an unavailable chain. The same code runs in the
// browser against the local chain; only `connect` differs.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { findProgramBinary } from '../../scripts/lib/program-binary.mjs';
import { DEFAULT_GAME_CONFIG } from '../config/game-config';
import { ChainPlayer, DEFAULT_SETTINGS, createBurner, fetchConfig, memoryStorage } from '../kernel';
import { startLiteSvmChain, type LiteSvmChain } from '../kernel/litesvm';
import { ChainSession, type ConnectResult, type Timers } from './chain-session';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Timers that never fire on their own: the test drives polling with pollNow(). */
const quietTimers: Timers = { setTimeout: () => 0, clearTimeout: () => undefined };

async function world(turnSeconds = 60) {
  const chain: LiteSvmChain = startLiteSvmChain({ programPath: findProgramBinary(ROOT).path });
  const hostBurner = await createBurner({ cluster: chain.cluster, storage: memoryStorage(), slot: 'host' });
  await chain.airdrop(hostBurner.address, 2_000_000_000n);
  const host = ChainPlayer.fromBurner(chain, hostBurner);
  const config = await host.initConfig('session-test', { ...DEFAULT_SETTINGS, turnSeconds });
  const settings = await fetchConfig(chain.rpc, config);
  if (!settings) throw new Error('config missing');
  const connect = async (): Promise<ConnectResult> => ({ ok: true, chain, configAddress: config, settings });
  const urls: string[] = [];
  const make = (origin: string) =>
    new ChainSession({
      mode: 'local',
      config: DEFAULT_GAME_CONFIG,
      storage: memoryStorage(),
      connect,
      location: { href: `${origin}/?mode=local`, replace: (url) => void urls.push(url) },
      timers: quietTimers,
      botDelayMs: 0,
    });
  return { chain, make, urls };
}

/** Index of the first empty square that keeps X away from an accidental early win. */
function square(session: ChainSession, x: number, y: number) {
  return session.place(x, y);
}

describe('chain session (local mode) on LiteSVM', () => {
  it('two browser players: create, see it in the lobby, join, play to a win, close', async () => {
    const { make, urls } = await world();
    const a = make('http://localhost:5173');
    const b = make('http://127.0.0.1:5173');
    await a.start();
    await b.start();
    expect(a.snapshot().status).toBe('ready');
    expect(a.banner).toBe('Local test chain — fake money');
    const aPlayer = a.snapshot().player!;
    const bPlayer = b.snapshot().player!;
    expect(aPlayer.address).not.toBe(bPlayer.address); // two origins, two burners
    expect(aPlayer.registered && bPlayer.registered).toBe(true);
    expect(aPlayer.balance).toBeGreaterThan(1_000_000_000n);

    await a.playerAction({ kind: 'createMatch' });
    const created = a.snapshot().match!;
    expect(created.phase).toBe('waiting');
    expect(created.you).toBe('X');
    expect(created.inviteUrl).toBe(`http://localhost:5173/?mode=local&match=${created.key}`);
    expect(created.actions).toEqual(['copyInvite', 'playBot', 'cancelMatch', 'backToLobby']);
    expect(urls.at(-1)).toContain(`match=${created.key}`);

    await b.pollNow();
    const open = b.snapshot().lobby!.open;
    expect(open.map((r) => r.match)).toContain(created.key);
    expect(open.find((r) => r.match === created.key)?.actions).toEqual(['join']);

    await b.lobbyAction('join', created.key);
    expect(b.snapshot().match?.you).toBe('O');
    expect(b.snapshot().match?.phase).toBe('active');
    await a.pollNow();
    expect(a.snapshot().match?.canPlace).toBe(true);
    expect(a.logEntries().map((e) => e.text)).toContain('On chain: the other player joined the match.');

    // X: C1, C2, C3, C4 down column C; O: F1, F2, F3 elsewhere.
    const moves: Array<[ChainSession, number, number]> = [
      [a, 2, 0],
      [b, 5, 0],
      [a, 2, 1],
      [b, 5, 1],
      [a, 2, 2],
      [b, 5, 2],
      [a, 2, 3],
    ];
    for (const [who, x, y] of moves) {
      await who.pollNow();
      await square(who, x, y);
      expect(who.snapshot().notice).toBeNull();
    }
    await b.pollNow();
    const aEnd = a.snapshot().match!;
    const bEnd = b.snapshot().match!;
    expect(aEnd.result).toBe('XWon');
    expect(bEnd.result).toBe('XWon');
    expect(aEnd.winLine).toHaveLength(4);
    expect(aEnd.seats.X.record).toEqual({ wins: 1, losses: 0, draws: 0 });
    expect(bEnd.seats.O?.record).toEqual({ wins: 0, losses: 1, draws: 0 });
    expect(a.logEntries().map((e) => e.text)).toContain('Saved on chain: You placed a ring at C4 (fee paid in test SOL)');
    expect(b.logEntries().map((e) => e.text)).toContain('On chain: the other player placed a ring at C4.');
    expect(b.logEntries().map((e) => e.text)).toContain('The match is over: the other player won.');
    expect(bEnd.actions).toContain('closeMatch');

    await b.act('closeMatch'); // anyone may close; the rent goes back to X
    expect(b.snapshot().screen).toBe('lobby');
    expect(b.snapshot().notice).toBe('Match closed. The rent went back to its creator.');
    await a.pollNow();
    expect(a.snapshot().notice).toMatch(/isn't on this chain any more/);
    a.dispose();
    b.dispose();
  });

  it('plays the bot on chain from one window until the match ends', async () => {
    const { make } = await world();
    const a = make('http://localhost:5173');
    await a.start();
    await a.playerAction({ kind: 'playBotOnChain' });
    const start = a.snapshot().match!;
    expect(start.phase).toBe('active');
    expect(start.seats.O?.name).toBe('Bot');
    for (let guard = 0; guard < 40 && a.snapshot().match?.phase === 'active'; guard += 1) {
      const m = a.snapshot().match!;
      if (m.canPlace) {
        const empty = m.board.findIndex((v) => v === 0);
        await a.place(empty % m.boardW, Math.floor(empty / m.boardW));
      }
      await a.pollNow(); // the bot moves inside the poll
    }
    const end = a.snapshot().match!;
    expect(end.phase).toBe('over');
    expect(['XWon', 'OWon', 'Draw']).toContain(end.result);
    expect(a.logEntries().some((e) => /^Saved on chain: Bot placed a diamond at [A-F][1-6]/.test(e.text))).toBe(true);
    a.dispose();
  });

  it('lets the waiting player claim the win when the other player runs out of time', async () => {
    const { chain, make } = await world(15);
    const a = make('http://localhost:5173');
    const b = make('http://127.0.0.1:5173');
    await a.start();
    await b.start();
    await a.playerAction({ kind: 'createMatch' });
    const key = a.snapshot().match!.key;
    await b.lobbyAction('join', key);
    expect(b.snapshot().match?.actions).not.toContain('claimTimeout');
    chain.advanceClock(20);
    await b.pollNow();
    const view = b.snapshot().match!;
    expect(view.actions).toContain('claimTimeout');
    expect(view.note).toBe("The other player's timer ran out. You can claim the win.");
    await a.pollNow();
    expect(a.snapshot().match?.canPlace).toBe(false);
    expect(a.snapshot().match?.note).toBe('Your turn timer ran out. The other player can claim the win.');
    await b.act('claimTimeout');
    expect(b.snapshot().match?.result).toBe('OWon');
    a.dispose();
    b.dispose();
  });

  it('cancels its own open match and gets the rent back', async () => {
    const { make } = await world();
    const a = make('http://localhost:5173');
    await a.start();
    await a.playerAction({ kind: 'createMatch' });
    await a.act('cancelMatch');
    expect(a.snapshot().screen).toBe('lobby');
    expect(a.snapshot().notice).toBe('Match cancelled. The rent went back to you.');
    a.dispose();
  });

  it('says plainly when the chain is not available', async () => {
    const s = new ChainSession({
      mode: 'local',
      config: DEFAULT_GAME_CONFIG,
      storage: memoryStorage(),
      connect: async () => ({ ok: false, reason: "The local chain isn't running yet. Start it with npm run chain, then reload this page." }),
      location: { href: 'http://localhost:5173/?mode=local', replace: () => undefined },
      timers: quietTimers,
    });
    await s.start();
    expect(s.snapshot().status).toBe('unavailable');
    expect(s.snapshot().notice).toMatch(/npm run chain/);
    s.dispose();
  });
});

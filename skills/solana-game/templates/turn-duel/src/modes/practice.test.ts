// Practice mode: the same rules as the chain, the bot answering, the turn timer, resigning and
// the win/loss/draw tally, all with fake timers and no network.

import { describe, expect, it } from 'vitest';

import { DEFAULT_GAME_CONFIG, type GameConfig } from '../config/game-config';
import { PracticeSession, type PracticeTimers } from './practice';

/** Timers that only run when the test says so. */
function manualTimers() {
  let now = 1_800_000_000_000;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: PracticeTimers = {
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  return {
    timers,
    clock: () => now,
    /** Moves time on and runs every timer that is due, in order. */
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
  };
}

function session(config: GameConfig = DEFAULT_GAME_CONFIG, storage: Map<string, string> | null = null) {
  const t = manualTimers();
  const store = storage
    ? { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) }
    : null;
  const s = new PracticeSession({ config, timers: t.timers, clock: t.clock, botDelayMs: 500, seed: () => 7, storage: store });
  return { s, t };
}

describe('practice session', () => {
  it('starts with the player as X, on the clock, with the banner text', async () => {
    const { s } = session();
    await s.start();
    const snap = s.snapshot();
    expect(s.banner).toBe('Practice — no blockchain');
    expect(snap.mode).toBe('practice');
    expect(snap.match?.you).toBe('X');
    expect(snap.match?.turn).toBe('X');
    expect(snap.match?.canPlace).toBe(true);
    expect(snap.match?.deadline).toBe(Math.floor(1_800_000_000_000 / 1000) + DEFAULT_GAME_CONFIG.turnSeconds);
    expect(snap.match?.board).toHaveLength(36);
  });

  it('places a piece, logs it in plain words, and the bot answers after its delay', async () => {
    const { s, t } = session();
    await s.start();
    await s.place(2, 2);
    expect(s.snapshot().match?.turn).toBe('O');
    expect(s.snapshot().match?.canPlace).toBe(false);
    expect(s.logEntries().at(-1)?.text).toBe('Practice move: You placed a ring at C3 (no blockchain)');
    t.advance(499);
    expect(s.snapshot().match?.moveCount).toBe(1);
    t.advance(1);
    const match = s.snapshot().match;
    expect(match?.moveCount).toBe(2);
    expect(match?.turn).toBe('X');
    expect(s.logEntries().at(-1)?.text).toMatch(/^Practice move: Bot placed a diamond at [A-F][1-6] \(no blockchain\)$/);
  });

  it('refuses a taken square and a move out of turn without changing the board', async () => {
    const { s, t } = session();
    await s.start();
    await s.place(0, 0);
    await s.place(1, 1); // the bot's turn
    expect(s.snapshot().notice).toMatch(/bot's turn/);
    expect(s.snapshot().match?.moveCount).toBe(1);
    t.advance(500);
    await s.place(0, 0);
    expect(s.snapshot().notice).toBe('That square is already taken.');
    expect(s.snapshot().match?.moveCount).toBe(2);
  });

  it('finishes a game with a win line and counts it in the tally', async () => {
    const storage = new Map<string, string>();
    const { s, t } = session(DEFAULT_GAME_CONFIG, storage);
    await s.start();
    // Play the bot's own strategy against it from X's side until the game ends.
    for (let guard = 0; guard < 40 && s.snapshot().match?.phase === 'active'; guard += 1) {
      const m = s.snapshot().match!;
      if (m.turn === 'X') {
        const empty = m.board.findIndex((v) => v === 0);
        await s.place(empty % m.boardW, Math.floor(empty / m.boardW));
      } else {
        t.advance(500);
      }
    }
    const final = s.snapshot().match!;
    expect(final.phase).toBe('over');
    expect(['XWon', 'OWon', 'Draw']).toContain(final.result);
    if (final.result !== 'Draw') expect(final.winLine?.length).toBeGreaterThanOrEqual(4);
    expect(final.actions).toEqual(['newGame']);
    const tally = JSON.parse(storage.get('turn-duel.practice.v1.record') ?? '{}') as Record<string, number>;
    expect((tally.wins ?? 0) + (tally.losses ?? 0) + (tally.draws ?? 0)).toBe(1);
  });

  it('gives the win to the bot when the player lets the turn timer run out', async () => {
    const { s, t } = session({ ...DEFAULT_GAME_CONFIG, turnSeconds: 15 });
    await s.start();
    t.advance(14_000);
    expect(s.snapshot().match?.phase).toBe('active');
    t.advance(2_000);
    const m = s.snapshot().match!;
    expect(m.phase).toBe('over');
    expect(m.result).toBe('OWon');
    expect(s.logEntries().at(-1)?.text).toBe('Your turn timer ran out, so the bot claimed the win.');
  });

  it('resigns, and a new game swaps who starts', async () => {
    const { s, t } = session();
    await s.start();
    await s.act('resign');
    expect(s.snapshot().match?.result).toBe('OWon');
    expect(s.logEntries().at(-1)?.text).toBe('You resigned. The bot wins this one.');
    await s.act('newGame');
    const m = s.snapshot().match!;
    expect(m.you).toBe('O');
    expect(m.turn).toBe('X');
    expect(m.canPlace).toBe(false);
    t.advance(500);
    expect(s.snapshot().match?.moveCount).toBe(1);
    expect(s.snapshot().match?.canPlace).toBe(true);
  });

  it('uses the piece names from game.config.json in the log', async () => {
    const config: GameConfig = {
      ...DEFAULT_GAME_CONFIG,
      pieces: { x: { name: 'cat', shape: 'triangle', color: '#ff8800' }, o: { name: 'dog', shape: 'square', color: '#00aaff' } },
    };
    const { s } = session(config);
    await s.start();
    await s.place(0, 0);
    expect(s.logEntries().at(-1)?.text).toBe('Practice move: You placed a cat at A1 (no blockchain)');
  });

  it('stops its timers when disposed', async () => {
    const { s, t } = session();
    await s.start();
    await s.place(0, 0);
    s.dispose();
    t.advance(10_000);
    expect(s.snapshot().match?.moveCount).toBe(1);
  });
});

# Anti-cheat

Read this before designing any score, save, leaderboard, reward or PvP mode that the program itself
doesn't decide.

## The rule underneath

If something can be sold, cashed out or traded, or decides who wins something of value, it must be
decided where the player's device can't fake it: the program, or a server that recomputes it.
Everything that's only feel (movement, animation, sound, cosmetic timers) stays on the device, fast.
That's `game-architect`'s value-boundary rule; this file is how it's enforced.

## What turn-duel already does (v0.1)

- **The program is the referee.** It checks every move and decides every win, draw and timeout. No
  instruction accepts "I won" from a player.
- **Practice stays practice.** The TypeScript game against the bot never writes a result to the chain.
- **Records are for show.** One person with two wallets can farm wins. `GAME.md` should say so, and
  nothing of value is attached to them.
- **No secrets in the client.** Everything in the browser bundle is public: no keys, no keyed RPC URLs,
  and nothing private in a `VITE_` variable (Vite copies those into the bundle). `npm run scan -- --dist`
  checks the built bundle, and the rpc-key guard blocks keyed URLs in client source.

## Fenced in v0.1: these need a referee server

The patterns below need a small server that re-checks play, and the v0.1 template has none. A template
with one (an arcade-style game) is planned for v0.3, with these patterns as tested code; plans aren't
promises. Until then, when a game
needs one of them, say that it needs a referee the package doesn't ship yet, and offer the safe option:
play the game chain-off in practice mode, keep the score for show only, or move the rule into the
program so the chain decides it. Never improvise a referee that guards anything of value.

### 1. Seeded deterministic simulation with integer maths

The game's rules run as one pure function: seed plus inputs per tick gives the state. The same seed and
inputs give the same result on every device and on the server.

- A fixed timestep (a tick counter), never frame time.
- Integer or fixed-point maths for anything that decides an outcome. Floating-point helpers such as
  `Math.sin` aren't guaranteed to match across JavaScript engines; integers are.
- A small seeded random generator inside the simulation. `Math.random` never touches it.
- Engine physics for looks only: rendering reads the simulation's state and never feeds back into it.
- A determinism test: replay a recorded game in Node and in the browser and compare a fingerprint (a
  hash of the final state).

### 2. Replay verification of input logs, with protocol versions

The client sends its seed, its input log and its claimed score. The referee replays the log through the
same simulation and accepts the score only if it matches.

- The server picks the seed (and can commit its hash on-chain before the run), so players can't shop
  for a lucky one.
- Every log carries a protocol version. Change the rules, bump the version, and refuse logs with an
  unknown or retired version.
- **Lesson:** an arcade game that replays every run on its server before paying anything, and bumps a
  protocol version whenever its rules change.

### 3. Save clamps

When the device saves progress, the server accepts the save only if:

- progress only goes up: level, experience and unlocks never fall unless the game says so;
- each save has a maximum jump for the time since the last one;
- collections never shrink unexpectedly: a save can't quietly drop creatures from the roster.

**Lesson:** a creature-collector whose save endpoint trusted the client, until clamps went in.

### 4. Async ghost PvP before live PvP

Let players fight a recording of another player's run or team (a "ghost"), refereed by replaying it on
the server. It needs no real-time networking and is easy to verify. Live PvP needs lockstep play or a
rollup and much more anti-cheat; ship it later, if at all.

### 5. Checks at claim and withdrawal time

Don't police every frame of play. Check hard at the moments value leaves: when a reward is claimed or a
balance is withdrawn. Verify the replay, the clamps and the limits there, once, and make the claim
idempotent, so a retry can never pay twice.

### 6. Rate limits, bots and sybils

- Limits per wallet and per IP address on claims, sign-ups and match creation.
- Expect fake accounts: wallets are free, so one person can make thousands. Signals include many wallets
  funded from one source and identical play. Hamster Kombat said it banned about 2.3 million accounts
  as cheaters before its 26 September 2024 airdrop (per Decrypt, 24 Sep 2024).
- Any reward that can be claimed will be farmed. Size rewards for that, or don't offer them
  (`game-economy`, fenced in v0.1).

### 7. No secrets in client bundles

Already in force (above), and it matters even more with a server: server-picked seeds, referee keys,
RPC keys and answer keys stay on the server, never in the bundle.

## Servers that hold balances

Off-chain endpoints need the same care as programs. On 17 Dec 2023 an attacker abused a race condition
in Aurory's off-chain marketplace endpoint to inflate their balance and withdrew about 600,000 AURY (per
Decrypt and Cointelegraph, 17 Dec 2023). Every endpoint that changes a balance needs a lock or an
idempotency key, and reconciling against the chain. That code is planned with `game-economy`; until
then, balances that can be withdrawn are fenced.

## What to test when these ship

- Replays: a tampered input log, an inflated score and a stale protocol version are all refused.
- Clamps: a save that goes down, a save that jumps too far, a save that drops part of the roster.
- Claims: the same claim twice, two claims racing, a claim over the limit.
- Determinism: the same fingerprint in Node and in each browser engine the game supports.

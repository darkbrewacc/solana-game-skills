# Choosing the real-time answer

Read this when an idea sounds real-time and you must choose between turn-based play, an off-chain loop,
lockstep with replay verification and a rollup, or when you need the words to explain the choice.

## Why not put every move on Solana?

- Every move on the base layer is a transaction that pays a fee and waits to be confirmed. Slot times and
  finality changed during 2026 and are still changing: read them live (the package's
  `network-facts.md` (in the solana-game skill's references folder) says how) and measure them in your own game. Never promise players a number.
- Everything on the base layer is public, and a loop that writes many times a second floods it. ORE's
  traffic added to Solana's congestion in April 2024, and its developer paused mining about two weeks
  after launch (The Block, April 2024).
- So real-time play needs a rollup or an off-chain loop, while turn-based play fits the base layer well.

## The value boundary decides what must be trusted

If something can be sold, cashed out or traded, or decides who wins something of value, it must be
decided where the player's device can't fake it: on the chain, or on a server that re-computes it.
Movement, animation, sound and cosmetic timers stay on the device. Only the trusted part needs the
chain, so most "real-time" games only need their results trusted.

## The four answers

### 1. Turn-based on the base layer (A)
- **Fits:** board and tactics duels, and async games whose turns are seconds to hours apart.
- **How:** each move is a transaction; deadlines come from the on-chain clock.
- **v0.1:** the turn-duel template.

### 2. An off-chain loop (C)
- **Fits:** single-player action, platformers, runners, races against the clock, roguelites.
- **How:** the game runs on the device at full speed. Later, the chain keeps seeds, unlocks and scores
  that a referee has verified by replaying the run.
- **v0.1:** the real game in practice mode, in Phaser, with the chain parts fenced until the arcade
  template (planned for v0.3).

### 3. Lockstep with replay verification (C)
- **Fits:** real-time 1v1 duels: fighting, head-to-head racing, bat-and-ball games.
- **How:** both devices run the same deterministic simulation (seeded random numbers, a fixed timestep,
  whole-number maths, no engine physics for gameplay) and exchange only their inputs. A small referee
  server replays the input log and confirms the result before anything that matters is recorded. No
  rollup is needed. One of the projects behind this package ran real-time 1v1 duels this way and
  verified paid rewards by replaying its simulation on a server.
- **v0.1:** the deterministic simulation in practice mode against a bot. The relay, the referee and
  on-chain results come with anti-cheat and the arcade template (planned for v0.3).

### 4. A rollup (B)
- **Fits:** many players in one shared world that changes many times a second, where that shared state
  must be trusted.
- **How:** MagicBlock Ephemeral Rollups (SKILL.md §3 to §7).
- **v0.1:** guidance only. The realtime template is planned for v0.5 and stays gated.

## Quick routing

| The idea | The answer | Build today |
|---|---|---|
| A platformer or runner with a high-score table | Off-chain loop | The game in practice mode |
| A fighting game against a friend | Lockstep with replay verification | The game in practice mode, against a bot |
| An arena where eight players race for beacons | Rollup | The arena in practice mode, with bots |
| "Real-time" card battles | Usually turn-based with a short turn timer; hidden hands need the open-information check in the `solana-game` skill's genres reference | turn-duel, or the game in practice mode |
| A huge shared world | Scope it down first, with game-architect | A small practice-mode slice |

## What to say

- **Action idea:** "I'll build the real game in practice mode now. On-chain scores need a referee that
  comes with a later template, so this version runs without the blockchain for now."
- **Arena idea:** "Live multiplayer on the chain needs a rollup, and this package doesn't have a tested
  template for that yet. I'll build the arena in practice mode with bots, and the chain part can follow
  when that template ships."
- **Real-time duel:** "Fair real-time duels need a referee that replays both players' moves, and that
  arrives with a later module. For now I'll build it against a bot in practice mode."
- **MagicBlock asked for by name:** "MagicBlock's rollups are the right tool for a shared real-time
  world. This package has guidance for them but no tested template yet, so anything we try stays on
  devnet with the exact pinned versions."

## Seen in the wild (dated)

- Turnfolk, a free turn-based 4X browser game released on 2026-10-12, says its signed-in players'
  matches run on Solana through MagicBlock's Ephemeral Rollups (turnfolk.com/about, read 2026-11-29).
  Rollups can smooth turn-based play too, not only real-time play.
- Supersize, first place in the Gaming track of Colosseum's Radar hackathon (winners announced in
  November 2024), was built with BOLT ECS on ephemeral rollups (its public GitHub repository).
  MagicBlock deprecated BOLT on 2026-05-28. Vendor stacks move: pin everything.

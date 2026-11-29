# Genres → architecture → what v0.1 builds

Read this when an idea isn't a plain turn-based grid or board duel, before you announce the plan.
People often name a famous game to describe a genre: map it to the archetype below, then make an
original take with new names and art.

## The value-boundary rule

If something can be sold, cashed out or traded, or decides who wins something of value, it must be
decided where the player's device can't fake it: on the chain, or on a server that re-computes it.
Everything that is only feel and fun (movement, animation, sound, cosmetic timers) stays off the chain
and fast. game-architect owns the details and writes `AUTHORITY.md`.

## Three architectures

- **A. Fully on chain:** every move is a Solana transaction. Fits turn-based, async, idle and territory
  games. Each move pays a small fee and takes a moment to confirm; the timings change, so read them live
  (`network-facts.md`, next to this file, lists how) and never promise players a number.
- **B. Real-time rollup:** moves run on a fast rollup and the results settle on Solana. Fits arenas and
  games where many players share one world. Players trust the rollup operator during a match. See the
  `realtime` skill.
- **C. Hybrid:** play runs on the device (or a server); the chain keeps results, scores or items. Fits
  anything fast or content-heavy, which is most first games.

v0.1 ships one template, turn-duel (A). Every other idea is either adapted from turn-duel or built in
practice mode with its chain parts fenced (`fences.md`).

## Read a new idea in five checks

1. **Named game?** Original take with new names and art (house rule 9).
2. **Money?** Build the free-play version and add the fence.
3. **Secrets?** Everything on the chain is public: build an open-information variant, or keep the secret
   part off the chain.
4. **How often does shared state change?** Seconds or more apart: A. Many times a second: B or C.
5. **Does the moment-to-moment play decide something of value?** Then it belongs on the chain or with a
   re-computing server, never only on the device.

## The table

Planned versions are plans, not promises.

| Idea (archetype) | Fits | What v0.1 builds today | Later (planned) |
|---|---|---|---|
| Turn-based grid or board duel (lines, captures, small-board territory) | A | turn-duel: reskin, settings, then new rules | — |
| Both players choose at once (rock-paper-scissors style, sealed bids) | A with commit-reveal | turn-duel; game-programs adapts its commit-reveal (used today for the coin-flip start) as a your-rules change | — |
| Async word or board game with an open board | A | turn-duel with the longest turn timer (one hour); longer turns are a rules change | Hidden tile racks: see hidden hands |
| Card battler with hidden hands or deck draws | Hidden information (A alone is a poor fit) | An open-information variant on turn-duel (face-up cards, or a draft from a public pool), or the hidden version chain-off against a bot | A server-dealer template (not scheduled) |
| Bluffing, hidden roles, poker-like play without betting | Hidden information | Chain-off against bots | Not scheduled |
| Fog-of-war strategy | Hidden information | A fully visible variant on chain, or the fog kept chain-off against a bot | Not scheduled; zero-knowledge and TEE rollups are out of scope |
| Platformer, runner, shooter, racer, action roguelite | C | The real game, chain-off, in Phaser | Arcade template and anti-cheat (v0.3): a referee replays each run and scores go on chain |
| Real-time 1v1 duel (fighting, head-to-head racing) | C: lockstep with replay verification | A deterministic chain-off build against a bot | Anti-cheat and the arcade template (v0.3) |
| Arena where many players share one world | B (or C) | Chain-off with bots; the `realtime` skill for the rollup decision | Realtime template (v0.5, gated) |
| Single-player deckbuilder or roguelike | C | Chain-off build | Arcade template (v0.3) for seeds and verified scores |
| Idle or incremental builder | A: one transaction per claim, never one per tick | Chain-off build; flag the economy trap to game-economy | Idle template (v0.4) |
| Daily puzzle with a shared seed | C plus A | Chain-off build | Daily-seed template (v0.4) |
| Auto-battler (draft, lock a lineup, watch the fight) | A or B | Chain-off build with deterministic fights; locking lineups on chain uses commit-reveal, a your-rules project with game-architect | Not scheduled |
| Trivia or prediction, points only | A plus C | Chain-off build; commit-reveal answers later | Not scheduled; money pools stay fenced |
| Territory or strategy game with a big shared map | A (one account per map region) | Scope down to a two-player territory duel on turn-duel | Not scheduled; game-architect |
| Creature collector, or an RPG with items | C plus assets | Chain-off build: free timed hatches, no NFTs | Creature template (v0.5 or later), after assets, economy and anti-cheat |
| Base builder with async raids | C | Chain-off build | A referee settles results (v0.3) |
| Casino, betting, lottery, raffle, real-money racing | Gambling | A free-play points version | Refused for real money |
| Anything 3D | — | A 2D take of the same mechanic in Phaser | 3D shell (v0.6) |

## What to say

- **Chain-off build:** "I'll build the real game in practice mode now. On-chain scores need a referee
  that comes with a later template, so this version runs without the blockchain for now."
- **Open-information variant:** "Everything on a blockchain is public, so the cards are face up: you'll
  see each other's hands and win on tactics."
- **Hidden version, chain-off:** "Hiding cards is the whole point, and nothing on a blockchain is hidden,
  so this version plays against a bot without the blockchain."
- **Money fenced:** "I'll make it free to play. Prizes with real value bring gambling rules, so that part
  waits for the economy module."
- **3D idea:** "This version builds in 2D, so it's a top-down take on your idea; a 3D shell is planned
  later."

Never present a turn-duel reskin as the game someone asked for when their core mechanic is different.
If you offer turn-duel as an extra, label it plainly: "a turn-based side game on the chain".

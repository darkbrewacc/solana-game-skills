# Architectures A, B and C

Read this when choosing an architecture, when an idea mixes genres, when two architectures both seem
to fit, or when the user asks why the game isn't fully on-chain.

Facts are dated 2026-11-29. The genre rules are design judgements from the package research
(2026-11-29), not measurements. Never quote a speed or a cost from this file: read it live (see
`network-facts.md` (in the solana-game skill's references folder) in the package repo and `npm run cost`).

Words used here, in game terms: the **program** is the rulebook on the chain, an **account** is a save
slot, a **transaction** is a saved move, and a **wallet** is the player key.

## The three architectures

### A. Fully on-chain

- **What it is:** the rulebook runs on Solana. Every move is a saved move that the program checks
  before it changes any save slot.
- **Players trust:** the program's code, and whoever holds its upgrade authority, because that key can
  replace the rulebook. AUTHORITY.md says who that is.
- **Good for:** turn-based duels, async board games, idle games, slow strategy.
- **Costs players:** a small fee per move and a refundable deposit for each save slot (read live).
- **Stays off-chain:** art, animation, sound, the bot's thinking, and the practice-mode copy of the
  rules.
- **Watch out for:**
  - Everything is public (see the hidden-information check in `SKILL.md`).
  - Each move needs the player's approval in v0.1. Local and devnet test wallets sign by themselves.
    "Approve once" session keys stay fenced: as of 2026-11-29 the package research found no session-key
    client built on kit, the client library this package pins (`stack.json`).
  - Too many transactions: one per claim or per turn, never one per tick or per frame.
  - Hot accounts: if every player writes the same save slot, their moves queue up behind each other.
    Split shared state into one account per region, match or player.
- **In v0.1:** the `turn-duel` template is architecture A.
- **Seen in the wild:** SAGE: Starbased, Star Atlas's live strategy game, runs its game logic and state
  in on-chain Solana programs (as of November 2026; see `lessons.md`).

### B. Real-time rollup

- **What it is:** the game's save slots are handed over (delegated) to a fast rollup for a session.
  Moves there are quick, and with a session key the player approves once instead of every move. When
  the session ends, the final state is written back (committed) to Solana.
- **Players trust:** the rollup operator, for the length of each session. AUTHORITY.md names them.
- **Good for:** many players sharing state that changes many times a second: arena brawlers and .io
  games. Some turn-based games run their matches on a rollup too (Turnfolk, below).
- **Costs:** per-session and per-commit fees; the dated figures are in `stack.json` under
  `profiles.magicblock`.
- **Watch out for:**
  - Vendor versions move fast, and the devnet and mainnet rollups ran different validator lines on
    2026-11-29. Pin exactly what `stack.json` says.
  - Session keys are fenced until a kit path is proven (see A).
  - Results only count once they are committed back to Solana: design what happens if a session
    breaks halfway.
- **In v0.1:** guidance only, no template. Build the game chain-off first, then ask the `realtime`
  skill, which defers to MagicBlock's dev skill for its APIs.
- **Seen in the wild:** Supersize, a real-money real-time arena game on MagicBlock ephemeral rollups
  (first place, Gaming track, Colosseum's Radar hackathon, November 2024), and Turnfolk, a free
  turn-based strategy game released on 12 Oct 2026 whose signed-in players' matches run through
  MagicBlock Ephemeral Rollups (see `lessons.md`).

### C. Hybrid

- **What it is:** the game runs on the player's device, plus a server where something must be
  re-computed or kept secret. The chain holds only what has value: seeds, commitments, scores,
  unlocks, items, ladders and receipts.
- **Players trust:** the server admin, for everything the server decides or stores, and the program
  for what is on chain.
- **Good for:** action games, single-player runs, content-heavy games, and most first games once they
  hold anything of value.
- **Costs:** transactions only when something of value changes, plus hosting, plus any fees you pay on
  players' behalf (cap them: see `lessons.md`).
- **Watch out for:**
  - The server is now the referee. It re-computes results from inputs and a seed, and never trusts
    the client's "I won".
  - A server that holds items or balances is an attack surface: lock and de-duplicate every update,
    and reconcile it against the chain.
  - The server admin can change anything the server holds. Say so in AUTHORITY.md.
  - If you stop running the server, what do players keep? Plan the exit before launch.
  - Keep the referee small and separate from the game client.
- **In v0.1:** no template yet (a hybrid template is planned). Build the game chain-off in practice
  mode and fence the chain parts until it ships.
- **Seen in the wild:** Aurory's SyncSpace, a hybrid on-chain and off-chain inventory, and Gable
  Guardians, which issues gear as compressed NFTs and decides forging with verifiable randomness (see
  `lessons.md`).

## Decision questions, in order

Ask these in order and stop at the first one that settles it.

1. **Is it fun with the chain off?** If not, fix the game first. No architecture fixes a dull game.
2. **What has value?** List anything that can be sold, cashed out or traded, or that decides a prize.
   Only these need the chain or a server that re-computes them. If nothing has value yet, the chain
   is there to learn and to make results public and permanent; that is fine for a first game.
3. **How often does shared state change?** Seconds or more apart: A works. Many times a second: B,
   or C.
4. **Do many players write the same state quickly?** Yes: B, or C with a server. Under A, split the
   state across accounts.
5. **Is anything hidden from other players?** Run the hidden-information check. Plain A can't hide
   anything.
6. **Is the computation big?** Long battle simulations, physics or path-finding: run them off-chain
   (C) and settle only the result.
7. **Who finishes a match if you vanish?** Put the exits on chain: timeouts anyone can claim,
   accounts anyone can close once a match is over.
8. **Which stores?** If a target store forbids wallets or NFTs, keep those parts separable so a
   chain-off build exists (see `store-rules.md`).

## Genre rules, with reasons

| Genre (archetype) | Architecture | Why | v0.1 path |
|---|---|---|---|
| Turn-based duel, open board | A | few moves a minute, tiny state, one transaction per move | `turn-duel` |
| Async word or board game | A | turns hours apart; hidden tile racks need commit-reveal draws | `turn-duel` for open boards; hidden racks wait |
| Idle and incremental | A | earnings computed from timestamps: one transaction per claim | chain-off first, then an A program with `game-programs` |
| Strategy and territory | A, with B or C for battles | slow decisions suit the chain; one account per region avoids queues | scope down to a two-player territory duel on `turn-duel`, or chain-off first |
| Simultaneous secret choices (rock-paper-scissors, sealed bids, auto-battler lineups) | A with commit-reveal | hash now, reveal later; not revealing counts as a loss | `turn-duel`, with `game-programs` adapting its commit-reveal |
| Hidden-hand card battler, bluffing, hidden roles, fog of war | C with a server dealer | public state leaks hands; private rollups in secure hardware and zero-knowledge proofs are out of scope here | an open-information variant, or the hidden version chain-off against a bot |
| Trivia and prediction | A with commit-reveal | answers locked by hash, revealed together | chain-off first; commit-reveal answers later; points only, since paid pools can count as gambling in many places |
| Daily puzzle | C plus A | shared seed, solved on the device, salted answer committed, revealed next day | chain-off first |
| Single-player roguelike or deckbuilder | C | no other player to agree with; the chain keeps seeds and verified scores | chain-off first |
| Action (platformer, runner, shooter, racer, rhythm, physics) | C | frame-by-frame play belongs on the device | chain-off first |
| Real-time 1v1 duel (fighting, head-to-head racing) | C: lockstep play with replay verification by a referee | two devices step through the same inputs; the referee re-runs them before anything counts | chain-off first, deterministic, against a bot |
| Real-time arena or .io game | B, or C with a server | shared state changes constantly; per-move fees and public state rule out A | chain-off first |
| Auto-battler | A for drafting, B or C for fights | few decisions, made with commit-reveal; fights may need more compute | chain-off first, then the A parts with `game-programs` |
| Creature collector, or an RPG with items | C plus on-chain assets | the server referees battles and clamps saves; items are assets once that module ships | chain-off first: free timed hatches, no NFTs |
| Base-builder with async raids | C | battle simulations are too big for one transaction; settle results on chain | chain-off first |
| Casino, betting, lottery, raffle, real-money racing | not a game architecture question: gambling | money brings gambling law | a free-play points version; refused for real money |

"Chain-off first" means: make the real game in practice mode (no program), say in one line that its
on-chain parts come later (with a later template, or once the rules are fun and stable), and fence
only those parts. Never offer a grid duel as a stand-in for an action game.

## Mixing architectures

Many games mix two. Each piece gets its own row in AUTHORITY.md with its own place.

- **C plus A:** the device plays; the chain keeps seeds, commitments and scores (a daily puzzle, a
  verified roguelike run).
- **A plus B:** the lobby and the ladder live on Solana; each match runs on a rollup and settles back
  (a real-time arena).
- **A plus C:** strategy moves on chain; battles simulated off-chain by a referee and settled on chain
  (a territory game).

## Things that stay true in every architecture

- The value-boundary rule decides what goes where, piece by piece.
- Deadlines come from the on-chain clock's unix time, never from slot counts (see `SKILL.md`).
- Randomness for anything of value comes from commit-reveal or a VRF, never from chain data.
- Never write personal data or player-typed text on chain.
- No bridges and no chain of your own (see `lessons.md`).
- The chain-off mode stays in the finished game for players without a wallet.

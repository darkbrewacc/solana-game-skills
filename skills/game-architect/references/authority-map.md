# The authority map (AUTHORITY.md)

Read this before writing or editing a game's `AUTHORITY.md`.

`AUTHORITY.md` sits at the game root. It answers three questions a player should be able to ask about
any game: what lives where, who decides it, and who can change it outside the normal rules. The
`ship` skill uses it for the launch-readiness checklist and, later, the players' risk page;
`scripts/check-authority.mjs` checks its format.

## The format

1. A title: `# Authority map: <game name>`.
2. Three header lines near the top, each on its own line:
   - `Game: <name>` (recommended)
   - `Architecture: A`, `B` or `C`, optionally followed by words, such as `C (hybrid)` (required)
   - `Reviewed: YYYY-MM-DD` (recommended; the date someone last checked the whole map)
3. A **powers** table: columns `Power | Held by | Notes`. These four rows are required, even when the
   answer is "Nobody": **Upgrade authority** (can replace the rulebook), **Pause switch**, **Server
   admin** and **Rollup operator**. Add a row for every other power the game has, such as a config
   authority, a collection update authority, a treasury, a hot wallet or a fee payer. "Held by" says
   exactly who or which key, per network when that differs. Leave a marked slot such as "address to
   confirm" rather than inventing one.
4. A **things** table with these seven columns, in this order:

   `Thing | Lives in | Decided by | Held by | Can override | If the operator disappears | Enforced by`

| Column | What to write | Example |
|---|---|---|
| Thing | one piece of state or one decision, in player words | Moves and the board |
| Lives in | `chain`, `rollup`, `server`, `device` or `fenced`, then a colon and exactly where | `chain: Match account` |
| Decided by | who or what computes it and changes it | the program's `play` |
| Held by | whose save slot, wallet or database actually holds it (custody) | the player's wallet |
| Can override | powers from the powers table, comma-separated; `nobody`; or `the player` for device rows | upgrade authority, pause switch |
| If the operator disappears | what players keep, lose or can still do if you stop running the game | anyone can claim a timeout |
| Enforced by | the test that fails if the rule breaks; for device rows, "nothing (cosmetic only)" is fine | security test: playing out of turn |

- `fenced` rows record an idea that was fenced, so nobody builds it by accident:
  `fenced: SOL prizes wait for the economy module`. The other cells may be `-`.
- In "Can override", name only powers and put any explanation in parentheses, for example
  `rollup operator (can stall or reorder moves)`.
- Other skills sometimes list rows in a shorter shape (What, Who decides, Who holds it, Who can
  override it, Test). Map What to Thing, Who decides to Decided by, Who holds it to Held by, Who can
  override it to Can override, and Test to Enforced by, then fill in Lives in and If the operator
  disappears yourself.
- Write a `|` inside a cell as `\|`.
- Extra sections (notes, history) are welcome below the tables.

## How to fill one row

1. What is it, in a player's words?
2. Can it be sold, cashed out or traded, or does it decide a prize? Then it lives on the chain or on
   a server that re-computes it (the value-boundary rule).
3. Who computes it? Where is it actually stored, and whose is it?
4. Who could change it outside the normal rules? Look at every power in the powers table. On chain,
   the upgrade authority can always change everything unless the program is made immutable.
5. If you stopped running the game tomorrow, what would players keep, and what could they still do?
6. Which test fails if this rule breaks? If there is none, write it before you build the feature.

## What the checker enforces

Run it from the game-architect skill folder:

```sh
node scripts/check-authority.mjs <game folder>/AUTHORITY.md
```

With no path it walks up from the current folder to the game root (the folder holding
`.solana-game/`). `--json` prints machine-readable output. Exit code 0 means no problems (warnings
may remain), 1 means problems, 2 means the file is missing or the command was wrong.

**Problems** (fix every one):
- no `Architecture:` line starting with A, B or C;
- no powers table, a missing required power, or a power with an empty "Held by";
- no things table, a missing column, or no rows;
- a row with too few cells, or more cells than the header (usually an unescaped `|`);
- an empty cell outside a `fenced` row (`-`, `?`, `TODO` and `TBD` count as empty);
- "Lives in" that doesn't start with chain, rollup, server, device or fenced;
- "Can override" naming something that is not in the powers table (or `nobody`, or `the player`);
- a chain, rollup or server row whose "Enforced by" is empty or says none;
- a server row while the server admin is "Nobody", or a rollup row while the rollup operator is
  "Nobody".

**Warnings** (read each one and decide):
- a device row whose thing sounds valuable (reward, prize, coin, token, NFT, item, score, rank,
  win and similar words): the device can fake anything;
- a chain or rollup row whose thing sounds hidden (hand, secret, hidden, private, fog, sealed) with
  no commitment, hash or reveal mentioned: all on-chain state is public;
- a chain row that "nobody" can override while the program has an upgrade authority;
- a server or rollup row that "nobody" can override (the server admin or rollup operator always can);
- architecture A with server or rollup rows, or architecture B with no rollup rows;
- a missing or malformed `Reviewed:` date, or more than one powers or things table.

## Telling players

Summarize the map in three lines when you finish a change, and later on the players' risk page:
what is on chain, who can change the rules, and what players can lose. On the local chain and devnet,
players can lose only test money. On mainnet they always pay fees and deposits, so never write
"nothing".

## Example 1: turn-duel (architecture A, the v0.1 template)

This matches the template's specification (`SPEC.md`). After a reskin, rename the things but keep the
facts.

```markdown
# Authority map: Turn Duel

Game: Turn Duel (the v0.1 starter, before any reskin)
Architecture: A (fully on-chain, no server)
Reviewed: 2026-11-29

## Who can change the rules

| Power | Held by | Notes |
|---|---|---|
| Upgrade authority | Local chain: you (rebuild and restart the local chain). Devnet: the devnet key that deployed it, in `.keys/devnet/`. Mainnet: not deployed in v0.1. | Can replace the whole rulebook, so it can change everything below. Mainnet plan: a multisig you control. |
| Config authority | The key that ran `init_config`: the game-master key `npm run chain` creates on the local chain; a devnet key in `.keys/devnet/` on devnet. | Changes board size, win length and timers for new matches only. |
| Pause switch | The config authority, through `set_paused`. | Stops new matches. Running matches carry on. |
| Server admin | Nobody: there is no server. | |
| Rollup operator | Nobody: there is no rollup. | |

## What lives where

| Thing | Lives in | Decided by | Held by | Can override | If the operator disappears | Enforced by |
|---|---|---|---|---|---|---|
| Moves and the board | chain: `Match` account | the program's `play`: your turn, on the board, empty square, before the deadline | the program | upgrade authority | Matches can still finish: `claim_timeout` and `resign` need no operator | security tests: playing out of turn, a third party playing, playing after the deadline |
| Who won | chain: `Match` status | the program's line check in `rules.rs` | the program | upgrade authority | Results stay readable on chain | rules parity vectors; LiteSVM match flows |
| Turn deadline | chain: `Match.deadline`, unix time from the on-chain clock | the program: now plus the turn seconds | the program | upgrade authority | Anyone can claim a timeout once it passes | security tests: claiming a timeout early, playing after the deadline |
| Coin-flip start (optional) | chain: both commitments, then both revealed secrets | both players' secrets combined | the program | upgrade authority | If only one player reveals, they can claim the win after the deadline | security tests: reveal with the wrong secret, reusing a reveal, replaying another match's reveal |
| Win, loss and draw record | chain: `PlayerStats` account | the program, when a match ends | the program; the player's deposit for this slot stays locked, since nothing closes it | upgrade authority | Stays readable on chain. Alt wallets can farm it, so it carries no value | security tests: the same `PlayerStats` for both players, someone else's `PlayerStats` |
| Match settings | chain: `GameConfig`, copied into each `Match` | config authority, through `update_config` | the program | config authority, upgrade authority | Running matches keep the settings they started with | security tests: `update_config` by a non-authority, settings out of range |
| New matches allowed | chain: `GameConfig.paused` | config authority, through `set_paused` | the program | pause switch, upgrade authority | If left paused, no new matches start; running ones still finish | security test: `set_paused` by a non-authority |
| Match deposit (rent) | chain: the lamports in the `Match` account | the program's `cancel_match` and `close_match` | the program, then back to player X | upgrade authority | Anyone can close a finished match and return the deposit to player X | security tests: closing an active match, closing twice and reviving a closed match |
| Player key | device: a test wallet in the browser (local chain, devnet) or the player's own wallet | the player | the player | the player | Unaffected | kernel tests: test wallets refuse mainnet |
| Art, sound, animation and the bot's moves | device: the browser | the client | the player's device | the player | Keeps working | nothing (cosmetic only) |
| Practice games | device: the browser, no chain | the TypeScript rules and the bot | the player's device | the player | Always playable | rules parity vectors keep the practice rules equal to the program |
```

## Example 2: a creature-collector (architecture C, worked example)

A generic creature-collector, modeled on how our own creature-collector split its authority: play on
the device, a small referee server, creatures and receipts on chain. It shows how value rows look. **In v0.1, the "Hatched creatures (tradeable)" and "Reward claims" rows are fenced** (house
rule 7): a v0.1 version keeps every creature soulbound, swaps rewards for season ranks and badges,
and records the fenced ideas in `GAME.md`. Paid hatches of tradeable creatures count as a paid loot
box and stay refused for mainnet.

```markdown
# Authority map: Creature-collector

Game: Creature-collector (worked example, not a shipped template)
Architecture: C (hybrid: play on the device, a referee server, creatures and receipts on chain)
Reviewed: 2026-11-29

## Who can change the rules

| Power | Held by | Notes |
|---|---|---|
| Upgrade authority | A multisig the owner controls (address to confirm) | Can replace the game's own program: the season ladder and claim receipts. |
| Pause switch | The server admin, through a flag in the season config | Stops new claims and hatches; play carries on. |
| Server admin | The owner, through the hosting account. The human creates every server key. | Can change anything the server stores or decides. |
| Rollup operator | Nobody: there is no rollup. | |
| Collection update authority | The server's minting key | Mints creatures and can change their details (metadata). |
| Asset program maintainer | The vendor of the asset program, not us | Maintains the program that holds the creatures; we can't change it. |
| Treasury | A multisig the owner controls (address to confirm) | Funds the reward pool and refills the hot wallet. |
| Hot wallet | The server's payout key, holding a small, capped float | Pays claims. Refilled from the treasury. |

## What lives where

| Thing | Lives in | Decided by | Held by | Can override | If the operator disappears | Enforced by |
|---|---|---|---|---|---|---|
| Starter creatures | chain: assets frozen for good (soulbound) | the server mints one set per new player | the player's wallet; they can't be sold or moved | collection update authority, asset program maintainer | Players keep them | test: moving a starter creature fails |
| Hatched creatures (tradeable) | chain: assets in a verified collection | the server mints after a hatch it verified | the player's wallet | collection update authority, asset program maintainer | Players keep them and can still trade them | test: perks follow the asset after an outside transfer (ownership read from chain) |
| Hatch result | server: a seed committed on chain before the hatch window, revealed after it | the server's roll from the committed seed | the server, until the creature is minted | server admin | Open hatches can't complete; the committed seeds stay public for checking | test: the result matches the committed seed, and a changed seed is refused |
| Level and battle rank | server: save record that the client sends | the client, clamped by the server: only goes up, a maximum jump per save, the roster never shrinks | the server's database | server admin | Lost unless exported: publish a final snapshot | test: a save that jumps too far or shrinks the roster is refused |
| Battle result | server: the referee | the referee re-runs the fight from both teams and the seed | the server, then the season ladder | server admin | No new results; the ladder on chain stays readable | test: a tampered input log or an inflated result is rejected |
| Season ladder | chain: `Season` account | the game's program, written only by the referee key | the program | upgrade authority, server admin | Final standings stay readable on chain | test: a signer other than the referee can't write the ladder |
| Reward claims | server: claim endpoint, paid from the hot wallet | the server, from a pool funded in advance, capped per claim, per player per day and per season | the treasury, then the hot wallet's small float | server admin, pause switch, treasury | Unclaimed rewards can't be paid out: publish the pool balance and an end date | tests: the same claim id twice pays once, the daily cap holds, every transfer has a receipt |
| Claim receipts | chain: one `ClaimReceipt` account per claim id | the game's program: a receipt can be created only once | the program | upgrade authority | Receipts stay as a public record | test: creating the same receipt twice fails |
| Stamina and food timers | device: the browser | the client | the player's device | the player | Keep working offline | nothing (cosmetic only; move them to the server the day they gate value) |
| Art, sound and battle effects | device: the browser | the client | the player's device | the player | Keep working | nothing (cosmetic only) |
| Player key | device: the player's own wallet app | the player | the player | the player | Unaffected | kernel test: the wallet signs first |
```

What this example teaches:
- Progress the client saves is clamped by the server (only up, a maximum jump, the roster never
  shrinks).
- Rewards come from a pool funded in advance with caps in code, are paid once per claim id, and every
  transfer is matched to a receipt on chain (`game-economy` has the details).
- Ownership is read from the chain, never from the server's own records.
- Each power is named, including the ones you don't control (the asset program's vendor).
- The exit column is honest: some things survive the operator, some don't.

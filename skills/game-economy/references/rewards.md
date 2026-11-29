# Rewards, currencies and payouts

Read this before designing any currency, reward, shop, drop table or payout.

In v0.1 nothing in this file that moves real value can be built: tokens, SOL prizes, paid entry, paid
random items and NFT perks are fenced (house rule 7). Use these rules to design ideas safely now;
they are also what the economy module will enforce when it ships. Lessons use the corrected wording
from the package's fact-check of 2026-11-29 and keep their dates and public sources, and
`docs/famous-games.md` in the package repo has the longer stories.

## Words

- **Faucet:** anything that adds currency or items (quest rewards, daily gifts, drops).
- **Sink:** anything that removes them (upgrades, repairs, cosmetics, crafting that uses up inputs).
- **Soft currency:** earned by playing, plentiful, never cashed out.
- **Hard currency:** bought with real money, or tradeable for it.
- **Pool:** a stock of rewards funded in advance. **Runway:** how long the pool lasts at the current
  payout rate.
- **Idempotent:** doing it twice has the same effect as doing it once. A payout must be idempotent.
- **Reconcile:** compare your records with the chain until every line matches.
- **Hot wallet:** a key on a server that can send funds by itself. **Multisig:** a wallet that needs
  several people's approval to move funds.
- **Sybil:** one person pretending to be many players with many wallets.
- **Flash-hold:** borrowing or buying an asset just long enough to claim a holder perk.

## 1. Start with a worksheet

Put this table in `GAME.md` before building anything that rewards players. Every currency and item
gets a row. The numbers below are an example, not advice.

| Currency or item | Faucets (how players get it) | Sinks (how it leaves) | Cap | Tradeable | Cash-out | Lives in |
|---|---|---|---|---|---|---|
| Stars (example) | win a match: 3; first win of the day: 5 | cosmetics: 20 to 200 | 50 per player per day | no | never | off-chain in v0.1 (an on-chain currency waits for the economy module) |
| Season trophy (example) | top 10 of a season | none: it is a badge | one per season | no | never | chain: an achievement in the player's save slot (a badge token later, with the assets module) |

Rules for the worksheet:
- Every faucet has at least one sink that players want, not only fees or taxes.
- Add up a typical player's daily faucets and sinks. Over a season, sinks should keep up with faucets.
- Soft currency never cashes out, and nothing earned by playing becomes tradeable "as a reward" later:
  that turns every farmer into a seller.
- Each row also goes into `AUTHORITY.md` (where it lives, who decides, who can override it).

## 2. Faucets and sinks

**Axie Infinity's SLP (fact-checked 2026-11-29).** SLP peaked near $0.40 in July 2021 (CoinGecko's all-time high
is $0.3997) and was about $0.01 by January 2022. It kept falling, to about $0.004 by May 2022.
Breeding was the only in-game activity that burned SLP, and Sky Mavis said about 4x more was minted
than burned.
Sources: Reason (1 Feb 2022), Decrypt (5 Feb 2022), PocketGamer.biz (16 May 2022), CoinGecko.
Shapes: more than one sink, sinks players want, and mint-versus-burn measured every day.

**STEPN's GST (fact-checked 2026-11-29).** GST on Solana peaked at about $8.51 on 28 Apr 2022 (CoinGecko;
CryptoSlate cites $9.36) and traded around $0.13-0.19 by late June 2022, a fall of about 98% in
roughly two months. STEPN is still operating in 2026, and its GMT move-to-earn rewards were halved on
1 Jan 2026.
Sources: CryptoSlate (24 Jun 2022), CoinGecko, Naavik (4 Jul 2022), FSL's updates page.
Shapes (our reading): a reward currency without hard caps and strong sinks can lose almost all its
value in weeks. Rewards are status, not yield.

Good sinks: cosmetics, upgrades with rising costs, repairs, crafting that uses up its inputs, entry to
free events with cosmetic prizes. Weak sinks: a flat tax, or a sink only the richest players use.

## 3. Soft versus hard currency

- Keep a one-way wall: soft currency never turns into hard currency or anything tradeable.
- In v0.1 only soft currency exists, and it stays off-chain. On-chain records that nobody spends, like
  `turn-duel`'s win/loss count in `PlayerStats`, are fine. An on-chain currency waits for the economy
  module, because it needs caps, sinks and anti-farming checks first.
- Hard currency is a store question as well as a design question: on iOS, in-game currency must be
  sold through In-App Purchase (`game-architect`'s `references/store-rules.md`).

## 4. Funded reward pools with caps in code

- Fund the pool before rewards start. Never mint rewards on demand to refill it.
- Put the caps in code, in the program or the server: per claim, per player per day, per season, and
  in total. A claim over a cap fails.
- Runway = pool ÷ expected daily payouts. Plan for bots multiplying the claims you expect.
- When the pool runs low, rewards shrink or stop on a schedule players were told about in advance.
- Show players the pool balance and the end date. This also fills AUTHORITY.md's "If the operator
  disappears" cell honestly.
- From our own projects: a creature-collector paid SOL rewards only from its server, seeded from the
  on-chain balance, through a claim endpoint with a cooldown and caps.

## 5. Payouts that can't pay twice

- Give every payout an id built from the game, the player, the reward and the period, for example
  `season-3/daily/2026-11-29/<player address>`.
- **In a program:** create a receipt account whose address comes from the claim id, in the same
  instruction as the transfer. Use plain `init`, never `init_if_needed`, so a second claim fails and
  nothing moves.
- **On a server:** store the id with a unique constraint and move it through pending, sent (with the
  transaction signature) and confirmed. Before sending or re-sending, look on chain for an existing
  transfer for that id (a memo, or the exact treasury-to-wallet amount in the window). Never re-send a
  "sent" payout without checking.
- **Reconcile every day:** each transfer on chain matches a receipt, and each receipt a transfer. Any
  mismatch pauses payouts until a human looks.
- Readers that scan chain history pass `maxSupportedTransactionVersion: 1`, so newer transaction
  versions aren't skipped (`stack.json`, `transactions.read`).
- From our own projects: double payouts were stopped with idempotency keys plus a chain scan asking
  "is there already an exact treasury-to-wallet transfer?"
- Aurory (fact-checked 2026-11-29): on 17 Dec 2023 a race condition in its off-chain marketplace buy endpoint
  let an attacker inflate their balance and withdraw about 600,000 AURY (about $830K) to Arbitrum
  (Decrypt and Cointelegraph, 17 Dec 2023). Lock and de-duplicate balance updates too, not only
  payouts.

## 6. The hot wallet

- A server that pays holds only a small float, sized for a short period of payouts.
- A multisig the human controls refills it. The treasury never sits on a server.
- Alert on any balance change you didn't expect.
- The human creates the server key and puts it in place with the game's `secret-set` script (a hidden
  prompt). Claude never sees it, and it never enters the repo or the chat.

## 7. Sybils and farming

**Hamster Kombat (fact-checked 2026-11-29).** Hamster Kombat said it banned about 2.3 million accounts as cheaters
before its 26 Sep 2024 HMSTR airdrop. About 131M players qualified. Decrypt reported accounts linked to
one Binance address and mass fake invites.
Source: Decrypt (24 Sep 2024). Shapes: every reward that can be claimed will be farmed.

- Check at the money door (claim and withdrawal), not during play.
- Signals: real play history, account age, rate limits per wallet and device, the same payout address
  reused across accounts, invite farming, a minimum amount of play before the first claim, and holds
  or human review above a threshold.
- Rate limits keyed on IP addresses or devices create records about people: keep only what you need,
  for a set time.
- Per-wallet caps alone don't stop sybils, because new wallets are free.
- `turn-duel`'s win/loss record can be farmed with alt wallets, so it must never carry value. Say so in
  `GAME.md`.

## 8. Random rewards

- Publish the exact odds before anyone rolls, and keep the odds table where the code reads it (a
  config account on chain is public, which helps).
- Randomness comes from a VRF or commit-reveal, never from slot hashes, blockhashes, the clock or
  `Math.random`.
- Split the request from the result: a random outcome is never created and revealed in the same
  transaction.

**Meebits (fact-checked 2026-11-29).** In early May 2021 an attacker used a contract that minted a Meebit and
reverted unless the pseudo-random token ID was one already known to be rare (the traits of every ID
were public in advance). After hundreds of failed tries he got Meebit #16647, a rare Visitor, which
sold for 200 ETH.
Sources: Cointelegraph (8 May 2021), OpenZeppelin forum (12 May 2021).

- Paid random items are fenced in v0.1. Google Play also bars taking anything of monetary value for a
  chance at an NFT of unknown value unless the app is approved for real-money gambling (fact-checked 2026-11-29).
- "Provably fair" needs a page where players can check each result themselves. Without one, don't say
  it.

## 9. Status, not yield

- Reward with ranks, titles, badges, cosmetics, season trophies and ladder places.
- No "earn per day" copy, no yearly percentage rates, no prices.

## 10. Every lesson becomes a check

| Lesson | Check to write when the module ships | Today (v0.1) |
|---|---|---|
| Double payouts | the same claim id twice pays once (in a program, the second `init` fails) | value-moving code is fenced; `check --full` runs the money check |
| Uncapped rewards | a claim over the daily or season cap fails | fenced |
| Records drift from the chain | reconciliation reports a transfer without a receipt | fenced |
| Farming | a claim from a wallet with no play history is held | `turn-duel`'s record carries no value |
| Predictable randomness | the result can't be chosen by retrying; the request and result are separate steps | `game-programs` commit-reveal rules |
| Hidden odds | the published odds table equals the one the code uses | paid random items are fenced |

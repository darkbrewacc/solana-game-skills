# Lessons that shape the architecture

Read this when explaining why a rule exists, or when the user pushes back on a fence.

Each lesson uses the corrected wording from the package's fact-check of 2026-11-29 and keeps its date
and public sources, so each can be checked from the source named. `docs/famous-games.md` in the package repo tells the same stories at more length. Statuses are
as of 2026-11-29 unless a date says otherwise; games change, so re-check before quoting one as
current. Lessons about rewards and currencies live in `game-economy`'s `references/rewards.md`.

## 1. Where play happens

**Slow strategy can live fully on-chain.** SAGE: Starbased, the live version of Star Atlas's strategy
game, runs its game logic and state in on-chain Solana programs.
Source: egamers, 10 Sep and 11 Nov 2026, fact-checked 2026-11-29. Shapes: strategy and territory games use
architecture A, with state split across many accounts.

**Don't flood the base layer.** ORE launched in early April 2024. On 16 April 2024, about two weeks
later, its developer paused all mining while ORE traffic was contributing to Solana congestion.
Source: The Block, 16 Apr 2024, fact-checked 2026-11-29. Shapes: one transaction per claim or turn, never per
tick or frame; frame-by-frame loops stay off the base layer.

**Real-time shared state can run on a rollup.** Supersize, a real-money "feeding frenzy" arena game
running on MagicBlock ephemeral rollups, won first place in the Gaming track of Colosseum's Radar
hackathon (winners announced 12-15 Nov 2024). Turnfolk, a free turn-based strategy game released on
12 Oct 2026, runs signed-in players' matches on Solana through MagicBlock Ephemeral Rollups.
Sources: the package fact-check of 2026-11-29 (Colosseum blog, 15 Nov 2024; turnfolk.com/about). Shapes:
architecture B for many fast moves. Real-money play, as in Supersize, still brings gambling law.

**Item outcomes from verifiable randomness.** Gable Guardians issues characters, weapons, skills and
dragon armor as Metaplex compressed NFTs, and uses MagicBlock VRF to decide weapon forging, armor
infusion and upgrade outcomes.
Source: Gable Guardians docs, refreshed 6 Oct 2026, fact-checked 2026-11-29. Shapes: randomness for anything
of value comes from a VRF or commit-reveal.

## 2. Who players trust

**A server that holds items or balances is an attack surface.** On 17 Dec 2023 an attacker abused a
race condition in Aurory's off-chain marketplace buy endpoint to inflate their balance in SyncSpace,
Aurory's hybrid on-chain and off-chain inventory, and withdrew about 600,000 AURY (about $830K) to
Arbitrum. Aurory later bought the tokens back.
Source: Decrypt and Cointelegraph, 17 Dec 2023, fact-checked 2026-11-29. Shapes: AUTHORITY.md's "Held by"
column names who holds what; a server that moves value locks and de-duplicates every update and
reconciles against the chain.

**All on-chain data is public, and predictable randomness gets gamed.** In early May 2021 an attacker
used a contract that minted a Meebit and reverted unless the pseudo-random token ID was one already
known to be rare (the traits of every ID were public in advance). After hundreds of failed tries he
got Meebit #16647, a rare Visitor, which sold for 200 ETH.
Source: Cointelegraph, 8 May 2021; OpenZeppelin forum, 12 May 2021, fact-checked 2026-11-29. Shapes: the
hidden-information check; never create and reveal a random result in the same transaction.

## 3. Running your own chain or bridge

**Bridges are honeypots.** On 23 March 2022 (discovered 29 March), attackers used five of Ronin's nine
bridge validator keys (four held by Sky Mavis, one by Axie DAO) to forge withdrawals. They took
173,600 ETH and 25.5M USDC, about $624M at the prices when the theft was disclosed.
Source: Halborn, 30 Mar 2022; The Block, 29 Mar 2022, fact-checked 2026-11-29.

**Your own chain has to pay for itself.** The original Pirate Nation shut down on 18 Sep 2025 and its
Apex and Boss chains on 25 Sep 2025; a small PvE mode stayed live elsewhere. Its studio, Proof of
Play, announced on 4 Aug 2026 that it was ceasing operations. Earlier, while on Polygon, the studio
paid $3,000-4,000 a day covering players' gas.
Source: Blockchain Gamer, 8 Sep 2025; Cointelegraph, 5 Aug 2026; Decrypt, 30 Mar 2023, fact-checked 2026-11-29.

**Your own chain can be switched off.** DeFi Kingdoms announced on 31 Jul / 1 Aug 2026 that DFK Chain,
its own Avalanche L1 (formerly a subnet, launched March 2022), would sunset on 28 Aug 2026. The game
would carry on on Avalanche's shared C-Chain, and players had to bridge JEWEL and non-DFK assets
themselves. The fact-check found no reporting after the deadline confirming that the sunset went
ahead on schedule.
Source: DeFi Kingdoms' X thread, 31 Jul 2026; PlayToEarn, 3 Aug 2026, fact-checked 2026-11-29.

**Your own chain runs late.** ATMTA announced z.ink in August 2025 with a December 2025 mainnet target,
later moved to March 2026; its testnet opened in late May 2026 and, as of November 2026, no mainnet
date had been set. Faraway announced FCHAIN in October 2024 for a 2025 launch; in November 2026 its
foundation's site still said it was launching soon.
Sources: the package fact-check of 2026-11-29 (Aephia, 18 Aug 2025; egamers, 10 Sep and 11 Nov 2026; Avalanche
blog, 16 Oct 2024).

Shapes, for all four: stay on Solana, write no bridge code, and keep your own chain, bridges and
cross-chain payments fenced.

## 4. Operators disappear

- Honeyland went offline on 1 Apr 2026 for a planned temporary shutdown and rework of about eight
  weeks, and no return had been announced since. Source: Honeyland's Medium post,
  31 Mar 2026, fact-checked 2026-11-29.
- Nyan Heroes announced its shutdown on 16 May 2025 because it could not raise the money to finish
  the game, after more than 1 million players across four Epic Games Store playtests. Source:
  Decrypt, 16 May 2025, fact-checked 2026-11-29.
- Genopets' last feature release was an early preview in January 2025; the team has since worked on
  an AI-agent marketplace. Source: App Store version history, fact-checked 2026-11-29.
- DeFi Land's and OnlyFarms' X accounts had not posted since 28 Mar 2026 (checked 29 Nov 2026).
  Source: the package fact-check of 2026-11-29.
- Decrypt's 2025 list of the biggest crypto game shutdowns names 20 titles. It is a selection, not a
  full count, and a few entries paused or moved rather than closed. Decrypt said most 2025 shutdowns
  pointed to a lack of funding. Source: Decrypt, updated 21 Dec 2025, and 24 Dec 2025, fact-checked 2026-11-29.

Shapes: the "If the operator disappears" column; anything a program holds for players needs an exit
that works without the operator (in `turn-duel`, anyone can call `claim_timeout` after a deadline and
`close_match` after a match ends); progress kept on a server needs an export plan.

## 5. Players and wallets

**Don't assume players follow you on-chain.** In May 2025 Decrypt reported just under 16.5M wallets on
the GUNZ testnet (Off The Grid) against about 21,000 players on mainnet. Mainnet had only just opened
to PC players and console players were still on testnet, so the gap partly reflects a staged move.
Mainnet daily active wallets later passed 70,000 (September 2025).
Source: Decrypt, 23 May 2025; Blockchain Gamer, fact-checked 2026-11-29. Shapes: keep chain-off play as a
production mode for players without wallets.

**Offer a way in without a wallet.** Star Atlas's Holosim is free and needs no wallet, although it does
run as an on-chain program on its studio's test network.
Source: Aephia newsletter, 23 Feb 2026, fact-checked 2026-11-29. Shapes: practice mode stays in the finished
game.

**Free starters that can't be sold.** Honeyland used Web3Auth for sign-up with Google and Apple
sign-in, and gave new players free starter bees that could not be bought, sold or traded.
Source: The Block, 27 Mar 2024, fact-checked 2026-11-29. Shapes: soulbound starters are the safe default
(`game-economy`).

## 6. Stores and real money

- Steam, Apple and Google Play: see `store-rules.md`.
- Studios ship chain-off store builds: Aurory's RPG, now Amiko Legends, has a Steam page with no
  blockchain or NFT mentions (checked 29 Nov 2026; the package fact-check of 2026-11-29).
- Photo Finish LIVE requires players to be 21 or older for its real-money play, uses KYC identity
  checks, withdrawal limits and cooldowns, and is blocked in many territories; its iOS app is rated
  18+ and marked "Contains Gambling". Source: photofinish.live player-protection page;
  App Store listing, fact-checked 2026-11-29.
- The UK Gambling Commission's prosecution of Sorare has not concluded: its trial is set for 7 Jun
  2027. Source: UK Gambling Commission notice, last updated 18 May 2026, fact-checked 2026-11-29.

Shapes: the money red lines and the "talk to a lawyer when" triggers.

## 7. Network facts changed during 2026

- Slot time halved in four steps between 21 Aug and 9 Oct 2026 (fact-check N1).
- Alpenglow went live on 21 Oct 2026. Its headline finality figure is a design target; an
  independent sample measured a much slower median (fact-check N2).
- Blockhash lifetime is counted in blocks, so its length in seconds changed when slots got faster
  (fact-check N5).
- The rent formula changed in March 2026 and its price was cut twice in September 2026, with more
  cuts planned (fact-check N6).

Shapes: deadlines use the on-chain clock's unix time and never slot counts; costs and expiry are read
live. Current values and sources: `network-facts.md` (in the solana-game skill's references folder) in the package repo.

## 8. From our own projects

Recorded in the package blueprint on 2026-11-29 and described generically.

1. A creature-collector paid SOL rewards only from its server, seeded from the on-chain balance, with
   cooldowns and caps, while progress was saved by the client and clamped by the server (only up, a
   maximum jump per save, the roster never shrinks). This is the value-boundary rule.
2. An audit of that game flagged trusting the client's "I won" before player-versus-player play, and
   an action game of ours replays its deterministic simulation on the server before paying rewards.
3. An iOS build hid its SOL shop to meet Apple's In-App Purchase rule.
4. A version of one game built on a famous creature franchise could never be sold; the original
   version could.
5. A wallet showed a red "could be malicious" banner on one of our game domains, and a wallet's
   transaction checker flagged transactions another signer signed before the wallet.
6. A game server grew into one enormous file. Keep the referee small and separate from the client.
7. Double payouts, a stale ownership ledger, flash-held NFTs and a token-program mismatch: see
   `game-economy`.

## Which lessons are checks today

| Lesson | Check |
|---|---|
| Who can change what is written down and tested | `scripts/check-authority.mjs` (this skill) |
| Store rules go stale | `scripts/check-store-rules.mjs` exits with code 1 after an entry's re-check date |
| Never trust "I won"; deadlines from unix time; timeouts and closing work without the operator | `turn-duel` security tests (`programs/turn_duel/tests/security.rs`) |
| Test wallets never touch mainnet | `turn-duel` kernel tests |
| No value moves while `GAME.md` says `money: none` | the money check in `check --full` |
| Bridges, own chains, rollup trust, store builds, exits for value held by servers | skill rules only until their modules ship |

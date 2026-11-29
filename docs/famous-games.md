# What famous games teach

Lessons from well-known Solana and other web3 games: the ones that lasted and the ones that didn't.
Every fact here comes from the fact-checks made on 2026-11-29, keeps its date and names or links its
sources. A source marked "(link to confirm)" was named in the fact-check without a link; add the link
when you find the exact page. Statuses change quickly, so re-check before you repeat one.

Game and company names belong to their owners and appear here only to report public facts. This
project is not connected to any of them. Nothing on this page is legal or investment advice.

Each lesson ends with what this package does about it.

1. [Fun first](#1-fun-first)
2. [Uncapped earn tokens collapse](#2-uncapped-earn-tokens-collapse)
3. [Every claimable reward gets farmed](#3-every-claimable-reward-gets-farmed)
4. [Hide the wallet, not the custody](#4-hide-the-wallet-not-the-custody)
5. [Never use chain data as randomness](#5-never-use-chain-data-as-randomness)
6. [All on-chain state is public](#6-all-on-chain-state-is-public)
7. [Keep frame loops off the base layer](#7-keep-frame-loops-off-the-base-layer)
8. [Don't run your own chain or bridge](#8-dont-run-your-own-chain-or-bridge)
9. [Small scope survives](#9-small-scope-survives)
10. [Real money brings gambling law](#10-real-money-brings-gambling-law)
11. [Store rules](#11-store-rules)

## 1. Fun first

**The rule:** the game has to be fun with the chain switched off. Players come for the game; a
blockchain can make a good game more open, but it can't rescue a dull one.

What happened:

- Star Atlas runs its live strategy game, SAGE: Starbased, as on-chain Solana programs. Next to it sits
  Holosim, which is free and needs no wallet. Holosim still uses a blockchain: it runs as an on-chain
  program on ATMTA's Atlasnet test network (moved to a z.ink testnet in early 2026), and its Season 1
  (Aug 2025) was billed as an on-chain reward season.
  ([PlayToEarn](https://playtoearn.com/news/atmta-announces-zink-svm-layer-1-and-holosim-season-1-during-star-atlas-summer),
  [eGamers](https://egamers.io/star-atlas-opens-sage-phase-iii-polis-governance-arrives-and-a-solo-campaign-begins/))
- Aurory's RPG Seekers of Tokane was renamed Amiko Legends (reported Nov 2025). Aurory plans it as a
  one-time-purchase premium game, with Early Access targeted for the end of 2026 but no date set, and
  its Steam page doesn't mention blockchain or NFTs (see [lesson 11](#11-store-rules)).
  ([eGamers](https://egamers.io/amiko-legends-demo-goes-offline-nov-2-as-aurory-heads-back-to-development-with-no-early-access-date/);
  Steam store page, checked 2026-11-29)
- Turnfolk, by Supersize Inc., is a free turn-based 4X browser game released on 12 Oct 2026.
  Signed-in players' matches run on Solana through MagicBlock Ephemeral Rollups.
  ([Turnfolk](https://turnfolk.com/about))

**What this package does:** every game starts in practice mode: the whole game in your browser against
a bot, with no blockchain, no wallet and no faucet. The chain comes second, never first. If a chain step
breaks, the game falls back to practice mode, so it stays playable.

## 2. Uncapped earn tokens collapse

**The rule:** a token that players earn by playing, with no cap and too few ways to spend it, loses
value fast. Reward status and fun, not income.

What happened:

- Axie Infinity's SLP peaked near $0.40 in July 2021 (CoinGecko all-time high $0.3997) and was about
  $0.01 by January 2022, then about $0.004 by May 2022. Breeding was the only in-game activity that
  burned SLP, and Sky Mavis said about four times more was minted than burned.
  ([Reason](https://reason.com/2022/02/01/the-biggest-nft-video-games-economy-is-collapsing-because-nft-games-dont-work/),
  [Decrypt](https://decrypt.co/92190/axie-infinity-making-big-changes-to-fix-its-ailing-play-to-earn-nft-economy),
  [PocketGamer.biz](https://www.pocketgamer.biz/axie-infinitys-utility-currency-devalued-to-0004/))
- STEPN's Solana GST peaked at about $8.51 on 28 Apr 2022 (CoinGecko; CryptoSlate cites $9.36) and
  traded around $0.13 to $0.19 by late June 2022, a fall of about 98% in roughly two months. STEPN is
  still operating in 2026, and its GMT move-to-earn rewards were halved on 1 Jan 2026.
  ([CryptoSlate](https://cryptoslate.com/is-move-to-earn-dead-stepns-gst-token-tumbles-98-in-2-months/),
  [Naavik](https://naavik.co/digest/stepn-rise-fall-future/), [FSL updates](https://fsl.com/updates))
- Nyan Heroes' NYAN token was about 98.5% below its May 2024 all-time high of $0.45 when the game
  announced its shutdown in May 2025, after dropping about 40% on the day of the announcement.
  ([Decrypt](https://decrypt.co/320501/solana-game-nyan-heroes-shuts-down))
- ORE shows the other side: its maximum supply is now fixed at 3,000,000 ORE in its mint program, a cap
  written in code. ([docs.rs](https://docs.rs/ore-mint-api/0.1.3/ore_mint_api/consts/))

**What this package does:** no tokens in v0.1. Free play is the default (house rule 7): tokens, SOL
prizes, paid entry, paid random items and NFT perks are fenced off until their module ships, and Claude
explains why and offers a safe option such as points or a leaderboard. Each game's `GAME.md` says
`money: none`, and `npm run check -- --full` fails if code that moves value appears while it does.

## 3. Every claimable reward gets farmed

**The rule:** anything players can claim will be claimed by bots and by people running many accounts.
Check at claim time, not during play, and remember that every reward path is also an attack path.

What happened:

- Hamster Kombat said it banned about 2.3 million accounts as cheaters before its HMSTR airdrop on
  26 Sep 2024. About 131 million players qualified.
  ([Decrypt](https://decrypt.co/250940/why-hamster-kombat-purged-millions-players-telegram-airdrop),
  [CryptoPotato](https://cryptopotato.com/hamster-kombat-announces-details-of-airdrop-2-3m-accounts-banned-for-cheating/))
- On 17 Jun 2026 ORE disclosed a bug in its staking program's yield that let an attacker take about
  25.5 SOL. User deposits were reported safe, and stakers had to move to a new contract.
  (Cryptobriefing report, 17 Jun 2026, link to confirm)
- Count people, not wallets. In May 2025 Decrypt reported just under 16.5 million wallets on the GUNZ
  testnet, the chain behind the game Off The Grid, against about 21,000 players (on-chain wallets)
  on mainnet; Decrypt gave no source for the 21,000. Mainnet had only just opened to PC players and
  console players were still on testnet, so the gap partly reflects that staged move. Mainnet daily
  active wallets later passed 70,000 (Sep 2025).
  ([Decrypt](https://decrypt.co/321838/off-grid-avalanche-nft-sales-steam-expansion),
  [Blockchain Gamer](https://www.blockchaingamer.biz/news/40495/gunz-blockchain-50000-dauws-mainnet-migration/))

**What this package does:** turn-duel holds nothing of value. Its win and loss record lives in on-chain
player accounts that anyone could farm with a second wallet, so treat it as for fun and never attach a
prize to it. Prizes stay fenced until the economy, anti-cheat and audit work on the roadmap ships. The
starter game's security tests cover cheats such as playing out of turn, claiming a timeout early and
reusing another match's reveal, and `game-security` helps you add attack tests for each new
instruction.

## 4. Hide the wallet, not the custody

**The rule:** make the wallet easy (sign in with an account players already have, start them with free
items), but be honest about who holds their things. Whoever keeps balances off-chain runs something
that has to be defended like a bank, and players lose access if it stops.

What happened:

- Honeyland used Web3Auth for account creation and signing, with Google and Apple sign-in. New players
  got free starter bees that couldn't be bought, sold or traded; the number changed over time (Honeyland
  2.0, Nov 2023, gave 6 free Gen Z bees, growing to 30 through a 7-day tutorial).
  ([The Block](https://www.theblock.co/research/on-chain/searching-for-alpha-honeyland-284757),
  [Honeyland on Medium](https://medium.com/@playhoneyland/honeyland-2-0-is-live-609ee1d70477))
- BRAVO READY acquired Honeyland in July 2025, and Coins.ph delisted HXD on 14 Jan 2026. The game went
  offline on 1 Apr 2026 for a planned temporary shutdown and rework of about eight weeks, and no return
  has been announced. On 29 Nov 2026 honey.land showed a BRAVO READY page with a coming-soon panel.
  (Business Wire press release, 10 Jul 2025, link to confirm; Coins.ph delisting notice, link to
  confirm; Honeyland's "Temporary Game Shutdown" post on [Medium](https://medium.com/@playhoneyland),
  31 Mar 2026, post link to confirm)
- On 17 Dec 2023 an attacker abused a race condition in Aurory's off-chain marketplace buy endpoint to
  inflate their balance in SyncSpace, Aurory's hybrid on-chain and off-chain inventory and bridge, and
  withdrew about 600,000 AURY (about $830K) to Arbitrum. Aurory later bought the tokens back.
  ([Decrypt](https://decrypt.co/210153/solana-game-aurory-suffers-830k-exploit-disables-arbitrum-bridge),
  [Aurory docs](https://docs.aurory.io/aurory-faqs/syncspace))

**What this package does:** v0.1 holds nothing for players: no balances, no items, no SOL beyond fees
and refundable deposits. Test wallets ("burners") live in the browser for the local chain and devnet
only; they refuse mainnet and are left out of mainnet builds (devnet share builds include guest burners
on purpose, so friends can play). Each game's `AUTHORITY.md`, written
with `game-architect`, records what lives where, who can change it and what happens if the operator
disappears. In turn-duel, anyone can claim a timeout or close a finished match, so no match depends on
its creator staying around. Social-login wallets are planned for v0.4.

## 5. Never use chain data as randomness

**The rule:** anything the chain or the player's device can see or nudge is not random enough for
something of value. Slot hashes, blockhashes, timestamps and the browser's `Math.random()` all fail.

What happened:

- In early May 2021 an attacker used a contract that minted a Meebit and reverted unless the
  pseudo-random token ID was one already known to be rare (the traits for every ID were public in
  advance). After hundreds of failed tries he got Meebit #16647, a Visitor, which sold for 200 ETH.
  ([Cointelegraph](https://cointelegraph.com/news/85-million-meebits-nft-project-exploited-attacker-nabs-700-000-collectible),
  [OpenZeppelin forum](https://forum.openzeppelin.com/t/understanding-the-meebits-exploit/8281))
- Gable Guardians, a 2D pixel-art MMORPG started in Dec 2025, uses MagicBlock's VRF (a verifiable
  random function) to decide weapon forging, armor infusion and upgrade outcomes.
  ([Gable Guardians docs](https://gableguardians.xyz/docs.html))

**What this package does:** the package's rule is commit-reveal or a VRF for anything of value, never
chain data or `Math.random()`. turn-duel's optional coin-flip start uses commit-reveal: both players
lock in a hashed secret, then reveal it, and the first mover comes from both secrets together, so
neither player can pick the result. v0.1 has no VRF template; the MagicBlock dev skill covers VRF
today. See the learn cards on [randomness](learn/08-randomness.md) and
[commit-reveal](learn/09-commit-reveal.md).

## 6. All on-chain state is public

**The rule:** anyone can read any account on the chain, including your game's. Hidden hands, fog of war
and sealed bids can't simply be stored on-chain, and a secret kept in the browser isn't secret either,
because players control their own device.

What happened:

- The Meebits attack in [lesson 5](#5-never-use-chain-data-as-randomness) worked because the traits for
  every token ID were public before minting: the attacker knew which outcomes were worth forcing.
  ([OpenZeppelin forum](https://forum.openzeppelin.com/t/understanding-the-meebits-exploit/8281))

**What this package does:** turn-duel is an open-information game: both players see the whole board,
by design. Its one secret, the coin flip, uses commit-reveal, and each commitment includes the match and
the player, so a reveal can't be copied into another match (a security test checks this). v0.1 has no
template for hidden hands or fog of war; those need a server dealer, zero-knowledge proofs or a private
rollup, which are out of scope for now.

## 7. Keep frame loops off the base layer

**The rule:** turn-based play suits Solana's base layer. Real-time play, with many updates a second,
belongs in a rollup or an off-chain loop, because every base-layer transaction pays a fee and adds load
for everyone.

What happened:

- ORE launched in early April 2024. Its developer paused all mining on 16 Apr 2024, about two weeks
  later, while ORE traffic was contributing to Solana congestion. ORE relaunched around 20 to 22 Oct 2025
  as a 5×5 grid game.
  ([The Block](https://www.theblock.co/post/288717/bitcoin-like-mining-protocol-ore-halts-mining-on-solana-amid-network-congestion),
  [SolanaFloor](https://solanafloor.com/news/ore-up-over-150-on-relaunch-break-solana-second-time))
- Supersize, a real-money on-chain "feeding frenzy" game in the style of agar.io, was built with
  MagicBlock's BOLT ECS and runs on MagicBlock ephemeral rollups; its code is open source. It won first
  place in the Gaming track of Colosseum's Solana Radar hackathon (winners announced 12 to 15 Nov 2024).
  BOLT ECS has since been deprecated; it is on the avoid list in
  [stack.json](../skills/solana-game/stack.json).
  ([Colosseum](https://blog.colosseum.com/radar-hackathon-winners-midwest-blockchain-conference-mfv/),
  [source code](https://github.com/Lewarn00/supersize-solana))
- Turnfolk runs signed-in players' matches through MagicBlock Ephemeral Rollups (see
  [lesson 1](#1-fun-first)). ([Turnfolk](https://turnfolk.com/about))
- Solana itself got faster in 2026. The target slot time fell from 400 ms to 200 ms in four steps ending
  on 9 Oct 2026, and Alpenglow consensus went live on 21 Oct 2026. Measured finality is still slower
  than its design target. [Network facts](network-facts.md) has the numbers and how to read them live.

**What this package does:** turn-duel is turn-based and runs on the base layer, which is comfortable
at today's speeds. v0.1 has no real-time template; the `realtime` skill explains when a game truly
needs a rollup and what it costs. Turn deadlines come from the on-chain clock, never from a hardcoded
slot length.

## 8. Don't run your own chain or bridge

**The rule:** stay on Solana. Your own chain or bridge is a second business that has to be secured,
paid for and kept alive, and bridges hold pooled funds that attract attackers.

What happened:

- On 23 Mar 2022 (discovered 29 Mar), attackers used five of the nine Ronin bridge validator keys (four
  held by Sky Mavis, one by Axie DAO) to forge withdrawals. They took 173,600 ETH and 25.5M USDC, about
  $624M at prices when the theft was disclosed.
  ([Halborn](https://halborn.com/explained-the-ronin-hack-march-2022/),
  [The Block](https://www.theblock.co/post/139761/axie-infinitys-ethereum-sidechain-ronin-hit-by-600-million-exploit))
- Pirate Nation ran its own chains. The original game shut down on 18 Sep 2025 and its Apex and Boss
  chains on 25 Sep 2025; a small PvE mode stayed live in Proof of Play Arcade on Abstract. Proof of Play
  announced on 4 Aug 2026 that it was ceasing operations. Earlier, on Polygon, before moving to
  Arbitrum Nova in 2023, the studio paid $3,000 to $4,000 a day covering players' gas.
  ([Blockchain Gamer](https://www.blockchaingamer.biz/amp/news/40291/pirate-nation-shuts-down-18th-september/),
  [Cointelegraph](https://cointelegraph.com/news/proof-of-play-shut-blockchain-gaming-thesis),
  [Decrypt](https://decrypt.co/335879/pirate-nation-ethereum-rpg-shutting-down-crypto-gaming-graveyard-grows))
- DeFi Kingdoms announced on 31 Jul / 1 Aug 2026 that DFK Chain, its own Avalanche L1 (formerly a
  subnet, launched March 2022), would shut down on 28 Aug 2026. The game carries on on Avalanche's shared
  C-Chain, and players had to bridge JEWEL and other non-DFK assets themselves. The fact-check found no
  later report confirming the shutdown went ahead on that date.
  ([PlayToEarn](https://playtoearn.com/news/defi-kingdoms-to-sunset-dfk-chain-on-august-28-migrating-the-game-to-avalanche),
  [eGamers](https://egamers.io/defi-kingdoms-pulls-the-plug-on-dfk-chain-heads-back-to-avalanche-c-chain-august-28/))
- Star Atlas announced z.ink, its own SVM layer 1, in Aug 2025 with a December 2025 mainnet target,
  later moved to March 2026. Its testnet opened in late May 2026, and as of Nov 2026 no mainnet date has
  been set, roughly 11 to 12 months past the original target. Its next game version, SAGE C4, is being
  tested there, and SAGE: Starbased is due to close when C4 launches.
  ([Aephia](https://aephia-website.pages.dev/guides/z-ink-everything-you-should-know),
  [eGamers](https://egamers.io/star-atlas-opens-sage-phase-iii-polis-governance-arrives-and-a-solo-campaign-begins/))
- Faraway, the studio behind Mini Royale: Nations, announced FCHAIN in Oct 2024: a gaming L1 built on
  Avalanche, to be launched and run by the legally independent F Foundation, with launch expected in
  2025. The fact-check could not confirm a live mainnet as of Nov 2026; f.foundation still said it was
  launching soon.
  ([games.gg](https://games.gg/news/faraway-avalanche-gaming-blockchain),
  [Blockchain Gamer](https://www.blockchaingamer.biz/?p=34970))
- The Aurory exploit in [lesson 4](#4-hide-the-wallet-not-the-custody) ended with tokens withdrawn
  across a bridge to Arbitrum.

**What this package does:** everything targets Solana: a test chain on your laptop, devnet, and later
mainnet. Bridges, your own chain and cross-chain payments are fenced off, and no module is planned to
lift that fence.

## 9. Small scope survives

**The rule:** ship a small game that works end to end, keep the running costs low, and don't fund
development with a token.

What happened:

- Nyan Heroes (9 Lives Interactive) announced its shutdown on 16 May 2025 because it couldn't raise the
  money to finish the game, after more than 1 million players across four Epic Games Store playtests.
  ([Decrypt](https://decrypt.co/320501/solana-game-nyan-heroes-shuts-down),
  [PlayToEarn](https://playtoearn.com/news/web3-shooter-nyan-heroes-shuts-down-despite-1m-players-and-250k-wishlists))
- Decrypt's 2025 list of the biggest crypto game shutdowns names 20 titles. It is a selection, not a
  full count, and a few of them paused, moved platforms or left Web3 rather than closing outright.
  Decrypt said most 2025 shutdowns pointed to a lack of funding.
  ([Decrypt list](https://decrypt.co/323136/crypto-game-crashouts-shutdowns-2025),
  [Decrypt year in review](https://decrypt.co/350319/gg-story-year-2025-crypto-gaming-collapses))
- Genopets' last feature release was the Adventure Mode early preview on iOS (6 Jan 2025); its only
  later app update (10 Apr 2025) was bug fixes. The team has since worked on Elite Agents, an AI-agent
  marketplace (beta announced 2 May 2025).
  ([App Store](https://apps.apple.com/us/app/genopets/id1603131221),
  [Genopets on X](https://x.com/genopets/status/1918290918748373399))

**What this package does:** v0.1 ships one starter game that works from idea to devnet, rather than
several that might. turn-duel needs no server, so there is nothing to keep running except the static
website. Every working step is saved as a checkpoint, and restoring one never deletes history.

## 10. Real money brings gambling law

**The rule:** paid entry plus a prize, or paying for a chance at something valuable, can make a game
gambling in many places. That brings licences, age limits, identity checks and blocked regions.

What happened:

- Photo Finish LIVE requires players to be 21 or older to take part in its real-money ecosystem.
  Real-money racing is blocked in many territories (the list changes often), and the game uses KYC
  identity checks plus withdrawal limits and cooldowns. Race entry fees are paid in DERBY, an off-chain
  in-game balance fixed at 80 DERBY = $1.00. The game's own guide says DERBY isn't a cryptocurrency,
  although it is bought by card or with Solana USDC and can be withdrawn as USDC. Its iOS app is on
  Apple's App Store, rated 18+ and marked as containing gambling. As of 29 Nov 2026 it is in Season 48
  (16 Nov to 14 Dec 2026).
  ([player protection](https://photofinish.live/player-protection),
  [DERBY guide](https://photofinish.live/learn-how-to-play/derby-the-in-game-token),
  [home page](https://photofinish.live/home))
- The UK Gambling Commission is prosecuting Sorare SAS, and the case has not concluded. After an
  investigation that opened in Oct 2021, the Commission charged the company in Sep 2024 with three
  offences of providing facilities for gambling without an operating licence (Gambling Act 2005,
  ss. 33 and 36). Sorare pleaded not guilty on 4 Oct 2024 and denies that its product is gambling. The
  trial has been moved twice and is now set for 7 Jun 2027, so there is no conviction, acquittal or
  licensing finding yet.
  ([UK Gambling Commission](https://www.gamblingcommission.gov.uk/news/article/consumer-information-notice-sorare-com-prosecution),
  [Irish News](https://www.irishnews.com/news/uk/football-themed-website-pleads-not-guilty-to-gambling-law-offences-NC7X7CHTGBP5NEDZE7VV5SO6SY/))

**What this package does:** free play by default. Paid entry, SOL prizes and paid random items are
fenced off; Claude says why and offers a free alternative. Nothing here is legal advice. If real money
will ever go in or out of your game, talk to a lawyer in the places you plan to launch, before you
build it.

## 11. Store rules

**The rule:** app stores have their own crypto rules, and they decide what your game may sell, unlock
or even mention. Check them before you plan a store build, and keep a web version.

What happened (as of the dates given; re-read the primary pages before you rely on any of this):

- **Steam.** As of Nov 2026, Steamworks' onboarding rules still bar applications built on blockchain
  technology that issue cryptocurrencies or NFTs or allow them to be exchanged, a rule in place since
  Oct 2021. Valve has published no further interpretation of it.
  ([Steamworks](https://partner.steamgames.com/doc/gettingstarted/onboarding),
  [Engadget](https://www.engadget.com/steam-ban-cryptocurrency-nft-trading-blockchain-valve-165038811.html))
- **Apple App Store** (App Review Guidelines last updated 16 Oct 2026). Guideline 3.1.1: unlocking
  features or content (subscriptions, in-game currency, levels, premium content, a full version) needs
  In-App Purchase, and apps may not use their own unlock mechanisms such as cryptocurrencies or crypto
  wallets. Apps may use In-App Purchase to sell NFTs and NFT services, and users may view their own NFTs
  only if owning them doesn't unlock features. Guideline 3.1.5 allows wallets only from developers
  enrolled as an organization, bans on-device mining, and bars crypto apps from paying out currency for
  tasks such as downloading other apps or posting to social networks. Since 1 May 2025, US-storefront
  apps may link to purchases outside In-App Purchase; that is still in the courts (the Supreme Court
  hears the contempt case on 11 Jan 2027), and other storefronts have their own rules and commissions.
  ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/),
  [MacRumors](https://www.macrumors.com/2025/05/01/apple-updates-u-s-app-review-guidelines-epic/))
- **Google Play** (Blockchain-based Content policy, announced 12 Jul 2023). Games may include NFTs if
  the developer declares it in Play Console's financial features form, marks each in-app product that
  is a tokenized digital asset, and doesn't promote or hype potential earnings from playing or trading.
  Apps not approved under the real-money gambling policy may not take anything of monetary value for a
  chance at an NFT of unknown value, NFTs may not be wagered or staked for prizes of real-world value,
  and on-device crypto mining is banned. Billing falls under the general Payments policy; for US users,
  Google hasn't required Play Billing since 29 Oct 2025.
  ([Play policy](https://support.google.com/googleplay/android-developer/answer/13607354?hl=en),
  [Android Developers Blog](https://android-developers.googleblog.com/2023/07/new-blockchain-based-content-opportunities-google-play.html))
- **Solana dApp Store.** DeFi Land launched OnlyFarms on 13 Aug 2025 as an exclusive on the Solana
  Mobile dApp Store (Saga and Seeker phones); a wider Android and iOS release planned for the end of
  2025 hasn't been confirmed. Supersize's studio has a newer app there, Slimecoin, a USDC mini-game
  platform featured in the store's first dApp Spotlight (Jul 2026).
  ([DeFi Land on X](https://x.com/DeFi_Land/status/1955645596326297606),
  [Solana Mobile blog](https://solanamobile.com/blog/introducing-dapp-spotlight-in-the-solana-dapp-store))
- **Two listings for one game.** Aurory's Amiko Legends has a Steam page with no blockchain or NFT
  mentions, while the older Epic Games Store listing still carries blockchain and NFT notices. The free
  Steam demo ran from 7 Oct to 2 Nov 2026.
  ([eGamers](https://egamers.io/amiko-legends-demo-goes-offline-nov-2-as-aurory-heads-back-to-development-with-no-early-access-date/);
  Steam store page, checked 2026-11-29)

**What this package does:** v0.1 builds for the web browser only and has no per-store build switch
yet. When you name a store, `game-architect` checks it against a dated store-rules table and records
the target in `GAME.md`, so the design leaves room for a version without the chain. The house rules ban
guarantees and invented numbers in anything Claude writes for your game, which keeps earnings promises
out of it, and `npm run check -- --full` flags numbers without a source in your README, `GAME.md` and
game text.

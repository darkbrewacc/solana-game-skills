# Store rules at design time

Read this when the user names a store or platform, before adding a wallet, shop or NFT feature, and at
launch readiness.

Some stores forbid wallets, tokens or NFTs, so choose the targets before building a shop or a
wallet. Every entry below is dated and has a re-check date 90 days after it was checked. This is a
design summary, not legal advice, and store policies change: re-read the source before relying on an
entry for a real build.

## How to use this file

- Run `node scripts/check-store-rules.mjs` from the game-architect skill folder. It lists every entry
  and exits with code 1 when any is past its re-check date. `--platform <id>` checks one entry and
  `--json` prints machine output.
- When an entry is stale: in a game session, re-read its source live, tell the person what changed,
  and leave the package files alone. Only when working in the solana-game-skills repository, update
  the entry, set `Checked` to today and `Re-check by` to 90 days later, and say what changed in the
  pull request. Never build a store target from a stale entry.
- Status words: `verified` means the package's fact-check round confirmed it; `read` means the author
  of the entry read it from the primary source but it has not been fact-checked yet; `guidance` means
  there is no store policy to check, so the entry is our advice.

## Build targets at a glance

| Target | Wallet | Selling items for SOL or tokens | NFT features | Build |
|---|---|---|---|---|
| Steam | no | no | no | chain-off |
| Apple App Store | never as the way to unlock features; a built-in wallet needs an organization developer account | no: digital goods use In-App Purchase | sell through In-App Purchase; show owned NFTs only if they unlock nothing | iOS build with the shop and NFT gates removed, or chain-off |
| Google Play | allowed | digital goods follow Play Billing rules; crypto trading only through certified services | allowed with a declaration; no paid random drops; no wagering | full build, declared, with no earning language |
| Solana dApp Store | allowed (no crypto-specific rule found) | follow local law | follow local law | full build |
| Web or installable web app | allowed | follow local law | follow local law | full build |

In v0.1 the shop and every NFT feature are fenced anyway (house rule 7). This table tells you what the
design must leave room for. v0.1 has no per-store build switch: a chain-off build is practice mode
(play the bot) with the wallet, shop and claim code left out.

## Steam

Id: `steam` · Checked: 2026-11-29 · Re-check by: 2027-02-27 · Status: verified (fact-checked 2026-11-29)
Source: https://partner.steamgames.com/doc/gettingstarted/onboarding (the list of what not to publish on Steam, item 13)

- **Rule:** Steamworks' onboarding rules don't accept applications built on blockchain technology
  that issue cryptocurrencies or NFTs or allow them to be exchanged. The rule dates from October
  2021. Valve revised the same list in July 2025, kept this item, and has published no further
  interpretation of it.
- **Build:** a chain-off build. No wallet connection, no token, no NFTs and no on-chain claims. Our
  cautious reading, since Valve gives no interpretation: no links from the Steam build to those
  features either.
- **Seen in the wild:** Aurory's RPG, now called Amiko Legends, has a Steam page (coming soon, no
  price listed, checked 2026-11-29) with no blockchain or NFT mentions (fact-checked 2026-11-29).

## Apple App Store

Id: `apple` · Checked: 2026-11-29 · Re-check by: 2027-02-27 · Status: verified (fact-checked 2026-11-29)
Source: https://developer.apple.com/app-store/review/guidelines/ (App Review Guidelines, last updated 16 Oct 2026)

- **Unlocking:** unlocking features or functionality (subscriptions, in-game currency, levels,
  premium content, a full version) needs In-App Purchase. Apps may not use their own unlock
  mechanisms, such as cryptocurrencies or crypto wallets (section 3.1, Payments: the In-App Purchase
  rule).
- **NFTs:** apps may sell NFTs and NFT services (minting, listing, transferring) through In-App
  Purchase. Players may view their own NFTs only if owning them doesn't unlock features or
  functionality. Apps may let players browse other people's collections, but outside the US
  storefront they may not include buttons, external links or other calls to action toward purchase
  methods other than In-App Purchase.
- **Crypto (section 3.1, Payments: the Cryptocurrencies rule):** wallets only from developers
  enrolled as an organization; exchange features only on an approved exchange, and only in countries
  or regions where the app holds the needed licences; no on-device mining; ICOs and crypto futures or
  securities trading only from established banks, securities firms or other approved financial
  institutions; crypto apps may not pay out currency for tasks such as downloading other apps or
  posting to social networks. Since 13 Nov 2025, section 5.1 (Privacy) also says crypto exchange apps
  should be submitted by the legal entity that provides the service.
- **US link-outs are changing:** since 1 May 2025, apps on the US storefront may include buttons,
  external links and other calls to action to purchases outside In-App Purchase. On 11 Dec 2025 the
  Ninth Circuit allowed a tailored commission; the latest reporting found (August to October 2026)
  showed no rate set yet. The Supreme Court granted review on 30 Jun 2026, with argument set for
  11 Jan 2027: check the outcome at the next re-check. Other storefronts need region-specific
  entitlements and carry Apple commissions.
- **Build:** an iOS build where nothing unlocks through a wallet, token or NFT. Hide the SOL shop and
  every NFT-gated feature, sell digital items only through In-App Purchase, and show a player's own
  collection as display only. From our own projects: a past iOS build of ours hid its SOL shop to meet
  the In-App Purchase rule. The simplest store-safe option is the chain-off build.
- **Real money:** Photo Finish LIVE's iOS app is rated 18+, marked "Contains Gambling" and advertises
  real-money prizes (the package fact-check of 2026-11-29, checked 2026-11-29). Real-money play is possible on iOS, but only
  with the age, region and identity checks that gambling law brings.

## Google Play

Id: `google-play` · Checked: 2026-11-29 · Re-check by: 2027-02-27 · Status: verified (fact-checked 2026-11-29)
Source: https://support.google.com/googleplay/android-developer/answer/13607354 (Blockchain-based Content policy, announced 12 Jul 2023)

- **NFTs are allowed, with conditions:** declare, through the Financial features declaration on Play
  Console's App Content page, that the app sells or lets users earn tokenized digital assets; mark
  any in-app product that represents one; and don't promote or glamorize possible earnings from
  playing or trading.
- **NFT gamification:** unless the app is approved under the Real-Money Gambling, Games and Contests
  policy, it may not take anything of monetary value for a chance at an NFT of unknown value. NFTs that
  players buy should be used in the game to improve the experience or help them advance. NFTs may not
  be wagered or staked for prizes of real-world monetary value, including other NFTs. Listed
  violations include NFT bundles sold without disclosing their contents and values, and pay-to-play
  social casino games that reward NFTs.
- **Crypto:** buying, holding or exchanging crypto must go through certified services in regulated
  jurisdictions. No on-device mining.
- **Billing:** the blockchain policy doesn't itself require Google Play Billing for NFTs; the general
  Payments policy requires it for in-app digital goods unless an exception or a program applies. For
  US users, Google has not required Play Billing since 29 Oct 2025. Its alternative-billing and
  external-links programs launched on 9 Dec 2025, and enrolled US developers owe service fees from
  1 Oct 2026.
- **Build:** declare, mark tokenized items, remove every earning claim from the store listing and the
  game, sell no paid random NFT drops, make every NFT useful in play, and allow no wagering or staking
  of NFTs.

## Solana dApp Store

Id: `dapp-store` · Checked: 2026-11-29 · Re-check by: 2027-02-27 · Status: read (primary source, not yet fact-checked)
Source: https://legal.solanamobile.com/publisher-policy-web (Solana Mobile Publisher Policy, last updated 21 Jul 2026)

- **Rule, as read:** the policy restricts content that is illegal or restricted under applicable law,
  content that infringes anyone's intellectual property, false claims of affiliation or endorsement,
  content designed to be confused with another entity, apps that encourage or cause cheating in other
  apps, webviews that load untrusted web content, and collecting data from minors without a parent's
  or guardian's consent. Apps offering financial services that are regulated must have the
  documentation the law requires. We found no rule specific to tokens, NFTs or gambling in the policy
  text. Local law still applies.
- **Seen in the wild:** DeFi Land launched OnlyFarms as a dApp Store exclusive on 13 Aug 2025
  (fact-checked 2026-11-29). Slimecoin, a USDC mini-game platform, was featured in the store's first dApp
  Spotlight in July 2026 (fact-checked 2026-11-29).
- **Build:** the full build, using Mobile Wallet Adapter for Android wallets. Ask Solana Mobile's
  skills about publishing. Never claim an affiliation you don't have, never point a webview at
  untrusted pages, and keep money features fenced here as everywhere else.

## Web and installable web apps

Id: `web` · Checked: 2026-11-29 · Re-check by: 2027-02-27 · Status: guidance (no store policy applies)
Source: none (no store policy applies); lessons from our own launches.

- **Rule:** no store stands between you and your players, but the laws where your players live still
  apply (gambling, consumer protection, privacy), and so do your host's terms.
- **Wallet warnings:** wallets can flag unfamiliar sites. From our own projects: a wallet once showed
  a red "could be malicious" banner on one of our game domains, and a wallet's transaction checker
  flagged transactions that another signer signed before the wallet. Use your own domain, ask the
  major wallets to review it before launch, and let the player's wallet sign first.
- **Build:** the full build with the network banner always visible, plus practice mode for players
  without a wallet.

## Not covered yet

Consoles, the Epic Games Store, the Microsoft Store and other stores: check their current rules
before targeting them, and add an entry here in the same format (`Id`, `Checked`, `Re-check by`,
`Status` and `Source`).

# Capability fences (v0.1)

Read this when a request touches anything below. Decline only the fenced part, in one sentence; say why;
offer the safe option; name the module planned to lift it. Module versions are plans, not promises: say
"planned for", never "coming in". Never improvise code that moves value, and never change `money: none`
in `GAME.md`.

**Say it like this:** "I can't add <thing> yet, because <why>. I can <safe option> right now, and
<module> is planned to handle it later."

## Money and value

| Fenced | Why, in one sentence | Safe option now | Lifted by |
|---|---|---|---|
| Launching a token (presale, liquidity, staking for yield, price talk) | Token launches carry securities and fraud risk, and earn tokens collapse when more is minted than spent. | Points, and the on-chain win/loss record | Never: refused in every version |
| In-game currency on chain | A currency needs caps, sinks and anti-farming checks before it can hold value. | Off-chain points shown in the game | game-economy (planned for v0.5), and still no token at launch |
| SOL or token prizes, paid entry, betting | Real money for prizes can bring gambling law in many places: age limits, region locks and licences. | Free play, a cosmetic ladder, devnet tournaments with test money | game-economy (planned for v0.5), only with anti-cheat, an audit, a passing economy simulation and acknowledged legal flags; paid entry for prizes of value on mainnet stays refused |
| Paid loot boxes, paid random tradeable items | Paying for a chance at something tradeable can count as gambling in many places (game-economy's `references/legal-flags.md`), and app stores restrict it. | Free random cosmetic drops with published odds | Refused for mainnet in every version |
| NFT perks, NFT-gated features, on-chain items | It needs the assets module, and Apple's rules say owning an NFT may not unlock app features. | Unlocks earned by playing | assets (planned for v0.4), with the Metaplex skill |
| A program that holds player funds (vaults, escrow, pools) | Holding other people's money needs an economy design and a professional audit first. | Hold nothing of value | game-economy (planned for v0.5) plus a professional audit |
| Sponsored ("gasless") fees | A sponsor wallet without strict limits gets drained. | Fake SOL on the local chain; the host tops up guests on devnet | Planned for v0.3: Kora after its waiting period and a config migration, or a capped referee wallet |

## Chain, keys and network

| Fenced | Why, in one sentence | Safe option now | Lifted by |
|---|---|---|---|
| Anything on mainnet: deploys, transfers, mints, authority changes | v0.1 has no mainnet write path, and mainnet steps are scripts the human runs in their own terminal. | Devnet sharing, and `npm run check -- --readiness` | ship (planned for v0.2): a deploy the human runs, for games that hold no player funds |
| Automated use of faucet.solana.com | The page asks AI agents not to use it (checked 2026-11-29). | The local chain, one devnet RPC airdrop, devnet-pow after asking, or the person uses the faucet in their own browser | Never |
| Keyed RPC URLs in client code or public env variables | Anyone can copy them out of the browser. | The public devnet RPC for sharing; the person stores keys with `scripts/secret-set.mjs` | An RPC proxy (planned for v0.2) |
| Bridges, your own chain, cross-chain payments | Bridges are prime targets, and private chains cost more than they bring in. | Stay on Solana | Not planned |
| Personal data or free text on chain | Anything written to a chain can never be erased. | Keep names and chat off the chain | Never |

## Game types and features

| Fenced | Why, in one sentence | Safe option now | Lifted by |
|---|---|---|---|
| Real-time on-chain play (rollups) | There is no tested realtime template yet, and the vendor stack is still moving. | The real-time game in practice mode, or a turn-based version on chain | The realtime template (planned for v0.5, gated); the `realtime` skill gives guidance now |
| On-chain scores for action games | Without a referee that replays each run, any device can fake a score. | The action game in practice mode | The arcade template and anti-cheat (planned for v0.3) |
| Hidden information on chain (secret hands, fog of war, private draws) | Everything on the chain is public. | An open-information variant, commit-reveal for moves made at the same time, or chain-off play against a bot | A server-dealer template (not scheduled); zero-knowledge proofs and secure-hardware (TEE) rollups are consciously out of scope for now |
| Session keys (no wallet popup on every move) | MagicBlock's JavaScript session-key packages are built on web3.js v1, their React hooks create only V1 tokens that anyone can revoke, and as of 2026-11-29 MagicBlock had no kit-based session-keys client on npm. | Local test wallets that sign on their own; devnet guest wallets | A kit spike (planned for v0.4); the realtime template (planned for v0.5) |
| Social-login (embedded) wallets | No provider is chosen yet, and each one needs an account that the owner signs up for. | Devnet guest wallets, or a wallet app set to devnet | An adapter after a spike (planned for v0.4) |
| Sign-In With Solana sessions | It needs a server to issue and check one-time codes, and v0.1 has no server. | No sign-in: wallets only sign moves | The first server, with the referee (planned for v0.3) |
| A server that holds balances or decides payouts | A server that holds value becomes the target. | Keep value on the chain, or have none | The hybrid template and anti-cheat (planned for v0.3); payouts with game-economy (planned for v0.5) |
| Templates not shipped yet (arcade, idle builder, daily puzzle, realtime arena, creature collector) | They aren't tested end to end yet. | A practice-mode build, or turn-duel | Each one's planned version (see `genres.md`) |
| Phone app-store builds (iOS, Google Play, Solana dApp Store) | Each store has its own crypto rules, which change, and v0.1 has no store build targets. | A touch-friendly web game | Engine and mobile guides (planned for v0.6); dApp Store packaging through Solana Mobile's skills |
| 3D, Godot or Unity | v0.1 ships one tested 2D path. | A 2D take in Phaser | Guides (planned for v0.6) that defer to each engine's vendor skill |
| Chain or wallet features in a game made for children | Wallet services are generally for adults, and games for children carry extra privacy law. | The practice-mode game, with chain and wallet off | Not planned; game-architect asks once, when it first matters |

## Store rules (dated; game-architect owns them)

Re-check these before relying on them; they change.
- **Steam:** its onboarding rules still bar blockchain apps that issue or allow exchange of
  cryptocurrencies or NFTs (rule in place since October 2021; page read 2026-11-29).
- **Apple:** the in-app purchase rule in the payments section of the App Review Guidelines (updated
  2026-10-16) requires In-App Purchase to unlock features, not crypto; apps may let people view their own
  NFTs only if owning them unlocks nothing.
- **Google Play:** apps with tokenized assets must declare it, may not promote earnings from playing or
  trading, and may not take payment for a chance at an NFT of unknown value unless approved as
  real-money gambling (policy page read 2026-11-29).

## Why these fences exist (dated, sourced)

- Earn tokens collapse: STEPN's GST token fell about 98% in roughly two months in 2022 (CryptoSlate,
  2022-06-24).
- Claimable rewards get farmed: Hamster Kombat said it banned about 2.3 million cheating accounts before
  its September 2024 airdrop (Decrypt, 2024-09-24).
- Chain data isn't randomness: in 2021 a Meebits minter kept cancelling mints until a rare token came up
  (OpenZeppelin forum, 2021-05-12).
- Bridges are honeypots: attackers used five of the Ronin bridge's nine validator keys to take about
  $624M in March 2022 (Halborn, 2022-03-30).
- Running your own chain is costly: DeFi Kingdoms announced that its own chain would shut down on
  2026-08-28, with the game moving to a shared chain (its post of 2026-07-31).
- Servers that hold value are targets: in December 2023 an attacker used a flaw in Aurory's off-chain
  marketplace to inflate balances and withdraw about 600,000 AURY (Decrypt, 2023-12-17).
- From the projects behind this package: a creature-collector kept SOL payouts on its server and clamped
  client saves so progress could only rise by a capped amount; a keyed RPC URL leaked from a browser,
  and rotating it broke every server that used it; a game folder inside a synced cloud folder was wiped
  by a re-sync.

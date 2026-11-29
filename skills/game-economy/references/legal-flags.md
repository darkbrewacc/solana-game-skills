# Legal flags for game economies

Read this when anything costs money, pays out, involves chance, or targets children or particular
countries.

**This is not legal advice.** It lists the flags that mean "stop and talk to a lawyer". Laws differ
by country and change over time. Facts are from the package's fact-check of 2026-11-29 and keep their
dates and sources.

## 1. Wagering and gambling

- A rough rule of thumb used in many places (not a legal test for any country): paying in, plus
  chance, plus a prize of value, often adds up to gambling or a lottery. Skill contests and
  sweepstakes have rules of their own. If a design has all three parts, talk to a lawyer before
  building it.
- Designs that raise this flag: player-versus-player stakes, paid-entry tournaments with prizes,
  paid random items whose results can be traded, and prediction pools.
- What real-money play involves in practice: Photo Finish LIVE requires players to be 21 or older to
  take part in its real-money play, uses KYC identity checks, withdrawal limits and cooldowns, and is
  blocked in many territories, a list that changes often. Its iOS app is rated 18+ and marked
  "Contains Gambling". Source: photofinish.live player-protection page; App Store
  listing, fact-checked 2026-11-29.
- Regulators look at NFT card games. The UK Gambling Commission charged Sorare SAS in September 2024
  with three offences of providing facilities for gambling without an operating licence (Gambling Act
  2005, sections 33 and 36). Sorare pleaded not guilty on 4 Oct 2024 and denies that its product is
  gambling. The trial has been moved twice and is now set for 7 Jun 2027, so there is no conviction,
  acquittal or licensing finding. Never describe the case as decided either way. Source: fact-check
  C10 (UK Gambling Commission notice, last updated 18 May 2026).
- Store rules: Google Play bars taking anything of monetary value for a chance at an NFT of unknown
  value, and wagering or staking NFTs for prizes of real-world value, unless the app is approved under
  its real-money gambling policy (fact-checked 2026-11-29). See `game-architect`'s `references/store-rules.md`.

## 2. Earnings promises and investments

- Never promise or hint at earnings, income, yield, returns or rising prices, in the game, the store
  listing or anywhere else. As of 2026-11-29, Google Play forbids promoting or glamorizing possible
  earnings from playing or trading (fact-checked 2026-11-29), and Apple bars crypto apps from paying out
  currency for tasks such as downloading other apps or posting to social networks (fact-checked 2026-11-29).
- A token sold or promoted with the hope of profit can be treated as an investment in many places.
  That is one reason token launches and presales are refused.
- Earn-currency collapses (Axie Infinity's SLP, STEPN's GST: see `rewards.md`) show how "earn" talk
  hurts the players who believed it.

## 3. Age

- If the game is made for children, or likely to attract them, keep wallet, chain and money features
  off, and talk to a lawyer before collecting any data about players.
- The Solana dApp Store's publisher policy bars collecting data from minors without a parent's or
  guardian's consent (read from the primary source on 2026-11-29, last updated 21 Jul 2026; see
  `game-architect`'s `references/store-rules.md`).
- Real money means adults only, and some games set the bar at 21 (Photo Finish LIVE, above).

## 4. Region

- Gambling, crypto and consumer law differ from country to country. Real-money games block whole
  territories (Photo Finish LIVE, above).
- Apple allows crypto exchange features only on an approved exchange and only where the app holds the
  needed licences (fact-checked 2026-11-29). Google Play requires crypto buying, holding or exchanging to go
  through certified services in regulated jurisdictions (fact-checked 2026-11-29).
- When money is involved, blocking regions and checking ages are part of the design, not an
  afterthought.

## 5. Paying prizes and holding funds

- Paying out anything of value can bring identity checks, sanctions screening and tax reporting,
  depending on where you and the winners are. Talk to a lawyer before paying any prize of value.
- Holding players' money or tradeable items for them can bring financial rules of its own.

## 6. Privacy

- Everything on chain is public and permanent. Never write personal data or player-typed text on
  chain.
- A wallet address linked to a person can count as personal data in some legal systems. Sign-in logs
  and rate limits keyed on IP addresses also create records about people: keep only what you need,
  for a set time.
- Collecting emails or social logins needs a privacy notice. Leave a visible marked slot such as
  "Privacy notice to confirm" and never write legal text from scratch.

## 7. Talk to a lawyer when

- anyone pays in and anyone can win something of value;
- the plan includes a token, presale, airdrop, staking, or anything that sounds like an investment;
- players can cash out or trade items for money, or the game holds their funds;
- any copy mentions earning;
- the game is for children, or it collects personal data;
- prizes are paid across borders or to many winners;
- the game uses another company's names, characters, art or music;
- it targets a store or a country whose rules nobody has checked.

## 8. What Claude does when a flag fires

1. Fence the feature (house rule 7) and say why in one sentence.
2. Offer the safe option: points, non-transferable badges, or sharing the free game on devnet.
3. Record the flag and the decision in `GAME.md`'s decisions log.
4. If the human wants to pursue it later, add "talk to a lawyer first" to that log entry.
5. Never draft terms, policies or other legal text: leave a visible marked slot.

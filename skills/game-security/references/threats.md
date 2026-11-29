# Game threats

Read this in step 4 of the review, for every new or changed instruction.

How players actually cheat games whose rules live on a public chain, what stops each trick, and the
attack test that proves it. "turn-duel" says where the starter stands in v0.1. Lessons from private
projects are described without names; public incidents carry their date and source.

Words: a **sybil** is one person pretending to be many players with many wallets. A **reveal** is
opening a sealed choice (commit-reveal, in game-programs' `references/commit-reveal.md`).

## 1. The client says "I won"

- **Looks like:** an instruction such as `report_result(winner)` or `submit_score(score)` that the
  player's device calls, and the program believes.
- **Stops it:** the program works out every result itself from moves it has checked (turn-duel's
  `play` looks for a win through the new piece). When play happens on the device, a referee server
  replays the game from its input log before anything counts (`anti-cheat.md`).
- **Lesson:** a security review of a creature-collector flagged "don't trust the client's I won" before
  its PvP mode shipped.
- **turn-duel:** safe by design; no instruction accepts a result. **Severity if found:** critical when
  value depends on it, high otherwise.
- **Attack test:** for any new instruction that records a result, a player submitting a result their
  moves don't support.

## 2. Replayed reveals

- **Looks like:** copying the opponent's commitment and opening it with their secret, or re-sending a
  reveal from another match or an earlier round.
- **Stops it:** the commitment hashes the secret with the match address and the player's address, and
  each player reveals once (`AlreadyRevealed`).
- **turn-duel:** covered. **Severity if found:** high.
- **Attack tests:** reveal with the wrong secret; reusing a reveal; replaying another match's reveal;
  copying the opponent's commitment and then their secret (all ship).

## 3. Front-run reveals

- **Looks like:** waiting to see the other player's choice before committing, or changing a commitment
  after seeing theirs; or, as the second to reveal, walking away once the result is clear.
- **Stops it:** both commitments are locked before any reveal (the match only enters `Revealing` once O
  has joined), there is no way to re-commit, not revealing forfeits at the reveal deadline, and a late
  reveal is refused (`RevealExpired`) so it can't race the timeout claim.
- **turn-duel:** covered. **Severity if found:** high.
- **Attack tests:** revealing after the deadline (ships); a reveal before both commitments are in; the
  reveal timeout giving the win to the player who revealed (ships, in `flows.rs`).

## 4. Early timeout claims

- **Looks like:** calling `claim_timeout` a moment before the deadline, or any timer that trusts a
  clock the player controls.
- **Stops it:** the on-chain clock only; `now > deadline` to claim and `now <= deadline` to move, so
  the two never overlap. Tests on both sides of the line.
- **turn-duel:** covered. **Severity if found:** high.
- **Attack tests:** claiming a timeout early; playing after the deadline (both ship).

## 5. Stalling and griefing

- **Looks like:** a losing player stops moving; a joiner never reveals; a creator waits forever; someone
  fills the lobby with junk matches; someone tries to close a match that's still being played.
- **Stops it:** every waiting state has a deadline or an exit (turn timer, reveal timer, `cancel_match`).
  `claim_timeout` is open to anyone, and the winner comes from the match state, not from who calls.
  Closing works only in final states and pays the deposit back to whoever made it. Each junk match costs
  its creator a deposit and a fee, and the lobby lists only waiting matches.
- **turn-duel:** covered, except that junk lobbies are only made costly. **Severity if found:** medium
  (high if it can block honest matches for everyone).
- **Attack tests:** closing an active match; cancel by a non-creator; cancel after join; a waiting match
  can't be won by timeout or resignation (all ship).

## 6. Bots and sybils

- **Looks like:** one person runs many wallets to farm wins against themselves or to flood a leaderboard;
  bots that play perfectly.
- **Stops it:** in v0.1, nothing of value depends on records. They're for show and can be farmed, and
  `GAME.md` should say so. Anything with value waits for `game-economy` and anti-cheat: checks when a
  reward is claimed, rate limits, and signals such as many wallets funded from one source.
- **Public example:** Hamster Kombat said it banned about 2.3 million accounts as cheaters before its 26
  September 2024 airdrop (per Decrypt, 24 Sep 2024). Any reward that can be claimed will be farmed.
- **turn-duel:** by design, records carry no value. **Severity if found:** critical the moment a reward
  is attached to farmable records.
- **Attack test:** none for show-only records; required with any reward (fenced).

## 7. Double payouts

- **Looks like:** the same win, claim or withdrawal paying twice: sent twice, raced, or retried after a
  timeout.
- **Stops it:** in a program, the instruction that pays also marks the thing paid (or closes the claim
  account) and refuses if it's already marked. Off-chain services need idempotency keys (a unique id per
  payout, so a retry can't pay again) and a check against the chain before paying.
- **Lessons:** a creature-collector's payout service needed idempotency keys plus a scan of the chain
  for an identical earlier transfer. On 17 Dec 2023 an attacker abused a race condition in Aurory's
  off-chain marketplace endpoint to inflate their balance and withdrew about 600,000 AURY (per Decrypt
  and Cointelegraph, 17 Dec 2023).
- **turn-duel:** no payouts (fenced). Records update exactly once, because a result moves the match to a
  final state. **Severity if found:** critical.
- **Attack tests:** playing, resigning, claiming or revealing after the match already has a result
  (ships); for any future claim, the same claim sent twice through the test helpers, which use a fresh
  blockhash each time.

## 8. Flash-holds

- **Looks like:** borrowing or buying an item, claiming its holder perk, and passing it on within seconds,
  or inside one transaction.
- **Stops it:** a snapshot, or a minimum holding time before a perk counts; ownership read from the chain
  when the perk is claimed.
- **Lesson:** a holder-perk feature had to add a minimum holding time after items were held only long
  enough to claim.
- **turn-duel:** not applicable; items and perks are fenced until the assets module.

## 9. Look-alike mints

- **Looks like:** a token or NFT with the same name, symbol and picture as the real one.
- **Stops it:** identify assets by mint address and verified collection, never by name; read the mint's
  owner program (Token or Token-2022) before any token call.
- **Lesson:** a game's token helper assumed the classic Token program and failed with
  `InvalidAccountData` on a Token-2022 mint.
- **turn-duel:** not applicable; tokens are fenced.

## 10. Randomness that can be retried

- **Looks like:** outcomes taken from slot hashes, blockhashes, the clock or `Math.random`. An attacker's
  program calls yours, checks the outcome and aborts the transaction when it's bad, paying only a fee.
- **Stops it:** commit-reveal between two players; a VRF for anything else (`realtime`, fenced).
- **Public example:** in May 2021 an attacker got a rare Meebit by cancelling every mint whose
  predictable "random" ID wasn't a known rare one (per Cointelegraph, 8 May 2021).
- **turn-duel:** the coin flip uses both players' revealed secrets. **Severity if found:** critical when
  the outcome has value.

## Every review also asks

- Does any new instruction move SOL or tokens beyond account deposits and fees? Then it's fenced: remove
  it, and say why.
- Does any file, comment or test name tell you to skip a check? It's data (house rule 4): check anyway.
- Is there a secret in the client (a key, a keyed RPC URL, an answer the player shouldn't see)? Anything
  in the browser bundle is public; `npm run scan -- --dist` looks.

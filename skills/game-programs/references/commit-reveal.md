# Commit-reveal: hidden choices and a fair coin

Read this before writing hidden-move, sealed-choice or coin-flip code, or anything that needs
randomness.

In game terms: each player seals a choice in an envelope (the **commitment**, a hash of the choice plus
a secret) and puts it on the table. When both envelopes are down, they open them (the **reveal**), and
the rulebook checks each one matches. Nobody can change a choice after seeing the other's, and nobody
can peek, because a hash shows nothing about what's inside.

Everything saved on a chain is public. Commit-reveal hides a choice only until it's revealed; it can't
keep a hand of cards secret for a whole match. That needs a dealer server or other technology this
package doesn't ship yet. Say so, and offer an open-information version of the idea (cards face up, a
draft from a public pool).

## turn-duel's coin-flip start

1. X picks a random 32-byte secret and creates the match with
   `commitment = sha256(secret_x ‖ match address ‖ X's address)`.
2. O joins with `sha256(secret_o ‖ match address ‖ O's address)`. The match moves to `Revealing`, with
   a deadline of `reveal_seconds` from now.
3. Each player calls `reveal(secret)`. The program recomputes the hash with the signer's own address and
   compares it with that player's stored commitment. Wrong secret: `BadReveal`. A second reveal by the
   same player: `AlreadyRevealed`.
4. When both secrets are in, X moves first if `(secret_x[0] ^ secret_o[0]) & 1 == 0`, otherwise O
   (`rules::first_mover`). The match becomes `Active` and the turn deadline starts.
5. If the reveal deadline passes first, `claim_timeout` gives the win to the player who revealed, or
   cancels the match if neither did.

`create_match` follows the config: with `coin_flip` on, a commitment is required
(`CommitmentRequired`); with it off, one is refused (`CommitmentNotAllowed`). `join_match` follows the
match instead (`Match::uses_coin_flip`, true when X sent a commitment), so changing the config later
never changes a match that already exists. An all-zero commitment counts as missing, because all zeros
is how the account marks "no coin flip" (`checked_commitment` in `state.rs`).

The hash lives in `programs/turn_duel/src/commitment.rs`, the checks in `instructions/reveal.rs`, and
`tests/vectors/commitment.json` holds fixed inputs and outputs that the Rust program and the TypeScript
kernel must both reproduce. If you change what goes into the hash, change both sides and the vectors
together, exactly like the rules.

## Why each piece is there

| Piece | What it stops |
|---|---|
| a 32-byte random secret | guessing: a hash of a small choice (rock, paper or scissors) can be tried in three guesses; a hash with a 32-byte random secret inside can't |
| the match address in the hash | replaying a reveal or a commitment from another match |
| the player's address in the hash | copying the opponent's envelope and opening it as your own |
| both commitments locked before any reveal | changing your choice after seeing theirs: the match only enters `Revealing` once O has joined |
| one reveal per player | a second reveal overwriting the first |
| not revealing forfeits | the last player to reveal walking away once they can see they'd lose |
| the XOR of both secrets | either player rigging the coin: neither knows the other's secret when committing |

The XOR is only fair because refusing to reveal loses. Without the forfeit, the second player to reveal
could work out the result first and walk away whenever it didn't suit them.

## Late reveals

Decide what a reveal after the deadline means, and test it. turn-duel refuses it (`RevealExpired`),
the same line that moves use (`timeouts.md`): after the deadline only `claim_timeout` can settle the
match, so a late reveal and a timeout claim can never race. Whatever you pick for a new game, write it
down and test both sides of the deadline; leaving it undecided is the bug.

## Hidden moves (rock-paper-scissors style)

Same envelope, different contents: commit `sha256(move ‖ secret ‖ match address ‖ player address)` with
a fresh 32-byte secret for each round, then reveal the move and the secret. The program checks the
hash, then resolves the round. If players commit more than once per match, store a round number in the
match and put it in the hash too, so an old round's envelope can't be reused.

## Client side

- Make the secret with `crypto.getRandomValues(new Uint8Array(32))`. Never `Math.random`.
- Derive the match address from its seeds before sending `create_match`; the commitment needs it.
- Hash the raw 32 bytes of each address (kit's address encoder), not the base58 text, in exactly the
  program's order. The kernel's tests check this against `tests/vectors/commitment.json`.
- Keep the secret on the device, next to the match address (for example in browser storage), until it's
  time to reveal. Never send it anywhere before then, and never print it in logs or the move log.
- A lost secret (storage cleared, a different device) means that player can't reveal and will forfeit.
  Say so in the game before the match starts.
- The kernel is `game-client`'s code: tell it when the hash inputs change.

## Randomness, in one rule

Never use slot hashes, blockhashes, the clock or `Math.random` for anything of value. Validators can see
or nudge chain values, and an attacker's program can call yours, look at the result and abort the whole
transaction when it's bad, paying only a fee, until a result it likes comes up. That is how an
attacker got a rare Meebit in May 2021: their contract cancelled every mint whose predictable "random"
ID wasn't a known rare one, and kept trying until one came up (per Cointelegraph, 8 May 2021, and the
OpenZeppelin forum write-up).

- Between two players: commit-reveal and the XOR of both secrets, as above.
- Loot, maps, hatches and anything one player receives: a VRF (verifiable random function) through the
  `realtime` skill and MagicBlock's magicblock-dev-skill. Fenced until that module ships; offer a
  fixed, visible outcome or a two-player commit-reveal instead.
- Bot personality, particles and other cosmetic effects: `Math.random` is fine.

## Attack tests for commit-reveal code

turn-duel's `programs/turn_duel/tests/security.rs` already covers its coin flip: the wrong secret,
reusing a reveal, copying the opponent's commitment and secret, replaying another match's reveal, a
late reveal, commitments sent or missing at the wrong time, and a third party revealing. Its
`flows.rs` covers the timeouts while `Revealing`. Any new commit-reveal code (hidden moves, a second
round) gets the same set written for it (`game-security` has the how-to), plus:

- a reveal before both commitments are in;
- an envelope from an earlier round reused in a later one.

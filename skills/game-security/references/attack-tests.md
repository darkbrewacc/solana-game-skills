# Writing attack tests

Read this before writing the first attack test in a session.

An attack test is a short scripted match where a cheater, a buggy client or a stranger tries one trick,
and the rulebook must refuse it with the exact error and change nothing. turn-duel's attack tests run
in LiteSVM, a whole Solana runtime inside the test process: no network, fake SOL, and a clock the test
controls.

## Where they live

- **The tests:** `programs/turn_duel/tests/security.rs`, next to the honest match flows in `flows.rs`.
- **The helpers:** `programs/turn_duel/tests/common/mod.rs`, shared by both files.
- **The register:** `tests/security/MANIFEST.json`, the list of security test names and the baseline
  count. `npm run check -- --full` fails if the count drops below the baseline.
- **How they run:** `cargo test` in `programs/turn_duel/`, inside `npm run check -- --full`.

## The ratchet

- Every new or changed instruction gets its attack tests in the same change.
- Add each new test's name to `MANIFEST.json` and raise the baseline to the new total.
- Never delete a security test, mark it `#[ignore]`, rename it out of the list, weaken its assertion or
  lower the baseline. The test-tamper guard blocks the obvious cases; house rule 5 covers the rest.
- A failing attack test means the program is wrong. Fix the program.
- Read the existing test names first. turn-duel's file already goes well beyond the SPEC's list, so
  extend it rather than duplicate it.

## What to write for each new instruction

Go down this menu and write every test that applies. In the report, say which ones didn't apply, and
why.

1. **Wrong signer.** The instruction names the player but carries someone else's signature, or none.
2. **Wrong person.** A registered player who isn't in this match (a third party).
3. **Wrong turn or role.** The right person at the wrong moment: out of turn, or X acting as O.
4. **Wrong status.** Every status where it must be refused: before anyone joins, while revealing, after
   the result.
5. **Wrong time** (if it reads the clock). One second after the deadline for actions; exactly at the
   deadline for claims.
6. **Bad input.** Off the board, out of range, zero, the largest value.
7. **Wrong account.** Someone else's record, a record or match from another game, an account of the
   wrong type, the same account in two places.
8. **Twice.** The same instruction sent again: a second join, a second reveal, a result recorded twice.
9. **Closing** (if it closes). In a non-final state, twice, revived afterwards, and the deposit sent to
   anyone but the payer.
10. **Settings** (if it touches them). Without the authority's signature, by a non-authority, values out
    of range.
11. **Results** (if it records one). A result the moves don't support.

## Shape of a test

Each test builds an honest state with the shared helpers, tries one trick, checks the exact error, then
checks nothing changed. This one is from turn-duel's `security.rs`:

```rust
#[test]
fn a_third_party_cannot_play() {
    let mut w = World::new();
    let (x, o, outsider) = (w.player(), w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    expect_game_error(w.play(&m, &outsider, 0, 0), GameError::NotAPlayer);
    assert_eq!(w.match_state(&m).move_count, 0);
}
```

Give each test one trick, or one family of closely related tricks, and name it in plain words
(`playing_out_of_turn_is_rejected`, `a_finished_match_cannot_be_played_resigned_claimed_or_revealed`).

The helpers you'll use most (all in `common/mod.rs`):

| Helper | Gives you |
|---|---|
| `World::new()`, `World::with_params(coin_flip_params())` | a test chain with the program loaded and one game config |
| `w.player()`, `w.stranger()` | a funded wallet that is registered in the game, or one that isn't |
| `w.start_match(&x, &o, id)`, `w.start_coin_flip(...)`, `w.create_match(&x, id)` | a match at a known point |
| `w.play`, `w.reveal`, `w.resign`, `w.claim_timeout`, `w.close_match` | one instruction, sent and signed the honest way |
| `ix::<instruction>(...)` with `w.send(&[ix], &payer, &[signers])` | full control over accounts and signers |
| `ix::unsigned(instruction, &key)` | the same instruction without that key's signature (wrong-signer tests) |
| `w.set_time(t)`, `w.advance(seconds)` | the on-chain clock moved, no waiting |
| `w.match_state(&m)`, `w.stats_of(&key)`, `w.game_config()`, `w.balance(&key)`, `is_gone(&w.svm, &key)` | what's on the chain now |
| `expect_game_error(result, GameError::X)` | fails unless refused with exactly that game error |
| `expect_anchor_error(result, ErrorCode::X)` | the same, for Anchor's own codes |
| `ok(result, "what")` | fails, with logs, unless the honest step worked |

## Check the exact error

"It failed" isn't enough: a transaction can fail because the test forgot a signature, and then the test
passes while the hole stays open. Anchor numbers custom errors from 6000 in enum order, and
`expect_game_error` compares the number for you, printing the logs when it's wrong. A constraint without
an `@` error fails with one of Anchor's own codes instead; turn-duel's tests expect, for example,
`AccountNotSigner` (a missing signature), `ConstraintHasOne` (a deposit sent to the wrong wallet),
`AccountNotInitialized` (closing twice) and `AccountOwnedByWrongProgram` (using a revived address). Give
important constraints a game error with `@`, so the test and the player get a clear name.

## Time and money

- **Move the clock**, never sleep: `w.set_time(deadline + 1)`. Test both sides of every deadline.
- **Follow the money** on closes: note `w.balance(&x.pubkey())` before and after, and check the deposit
  went back to the payer, not to whoever sent the transaction.
- **Revival:** in one transaction, close the match and send lamports back to its address with a System
  program transfer, then try to use it. turn-duel's `a_closed_match_cannot_be_revived` shows the
  pattern.

## Pitfalls

- Send through the helpers. `send` signs with a fresh blockhash every time; a raw identical transaction
  with the same blockhash is rejected as a duplicate before the program runs, and a "twice" test then
  proves nothing.
- The helpers refuse to test a program file older than the source, and tell you to rebuild. Run
  `npm run build:program` (or `NO_DNA=1 anchor build`) first.
- Copy the `use` lines from the existing test files. The Solana types live in split crates pinned in
  stack.json `crates`, and their paths move between versions. LiteSVM questions go to solana-dev-skill,
  or the solana-game skill's `cards/testing.md` when it isn't installed.
- LiteSVM is the only test runtime here; stack.json `avoid` names the deprecated one older tutorials
  still suggest.

## The floor

SPEC §7 lists the attack tests every copy of turn-duel must keep: wrong signer; playing out of turn; a
third party playing; playing after the deadline; claiming a timeout early; joining twice; joining your
own match; reveal with the wrong secret; reusing a reveal; replaying another match's reveal; closing an
active match; closing twice and reviving a closed match; `update_config` and `set_paused` by a
non-authority; settings out of range; the same `PlayerStats` for both players; someone else's
`PlayerStats`; cancel by a non-creator; cancel after join. That list is the floor, not the ceiling.

# Deadlines, timeouts and forfeits

Read this before writing code that reads the time, sets a deadline or ends a match on a timer.

## Where time comes from

- **Only the on-chain clock:** `Clock::get()?.unix_timestamp`, in seconds (`i64`). It's the time the
  validators agree on, so both players and the program see the same value.
- **Never slots or a slot length.** Solana's slot time changed several times during 2026 and more
  changes are planned (`network-facts.md` (in the solana-game skill's references folder)). A deadline counted in slots breaks at the next upgrade.
- **Never the player's device.** A time sent by the client is whatever the client says.
- The on-chain clock is an agreed estimate, not a stopwatch: it can sit a little ahead of or behind a
  player's own clock. That's one reason for the tolerance below.

## The pattern

```rust
// When a turn starts (join, both secrets revealed, or a move that passes the turn):
let now = Clock::get()?.unix_timestamp;
m.deadline = deadline_after(now, m.turn_seconds); // state.rs: now + seconds, saturating, never overflows

// play: the player on the clock may move up to and including the deadline
require!(now <= m.deadline, GameError::TurnExpired);

// claim_timeout: anyone may end it strictly after the deadline
require!(now > m.deadline, GameError::DeadlineNotReached);
```

One comparison each way, `<=` and `>`, so at every moment exactly one of "move" and "claim" is possible:
never both, never neither. Reveals use the same line with the reveal deadline: `reveal` refuses a late
secret with `RevealExpired`, so after the deadline only `claim_timeout` can settle the match and the two
can't race. Write tests on both sides of every line (the last section). turn-duel's timers live in
`instructions/join_match.rs`, `reveal.rs`, `play.rs` and `claim_timeout.rs`.

## The tolerance

A move signed in time still has to reach the chain and land, and clocks disagree a little. turn-duel
handles that in three places:

1. **A floor on timers.** Turn and reveal timers can't go below 15 seconds (or above 3,600;
   `rules::seconds_ok`, error `BadTimer`). The floor leaves room for the wallet prompt, sending and
   landing. Don't lower it to make a speed mode: a game that needs split-second timing belongs on a
   rollup or off-chain (`game-architect`).
2. **The client warns early.** The countdown warns before the deadline (SPEC §5), so nobody is caught by
   the last few seconds. The countdown is a display; the program's comparison is the rule.
3. **A readable failure.** A move that lands late fails with `TurnExpired` ("Your turn timer ran out.
   The other player can claim the win."), never a mystery error.

If a game needs an explicit grace period, put it in the config (validated, copied into the match) and
use it on both sides: move while `now <= deadline + grace`, claim when `now > deadline + grace`. Never
add grace on only one side.

How long a transaction takes to land is not the headline number: plan around measured values
(`network-facts.md` (in the solana-game skill's references folder)), and never promise players a figure.

## Who may claim, and what happens

`claim_timeout` is open to anyone, because the result depends only on the match's state, never on who
calls. The caller gains nothing; the player who wasn't on the clock wins. If you ever want to pay
whoever cleans up stale matches, that's value: `game-economy`, fenced.

| Status when the deadline passes | `claim_timeout` gives |
|---|---|
| `Active` | a win to the player not on the clock; both records update |
| `Revealing`, exactly one secret in | a win to the player who revealed (not revealing forfeits) |
| `Revealing`, no secrets in | `Cancelled`, no records change |
| `WaitingForOpponent` | a refusal: nobody has joined, so nobody can win; the creator uses `cancel_match` |

`resign` ends an `Active` or `Revealing` match at once, and the other player wins.

## Stalling

A losing player who simply stops moving is the classic grief. Every state that waits on a person needs a
deadline or an exit: the turn timer in `Active`, the reveal timer in `Revealing`, `cancel_match` in
`WaitingForOpponent`. When you add a state, add its way out in the same change, with a test.

## Accessibility

Timers that forfeit shut out people using screen readers or switch access, and anyone whose wallet
prompt is slow. Keep defaults generous (turn-duel's turn timer defaults to 120 seconds), keep the
countdown visible, and warn before time runs out. Faster play can be a setting, not the default.

## Testing time

Tests move the clock instead of waiting. turn-duel's test helpers do it with `w.set_time(t)` and
`w.advance(seconds)` (in `programs/turn_duel/tests/common/mod.rs`), which read the Clock sysvar, set its
`unix_timestamp` and write it back. For every deadline:

| Test | Expect | turn-duel's version |
|---|---|---|
| move exactly at the deadline | accepted | inside `playing_after_the_deadline_is_rejected` |
| move one second after | `TurnExpired` | `playing_after_the_deadline_is_rejected` (security) |
| claim exactly at the deadline | `DeadlineNotReached` | `claiming_a_timeout_early_is_rejected` (security) |
| claim one second after | accepted, right winner, records updated | `timeout_gives_the_win_to_the_player_not_on_the_clock` (flows) |

A new timer gets the same four tests: the refusals go in `security.rs`, the rest wherever they fit.

## Not a game timer: blockhash expiry

Every transaction carries a recent blockhash that expires quickly (its lifetime is in
`network-facts.md` (in the solana-game skill's references folder); read `lastValidBlockHeight` from `getLatestBlockhash` live). That decides
whether a transaction is still fresh, nothing more: the kernel fetches a new blockhash right before the
wallet signs. Never use block heights or blockhash age to time a turn.

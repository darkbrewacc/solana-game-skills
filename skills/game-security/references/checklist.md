# Program checklist (fallback)

Fallback card · stack 2026.11 · checked 2026-11-29

Read this in step 3 of the review when solana-dev-skill isn't installed, and always for the game rows at
the end. When solana-dev-skill is installed, use its security reference for the first table instead:
it's longer and its team keeps it current. This card is the short version, not a replacement for it,
and not an audit.

For each new or changed instruction, go down both tables. "Look for" is what to find in the code;
"Attack test" names the test that proves it (`attack-tests.md` has the how-to). "Ships" means turn-duel's
`programs/turn_duel/tests/security.rs` already has one for its own instructions: copy its pattern for
yours.

Words: a **signer** is a key that signed this transaction. An **owner** is the program that controls an
account. A **PDA** is a save slot whose address comes from seeds; its **bump** is the extra seed byte
that makes the address valid, and the **canonical** bump is the one `find_program_address` returns (the
first valid one, counting down from 255). A **CPI** is one program calling another.

## Program checks

| # | Check | What goes wrong, in game terms | Look for | Attack test |
|---|---|---|---|---|
| 1 | Signer | Someone moves or claims for another player | The acting player is a `Signer<'info>` and the code compares that key with the stored role (`player_x`, `player_o`, `authority`). A public key passed as an argument proves nothing | a missing signature (`AccountNotSigner`); a third party playing (turn-duel ships both) |
| 2 | Owner and type | A fake save slot made by another program is believed | `Account<'info, T>` for program data (Anchor checks the owner and the type tag). Every `UncheckedAccount` or `AccountInfo` has a `/// CHECK:` note and a real check, like the `has_one` that pins `close_match`'s rent receiver | an account of the wrong type (ships: `AccountDiscriminatorMismatch`) |
| 3 | PDA seeds and canonical bump | Someone else's record, or a look-alike slot, is accepted | `seeds = [...]` on every PDA; `bump = <account>.bump`, stored at creation from `ctx.bumps`; never a bump from instruction arguments | someone else's `PlayerStats`; stats from another game (ships: `ConstraintSeeds`) |
| 4 | `has_one` and links | A match from another game, or settings changed by a stranger | `has_one = authority` on settings changes; each match re-derived from its own seeds (config, creator, id) on every call; records pinned by seeds built from the match's stored config and player keys | `update_config` and `set_paused` by a non-authority (ships) |
| 5 | Reinitialisation | A finished match starts again, or a record resets to zero | `init` only in the instruction that creates the account; no `init_if_needed` anywhere; every handler checks the status first | joining twice; registering twice; acting after the result (ships) |
| 6 | Closing: draining and revival | A deposit goes to the closer, a live match vanishes, or a closed match comes back | Anchor's `close = <payer>` only; no lamports moved by hand; closing allowed only in final states; the payer pinned with `has_one` | closing an active match; closing twice and reviving a closed match; closing into someone else's wallet (ships) |
| 7 | Safe arithmetic | A counter wraps round to zero, or to a huge number | `checked_add` and friends with an error, or `saturating_add` where failing would block the game (turn-duel's counters and deadlines saturate, so a match can always end); `overflow-checks = true` in the workspace release profile; `try_from` for narrowing casts | edge values (the largest settings, the last square, `u32::MAX` timers) |
| 8 | Arbitrary CPI | The program calls a fake program the attacker passed in | `Program<'info, T>` for every program account; no `invoke` on a program id taken from an argument. turn-duel calls only the System program, through Anchor's `init` | none needed while there are no other CPIs |
| 9 | Duplicate mutable accounts | The same account passed in two places, so one write silently wins | the pinned Anchor refuses the same writable account twice in one accounts struct (`ConstraintDuplicateMutableAccount`), and seeds keep the two records apart anyway. It doesn't cover read-only or `remaining_accounts` duplicates, so test it on every version | the same `PlayerStats` for both players (ships) |
| 10 | `remaining_accounts` | Unchecked extra accounts slip in | not used in v0.1 games. If ever used: check owner, address and type of each one | none while unused |
| 11 | `realloc` | A slot grows without its deposit, or keeps stale bytes | not used in v0.1 games (fixed-size accounts). If ever used: a payer, zeroed new space, rent re-checked | none while unused |
| 12 | Token vs Token-2022 | A token call on the wrong program fails, or a fee or hook changes what arrives | read the mint's owner program first, then pass that same token program; identify mints by address. Fenced in v0.1 | fenced: written with the module that adds tokens |

## Game checks (always, even with solana-dev-skill)

| # | Check | Look for | Attack test |
|---|---|---|---|
| G1 | Status first | each instruction requires the status it acts in, before anything else (turn-duel: a `constraint` with its own error) | the instruction in each status where it must fail (ships for play, resign, claim and reveal) |
| G2 | Role and turn | the signer is a player of this match, and it's their turn | playing out of turn; a third party playing, revealing or resigning (ships) |
| G3 | On-chain clock only | `now <= deadline` to act, `now > deadline` to claim; no slots, no client time | playing or revealing after the deadline; claiming a timeout early (ships) |
| G4 | Inputs in range | squares on the board; settings checked on init and on update | settings out of range (ships); a square off the board (rules vectors) |
| G5 | The program decides results | no instruction accepts a winner, a score or a result from a player | design check: name the code that computes each result |
| G6 | Settings authority and pause | only the authority changes settings; pause blocks new matches only | non-authority changes (ships); creating a match while paused (`flows.rs`) |
| G7 | Settings snapshot | a running match uses its own copied settings | change the settings mid-match; the match is unaffected (`flows.rs`) |
| G8 | Randomness | no slot hashes, blockhashes, clock or `Math.random` for anything of value | design check |
| G9 | Every wait has an exit | each state that waits on a person has a deadline or a cancel | a stalled match can always be ended |
| G10 | Value fence | no SOL or token transfers beyond account deposits and fees while `GAME.md` says `money: none` | the money check in `npm run check -- --full` |

A row that doesn't apply to an instruction gets "n/a" and a reason in the report, never silence.

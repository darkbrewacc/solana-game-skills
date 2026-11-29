# Bots, stuck matches and broken timeouts

Read this when you write or run bots, or when a match gets stuck or a timeout won't resolve. For
LiteSVM's own API, ask `solana-dev-skill`.

## What a bot is

A bot is a scripted player that signs with a test key and plays through the same generated client and
kernel rules as a real player. No shortcuts, no special access: if a bot can finish a match, the real
path works. Bots pick legal moves using the TypeScript rules in `src/rules/`, the same rules practice
mode uses.

## Running them

| Run | Where the chain is | Use it for |
|---|---|---|
| `npm run bots` | LiteSVM, inside the test process | the default: fast, needs no running chain |
| `npm run bots -- --rpc <local url>` | the running local chain | proving the real local stack, after `npm run chain` |

- `--rpc` accepts local URLs only (`clusters.local.knownRpcHostPatterns` in `stack.json`). Bots never
  play on devnet or mainnet in v0.1.
- `npm run check -- --quick` runs one bot match on LiteSVM; `npm run check -- --full` runs 20.
- `npm run bots -- --help` lists the options the template supports.

## What a bot match proves

A full match goes create → join → moves → an end state. A good bot run checks, along the way:
- every move the bot makes is legal, and every illegal move it tries on purpose fails with the right
  error (`NotYourTurn`, `CellTaken`, `OffBoard`);
- the end state is right: a line of `win_len` pieces wins, a full board is a draw;
- both players' stats change by exactly one win, loss or draw;
- `close_match` returns the rent to the player who paid it.

## Stuck matches

A match is stuck when it stops changing but isn't over. Look for these:

| Sign | What it usually means |
|---|---|
| Status `Active` or `Revealing`, the deadline has passed, and `claim_timeout` fails | the timeout rule is broken |
| Status `Active`, the board is full, no result | draw detection is broken |
| A line of `win_len` pieces is on the board, status still `Active` | win detection is broken (often a diagonal or an edge) |
| `move_count` stops rising while both bots still try to move | a turn or deadline bug, or the client is reading stale state |
| Status `WaitingForOpponent` and the creator can't cancel | the cancel rule is broken |
| A finished match can't be closed | the close rule is broken |
| The bot and the chain disagree about whose turn it is | the TypeScript rules and the program have drifted |

A stuck match is a bug in the rules, the program, the kernel or the wiring. Never fix it by changing
the bot so it "passes".
- Drift between the TypeScript rules and the program: run the parity vectors
  (`tests/vectors/rules.json`) and hand the fix to `game-programs`, which changes `rules.rs`,
  `src/rules/` and the vectors together.
- Anything else: `npm run explain`, then `fix-it`.

## Broken timeouts

Timeouts must work in both directions:
- before the deadline, `claim_timeout` fails with "The timer hasn't run out yet." (`DeadlineNotReached`);
- after the deadline in an `Active` match, it succeeds and the player who was **not** on the clock
  wins;
- in a `Revealing` match after the deadline: if exactly one secret is in, that player wins; if none,
  the match becomes `Cancelled` with no stats change;
- a move after the deadline fails with "Your turn timer ran out." (`TurnExpired`).

How to test without waiting:
- On LiteSVM, the test moves the chain's clock forward (LiteSVM can set the clock directly), so a
  timeout test takes milliseconds. Use this for the automated cases.
- On the local chain, set the turn length to its 15-second minimum in `game.config.json`, restart with
  `npm run chain`, and use a "lazy" bot that stops moving.
- Never shorten a deadline inside the program for testing.

## Writing a new bot

- Put it next to the existing bots, and use only the kernel and the generated client.
- Seed its random choices, so a failing match can be replayed exactly; print the seed on failure.
- Keep a lazy bot (stops moving, to test timeouts), a resigning bot, and a bot that tries illegal moves
  on purpose and expects each one to fail.
- Give every match a time limit and report it as stuck if it runs over, with the reason from the table
  above.
- Report in plain words: "20 of 20 matches finished: 9 X wins, 8 O wins, 3 draws", or "Match 7 stuck:
  the board is full but the status is still Active (seed 4127)".

## Bots in the game itself

"Play the bot on chain" has the bot join your match from a second burner. On the local chain it funds
itself by local airdrop; on devnet its burner needs a little test SOL from the host, like a guest.
Bots never hold real money, and a bot account never signs on mainnet.

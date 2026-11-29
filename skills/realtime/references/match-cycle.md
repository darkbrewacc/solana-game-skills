# The match cycle on a rollup

Read this before designing a rollup match flow, its cost model or its `AUTHORITY.md` rows. It maps
MagicBlock's delegate → play → commit → undelegate cycle onto game states, using turn-duel's match
statuses as the example. It says what happens when, and why; every SDK call comes from the
magicblock-dev-skill.

## States and steps

| Match status | Layer | Rollup step | Notes |
|---|---|---|---|
| `WaitingForOpponent` (lobby) | Solana | none | Create, join and cancel stay ordinary Solana transactions |
| `Active` begins | Solana → rollup | delegate the `Match` account | The session fee comes out of the delegation deposit, settled at undelegation |
| `Active` | rollup | moves | Fast, and free per transaction today; signed by a session key once that fence lifts, otherwise by the wallet |
| Round end (optional) | rollup, with a copy on Solana | commit | The first commit has no commit fee; later ones do, and without a delegated fee payer commits stop at 10 |
| `XWon`, `OWon`, `Draw` | rollup → Solana | commit and undelegate | Settle the result only |
| Stats and ladder | Solana | none | `PlayerStats` stay on Solana the whole time and update after undelegation |
| Closed | Solana | none | Close the match to return its rent |

Rules of thumb:
- Delegate only what changes during play (the match state). Keep the config, player records and anything
  of value on Solana.
- Commit results, not frames. Count the commits a match needs against the cap.
- Deadlines still come from the on-chain clock (a unix timestamp with a tolerance), never from slot
  counts. Ask the vendor skill how the clock behaves inside a rollup.
- Every stuck state needs a way out. Decide, with the magicblock-dev-skill, what happens if the rollup
  stalls mid-match or never undelegates, write the answer into `AUTHORITY.md`, and give it a test.

## Cost model

Fill this from live values, never from memory. Until a value has been read, keep the visible marked slot.

| Item | Per match | Where the value comes from |
|---|---|---|
| Delegation session | Cost to confirm | MagicBlock's pricing page (dated figures in `magicblock-facts.md`) |
| Commits after the first | Cost to confirm | The same page, times the commits the match needs |
| Base-layer transactions (create, join, stats, close) | Cost to confirm | `npm run cost -- --cluster devnet` |
| Rent deposits (refunded when accounts close) | Cost to confirm | `npm run cost -- --cluster devnet` |
| VRF, if used | Cost to confirm | Free inside a rollup; MagicBlock's pricing page for requests on Solana |

Never show players a price that hasn't been read live, and never promise one.

## Rows for `AUTHORITY.md`

game-architect owns the table's format; these are the rows a rollup adds.

| What | Who decides | Who holds it | Who can override it | Test that enforces it |
|---|---|---|---|---|
| Match state during play | The program, run by the rollup | The rollup, while delegated | The rollup operator, who can stall or reorder moves | A delegate-play-undelegate round trip; a stalled-rollup test |
| Final result | The program | Solana, after the commit | The upgrade authority | Commit and undelegate at the end of a match |
| Session grant (once the fence lifts) | The player's wallet | A V2 session token | The player; the grant's expiry | Expiry and scope tests |

## Risk page text

> During a match, moves are handled by a rollup run by MagicBlock, and the final result is saved on
> Solana. While the match runs, you are trusting that operator to handle moves fairly and on time.

When a secure-hardware (TEE) rollup is used, add: "This rollup runs inside secure hardware, so you are
also trusting that hardware."

## Questions for the magicblock-dev-skill

- With the pinned line, how do I delegate a match account, commit at the end of a round, and commit and
  undelegate when the match ends?
- What happens to a delegated account if the rollup stops responding, and how do players get it back?
- How does a delegated fee payer work, and how does it change the commit cap?
- Which endpoints belong to each cluster today?
- How do I request VRF with the const-identity API on the pinned line?
- How does Magic Router decide where a transaction goes?

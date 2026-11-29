# Account and rent: a save slot and its deposit

**In game terms:** an account is a save slot on the chain. To open one you leave a deposit, called
rent, and you get it back when the slot is closed.

## What it is

- An account holds some data (a board, a score), a balance in SOL, and the name of the program that
  owns it. Only the owning program can change its data.
- Every account must hold a minimum balance that depends on its size. That deposit is the *rent*. It
  isn't spent: closing the account returns it.
- The price per byte changed twice in 2026, and more cuts are planned, so never hardcode it.
  [Network facts](../network-facts.md) has today's formula and the call that reads it live.

## In your game

turn-duel uses three kinds of save slot:

| Account | Holds |
|---|---|
| `GameConfig` | The game's settings: board size, line length, turn time, and a pause switch for new matches |
| `PlayerStats` | One player's wins, losses and draws |
| `Match` | One match: the players, the board, whose turn it is and the deadline |

A finished or cancelled match can be closed, and its deposit goes back to the player who created it.

## Watch out

- Deposits come back; fees don't.
- `npm run cost` reads live rent and fees before anything is deployed, so the estimate is never out of
  date.
- Keep accounts small, and close the ones you're done with.

---
Previous: [Program](03-program.md) · Next: [PDA](05-pda.md) · [All cards](README.md)

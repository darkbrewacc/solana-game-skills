# Program: the rulebook on the chain

**In game terms:** a program is the rulebook that lives on the chain. Every move is checked against
it, and nobody can skip a rule, not even the game's creator, without changing the rulebook itself.

## What it is

- Code stored on the chain at an address, its *program ID*.
- It keeps no data of its own. The game's data lives in accounts (see
  [Account and rent](04-account-and-rent.md)).
- Whoever holds its *upgrade authority* can replace it. A program can also be made permanent.
- This package writes programs in Rust with Anchor, a framework that handles many safety checks for
  you. An *IDL* file describes the program's instructions, and the browser's client code is generated
  from it.

## In your game

- turn-duel's program, `turn_duel`, decides everything that matters: whose turn it is, whether a square
  is free, whether a timer ran out and who won.
- Practice mode runs the same rules in TypeScript. A shared set of test cases keeps the two rulebooks
  in step.
- Many changes need no new rulebook. Board size, line length and turn time are settings the program
  reads from a config account on the chain.
- New logic means rebuilding the program. Until you do, the game uses the prebuilt copy that ships
  with it, so you need no Rust.

## Watch out

- Whoever holds the upgrade authority can change the rules for everyone. Your game's `AUTHORITY.md`
  says who that is.
- Program changes always come with tests. Security tests can be added, never removed.

---
Previous: [Transaction](02-transaction.md) · Next: [Account and rent](04-account-and-rent.md) ·
[All cards](README.md)

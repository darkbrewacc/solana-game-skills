# Transaction: a saved move

**In game terms:** a transaction is a saved move. You sign it, the chain checks it against the
rulebook, and it is either saved in full or not at all.

## What it is

A transaction is a small signed message. It says:

- what to do: one or more *instructions*, such as "place a piece on this square";
- which accounts it reads and changes;
- who pays the fee, and who signs;
- a recent *blockhash*, a kind of timestamp that makes the transaction expire if it isn't sent soon.

It's all or nothing: if any part fails, nothing changes. A transaction that reaches a block and then
fails still pays its fee. How long a blockhash lasts and what fees cost both change over time; see
[network facts](../network-facts.md).

## In your game

- Every move in turn-duel is one transaction that calls the program's `play` instruction with your
  square.
- Before sending, the game *simulates* the transaction, a free dry run that catches mistakes before
  they cost anything.
- The game keeps a plain-English log of each transaction, and the move list that screen readers announce
  reuses it.

## Watch out

- If a player takes too long to approve, the blockhash expires and the move fails. Fetch a fresh
  blockhash right before the wallet signs.
- Transactions come in versions. The starter game sends version 0 on purpose and can read the newer
  version 1; you don't need to change this.

---
Previous: [Wallet](01-wallet.md) · Next: [Program](03-program.md) · [All cards](README.md)

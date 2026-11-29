# Fees: the cost of saving a move

**In game terms:** every saved move costs a tiny fee, paid in SOL by whoever signs as the payer. The
deposit for a save slot is different: it comes back, and fees don't.

## What it is

- A **base fee** for each signature on the transaction.
- An optional **priority fee**, to get ahead when the network is busy.
- A transaction that reaches a block and then fails **still pays**. One rejected before that, for
  example because its blockhash expired or the payer couldn't cover the fee, pays nothing.
- The exact amounts, and how priority fees work for each transaction version, are in
  [network facts](../network-facts.md), with the call that reads them live.

## In your game

- On the local test chain, fees are paid in fake SOL that each test wallet gets for free.
- On devnet, they're paid in test SOL. Your deploy wallet needs some, and you fund your friends' guest
  wallets.
- `npm run cost` shows the live cost of deploying before you spend anything.

## Watch out

- "Gasless" games still pay fees; someone else pays them, a *sponsor*. Sponsoring is a later module.
- Set a compute limit on every transaction. On the version 0 transactions the starter game sends, a
  priority fee is charged on the limit you ask for, not on what the move used; the newer version 1
  transactions fail without a limit.
- Plan the game's pace around the confirmation times people actually measure, not the headline speed.

---
Previous: [Devnet vs mainnet](06-devnet-vs-mainnet.md) · Next: [Randomness](08-randomness.md) ·
[All cards](README.md)

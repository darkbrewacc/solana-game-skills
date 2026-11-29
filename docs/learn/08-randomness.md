# Randomness: dice nobody can load

**In game terms:** a fair game needs dice nobody can load. On a blockchain, that's harder than it
sounds.

## What goes wrong

- **Chain data isn't random.** Slot hashes, blockhashes and timestamps are known in advance or can be
  nudged by whoever produces the block.
- **The player's device isn't neutral.** `Math.random()` in the browser runs on the player's own
  machine, which they control.
- **Moves can be retried.** A player can keep trying until a lucky result comes up. In 2021 an attacker
  kept minting and cancelling until a rare Meebit came out (see
  [famous games](../famous-games.md#5-never-use-chain-data-as-randomness)).

## What works

| Method | How it works | Good for |
|---|---|---|
| Commit-reveal | Each player locks in a hidden secret, then reveals it; the result mixes all the secrets | Two-player games: coin flips, simultaneous moves |
| VRF (verifiable random function) | A provider returns a random number with a proof that anyone can check | Loot, maps, hatching; needs a provider |
| A seed committed in advance | The operator publishes a fingerprint of the seed before play and reveals the seed afterwards | Daily puzzles, single-player runs |

## In your game

turn-duel's optional coin-flip start uses commit-reveal (see [Commit-reveal](09-commit-reveal.md)).
Nothing else in it is random. VRF comes with later modules; today the MagicBlock dev skill covers it.

## Watch out

Never use chain data or `Math.random()` for anything of value: a prize, a rare item, or who goes first
in a ranked match.

---
Previous: [Fees](07-fees.md) · Next: [Commit-reveal](09-commit-reveal.md) · [All cards](README.md)

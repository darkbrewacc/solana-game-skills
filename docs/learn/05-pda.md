# PDA: a save slot the rulebook owns

**In game terms:** a PDA (program derived address) is a save slot whose address comes from a recipe,
such as "match + player + match number". The rulebook can always find it again, and only the rulebook
can sign for it.

## What it is

- An address worked out from *seeds* (words and keys you choose) plus the program ID.
- No private key exists for it, so no person can sign for it. The program signs on its behalf.
- Anyone can compute the same address from the same seeds. That's how the game finds a player's stats
  without keeping a list.

## In your game

| Save slot | Recipe (seeds) |
|---|---|
| `GameConfig` | "config" + the game master's key (the one allowed to change settings) + the game's short name |
| `PlayerStats` | "player" + the config's address + the player's key |
| `Match` | "match" + the config's address + player X's key + the match number |

Each account also stores a small number called the *bump*, which makes the address valid, so the
program uses the same one every time.

## Watch out

- Put whatever makes a slot unique into its recipe. Leave the player's key out, and two players would
  fight over one slot.
- The program checks every account it's given against its recipe, so nobody can pass in someone else's
  stats. A security test checks this.

---
Previous: [Account and rent](04-account-and-rent.md) · Next: [Devnet vs mainnet](06-devnet-vs-mainnet.md) ·
[All cards](README.md)

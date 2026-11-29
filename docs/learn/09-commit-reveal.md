# Commit-reveal: sealed envelopes

**In game terms:** each player writes a choice on a card, seals it in an envelope and puts it on the
table. When both envelopes are down, they open them. Nobody can change their card after seeing the
other one.

## How it works

1. **Commit.** Each player picks a secret (a long random number) and sends only its *hash*, a fingerprint
   that can't be turned back into the secret. Everyone can see the hash; nobody can work out the secret.
2. **Reveal.** Once both have committed, each player sends their secret. The program hashes it again and
   checks that it matches the commitment.
3. **Result.** The program combines both secrets. Neither player could steer the result, because each
   committed before seeing the other's secret.

## In your game

turn-duel's coin-flip start (a setting in the game's config) works exactly like this:

- Each commitment is the hash of the secret plus the match's address plus the player's address, so a
  reveal can't be copied into another match.
- When both secrets are in, the first mover comes from both secrets together.
- Stalling has a cost. If the reveal timer runs out with only one secret in, that player wins; with
  none, the match is cancelled.
- Security tests cover a wrong secret, a second reveal by the same player, and replaying a reveal from
  another match.

## Watch out

- The secret must be truly random and new for every match.
- Not revealing must cost something, or a losing player just walks away.
- Commit-reveal hides a choice only until the reveal. It can't keep a hand of cards secret for a whole
  match, because everything on the chain is public.

---
Previous: [Randomness](08-randomness.md) · Next: [Rollups](10-rollups.md) · [All cards](README.md)

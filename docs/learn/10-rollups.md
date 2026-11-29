# Rollups: a fast side table

**In game terms:** for a fast game, players move to a side table where moves are instant, play there,
and carry the final result back to the main table. That side table is a rollup.

## What it is

An *ephemeral rollup* (MagicBlock's is the one this package follows) works in a cycle:

1. **Delegate.** The game's accounts are handed to the rollup for a session.
2. **Play.** Moves run on the rollup, fast and without base-layer fees.
3. **Commit.** The state is written back to Solana, during the session or at its end.
4. **Undelegate.** The accounts return to Solana.

During a session, players trust the rollup's operator to run it honestly.

## When you need one

- Real-time games, with many updates a second, don't fit the base layer: every move there pays a fee
  and lands in shared, public state (see [network facts](../network-facts.md#what-this-means-for-a-game)).
- Turn-based games, like the starter game, don't need one.

## In this package

v0.1 has guidance only. The `realtime` skill explains when a game truly needs a rollup and what it
costs, and there is no real-time template yet. The tested version line and dated fee notes are in the
`magicblock` profile in [stack.json](../../skills/solana-game/stack.json), and the MagicBlock dev skill
is the reference for its API.

## Watch out

- Sessions and commits cost SOL. Read the current fees before you plan.
- Use the version pinned in stack.json. An unpinned install picks a newer line that doesn't work on
  every cluster yet.
- MagicBlock's older BOLT ECS framework is deprecated; don't start new games on it.

---
Previous: [Commit-reveal](09-commit-reveal.md) · Next: [NFTs and badges](11-nfts-and-badges.md) ·
[All cards](README.md)

---
description: Is my game OK and safe right now? Runs the quick check, or the full one when you ask for full.
argument-hint: "[full]"
disable-model-invocation: true
---

# Check

What the player asked for (it may be empty): $ARGUMENTS

1. Load the `solana-game` and `playtest` skills (`solana-games:solana-game`, `solana-games:playtest`). For the full check, also load `game-security`. Follow the house rules.
2. Find the game folder: the nearest folder at or above this one that has a `.solana-game/` folder.
3. From the game folder, run `npm run check -- --quick`. If the player asked for the full check, run `npm run check -- --full` instead. Run `npm run check -- --readiness` only when they ask about launch readiness; it only reads.
4. Reply with one plain summary: passed or not, then one sentence per failure with the next step. Never call the game done, working or safe when the check failed or did not run.
5. Never delete, skip or loosen a test or a guard to make the check pass. On a failure, offer `/solana-games:fix`.

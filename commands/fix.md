---
description: Explain the last failure in one plain sentence, apply the safe fix, then re-run the quick check.
argument-hint: "[what went wrong, optional]"
disable-model-invocation: true
---

# Fix

What the player says went wrong (it may be empty): $ARGUMENTS

1. Load the `solana-game` and `fix-it` skills (`solana-games:solana-game`, `solana-games:fix-it`) and follow the house rules.
2. Find the game folder and collect the last failure: the failing command and its output in this conversation, the `failures` list in `.solana-game/last-check.json`, the dev-server and chain logs that `.solana-game/run.json` points to, and the browser console if you have a browser tool.
3. From the game folder, run the failing command again piped into the explainer, `<failing command> 2>&1 | node scripts/explain-error.mjs --json`, or save the output to a file and run `node scripts/explain-error.mjs --file <saved output> --json`. It matches `scripts/errors.json`, never prints the text it was given, and says whether the fix is safe to run on its own. Exit code 3 means nothing matched.
4. Apply the fix only when it is safe, local and reversible. Installs, sign-ins and anything that spends money need one itemised yes first. Never weaken a guard, or delete, skip or loosen a test, to get a green result: fix the code.
5. Re-run `npm run check -- --quick`.
6. Reply in two plain sentences: what broke, then what you did and the check result. If nothing in the catalogue matches, say honestly what you tried. Keep the game playable: fall back to practice mode, or offer to restore a checkpoint (`npm run checkpoint -- list`); restoring never deletes history.

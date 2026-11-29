---
description: Check this computer for what your game needs and print exact fixes. Installs nothing without your yes.
argument-hint: "[full]"
disable-model-invocation: true
---

# Doctor

What the player asked for (it may be empty): $ARGUMENTS

1. Load the `solana-game` skill (`solana-games:solana-game`) and follow its house rules.
2. Run `node "${CLAUDE_PLUGIN_ROOT}/skills/solana-game/scripts/doctor.mjs"`. Add `--full` when the player asked for the full check. Add `--json` when you need to read the results.
3. Explain the result in one or two plain sentences: what is ready, what is missing, and what that blocks. Practice mode needs only Node and git; the local test chain needs Surfpool; changing the rulebook (the program) needs the full toolchain.
4. If something is missing, show doctor's exact fix commands and their official sources as one itemised list, with what each one is for and its size or install time when doctor gives it. Ask once. Install only after a clear yes to that list, and only the pinned versions from `stack.json`. Nothing gets installed globally without that yes. Never use Homebrew's `solana` or a floating "stable" installer, and never pipe a download into a shell without showing the command first.
5. After any install, run doctor again and report the result in one sentence.

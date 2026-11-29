---
description: Do the next step for your game, from practice to a local test chain, your own rules, a devnet link, launch checks.
disable-model-invocation: true
---

# Next step

1. Load the `solana-game` skill (`solana-games:solana-game`) and follow its house rules.
2. Find the game folder: the nearest folder at or above this one that has a `.solana-game/` folder. If there is none, look for `~/Games/*/.solana-game/` and offer to continue the most recently changed game (one question, with that game as the default). With no games at all, offer `/solana-games:new`.
3. Read `.solana-game/state.json`. Its `milestone` is the furthest step finished, on this ladder: `practice` → `local-chain` → `your-rules` → `devnet-share` → `launch-readiness`. The next one up is the step to do.
4. Read the skill's milestone guide, `${CLAUDE_PLUGIN_ROOT}/skills/solana-game/references/milestones.md`, for that step's exact commands, its "done when", its fallbacks and the one question you may ask (always with a default).
5. Explain the step in two plain lines, then do it, handing to the skill that owns it: `local-chain` to `playtest`, `your-rules` to `game-programs`, `devnet-share` to `ship` (the same flow as `/solana-games:share`), and `launch-readiness` to `ship` (`npm run check -- --readiness`, which only reads).
6. `local-chain` and `devnet-share` need a session running inside the game folder, so the game's own safety rules are on. If this session is elsewhere, ask the person to open one there first.
7. Installs and first downloads (Surfpool, the toolchain, devnet-pow), sign-ins and spending each need one itemised yes first.
8. When the step's "done when" holds, set `milestone` in `.solana-game/state.json` and on the milestone line of `GAME.md`, then save a checkpoint: `npm run checkpoint -- save "<step>"`.
9. If a step fails, the game stays playable in practice mode. Say what happened in one sentence and offer `/solana-games:fix`.
10. After `launch-readiness` there is no next step in this version. Say so plainly: a mainnet launch is a script the person runs in their own terminal, and that module isn't in this version yet.

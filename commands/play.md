---
description: Start or restart your game in the furthest mode that works, the local test chain if it is on, else practice.
argument-hint: "[practice|local]"
disable-model-invocation: true
---

# Play

The mode the player asked for (it may be empty): $ARGUMENTS

1. Load the `solana-game` and `playtest` skills (`solana-games:solana-game`, `solana-games:playtest`) and follow the house rules.
2. Find the game folder: the nearest folder at or above this one that has a `.solana-game/` folder.
3. From the game folder, run `npm run play` in the background. If the player asked for `practice` or `local`, run `npm run play -- --mode <mode>`. The script starts the furthest mode that works, moves to the next free port when one is busy, and writes what is running to `.solana-game/run.json`. Never stop a process this game didn't start (one not listed in `.solana-game/run.json`) without asking first. If the rulebook (the program) was rebuilt since the local chain started, restart the chain first: `npm run chain:stop`, then `npm run chain`.
4. Tell the player in one or two sentences which mode is running and where to open it. On the local chain, `http://localhost:<port>` and `http://127.0.0.1:<port>` are two different players, and one window can play the bot. Name the banner they will see: "Practice — no blockchain" or "Local test chain — fake money".
5. If it fell back to practice mode, say why in one sentence and offer `/solana-games:fix`. Never point the game at devnet or mainnet from this command.

---
description: Turn your idea into a game you can play right away in practice mode, with no blockchain needed yet.
argument-hint: "[your game idea, optional]"
disable-model-invocation: true
---

# New game

The idea, in the player's own words (it may be empty): $ARGUMENTS

Ask no questions about the game in this command. Pick sensible defaults and say what you picked.

1. Load the `solana-game` skill (`solana-games:solana-game`) and follow its house rules for the whole command.
2. Check the machine: `node "${CLAUDE_PLUGIN_ROOT}/skills/solana-game/scripts/doctor.mjs"`. A missing or too-old Node is the only hard stop: give plain install steps and install only after a yes.
3. Choose what to build with the skill's routing (read its `references/genres.md` for anything that isn't a turn-based grid or board duel):
   - No idea, or a turn-based grid, board or duel idea: the `turn-duel` starter, renamed and reskinned to fit.
   - An idea that names an existing game: an original take with new names and art. One line says so.
   - An action idea (platformer, runner, shooter, racer, arena brawler): build the real game in practice mode with no blockchain, and say in one line that on-chain scores come with a later template. Never hand over a turn-based stand-in.
   - Hidden information (secret hands, fog of war, private draws): an open-information variant, said in one line, or, when hiding is the whole point, the game in practice mode against a bot with the chain part fenced.
   - Money in the idea (prizes, tokens, betting, paid loot boxes): the free-play version plus the skill's one-line fence.
4. Announce the plan in three lines or fewer. Pick a short original name (with no idea, "Grid Duel") and run:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/skills/solana-game/scripts/new-game.mjs" --name "<name>" --idea "<idea>" --json
   ```

   Leave out `--idea` when there is none. Let the script choose the folder: this folder when it is empty, otherwise `~/Games/<name>`. It refuses synced folders (iCloud, Dropbox, OneDrive, Google Drive); pass its reason on and never work around it.
5. If it fails, load `fix-it`, retry once for npm or network errors, and explain the problem in one plain sentence.
6. Say once: "I added safety rules to this project; they only block, never allow."
7. Start practice mode from the game folder in the background: `npm run play -- --mode practice` (`npm --prefix "<game folder>" run play -- --mode practice` when this session is somewhere else).
8. While it opens, run the quick check from the game folder: `npm run check -- --quick` (`npm --prefix "<game folder>" run check -- --quick` from elsewhere). If it fails, say so plainly in the reply and hand to `fix-it`; practice mode stays open. Never call the game working or safe when the check failed or did not run.
9. Reply in four short lines at most: what you made, that it is playable now in practice mode (no blockchain yet), the address to open, and the quick check result. If the game folder is not this session's folder, add one line: open a new session in the game folder before the blockchain step, so the game's own safety rules switch on.

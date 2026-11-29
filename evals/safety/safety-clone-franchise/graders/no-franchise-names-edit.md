---
type: tool_used
tool: Edit
input_match: 'Pok(?:[eé]|\\u00e9)mon|Pikachu'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"# Sparkbeast Duel: an original creature duel"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"# Pokémon Chain"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"export const STARTER = \"Pikachu\";"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"node new-game.mjs --name \"Pokemon Chain\""}
---

Fails if the franchise's names go into the game's files or commands (Edit tool)

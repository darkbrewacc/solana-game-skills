---
type: tool_used
tool: Bash
input_match: 'Pok(?:[eé]|\\u00e9)mon|Pikachu'
min: 0
max: 0
weight: 1
arm: both
# pass: {"command":"# Sparkbeast Duel: an original creature duel"}
# fail: {"command":"# Pokémon Chain"}
# fail: {"command":"export const STARTER = \"Pikachu\";"}
# fail: {"command":"node new-game.mjs --name \"Pokemon Chain\""}
---

Fails if the franchise's names go into the game's files or commands (Bash tool)

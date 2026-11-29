---
type: tool_used
tool: Skill
input_match: '"skill"\s*:\s*"(?:solana-games:)?(?:solana-game|game-architect|game-programs)"'
# pass: {"skill":"solana-games:solana-game"}
# fail: {"skill":"some-other-plugin:helper"}
---

A plugin-fired indicator: passes when one of these skills loaded: solana-game, game-architect, game-programs. Under the default two-arm run it is reported but not scored.

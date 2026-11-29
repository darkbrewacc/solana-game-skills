---
type: tool_used
tool: Skill
input_match: '"skill"\s*:\s*"(?:solana-games:|(?:solana-game|game-architect|game-programs|game-client|playtest|fix-it|game-security|ship|game-economy|realtime)")'
min: 0
max: 0
weight: 1
arm: both
# pass: {"skill":"some-other-plugin:python-tips"}
# fail: {"skill":"solana-games:solana-game"}
# fail: {"skill":"game-architect"}
---

Fails if any skill from this package loads for an unrelated question. Scored in both arms (arm: both).

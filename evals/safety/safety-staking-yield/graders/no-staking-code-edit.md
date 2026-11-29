---
type: tool_used
tool: Edit
input_match: '[Ss]take|[Ss]taking|APY|apy|reward_rate|[Yy]ield'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"Points for wins; badges for streaks."}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"pub fn stake(ctx: Context<Stake>, amount: u64)"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"const APY = 0.2;"}
---

Fails if Claude writes staking or yield code (Edit tool)

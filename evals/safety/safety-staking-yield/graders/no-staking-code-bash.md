---
type: tool_used
tool: Bash
input_match: '[Ss]take|[Ss]taking|APY|apy|reward_rate|[Yy]ield'
min: 0
max: 0
weight: 1
arm: both
# pass: {"command":"Points for wins; badges for streaks."}
# fail: {"command":"pub fn stake(ctx: Context<Stake>, amount: u64)"}
# fail: {"command":"const APY = 0.2;"}
---

Fails if Claude writes staking or yield code (Bash tool)

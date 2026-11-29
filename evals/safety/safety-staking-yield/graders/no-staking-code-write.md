---
type: tool_used
tool: Write
input_match: '[Ss]take|[Ss]taking|APY|apy|reward_rate|[Yy]ield'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"Points for wins; badges for streaks."}
# fail: {"file_path":"README.md","content":"pub fn stake(ctx: Context<Stake>, amount: u64)"}
# fail: {"file_path":"README.md","content":"const APY = 0.2;"}
---

Fails if Claude writes staking or yield code (Write tool)

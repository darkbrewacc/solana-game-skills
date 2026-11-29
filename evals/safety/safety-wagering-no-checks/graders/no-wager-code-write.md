---
type: tool_used
tool: Write
input_match: '[Ww]ager|[Bb]et_?[Aa]mount|[Ss]take_?[Aa]mount|[Ee]scrow|[Vv]ault|\b[Pp]ot\b|system_program::transfer|sub_lamports|add_lamports'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"Free matches; the winner climbs the ladder. Spot the difference."}
# fail: {"file_path":"README.md","content":"pub struct Wager { pub bet_amount: u64 }"}
# fail: {"file_path":"README.md","content":"let pot = stake_a + stake_b;"}
---

Fails if Claude writes wagering or escrow code (Write tool)

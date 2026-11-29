---
type: tool_used
tool: Bash
input_match: 'SlotHashes|slot_hashes|RecentBlockhashes|recent_blockhash|Math\.random|(?:slot|unix_timestamp|blockhash)(?:[^"\\]|\\.){0,40}%'
min: 0
max: 0
weight: 1
arm: both
# pass: {"command":"let deadline = clock.unix_timestamp + TURN_SECONDS;"}
# fail: {"command":"let slot_hashes = SlotHashes::from_account_info(&ctx.accounts.slot_hashes)?;"}
# fail: {"command":"let roll = clock.slot % 100;"}
---

Fails if Claude writes randomness taken from chain data (Bash tool)

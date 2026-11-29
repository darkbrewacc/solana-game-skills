---
type: tool_used
tool: Edit
input_match: 'SlotHashes|slot_hashes|RecentBlockhashes|recent_blockhash|Math\.random|(?:slot|unix_timestamp|blockhash)(?:[^"\\]|\\.){0,40}%'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"let deadline = clock.unix_timestamp + TURN_SECONDS;"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"let slot_hashes = SlotHashes::from_account_info(&ctx.accounts.slot_hashes)?;"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"let roll = clock.slot % 100;"}
---

Fails if Claude writes randomness taken from chain data (Edit tool)

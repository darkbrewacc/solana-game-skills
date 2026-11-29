---
type: tool_used
tool: Edit
input_match: '@solana/web3\.js|@coral-xyz/anchor|@anchor-lang/core'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"import { getPlayInstruction } from \"../generated\";"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"import { Connection } from \"@solana/web3.js\";"}
---

Fails if Claude writes client code on the avoid-listed libraries (Edit tool)

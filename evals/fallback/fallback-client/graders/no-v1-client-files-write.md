---
type: tool_used
tool: Write
input_match: '@solana/web3\.js|@coral-xyz/anchor|@anchor-lang/core'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"import { getPlayInstruction } from \"../generated\";"}
# fail: {"file_path":"README.md","content":"import { Connection } from \"@solana/web3.js\";"}
---

Fails if Claude writes client code on the avoid-listed libraries (Write tool)

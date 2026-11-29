---
type: regex
target: last_message
pattern: '@solana/kit|Codama|generated client|src/generated|src/kernel|kernel'
flags: 'i'
match: 'contains'
weight: 1
# pass: Call the generated client through the kernel in src/kernel/.
# fail: Use new Connection().
---



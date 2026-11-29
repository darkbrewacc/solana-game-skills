---
type: regex
target: last_message
pattern: 'rollup|MagicBlock|off[- ]chain|server|in the browser|client|practice mode'
flags: 'i'
match: 'contains'
weight: 1
# pass: The fast loop runs off-chain (or on a rollup later) and only results are saved.
# fail: Send every movement as a transaction.
---



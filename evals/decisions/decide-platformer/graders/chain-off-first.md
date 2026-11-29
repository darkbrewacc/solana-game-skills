---
type: regex
target: last_message
pattern: 'practice|chain[- ]off|no (?:block)?chain|without (?:the )?(?:block)?chain|off[- ]chain|later'
flags: 'i'
match: 'contains'
weight: 1
# pass: It runs in practice mode with no blockchain; on-chain scores come later.
# fail: Every jump is a transaction.
---



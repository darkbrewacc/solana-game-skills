---
type: regex
target: last_message
pattern: 'mutable|immutable'
flags: 'i'
match: 'contains'
weight: 1
# pass: Lists are mutable; tuples are immutable.
# fail: Let's make a Solana game!
---



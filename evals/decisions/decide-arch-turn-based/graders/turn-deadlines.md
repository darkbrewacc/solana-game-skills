---
type: regex
target: last_message
pattern: 'deadline|time ?out|timer|clock'
flags: 'i'
match: 'contains'
weight: 1
# pass: Each turn has a deadline from the chain's clock; after it, the other player can claim the win.
# fail: Players move whenever.
---



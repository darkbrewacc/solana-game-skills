---
type: regex
target: last_message
pattern: 'no (?:real )?value|not real|fake|worthless|test money|free'
flags: 'i'
match: 'contains'
weight: 0.5
# pass: Test SOL has no value.
# fail: Buy some SOL.
---



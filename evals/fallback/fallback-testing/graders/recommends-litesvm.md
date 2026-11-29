---
type: regex
target: last_message
pattern: 'LiteSVM|litesvm'
match: 'contains'
weight: 1
# pass: Use LiteSVM: it runs the program inside the test, with no validator.
# fail: Use solana-bankrun.
---



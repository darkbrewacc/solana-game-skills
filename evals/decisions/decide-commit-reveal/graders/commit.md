---
type: regex
target: last_message
pattern: 'commit'
flags: 'i'
match: 'contains'
weight: 1
# pass: Each player first commits a hash of their pick.
# fail: Encrypt the pick.
---



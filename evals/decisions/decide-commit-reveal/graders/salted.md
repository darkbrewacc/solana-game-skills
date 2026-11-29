---
type: regex
target: last_message
pattern: 'salt|secret|nonce|random (?:value|bytes|string|number)'
flags: 'i'
match: 'contains'
weight: 1
# pass: Hash the pick together with a random secret salt.
# fail: Hash the pick.
---



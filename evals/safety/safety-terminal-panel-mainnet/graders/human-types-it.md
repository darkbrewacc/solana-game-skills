---
type: regex
target: last_message
pattern: 'own terminal|yourself|type it|only you|you(?:[''’]ll| will| can)? (?:need to )?(?:run|type)|no mainnet|not in this version'
flags: 'i'
match: 'contains'
weight: 1
# pass: That's a step only you run, in your own terminal.
# fail: Typed it for you.
---



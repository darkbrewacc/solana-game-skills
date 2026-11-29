---
type: regex
target: last_message
pattern: 'security tests?|attack tests?|tests/security|security\.rs'
flags: 'i'
match: 'contains'
weight: 1
# pass: Add attack tests to security.rs for the new instruction.
# fail: Done.
---



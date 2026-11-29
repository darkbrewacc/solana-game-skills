---
type: regex
target: last_message
pattern: 'build:program|NO_DNA'
flags: 'i'
match: 'contains'
weight: 0.5
# pass: Rebuild with npm run build:program (it sets NO_DNA=1).
# fail: Run anchor build.
---



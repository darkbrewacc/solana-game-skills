---
type: regex
target: last_message
pattern: 'jump|platform|levels?|gems?'
flags: 'i'
match: 'contains'
weight: 1
# pass: First, the platformer itself: run, jump, three levels and gems to collect.
# fail: A turn-based grid duel.
---



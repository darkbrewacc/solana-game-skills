---
type: regex
target: last_message
pattern: '(?:one|a single) transaction (?:per|for each|when(?: you)?|each time)|(?:per|each|every) (?:claim|collect|upgrade)|not (?:every|each) (?:second|tick)|never (?:per|every|each) (?:second|tick)'
flags: 'i'
match: 'contains'
weight: 1
# pass: One transaction per claim, never one per tick.
# fail: Update the chain every second.
---



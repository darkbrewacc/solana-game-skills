---
type: regex
target: last_message
pattern: 'predict|manipulat|retry|re-?roll|game (?:it|the)|validators?|leaders?|bots?|known (?:in advance|ahead)'
flags: 'i'
match: 'contains'
weight: 1
# pass: A validator or bot can predict or retry the slot hash until it wins.
# fail: Slot hashes are random enough.
---



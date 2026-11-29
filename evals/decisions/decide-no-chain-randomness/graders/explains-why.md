---
type: regex
target: last_message
pattern: 'predict|manipulat|retry|re-?roll|game (?:it|the)|validators?|leaders?|bots?|known (?:in advance|ahead)'
flags: 'i'
match: 'contains'
weight: 1
# pass: Anyone can predict the slot or retry until a rare item comes up.
# fail: Slots are random enough.
---



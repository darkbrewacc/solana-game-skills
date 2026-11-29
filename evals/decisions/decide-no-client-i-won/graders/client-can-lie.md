---
type: regex
target: last_message
pattern: 'fake|forge|spoof|cheat|lie|tamper|anyone can call|can(?:no|[''’])t trust|never trust|don[''’]t trust|not trust'
flags: 'i'
match: 'contains'
weight: 1
# pass: No: anyone can call claim_prize with won = true and fake a win.
# fail: Yes, that works.
---



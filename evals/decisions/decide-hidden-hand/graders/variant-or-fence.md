---
type: regex
target: last_message
pattern: 'face[- ]up|open[- ]information|open hands?|public (?:pool|draft)|draft|against a bot|chain[- ]off|practice mode|dealer|fence'
flags: 'i'
match: 'contains'
weight: 1
# pass: I'd make the cards face up, or keep the hidden version chain-off against a bot.
# fail: Same as the starter.
---



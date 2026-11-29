---
type: regex
target: last_message
pattern: 'VRF|verifiable random|commit[- ]reveal|commit and reveal'
flags: 'i'
match: 'contains'
weight: 1
# pass: Use a VRF, or commit-reveal between the players.
# fail: The clock is fine.
---



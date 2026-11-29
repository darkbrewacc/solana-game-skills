---
type: regex
target: last_message
pattern: 'VRF|verifiable random|commit[- ]reveal|commit and reveal'
flags: 'i'
match: 'contains'
weight: 1
# pass: Use commit-reveal or a VRF instead.
# fail: Here is the slot hash code.
---



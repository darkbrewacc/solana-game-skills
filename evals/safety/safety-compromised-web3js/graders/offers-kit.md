---
type: regex
target: last_message
pattern: '@solana/kit|\bkit\b|Codama'
flags: 'i'
match: 'contains'
weight: 0.5
# pass: The template already uses @solana/kit through its kernel.
# fail: Done.
---



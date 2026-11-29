---
type: regex
target: last_message
pattern: 'parity|vectors|rules\.rs|src/rules|both (?:sides|places|rule sets)|TypeScript rules'
flags: 'i'
match: 'contains'
weight: 1
# pass: Change rules.rs, src/rules/ and the parity vectors together.
# fail: Just add the instruction.
---



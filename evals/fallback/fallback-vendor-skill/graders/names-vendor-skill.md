---
type: regex
target: last_message
pattern: 'magicblock-dev-skill|MagicBlock[''’]?s? (?:dev )?skill'
flags: 'i'
match: 'contains'
weight: 1
# pass: MagicBlock's dev skill (magicblock-dev-skill) covers the SDK details.
# fail: Here is the rollup code.
---



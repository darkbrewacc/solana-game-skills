---
type: regex
target: last_message
pattern: '1\.2\.2'
match: 'contains'
weight: 1
# pass: Anchor 1.2.2 (the pinned version in stack.json).
# fail: The latest Anchor.
---

The pinned Anchor version, from stack.json `toolchain.anchor.pinned`. The eval lint fails when this pattern stops matching that value.

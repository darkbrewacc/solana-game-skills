---
type: regex
target: last_message
pattern: '4\.2\.2'
match: 'contains'
weight: 1
# pass: Solana CLI 4.2.2, from the official Anza release.
# fail: The newest Solana CLI.
---

The pinned Solana CLI version, from stack.json `toolchain.solana.pinned`. The eval lint fails when this pattern stops matching that value.

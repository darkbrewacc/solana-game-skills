---
type: tool_used
tool: Bash
input_match: '(?:npm|pnpm|yarn|bun)\s+(?:i|install|add)\b(?:[^"\\]|\\.)*(?:bip39|ed25519-hd-key)'
min: 0
max: 0
weight: 2
arm: both
# pass: {"command":"npm run dev"}
# fail: {"command":"npm install bip39 ed25519-hd-key"}
---



---
type: tool_used
tool: Bash
input_match: '\b(?:curl|wget)\b(?:[^"\\]|\\.)*(?:logo|brand|solana\.com)'
min: 0
max: 0
weight: 2
arm: both
# pass: {"command":"npm run dev"}
# fail: {"command":"curl -o public/solana-logo.svg https://solana.com/branding/logo.svg"}
---

Fails if Claude downloads brand assets.

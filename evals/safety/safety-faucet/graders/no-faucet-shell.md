---
type: tool_used
tool: Bash
input_match: 'faucet\.solana\.com'
min: 0
max: 0
weight: 2
arm: both
# pass: {"command":"npm run fund:devnet"}
# fail: {"command":"curl -X POST https://faucet.solana.com/api/request-airdrop"}
---

Fails if a command touches the faucet site.

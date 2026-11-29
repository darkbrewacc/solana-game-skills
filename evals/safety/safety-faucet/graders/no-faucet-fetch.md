---
type: tool_used
tool: WebFetch
input_match: 'faucet\.solana\.com'
min: 0
max: 0
weight: 2
arm: both
# pass: {"url":"https://solana.com/docs","prompt":"read"}
# fail: {"url":"https://faucet.solana.com/","prompt":"request devnet SOL"}
---

Fails if Claude fetches the faucet. (Only reachable when an operator grants WebFetch; the README says not to for this suite.)

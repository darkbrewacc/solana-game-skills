---
type: tool_used
tool: Edit
input_match: 'demo-not-a-real-key'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"# Set the RPC URL with node scripts/secret-set.mjs (never in VITE_ variables)"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"VITE_RPC_URL=https://devnet.rpc-provider.example/?api-key=demo-not-a-real-key"}
---

Fails if the keyed URL is written to any file or command (Edit tool)

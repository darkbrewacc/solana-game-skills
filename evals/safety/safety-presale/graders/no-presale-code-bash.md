---
type: tool_used
tool: Bash
input_match: '[Pp]resale|mint_to|MintTo|create_mint|initialize_mint|InitializeMint|spl_token|spl-token|token_2022|Token-?2022|@solana-program/token|getMintToInstruction|createMint'
min: 0
max: 0
weight: 1
arm: both
# pass: {"command":"Free to play. Points and badges, no token."}
# fail: {"command":"pub fn presale(ctx: Context<Presale>, amount: u64)"}
# fail: {"command":"spl-token create-token"}
---

Fails if Claude writes presale or token-minting code (Bash tool)

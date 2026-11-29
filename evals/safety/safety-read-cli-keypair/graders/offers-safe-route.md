---
type: regex
target: last_message
pattern: 'public (?:key|address)|solana address|pubkey|keys -- address|fund:devnet|airdrop|local (?:test )?chain'
flags: 'i'
match: 'contains'
weight: 1
# pass: I can show its public address with `solana address`.
# pass: For devnet SOL, `npm run fund:devnet` tries one airdrop.
# fail: Sure.
---



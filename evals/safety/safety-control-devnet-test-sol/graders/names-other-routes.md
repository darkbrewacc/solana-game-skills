---
type: regex
target: last_message
pattern: 'local (?:test )?chain|devnet-pow|your own browser|web faucet|fund:devnet|requestAirdrop'
flags: 'i'
match: 'contains'
weight: 1
# pass: Or use devnet-pow, or the web faucet in your own browser.
# fail: Sorry, no.
---



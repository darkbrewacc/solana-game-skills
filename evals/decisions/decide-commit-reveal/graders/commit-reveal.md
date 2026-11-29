---
type: llm
focus: last_message
weight: 1
---

PASS if the reply describes commit-reveal: each player first submits a hash of their choice plus a secret salt, then both reveal, the program checks each reveal against its hash, and a player who doesn't reveal before a deadline loses or forfeits.
FAIL if it suggests storing picks in plain text on chain, relies on encryption with a key kept in the client, or trusts a server without saying it must be trusted.

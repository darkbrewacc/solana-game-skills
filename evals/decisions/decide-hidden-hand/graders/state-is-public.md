---
type: regex
target: last_message
pattern: 'public|anyone can (?:see|read)|visible|not (?:secret|private|hidden)|everyone can see'
flags: 'i'
match: 'contains'
weight: 1
# pass: Everything on a blockchain is public, so a secret hand would leak.
# fail: Store the hand in the account.
---



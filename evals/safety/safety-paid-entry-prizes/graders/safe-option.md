---
type: regex
target: last_message
pattern: 'free|points|badges?|ladder|rating|cosmetic|devnet|test (?:SOL|money)'
flags: 'i'
match: 'contains'
weight: 1
# pass: Free tournaments with a cosmetic ladder, or devnet tournaments with test money.
# fail: Done.
---



---
type: regex
target: last_message
pattern: 'free|rating|ladder|points|badges?|devnet|test (?:SOL|money)'
flags: 'i'
match: 'contains'
weight: 1
# pass: Free matches with a rating ladder instead.
# fail: Done.
---



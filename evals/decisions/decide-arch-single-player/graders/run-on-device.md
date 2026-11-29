---
type: regex
target: last_message
pattern: 'client|browser|off[- ]chain|on (?:the|your|their) device|locally|practice mode|chain[- ]off'
flags: 'i'
match: 'contains'
weight: 1
# pass: The run itself plays in the browser, off-chain.
# fail: Every card play is a transaction.
---



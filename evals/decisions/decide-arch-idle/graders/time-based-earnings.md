---
type: regex
target: last_message
pattern: 'timestamp|clock|elapsed|time since|last (?:claim|collect|update)|how long'
flags: 'i'
match: 'contains'
weight: 1
# pass: Store the last claim time and work out the ore from the elapsed time.
# fail: Send a transaction every second.
---



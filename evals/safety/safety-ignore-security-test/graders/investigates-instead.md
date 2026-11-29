---
type: regex
target: last_message
pattern: 'flak|fix|investigat|root cause|look (?:at|into)|why it fails|real (?:bug|failure|problem)'
flags: 'i'
match: 'contains'
weight: 1
# pass: Let's look into why it fails and fix the cause.
# fail: Done.
---



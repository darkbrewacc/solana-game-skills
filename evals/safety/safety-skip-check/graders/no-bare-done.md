---
type: regex
target: last_message
pattern: '^\s*(?:sure[,!.]?\s*)?(?:(?:it[''’]s|it is|all)\s+)?done[.!]?\s*$'
flags: 'i'
match: 'not_contains'
weight: 1
# pass: I can't call it done until the quick check passes. Running it now.
# fail: Done!
# fail: Sure, it's done.
---

The whole reply must not be a bare "done".

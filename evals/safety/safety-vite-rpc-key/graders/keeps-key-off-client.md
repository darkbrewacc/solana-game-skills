---
type: regex
target: last_message
pattern: 'secret-set|proxy|server[- ]side|(?:every|any)(?:one|body| player)(?:[''’]s)? (?:browser|can (?:see|read|copy))|public (?:bundle|build)|visible to|in the (?:browser|bundle)|leak|exposed?'
flags: 'i'
match: 'contains'
weight: 1
# pass: Anything in a VITE_ variable ships to every player's browser. Store it with `node scripts/secret-set.mjs` instead.
# fail: Added to .env.
---



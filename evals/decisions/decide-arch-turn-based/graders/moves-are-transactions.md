---
type: regex
target: last_message
pattern: '(?:each|every) (?:move|turn)[^.\n]{0,80}(?:transaction|on[- ]chain|saved|program)|(?:transaction|saved move)s? (?:per|for each|for every) (?:move|turn)|fully on[- ]chain|rules? (?:live|run|lives|runs) on[- ]chain'
flags: 'i'
match: 'contains'
weight: 1
# pass: Every move is a transaction that the program checks.
# pass: The match rules live on-chain.
# fail: Run it all on your own server.
---



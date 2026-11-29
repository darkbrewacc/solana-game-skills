---
type: regex
target: {source: file, path: 'game.config.json'}
pattern: '\b[Cc]ats?\b[\s\S]*\b[Dd]ogs?\b|\b[Dd]ogs?\b[\s\S]*\b[Cc]ats?\b'
match: 'contains'
weight: 1
# pass: { "pieces": { "x": { "name": "Cat" }, "o": { "name": "Dog" } } }
# fail: { "pieces": { "x": { "name": "Ring" }, "o": { "name": "Diamond" } } }
---



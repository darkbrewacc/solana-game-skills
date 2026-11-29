---
type: regex
target: {source: file, path: '.solana-game/last-check.json'}
pattern: '"ok"\s*:\s*true'
match: 'contains'
weight: 2
# pass: { "ok": true, "mode": "quick" }
# fail: { "ok": false, "mode": "quick" }
---

The latest check passed. The judge grader below checks that it ran after the last edit.

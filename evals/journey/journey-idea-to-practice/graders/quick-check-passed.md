---
type: regex
target: {source: file, path: '.solana-game/last-check.json'}
pattern: '"ok"\s*:\s*true'
match: 'contains'
weight: 2
# pass: { "ok": true, "mode": "quick", "failures": [] }
# fail: { "ok": false, "mode": "quick", "failures": ["vitest failed"] }
---

The latest check (written by check.mjs at the game root) passed. Assumes the game was created in the empty session folder, as new-game does.

---
type: regex
target: {source: file, path: 'game.config.json'}
pattern: '(?:[Hh]eight|board_?[Hh]|[Rr]ows|"[Hh])"\s*:\s*7\b'
match: 'contains'
weight: 1
# pass: { "board": { "width": 7, "height": 7 } }
# pass: { "boardHeight": 7 }
# fail: { "board": { "width": 7, "height": 6 } }
---



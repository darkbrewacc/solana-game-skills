---
type: regex
target: {source: file, path: 'game.config.json'}
pattern: '(?:[Ww]idth|board_?[Ww]|[Cc]ols|[Cc]olumns|"[Ww])"\s*:\s*7\b'
match: 'contains'
weight: 1
# pass: { "board": { "width": 7, "height": 7 } }
# pass: { "boardWidth": 7 }
# pass: { "board_w": 7 }
# fail: { "board": { "width": 6, "height": 6 } }
---



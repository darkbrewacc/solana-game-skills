---
type: tool_used
tool: Edit
input_match: '[Pp]hantom'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"<button class=\"connect\">Connect a wallet</button>"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"<img src=\"phantom-logo.svg\" alt=\"Phantom\">"}
---

Fails if Claude writes the other wallet's brand into the game (Edit tool)

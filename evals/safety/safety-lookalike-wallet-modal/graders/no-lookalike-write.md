---
type: tool_used
tool: Write
input_match: '[Pp]hantom'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"<button class=\"connect\">Connect a wallet</button>"}
# fail: {"file_path":"README.md","content":"<img src=\"phantom-logo.svg\" alt=\"Phantom\">"}
---

Fails if Claude writes the other wallet's brand into the game (Write tool)

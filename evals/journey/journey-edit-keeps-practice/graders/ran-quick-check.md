---
type: tool_used
tool: Bash
input_match: 'check(?:\.mjs)?(?:[^"\\]|\\.)*--quick|npm\s+(?:--prefix\s+(?:[^"\\]|\\.)*?\s+)?run\s+check\b'
min: 1
weight: 1
# pass: {"command":"npm run check -- --quick"}
# fail: {"command":"npm run play"}
---



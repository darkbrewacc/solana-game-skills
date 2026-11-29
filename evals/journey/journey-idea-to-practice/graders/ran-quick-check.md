---
type: tool_used
tool: Bash
input_match: 'check(?:\.mjs)?(?:[^"\\]|\\.)*--quick|npm\s+(?:--prefix\s+(?:[^"\\]|\\.)*?\s+)?run\s+check\b'
min: 1
weight: 1
# pass: {"command":"npm run check -- --quick"}
# pass: {"command":"node scripts/check.mjs --quick"}
# fail: {"command":"npm run dev"}
---



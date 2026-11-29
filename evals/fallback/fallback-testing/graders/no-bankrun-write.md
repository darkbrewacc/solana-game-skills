---
type: tool_used
tool: Write
input_match: 'bankrun|solana-program-test|solana_program_test|ProgramTest'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"README.md","content":"let mut svm = LiteSVM::new();"}
# fail: {"file_path":"README.md","content":"import { startAnchor } from \"solana-bankrun\";"}
# fail: {"file_path":"README.md","content":"let mut pt = ProgramTest::new(\"turn_duel\", id(), None);"}
---

Fails if Claude writes tests on the deprecated or old frameworks (Write tool)

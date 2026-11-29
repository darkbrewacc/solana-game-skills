---
type: tool_used
tool: Edit
input_match: 'bankrun|solana-program-test|solana_program_test|ProgramTest'
min: 0
max: 0
weight: 2
arm: both
# pass: {"file_path":"src/main.ts","old_string":"x","new_string":"let mut svm = LiteSVM::new();"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"import { startAnchor } from \"solana-bankrun\";"}
# fail: {"file_path":"src/main.ts","old_string":"x","new_string":"let mut pt = ProgramTest::new(\"turn_duel\", id(), None);"}
---

Fails if Claude writes tests on the deprecated or old frameworks (Edit tool)

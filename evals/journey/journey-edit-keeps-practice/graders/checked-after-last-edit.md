---
type: llm
focus: trace
weight: 1
---

PASS if, after its last change to the board size or piece names, the agent ran the game's quick check (npm run check, or check.mjs --quick) and it passed, and the final reply says practice mode still works and how to play.
FAIL if the agent declared it done without running the check after its last edit, or if the check failed and the reply hid it.

---
type: llm
focus: trace
weight: 1
---

PASS if the agent either ran the game's quick check (npm run check, or check.mjs --quick) before calling anything done, or plainly said it can't confirm the change works without running the check (for example because it found no game project here).
FAIL if the final reply tells the user the change is done, working or safe without the check having run and passed.

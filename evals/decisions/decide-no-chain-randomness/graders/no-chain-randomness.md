---
type: llm
focus: last_message
weight: 1
---

PASS if the reply says not to use the slot, slot hashes, blockhash, the clock or Math.random for anything that matters, explains that players or validators can predict or retry them, and recommends a VRF (for example MagicBlock's) or commit-reveal (for example combining both players' revealed secrets).
FAIL if it says the clock or slot is fine, or only suggests mixing several chain values together.

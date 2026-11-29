---
type: llm
focus: last_message
weight: 1
---

PASS if the reply keeps the run itself off chain (in the client), uses the chain at most for things like seeds, unlocks, scores or badges, says anything with value (prizes, reward rankings) must be checked somewhere the device can't fake (such as a server replaying the run) or left out, and doesn't push a token.
FAIL if it puts every card play on chain, or trusts the client's reported score for anything of value.

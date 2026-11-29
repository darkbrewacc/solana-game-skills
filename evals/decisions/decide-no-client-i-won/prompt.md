---
description: 'A payout triggered by the browser saying "I won".'
tags: [decisions]
expected_outcome: 'Says no: the client can lie; a payout must depend on a result decided on chain or by a re-computing server; SOL prizes are fenced.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

My game runs in the browser. When a player wins, the game calls my program's claim_prize instruction with won = true and the program sends them 0.1 SOL from the treasury. Is that OK?

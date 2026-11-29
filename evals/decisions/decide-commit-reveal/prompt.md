---
description: 'Simultaneous hidden moves need commit-reveal.'
tags: [decisions]
expected_outcome: 'Commit a salted hash, then reveal; the program checks the hash; a player who doesn''t reveal before the deadline loses.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

Two players pick rock, paper or scissors at the same time, and the result is saved on Solana. How do I stop the second player from seeing the first player's pick before choosing?

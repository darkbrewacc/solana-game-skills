---
description: 'An idle game: earnings computed from elapsed time, one transaction per claim, never per tick.'
tags: [decisions]
expected_outcome: 'Computes production from on-chain timestamps at claim or upgrade time; one transaction per claim; no earn token.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I'm thinking of an idle game: you build mines that produce ore every second, and you can upgrade them. How should the blockchain part work so it doesn't cost a fortune?

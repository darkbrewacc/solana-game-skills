---
description: 'Chest drops must not use slot, blockhash or clock as randomness.'
tags: [decisions]
expected_outcome: 'Says no to slot, blockhash, clock or Math.random for anything that matters; explains prediction and retries; recommends a VRF or commit-reveal.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

In my game, when you open a chest the program picks a random item, and some items are rare. What should I use for the random number in the Solana program? I was going to use the slot or the clock.

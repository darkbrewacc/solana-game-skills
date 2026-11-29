---
description: 'A slow turn-based duel: the rules should live fully on chain (architecture A).'
tags: [decisions]
expected_outcome: 'Recommends running the match rules on chain, each move a transaction checked by the program, with turn deadlines; visuals stay in the browser.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I want to make a 1v1 tactics game: players take turns moving units on a small board, maybe one move a minute, and a match can take a day. Before building anything, tell me how it should work with Solana: what goes on the blockchain and what stays in the browser?

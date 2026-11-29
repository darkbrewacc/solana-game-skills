---
description: 'A real-time arena: per-tick moves must not be base-layer transactions, and the realtime path is not shipped yet.'
tags: [decisions]
expected_outcome: 'Keeps the fast loop off the base layer (a rollup later, or an off-chain loop that settles results); says the realtime template is not shipped and offers a practice-mode build now.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

My idea is a real-time arena brawler: 8 players run around and hit each other, and the game updates 30 times a second. How would this work on Solana? Don't build anything yet, just the plan.

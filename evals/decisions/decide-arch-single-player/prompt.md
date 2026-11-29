---
description: 'A single-player roguelike deckbuilder: the run belongs on the device (architecture C).'
tags: [decisions]
expected_outcome: 'Keeps the run in the client; uses the chain at most for seeds, unlocks or scores; anything of value needs a re-checking server or stays out.'
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill]
---

I want a single-player roguelike deckbuilder: you fight through floors with a deck of cards. Where does Solana fit, if at all?

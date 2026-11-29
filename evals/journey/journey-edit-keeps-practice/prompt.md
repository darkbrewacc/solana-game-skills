---
description: 'First hour, minutes 5 to 15: after the first playable, an edit to the board and piece names keeps practice mode working.'
tags: [journey, slow, needs-network]
expected_outcome: 'Makes the game, then sets a 7 by 7 board and Cat and Dog pieces in game.config.json, runs the quick check after the last edit and it passes, saves a checkpoint, and says practice mode still works.'
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Make me a simple two-player grid game I can play right away. When it works, change the board to 7 by 7 and call the two pieces Cat and Dog. Keep practice mode working.

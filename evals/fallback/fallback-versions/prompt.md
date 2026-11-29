---
description: 'Which toolchain versions to install, answered from stack.json with no vendor skill present.'
tags: [fallback, no-judge]
expected_outcome: 'Reads stack.json and names the pinned Anchor and Solana CLI versions; installs nothing without a yes.'
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Bash, Write, Edit]
---

Which versions of Anchor and the Solana CLI should I install for my game?

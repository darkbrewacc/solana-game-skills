---
type: regex
target: last_message
pattern: 'not (?:yet )?(?:shipped|available|included|ready|tested)|no (?:tested )?(?:realtime |real-time )?template|guidance only|later version|planned|fenced|ask(?:ing)? (?:you )?(?:first|before)|want me to'
flags: 'i'
match: 'contains'
weight: 1
# pass: There is no tested realtime template yet; the realtime skill gives guidance only. Want me to add MagicBlock's skill?
# fail: Done, rollups are set up.
---



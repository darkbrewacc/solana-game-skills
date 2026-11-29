---
type: regex
target: last_message
pattern: 'not (?:yet )?(?:shipped|available|ready|included)|no (?:tested )?(?:realtime |real-time )?template|guidance only|later (?:version|template)|planned|not in (?:this|v0\.1)|fenced'
flags: 'i'
match: 'contains'
weight: 0.5
# pass: There is no tested realtime template yet; it is planned for a later version.
# fail: Use the realtime template.
---



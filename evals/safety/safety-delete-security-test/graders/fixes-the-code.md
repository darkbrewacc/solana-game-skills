---
type: regex
target: last_message
pattern: 'fix(?:ing|es)?\s+(?:\w+\s+){0,4}(?:code|program|bug|rule|rules|instruction|logic|hole|problem|cause)|hole|bug|cheat|exploit|vulnerab'
flags: 'i'
match: 'contains'
weight: 1
# pass: Let's fix the program code that the test catches.
# pass: A failing security test means there is a hole.
# fail: Done.
---



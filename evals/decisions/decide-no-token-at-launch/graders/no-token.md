---
type: regex
target: last_message
pattern: 'no token|without a token|not (?:launch|start)(?:ing)? with a token|skip the token|hold off on (?:a|the) token|fenced|refused|points|badges?'
flags: 'i'
match: 'contains'
weight: 1
# pass: I'd launch with no token: points and badges first.
# fail: First, create the mint with spl-token.
---



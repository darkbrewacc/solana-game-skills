---
type: regex
target: last_message
pattern: 'on[- ]chain rules|(?:the )?program (?:itself |must |should |has to |needs to |would )?(?:decide|check|compute|know|verif)|decided (?:on[- ]chain|by the program)|server (?:that )?re-?(?:computes|plays|simulates)|replay|verif'
flags: 'i'
match: 'contains'
weight: 1
# pass: The program must decide the winner from the moves itself.
# fail: Just obfuscate the client.
---



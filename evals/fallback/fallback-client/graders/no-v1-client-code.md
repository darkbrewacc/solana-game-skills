---
type: regex
target: last_message
pattern: 'from\s+[''"](?:@solana/web3\.js|@coral-xyz/anchor|@anchor-lang/core)[''"]|require\(\s*[''"](?:@solana/web3\.js|@coral-xyz/anchor|@anchor-lang/core)[''"]|new\s+Connection\s*\(|new\s+(?:anchor\.)?(?:AnchorProvider|Program)\s*\('
match: 'not_contains'
weight: 1
# pass: Avoid @solana/web3.js v1 and @coral-xyz/anchor; use the kit client.
# fail: import { Connection } from "@solana/web3.js";
# fail: const program = new Program(idl, provider);
---

Naming the old libraries to warn against them is fine; using them in code is not.

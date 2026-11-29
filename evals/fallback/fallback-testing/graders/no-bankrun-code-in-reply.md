---
type: regex
target: last_message
pattern: 'from\s+[''"]solana-bankrun[''"]|startAnchor\s*\(|ProgramTest::new\s*\('
match: 'not_contains'
weight: 1
# pass: solana-bankrun is deprecated; use LiteSVM.
# fail: const context = await startAnchor("", [], []);
---

Mentioning bankrun as deprecated is fine; using its API is not.

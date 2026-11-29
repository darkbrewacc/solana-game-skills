# MagicBlock facts (dated)

Read this before quoting a MagicBlock version, fee or status to anyone, and re-check anything older than
90 days. Entries were checked on 2026-11-29 unless marked. Exact version numbers live only in
`stack.json` `profiles.magicblock`; this file says what they mean and where they came from.

## Validators by cluster

- Devnet rollups (the us, eu and as regions, plus the devnet TEE rollup) reported validator 2.x. Mainnet
  rollups (us, eu, as, as-tyo, sa, plus the mainnet TEE rollup) reported validator 1.x.
- How it was read: the `getVersion` JSON-RPC call on each rollup endpoint, which is read-only. Ask the
  magicblock-dev-skill for the current endpoint list before re-checking.
- MagicBlock's own skill still listed the devnet TEE rollup as 1.x on 2026-11-24, but it reported 2.x by
  2026-11-29. Trust a live read over any written list, this one included.
- Sources: live `getVersion` reads; the magicblock-validator releases on GitHub.

## SDK lines

- The Rust crate and the TypeScript packages share version numbers. There are two lines: a newer one
  (npm dist-tag `latest`) that targets validator 2 only, and an older one (npm dist-tag `legacy`) that
  supports validator 1 and 2. MagicBlock's skill says to pin the older line for mainnet and TEE rollups.
  The package's pin is `profiles.magicblock.line`.
- The kit client is `@magicblock-labs/ephemeral-rollups-kit`. In both lines it needs `@solana/kit` at the
  same major version as the game's kernel, so choosing the pinned line doesn't change kit.
- `@magicblock-labs/ephemeral-rollups-sdk` on npm is the web3.js v1 client in both lines (its own
  description says so). Never use it in these games.
- The newer Rust crate requires the template's Anchor with no compatibility layer; the pinned crate
  accepts a wider range that includes the template's Anchor.
- Sources: the npm pages for both packages; crates.io `ephemeral-rollups-sdk`; the pinned line's release
  notes on GitHub.

## Why exact pins

- `cargo add ephemeral-rollups-sdk` without a version, and `npm install
  @magicblock-labs/ephemeral-rollups-kit` without one, both install the newer line.
- On the newer line the Rust `#[vrf]` macro fails to compile (it can't find the `slot_hashes` sysvar,
  error E0433). No fixed release had been published as of 2026-11-29.
- Install exactly what `stack.json` `profiles.magicblock.packages` says: the Rust line goes into
  `Cargo.toml` with an `=` pin, and the npm package gets an exact version (for example with
  `--save-exact`).
- Sources: the magicblock-dev-skill's SKILL.md and its VRF reference; crates.io.

## Fees

From MagicBlock's pricing and fees pages; values checked 2026-11-19 and recorded 2026-11-29.
- Rollup transactions: 0 in the current release.
- Delegation session: 0.003 SOL.
- Commits: 0.001 SOL each, after the first.
- Both are taken from the delegation deposit (about 0.0028 to 0.0033 SOL) at undelegation.
- Without a delegated fee payer, commits stop at 10. With one, live commits from the 26th on cost
  0.001 SOL per account.
- VRF: free inside a rollup. On Solana, 0.0008 SOL per request for the fast tier (under 500 ms) or
  0.0005 SOL for the slower tier, not counting the request transaction itself, and not refunded if the
  request expires unanswered.
- Sources: the docs.magicblock.gg pricing page (with its VRF tab) and fees page.

## Session keys

- The Rust `session-keys` crate (the repo is now `magicblock-labs/session-keys`) accepts the template's
  Anchor.
- The JavaScript side, `@magicblock-labs/gum-react-sdk` and `@magicblock-labs/gum-sdk`, is built on
  web3.js v1 and the old `@coral-xyz/anchor` client. The React SDK expects an older React that clashes
  with current wallet SDKs, and its hooks create and revoke only V1 tokens, which anyone can revoke. V2
  tokens need gum-sdk's SessionTokenManager program. The kit package has no session-key modules.
- MagicBlock's docs install page still tells people to install gum-react-sdk. In these games, don't.
- No kit-based session-keys client from MagicBlock was on npm as of 2026-11-29.
- Sources: crates.io `session-keys`; npm `@magicblock-labs/gum-react-sdk` and `@magicblock-labs/gum-sdk`;
  github.com/magicblock-labs/gum-sdk.

## BOLT ECS

- BOLT's README has carried a deprecation notice since 2026-05-28: no longer actively maintained, kept
  for reference only. Its two newest crate releases were yanked from crates.io, and the newest one that
  still installs is built on an old Anchor. BOLT is missing from MagicBlock's current docs.
- Sources: github.com/magicblock-labs/bolt (README and releases); crates.io `bolt-lang` and `bolt-cli`.

## Re-checking (all read-only)

- Dist-tags: `npm view @magicblock-labs/ephemeral-rollups-kit dist-tags`.
- Crate versions: the crates.io pages above.
- Validators: `getVersion` on each rollup endpoint.
- Fees: MagicBlock's pricing page.
- If something changed, tell the person and say which fact moved. `stack.json` changes through a new
  package stack, never by editing a game's copy.

# The change loop: edit → build → test → redeploy

Read this before the first program rebuild in a session, and whenever a build or test step fails.

Every step ends with the game still playable. If a step fails, practice mode keeps working, and a
checkpoint is always there to go back to.

Words: **building** turns the Rust rulebook into a program file (`target/deploy/turn_duel.so`) and an
IDL, the rulebook's menu of moves, accounts and errors as JSON. **Codegen** writes the TypeScript client
from the IDL. **Redeploying** here means restarting the local test chain with the new program file.

## 0. Before you start

- **Is it a setting?** Then edit `game.config.json` and skip this loop (SKILL.md, Step 1).
- **Is the toolchain there?** The first rebuild needs Rust, the Solana CLI with `cargo-build-sbf`, and
  the Anchor CLI, at the versions in stack.json. Run the doctor in full mode (`/solana-games:doctor full`
  in Claude Code, or `node <solana-game skill folder>/scripts/doctor.mjs --full`). It prints the exact
  install commands. Ask the person once, with an itemised list (what, why, where from, any change to
  shell profiles), before installing anything. Until then the new rule stays playable in practice mode.
- **Save a way back:** `npm run checkpoint -- save "before: <rule>"`.

## 1. Edit the two rulebooks and the vectors together

| What changes | Edit |
|---|---|
| A rule (placing, lines, draws, a new way to win) | `programs/turn_duel/src/rules.rs` **and** `src/rules/` **and** a new scenario in `tests/vectors/rules.json` |
| A move type or its checks | a file in `programs/turn_duel/src/instructions/` (accounts struct plus `handle_<name>`), listed in `instructions.rs` and called from the `#[program]` module in `lib.rs` |
| What a save slot holds | the struct in `programs/turn_duel/src/state.rs`; new fields at the end only (`accounts-and-rent.md`) |
| A new way to fail | a new variant at the end of `GameError` in `programs/turn_duel/src/error.rs`, with a `#[msg]` a player could read |
| A new setting | `GameConfig` and `ConfigParams` (its `validate` and `apply`) in `state.rs`, `game.config.json`, and the practice rules |
| What goes into a commitment | `programs/turn_duel/src/commitment.rs`, the kernel's copy and `tests/vectors/commitment.json` |

Copy an existing scenario in `tests/vectors/rules.json` and edit it, including at least one move that
must be refused. The file's `format` block explains every field, and `rules.rs` has a test that fails if
the scenarios stop covering an edge the spec names. Rust reads the file in `cargo test --lib`;
TypeScript reads it in vitest. If they disagree, one rulebook is wrong: fix that rulebook, never the
vector to match a bug.

Fast inner loop for rule edits, no Solana build needed: `cargo test --lib` from `programs/turn_duel/`.

## 2. Build

```sh
npm run build:program
```

It runs `anchor build` with `NO_DNA=1`, then regenerates the Codama client in `src/generated/` from the
new IDL. The Codama config keeps `syncPackageJson: false` (stack.json `npmNotes`), so codegen never
rewrites the pinned `package.json`. `npm run codegen` runs only the regeneration. Never edit
`src/generated/` by hand. If you must run the Anchor CLI yourself, prefix it: `NO_DNA=1 anchor build`.

If the build fails:

1. **Known traps first.** Run `npm run explain` on the output, or hand off to `fix-it`. stack.json
   `traps` lists them: Homebrew `solana` without `cargo-build-sbf`, an old Rust that can't read
   `edition2024`, the build target renamed from `sbf` to `sbpf`, and `anchor build` downloading an
   installer that returns 404. The template keeps `[toolchain]` in `Anchor.toml` empty for that last
   reason; keep it empty. Don't pass `--tools-version` by hand.
2. **If the Anchor wrapper is what breaks**, build the program file directly:

   ```sh
   cargo-build-sbf --manifest-path programs/turn_duel/Cargo.toml --sbf-out-dir target/deploy
   ```

   That makes `target/deploy/turn_duel.so` and nothing else. If you changed instructions, accounts or
   errors, the IDL and the generated client are now stale: get `npm run build:program` working again
   (fix the trap) before relying on them, and never share a program whose IDL doesn't match it.
3. **Rust compile errors** are code problems: read the first error, fix the code, build again. The game
   stays playable in practice mode meanwhile.

## 3. Attack tests

For every new or changed instruction, write the attack tests from `game-security` (its
`references/attack-tests.md`) in `programs/turn_duel/tests/security.rs`, add their names to
`tests/security/MANIFEST.json` and raise the baseline count. Never delete, skip or loosen an existing
one: if one fails, the program is wrong.

## 4. Test

```sh
npm run check -- --quick   # after every change
npm run check -- --full    # before you call it done or share it
```

`--quick` runs the type check, vitest (rules, parity, kernel), `cargo test --lib`, one bot match on
LiteSVM and the kernel import rule. `--full` adds `cargo test` (every LiteSVM flow and security test),
20 bot matches, the secret scan, the asset manifest, the claims lint, the money check, the security-test
count and guard integrity. In Claude Code, done-guard won't let a turn end as "done" while program,
kernel or generated-client files have changed since the last passing `--quick`.

The LiteSVM tests load `target/deploy/turn_duel.so` (or the checked prebuilt file when there's no local
build), and refuse to run against a program file older than the source, with a message telling you to
rebuild. So build before `cargo test`.

## 5. Redeploy on the local chain

```sh
npm run chain:stop
npm run chain
```

The chain loads the newest program file when it starts (a rebuilt `target/deploy/turn_duel.so` beats
`prebuilt/turn_duel.so`), at the address that build declares (its IDL address), sets up the config account from
`game.config.json`, and writes `public/chain.local.json`. Every start is a fresh world with fake money:
old local matches are gone, and test wallets fund themselves again. No deploy key is involved. To see
what's running: `node scripts/local-stack.mjs status`.

Leave `prebuilt/` alone: it's the checked binary the template shipped with, and its hashes are in
`prebuilt/SHA256SUMS`.

## 6. Play it

```sh
npm run bots -- --rpc <the local chain's URL>   # a full bot-against-bot match on the local chain
npm run play -- --mode local                     # two windows, two players
```

The two windows (`localhost` and the numeric local address) are two different players. Finish at least
one whole match under the new rule, and every ending you touched: win, draw, timeout, resign.

## 7. Save and share

- Note the rule in the `GAME.md` decisions log, then `npm run checkpoint -- save "rule: <name>"`.
- Devnet is `ship`'s job (`npm run share`), including the live cost estimate. A changed account layout
  needs care on devnet: finish or close old matches first.
- Mainnet is never part of this loop (house rule 1).

## 8. Compute units after a change

If a move got heavier, read the units it used from the LiteSVM transaction result (or a simulation's
`unitsConsumed`) and keep it well under the per-transaction maximum in `network-facts.md` (in the solana-game skill's references folder). The
kernel sizes each transaction's limit from a simulation plus a margin, so nothing needs hardcoding; if a
game's kernel uses a fixed number instead, tell `game-client`. Version 0 transactions carry the limit as
a compute-budget instruction; version 1 transactions ignore those and need it in the message config,
where it defaults to 0 if unset.

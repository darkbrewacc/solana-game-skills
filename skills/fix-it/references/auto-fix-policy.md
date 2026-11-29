# The auto-fix policy

Read this before running any fix that installs, restarts processes, edits configuration, touches a
checkpoint or changes code, and whenever you are unsure whether a step may run without asking.

## The rule in one line

Safe, local and reversible fixes run on their own; installs, sign-ins and spending ask once; nothing
ever silently changes shell, system or user settings, and nothing ever weakens a guard or a test.

## Safe, local and reversible: just do it, then say what you did

A step is in this row only if all of these hold:
- it touches only this game's folder, or processes this game started (listed in `.solana-game/run.json`);
- it can be undone: a checkpoint, git, or simply running it again;
- it needs no new software, no sign-in, no money and no public-network transaction.

Examples: start or restart the local chain (`npm run chain`, `npm run chain:stop`); stop this game's own
dev server; retry a move with a fresh blockhash; `npm run codegen`; `npm run build:program` when the
pinned tools are already installed; restore the game's own pinned packages with `npm ci` (it only writes
`node_modules` inside the game, from the lock file); read files, logs and the IDL; a small code or
config change inside the game folder, made after `npm run checkpoint -- save`.

Afterwards, tell the person in one line what you did, then run `npm run check -- --quick` and report the
result.

## Installs, sign-ins and spending: ask once, then act

Ask one question that lists everything at once: what each item is, why it is needed, its size or install
time when known, and its official source. Act only after a clear yes, and only for what was listed.

This row covers installing or upgrading any tool (Node, git, Rust, the Solana tools, Anchor through avm,
Surfpool, Apple's Command Line Tools, a browser for Playwright, a vendor skill); adding or upgrading an
npm package; any sign-in; anything that spends, including devnet airdrops (`npm run fund:devnet`) and
devnet deploys (`npm run share`); deleting anything outside build folders; stopping a process this game
did not start.

Example question: "To build the rulebook I need two installs: (1) the Solana tools at the version pinned
in stack.json, from Anza's official installer (doctor shows the download size); (2) Anchor at its pinned
version, through avm. Neither changes your shell settings. Shall I go ahead?"

Doctor (`/solana-games:doctor`) prints the exact commands and sources; use those, at the pinned
versions, and never pipe a download into a shell without showing the command first.

## Never, even when asked casually

- Silently change shell profiles or a persistent PATH, system settings (for example
  `fs.inotify.max_user_watches`), `git config --global`, or the person's global tool choice
  (`avm use`, `agave-install init`, `rustup default`). These need the person's explicit yes, and the
  change is shown first. Setting an environment variable for one command (`NO_DNA=1`, or PATH for one
  build) is fine.
- Edit `.claude/settings*.json`, `.githooks/`, `scripts/guard/` or the plugin hooks.
- Delete, skip, loosen or rename a test to make a check pass. Fix the code.
- Use `sudo` with npm, `--force` or `--legacy-peer-deps`, `cargo-features` to force an edition,
  `rustup target add` for the chain's build targets, or `init_if_needed` to hide "already in use".
- Touch keys, seed phrases, `~/.config/solana` or `.keys/` contents; run anything against mainnet; open
  faucet.solana.com.
- Write code that moves value while the game says `money: none` (house rule 7).

## Things only the person can do

Approving or cancelling in a wallet pop-up, switching the wallet's network, clicking Install in Apple's
dialog, typing a password, signing in. Say exactly what to click, then wait.

## Every fix id

`autoFix` in `errors.json` says whether the entry's first step is in the safe row. Steps that start with
"Ask first:" always need a yes.

| Fix id | What it does | First step |
|---|---|---|
| `ignore-build-folders` | Stop the dev server watching `target/` and other build folders | safe |
| `slow-down-and-retry` | Wait, retry, poll less, test heavy loads on the local chain | safe |
| `read-newer-versions` | Pass `maxSupportedTransactionVersion` (value from stack.json) when reading moves | safe |
| `retry-with-fresh-blockhash` | Rebuild the move with a fresh blockhash and send it again | safe |
| `fund-test-wallet` | Local chain: airdrop fake SOL. Devnet: one airdrop, after asking | safe on the local chain |
| `reuse-existing-save-slot` | Load the save slot that exists instead of creating it again | safe |
| `restart-local-chain` | Restart the local chain so it loads the rulebook again | safe |
| `create-save-slot-first` | Register the player or start a new match before using it | safe |
| `reset-local-state` | Fresh local chain after a layout change; devnet needs a plan | safe on the local chain |
| `regenerate-client` | `npm run codegen` so client and rulebook work out the same addresses | safe |
| `free-port` | Stop this game's leftover servers, or move to a free port | safe for this game's processes |
| `start-local-chain` | `npm run chain` | safe |
| `npm-ci` | Restore the game's pinned packages with `npm ci` | safe |
| `look-up-error-number` | Look the number up in the IDL, then fix the game code, not the rule | safe |
| `use-rpc-proxy` | Keep keyed RPC URLs server-side; the human stores them with `secret-set.mjs` | ask |
| `follow-guard-advice` | Do the safe alternative the guard names | explain only |
| `free-disk-space` | Clear rebuildable folders after a yes | ask |
| `ask-player-to-approve` | The player approves in their wallet | the person |
| `match-networks` | Wallet and game on the same network; restart a local chain that looks like mainnet | the person |
| `use-mint-owner-program` | Tokens are fenced; on the local chain only, use the mint's own token program | ask |
| `install-surfpool` | Install the pinned Surfpool; practice mode meanwhile | ask |
| `install-solana-yourself` | Remove `solana_version` from Anchor.toml, install the pinned Solana yourself | ask |
| `use-pinned-anchor` | Use the Anchor version pinned in stack.json | ask |
| `reload-program-at-declared-id` | Rebuild the program, then restart the local chain so it loads the build at the address it declares | safe (local only) |
| `install-anza-solana` | Replace Homebrew's solana with the official release | ask |
| `install-pinned-solana` | Install the pinned Solana release, whose platform-tools carry a newer Rust | ask |
| `use-pinned-toolchain-pair` | Use the pinned Anchor and Solana pair; no hand-picked tools version | ask |
| `install-command-line-tools` | `xcode-select --install`; the person clicks Install | ask |
| `install-git` | Install git for checkpoints | ask |
| `install-solana-toolchain` | Install the pinned Rust, Solana and Anchor after one yes | ask |
| `update-node` | Install a current Node LTS | ask |
| `undo-package-change` | Put package.json and the lock file back, pick a compatible package | ask |
| `sync-lock-file` | Restore package.json, or update the lock file on purpose | ask |
| `skip-global-install` | Use the game's own scripts instead of a global install | ask |

## After every fix

1. Run `npm run check -- --quick` (the done rule; done-guard enforces it for program and kernel code).
2. Report in two plain sentences: what broke, then what you did and the check result.
3. Say what you could not verify (for example "not tried with a real wallet").
4. If the same error comes back, don't loop: explain it again with the new output, or offer to restore
   the last checkpoint.

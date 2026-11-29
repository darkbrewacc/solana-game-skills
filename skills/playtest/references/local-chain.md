# The local test chain

Read this before you start, stop or debug the local chain, or when a script says the RPC isn't local.
For Surfpool and `solana-test-validator` details beyond this page, ask `solana-dev-skill`.

## What it is, in game terms

A private copy of a Solana chain running on this computer. Moves are real transactions (saved moves)
checked by the real rulebook (the program), but the money is fake and unlimited, and with `--offline`
nothing leaves this machine. Say it like this: "Now moves are saved on a test blockchain that runs
only on your laptop. Fake money, nothing to buy."

## Commands

| Do | Run |
|---|---|
| Start (or restart and redeploy) | `npm run chain` |
| Stop | `npm run chain:stop` |
| See what's running | `node scripts/local-stack.mjs status` |
| Play on it | `npm run play -- --mode local` |

Process IDs and ports go in `.solana-game/run.json`. `public/chain.local.json` holds the RPC URLs, the
program address and the config address for the browser: public values only, never keys.

## What `npm run chain` does

1. Picks free ports and starts Surfpool at the pinned version, with every flag in
   `stack.json` `toolchain.surfpool.requiredFlags` (`--offline`, `--no-tui`, `--port`, `--ws-port`).
2. Loads the program at genesis at the template's address: the prebuilt binary from `prebuilt/` after
   its `SHA256SUMS` checksum passes, or `target/deploy/turn_duel.so` when you rebuilt it (a rebuild
   wins). No program key is needed locally.
3. Creates the game-master key in `.keys/local/` (never printed) and funds it by local airdrop.
4. Sets up the config account from `game.config.json`.
5. Writes `public/chain.local.json`.

If Surfpool isn't installed or won't start, it falls back to `solana-test-validator` from the pinned
Solana release (`--bpf-program <program address> <path to .so>`, with its ledger in `test-ledger/`,
which git ignores). If neither works, the game stays in practice mode and you explain why in one
sentence.

## Why always `--offline`

Plain `surfpool start` forks mainnet: it can fetch real mainnet accounts on demand and reports
mainnet's genesis hash. The kernel and every script then treat it as mainnet and refuse to sign, which
is correct. `--offline` gives a fresh, random genesis hash on every start, and the kernel recognises a
local host plus a non-public hash as the local chain. The fix for "this looks like mainnet" is always
`npm run chain:stop` then `npm run chain`, never loosening a check.

## Money: local airdrops only

- Burners and the game-master key fund themselves with `requestAirdrop` on the local chain. It's
  unlimited and fake.
- Never use a public faucet for local play, and never faucet.solana.com at all.

## It refuses non-local RPCs

The local-chain script, the bots' `--rpc` option and local mode accept only hosts matching
`clusters.local.knownRpcHostPatterns` in `stack.json`. If something points them at a remote URL, they
stop. Don't work around that: devnet belongs to the `ship` skill, and mainnet to nobody in v0.1.

## Each start is a new chain

Because the genesis hash changes on every start:
- burner balances are gone, so burners airdrop again on their own;
- old matches and match links no longer exist, and the lobby should say "That match isn't on this
  chain any more" instead of crashing;
- the config account is set up again from `game.config.json`.

## Changing a setting vs changing a rule

- A setting (turn length, board size, win length, piece names) lives in `game.config.json` and in the
  config account, so it needs no rebuild. Edit `game.config.json`; on a fresh start `npm run chain`
  sets the config account up from it, and on a running chain the rulebook's `update_config` changes it.
  Say: "That's a setting the rulebook reads." New matches pick it up; running matches keep the values
  they started with.
- A new rule changes the program: `game-programs`, then `npm run build:program`, then `npm run chain`
  to load the new build.

## When something goes wrong

| What you see | Likely cause | Fix |
|---|---|---|
| "Port already in use" | an old chain or dev server is still running | `npm run play` moves to a free port; to clean up, `npm run chain:stop` and stop the dev server listed in `.solana-game/run.json` |
| The game says it looks like mainnet | Surfpool was started without `--offline` | `npm run chain:stop`, then `npm run chain` |
| Moves fail right after a rebuild | the chain still runs the old program | `npm run chain` restarts it and loads the new build |
| `surfpool: command not found` | not installed | ask once before downloading it, or use the `solana-test-validator` fallback |
| The chain stopped by itself | crash or sleep | `npm run chain` restarts and redeploys |
| Checksum mismatch on `prebuilt/` | the prebuilt binary was changed | never edit it; restore it with git, or rebuild from source |

Anything else: `npm run explain` (the `fix-it` skill).

## Where the local chain can't run

Cloud sessions and chat apps can't run the local chain or open `localhost`. Say so plainly and stay in
practice mode. Windows hasn't been tested yet; WSL2 is the likely path for the chain steps, so say that
honestly rather than promising it works.

## Keys

The local chain's keys live in `.keys/local/`, are created by the scripts, and are passed only by
path. `npm run keys -- address` prints public keys. Never print, read or move the key files.

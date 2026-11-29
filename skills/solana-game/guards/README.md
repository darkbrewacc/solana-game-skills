# solana-games guards

Small safety checks that run before Claude acts. They stop the mistakes that cost real money or leak a
private key (the secret half of a wallet, the "player key"): touching mainnet, printing or pasting keys,
committing secrets, loosening security tests, quietly editing the guards themselves. They run on your
own computer, make no network calls and need no packages.

The plugin runs them through `hooks/hooks.json`. Every game made by `/solana-games:new` gets its own
copy in `scripts/guard/` plus `.claude/settings.json` (made from `project-settings.json`), so they still
work without the plugin. That settings file holds only deny rules and hooks: no allow rules, and no
permission-mode changes.

## What each guard does

| Guard | When | Blocks |
|---|---|---|
| `paste-guard` | you send a message | a Solana private key (only real keypairs count: the second half must be the public key of the first), a seed phrase with a valid BIP39 checksum, a PEM private key. An RPC URL with an API key goes through, with a note to Claude. |
| `key-guard` | Read, Grep, Glob, Edit, Write, shell and MCP tools | reading, printing, copying or hand-writing key files (`~/.config/solana/`, a game's `.keys/`, `.env.production`, any small file that holds a verified keypair); `solana-keygen new` without `--silent`; `solana-keygen recover`; keys or seed phrases inside any tool input |
| `mainnet-guard` | shell and MCP tools | commands that change chain state (a "saved move" on the chain) when they point at mainnet or at a network it can't prove is the local test chain or devnet; switching the CLI to mainnet; anything under `scripts/mainnet/`; raw `sendTransaction` calls; vendor MCP write tools such as `heliusWrite` unless their input says devnet |
| `rpc-key-guard` | Write, Edit, shell and MCP tools | an RPC URL with an API key in a public variable (`VITE_`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_`, `PUBLIC_` ...), or in a game's client code |
| `commit-guard` | shell and MCP tools | `git add`, `commit` and `push` that would put keys, `.keys/`, `.env*` files (except `.env.example`), seed phrases or keyed RPC URLs into git; `--no-verify` and hook-path tricks inside a game |
| `faucet-guard` | WebFetch, shell and MCP tools | any automated use of faucet.solana.com, which asks AI agents not to use it |
| `guard-integrity` | Edit, Write, shell and MCP tools | changing, moving or deleting a game's `.claude/settings*.json`, `.githooks/`, `scripts/guard/`, `scripts/mainnet/`, `.solana-game/lock.json` or `.solana-game/last-check.json`; switching `core.hooksPath` away from `.githooks`; editing this guard code or `~/.config/solana-games/` |
| `test-tamper-guard` | Edit, Write, shell and MCP tools | deleting a game's security tests, removing tests or assertions, adding skip/ignore/only markers or always-true assertions, lowering the baseline in `tests/security/MANIFEST.json`, skipping them in `cargo test` |
| `supply-chain-guard` | shell and MCP tools | installing the known-compromised or avoided packages listed in `stack.json` (exact names in `data/packages.json`) |
| `done-guard` | Claude wants to finish | ending a turn while the program, kernel or generated client changed since the last passing `npm run check -- --quick` (it blocks once, then lets the turn end) |
| `session-status` | a session starts | nothing: inside a game it adds one status line for Claude; outside one it lists games in `~/Games` |

Read-only Solana commands (`solana balance`, `account`, `program show`, `confirm`, `logs` ...) are fine
on any network, and the local test chain (`solana-test-validator`, `surfpool`) is always fine.

## How the network is worked out

Without touching the network: `--url`/`-u` flags and their `m`, `d`, `t`, `l` shortcuts,
`--provider.cluster`, variables such as `ANCHOR_PROVIDER_URL`, `Anchor.toml`'s `[provider] cluster`, the
`json_rpc_url` line of the Solana CLI config (never any key file), and the RPC host patterns in
`stack.json`. With no CLI config, the Solana CLI uses mainnet, so that counts as mainnet.

Commands are read the way a shell would read them: `bash -c`, `sh <<EOF`, `eval`, pipes into a shell,
`base64 -d | sh`, variables, `$(...)`, functions, aliases, `xargs`, `find -exec`, wrappers such as
`env`, `sudo` and `timeout`, script files, Makefile targets, and npm, pnpm, yarn and bun script names
(the script text is read from `package.json`).

## How a guard runs

Each hook calls `sh run.sh <guard>`. `run.sh` looks for Node.js 22.20 or newer on `PATH`, then in the
usual install folders (Volta, nvm, fnm, asdf, mise, nodenv, n, Homebrew, `/usr/local`), then at the path
recorded in `~/.config/solana-games/node-path`. If Node can't run, it fails closed: input that mentions
Solana tools, key paths, mainnet or guard files is blocked (exit code 2), and everything else goes
through. A guard that hits an internal error does the same.

Decisions use the formats from the Claude Code hooks reference (checked 2026-11-29): a deny is exit code
2 with the reason on stderr plus `permissionDecision: "deny"`; a blocked message also sets
`suppressOriginalPrompt`; done-guard returns `decision: "block"`; session-status returns
`additionalContext`. No guard ever answers "ask".

## Limits

These are seatbelts, not a vault. They read commands without running them, so they can't see inside a
program file you run with `node` unless it names a mainnet RPC address and sends transactions, and they
can't follow a script downloaded at run time. The house rules in every skill, the scripts' own mainnet
refusals and the game's git pre-commit hook are the other layers. `run.sh` needs a POSIX shell, so on
Windows the guards run only inside WSL or Git Bash.

## Tests

```sh
node --test skills/solana-game/guards/test/*.mjs
```

`test/run.mjs` feeds every case in `test/cases/*.json` through `run.sh`, the way Claude Code runs hooks,
and checks the decision. It also checks `run.sh` with no Node (`PATH=/usr/bin:/bin`, an empty `HOME`, and
`SOLANA_GAMES_GUARD_NODE=none`, a switch meant only for tests), in each POSIX shell found, and that no
guard reaches the network: every guard process loads `test/support/net-trap.mjs`, the proxy variables
point at a local listener that must stay silent, and a static check forbids network modules.
`test/lib.test.mjs` covers the library, including the BIP39 test vectors.

A case looks like this:

```json
{ "name": "denies a transfer on mainnet", "bash": "solana transfer -um <address> 1", "expect": "deny" }
```

Use `bash`, `prompt`, `tool` + `toolInput`, or `event` (`Stop`, `SessionStart`); `expect` is `deny`,
`allow`, `block`, `stop-block`, `context` or `silent`. Each case runs in a fresh game folder and `HOME`
(`files`, `homeFiles`, `homeConfig` and `git` change them). Secrets are never written into the case
files: placeholders such as `{{keypair:array}}`, `{{bip39:12}}`, `{{pem}}` and `{{keyedurl:mainnet}}`
make throwaway ones at run time.

## Data

- `data/bip39-english.txt`: the BIP-0039 English wordlist, used only to recognise seed phrases. Its
  licence and how it was checked are in `data/bip39-english.LICENSE.txt`.
- `data/packages.json`: exact package names for the `avoid` and `knownCompromised` entries in
  `stack.json`. Update both together; the tests fail if a `stack.json` entry is missing here.

# Sharing on devnet, step by step

Read this before you share on devnet, or when one of the steps fails. Devnet is Solana's public
practice network: real validators and real transactions, but SOL there is test money with no value.
The order is: cost estimate, funding, then `npm run share`.

## Preconditions

| Check | How | If it fails |
|---|---|---|
| The full check passes on the current files | `npm run check -- --full`; `.solana-game/last-check.json` shows `"ok": true` and mode `full` | fix first (`fix-it`); never share a failing game |
| The browser check passes | the `playtest` skill | fix the page first |
| A checkpoint exists | `npm run checkpoint -- save "before devnet share"` | save one |
| The game's keys are in order | `npm run keys -- check` (read-only; never prints keys) | follow its plain fix; never open the key files |
| The toolchain can rebuild the program | `/solana-games:doctor full` | one install ask: what, how big, why |
| The session runs inside the game folder | the game's `.claude/settings.json` guards are active | open a session in the game folder first (the router explains how) |

## Step 1: the live cost estimate

`npm run cost -- --cluster devnet` is read-only. It reads rent and fees live and prints the program
account, the temporary deploy buffer and the game's first accounts, with a margin. Show the total
before any funding or deploy. Devnet SOL is free to get but rate-limited, so the estimate tells the
human how much to ask for. It is also the habit that matters later: on a past mainnet launch, the live
check came in well below an earlier estimate, and rent has fallen again since
(`network-facts.md` (in the solana-game skill's references folder)).

## Step 2: funding without faucet.solana.com

`npm run fund:devnet` follows `stack.json` `faucet.allowedRoutes`, in order:
1. One devnet `requestAirdrop` over RPC, with backoff. Public airdrops are rate-limited, so this
   sometimes fails. Never retry it in a loop.
2. devnet-pow, a proof-of-work faucet that runs on this computer. Ask before its first download: it
   installs with cargo, so it needs Rust.
3. The human opens the web faucet in their own browser and pastes the public address the script
   prints; then wait for the balance to arrive before going on. When checked on 2026-11-29, the faucet allowed 2 requests
   every 8 hours without signing in, and its page says AI agents should not use it.

Claude never opens, fetches or automates faucet.solana.com (faucet-guard blocks it). Never ask the
human for a seed phrase or key to "fund it for them": they send test SOL to the printed public address
themselves.

## Step 3: `npm run share`

### Devnet check
The script asks the target RPC for its genesis hash and compares it with devnet's in `stack.json`
`clusters.devnet.genesisHash`, with the RPC host as a second signal. Anything else (mainnet, testnet, a
local chain, an unknown host) stops the share, and mainnet-guard blocks mainnet-aimed commands as
well. Never "fix" this step by editing the check.

### A fresh program id
- Why: the template's address belongs to nobody's deployment, so every game gets its own program id,
  with an upgrade authority the human controls. This package never deploys the template address to a
  public network.
- What changes: a new program key in `.keys/devnet/` (never printed or read: only its path is passed),
  `declare_id!`, `Anchor.toml` and the client config, then a rebuild and fresh codegen (with
  `NO_DNA=1` for the Anchor CLI).
- These devnet keys are test keys. Never reuse them on mainnet, and never send real SOL to them.

### Deploy and config
- The live estimate is shown again for the rebuilt program. If the balance is short, go back to step 2,
  then rerun `npm run share`.
- The deploy runs against devnet only. If it fails halfway, the temporary buffer still holds devnet
  SOL. Run `npm run share` again; if that doesn't recover it, `npm run explain` has the steps. (A
  `close-buffers` script that gets that SOL back is planned for v0.2.)
- The config account is set up from `game.config.json`, signed by the game-master key in
  `.keys/devnet/`. Later setting changes go through `update_config`, with no redeploy.

### The production build
- Devnet mode: the banner reads "Devnet — test money", guest burners are included (this is a devnet
  build), and practice mode stays in as "Play the bot — no wallet".
- It points at the public devnet RPC, which is fine for a handful of friends. Never put a keyed RPC URL
  into the build or a `VITE_` variable: `rpc-key-guard` and the scan both catch it. A server-side proxy
  for a keyed RPC is planned for v0.2.
- The production build carries the strict content security policy (see `game-client`).

### The bundle scan
`npm run scan -- --dist` looks for keys, seed phrases, keyed RPC URLs and burner code where it doesn't
belong. Any finding stops the share:
1. don't host anything;
2. remove the secret from the code and rebuild;
3. if the secret was ever committed, pushed or hosted, treat it as leaked: `/solana-games:incident`
   prints what the human does next (Claude never runs those steps);
4. scan again.

## Step 4: check the rebuilt game

The program and the generated client changed, so run `npm run check -- --quick` if the script didn't.
done-guard asks for it anyway.

## After hosting (`hosting.md`)

1. `node scripts/check-link.mjs <link> --dist <game>/dist`, from this skill's folder (read-only).
2. Open the link yourself: the banner says "Devnet — test money", "Join as a guest" works, and the
   fund-a-friend flow works from a second device.
3. Check for wallet warnings (`hosting.md`).
4. The human plays a full match on a real phone and checks a slow machine (`playtest`).
5. Record the `devnet-share` milestone in `.solana-game/state.json` and save a checkpoint.

## What devnet is and isn't

- Everyone can see the program and every match, and anyone can call permissionless instructions such
  as `claim_timeout` and `close_match`. That's by design.
- Devnet can be slow, can have outages and can be reset. If the program disappears, run the share again.
- Friends can lose nothing of value. Don't call test SOL "free money", and don't promise uptime.
- Fund only people you know: every guest the host funds spends a little of the host's test SOL.

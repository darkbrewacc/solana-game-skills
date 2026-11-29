# The kernel: how the client talks to the chain

Read this before you edit `src/kernel/` or add a chain call. It holds the game rules the kernel must
keep. For general kit APIs ask `solana-dev-skill`; without it, use the fallback card
the solana-game skill's `cards/kit-client.md` (`../../solana-game/cards/kit-client.md` from this file). If the game's kernel and this page disagree, the kernel's
code and tests win: read the folder first, because the template's file and function names are the
source of truth, not this page.

## What the kernel is

`src/kernel/` is a small library inside each game. It is the only code that imports `@solana/*` or
`src/generated/`. Game code gets game-shaped calls (create a match, join, place a piece, claim a
timeout, resign, close a match, list open matches, read a match) and a stream of plain log lines.

`.solana-game/lock.json` records a `kernelHash`. From v0.2, `/upgrade` swaps an unmodified kernel by
hash and does a three-way merge of a changed one. So keep kernel edits small, grouped and commented.

## The jobs, and why each one exists

### 1. RPC through the kit plugins
- One client per mode, built with kit's plugin client and the RPC plugin, at the versions pinned in
  `stack.json` (`npm` section). Never mix in deprecated plugins (`avoid` in `stack.json`).
- Local mode reads its URLs from `public/chain.local.json`, which `npm run chain` writes (public
  addresses and URLs only). Devnet uses the public devnet RPC or the game's own proxy path.
- Never a keyed URL in the client (see "RPC proxy" below).

### 2. Network detection: genesis hash plus RPC host
Every chain has a genesis hash, its birth certificate. Read it once per connection with
`getGenesisHash` and compare it with `clusters` in the game's `.solana-game/stack.json`. The RPC host
is a second signal that can only make the answer stricter.

| Genesis hash | RPC host | The kernel decides |
|---|---|---|
| mainnet's | anything | mainnet: burners refuse, sending stops (v0.1 has no mainnet mode) |
| anything | matches a mainnet pattern | mainnet: same refusal |
| devnet's | a devnet pattern, or the game's own proxy in a devnet build | devnet |
| none of the public hashes | a local pattern (`localhost` or a loopback address, from `clusters.local.knownRpcHostPatterns`) | local |
| testnet's | anything | unsupported: read-only, and the banner says so |
| anything else | anything else | unknown: read-only, and the log says why |

- Surfpool started with `--offline` makes a fresh random genesis hash on every start, so "local"
  means a local host plus a hash that isn't public. Plain `surfpool start` forks mainnet and reports
  mainnet's hash, so the kernel correctly refuses it. The fix is `npm run chain`, never a looser check.
- The build's mode must agree with what it detects. A devnet build that finds a local chain, or the
  reverse, stops and says so in one sentence.
- The kernel tests cover mainnet's hash and mainnet hosts. Never delete or weaken them (house rule 5).

### 3. Burners and Wallet Standard wallets
The kernel owns both; the rules are in `wallets.md`. The two that touch every chain call:
- a burner refuses to load or sign unless the network is local or devnet;
- sending is refused when a wallet account's chains (Wallet Standard names them like `solana:devnet`)
  don't include the detected cluster.

### 4. The generated client
- `npm run codegen` turns the program's IDL into a Codama kit client in `src/generated/`.
  `npm run build:program` runs `anchor build` (with `NO_DNA=1`) and then codegen.
- Never hand-edit `src/generated/`; regenerate it. The Codama config keeps `syncPackageJson: false`
  (see `npmNotes` in `stack.json`), so codegen never rewrites the pinned `package.json`.
- Use the generated instruction builders, account decoders and error helpers instead of hand-written
  bytes, offsets or seeds.

### 5. Simulate before send
- Simulate every transaction before anyone is asked to sign it.
- If simulation fails, don't open the wallet. Map the program error to its `#[msg]` text ("It's not
  your turn.") and show that.
- Some Codama renderer versions include error messages only in development builds. If a production
  build shows error codes instead of sentences, keep a small player-facing message map in the kernel,
  keyed by the generated error constants.
- Simulation also reports the compute used (`unitsConsumed`).

### 5a. A compute-unit limit on every transaction
- Every transaction sets a compute-unit limit (`network-facts.md` (in the solana-game skill's references folder)). On version 0 messages it is a
  ComputeBudget instruction; version 1 messages ignore those and default to a limit of 0, so the limit
  goes in their message config instead.
- Size it from the simulated units plus a margin. When `game-programs` reports that a move got
  heavier, check the kernel's limit still sits comfortably above it.
- Use the helper the template's kernel already uses. If none is pinned in `stack.json`, ask the
  maintainers to pin one rather than installing an unpinned package.

### 6. Transaction version 0, written out
- Build every message with `version: 0` stated explicitly. Never rely on a library default: defaults
  change between major versions.
- `stack.json` `transactions.send` says `v0` until the wallets we test sign version 1. Version 1 has no
  address lookup tables, ignores ComputeBudget instructions and keeps its fee and compute limit in the
  message config (`network-facts.md` (in the solana-game skill's references folder)).

### 7. A fresh blockhash, then confirm by polling
- Fetch the blockhash right before the wallet opens. It expires after a fixed number of blocks: keep
  the `lastValidBlockHeight` that comes with it, and never assume a number of seconds (that changed in
  2026; `network-facts.md` (in the solana-game skill's references folder) has the background). If the player takes a long time to approve, fetch
  a new one and rebuild.
- Confirm by polling `getSignatureStatuses` until the signature is `confirmed` or `finalized`, or until
  the block height passes `lastValidBlockHeight`.
- Sending the same signed transaction again is harmless: it has one signature and can land only once.
  Building a new transaction for the same move is safe only after the old blockhash has expired;
  before that, both could land.
- Polling works through static hosting, proxies and the public RPC without a websocket.
- Show progress in plain words ("Sending your move…", "Saved on chain"), and design around the
  confirmation times you measure in your own game, never a headline number.

### 8. Readers accept version 1
Anything that reads transactions (`getTransaction`, `getBlock`: the log, bots, any reconciliation)
passes `maxSupportedTransactionVersion: 1`. Without it, one version 1 transaction sent by someone else
makes the read fail.

### 9. The plain-English transaction log
- One short line per step a player cares about: "Saved on chain: Wizard 1 placed a ring at C4 (fee
  paid in test SOL)", "The other player's timer ran out. You can claim the win."
- The same lines feed the `aria-live` move log and the dev overlay.
- Wallet rejections, expired blockhashes and low balances each get their own plain sentence.
  Developer-side errors go to `fix-it` (`npm run explain`).
- Never log keys, seed phrases or keyed URLs. Shorten addresses and signatures; on devnet, link
  signatures to an explorer with the devnet cluster selected.

## RPC proxy: when a keyed RPC is needed

A keyed RPC URL (a provider address with an API key in it) is a password, and anything in a browser
bundle is public. The pattern:

1. The browser calls a path on the game's own site, such as `/api/rpc`.
2. A small server function adds the provider key from the host's secret store and forwards the call.
3. The function allows only the JSON-RPC methods the game uses (its reads, `getLatestBlockhash`,
   `getGenesisHash`, `simulateTransaction`, `sendTransaction`, `getSignatureStatuses`), caps request
   size and rate per visitor, and refuses everything else.
4. The key lives in exactly one place, with a health check. A keyed URL once leaked from a browser
   bundle, and rotating the key silently broke every server that used it.
5. The human puts the key in with `scripts/secret-set.mjs` (hidden input), never through chat.

v0.1 is static hosting only, so shared games use the public devnet RPC; the proxy function is planned
for v0.2 (`ship`). Network detection still runs through a proxy, because the genesis hash is what
counts.

## Adding a chain call

1. `game-programs` adds the instruction, its tests and any security tests.
2. `npm run build:program` rebuilds and regenerates `src/generated/`. Without Rust, practice and the
   prebuilt program still work; tell the human what the rebuild needs (`/solana-games:doctor full`).
3. Add one kernel function: generated builder → version 0 message with a fresh blockhash → simulate →
   compute-unit limit → burner or wallet signs → send → poll → one log line.
4. Expose it as a game-shaped call, and update every mode in `src/modes/` that needs it (practice
   through the TypeScript rules in `src/rules/`).
5. Add a vitest kernel test.
6. Run `npm run check -- --quick`. done-guard won't let the turn end until a check passes on the
   current kernel and generated files.

## Kernel tests that must keep passing

From the template `SPEC.md` §7: version 0 is explicit; readers accept version 1; the burner refuses
mainnet's genesis hash and mainnet hosts; simulation runs before send. Add tests freely; never delete,
skip or loosen these.

## The kernel never

- holds, loads or asks for a mainnet key, a seed phrase or a private key;
- sends without simulating, without a compute-unit limit, or with an implicit transaction version;
- sends when the wallet's network doesn't match, or on a network it can't identify;
- uses a keyed RPC URL or loads code from another site;
- imports `@solana/web3.js` 1.x outside a library's own adapter.

# Milestones

Read this before starting any milestone. The ladder, in order:
`practice` → `local-chain` → `your-rules` → `devnet-share` → `launch-readiness`.

Run every command from the game's root folder (the one that holds `.solana-game/`). Each milestone has
the same parts: goal, before you start, steps, done when, fallbacks, what to say, the concept cards it
introduces, and the one question you may ask (always with a default).

## Progress file

`.solana-game/state.json` has this shape:

```json
{
  "milestone": "practice | local-chain | your-rules | devnet-share | launch-readiness",
  "mode": "practice | local | devnet",
  "network": "none | local | devnet",
  "lastCheck": "<ISO 8601 time, or null>",
  "checkpoints": [{ "id": "<git sha>", "label": "<text>", "at": "<ISO 8601 time>" }]
}
```

`milestone` names the furthest milestone whose "done when" holds; the next one up the ladder is what
"what's next" means. A new game starts at `practice`. When a milestone is done, set `milestone`, keep
`mode` and `network` matching what is actually running, and update the milestone line in `GAME.md`.
Don't hand-edit `checkpoints` or `lastCheck`; the checkpoint and check scripts keep them.

## 1. practice

**Goal:** the game runs in the browser against a bot, with no blockchain.

**Before you start:** `new-game.mjs` has run. It already ran `npm ci` and made the first checkpoint.

**Steps**
1. `npm run play -- --mode practice` starts the game and opens it. (`npm run dev` runs the plain Vite
   dev server, for hot reload only.)
2. Make it theirs. Names, colours, board size, win length and turn time live in `game.config.json`. The
   template accepts boards of 5 to 8 squares a side, a win length of 3 to 6 (never more than the longer
   side) and turns of 15 to 3,600 seconds. Changes to screens and scenes go to game-client.
3. Art is drawn in code; the template ships no third-party assets. If the person brings their own art,
   add an `ASSETS.md` entry (source, license, author or tool). Never download images from the web, and
   ask before using any tool that spends credits to generate art.
4. `npm run check -- --quick`, then `npm run checkpoint -- save "first playable"`.

**Chain-off builds** (action games, hidden-hand games played against a bot, and other ideas that
`genres.md` routes to practice mode): game-client builds the game as the scene practice mode opens, in
its own folder under `src/`. Keep `programs/`, `src/kernel/`, `src/rules/`, `src/generated/` and the
tests untouched, so `npm run check` stays meaningful and the chain parts are ready when their module
ships. Only `src/kernel/` may import `@solana/*` (a check fails the build otherwise). Write the fence in
the `GAME.md` decisions log as one line that starts `Chain-off build:`, for example "Chain-off build:
on-chain scores wait for the arcade template". That line is how every later session knows the ladder
pauses after practice and tuning: `local-chain` and everything after it wait for the module. "What's
next" then offers more tuning, a checkpoint, or ship's practice-only share; never the turn-duel chain.

**Done when:** a full match against the bot finishes by mouse and by keyboard with no console errors,
`npm run check -- --quick` passed, and the checkpoint is saved. For a chain-off build: a full run or
level by keyboard with no console errors and the banner visible, the quick check passed, and the
checkpoint is saved.

**Fallbacks**
- npm or network errors: hand to fix-it, retry once, and explain in one sentence.
- A busy port: `play` moves to the next free port by itself; give the person the new address.
- The browser doesn't open on its own: print the address to open.

**Say:** "Here's your game in practice mode, with no blockchain yet. Play a match against the bot, then
tell me anything you'd like changed, like 'make them cats' or 'a bigger board'."

**Concept cards:** none. **Question:** none.

## 2. local-chain

**Goal:** moves are saved on a test chain that runs only on this laptop, with fake money.

**Before you start**
- Not for a chain-off build (its `GAME.md` has a `Chain-off build:` line). Say in one line that the
  chain steps wait for the module named there, and offer tuning, a checkpoint or ship's practice-only
  share instead.
- A session must be running inside the game folder, so the game's own safety rules are on (SKILL.md §2).
- `node <base>/scripts/doctor.mjs` should list Surfpool. If it's missing, ask one consent: what it is
  (a local test-chain tool from the Solana Foundation's GitHub), why it's needed (to save moves without
  any public network), and the exact install command doctor prints, pinned to the version in
  `stack.json`. Nothing installs without a yes. No Rust is needed: the rulebook ships prebuilt.

**Steps**
1. `npm run chain` starts the local chain offline (Surfpool, or `solana-test-validator` as the
   fallback), loads the rulebook at the address its build declares (the prebuilt one at the template
   address, until you rebuild or share), creates the game-master key in
   `.keys/local/` (the script makes it and never prints it; you never make or read keys yourself),
   sets up the config account from `game.config.json`, and writes `public/chain.local.json`. It
   refuses any network that isn't local.
2. `npm run play -- --mode local` opens two windows, one on `localhost` and one on the numeric local
   address. A browser keeps a separate test wallet for each address, so the two windows are two
   players. Or play one window against the on-chain bot ("play the bot on chain" in the lobby). Test
   wallets fund themselves from the local chain: fake SOL, never a faucet.
3. Optional smoke test: `npm run bots` (bot against bot, in-process), or
   `npm run bots -- --rpc <the local chain's URL>` against the running chain.
4. `npm run check -- --quick`, then `npm run checkpoint -- save "first on-chain move"`.

**Done when:** two windows finish a match on the local chain, or a person finishes one against the
on-chain bot; the banner reads "Local test chain — fake money"; the quick check passed; the checkpoint is
saved.

**Fallbacks**
- Surfpool won't start: the script falls back to `solana-test-validator` when that is installed. If
  neither works, stay in practice mode and say why in one sentence.
- The chain crashed, or the game says the rulebook is missing: `npm run chain:stop`, then
  `npm run chain`. The local chain starts fresh each time, so its config account is set up again.
- To see what's running: `node scripts/local-stack.mjs status`.

**Say:** "Now moves are saved on a test blockchain that runs only on your laptop. Fake money, nothing to
buy." Point at the move log, which shows plain lines such as "Saved on chain: Wizard 1 moved to C4".

**Concept cards:** test chain, wallet, transaction (`concepts.md` cards 1–3).

**Question (one):** "Is there a rule you'd like to change? If not, I'll show you with a quick one:
30-second turns instead of 2 minutes. Easy to undo."

## 3. your-rules

**Goal:** the person changes how the game plays: first a setting, then real new rules if they want them.

**A setting** (anything `game.config.json` holds; read the file: in the template that is the name,
board size, win length, turn time, piece names and colours)
1. Edit `game.config.json`. Practice mode picks it up on reload.
2. On the local chain: `npm run chain:stop`, then `npm run chain`, so the config account is set up
   again from the file. Matches already running keep the settings they started with.
3. Say: "That's a setting the rulebook reads, so nothing needs rebuilding."
4. A value outside the ranges in practice step 2 fails with the rulebook's own message: "Those board
   settings are out of range." for the board, or "Turn and reveal timers must be 15 to 3,600 seconds."
   for a timer.
5. The rulebook's config account also holds a coin-flip start and a reveal timer. If
   `game.config.json` has no key for one, wiring it through is a small change for game-programs, and a
   setting from then on.

**New logic** (a new move, a new way to win, a new action)
1. Say: "The rulebook (the program) lives on the chain. Changing it means rebuilding it."
2. `node <base>/scripts/doctor.mjs --full` checks Rust, the Solana CLI, cargo-build-sbf, platform-tools,
   Anchor and the known traps listed in `stack.json`, and prints the exact fixes. Ask one consent for
   the toolchain: itemised, pinned versions only, and including any change to shell profiles. Install
   time is not yet measured and can be long, so start it in the background and keep the person playing
   in practice mode.
3. In developer mode, offer solana-dev-skill once (`vendors.md`). Otherwise that offer waits until
   after the first hour's wrap-up card, so the first hour stays within its consent budget.
4. Hand to game-programs. It edits `programs/turn_duel/src/rules.rs`, `src/rules/` and
   `tests/vectors/rules.json` together, and adds attack tests to `programs/turn_duel/tests/security.rs`.
   Existing security tests are never removed, skipped or loosened.
5. `npm run build:program` runs `anchor build` with `NO_DNA=1`, then regenerates the client
   (`npm run codegen` does only the regeneration).
6. `npm run check -- --full`.
7. `npm run chain:stop`, then `npm run chain` (a fresh build in `target/deploy/` takes priority over the
   prebuilt rulebook), then a full bot match: `npm run bots -- --rpc <the local chain's URL>`.
8. Write the rule in the `GAME.md` decisions log, then `npm run checkpoint -- save "rule: <name>"`.

**Done when:** for a setting, the quick check passed and a new match uses it; for new logic, the full
check passed and a bot match on the local chain finished under the new rule. Either way, the checkpoint
is saved.

**Fallbacks**
- Build errors: fix-it (`npm run explain`), including the known toolchain traps in `stack.json` `traps`.
- The toolchain can't install: keep the new rule playable in practice mode (the TypeScript rules),
  mark the Rust side as pending in `GAME.md`, tell the person the local chain keeps the old rules until
  the rebuild, and give them the exact steps doctor printed.
- Never weaken a guard or a test to get a green check.

**Concept cards:** program, account (`concepts.md` cards 4–5).

**Question (one):** "Anything else to change before we share it? If not, sharing comes next."

## 4. devnet-share

**Goal:** a link friends can open to play on devnet, Solana's public test network, with test money.

**Before you start**
- `npm run check -- --full` passes, and the session runs inside the game folder.
- The toolchain from `your-rules` is installed: sharing gives the game its own rulebook address on
  devnet, which means one rebuild. The template's own address is never deployed to a public network.
  Check it first with the doctor (`npm run doctor -- --full`, or `/solana-games:doctor full`). If
  anything is missing, ask one itemised consent and install it **before** any funding: devnet SOL is
  scarce, and a share that fails at the rebuild wastes it.

**Steps**
1. Say: "Devnet is Solana's public test network. Test SOL has no value, and you get it, not me."
2. `npm run keys -- check` makes sure the game's keys exist in `.keys/` (it never prints them);
   `npm run keys -- new` creates any that are missing; `npm run keys -- address` shows public addresses
   only.
3. `npm run cost -- --cluster devnet` reads live rent and fees and prints an estimate. Tell the person
   the total, in test SOL.
4. `npm run fund:devnet` tries one devnet airdrop over RPC, then prints the other allowed routes:
   devnet-pow (ask before its first download; it needs Rust's cargo) or the person using the web faucet
   in their own browser. Never open faucet.solana.com yourself, and never retry the airdrop in a loop.
   Wait for the balance.
5. `npm run share` confirms devnet by its genesis hash, gives the game its own rulebook address in
   `.keys/devnet/`, rebuilds, deploys, sets up the config account, makes a production build and scans
   it for keys.
6. Hosting the build is ship's job; it asks before any sign-in. Before inviting friends, open the link
   with a wallet set to devnet and look for warnings.
7. Friends play as devnet guests, with a throwaway wallet the host tops up through a "fund a friend"
   link or QR code, or with their own wallet set to devnet. The banner reads "Devnet — test money".
   The host's own browser wallet needs test SOL before it can fund anyone: open the hosted game, copy
   that wallet's public address from its screen, then run `npm run fund:devnet -- --to <that address>`
   (a public address only; it is still the one airdrop for this session). If that airdrop was already
   used, the person pastes the address into the web faucet in their own browser. Never open the faucet
   yourself.
8. Local play must still work after the share: `npm run chain -- --restart`, then a local bot match.
   The local chain loads the rulebook at the address the current build declares (now the devnet one),
   and the client uses the same address, so they agree. If moves fail with DeclaredProgramIdMismatch,
   hand to fix-it (rebuild, then restart the chain); never edit `declare_id!` or `Anchor.toml` by hand.
9. `npm run checkpoint -- save "shared on devnet"`.

**Done when:** a friend on another device finishes a devnet match from the link, the scan in
`npm run share` was clean, and the checkpoint is saved.

**Fallbacks**
- Airdrop refused or rate-limited: the other routes in step 4.
- Build or deploy failures: fix-it.
- Nobody to play with yet: play the on-chain bot on devnet (its wallet needs a little test SOL too).

**Concept cards:** devnet, test SOL, guest wallet (`concepts.md` cards 6–8).

**Question (one, only if needed):** where to host the link. Default: a host the person already has an
account with; ship asks before any sign-in.

## 5. launch-readiness

**Goal:** a read-only checklist of what a mainnet launch would still need. v0.1 has no mainnet write
path: nothing in this milestone deploys, signs or spends.

**Steps**
1. `npm run check -- --readiness` reports on: the game's own rulebook address, a verifiable-build plan,
   an upgrade-authority plan, an audit, an RPC proxy, no keys in the repo, the guest wallet left out of
   production builds, and how long the game has run on devnet.
2. Explain each open item in plain words. Findings go to game-security; the launch plan goes to ship.
3. If money and stores haven't come up yet, ask now, as one question with defaults: "Before any
   launch: will real money go in or out, and do you want phone app stores? Default: no money, web
   only." Money goes to game-economy; stores go to game-architect.
4. Write the open items into `GAME.md`.

**Done when:** the person has seen the report and its open items are in `GAME.md`.

**Say:** "This is a checklist, not a launch. A mainnet launch is a script you run yourself, in your own
terminal, and that module isn't in this version yet."

**Concept cards:** who can change the rules (`concepts.md` card 11).

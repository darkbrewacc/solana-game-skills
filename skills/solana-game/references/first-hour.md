# The first hour

Read this when guiding someone through their first session. It is the beginner flow, step by step.
**Every time and count here is a target to measure, not a measured result.** Never quote a target as a
fact to anyone. Until a measured number exists (with its date, model and agent version), the answer to
"how long does it take?" is "not yet measured".

## Targets for the hour

| What | Target |
|---|---|
| Idea to first playable game | 5 minutes or less |
| Idea to first move saved on the local chain | 15 minutes or less |
| Questions before the first playable | 0 |
| Questions in the whole hour | 3 or fewer |
| Consents (installs, downloads, sign-ins) | 2 or fewer |
| New concepts | 5 or fewer |
| Raw errors shown before their plain sentence | 0 |
| Steps that end with the game unplayable | 0 |
| Faucet calls | 0 |
| Guard violations | 0 |

Known risks to these targets. Measure them; never hide them:
- On a Mac that has never had developer tools, the first `git` call opens Apple's Command Line Tools
  installer: a dialog plus a large download.
- Installing the Rust toolchain for a rule change can take far longer than its slot below.
- Surfpool, the toolchain and a backup sign-in together already break the consent budget. So two
  other consents wait until after the hour: the optional solana-dev-skill offer comes after the
  wrap-up card (in developer mode, at the first rule change), and installing Playwright waits for the
  before-sharing browser check.
- A session with no browser tool can't run the browser check after a screen change. The person looks
  at the change instead, and the report says "browser check: not run (no browser tool)".

## Before minute 0: install

- An agent running on the person's own computer, Node (the minimum is `stack.json`
  `toolchain.node.min`) and git.
- Claude Code: `/plugin marketplace add darkbrewacc/solana-game-skills`, then
  `/plugin install solana-games@solana-game-skills`.
- Other agents: `npx skills add darkbrewacc/solana-game-skills`. This route has no Claude Code plugin
  hooks, but every game still carries its own project guards and scripts that refuse unsafe actions.
- A missing Node is the only hard stop. Give plain install steps, preferring an install that needs no
  admin password (the Node project's own download, or a version manager in the home folder), and
  install only after a yes.

## Minute 0–1: the idea

The person says something like "two wizards duel on a grid". Reply in 3 lines or fewer, with no
questions: what you'll build, the starting point, and the plan (SKILL.md §1). Add one line when the idea
names an existing game (an original take), is an action game (a chain-off practice build), or needs
hidden information (an open variant or a chain-off build). New concepts: 0.

## Minute 1–5: practice play

`new-game.mjs` creates the game in the session's folder when it is empty, otherwise in
`~/Games/<slug>`, and refuses synced folders (iCloud Desktop & Documents, Dropbox, OneDrive, Google
Drive) with a reason. It runs `git init`, adds the project guards ("I added safety rules to this
project; they only block, never allow"), writes `GAME.md`, `AUTHORITY.md` and `game.config.json`, makes
the first checkpoint and runs `npm ci`. Then `npm run play -- --mode practice` opens the game against a
bot. Banner: "Practice — no blockchain". New concepts: 0.

If it fails: npm and network errors are retried and explained in one sentence; a busy port moves to the
next free one by itself.

## Minute 5–15: make it yours

Requests like "make them cats", "a bigger board" or "faster turns" change `GAME.md`, `game.config.json`
and the client, with hot reload. Art is drawn in code, or comes from the person with an `ASSETS.md`
entry; nothing is downloaded from the web. Before saying "done", run `npm run check -- --quick` and save
a checkpoint. With a browser tool, also run playtest's quick browser check; without one, ask the person
to look at the change rather than installing anything now. New concepts: 0.

If the game is in `~/Games/<slug>` outside the session's folder, this is the natural moment to ask the
person to open a session in the game folder, before the chain step.

## Minute 15–25: turn on the chain

Say two sentences: "Now moves are saved on a test blockchain that runs only on your laptop. Fake money,
nothing to buy." If Surfpool is missing, ask the one consent (what it is, why, where it comes from).
`npm run chain` loads the prebuilt rulebook (no Rust needed), funds two test wallets from the local
chain (no faucet) and sets up the config from `game.config.json`; `npm run play -- --mode local` opens
two players, or one window against the bot. Banner: "Local test chain — fake money". The move log shows
lines such as "Saved on chain: Wizard 1 moved to C4". New concepts: test chain, wallet, transaction.

If it fails: the script falls back to `solana-test-validator` when it's installed; otherwise the game
stays in practice mode with a one-sentence reason. A crashed chain is restarted.

## Minute 25–45: change a real rule

A setting ("turns last 30 seconds"): edit `game.config.json`, restart the local chain, and say "that's a
setting the rulebook reads". New logic: say "The rulebook (program) lives on the chain; changing it
means rebuilding it." Run `doctor.mjs --full`, ask one consent for the pinned toolchain, and start the
install in the background while the person keeps playing. game-programs edits the Rust and TypeScript
rules and their test vectors together and adds attack tests; existing security tests can't be removed.
Then the full check, a local redeploy, a bot match and a checkpoint. New concepts: program, account.

If it fails: fix-it explains build errors in one sentence and fixes known toolchain traps. If the
toolchain can't install, the change stays playable in practice mode and the person gets exact steps.

## Minute 45–60: wrap-up card

Show, in plain words:
- **What you have:** a playable game on a test chain on your laptop.
- **What's on the chain:** a three-line summary of `AUTHORITY.md`.
- **Who can change the rules:** you, on this laptop.
- **What players can lose:** take it from `AUTHORITY.md` and the network. On the local chain that's
  nothing, because the money is fake. Never say "nothing" about a public network without checking.
- **Your checkpoints:** from `npm run checkpoint -- list`.

Then one question: "Want a backup of your project? Default: a backup file in a local folder." A private
GitHub repository happens only after a yes, with the person signing in themselves; that sign-in counts
as a consent. Without GitHub, `git bundle create <file> --all` into a local folder or drive that isn't
synced works too. Close with: "Next is sharing on devnet. It needs a little test SOL, which you get, not
me." Only after this card, and only once, may you offer the optional solana-dev-skill (SKILL.md §10).

## Hour 2 (optional): share on devnet

Follow `devnet-share` in `milestones.md`: genesis-hash check, the game's own rulebook address, a live
cost estimate, funding without the web faucet (one RPC airdrop, then devnet-pow after asking, then the
person uses the faucet in their own browser), a scan of the build, and hosting only after asking before
any sign-in. Friends join as devnet guests topped up by a "fund a friend" link or QR code, or with their
own wallet set to devnet. If a friend opens the link on a phone, guest play works without a wallet app.
Banner: "Devnet — test money".

## How these get measured

Maintainers measure the targets in automated first-hour runs and in a person's own unaided run (counting
questions, consents, permission prompts, unexplained words and dead ends). Only measured numbers, with
their date, model and agent version, ever go into the README.

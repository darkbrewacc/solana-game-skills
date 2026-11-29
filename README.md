# solana-game-skills

solana-game-skills is a Claude Code plugin, and a set of agent skills for other coding agents, that
helps you turn a game idea into a working Solana game even if you have never touched a blockchain.
You describe the game; Claude starts it as a practice game in your browser, moves its rules onto a test
chain on your laptop and helps you share it with friends on devnet, Solana's public test network. It
comes with guardrails designed to keep keys and real money away from Claude (seatbelts, not a sandbox).

**Community project, not affiliated with the Solana Foundation, Anza or Anthropic.**

It needs a coding agent that runs on your own computer, because the test chain and the game windows
run there. A chat in a web browser can't do it.

## Install

**Claude Code.** Type these two lines in Claude Code:

```text
/plugin marketplace add darkbrewacc/solana-game-skills
/plugin install solana-games@solana-game-skills
```

**Other agents** (Codex, Cursor and others; needs Node 22.20 or later):

```sh
npx skills add darkbrewacc/solana-game-skills -g
```

`-g` installs the skills for your user account, so your agent finds them in every folder, including
`~/Games/<name>`, where your game may be made. Without `-g`, they land only in the folder where you
ran the command, and your agent won't find them once you open a game that lives somewhere else.

These are the only install strings this project publishes. Anything else is a fork or a look-alike:
see [SECURITY.md](SECURITY.md#genuine-install-strings).

### What each channel protects

| Protection | Claude Code plugin | `npx skills` |
|---|---|---|
| Skills, their scripts and the starter game | Yes | Yes |
| House rules inside every skill (instructions the agent follows) | Yes | Yes |
| Slash commands (`/solana-games:…`) | Yes | No: ask in plain words ("start a new game", "what's next?") |
| Plugin hooks in every session: block pasted keys, reading key files, mainnet commands and the faucet | Yes | No |
| Each game's own guards in `.claude/settings.json` | Yes, when Claude Code is opened in the game folder | Only in Claude Code opened in the game folder; other agents ignore that file |
| Each game's git pre-commit secret scan (new-game turns it on by pointing git's `core.hooksPath` at `.githooks`) | Yes | Yes |
| Script refusals: local scripts refuse non-local networks, sharing refuses anything but devnet, and v0.1 has no mainnet write path at all | Yes | Yes |

## Before you start

Four words you'll meet: **SOL** is Solana's money. **Devnet** is Solana's public test network, where
SOL is free test money with no value. **Mainnet** is the real network, with real money; v0.1 has no
step that changes anything there. A **faucet** is a web page or tool that hands out free test SOL.

- **Node 22.20 or later, and git.** That is all practice mode needs.
- **For the local test chain:** Surfpool. Claude asks once before installing it, and
  `solana-test-validator` works as a fallback.
- **Only when you change the on-chain rules or share on devnet:** the Rust, Solana CLI and Anchor
  toolchain. Run `/solana-games:doctor full` (in other agents, ask "check my setup for building
  programs"). It checks your machine and prints the exact fixes; Claude installs the pinned versions
  only after one yes.
- **macOS or Linux.** v0.1 supports macOS and Linux. On Windows, run the whole project inside WSL2:
  the agent and the game, not only the chain steps. The safety hooks start with a POSIX shell (`sh`),
  so they can't run in native Windows ([SECURITY.md](SECURITY.md#known-gaps), gap 13). WSL2 hasn't
  been tested yet.
- **Where your game goes:** the folder you opened Claude in, if it is empty; otherwise
  `~/Games/<name>`. Synced folders (iCloud Desktop & Documents, Dropbox, OneDrive, Google Drive) are
  refused, because a sync conflict can wipe a working project.

## Your first hour

What happens, step by step. The times are **targets, not measurements** (see
[Measured results](#measured-results)).

1. **Say your idea.** "Two wizards duel on a grid." Claude replies in a few lines: what it will build
   and which starter game it uses. It asks no questions first. If your idea names an existing game, it
   becomes an original take with new names and art. An action game is built in practice mode without
   the chain for now, and a game built on hidden cards gets a face-up version or a practice-mode build;
   either way, Claude says why in one line.
2. **Play the practice game.** `/solana-games:new` copies the starter game into a new folder, sets up
   git and the game's guards, opens it in your browser against a bot and runs a quick check of the
   code: no blockchain, no wallet, no faucet ("Practice — no blockchain"). Ask for changes ("make them cats") and Claude edits the game,
   checks it and saves a checkpoint. *Target: playable within 5 minutes.* If the game landed in
   `~/Games/<name>`, Claude asks you to open a session there before the chain step, so the game's own
   safety rules switch on.
3. **Turn on the local test chain.** `/solana-games:next` starts a test chain that runs only on your
   laptop, loads the prebuilt rulebook (the program) and gives each browser window a test wallet with
   fake SOL. The `localhost` and `127.0.0.1` windows are two different players. The banner says "Local
   test chain — fake money". *Target: first on-chain move within 15 minutes.*
4. **Change a rule.** A setting, such as a shorter turn timer, changes in `game.config.json` and the
   on-chain config with no rebuild. New logic means rebuilding the program: Claude checks your
   toolchain, asks once before installing it, edits the on-chain rules and the practice rules together
   and runs the tests, including security tests it can add to but never remove.
5. **Share on devnet.** `/solana-games:share` confirms the network is devnet, estimates the cost from
   live rent and deploys your own copy of the program. That copy gets its own address, which means a
   rebuild, so Claude checks your toolchain before asking for any test SOL. Test SOL comes from one
   airdrop request, then a proof-of-work faucet after asking, or the web faucet in your own browser;
   Claude never uses faucet.solana.com. It scans the build for keys and asks before signing in to a
   host. Friends play from your link with a guest wallet you fund, or their own wallet set to devnet
   ("Devnet — test money").

If a chain step fails, the game stays playable in practice mode and Claude explains why in one
sentence. Steps 1 to 3 need no Rust: the local chain loads the prebuilt program.

*Targets for the hour:* first playable within 5 minutes, first on-chain move within 15 minutes, no
questions before the first playable, zero faucet calls and zero guard violations. None of these has
been measured yet.

## Commands (Claude Code)

| Command | What it does |
|---|---|
| `/solana-games:new [idea]` | Turns an idea into a playable practice game: copies the starter, sets up git and guards, opens it against a bot. Works with no idea too. |
| `/solana-games:next` | Says what the next milestone is in two lines, then does it: practice → local chain → your rules → devnet share → launch readiness (read-only in v0.1). |
| `/solana-games:play` | Starts or restarts the game in the furthest mode that works: the local chain if it's on, otherwise practice. |
| `/solana-games:fix` | Explains the last failure in one sentence, applies the safe fix and checks again. Asks before anything risky. |
| `/solana-games:check` | Answers "is my game OK and safe right now?" with one plain summary of the tests, scans and guard checks. |
| `/solana-games:doctor [full]` | Checks your computer (Node, git, disk, folder, Surfpool; `full` adds Rust, Solana CLI, Anchor and known traps) and prints exact fixes. |
| `/solana-games:share` | Puts the game on devnet with a link friends can play. |
| `/solana-games:incident` | For a leaked key or RPC key: prints what you do in the next ten minutes. Claude never runs those steps for you. |

Other agents have no slash commands: say what you want in plain words and the `solana-game` skill runs
the same scripts. Every game also works with no agent at all, through the scripts in its
`package.json` (`npm run play`, `npm run check`, `npm run chain` and the rest).

## Skills

| Skill | What it does |
|---|---|
| `solana-game` | Start here. Turns an idea into a running game, walks the milestones and keeps the plan in `GAME.md`. |
| `game-architect` | Decides what lives on the chain and what stays on the device, writes `AUTHORITY.md` (what lives where and who can change it) and checks app-store rules. |
| `game-programs` | Game-shaped on-chain rules in Anchor: matches, turns, timers, commit-reveal, closing accounts, with their tests. |
| `game-client` | The browser side: the Phaser game, practice mode, wallets and transactions, all through one kernel folder. |
| `playtest` | Runs the local world (dev server, test chain, bots) and proves the game works before Claude says "done". |
| `fix-it` | Turns any failure into one plain sentence and applies the safe fix. |
| `game-security` | Finds how your game could be cheated before players do: a checklist and attack tests that only ever grow. Lite in v0.1, and not an audit. |
| `ship` | Devnet sharing and a read-only mainnet readiness check. |
| `game-economy` | Keeps rewards free-play and explains why tokens, SOL prizes and paid items wait for a later module. |
| `realtime` | Guidance only in v0.1: when a game truly needs real-time play and a rollup, and what that costs. |

The skills own the game layer. For general Solana APIs they defer to vendor skills when you have them:
the Solana Foundation's solana-dev-skill, and the skills from MagicBlock, Metaplex and Solana Mobile.
They still work without them.

## The starter game: turn-duel

- **The game:** an original two-player grid duel. Take turns placing pieces; the first to line up a
  row wins, and a full board is a draw. Each turn has a timer, and either player can resign.
- **On-chain rules, no server:** the program checks every move and decides the winner. Practice mode
  plays the same rules in TypeScript against a bot, and shared test cases keep the two in step.
- **Holds nothing of value:** no tokens, no prizes. The only SOL that moves is transaction fees and
  refundable account deposits.
- **No Rust needed at first:** a prebuilt program ships with it. You only build when you change the
  rules.
- **Easy to reskin:** name, board size, line length, turn time and piece names and colours live in
  `game.config.json`. All art is drawn in code, so there are no third-party assets.
- **Accessible:** full keyboard play, shapes as well as colours for each player, a visible countdown,
  and no motion when your system asks for reduced motion.
- **Not a fit for its on-chain rules yet:** games with hidden hands or fog of war (everything on a chain
  is public; see [what famous games teach](docs/famous-games.md#6-all-on-chain-state-is-public)), and
  real-time action games. Claude builds those in practice mode instead, as step 1 of the first hour
  describes.

The full contract is in [SPEC.md](skills/solana-game/templates/turn-duel/SPEC.md).

## Safety model

- **Claude is told never to sign a mainnet transaction, v0.1 has no mainnet write path, and no
  production key is part of the flow.** The launch-readiness check only reads.
- **Test keys stay in their box.** Local and devnet keys live in the game's gitignored `.keys/` folder.
  A script creates them without printing them, and tools get them by file path only.
- **No faucet.solana.com.** Its page asks AI agents not to use it, so Claude doesn't.
- **Free play by default.** Tokens, SOL prizes, paid entry, paid random items and NFT perks are fenced
  off until their module ships. Claude says why and offers a safe option.
- **It asks first** before installs, first-time tool downloads and sign-ins.
- **Guards are seatbelts, not a sandbox.** They catch common mistakes by matching patterns, and a
  determined process can get around them. The real protection is keeping production keys and seed
  phrases out of every place Claude works: nothing in the flow puts one there, so don't either.

Never paste a private key or seed phrase into any chat. If you did and it holds funds, move the funds
to a new wallet. [SECURITY.md](SECURITY.md) lists what the guards cover, their known gaps and how to
report a problem.

## What's in v0.1 and what isn't

**In v0.1** (details in [CHANGELOG.md](CHANGELOG.md)):

- the ten skills and eight commands above, and the turn-duel starter game;
- package scripts (`doctor`, `new-game`) and each game's own scripts: play, local chain, bots, checks,
  keys, scans, checkpoints, devnet funding, sharing and cost estimates;
- eleven plugin hooks, project guards written into every game, and scripts that refuse unsafe actions;
- one pinned version set (stack `2026.11`), the [learn cards](docs/learn/README.md) and
  [what famous games teach](docs/famous-games.md).

**Later.** This is the plan; it can change.

| Planned for | What |
|---|---|
| v0.2 | Mainnet launch for games that hold no player funds: a deploy script that you run in your own terminal after typing a confirmation. A full security review (`/audit`) and moving a game to a newer stack (`/upgrade`). |
| v0.3 | An action-game template with a small referee server, and anti-cheat. |
| v0.4 | Social-login wallets, and an assets module for badges and items. |
| v0.5 | A real-time rollup template and the economy module, behind strict gates. |
| v0.6 | Guides for Godot, Unity and mobile. |

## Versions

Every pinned version lives in one file, [stack.json](skills/solana-game/stack.json) (stack `2026.11`,
checked 2026-11-29). [docs/versions.md](docs/versions.md) is a readable table generated from it. A new
release joins the stack only when it is at least 14 days old and CI passes on it; security fixes are
the exception, and any other exception is recorded in stack.json with its reason. Each game copies
the stack file when it is created and never upgrades by itself.

## Measured results

**Not yet measured.** No eval runs or first-hour journey runs exist yet. When they do, this section
will show the measured numbers with the date, model and Claude Code version. Until then, the times in
[Your first hour](#your-first-hour) are targets only.

## Learn more

- [docs/learn](docs/learn/README.md): twelve short cards that explain Solana in game terms.
- [docs/famous-games.md](docs/famous-games.md): lessons from famous and failed web3 games, with dates
  and sources.
- [docs/network-facts.md](docs/network-facts.md): the numbers that change (slot time, fees, rent) and
  how to read them live.
- [docs/architecture.md](docs/architecture.md): how the parts fit together.

## Contributing

Every lesson becomes a check: a test, a guard rule, an `errors.json` entry or an eval case. Start with
[CONTRIBUTING.md](CONTRIBUTING.md). AI agents working on this repository read [AGENTS.md](AGENTS.md).
Report security problems privately, as [SECURITY.md](SECURITY.md) explains.

## License

MIT, see [LICENSE](LICENSE). Copyright (c) 2026 solana-game-skills contributors. Names of games,
companies and products mentioned in these docs belong to their owners.

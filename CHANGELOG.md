# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and version numbers follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Every change to hook or guard code gets its own line, so you can see what will run on your machine
before you update.

## [Unreleased]

Planned as 0.1.0, the first release: play, then chain. One starter game that goes from an idea to a
devnet link. Nothing here has been released yet.

### Added

- **Plugin and marketplace.** The Claude Code plugin `solana-games` in the `solana-game-skills`
  marketplace. The same skills install into other agents with
  `npx skills add darkbrewacc/solana-game-skills`.
- **Skills:** `solana-game` (start here), `game-architect`, `game-programs`, `game-client`,
  `playtest`, `fix-it`, `game-security` (lite: checklist and attack tests), `ship` (devnet share and a
  read-only launch-readiness check), `game-economy` and `realtime` (guidance and fences only; their
  modules ship later).
- **Commands (Claude Code):** `/solana-games:new`, `:next`, `:play`, `:fix`, `:check`, `:doctor`,
  `:share` and `:incident`.
- **Starter game `turn-duel`:** an original two-player grid duel with fully on-chain rules and no
  server. It has a practice mode against a bot with no chain, a prebuilt program with its IDL and
  checksums, settings in an on-chain config account, an optional commit-reveal coin-flip start, rules
  test vectors shared by the program and the practice mode, security tests that can grow but not
  shrink, burner wallets that refuse mainnet, a network banner and keyboard play.
- **Package scripts:** `doctor.mjs` (quick and full checks that print exact fixes and install nothing
  by themselves) and `new-game.mjs`.
- **Game scripts:** play, local chain, bots, check (quick, full and read-only readiness), program build,
  client codegen, keys, secret scan, checkpoints, devnet funding, devnet share, cost estimate, error
  explainer with its `errors.json` catalogue, and `secret-set.mjs` for humans only.
- **Guards (new hook code):** `paste-guard`, `key-guard`, `mainnet-guard`, `rpc-key-guard`,
  `commit-guard`, `faucet-guard`, `guard-integrity`, `test-tamper-guard`, `supply-chain-guard`,
  `done-guard` and `session-status`, behind a POSIX `sh` wrapper that fails closed for sensitive input
  when node can't run. Project guards are written into every game, and scripts refuse unsafe actions
  on their own.
- **Guard hardening after a red-team review (2026-11-30):** hook input of any size is read completely
  (inputs over about 64 KB used to pass unchecked); commands whose script the guards can't read
  (from `/dev/stdin`, `xargs`, computed names) are blocked when they look sensitive; extra wrappers
  such as `setsid`, `flock`, `tmux` and `screen` are unwrapped; a command that changes `HOME` for the
  Solana CLI counts as an unknown network; recursive readers and copiers (`grep -r`, `tar`, `cp -r`,
  `rsync`, `rg --hidden`) can't walk a folder that holds `.keys/`; git plumbing that skips the
  pre-commit scan is blocked in games. Regression cases were added for each.
- **Doctor fixes (2026-11-30):** it never runs the Anchor CLI while the Solana tools are missing
  (Anchor's version manager would then download a Solana installer by itself), and it prints exact
  commands to install the pinned Surfpool into ~/.local/bin without an admin password.
- **Guard hardening, second pass (2026-11-30).** Each line is a change to code that runs as a hook:
  - The analyzer follows the shell commands inside script files Claude runs (and files preloaded with
    `--import`, `-r` or `--loader`), symlinked or renamed Solana CLIs, unknown wrappers that run a
    chain tool, shell or interpreter, and awk's `system()`; the game's own `scripts/` and the
    package's scripts stay trusted.
  - PowerShell commands are normalised before checking: backtick escapes, `&` and `.` call operators,
    `iex`, `cmd /c`, `Start-Process` and `-EncodedCommand`; unresolvable indirection that looks
    sensitive is denied.
  - MCP inputs are walked in full: nested command fields, path arrays, `file://` URLs and
    `ReadMcpResourceTool` (now in key-guard's matcher); `description` and `title` are skipped only on
    the shell tools.
  - key-guard: `solana-keygen new|grind` with a screen outfile (`-`, `/dev/stdout` ...) is denied;
    helper scripts that read key files are denied; keypairs are found in more encodings (space-separated
    numbers, hex with separators, unpadded base64 and base64url, `\xNN` byte strings), each still
    verified by its public key.
  - mainnet-guard: comments and refusal lines no longer count in script files; more send APIs
    (`sendAll`, `sendEncodedTransaction`, `rpcAndKeys`, `program.rpc.x()`, `send_legacy_transaction`);
    Solana MCP tools need a top-level devnet or local signal for many more write verbs, and a
    `network` key buried in free-form args no longer counts.
  - rpc-key-guard: bare API keys in public variables, key constants or public env variables inside
    client URLs, and `sed -i`/`perl -pi` edits of client files are denied; Solana addresses are not
    mistaken for keys.
  - commit-guard: bundled short flags (`-fA`), files written and committed in the same command,
    `--git-dir`/`--work-tree`/`GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE` inside a game, and every commit
    a push would send (not just HEAD against its upstream).
  - faucet-guard: the package's and the game's own scripts are trusted; elsewhere a script counts as
    faucet use only outside comments and refusal lines; awk counts only when it runs commands.
  - guard-integrity: protects the game's `.claude/skills|commands|agents/`, `scripts/check.mjs`,
    `scripts/scan.mjs` and `scripts/lib/game.mjs`; blocks user settings that set `disableAllHooks` or
    turn the plugin off, and `claude plugin disable|uninstall solana-games`; accepts `./.githooks/`;
    lets prettier run over a game whose `.prettierignore` leaves the safety files out.
  - test-tamper-guard: flipped assertions, early returns, `|| true`, `cfg_attr(..., ignore)`,
    `should_panic`, config edits that exclude security tests, and `--skip`/`--exclude` filters that
    match real security test names or paths.
  - The no-Node fallback in `run.sh` keeps `description`/`title` except on shell tools and knows the
    new guard files and key shapes; its parity test grew.
  - session-status warns when a session was opened in a game subfolder (the game's hooks don't load).
  - Game settings set `disableAllHooks: false` and `disableSkillShellExecution: true`.
  - The watched hash skips symbolic links everywhere; `lock.json` gains `startHash`, which done-guard
    now uses (the old `kernelHash` comparison could never match); `guardsHash` covers the new
    protected files.
- **Scripts and docs (2026-11-30):** new-game refuses existing git repositories and incomplete
  templates, never commits files already in the folder, keeps agent skill folders out of git, fills
  the name into every top-level doc, copies the doctor into each game (`npm run doctor`) and labels its
  first checkpoint "new game from the starter". The doctor no longer needs `parseArgs`, judges the host
  Rust in the Rust check, explains Linux ARM64 and the Windows guard shell, and detects the avm trap.
  `npm run fund:devnet -- --to <address>` funds a host's browser wallet. The error catalogue points at
  `npm run doctor` and explains `DeclaredProgramIdMismatch`. check-link and the evals lint work through
  symlinks. House rule 2 now says the game's own scripts make keys.
- **Versions:** stack `2026.11` in `skills/solana-game/stack.json` (checked 2026-11-29), with the
  14-day rule, the avoid list, known-compromised versions and known toolchain traps. `docs/versions.md`
  is generated from it.
- **Fallback cards** for when vendor skills aren't installed.
- **Docs:** `architecture.md`, `contributing-skills.md`, `network-facts.md`, `famous-games.md`,
  twelve learn cards, README, SECURITY, CONTRIBUTING, AGENTS.md, and issue and pull request templates.
- **Evals and CI** following the layout in `docs/architecture.md`.

### Not in 0.1.0

- No mainnet write path. Mainnet steps are planned for 0.2, as scripts the human runs.
- No action-game, real-time or creature-collection template, and no economy, assets or social-login
  wallet module.
- No subagents and no bundled MCP server.
- Measured results: not yet measured.

### Security

- The guards' known gaps are written down in `SECURITY.md`. They are seatbelts, not a sandbox.
- `SECURITY.md` known gaps also say that done-guard and session-status only run when Claude Code is
  opened in the game folder (gap 5), and that the hooks can't run on Windows outside WSL (gap 13).

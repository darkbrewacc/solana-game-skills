# Known issues

Open findings from the adversarial review of 2026-11-30 (four reviewers: a guard red team, a fact
audit, a beginner read-through and a scripts/CI check). Fixed findings are in CHANGELOG.md. Each line
is the reviewer's summary, shortened; the fix is still to be done. Contributions welcome: see
CONTRIBUTING.md.

## Guards

- **high** `guards-commit-guard-one-command-and-plumbing`: commit-guard checks git's state before the command runs and only understands literal flags. Partly fixed: git plumbing is now blocked in games and --no-verify was already blocked; bundled short flags in one combined add-and-commit command still rely on the pre-commit scan.
- **high** `guards-skill-shell-injection-unhooked`: Skills and command files can run shell commands through `!` injection, and per the Claude Code docs PreToolUse hooks don't fire for those commands; the PreSkillShellCommand event does.
- **high** `guards-unknown-wrappers`: Only a fixed list of wrappers is unwrapped. Partly fixed: setsid, flock, tmux, screen and similar wrappers are now unwrapped; awk system(), just/task recipes and symlinked CLIs are not yet followed.
- **medium** `done-guard-kernelhash-contract`: done-guard.mjs:29-31 handles 'No code check yet: fine if the code is still exactly what the game started with' by comparing `game.lock.kernelHash === watchedHash(root)`.
- **medium** `guards-faucet-false-positive-own-scripts`: faucet-guard denies running any script whose source text contains the faucet hostname.
- **medium** `guards-hooks-no-onfailure-block`: The protective hooks don't set onFailure: "block".
- **medium** (starter game) `guards-integrity-second-layer-scripts`: The protected .githooks/pre-commit only runs 'node scripts/scan.mjs --staged' (architecture §4).
- **medium** `guards-integrity-user-level-kill-switch`: guard-integrity protects the game's own settings, but not the user-level switches that turn every guard off.
- **medium** `guards-keygen-outfile-stdout`: solana-keygen writes the new keypair JSON to stdout when the outfile is '-', or /dev/stdout with --force.
- **medium** (starter game) `guards-mainnet-fp-game-scripts`: For a script file, mainnet-guard denies when any mainnet URL literal appears anywhere in the file and any send-looking word appears anywhere, comments included.
- **medium** `guards-mcp-input-coverage`: MCP tool inputs are only half-walked: - Command strings are read only from top-level string fields.
- **medium** `guards-mcp-write-verbs-allow-by-default`: For Solana MCP tools, checkMcp only denies tool names that contain a word from a fixed write-verb list.
- **medium** `guards-powershell-parsed-as-sh`: PowerShell tool commands go through the POSIX sh parser, so PowerShell's own indirection and escapes hide commands from every guard on Windows.
- **medium** `guards-rpc-key-split-forms`: The guard only recognises an API key when it sits inside a URL.
- **medium** `guards-script-files-not-followed`: When an interpreter runs a script file, the analyzer reads its text (mainnet-guard checks it for send calls) but never extracts the shell commands it starts.
- **medium** `guards-test-tamper-semantic-loosening`: loosening() counts tests, assertion calls, a fixed set of skip markers and four literal tautologies.
- **low** `coh-17`: The guard tables don't match what actually runs.
- **low** `guards-integrity-false-positives`: Running a formatter over the whole game, or setting hooksPath with an equivalent spelling, is denied, and the deny message doesn't say how to proceed.
- **low** `guards-key-encodings-missed`: Keypair detection only recognises decimal arrays with commas, contiguous base58, contiguous 128-character hex and padded base64.
- **low** `guards-runsh-fallback-gaps`: Without Node, the fallback strips "description" and "title" fields wherever they appear in the JSON, so a key inside an MCP issue description isn't seen.
- **low** `guards-send-api-gaps`: SEND_RE misses several transaction-sending APIs, so inline code with an explicit mainnet URL that sends through them is allowed.
- **low** `guards-subfolder-session-no-project-hooks`: Claude Code loads project hooks only from the launch folder's .claude/, with no parent-folder fallback.
- **low** `guards-windows-no-git-bash-blocks-all`: The writers' open issue says the guards fail open on Windows when PowerShell runs hooks.
- **low** (starter game) `hash-libs-disagree-on-symlinks`: The two implementations of the §7a watched hash treat symlinks differently: - scripts/lib/hash.mjs skips symlinks (it uses Dirent.isFile and lstat); - guards/lib/hash.mjs hashes a symlinked file by its target's bytes, and follows a symlinked top-level...

## Skills

- **medium** `FC-05`: The package describes the Godot Solana SDK's SKILL.md as covering only native Godot builds.
- **medium** `coh-02`: Two instructions can make Claude ask before the first playable game, which contradicts the router's 'ask nothing before the first playable'.
- **medium** `coh-04`: Chain-off builds (action games, and hidden-hand games against a bot) are supposed to pause the ladder after practice, but nothing machine-readable says a game is chain-off, and /solana-games:next and ship assume the turn-duel chain.
- **medium** `coh-09`: realtime gives its AUTHORITY.md rows in a 5-column shape with explanations inside the override column.
- **medium** (starter game) `coh-12`: The contract says local play always loads the program at the fixed template address, and that a rebuilt target/deploy/turn_duel.so takes priority.
- **medium** (starter game) `coh-13`: Friends get test SOL when the host approves a 'fund a friend' link in the host's own browser, using 'their devnet wallet or burner'.
- **low** `FC-06`: The package's descriptions of solana-dev-skill don't match the version it pins.
- **low** `FC-11`: Several files call gum-react-sdk the only JavaScript session-key client, and say flatly that no kit-based client exists.
- **low** `FC-12`: Some lesson sentences about named third parties go further than the corrected fact-check wording.
- **low** `FC-14`: Several skill lines state legal conclusions as universal fact, for example that paid pools 'are gambling' or that a token sale 'turns players into investors'.
- **low** (starter game) `FC-15`: The required game footer promises players 'We never DM you'.
- **low** `FC-16`: Skills cite docs/network-facts.md as the source for dated network facts.
- **low** `FC-18`: Some files state planned v0.2 features as certain.
- **low** `FC-22`: game-architect's store table shows the Solana dApp Store rule as a dated fact, alongside the fact-checked Steam, Apple and Google Play rules.
- **low** `coh-14`: On the 'new logic' path, the scripted first hour breaks its own consent target, and first-hour.md's list of known risks doesn't say why.
- **low** `coh-15`: Skills used in players' sessions tell Claude to edit package files.
- **low** `coh-16`: House rule 2 says 'Never create ...
- **low** (starter game) `coh-19`: The skills list coin-flip start and reveal timers as game.config.json settings, but neither architecture §4's game.config.json contract nor the template's config has them.
- **low** `coh-23`: Several skills point at the fallback cards by repository path (skills/solana-game/cards/).
- **low** `coh-26`: Skills cite fact-check ids (C1, G4, C5, C11, G2, C7 and others) that neither readers nor Claude can look up, because the fact-check file isn't in the package.

## Docs, commands and evals

- **medium** (starter game) `FC-09`: Several docs describe template files and script behaviour as shipped in v0.1 when they don't exist yet, or say they come from the wrong place.
- **medium** `coh-03`: The idea-to-playable journey eval gives 3 of its 7 grader weight points to a passing quick check, but neither /solana-games:new nor router §2 ever runs one.
- **medium** `coh-05`: /solana-games:share and the devnet-share milestone fund devnet before checking the toolchain that `npm run share` needs to rebuild.
- **medium** `coh-06`: The README tells other-agent users to run `npx skills add darkbrewacc/solana-game-skills` with no folder or scope guidance.
- **low** `FC-13`: A few network-fact sentences differ from the verified wording.
- **low** `FC-17`: Some sources can't be traced.
- **low** `FC-20`: SECURITY.md uses 'official' for the package's own install strings, although the content rules ban 'official' wording.
- **low** `FC-21`: CONTRIBUTING says store rules go in docs/network-facts.md or stack.json timeFacts, but they actually live in game-architect's store-rules.md, where a script checks their re-check dates.
- **low** (starter game) `coh-20`: Skills and commands name scripts and behaviours that architecture §5 doesn't define, or that contradict each other.
- **low** `coh-24`: The README uses 'devnet', 'mainnet', 'SOL' and 'faucet' from the opening paragraph without saying what they are.
- **low** `coh-25`: README, SECURITY.md and architecture §4 say the pre-commit secret scan is on 'once git config core.hooksPath .githooks is set', which reads like a manual step.

## Scripts, CI and the stack file

- **medium** `check-link-silent-noop-symlink`: check-link.mjs:548 decides whether it is the main module by comparing import.meta.url, which Node resolves through symlinks, with pathToFileURL(path.resolve(process.argv[1])), which is not resolved.
- **medium** `coh-07`: errors.json is copied into every game and printed by `npm run explain` in any agent or in a plain terminal.
- **medium** `new-game-commits-existing-dotfiles`: A folder that holds only dotfiles counts as empty (folders.mjs:157-168, new-game.mjs:160-165).
- **medium** (starter game) `new-game-no-contract-check`: Architecture §4 says every game root has GAME.md, AUTHORITY.md, ASSETS.md, AGENTS.md, CLAUDE.md and .githooks/pre-commit.
- **medium** `stable-rust-trap-misfires-host-rust`: TRAP_DETECTORS['stable-rust-1-79'] (doctor.mjs:537-550) also fires when the host rustc is older than 1.85.
- **low** `FC-19`: Stack 2026.11 is marked 'stable' under a rule that a release joins the stack only when CI is green on it.
- **low** `ci-new-game-error-hidden`: The 'Make a game with new-game' step (template-check.yml:182-188) writes new-game's --json output, which carries the error, to a file and `cat`s it on the next line.
- **low** (starter game) `coh-18`: The docs say new-game writes AUTHORITY.md and AGENTS.md.
- **low** (starter game) `coh-21`: new-game copies every template entry that isn't on its skip list, and the template's .taste-skill/ design folder (card.md, direction.json) isn't on it.
- **low** `coh-22`: new-game saves its first checkpoint as 'first playable' before anything has been played or checked.
- **low** `coh-27`: A toolchain trap the writers actually hit has no check yet, breaking the lesson-test rule.
- **low** `doctor-linux-arm64-impossible-fixes`: Anza, otter-sec/anchor and Surfpool publish no Linux ARM64 builds of the pinned releases.
- **low** `doctor-old-node-crash`: doctor.mjs:14 promises 'syntax old Node can parse, so it can tell you to upgrade'.
- **low** (starter game) `first-commit-runs-hook-before-install`: new-game sets core.hooksPath=.githooks (line 346) before the first `git commit` (lines 363-365), and installs packages only afterwards (lines 379-399).
- **low** `new-game-hijacks-existing-repo`: A --dir (or session folder) that holds only `.git` passes the empty check.
- **low** `validate-plugin-false-assurance`: The validate-plugin.mjs header and the CI step 'Validate the plugin, its skills and commands' say that `claude plugin validate --strict --json .claude-plugin/plugin.json` checks every skill and command.

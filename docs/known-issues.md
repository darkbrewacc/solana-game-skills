# Known issues

Open findings from the adversarial review of 2026-11-30 (four reviewers: a guard red team, a fact
audit, a beginner read-through and a scripts/CI check). 62 of the 71 were fixed on 2026-11-30; those
are listed in CHANGELOG.md. What is left, with what was done so far. Contributions welcome: see
CONTRIBUTING.md.

## Guards

- **high** `guards-skill-shell-injection-unhooked`: Skill and command `!` shell lines skip PreToolUse
  hooks, and Claude Code 2.1.283 has no hook event for them. Done: games set
  `disableSkillShellExecution: true`, and guard-integrity stops Claude adding project skills, commands
  or agents. Left: plugin-only sessions outside a game (SECURITY.md known gap 14).
- **medium** `guards-unknown-wrappers`: Unknown wrappers that run a chain tool, shell or interpreter,
  symlinked CLIs and awk `system()` are now followed. Left: `just`, `task` and `mise run` recipes.
- **medium** `guards-commit-guard-one-command-and-plumbing`: Bundled flags, same-command writes,
  repository overrides and every commit a push sends are now checked. Left: `git stash -a/-u` and
  pushes of `refs/stash`.
- **medium** `guards-hooks-no-onfailure-block`: A hook that can't start or times out may not block.
  Claude Code 2.1.283 has no per-hook `onFailure` setting (it exists only for managed policy
  helpers), so this is documented (SECURITY.md known gap 16) until Claude Code offers one.

## Skills and docs

- **medium** `coh-04`: Chain-off builds (action games, hidden-hand games against a bot) have no
  machine-readable marker, and `/solana-games:next` and ship assume the turn-duel chain. Needs a
  `track` field in state.json, a practice-only share path and a chain-off "done when".
- **medium** `coh-09`: realtime's AUTHORITY.md rows use a 5-column shape that check-authority.mjs
  rejects; rewrite them in the canonical 7 columns and add a test over every skill's example rows.
- **medium** (starter game) `FC-09`: Re-check every doc claim about template files and script
  behaviour against the finished template, and keep CHANGELOG items under Unreleased until 0.1.0.
- **low** `FC-17`: famous-games.md cites a few facts without a link (ORE staking report, BRAVO READY
  press release, Coins.ph delisting notice, the specific Honeyland post): add the URLs or mark them
  "(link to confirm)".
- **low** `FC-12` (part): retitle game-architect lessons.md §4 to "Operators move on, go quiet or shut
  down", and describe Genopets as a pivot and DeFi Land as quiet on X only.

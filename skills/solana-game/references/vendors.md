# Vendor skills

Read this when deciding whether to use, offer or add a vendor skill. They are optional: every skill in
this package works without them, using the fallback cards in this skill's `cards/` folder. Vendor skills
own their APIs; this package owns the game layer. The list and the version each was tested with live in
`stack.json` `vendorSkills` (a `null` version means no specific version was tested).

## Which source wins

1. The game's `.solana-game/lock.json`, with its copy `.solana-game/stack.json`.
2. This package's `stack.json`.
3. Vendor skills.
4. Model memory.

When a vendor skill's example uses a different version or package than the game's pins, follow the pins
and say so in one line.

## Is it installed?

Check in this order, and never install anything just to find out:
1. The skill list your agent shows you. Claude Code lists each skill by name and description; plugin
   skills appear as `<plugin>:<skill>`, and plugin tools are named `mcp__plugin_<plugin>_…`.
2. A folder holding the skill's `SKILL.md` in the game's `.claude/skills/` or `.agents/skills/`, or in
   `~/.claude/skills/`.
3. Otherwise, treat it as absent and use the fallback cards.

## Adding one (always ask first)

- Ask once. Name the skill, its GitHub repo and what it adds, and say it only affects this game folder.
  Add it only after a clear yes, and note the answer in the `GAME.md` decisions log so you never ask
  twice.
- Install at project scope, from the game folder: `npx skills add <owner>/<repo>`. Leave out `-g`, so
  nothing changes outside the game. The skills CLI needs the same Node as the game.
- Don't get solana-dev-skill through `anchor init --install-agent-skills`: it installs an unpinned copy.
- Plugins (the Helius plugin) are installed by the person, never by you.

## The vendor skills

### solana-dev-skill (Solana Foundation)
- **Repo:** `solana-foundation/solana-dev-skill`.
- **Covers:** kit, Anchor, Pinocchio, Codama, Surfpool, LiteSVM, Mollusk, security review, Kora,
  web3.js v3 and v1 transactions. As of 2026-11-29 it had nothing on games, rollups or engines, and
  covered NFTs only as links to Metaplex's docs.
- **Ask it:** what an Anchor constraint or error means; kit calls inside the game's `src/kernel/`;
  Codama settings; LiteSVM test syntax; Surfpool flags; the general program security checklist.
- **Watch out:** it can describe newer releases (such as Anchor release candidates) than the game pins.
  It also tells agents to build v1 transactions by default; these games send version 0 (stack.json
  `transactions.send`) until tested wallets sign v1. Keep version 0.
  The pins win. As of 2026-11-30 it tells agents to build version 1 transactions by default; these
  games send version 0 (`stack.json` `transactions.send`) until the wallets we test sign version 1.
  Keep version 0.
- **When to offer:** once, after the first hour's wrap-up card, or at the first rulebook change in
  developer mode (the router's SKILL.md §10).
- **How to offer:** "Optional: the Solana Foundation publishes a skill with general Anchor and kit
  know-how. Want me to add it to this game? It downloads from GitHub
  (solana-foundation/solana-dev-skill) and only affects this folder. If not, I'll use the built-in
  cards."

### magicblock-dev-skill (MagicBlock)
- **Repo:** `magicblock-labs/magicblock-dev-skill`.
- **Covers:** Ephemeral Rollups, session keys, VRF, Magic Router.
- **Ask it:** SDK syntax for delegating, committing and undelegating; current endpoints; VRF with the
  const-identity API; current pricing.
- **Watch out:** install the rollup SDK only with the exact specs in `stack.json`
  `profiles.magicblock.packages`. MagicBlock's docs install page still suggests
  `@magicblock-labs/gum-react-sdk`, which is on the avoid list. Its written validator list can lag: on
  2026-11-24 it showed the devnet TEE rollup on validator 1.x, which reported 2.x by 2026-11-29.
- **When to offer:** only when the `realtime` skill is in use and someone wants to experiment.

### Metaplex skill
- **Repo:** `metaplex-foundation/skill`.
- **Covers:** Core, Bubblegum, Candy Machine, Umi.
- **Ask it:** planning questions about items and badges. The assets module is fenced until v0.4, so
  don't build NFT features in v0.1.
- **Watch out:** Core's JavaScript SDK works through Umi only, and Metaplex's one kit package is built on
  an older kit major than the template kernel, so it doesn't go into these games (`stack.json`
  `profiles.metaplex`). Per Metaplex's Bubblegum v2 page (last updated June 2026), its compressed NFTs
  were display-only in major wallets and not yet supported on Magic Eden or Tensor: re-check before
  promising anyone they can trade them.

### solana-mobile-skills (Solana Mobile)
- **Repo:** `solana-mobile/solana-mobile-skills`.
- **Covers:** Mobile Wallet Adapter, Seeker, the Solana dApp Store.
- **Ask it:** how phone wallets connect to a web game; dApp Store packaging, later.
- **Watch out:** phone and store builds are fenced in v0.1 (`fences.md`).

### godot-solana-sdk SKILL.md
- **Repo:** `Virus-Axel/godot-solana-sdk` (the skill file sits at the repo root).
- **Covers:** Godot 4 games on desktop, web and mobile; its WalletAdapter targets web exports (its
  SKILL.md, read 2026-11-30). The version in `stack.json` is a release candidate: call it one.
- **Ask it:** Godot engine and wallet API questions, only if someone insists on Godot. v0.1 builds in
  Phaser.

### Helius plugin
- **Where:** the Claude Code `claude-community` marketplace (`/plugin install helius@claude-community`,
  typed by the person).
- **Covers:** RPC, DAS asset indexing, webhooks and priority-fee estimates, with the person's own API
  key.
- **Installed if:** `helius:` skills or `mcp__plugin_helius_…` tools appear.
- **Watch out:** its MCP server has write tools that move funds. Never call them (house rules 1 and 8).
  Signing up for a key or a paid plan is the person's decision. API keys go in through
  `scripts/secret-set.mjs`, which the person runs; never put a keyed RPC URL in client code.

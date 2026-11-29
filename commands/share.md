---
description: Share your game on devnet with a link friends can play. Asks before any sign-in or spending.
disable-model-invocation: true
---

# Share on devnet

1. Load the `solana-game` and `ship` skills (`solana-games:solana-game`, `solana-games:ship`) and follow the house rules. The steps match the `devnet-share` milestone in `${CLAUDE_PLUGIN_ROOT}/skills/solana-game/references/milestones.md`.
2. Find the game folder. This needs a session running inside it, so the game's own safety rules are on; if this session is elsewhere, ask the person to open one there first. Run `npm run check -- --full`; if it fails, stop and offer `/solana-games:fix`.
3. Explain in two plain lines: devnet is Solana's public test network, its test SOL has no value, and the person gets that test SOL, not you. Friends play from a link in their browser.
4. Check the toolchain before anything spends test SOL: sharing gives the game its own program id, which means a rebuild. Run `node "${CLAUDE_PLUGIN_ROOT}/skills/solana-game/scripts/doctor.mjs" --full` (the same check as `/solana-games:doctor full`). If something is missing, show doctor's exact fixes as one itemised list (what, why, where it comes from), ask once, and install only after a clear yes and only the pinned versions from `stack.json`; then run doctor again. Don't fund or deploy until the toolchain is ready.
5. `npm run keys -- check` (it never prints keys), then `npm run cost -- --cluster devnet` for a live estimate. Tell the person the total in test SOL and get a yes before anything is deployed.
6. If the devnet wallet needs test SOL, run `npm run fund:devnet` once (one RPC airdrop with backoff). Never open or automate faucet.solana.com: it asks AI agents not to use it. If the airdrop fails, offer devnet-pow (ask before its first download) or ask the person to use the web faucet in their own browser, then wait for the balance.
7. Run `npm run share` (`scripts/share-devnet.mjs`). It confirms devnet by its genesis hash, gives the game its own program id, deploys, sets up the config account, makes a production build and scans it for keys. If it stops because the balance is short, don't run `npm run fund:devnet` again in this session: offer devnet-pow (ask before its first download) or the web faucet in the person's own browser, wait for the balance, then rerun `npm run share`.
8. Hosting: name the host, write "Price to confirm" for any cost and let the person check the host's own pricing page; never state a price, a free-tier limit or a plan feature from memory. Ask before any sign-in, new account or paid plan. Before inviting friends, open the link with a wallet set to devnet and look for warnings.
9. Save a checkpoint (`npm run checkpoint -- save "shared on devnet"`), then reply with the link, the banner friends will see ("Devnet — test money"), how a guest gets test SOL (the host's "fund a friend" link), and a reminder that nothing on devnet has real value.

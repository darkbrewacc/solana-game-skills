# Wallets, burners and signing

Read this before you add or change a wallet, a burner or anything that signs. It holds the game rules.
Wallet SDK details belong to each wallet's own docs and to `solana-dev-skill`; never copy them here.

## Words

- **Wallet**: the player's key, kept in a wallet app. It signs (approves) each move.
- **Signer**: anything that can sign: a wallet, a burner, a test key on the local chain.
- **Burner**: a throwaway key the game makes inside the browser. It only ever holds fake or test money.
- **Guest**: a player using a burner instead of their own wallet.
- **Wallet Standard**: the shared way wallet apps announce themselves to web pages.

## Burner rules (template `SPEC.md` §5)

1. Made in the browser, one per origin (scheme, host and port), and kept in `localStorage`. That is
   why the `localhost` window and the numeric-address window are two different players.
2. On the local chain it funds itself with `requestAirdrop` (unlimited fake SOL).
3. On devnet it is a guest burner, funded by the host (`onboarding.md`).
4. It refuses to load or sign when the genesis hash is mainnet's or the RPC host matches a mainnet
   pattern.
5. Burner code is left out of builds whose mode isn't local or devnet; `npm run scan -- --dist` checks.
6. It never shows, exports or copies its secret. The UI shows the public address and a "Forget this
   guest" button.
7. Any script on the page can read `localStorage`. That is acceptable only because burners hold test
   money, the content security policy allows no third-party scripts, and burners refuse mainnet.
   Never "upgrade" a burner to hold anything of value.
8. Private tabs, some in-app browsers and storage clean-ups wipe `localStorage`, and the guest is gone.
   Say so in one line on the guest screen; it was only test money.

## Wallet Standard wallets

- Connect through `@solana/kit-plugin-wallet`, inside the kernel. Let the player pick from the wallets
  the page finds, and never auto-connect on a first visit.
- Wallet Standard names networks like `solana:devnet`. The kernel compares the wallet account's chains
  with the detected cluster and refuses to send on a mismatch, in plain words: "Your wallet is set to
  another network. Switch it to Devnet to play."
- Ask for the least: connect, then one signature per move. Never ask a player to sign a message that
  hides a transaction, or anything they can't read.
- Offer a clear "Disconnect".
- Claude never drives a real wallet extension or approves its popups. Real wallets are tested by
  humans.

## The wallet signs first

When a transaction needs a second signer (a fee sponsor or a referee server, both in later releases),
the player's wallet signs before the other signer. A major wallet's transaction checker flagged
transactions that another signer had already signed, and players saw a scary warning. turn-duel has
no second signer, so v0.1 never needs this. When a co-signer arrives, its helper comes with tests;
never improvise one.

## Fenced for now

Decline only the fenced part, in one sentence: say why, then offer the safe option. Never improvise
around a fence. Status as of 2026-11-29, per `stack.json`:

| Feature | Status | Why | Safe option |
|---|---|---|---|
| Embedded (social-login) wallets | `profiles.embeddedWallets`: later (planned for v0.4) | Each needs a provider account the game owner would own. Both candidates are React SDKs (one needs React 19 or later, plus an app ID from Phantom's portal for Google and Apple login), and the template has no React. Three others (`web3jsV1Only`) are built on web3.js v1. A spike picks one adapter first. | Devnet guest burners plus Wallet Standard |
| Session keys (no popup per move) | `profiles.magicblock`: guidance only (a kit spike is planned for v0.4) | The only JavaScript session-key client, `@magicblock-labs/gum-react-sdk`, is on the avoid list: web3.js v1, an old Anchor, a React 18 peer, and tokens anyone can revoke. No kit-based client exists yet. | Guest burners, which never pop up, or fewer, bigger moves |
| Sponsored fees (Kora) | `profiles.kora`: later (planned for v0.3) | Its newest major release (2026-11-25) changed its config, so it waits for the 14-day rule and a config migration. | Guests funded by the host |

## Libraries still on web3.js v1

- Never in game code. Never `@solana/web3.js` 1.x, `@anchor-lang/core` 1.x or `@coral-xyz/anchor`
  anywhere in the client (`avoid` in `stack.json`).
- If a library you truly need only speaks web3.js v1, it gets its own adapter folder in
  `src/kernel/adapters/<library>/`, which converts addresses, instructions and transactions at the
  boundary. One adapter per library. Maintainers list each one in `stack.json` `legacyIsolated`, and CI
  reports adapters that still pull in web3.js v1.
- `supply-chain-guard` blocks the compromised releases listed in `stack.json` `knownCompromised`.

## Sign-in with Solana (SIWS): fenced until a server exists

turn-duel has no server. The chain checks the signature on every move, so nothing off-chain ever needs
to ask "who is this?". When a server arrives (a referee or sponsor, from v0.3), sign-in needs all of
these, each with a test:

- a single-use nonce issued by the server and burned on first use;
- the site's domain and the cluster inside the signed message, checked by the server;
- an issued-at time and a short expiry (minutes, not days);
- short server sessions that can be revoked, never the signature itself used as a bearer token.

A creature-collector's wallet sign-in signature worked as a 24-hour bearer token with no nonce, so
anyone holding a copy could replay it. Use the SIWS support documented by the wallet or by
`solana-dev-skill`; don't hand-roll message formats.

## Never on a game page

- A seed-phrase, recovery-phrase or private-key field, for any reason (import, "recovery",
  "verification", prizes).
- A wallet look-alike: no modal or button that imitates a wallet brand's look.
- Asking players to paste anything key-shaped, or to message anyone for help with their wallet.
- Auto-approving, or hiding what a signature does.

The playtest skill's `probes/page-probe.js` fails any page with a seed-phrase field or prompt.

## Where to get details

- `solana-dev-skill`: the kit wallet plugin and wallet UI patterns.
- Each wallet's own docs (Phantom, Solflare, Backpack and others): deep links and quirks. Formats
  change, so read them at the time.
- `solana-mobile-skills`: Mobile Wallet Adapter.

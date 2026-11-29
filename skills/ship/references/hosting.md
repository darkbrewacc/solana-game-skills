# Hosting the devnet build

Read this before you choose a host or sign in anywhere, and whenever a wallet shows a warning on the
shared link.

## What gets hosted in v0.1

Static files only: the `dist/` folder from the production build. No server, no functions, no secrets,
no environment variables holding keys. If a step seems to need a secret on the host, stop: in v0.1
nothing does.

## Choosing a host, and asking first

- Any static host works: GitHub Pages, Cloudflare Pages, Netlify, Vercel, or a server the human
  already runs. Prefer one the human already has an account with; it means one less new account.
- Ask before every sign-in, new account, CLI login, paid plan, domain purchase or DNS change, with a
  one-line list of what it is and why. These are the human's decisions.
- Never state a price, a free-tier limit or a plan feature from memory. Write "Price to confirm" and
  let the human check the host's own page.
- Don't read secrets back out of a host's dashboard or CLI, and never put a key into a host's settings
  through chat. If a secret is ever needed (from v0.2, for an RPC proxy), the human enters it with
  `scripts/secret-set.mjs` or in the host's own dashboard.

## Uploading

- Upload exactly the `dist/` folder you scanned with `npm run scan -- --dist`. Never `.keys/`, `.env*`,
  the source folders or `node_modules/`.
- Share the main production address, not a per-deploy preview address.
- After every upload, run the live check from this skill's folder:
  `node scripts/check-link.mjs <link> --dist <game>/dist`. It is read-only, and `--json` gives machine
  output.

## The content security policy on the host

The production build carries the strict policy (`game-client`), usually as a meta tag in `index.html`,
which works on every static host. Two things need the host's header settings instead:
- `frame-ancestors 'none'`, which stops other sites from showing the game inside a frame (a meta tag
  can't set it);
- the same policy as a header, if the host supports custom headers.

A typical policy for a devnet build that talks only to the public devnet RPC:

```text
default-src 'self'; script-src 'self'; connect-src 'self' https://api.devnet.solana.com;
img-src 'self' data: blob:; style-src 'self'; object-src 'none'; base-uri 'self';
form-action 'self'; frame-ancestors 'none'
```

If something breaks under the policy, read the console's policy report, then loosen only the one
directive it names and only as far as needed. Never add `'unsafe-eval'`, a wildcard or a third-party
script source to make an error go away. If a wallet stops appearing, check the console before changing
anything: wallet extensions normally work under a strict policy.

## Wallet warnings and scam filters

Wallets protect players with scam filters that judge the site and preview each transaction. A warning
on your link scares friends away, and players should never learn to click past one.

**Check before inviting anyone.** Open the link in at least one wallet app's in-app browser and one
desktop wallet extension, connect on devnet, and play one move. The human does the connecting and
approving.

**Why warnings happen.**
- Shared subdomains: free addresses such as `name.vercel.app`, `name.netlify.app`, `name.pages.dev` or
  `name.github.io` share a parent domain with anyone else who hosts there, including scammers, so some
  scam filters distrust them. `check-link.mjs` flags these.
- Brand-new domains have no reputation yet.
- A transaction preview that shows something unexpected, such as an extra signer or a balance change
  the player didn't ask for.

**What helps.**
- A custom domain you own: it builds its own reputation instead of sharing one, it gives players a
  stable address, and the launch checklist asks for one before mainnet anyway. Buying one costs money,
  so ask first ("Price to confirm").
- A domain review: wallets and their security partners each run a process for reviewing or allowlisting
  a domain. The human submits it; look up each wallet's current process at the time, because these
  change. A game's own domain once drew a red "could be malicious" banner in a wallet, which is why this
  sits on the launch checklist.
- Clean transactions: the player's wallet signs first when there's a second signer (later releases),
  and every transaction does only what the button said.

## Taking it down

Removing a deployment or project is done in the host's dashboard or CLI and can't be undone. Confirm
with the human first, and say exactly what will disappear.

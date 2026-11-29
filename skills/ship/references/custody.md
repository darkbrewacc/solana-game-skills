# Custody: who holds the keys to a launched game

Read this whenever mainnet, upgrade authority, keys, multisigs or "deploy it for me" come up. These
principles hold in every version of this package. In v0.1 nothing here runs: there is no mainnet path.

## Words, in game terms

- **Upgrade authority**: the key that can replace the rulebook (the program) after launch. Whoever
  holds it can change every rule.
- **Program id**: the rulebook's address. It's fixed when the program is first deployed, and the client
  trusts it.
- **Deploy buffer**: a temporary account that holds the new program while it uploads.
- **Hardware wallet**: a small device that keeps a key inside it and signs only when you press its
  button.
- **Multisig**: an account that needs several approvals (for example 2 of 3 people or devices) before
  anything happens.
- **Verifiable build**: a build anyone can repeat from the source to get the same fingerprint (hash), so
  people can check the program on chain is the code that was reviewed.

## The principles

1. **A hardware wallet, or the human's own wallet app, holds the upgrade authority.** Never a key file
   in the project, and never a key Claude has seen.
2. **After launch, the upgrade authority moves to a multisig** that the human creates and controls in
   the multisig's own app, so no single device or person can swap the rulebook.
3. **The deployed program comes from a verifiable build whose hash matches the audited one.** If the
   hashes differ, it isn't the code that was reviewed, and nothing deploys.
4. **Mainnet steps are scripts the human runs in their own terminal**, after typing a confirmation
   phrase. Claude never runs them, and mainnet-guard blocks them if Claude tries.
5. **Claude never sees, holds or creates production keys.** The human generates the mainnet program key
   in their own terminal, outside the project, and only public keys enter the repo (`declare_id!`,
   `Anchor.toml`, the client config).
6. **Hooks are seatbelts, not a sandbox.** They catch accidents. A determined process on the same
   computer can get around pattern-matching hooks and terminal checks, so the real protection is that
   no production key or seed phrase ever exists where Claude works. Never call hooks or script locks a
   "barrier" in the README, a risk page or a reply.

## What this means in v0.1

- There is no mainnet write path anywhere in the package.
- Devnet keys in `.keys/devnet/` are test keys. Never reuse them on mainnet, never send real SOL to
  them, and never copy them anywhere. `npm run keys -- check` runs read-only checks on them, and
  `npm run keys -- address` prints their public addresses.
- When asked to deploy to mainnet, say no kindly: "Mainnet moves real money, so it waits for tools that
  check the build and let only you sign; they're planned for the next release. Here's how far the game
  is from ready, and the devnet link works today." Then run `npm run check -- --readiness`.
- Never print mainnet commands for the human to paste. Copy-paste command lists are how wallet drainers
  trick people; v0.2 gives the human one project script instead.
- If a key or seed phrase ever reaches the chat, don't use it and don't repeat it. It must be treated
  as leaked: point the human to the incident steps (`/solana-games:incident` in Claude Code).

## What v0.2 is planned to add

From the roadmap as of 2026-11-29; plans can change. Only for games that hold no player funds:
- a full security review: a read-only auditor, program lint checks and an `AUDIT.md` (`game-security`);
- a mainnet deploy script that only the human runs: it needs a real terminal and a typed phrase,
  refuses when it detects an AI agent, requires fresh check results, compares the build's hash with the
  audited hash, shows a live cost estimate, and signs with the human's hardware wallet or wallet app;
- a verifiable-build script, a script that recovers SOL from leftover deploy buffers, and a read-only
  watcher that alerts when the upgrade authority changes;
- an RPC proxy function, with the key stored in one place and a way to rotate it;
- mainnet incident steps in `/solana-games:incident`;
- a players' risk page generated from `AUTHORITY.md`, `security.txt`, a platform-policy table and a
  wallet domain-review checklist.

## Shipping a fix after launch

With a multisig as the upgrade authority, a fix goes: upload the new program to a buffer, hand the
buffer's authority to the multisig, propose the upgrade in the multisig app, collect the approvals, and
the multisig performs the upgrade. Never move the authority back to a single hot key to ship a fix
faster.

## Making a program immutable

Removing the upgrade authority is permanent: no fixes ever again, and the program's rent stays locked
for good. It only makes sense when the program promises something that must never change, such as a
fixed supply. Discuss it with the human and their reviewer; never suggest it as a shortcut.

## Where to read more

- `solana-dev-skill`: program deploys and upgrades. No vendor skill covers verifiable builds as of
  2026-11-30; read the verifier's own docs at the time.
- The multisig's own documentation (for example Squads): creating a multisig and approving upgrades.
- The hardware wallet maker's documentation: setup, and using it to sign on Solana.

# Items, badges and collections on chain

Read this before choosing a badge or item standard, or writing code that checks who owns what.

In v0.1, NFT perks and on-chain items (badge tokens included) are fenced until the assets module
ships, and an on-chain currency waits for the economy module (house rule 7; both are plans, not
promises). What v0.1 can do: scores and records in the game's own save slots, achievements kept there
and shown as badges in the game, and spendable points kept off-chain. This file teaches the
game-level rules so designs start safe. The API details belong to vendor skills: the Solana
Foundation's solana-dev-skill for Token-2022 and kit, and Metaplex's skill for Core, Bubblegum and
Umi. Read versions from `stack.json` (`profiles.metaplex`), never from memory.

## 1. Use the lightest thing that works

| Need | Use | Why | In v0.1 |
|---|---|---|---|
| A score, XP or a win count | fields in the game's own save slot, like `turn-duel`'s `PlayerStats` | no token at all, cheapest, nothing to trade | yes |
| A soft currency players spend | points | must never cash out | off-chain only; an on-chain currency waits for the economy module |
| An achievement that proves something for good | a Token-2022 non-transferable badge | can't be sold or moved; shows up in wallets | an achievement in the game's own save slot, shown as a badge; the badge token waits for the assets module |
| An item with art, traits and a collection | a Metaplex Core asset, through Umi behind an adapter | collections and plugins (freezing, royalties) | fenced until the assets module |
| Thousands of cheap items in one drop | Bubblegum v2 compressed NFTs | low cost per item | fenced; see the caveats below |

## 2. Token-2022 non-transferable badges

In v0.1, keep achievements in the game's own save slot and show them as badges in the game. The rules
below are for badge tokens, once the assets module ships.

- A badge is a token from a mint with the non-transferable extension: once minted to a player, it
  can't be moved or sold.
- Good for achievements, season trophies and proof that someone played.
- Mint once per player per achievement: derive the badge's account or a receipt account from the
  player and the achievement, so a second claim fails. Write a double-claim attack test.
- The key that can mint badges is a power: add a "Badge mint authority" row to `AUTHORITY.md`.
- Badges carry no value. Attaching a valuable perk to one turns it into an NFT perk, which is fenced.
- Ask solana-dev-skill how to create a Token-2022 mint with the non-transferable extension using kit,
  and which program client works with the kit version pinned in `stack.json` (this package's CI has
  not confirmed one yet).

## 3. Metaplex Core: only through Umi, behind an adapter

As of 2026-11-29 (package the package verification of 2026-11-29): Core's JavaScript SDK works only with Umi, and Metaplex
publishes no kit client for Core. Metaplex's one kit package, mpl-token-metadata-kit, is built on
kit 6, while this package pins kit 8 (`stack.json`). A community-made kit client for Core exists, but
Metaplex doesn't publish it.

- Keep all Umi code in one adapter module inside the kernel (`src/kernel/`), next to the other chain
  code, so game code never imports Umi or Metaplex packages.
- Don't swap in a community-made client to avoid the adapter without a review.
- Ask Metaplex's skill how to create a collection, which plugin keeps an asset soulbound
  (PermanentFreezeDelegate), and how to check that a collection is verified.

## 4. Bubblegum v2 compressed NFTs: caveats

From Metaplex's Bubblegum v2 page, last updated 19 Jun 2026 (package the package verification of 2026-11-29, medium
confidence for the marketplace table):
- compressed NFTs can join Core collections;
- soulbound compressed NFTs need the PermanentFreezeDelegate plugin;
- V2 trees are not backward-compatible with V1;
- the program needs an RPC that supports DAS (the Digital Asset Standard read API), so a local test
  chain can't read them through DAS;
- the page's adoption table listed Magic Eden and Tensor as not yet supporting V2 compressed NFTs for
  display or trading, and Phantom, Solflare and Backpack as display only.

Rule: never promise players they can trade V2 compressed NFTs without rechecking that table, and date
the claim when you make it.

## 5. Read the mint's owner program first

- The Token program and Token-2022 are different programs. The account that owns the mint says which
  one it is, and every token account and instruction for that mint must use the same program
  (associated token account addresses differ between the two).
- From our own projects: legacy Token-program defaults failed against a Token-2022 mint with
  `InvalidAccountData`.
- Rule: fetch the mint, check its owner, then pick the program. Refuse a mint owned by any other
  program. Test it by handing the helper a Token-2022 mint. If `InvalidAccountData` shows up, ask
  `fix-it`.

## 6. Ownership comes from the chain

- Read it from the chain: DAS (`getAsset`, `getAssetsByOwner`) for Core assets and compressed NFTs,
  and account reads (`getTokenAccountsByOwner`) for tokens and badges. Webhooks can tell you when
  something changes (the Helius plugin, read tools only).
- Never treat your own database as the truth of who owns what. From our own projects: once items
  traded on outside marketplaces, a private ownership ledger went stale. A cache is fine if it is
  refreshed from the chain before any decision of value.
- The local chain has no DAS. In local tests use account reads, or a small stub.

## 7. Holder perks: snapshots and holding time

- A flash-hold is borrowing or buying an asset, claiming the perk and handing it straight back. From
  our own projects: holder perks were gamed this way until a minimum holding time after any transfer
  was required.
- Use one of: a snapshot at a time announced in advance; a minimum holding time since the asset's
  last transfer; or locking the asset (frozen or escrowed) for as long as the perk lasts.
- Test it: transfer in, claim, transfer out inside the window, and the claim must be refused.
- NFT perks are fenced in v0.1 anyway.

## 8. Identify assets by mint and verified collection

- Anyone can mint a look-alike with the same name, symbol and picture.
- Keep an allowlist of mint addresses or verified collection addresses in the game's config, and check
  the collection is verified.
- Never identify an asset by its name, symbol, image link or a creator name.

## 9. Metadata and art

- Host metadata and images somewhere permanent; no links that expire.
- No claim links or "connect your wallet" links inside metadata: that is how phishing works.
- Every image gets an `ASSETS.md` entry with its source and license, and the art is original.

## 10. Checks to write when the module ships

| Lesson | Test |
|---|---|
| Double claims | minting the same badge to the same player twice fails |
| Token-program mismatch | the token helper picks Token-2022 when handed a Token-2022 mint |
| Stale ownership | after a transfer outside the game, the perk follows the new owner |
| Flash-holds | transfer in, claim, transfer out inside the holding window: refused |
| Look-alike assets | an asset with the right name but the wrong mint or collection is rejected |

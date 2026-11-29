# NFTs and badges: trophies you can carry

**In game terms:** an NFT is a one-of-a-kind item recorded in your name on the chain, like a trophy
you can take to another game or sell. A badge is a trophy glued to your shelf: it proves you earned it,
and it can't be traded.

## What they are

- **NFT:** a token that exists exactly once, with a name, a picture and traits (its *metadata*).
  Usually tradeable. *Compressed* NFTs make large drops cheap.
- **Badge** (also called *soulbound*): a token that can't be transferred. Good for achievements.
- **Fungible token:** many identical units, like coins. In-game currencies and project tokens are this
  kind.

## In this package

- v0.1 creates no NFTs, tokens or badges. turn-duel records wins in its `PlayerStats` save slots
  instead.
- An assets module for badges and items is planned for v0.4. For NFT APIs, Metaplex's skill is the
  reference.

## Watch out

- Selling items, or unlocking features with them, runs into store rules, and paid random items can
  count as gambling. See [store rules](../famous-games.md#11-store-rules) and
  [gambling law](../famous-games.md#10-real-money-brings-gambling-law).
- Perks for holders get gamed by people who hold an item for a moment, claim the perk and sell. Check
  how long someone has held an item before you trust it.
- Not every wallet or marketplace supports every kind of NFT. As of Metaplex's documentation page from
  June 2026, its newest compressed NFTs displayed in major wallets but couldn't be traded on Magic Eden
  or Tensor. Check again before you promise trading.
- Tokens that players earn by playing have collapsed before; see
  [famous games](../famous-games.md#2-uncapped-earn-tokens-collapse).

---
Previous: [Rollups](10-rollups.md) · Next: [Keys and safety](12-keys-and-safety.md) · [All cards](README.md)

# Keys and safety: guard the house keys

**In game terms:** a private key is the house key to a wallet. Anyone who copies it can walk in and
take everything, and there is no locksmith to call.

## Which keys exist

| Key | Where it lives | Who uses it |
|---|---|---|
| Your own wallet | Your wallet app | Only you: you approve every signature |
| Test wallets (burners) | Your browser, one per site | The game, on the local chain and devnet only |
| The game's local and devnet keys, including the devnet program key | The game's `.keys/local/` and `.keys/devnet/` folders, which git ignores | Scripts, by file path. They are never printed |
| Mainnet keys | Never anywhere Claude works | Only you, in your own terminal. v0.1 has no mainnet steps |

## The rules

1. Never paste a private key or seed phrase into a chat, an issue, a form or a file. Claude never asks
   for one.
2. Claude never signs a mainnet transaction. Mainnet steps are scripts you run yourself.
3. Keys are kept apart by network. A local or devnet key never holds real money.
4. RPC addresses with API keys stay on a server, never in game code that a browser downloads. Set them
   with `secret-set.mjs`, which asks for the value without showing it on screen.
5. Commits are scanned for keys before they leave your machine: by the game's git pre-commit hook and,
   in Claude Code, by a guard.

## If a key leaks

Treat it as gone. Move any funds to a fresh wallet made on a device you trust, then replace the key
everywhere it was used. In Claude Code, `/solana-games:incident` prints the steps for the next ten
minutes; Claude never runs them for you.

## Seatbelts, not a sandbox

The guards in this package catch common mistakes. They work by matching patterns, so a determined
program can get around them. The real protection is the rule above: no production key ever sits where
Claude works. [SECURITY.md](../../SECURITY.md) has the details and the known gaps.

---
Previous: [NFTs and badges](11-nfts-and-badges.md) · [All cards](README.md)

# Devnet vs mainnet: the practice server and the real one

**In game terms:** Solana runs separate worlds. Devnet is the public practice server, played with test
money. Mainnet is the real one, with real money.

## The worlds you'll meet

| Where | Money | Who can see it | In this package |
|---|---|---|---|
| Practice mode | None | Only you | The game in your browser, no chain at all |
| Local test chain | Fake SOL, unlimited | Only your laptop | Surfpool in offline mode, or `solana-test-validator` |
| Devnet | Test SOL with no value | Anyone | Share a link with friends |
| Mainnet | Real SOL | Anyone | Not in v0.1. Later, only through scripts you run yourself |

There is also a testnet, used mostly by validator operators. This package doesn't use it.

## How the game knows where it is

Each public network has a fixed *genesis hash*, a fingerprint of its very first block. The game and its
scripts read it and compare it with the list in [stack.json](../../skills/solana-game/stack.json). A
local test chain started in offline mode reports a fresh random one each time.

The banner always says where you are: "Practice — no blockchain", "Local test chain — fake money" or
"Devnet — test money".

## Watch out

- Devnet SOL has no value. Never pay for it.
- Devnet is a test network: it can be slow or reset, and its free airdrops are rate-limited. Practice
  mode and the local chain need none of it.
- Never use a local or devnet key on mainnet.

---
Previous: [PDA](05-pda.md) · Next: [Fees](07-fees.md) · [All cards](README.md)

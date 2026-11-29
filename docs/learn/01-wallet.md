# Wallet: your player key

**In game terms:** a wallet is your player key. It proves a move really came from you.

## What it is

A wallet is a pair of keys:

- a **public address**, like a player name that everyone can see. It's safe to share;
- a **private key**, which signs your moves. Whoever has it can act as you.

A **seed phrase** (12 or 24 words) can rebuild the private key, so it is just as secret. Wallet apps,
such as browser extensions and phone apps, keep the private key and ask you to approve each signature.

## In your game

- **Practice mode:** no wallet at all.
- **Local test chain:** each browser window makes its own test wallet, called a *burner*, and fills it
  with fake SOL. `localhost` and `127.0.0.1` count as two different windows, so you can play against
  yourself.
- **Devnet:** friends play with a guest burner that you fund, or connect their own wallet set to devnet.
- Burners refuse to work on mainnet and are left out of mainnet builds. The devnet build you share
  includes guest burners on purpose, so friends can play.

## Watch out

- Never paste a private key or seed phrase into a chat, a form or a file. Claude never asks for one, and
  in Claude Code a guard blocks the key shapes it recognises before your message is sent.
- A burner lives in your browser's storage, so clearing site data loses it. That's fine for test money
  and never acceptable for real money.
- With a real wallet, you approve every signature yourself. Claude never drives your wallet.

---
Next: [Transaction](02-transaction.md) · [All cards](README.md)

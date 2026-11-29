---
description: Leaked a wallet key or an RPC key? Get your ten-minute checklist and an honest note to players. Runs nothing.
argument-hint: "[wallet key | RPC key]"
disable-model-invocation: true
---

# Incident: a leaked key

Which key leaked (it may be empty): $ARGUMENTS

1. Load the `solana-game` and `game-security` skills (`solana-games:solana-game`, `solana-games:game-security`) and follow the house rules.
2. Run nothing in this command: no commands, no scripts, no wallet or MCP tools. Never ask for, read, print or move a private key or seed phrase, and never open key files. Every step below is for the human, in their own wallet app, terminal and provider dashboard.
3. If it is unclear which key leaked, ask one question: "A wallet key (or seed phrase), or an RPC key?" Default: wallet key.
4. Print the checklist for the next ten minutes.

   **Wallet key or seed phrase**
   1. Make a brand-new wallet in your wallet app. Write its recovery phrase on paper; never paste it into chat or a file.
   2. From the leaked wallet, send everything of value to the new wallet's public address, most valuable first. Do it yourself in your wallet app, right now: anyone who has the key can move those funds too.
   3. If the leaked key controls a program (its upgrade authority) or the game's config, move that authority to the new wallet or your multisig yourself, in your own terminal. Local and devnet keys need no rescue: they hold only test money, so make new ones later with `npm run keys -- new`.
   4. Treat the old key as burned forever. Deleting it from a repo or a chat does not un-leak it; moving the funds does.

   **RPC key (a provider URL with a key in it)**
   1. In your RPC provider's dashboard, create a new key and revoke the leaked one. Revoke at once if you can; otherwise as soon as the new key works.
   2. Put the new URL in one place: in the game folder, run `node scripts/secret-set.mjs` in your own terminal. It asks with hidden input and writes the right env file. Don't paste the key into chat.
   3. Restart your servers or RPC proxy and confirm they still answer.
   4. Keep the key out of the browser for good: never in `VITE_`, `NEXT_PUBLIC_`, `EXPO_PUBLIC_` or `PUBLIC_` variables or in client code.

5. Draft a short notice to players: what happened, when, what was affected, what you have done, what players should do (if anything), and where updates will appear. Make no promises: no refunds, no compensation and no "funds are safe" unless that is confirmed. No blame and no guesses. Leave marked slots such as [time to confirm], [what was affected: to confirm] and [contact to confirm].
6. End with one line: when the steps are done, say so and I will run `npm run scan -- --history` and the check.

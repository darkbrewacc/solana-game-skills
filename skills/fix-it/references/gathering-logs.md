# Gathering the failing output

Read this when the failing output isn't in the conversation, or the problem shows up in the browser,
in a wallet pop-up or on the local chain.

## The rule

Explain from the real text. If all you have is a description ("the board froze", "it says error"),
reproduce the problem or collect the output first. Never guess what an error said.

## Terminal commands

- Run the command again and save both output streams: `<command> > last-error.txt 2>&1`.
- Then: `node scripts/explain-error.mjs --file last-error.txt`.
- Long logs are fine. The explainer keeps the end, where errors usually are, and removes colour codes.
- Explain the first error in a log first: later errors are often caused by it.
- `last-error.txt` is a scratch file, not part of the game. Delete it when you're done if it could hold
  anything private, and never commit it.

## Checks

- `npm run check -- --quick` prints a short summary. Each failure is also a plain sentence in
  `.solana-game/last-check.json` under `failures` (format in `docs/architecture.md` section 7a).
- If the check skipped something (for example the Rust tests when Rust isn't installed), it says so.
  That is not a failure; say it plainly as "not verified".

## Servers and the local chain

- `.solana-game/run.json` lists the processes this game started (dev server, local chain) and their
  ports. Stop or restart only those without asking.
- `node scripts/local-stack.mjs status` says whether the local chain is up.
- Surfpool writes its logs to `.surfpool/logs/`. The `solana-test-validator` fallback writes
  `test-ledger/validator.log`. Save the newest one and explain it.
- A failed simulation returns the rulebook's own messages (lines starting with `Program log:`). The
  game's plain-English move log and dev overlay show them; they are the best input for the explainer.

## The browser

- With a browser tool (a built-in browser, a browser extension or a Playwright server), read the
  console messages and failed network requests for the game's page.
- Without one, ask the person to open the developer console (Chrome: Cmd+Option+J on a Mac,
  Ctrl+Shift+J on Windows or Linux; Safari: Develop menu, Show JavaScript Console) and copy the red
  lines into a file or the chat.
- Production builds of the kit library print `Solana error #<number>` instead of a sentence. The
  explainer knows the common numbers. Ask before running `npx @solana/errors decode`, because it
  downloads a package.

## Wallet pop-ups

- Claude never drives a wallet extension. Ask the person what the pop-up says, or to copy its text.
- Never ask for, accept or store a seed phrase or private key, not even to "check the wallet". The
  paste-guard blocks one that is pasted; if one reaches you anyway, don't repeat it, and tell the person
  to move any funds to a new wallet.

## What never goes into a log, a file or a message

Private keys and seed phrases; anything from `.keys/` or `~/.config/solana`; `.env` files; keyed RPC
URLs (server addresses with an API key in them); personal paths and names you don't need. Remove them
before you save or share output, and never paste someone's private output into a public site or search
box: search for the error message itself.

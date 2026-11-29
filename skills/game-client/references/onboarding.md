# Onboarding: from "open the link" to the first move

Read this when you change how a new player starts. The rules: play first, chain later; one new idea
per step; a player can stop on any rung and still have a good time.

## The ladder

| Rung | The player sees | New idea | Banner |
|---|---|---|---|
| 1. Practice | "Play the bot — no wallet" | none | Practice — no blockchain |
| 2. Local burners (builder only) | two windows, two players | test chain, test wallet, transaction | Local test chain — fake money |
| 3. Devnet guest | "Join as a guest", then a "fund a friend" link | test money | Devnet — test money |
| 4. Real wallet on devnet | "Use my wallet (Devnet)" | your own wallet | Devnet — test money |

### 1. Practice

- The same rules, in TypeScript, against a bot. No network, no wallet, no questions.
- Keep it in every shared build, so nobody ever hits a wall.

### 2. Local burners: two addresses, two players

- `npm run play` starts the dev server on this computer's loopback address only (never the local
  network) and opens the game twice: on `localhost` and on the numeric local address it prints.
- Each address has its own browser storage, so each window makes its own burner, funds it by local
  airdrop, and plays as its own player.
- One window only? "Play the bot on chain": the bot joins your match from a second burner.
- Explain it once, in game terms: "Now each move is saved on a test blockchain running on this
  computer. Fake money, nothing to buy."
- Local play is for the builder. Friends join on devnet.

### 3. Devnet guest, funded by the host

How it works with static hosting and no server:

1. The friend opens the shared link and taps "Join as a guest". The kernel makes a guest burner.
2. The guest screen shows a "fund a friend" link and QR code that carry only the burner's public
   address (for example `<game link>?fund=<address>`), with the line "Send this to the person who
   shared the game."
3. The host opens it in their own browser. The game checks the network is devnet, then asks "Send
   <amount> test SOL to <short address>?", and the host approves with their devnet wallet or burner.
   First the host funds their own browser wallet: open the game, copy its public address, then run
   `npm run fund:devnet -- --to <that address>` (or paste it into the web faucet in their own browser).
4. The friend's screen sees the balance arrive: "You're funded. Create or join a match."

Rules:

- Work out the amount live: rent for the accounts a player creates (it comes back when their matches
  close) plus fees for a handful of matches, from `getMinimumBalanceForRentExemption` and
  `getFeeForMessage`, with a margin. Never a hardcoded number.
- The fund page works only on devnet and refuses when the genesis hash isn't devnet's. A "send SOL to
  this address" page must never work on mainnet.
- Draw the QR code in code, or with a pinned npm library. Never a remote QR service: it would leak the
  address to another site and break the content security policy.
- Fund people you know. Anyone with the link can ask; the host decides.
- Never call test SOL "free money", "rewards" or an "airdrop" in front of players.

### 4. A real wallet, set to devnet

- Wallet Standard, through the kernel. If the wallet is on another network, say how to switch.
- A real wallet needs a little devnet SOL too: the host can fund it like a guest, so players never
  need a faucet. A person may use the web faucet in their own browser, but Claude never opens
  faucet.solana.com (it asks AI agents not to use it).

## Words for each step

Explain each idea the first time it matters, in game terms, then use the normal word:

- wallet = the player's key
- transaction = a saved move
- program = the rulebook on the chain
- account = a save slot
- devnet = Solana's public practice network, where SOL is test money

At most one new idea per screen. The router's `references/concepts.md` has the full concept cards.

## What players can lose

- On practice, local and devnet: nothing of value. Test SOL is worth nothing.
- Don't promise more than that ("nothing can ever go wrong", "100% safe"). When mainnet arrives
  (v0.2 or later), "what you can lose" is generated from `AUTHORITY.md` and a live fee and rent
  estimate, never written by hand.
- Until sponsored fees and embedded wallets ship in later releases, a mainnet player would need their
  own wallet and a little SOL for fees and refundable rent. Say so plainly whenever mainnet comes up.

## Measure, don't claim

Never put speed or ease claims such as "playable in seconds" in the game or the README unless they
were measured. A measured number carries its date and how it was measured; otherwise say "not yet
measured".

# Concept cards

Read this whenever a step is about to introduce a new blockchain idea. Serve a card the moment its idea
first matters, never before, and only once. Keep it to one or two sentences in your own words if that
reads better, then use the normal word from then on.

- At most five new cards in someone's first hour. Cards 1 to 5 are that five.
- In developer mode, skip the cards.
- If the person asks "what's a ...?", serve that card right away, even out of order.

## The first hour

### 1. Test chain
**Serve when** the local chain is about to start.
**Say:** "A blockchain is a save server that nobody owns and anybody can check. This test one runs only
on your laptop, with fake money. The banner at the top always shows where you're playing."
**Then call it** the local chain.

### 2. Wallet
**Serve when** the first test wallet appears (two windows, two players).
**Say:** "A wallet is a player's key: it proves a move really came from you. Its secret part, the seed
phrase, is a master password. Never type it into a game or a chat; I will never ask for it."
**Then call it** a wallet.

### 3. Transaction
**Serve when** the first move is saved on the local chain.
**Say:** "A transaction is a saved move. The wallet signs it, the chain checks it against the rules and
keeps it. Each one costs a tiny fee, paid here in fake SOL (SOL is Solana's money; here it's fake)."
**Then call it** a transaction.

### 4. Program
**Serve when** someone wants a rule that a setting can't express.
**Say:** "The program is the rulebook that lives on the chain. Every move is checked against it, so
changing a rule means rebuilding the rulebook."
**Then call it** the program.

### 5. Account
**Serve when** the first program change, or when someone asks where the score is kept.
**Say:** "An account is a save slot on the chain. Each match, each player's record and the game's
settings have their own slot, and the rulebook owns them, so only legal moves can change them. Making a
slot takes a small deposit (rent) that comes back when the slot is closed."
**Then call it** an account.

## Later

### 6. Devnet and mainnet
**Serve when** sharing on devnet starts.
**Say:** "Besides practice mode and your laptop's test chain, there are two public networks: devnet, a
shared test network with test money, and mainnet, with real money. This version goes as far as devnet."
**Then call them** devnet and mainnet.

### 7. Test SOL
**Serve when** the game needs devnet funds.
**Say:** "Devnet fees are paid in test SOL, which has no value. I'll make one free request for it. If
that's busy, you can get more yourself from a web page, because that page asks AI helpers like me not
to use it."
**Then call it** test SOL.

### 8. Guest wallet
**Serve when** friends are about to join on devnet.
**Say:** "A guest wallet is a throwaway key that lives in your friend's browser. You top it up with test
SOL from a link. It refuses to work with real money and is left out of any real launch."
**Then call it** a guest wallet (developers say burner).

### 9. Everything on the chain is public
**Serve when** an idea needs secrets (hidden hands, fog of war, private draws), or someone wants to store
something private.
**Say:** "Anyone can read everything saved on a blockchain, so a hand of cards stored there isn't
hidden. We either play with the cards face up or keep the secret part off the chain."
**Then call it** public state.

### 10. Sealed envelope
**Serve when** both players must choose at the same moment, or the coin-flip start is turned on.
**Say:** "Each player first hands in a sealed envelope: a scrambled fingerprint of their choice plus a
secret. Once both are in, they open them, and the chain checks each one matches. If only one player
opens theirs in time, that player wins."
**Then call it** commit-reveal.

### 11. Who can change the rules
**Serve when** sharing on devnet, or reading the readiness checklist.
**Say:** "Whoever holds the rulebook's upgrade key can change the rules for everyone. Today that's you,
on this laptop. Before any real launch, that key moves somewhere safer, and players get told who holds
it."
**Then call it** the upgrade authority.

### 12. Checkpoint
**Serve when** someone first asks to undo or go back.
**Say:** "A checkpoint is a save point for your project, not for a match. If a change goes wrong, we go
back to any checkpoint, and nothing in the history is lost."
**Then call it** a checkpoint.

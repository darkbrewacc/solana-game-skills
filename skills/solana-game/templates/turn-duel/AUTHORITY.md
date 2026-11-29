# Authority map: {{name}}

Game: {{name}} (made from the turn-duel starter)
Architecture: A (fully on-chain, no server)
Reviewed: 2026-11-29

## Who can change the rules

| Power | Held by | Notes |
|---|---|---|
| Upgrade authority | Local chain: you (rebuild and restart the local chain). Devnet: the devnet key that deployed it, in `.keys/devnet/`. Mainnet: not deployed in v0.1. | Can replace the whole rulebook, so it can change everything below. Mainnet plan: a multisig you control. |
| Config authority | The key that ran `init_config`: the game-master key `npm run chain` creates on the local chain; a devnet key in `.keys/devnet/` on devnet. | Changes board size, win length and timers for new matches only. |
| Pause switch | The config authority, through `set_paused`. | Stops new matches. Running matches carry on. |
| Server admin | Nobody: there is no server. | |
| Rollup operator | Nobody: there is no rollup. | |

## What lives where

| Thing | Lives in | Decided by | Held by | Can override | If the operator disappears | Enforced by |
|---|---|---|---|---|---|---|
| Moves and the board | chain: `Match` account | the program's `play`: your turn, on the board, empty square, before the deadline | the program | upgrade authority | Matches can still finish: `claim_timeout` and `resign` need no operator | security tests: playing out of turn, a third party playing, playing after the deadline |
| Who won | chain: `Match` status | the program's line check in `rules.rs` | the program | upgrade authority | Results stay readable on chain | rules parity vectors; LiteSVM match flows |
| Turn deadline | chain: `Match.deadline`, unix time from the on-chain clock | the program: now plus the turn seconds | the program | upgrade authority | Anyone can claim a timeout once it passes | security tests: claiming a timeout early, playing after the deadline |
| Coin-flip start (optional) | chain: both commitments, then both revealed secrets | both players' secrets combined | the program | upgrade authority | If only one player reveals, they can claim the win after the deadline | security tests: reveal with the wrong secret, reusing a reveal, replaying another match's reveal |
| Win, loss and draw record | chain: `PlayerStats` account | the program, when a match ends | the program; the player's deposit for this slot stays locked, since nothing closes it | upgrade authority | Stays readable on chain. Alt wallets can farm it, so it carries no value | security tests: the same `PlayerStats` for both players, someone else's `PlayerStats` |
| Match settings | chain: `GameConfig`, copied into each `Match` | config authority, through `update_config` | the program | config authority, upgrade authority | Running matches keep the settings they started with | security tests: `update_config` by a non-authority, settings out of range |
| New matches allowed | chain: `GameConfig.paused` | config authority, through `set_paused` | the program | pause switch, upgrade authority | If left paused, no new matches start; running ones still finish | security test: `set_paused` by a non-authority |
| Match deposit (rent) | chain: the lamports in the `Match` account | the program's `cancel_match` and `close_match` | the program, then back to player X | upgrade authority | Anyone can close a finished match and return the deposit to player X | security tests: closing an active match, closing twice and reviving a closed match |
| Player key | device: a test wallet in the browser (local chain, devnet) or the player's own wallet | the player | the player | the player | Unaffected | kernel tests: test wallets refuse mainnet |
| Art, sound, animation and the bot's moves | device: the browser | the client | the player's device | the player | Keeps working | nothing (cosmetic only) |
| Practice games | device: the browser, no chain | the TypeScript rules and the bot | the player's device | the player | Always playable | rules parity vectors keep the practice rules equal to the program |

# turn-duel: template specification

The v0.1 starter game. Architecture A (fully on-chain, base layer, no server). It must be fun with the
chain off, run on a laptop with no faucet, hold nothing of value, and be easy to reskin. Read
`docs/architecture.md` first; this file adds the game-specific contract.

## 1. The game

An original archetype: two players take turns placing pieces on a grid. The first to line up `win_len`
pieces in a row (horizontal, vertical or diagonal) wins. A full board is a draw.

- Board width and height: 5 to 8 each (default 6 × 6). Win length: 3 to 6, never more than the larger
  board side (default 4).
- Player X (the match creator) moves first, unless the match uses coin-flip start (§3, `coin_flip`).
- Each turn has a deadline: `now + turn_seconds` (default 120, allowed 15 to 3,600). After the deadline,
  anyone may call `claim_timeout` and the player who was not on the clock wins.
- A player may resign at any time during an active match.
- Practice mode plays the same rules in TypeScript against a bot, with no chain.

Shapes and colours both identify players (X = ring, O = diamond by default, renamed in
`game.config.json`), so the game works for colour-blind players.

## 2. Accounts (Anchor at the version pinned in stack.json, `programs/turn_duel`)

All PDAs use the canonical bump stored in the account. Sizes use `#[derive(InitSpace)]`.

| Account | Seeds | Fields |
|---|---|---|
| `GameConfig` | `["config", authority, slug]` (`slug` ≤ 32 bytes) | `authority`, `slug` (String, max 32), `board_w`, `board_h`, `win_len`, `turn_seconds: u32`, `reveal_seconds: u32`, `coin_flip: bool`, `paused: bool`, `bump` |
| `PlayerStats` | `["player", config, player]` | `config`, `player`, `wins: u32`, `losses: u32`, `draws: u32`, `bump` |
| `Match` | `["match", config, player_x, match_id.to_le_bytes()]` | `config`, `match_id: u64`, `player_x`, `player_o` (default key until joined), `board: [u8; 64]` (0 empty, 1 X, 2 O; index `y * board_w + x`), `board_w`, `board_h`, `win_len`, `turn_seconds`, `reveal_seconds` (copied from config at creation, so later config changes never affect a running match), `status`, `turn: u8` (1 X, 2 O), `move_count: u16`, `deadline: i64`, `last_move: [u8; 2]`, `commit_x: [u8; 32]`, `commit_o: [u8; 32]`, `secret_x: Option<[u8; 32]>`, `secret_o: Option<[u8; 32]>`, `created_at: i64`, `bump` |

`status` is an enum: `WaitingForOpponent`, `Revealing`, `Active`, `XWon`, `OWon`, `Draw`, `Cancelled`.

No SOL moves except fees and refundable rent. No tokens, vaults, oracles or CPIs except the System
program for account creation.

## 3. Instructions

| Instruction | Who | Rules |
|---|---|---|
| `init_config(slug, params)` | authority (signer, payer) | Validates every range in §1. |
| `update_config(params)` | `authority` only (`has_one`) | Same validation. Affects new matches only. |
| `set_paused(paused)` | `authority` only | While paused, `create_match` fails; running matches continue. |
| `register_player()` | the player (signer, payer) | Creates `PlayerStats`. No `init_if_needed` anywhere in the program. |
| `create_match(match_id, commitment: Option<[u8;32]>)` | player X (signer, payer) | Config not paused. Requires X's `PlayerStats`. If `config.coin_flip`, the commitment is required; otherwise it must be `None`. Status `WaitingForOpponent`. |
| `cancel_match()` | `player_x` only | Only while `WaitingForOpponent`. Closes the account; rent returns to `player_x`. |
| `join_match(commitment: Option<[u8;32]>)` | player O (signer) | Status `WaitingForOpponent`, signer ≠ `player_x`, O's `PlayerStats` present. Coin-flip rule as above. Sets status `Active` (deadline = now + turn_seconds, turn = X) or `Revealing` (deadline = now + reveal_seconds). |
| `reveal(secret: [u8;32])` | either player | Status `Revealing`. `sha256(secret ‖ match pubkey ‖ player pubkey) == commitment`; a second reveal by the same player fails. When both secrets are in: first mover = X if `(secret_x[0] ^ secret_o[0]) & 1 == 0`, else O; status `Active`; deadline = now + turn_seconds. |
| `play(x, y)` | the player whose turn it is | Status `Active`, `now <= deadline`, in bounds, cell empty. Places, checks for a win through the new piece, then a draw. On a result: status `XWon`/`OWon`/`Draw` and both `PlayerStats` updated. Otherwise turn passes and deadline resets. Both `PlayerStats` accounts are passed and checked by seeds on every call. |
| `claim_timeout()` | anyone | `now > deadline`. `Active`: the player not on the clock wins. `Revealing`: if exactly one secret is in, that player wins; if none, status `Cancelled` with no stats change. Updates stats. |
| `resign()` | either player | Status `Active` or `Revealing`; the other player wins; stats updated. |
| `close_match()` | anyone | Status is a final state (`XWon`, `OWon`, `Draw`, `Cancelled`). Closes with Anchor's `close = player_x` (rent to the payer). |

Errors use `#[error_code]` with plain-English `#[msg]`s a player could read, for example:
`NotYourTurn` "It's not your turn.", `CellTaken` "That square is already taken.", `OffBoard` "That square
is off the board.", `TurnExpired` "Your turn timer ran out. The other player can claim the win.",
`NotWaiting` "This match isn't waiting for a player.", `OwnMatch` "You can't join your own match.",
`DeadlineNotReached` "The timer hasn't run out yet.", `BadReveal` "That secret doesn't match your
commitment.", `AlreadyRevealed`, `CommitmentRequired`, `CommitmentNotAllowed`, `BadSettings` "Those board
settings are out of range.", `Paused` "New matches are paused.", `MatchNotOver`, `NotAPlayer`.

The rules (place, line check, draw) live in `programs/turn_duel/src/rules.rs` as pure functions with no
Anchor types, so `cargo test --lib` can run them and the parity vectors (§6) without SBF.

## 4. Program ID and binaries

- `declare_id!` uses one fixed template address (a fresh random public key; no private key is kept or
  committed anywhere).
- `prebuilt/turn_duel.so` and `prebuilt/turn_duel.json` (IDL) are built from this source with the pinned
  toolchain. `prebuilt/SHA256SUMS` holds their hashes and `prebuilt/BUILD-INFO.json` records the Anchor,
  Solana and platform-tools versions, the date and a SHA-256 of the program source files.
- Local play loads the program at its address with no program keypair: Surfpool started with
  `--offline` plus its `surfnet_writeProgram` RPC call, or `solana-test-validator --bpf-program <id> <so>`
  when Surfpool is missing (`scripts/local-stack.mjs`). The address comes from the IDL next to the
  binary, and a rebuilt `target/deploy/turn_duel.so` takes priority over the prebuilt one, so after a
  devnet share the local chain uses the game's own program id too.
- Devnet share (`scripts/share-devnet.mjs`) creates a fresh program keypair in `.keys/devnet/`, updates
  `declare_id!` and `Anchor.toml`, rebuilds, and deploys. The template address is never deployed to a
  public cluster by this package.
- `security.txt`/security metadata: fill with marked slots (`Contact to confirm`) or disable it. Never
  ship placeholder logos or URLs that point to Solana Foundation assets.

## 5. Client (Vite + TypeScript + Phaser, `src/`)

- `src/kernel/` is the only folder that imports `@solana/*` or `src/generated/`. A check fails the build
  if any other folder does. The kernel provides: RPC (kit plugins), network detection (genesis hash plus
  RPC host, from stack.json's `clusters`), burner wallets, Wallet Standard wallets, the generated client,
  simulate-before-send, explicit transaction version 0, confirmation by polling, readers that pass
  `maxSupportedTransactionVersion: 1`, and a plain-English transaction log.
- **Modes** share one `GameSession` interface (`src/modes/`): `practice` (TS rules + bot, no network),
  `local` (local chain), `devnet`. The network banner always shows the mode: "Practice — no
  blockchain", "Local test chain — fake money", "Devnet — test money".
- **Burner wallets**: generated in the browser per origin and kept in `localStorage`, so
  `http://localhost:<port>` and `http://127.0.0.1:<port>` are two different players. On the local chain
  they fund themselves with `requestAirdrop`. A burner refuses to load or sign when the genesis hash is
  mainnet's or the RPC host matches a mainnet pattern, and burner code is excluded from builds whose
  mode is not local or devnet. The dev server binds `127.0.0.1` explicitly (never the LAN).
- **Devnet**: a guest burner (funded by the host with a "fund a friend" link or QR that carries the
  burner address) or a Wallet Standard wallet set to devnet via `@solana/kit-plugin-wallet`. Sending is
  refused when the wallet's cluster does not match.
- **Lobby**: create a match (share link with `?match=<address>`), list open matches (`getProgramAccounts`
  filtered by config and status), join, play, see the opponent's moves by polling, claim timeout,
  resign, close finished matches, and "play the bot on chain" (the bot joins your match from a
  second burner).
- **Accessibility**: full keyboard play (arrow keys move a visible focus cursor, Enter or Space places),
  an `aria-live` move log that reuses the plain-English transaction log, shapes plus colours, text
  contrast at least 4.5:1, DOM controls at least 44 × 44 px, a visible countdown with a warning before
  timeout, and no tweens when `prefers-reduced-motion: reduce`. The Phaser loop sleeps while the board is
  static and wakes on input or a chain update.
- **Layout**: touch-first, portrait-safe, no horizontal scroll from 360 px wide.
- **Art**: all pieces and the board are drawn in code. No third-party assets. `ASSETS.md` says so.

## 6. Rules parity

`tests/vectors/rules.json` lists scenarios: board size, win length, a move sequence, and after each
move the expected `{ ok | error, status }`. Rust (`cargo test --lib`, reading the file with
`include_str!`) and TypeScript (vitest) both run every vector. Changing the rules means editing
`rules.rs`, `src/rules/` and the vectors together.

## 7. Tests

- `programs/turn_duel/tests/` (LiteSVM, Rust): full match flows (X wins, O wins, draw, timeout, resign,
  coin-flip start, cancel, close), config validation, pause.
- `programs/turn_duel/tests/security.rs`: wrong signer; playing out of turn; a third party playing;
  playing after the deadline; claiming a timeout early; joining twice; joining your own match; reveal
  with the wrong secret; reusing a reveal; replaying another match's reveal; closing an active match;
  closing twice and reviving a closed match; `update_config` and `set_paused` by a non-authority; settings
  out of range; the same `PlayerStats` passed for both players; someone else's `PlayerStats`;
  cancel by a non-creator; cancel after join.
- `tests/security/MANIFEST.json`: the list of security test names and the baseline count. `check`
  fails if the count drops below the baseline.
- TypeScript (vitest): rules and parity vectors; kernel (version 0 is explicit, readers accept v1, the
  burner refuses mainnet's genesis hash and mainnet hosts, simulate runs before send); a bot-vs-bot
  match on LiteSVM in-process through the generated client.

## 8. check.mjs

- `--quick` (after every change): type check, vitest (rules, parity, kernel), `cargo test --lib` when
  Rust is installed (otherwise say it was skipped and confirm the prebuilt checksum), one bot match on
  LiteSVM, and the kernel import rule.
- `--full`: everything in quick, plus `cargo test` (LiteSVM flows and security tests), 20 bot matches,
  `scan.mjs`, the ASSETS.md manifest, a claims lint on README/GAME.md/UI copy (numbers need a source),
  the money check (no code that moves value while GAME.md says `money: none`), the security-test count,
  and guard integrity (hashes in `.solana-game/lock.json`).
- `--readiness`: read-only mainnet checklist (own program id, verifiable build plan, upgrade authority
  plan, audit, RPC proxy, no keys in the repo, burner excluded from production builds, devnet soak).
  It reports; it never deploys.

Each run writes `.solana-game/last-check.json` with the result and a hash of the watched paths
(`programs/`, `src/kernel/`, `src/generated/`), which `done-guard` reads.

## 9. Acceptance (the template is done when)

1. `anchor build` and `cargo test` pass with the pinned toolchain; the prebuilt hashes match.
2. `npm ci && npm run check -- --full` passes from a fresh copy made by new-game.
3. Practice mode works in a real browser with no console errors, by mouse and by keyboard.
4. On the local chain, two browser windows (localhost and 127.0.0.1) finish a match, and a human
   finishes a match against the on-chain bot.
5. The client dependency tree contains no `@solana/web3.js` 1.x and no `@anchor-lang/core`.
6. Nothing in the repo is a private key, and `scan.mjs` finds a planted test key in a temporary copy.

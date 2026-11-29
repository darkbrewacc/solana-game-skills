# Testing (fallback card)

Fallback card · stack 2026.11 · checked 2026-11-29 · written from the turn-duel template

Use this card only when the Solana Foundation's solana-dev-skill isn't installed. When the game's own
tests disagree with this card, the tests win: they compile and pass with the pinned versions in
stack.json (`crates`, `npm`).

## The layers, fastest first

| Layer | Command | What it proves |
|---|---|---|
| Rules and parity | `cargo test --lib` in `programs/turn_duel/`, plus vitest; both run in `npm run check -- --quick` | the Rust and TypeScript rules agree on every scenario in `tests/vectors/` |
| Program flows and attack tests | `cargo test` in `programs/turn_duel/`; runs in `npm run check -- --full` | the real program accepts honest matches (`tests/flows.rs`) and refuses each cheat (`tests/security.rs`) |
| Bot matches | `npm run bots` (in-process LiteSVM), or `npm run bots -- --rpc <the local chain's URL>` | whole matches finish through the generated client |
| Local chain | `npm run chain`, then `npm run play -- --mode local` | two browser windows can finish a match |

Run `--quick` after every change and `--full` before anything is called done or shared.

## LiteSVM in one paragraph

LiteSVM runs a whole Solana runtime inside the test process: no validator, no network, fake SOL from
`airdrop`, and a clock the test sets. turn-duel's tests load `target/deploy/turn_duel.so` (or the
checked prebuilt one when there's no local build) and refuse to run against a program file that's older
than the source, so build first with `npm run build:program`.

## How turn-duel's tests are built

`programs/turn_duel/tests/common/mod.rs` holds every helper: `World` (a test chain with the program
loaded and one game config), wallet makers, `ix::*` instruction builders, address helpers and error
checks. A whole test is short:

```rust
#[test]
fn x_wins_and_both_stats_update() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player()); // throwaway in-memory test keys, never saved
    let m = w.start_match(&x, &o, 1);
    w.play_all(&m, &[(&x, 0, 0), (&o, 0, 1), (&x, 1, 0), (&o, 1, 1), (&x, 2, 0), (&o, 2, 1), (&x, 3, 0)]);

    assert_eq!(w.match_state(&m).status, MatchStatus::XWon);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
}
```

Use the helpers for new tests too. If you need a new one, put it in `common/mod.rs` next to the others.

## Under the helpers

What the helpers do with LiteSVM, sketched. Copy real `use` lines from `common/mod.rs`: the Solana types
live in split crates (stack.json `crates`), and their paths move between versions.

```rust
let mut svm = LiteSVM::new();
svm.add_program(turn_duel::id(), program_bytes()).expect("load the program");

let player = Keypair::new();
svm.airdrop(&player.pubkey(), 10_000_000_000).expect("airdrop"); // fake SOL, in memory only

// Send: a fresh blockhash every time, a version 0 message, every signer.
svm.expire_blockhash();
let message = v0::Message::try_compile(&player.pubkey(), &[ix], &[], svm.latest_blockhash()).unwrap();
let tx = VersionedTransaction::try_new(VersionedMessage::V0(message), &[&player]).unwrap();
let result = svm.send_transaction(tx);

// Read an account back (Anchor checks the type tag while decoding).
let data = svm.get_account(&match_address).unwrap().data;
let m = Match::try_deserialize(&mut data.as_slice()).unwrap();
```

Instructions are built from the program crate's generated modules:
`Instruction::new_with_bytes(turn_duel::ID, &turn_duel::instruction::Play { x, y }.data(),
turn_duel::accounts::Play { .. }.to_account_metas(None))`.

## Moving the clock

`w.set_time(t)` and `w.advance(seconds)` read the Clock sysvar, change `unix_timestamp` and write it
back (`svm.get_sysvar::<Clock>()`, then `svm.set_sysvar::<Clock>(&clock)`). Test both sides of every
deadline: a move exactly at it is accepted and one second later it's refused; a timeout claim exactly at
it is refused and one second later it's accepted.

## Checking the exact error

Anchor numbers custom errors from 6000 in enum order. `expect_game_error(result, GameError::NotYourTurn)`
checks the number and prints the logs when it's wrong; `expect_anchor_error(result, ErrorCode::...)` does
the same for Anchor's own codes, such as `AccountNotSigner` or `ConstraintSeeds`. Always check the exact
error, never just "it failed": a test that fails for the wrong reason hides a hole. The game-security
skill's `references/attack-tests.md` covers attack tests in full.

## Pitfalls

- The same transaction sent twice with the same blockhash is rejected as a duplicate before the program
  runs. Send through the helpers, which fetch a fresh blockhash each time.
- Never `#[ignore]`, skip or delete a security test, and never lower the baseline in
  `tests/security/MANIFEST.json`. In TypeScript tests, no `.skip` and no `.only`.
- No `solana-bankrun`: it's deprecated, and npm won't warn you (stack.json `avoid`).
- Tests never touch devnet or mainnet, and never ask any faucet for anything.

## Local play: Surfpool with `--offline`

`npm run chain` starts the pinned Surfpool and does the rest: it passes the flags stack.json requires
(`toolchain.surfpool.requiredFlags`: `--offline`, `--no-tui`, `--port`, `--ws-port`), loads the program
at the game's fixed address, creates the game-master key in `.keys/local/`, sets up the config account,
and writes `public/chain.local.json`. `npm run chain:stop` stops it. Don't start Surfpool by hand.

- `--offline` matters. Plain `surfpool start` forks mainnet and reports mainnet's genesis hash, so the
  game's test wallets refuse to run and the "local" chain reads real-network data. With `--offline`,
  every start is a fresh world with a new random genesis hash.
- Local airdrops are fake SOL and unlimited. Never faucet.solana.com.
- If Surfpool won't start, `npm run chain` falls back to `solana-test-validator`, loading the program
  with `--bpf-program <program address> <path to .so>`.
- Use the game's npm scripts, not `anchor localnet` or a hand-started validator: `npm run chain` is the
  one the game's network checks, keys and config setup know about.
- To see what's running: `node scripts/local-stack.mjs status`.

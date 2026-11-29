# Anchor basics (fallback card)

Fallback card · stack 2026.11 · checked 2026-11-29 · written from the turn-duel template

Use this card only when the Solana Foundation's solana-dev-skill isn't installed; it covers far more,
and its team keeps it current. When the game's own code disagrees with this card, the code wins: it was
built and tested with the pinned versions. Versions come from the game's `.solana-game/lock.json` and
`.solana-game/stack.json`, or the package's `stack.json` (`toolchain.anchor`, `crates`), never from
memory. The next major Anchor release (`toolchain.anchor.next`) is not the pinned version: examples
written for it may not compile here.

## Words

- **Program:** the rulebook on the chain. **Instruction:** one kind of move it accepts.
- **Account:** a save slot. **PDA:** a save slot whose address comes from seeds plus the program's
  address; nobody holds a key for it, and only the program can sign for it.
- **Rent:** a refundable deposit that keeps a slot alive. **Lamport:** the smallest unit of SOL.
- **IDL:** the program's menu of instructions, accounts and errors, as JSON. The client is generated
  from it.

## Workspace layout (turn-duel)

```text
Anchor.toml                          workspace settings; keep [toolchain] empty
Cargo.toml                           Rust workspace; [profile.release] overflow-checks = true
rust-toolchain.toml                  host Rust for cargo test and IDL builds
programs/turn_duel/Cargo.toml        the program crate
programs/turn_duel/src/lib.rs        declare_id! and the #[program] module: one function per instruction
programs/turn_duel/src/instructions/ one file per instruction: its accounts struct and handle_<name>
programs/turn_duel/src/state.rs      account structs, shared checks, lobby filter offsets
programs/turn_duel/src/rules.rs      pure game rules with no Anchor types (cargo test --lib)
programs/turn_duel/src/commitment.rs the coin-flip commitment hash
programs/turn_duel/src/constants.rs  PDA seeds and other constants (they reach the IDL)
programs/turn_duel/src/error.rs      GameError: every message written for a player
programs/turn_duel/tests/            LiteSVM tests: common/mod.rs helpers, flows.rs, security.rs
target/deploy/turn_duel.so           your build (beats prebuilt/ for local play)
target/idl/                          the built IDL
prebuilt/                            shipped binary, IDL, SHA256SUMS, BUILD-INFO.json (leave alone)
src/generated/                       the Codama client (npm run codegen; never edit by hand)
tests/vectors/                       scenarios both Rust and TypeScript must pass
tests/security/MANIFEST.json         security test names and the baseline count
```

## The program module

```rust
use anchor_lang::prelude::*;

declare_id!("<the template address>"); // never edit by hand; npm run share sets a devnet one

#[program]
pub mod turn_duel {
    use super::*;

    /// Creates the signer's stats account for this game.
    pub fn register_player(ctx: Context<RegisterPlayer>) -> Result<()> {
        crate::instructions::register_player::handle_register_player(ctx)
    }
}

// instructions/register_player.rs
pub fn handle_register_player(ctx: Context<RegisterPlayer>) -> Result<()> {
    let stats = &mut ctx.accounts.stats;
    stats.config = ctx.accounts.config.key();
    stats.player = ctx.accounts.player.key();
    stats.bump = ctx.bumps.stats; // keep the canonical bump
    Ok(())
}
```

## Accounts and constraints

```rust
#[account]
#[derive(InitSpace)]
pub struct PlayerStats {
    pub config: Pubkey,
    pub player: Pubkey,
    pub wins: u32,
    pub losses: u32,
    pub draws: u32,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct RegisterPlayer<'info> {
    #[account(mut)]
    pub player: Signer<'info>,                  // signs, and pays the deposit
    #[account(
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,                     // the config is checked against its own seeds
    )]
    pub config: Account<'info, GameConfig>,
    #[account(
        init,                                   // create it; fails if it already exists
        payer = player,
        space = 8 + PlayerStats::INIT_SPACE,    // 8 bytes for Anchor's account type tag
        seeds = [PLAYER_SEED, config.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub stats: Account<'info, PlayerStats>,
    pub system_program: Program<'info, System>,
}
```

The order of fields in an accounts struct is the order the client passes the accounts, and it ends up in
the IDL: add new accounts at the end, then regenerate the client.

| You write | What it guarantees |
|---|---|
| `Signer<'info>` | this key signed the transaction |
| `Account<'info, T>` | owned by this program and tagged as type `T` |
| `SystemAccount<'info>` | a plain wallet account, owned by the System program |
| `Program<'info, System>` | it really is that program |
| `#[account(mut)]` | it may change (the client must pass it as writable) |
| `init, payer = p, space = …, seeds = […], bump` | creates the PDA; `p` pays the deposit; the canonical bump lands in `ctx.bumps` |
| `seeds = […], bump = acc.bump` | it is the PDA from that recipe, checked with the stored bump |
| `has_one = authority` | `acc.authority == authority.key()` |
| `constraint = <expr> @ GameError::Name` | any rule you write, failing with your error |
| `close = player_x` | at the end: every lamport to `player_x`, data wiped, slot handed back to the System program |
| `#[instruction(match_id: u64)]` on the struct | lets seeds use the instruction's arguments |
| `UncheckedAccount<'info>` with a `/// CHECK:` note | nothing at all: you must check it yourself (turn-duel's `close_match` pins its one with `has_one`) |

The pinned Anchor also refuses the same writable account passed twice in one accounts struct
(`ConstraintDuplicateMutableAccount`). Never in this package's games: `init_if_needed`, `realloc`,
`remaining_accounts`, or a bump taken from instruction arguments.

## Errors

```rust
#[error_code]
pub enum GameError {
    #[msg("It's not your turn.")]
    NotYourTurn,
    // New errors at the end: each number is 6000 + position, and clients match on the numbers.
}

require!(m.turn == piece, GameError::NotYourTurn);
require_keys_eq!(m.player_x, ctx.accounts.player.key(), GameError::NotAPlayer);
return err!(GameError::NotAPlayer);
```

A constraint failure without an `@` error uses one of Anchor's own codes (constraint problems in the
2000s, account problems in the 3000s). Give the important ones a game error so players read a sentence.

## Time

`Clock::get()?.unix_timestamp` (seconds) is the only clock. Never slots, never the player's device.

## Building with the pinned CLI

- `npm run build:program`: `anchor build` with `NO_DNA=1`, then the Codama client is regenerated.
  `npm run codegen` does only the regeneration.
- An agent running the Anchor CLI by hand prefixes `NO_DNA=1` (stack.json `toolchain.anchor.env`).
- Check the toolchain with the doctor in full mode (`/solana-games:doctor full` in Claude Code, or
  `doctor.mjs --full` from this skill's `scripts/` folder). It installs nothing by itself.
- The traps in stack.json `traps`: Homebrew `solana` has no `cargo-build-sbf` (install Anza's own
  release); an old "stable" Rust can't read `edition2024`; the build target was renamed from `sbf` to
  `sbpf`; and `solana_version` in `Anchor.toml` `[toolchain]` makes `anchor build` download an installer
  that can return 404.
- When the Anchor wrapper itself breaks, build the program file directly:
  `cargo-build-sbf --manifest-path programs/turn_duel/Cargo.toml --sbf-out-dir target/deploy`.
  It makes the `.so` only; the IDL and the client need `npm run build:program` working again.
- Client code never uses `@anchor-lang/core` or `@coral-xyz/anchor`: both depend on the old web3.js line
  (stack.json `avoid`). The game talks to its program through the Codama client, inside `src/kernel/`.

# Game patterns in Anchor

Read this before writing or changing an instruction, an account struct, a seed or an error.

Short sketches of the patterns turn-duel uses, in the order a match meets them, trimmed from the
template. The template's own files in `programs/turn_duel/src/` compile and pass their tests with the
pinned versions, so copy from there when they differ from a sketch here. Exact constraint syntax for the
pinned Anchor comes from solana-dev-skill, or from the solana-game skill's `cards/anchor-basics.md` when
it isn't installed.

Words: an **instruction** is one kind of move the rulebook accepts; turn-duel keeps each one in
`programs/turn_duel/src/instructions/<name>.rs`, with its accounts struct and a `handle_<name>`
function. A **PDA** (program-derived address) is a save slot whose address is computed from a recipe of
seeds plus the program's address, so the program can always find it again and nobody holds a key for it.

## 1. Settings live in a config account

The rulebook reads its tunables from `GameConfig` (in `state.rs`) instead of having them baked in, so
most rule changes are a settings change with no rebuild.

```rust
#[account]
#[derive(InitSpace)]
pub struct GameConfig {
    pub authority: Pubkey,      // the only key that may change settings or pause
    #[max_len(32)]
    pub slug: String,           // part of the address recipe, so 1 to 32 bytes, and it never changes
    pub board_w: u8,
    pub board_h: u8,
    pub win_len: u8,
    pub turn_seconds: u32,
    pub reveal_seconds: u32,
    pub coin_flip: bool,
    pub paused: bool,
    pub bump: u8,
}

impl ConfigParams {
    /// One check, called by init_config AND update_config, so the two can never drift apart.
    /// The ranges live in rules.rs (settings_ok, seconds_ok), shared with the tests and vectors.
    pub fn validate(&self) -> Result<()> {
        require!(rules::settings_ok(self.board_w, self.board_h, self.win_len), GameError::BadSettings);
        require!(
            rules::seconds_ok(self.turn_seconds) && rules::seconds_ok(self.reveal_seconds),
            GameError::BadTimer
        );
        Ok(())
    }
}
```

Only the authority may update, and the config is checked against its own seeds:

```rust
#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,
        has_one = authority @ GameError::NotAuthority,
    )]
    pub config: Account<'info, GameConfig>,
}
```

`set_paused` uses the same accounts. A pause stops `create_match` and nothing else: running matches
always finish, so nobody loses a game to an admin switch.

## 2. Addresses: config, player, match

| Account | Seeds (the address recipe) | Why these seeds |
|---|---|---|
| `GameConfig` | `CONFIG_SEED`, authority, slug | one deployed rulebook can host many games without collisions |
| `PlayerStats` | `PLAYER_SEED`, config, player | exactly one record per player per game |
| `Match` | `MATCH_SEED`, config, player_x, match_id as 8 little-endian bytes | a creator can run many matches, and the address is known before the match exists |

The seed constants live in `programs/turn_duel/src/constants.rs` and reach the IDL (`#[constant]`), so
the client derives the same addresses. Seed rules: public keys and fixed-size numbers as raw bytes, at
most 32 bytes per seed, and the same byte order on both sides. A slug longer than 32 bytes can't even
form an address, so clients check its length first.

Every later instruction re-checks each account against its seeds and stored bump, so a look-alike
account from somewhere else never passes:

```rust
#[account(
    mut,
    seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(),
             &match_account.match_id.to_le_bytes()],
    bump = match_account.bump,
)]
pub match_account: Account<'info, Match>,
```

The lobby is not an account. The client lists `Match` accounts whose status is `WaitingForOpponent`
with a `getProgramAccounts` filter; `state.rs` publishes the byte offsets it needs
(`MATCH_CONFIG_OFFSET`, `MATCH_STATUS_OFFSET`). Section 9 has the layout rule that keeps those offsets
valid. If `create_match` fails with "account already in use", that match id is taken: pick another.

## 3. A match copies its settings

```rust
#[derive(Accounts)]
#[instruction(match_id: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub player_x: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,
        constraint = !config.paused @ GameError::Paused,
    )]
    pub config: Account<'info, GameConfig>,
    #[account(
        seeds = [PLAYER_SEED, config.key().as_ref(), player_x.key().as_ref()],
        bump = stats_x.bump,
    )]
    pub stats_x: Account<'info, PlayerStats>,   // X must be registered in this game
    #[account(
        init,
        payer = player_x,
        space = 8 + Match::INIT_SPACE,           // 8 bytes for Anchor's account type tag
        seeds = [MATCH_SEED, config.key().as_ref(), player_x.key().as_ref(), &match_id.to_le_bytes()],
        bump
    )]
    pub match_account: Account<'info, Match>,
    pub system_program: Program<'info, System>,
}

// In the handler: copy every setting the match will use, and keep the canonical bump.
let config = &ctx.accounts.config;
let m = &mut ctx.accounts.match_account;
m.board_w = config.board_w;
m.board_h = config.board_h;
m.win_len = config.win_len;
m.turn_seconds = config.turn_seconds;
m.reveal_seconds = config.reveal_seconds;
m.commit_x = checked_commitment(config.coin_flip, commitment)?;
m.bump = ctx.bumps.match_account;
```

Because the match keeps its own copy, `update_config` can never change a game in progress. turn-duel
even decides "does this match use the coin flip?" from the match (`Match::uses_coin_flip`, true when X
sent a commitment), never from the config, for the same reason.

## 4. One status, checked first

```rust
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum MatchStatus { WaitingForOpponent, Revealing, Active, XWon, OWon, Draw, Cancelled }
// The stored byte is the variant's position: add new variants at the end, never in between.
```

```text
WaitingForOpponent --join_match--> Active               (no coin flip)
WaitingForOpponent --join_match--> Revealing            (coin flip)
WaitingForOpponent --cancel_match--> closed
Revealing --both secrets revealed--> Active
Revealing --claim_timeout--> XWon / OWon / Cancelled
Revealing or Active --resign--> XWon / OWon
Active --play--> Active (turn passes) / XWon / OWon / Draw
Active --claim_timeout--> XWon / OWon
XWon / OWon / Draw / Cancelled --close_match--> closed
```

Every instruction checks in the same order: **status, who, when, what**. Then it changes state, then
it makes the follow-on updates. turn-duel puts the status check in the accounts struct with its own
error, and the rest in the handler. Trimmed from `instructions/play.rs`:

```rust
// in the accounts struct, on match_account:
//     constraint = match_account.status == MatchStatus::Active @ GameError::MatchNotActive,

pub fn handle_play(ctx: Context<Play>, x: u8, y: u8) -> Result<()> {
    let player = ctx.accounts.player.key();
    let Play { match_account, stats_x, stats_o, .. } = ctx.accounts;
    let m = &mut **match_account;

    // who: the signer must be a player, and it must be their turn
    let piece = m.piece_of(&player).ok_or(GameError::NotAPlayer)?;
    require!(piece == m.turn, GameError::NotYourTurn);
    // when
    let now = Clock::get()?.unix_timestamp;
    require!(now <= m.deadline, GameError::TurnExpired);
    // what: the pure rules in rules.rs (no Anchor types there)
    let outcome = rules::place(&mut m.board, m.board_w, m.board_h, m.win_len, piece, x, y)
        .map_err(GameError::from)?;

    // follow-on updates
    match outcome {
        Outcome::Continue => {
            m.turn = rules::other(piece);
            m.deadline = deadline_after(now, m.turn_seconds);
        }
        Outcome::Win => {
            let result = if piece == rules::X { MatchStatus::XWon } else { MatchStatus::OWon };
            m.finish(result, stats_x, stats_o);
        }
        Outcome::Draw => m.finish(MatchStatus::Draw, stats_x, stats_o),
    }
    Ok(())
}
```

`rules.rs` returns its own `RuleError`, and `error.rs` turns it into a `GameError`, so the rules stay
plain Rust that `cargo test --lib` checks without building for Solana.

Never write a "set status" instruction that takes the new status as an argument. Each transition is its
own instruction with its own checks.

## 5. Both records, pinned by seeds

When a result can be recorded, both players' `PlayerStats` are passed, and each one is pinned to the
player key stored in the match. Nobody can pass someone else's record, a record from another game, or
the same record twice:

```rust
#[account(
    mut,
    seeds = [PLAYER_SEED, match_account.config.as_ref(), match_account.player_x.as_ref()],
    bump = stats_x.bump,
)]
pub stats_x: Account<'info, PlayerStats>,
#[account(
    mut,
    seeds = [PLAYER_SEED, match_account.config.as_ref(), match_account.player_o.as_ref()],
    bump = stats_o.bump,
)]
pub stats_o: Account<'info, PlayerStats>,
```

`Match::finish` sets the result and updates both records in one place. Its counters use
`saturating_add`, so a counter that is somehow full can never stop a match from ending; maths that
decides anything else uses checked operations that fail with an error. These records are only for show:
one person with two wallets can farm wins, so never attach a reward to them (`game-security`).

## 6. Errors a player can read

```rust
/// Codes start at 6000 in this order, so add new errors at the end and never reorder them.
#[error_code]
pub enum GameError {
    #[msg("It's not your turn.")]
    NotYourTurn,
    #[msg("That square is already taken.")]
    CellTaken,
    // ...the existing errors, in their existing order...
    // New errors go at the end.
}
```

- One error per way to fail, so tests can check the exact reason and players get a clear sentence.
- Write the `#[msg]` for a player: what happened, and what they can do about it.
- Attach your own error to a constraint with `@` (`constraint = !config.paused @ GameError::Paused`).
  Without it, Anchor reports one of its own generic codes.
- The IDL carries every error, the generated client names them, and `npm run explain` turns them into a
  sentence. Reordering the enum renumbers the errors and breaks all three.

## 7. Moves stay cheap

`play` looks for a win only along the four lines through the new piece (`rules::wins_through`), instead
of scanning the whole board. Keep every loop bounded by the board size and check a changed move's
compute units in the LiteSVM tests. The kernel sizes each transaction's compute-unit limit from a
simulation plus a margin (`game-client`), so the program never needs to know the number.

## 8. Token programs (fenced in v0.1)

turn-duel makes no token calls. When a later module adds them, the first step is always to read which
token program owns the mint, then pass that same program. A read-only sketch (names illustrative; the
transfer itself waits for the module that ships it):

```rust
let owner = *ctx.accounts.mint.to_account_info().owner;
require!(
    owner == anchor_spl::token::ID || owner == anchor_spl::token_2022::ID,
    GameError::UnknownTokenProgram
);
require_keys_eq!(ctx.accounts.token_program.key(), owner, GameError::WrongTokenProgram);
```

A legacy Token call on a Token-2022 mint fails with `InvalidAccountData`, and Token-2022 extensions
(transfer fees, transfer hooks) can change what arrives. Lesson: a game's token helper assumed the
classic Token program and broke on its first Token-2022 mint.

## 9. Layout rules for accounts already on a chain

Anchor stores an account as its 8-byte type tag followed by the fields in order. `Option`, `String` and
`Vec` fields take only the bytes their current value needs, so **every field after one of them shifts**
when that value changes.

- Put fields you filter on before any `Option`, `String` or `Vec` field. In turn-duel's `Match`, every
  field before `status` has a fixed size, which is what makes `MATCH_STATUS_OFFSET` a constant.
- Add new fields at the end. Reordering or resizing fields breaks every account of that type already on
  a chain, and moves the published offsets. On the local chain a restart clears old accounts; on devnet,
  finish or close old matches before an upgrade (`ship`).
- Never reorder enum variants that are stored in accounts.

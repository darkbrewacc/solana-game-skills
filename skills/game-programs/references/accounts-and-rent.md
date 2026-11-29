# Accounts and rent

Read this before adding an account, changing what one holds, or closing one.

Words: an **account** is a save slot on the chain. **Rent** is a refundable deposit that keeps the slot
alive: the bigger the slot, the bigger the deposit, and closing the slot gives the deposit back. A
**PDA** is a save slot whose address comes from a recipe of seeds, so the program can find it again and
nobody holds a key for it.

## turn-duel's save slots

| Slot | Who pays the deposit | How long it lives | How the deposit comes back |
|---|---|---|---|
| `GameConfig` | the authority (on the local chain, the game-master key that `npm run chain` creates) | as long as the game | not closed in v0.1 |
| `PlayerStats` | the player, in `register_player` | for good | not closed in v0.1 |
| `Match` | player X, in `create_match` | one match | `cancel_match` (X, while nobody has joined) or `close_match` (anyone, once it's finished); either way the rent goes to X |

Tell the person in plain words: "Creating a match puts down a small deposit. Closing the finished match
gives it back."

## Keep slots small and fixed

- Sizes come from `#[derive(InitSpace)]`; allocate `8 + T::INIT_SPACE` (8 bytes for Anchor's account type
  tag).
- Fixed arrays instead of growing lists. turn-duel's board is `[u8; 64]`: room for the largest board
  (8 × 8), with square (x, y) at `y * board_w + x`. A bigger board changes the account's size, so it's a
  rule change, not a setting.
- Strings get `#[max_len(..)]`, and the handler checks the length too (turn-duel's `init_config`
  refuses an empty or too-long slug with `BadSlug`; one over 32 bytes can't even form the address).
- No list that grows during play, and no `realloc`, in v0.1. If a game needs more room, add a new slot
  type (one account per round, say) instead of stretching an old one.
- Store what the rules need, not history: the client can rebuild the move list from transactions.

## Read rent live, never hardcode it

Rent per byte fell twice in September 2026 and more cuts are planned (`network-facts.md` (in the solana-game skill's references folder)), so
nothing in a game stores a rent number:

- on-chain: `Rent::get()?.minimum_balance(space)` (Anchor's `init` already does this);
- from the client or a script: `getMinimumBalanceForRentExemption(space)`;
- for the whole game on one network: `npm run cost -- --cluster <name>` (read-only; prints rent and fees).

## Closing, safely

Trimmed from `instructions/close_match.rs` (`MatchStatus::is_final` lives in `state.rs`):

```rust
/// Anyone may close a finished match; the rent always goes back to the creator.
#[derive(Accounts)]
pub struct CloseMatch<'info> {
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(),
                 &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        has_one = player_x,
        constraint = match_account.status.is_final() @ GameError::MatchNotOver,
        close = player_x,   // all lamports to X, data wiped, slot handed back to the System program
    )]
    pub match_account: Account<'info, Match>,
    /// CHECK: Only receives the match's rent. `has_one = player_x` above ties it to the
    /// creator stored in the match, who paid that rent.
    #[account(mut)]
    pub player_x: UncheckedAccount<'info>,
}
```

There's no signer in the struct: whoever pays the transaction fee can send it, and it changes nothing
for them except tidying up.

The rules:

1. **Only Anchor's `close` constraint.** Never move lamports (the smallest unit of SOL) out by hand:
   hand-written closes are where draining bugs live.
2. **Final states only.** `close_match` needs `XWon`, `OWon`, `Draw` or `Cancelled`; `cancel_match`
   needs `WaitingForOpponent` (`NotWaiting` otherwise) and the creator's signature (`NotCreator`).
3. **Rent goes back to whoever paid it**, pinned with `has_one`, no matter who calls. Closing is then a
   public service, never a way to collect someone else's deposit. turn-duel's
   `a_match_cannot_be_closed_into_someone_elses_wallet` test proves it.
4. **No revival.** `close` wipes the data and hands the slot back to the System program. Lamports sent
   to that address in the same transaction leave an empty, System-owned account, so any later use fails
   (`AccountOwnedByWrongProgram`) and only X can create a fresh match there. turn-duel's
   `closing_twice_is_rejected` and `a_closed_match_cannot_be_revived` tests prove it; they stay.

## Lobbies nobody joins

An unjoined match holds X's deposit until X cancels. That's fine on a local chain with fake money. For a
public game, consider a permissionless close after a long expiry that still returns the rent to X, with
attack tests for closing too early and for rent going anywhere but X.

## Changing what a slot holds

Anchor stores the 8-byte type tag, then the fields in order, and `Option`, `String` and `Vec` fields
take only the bytes their current value needs.

- New fields go at the end. Never reorder or resize the fields of a slot type that has accounts on a
  chain.
- Fields the client filters on (the lobby filters by `config` and `status`) go before any `Option`,
  `String` or `Vec` field, so their offset never moves. turn-duel publishes those offsets in `state.rs`
  (`MATCH_CONFIG_OFFSET`, `MATCH_STATUS_OFFSET`); a layout change must update them and the client.
- Never reorder stored enum variants.
- After a layout change, old slots of that type can't be read. On the local chain, restart it
  (`npm run chain:stop`, then `npm run chain`); it starts fresh. On devnet, finish or close old matches
  before the upgrade, and let `ship` run the redeploy.

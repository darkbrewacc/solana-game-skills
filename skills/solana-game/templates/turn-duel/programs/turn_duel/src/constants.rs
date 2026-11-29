use anchor_lang::prelude::*;

/// Seed for a `GameConfig`: `["config", authority, slug]`.
#[constant]
pub const CONFIG_SEED: &[u8] = b"config";

/// Seed for a `PlayerStats`: `["player", config, player]`.
#[constant]
pub const PLAYER_SEED: &[u8] = b"player";

/// Seed for a `Match`: `["match", config, player_x, match_id as 8 little-endian bytes]`.
#[constant]
pub const MATCH_SEED: &[u8] = b"match";

/// Longest allowed slug, in bytes (a PDA seed can hold at most 32 bytes).
#[constant]
pub const MAX_SLUG_LEN: u8 = 32;

/// `Match.last_move` holds `[NO_MOVE, NO_MOVE]` until the first piece is placed.
#[constant]
pub const NO_MOVE: u8 = 255;

/// `Match.turn` is `NO_TURN` until the match is `Active`; then it is 1 (X) or 2 (O).
#[constant]
pub const NO_TURN: u8 = 0;

// Byte offsets inside a `Match` account (counting the 8-byte discriminator), for
// `getProgramAccounts` memcmp filters such as "open matches in this game". Every field before
// `status` has a fixed size; the LiteSVM tests check these against real account bytes.

/// Offset of `Match.config` (32 bytes).
#[constant]
pub const MATCH_CONFIG_OFFSET: u32 = 8;

/// Offset of `Match.player_x` (32 bytes).
#[constant]
pub const MATCH_PLAYER_X_OFFSET: u32 = 48;

/// Offset of `Match.player_o` (32 bytes).
#[constant]
pub const MATCH_PLAYER_O_OFFSET: u32 = 80;

/// Offset of `Match.status` (1 byte: 0 WaitingForOpponent, 1 Revealing, 2 Active, 3 XWon,
/// 4 OWon, 5 Draw, 6 Cancelled).
#[constant]
pub const MATCH_STATUS_OFFSET: u32 = 187;

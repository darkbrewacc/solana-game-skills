use {
    crate::{constants::*, error::GameError, rules},
    anchor_lang::prelude::*,
};

/// One game's settings. Seeds: `["config", authority, slug]`.
#[account]
#[derive(InitSpace)]
pub struct GameConfig {
    /// The only key that can change settings or pause new matches.
    pub authority: Pubkey,
    /// Short id for this game, 1 to 32 bytes. Part of the address, so it never changes.
    #[max_len(32)]
    pub slug: String,
    pub board_w: u8,
    pub board_h: u8,
    pub win_len: u8,
    pub turn_seconds: u32,
    pub reveal_seconds: u32,
    /// New matches start with a commit-reveal coin flip to pick who moves first.
    pub coin_flip: bool,
    /// While true, `create_match` fails. Matches already created carry on.
    pub paused: bool,
    pub bump: u8,
}

/// A player's record in one game. Seeds: `["player", config, player]`.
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

/// Where a match stands.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum MatchStatus {
    /// Created by X, waiting for O to join.
    WaitingForOpponent,
    /// Coin flip: both joined, waiting for both secrets.
    Revealing,
    /// Being played.
    Active,
    XWon,
    OWon,
    Draw,
    /// Nobody revealed in time during a coin flip.
    Cancelled,
}

impl MatchStatus {
    /// True when the match is over and can be closed.
    pub fn is_final(self) -> bool {
        matches!(self, MatchStatus::XWon | MatchStatus::OWon | MatchStatus::Draw | MatchStatus::Cancelled)
    }
}

/// One match. Seeds: `["match", config, player_x, match_id as 8 little-endian bytes]`.
/// The board settings and timers are copied from the config at creation, so later config
/// changes never affect a running match.
#[account]
#[derive(InitSpace)]
pub struct Match {
    pub config: Pubkey,
    pub match_id: u64,
    pub player_x: Pubkey,
    /// `Pubkey::default()` until someone joins.
    pub player_o: Pubkey,
    /// 0 empty, 1 X, 2 O. Square (x, y) is `board[y * board_w + x]`.
    pub board: [u8; 64],
    pub board_w: u8,
    pub board_h: u8,
    pub win_len: u8,
    pub turn_seconds: u32,
    pub reveal_seconds: u32,
    pub status: MatchStatus,
    /// 1 X, 2 O; `NO_TURN` (0) until the match is `Active`.
    pub turn: u8,
    pub move_count: u16,
    /// Unix time (seconds). The player on the clock must act by then (or reveal, in `Revealing`).
    pub deadline: i64,
    /// `[NO_MOVE, NO_MOVE]` until the first move.
    pub last_move: [u8; 2],
    /// X's coin-flip commitment, or all zeros when the match has no coin flip.
    pub commit_x: [u8; 32],
    pub commit_o: [u8; 32],
    pub secret_x: Option<[u8; 32]>,
    pub secret_o: Option<[u8; 32]>,
    pub created_at: i64,
    pub bump: u8,
}

impl Match {
    /// The piece (`rules::X` or `rules::O`) that `key` plays in this match, if any.
    pub fn piece_of(&self, key: &Pubkey) -> Option<u8> {
        if *key == self.player_x {
            Some(rules::X)
        } else if *key == self.player_o && self.player_o != Pubkey::default() {
            Some(rules::O)
        } else {
            None
        }
    }

    /// A match uses the coin flip exactly when X sent a commitment at creation. Deciding it from
    /// the match itself (not the config) keeps a later `update_config` from changing a match
    /// that already exists.
    pub fn uses_coin_flip(&self) -> bool {
        self.commit_x != [0u8; 32]
    }

    /// Ends the match with `result` and records it in both players' stats. `Cancelled` changes
    /// no stats.
    pub fn finish(&mut self, result: MatchStatus, stats_x: &mut PlayerStats, stats_o: &mut PlayerStats) {
        self.status = result;
        match result {
            MatchStatus::XWon => {
                stats_x.wins = stats_x.wins.saturating_add(1);
                stats_o.losses = stats_o.losses.saturating_add(1);
            }
            MatchStatus::OWon => {
                stats_o.wins = stats_o.wins.saturating_add(1);
                stats_x.losses = stats_x.losses.saturating_add(1);
            }
            MatchStatus::Draw => {
                stats_x.draws = stats_x.draws.saturating_add(1);
                stats_o.draws = stats_o.draws.saturating_add(1);
            }
            _ => {}
        }
    }
}

/// The settings `init_config` and `update_config` take.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct ConfigParams {
    /// 5 to 8.
    pub board_w: u8,
    /// 5 to 8.
    pub board_h: u8,
    /// 3 to 6, and never longer than the larger side.
    pub win_len: u8,
    /// 15 to 3,600 seconds.
    pub turn_seconds: u32,
    /// 15 to 3,600 seconds.
    pub reveal_seconds: u32,
    pub coin_flip: bool,
}

impl ConfigParams {
    /// Checks every range from SPEC.md section 1.
    pub fn validate(&self) -> Result<()> {
        require!(rules::settings_ok(self.board_w, self.board_h, self.win_len), GameError::BadSettings);
        require!(
            rules::seconds_ok(self.turn_seconds) && rules::seconds_ok(self.reveal_seconds),
            GameError::BadTimer
        );
        Ok(())
    }
}

impl GameConfig {
    pub fn apply(&mut self, params: &ConfigParams) {
        self.board_w = params.board_w;
        self.board_h = params.board_h;
        self.win_len = params.win_len;
        self.turn_seconds = params.turn_seconds;
        self.reveal_seconds = params.reveal_seconds;
        self.coin_flip = params.coin_flip;
    }
}

/// Checks the commitment sent with `create_match` or `join_match` and returns what to store.
/// With a coin flip it must be present and not all zeros (all zeros means "no coin flip" in
/// the account); without one it must be left out.
pub fn checked_commitment(coin_flip: bool, commitment: Option<[u8; 32]>) -> Result<[u8; 32]> {
    match (coin_flip, commitment) {
        (true, Some(value)) if value != [0u8; 32] => Ok(value),
        (true, _) => err!(GameError::CommitmentRequired),
        (false, None) => Ok([0u8; 32]),
        (false, Some(_)) => err!(GameError::CommitmentNotAllowed),
    }
}

/// `now + seconds`, never overflowing.
pub fn deadline_after(now: i64, seconds: u32) -> i64 {
    now.saturating_add(i64::from(seconds))
}

// The offsets in constants.rs follow from the field sizes before `status`.
const _: () = assert!(MATCH_CONFIG_OFFSET == 8);
const _: () = assert!(MATCH_PLAYER_X_OFFSET == 8 + 32 + 8);
const _: () = assert!(MATCH_PLAYER_O_OFFSET == MATCH_PLAYER_X_OFFSET + 32);
const _: () = assert!(MATCH_STATUS_OFFSET == MATCH_PLAYER_O_OFFSET + 32 + 64 + 3 + 4 + 4);
const _: () = assert!(NO_TURN != rules::X && NO_TURN != rules::O);

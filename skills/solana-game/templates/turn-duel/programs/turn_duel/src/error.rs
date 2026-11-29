use {crate::rules::RuleError, anchor_lang::prelude::*};

/// Every message is written for a player to read. Codes start at 6000 in this order, so add new
/// errors at the end and never reorder them (clients match on the numbers).
#[error_code]
pub enum GameError {
    #[msg("It's not your turn.")]
    NotYourTurn,
    #[msg("That square is already taken.")]
    CellTaken,
    #[msg("That square is off the board.")]
    OffBoard,
    #[msg("Your turn timer ran out. The other player can claim the win.")]
    TurnExpired,
    #[msg("This match isn't waiting for a player.")]
    NotWaiting,
    #[msg("You can't join your own match.")]
    OwnMatch,
    #[msg("The timer hasn't run out yet.")]
    DeadlineNotReached,
    #[msg("That secret doesn't match your commitment.")]
    BadReveal,
    #[msg("You already revealed your secret.")]
    AlreadyRevealed,
    #[msg("This match uses a coin flip, so you need to send a commitment.")]
    CommitmentRequired,
    #[msg("This match doesn't use a coin flip, so leave the commitment out.")]
    CommitmentNotAllowed,
    #[msg("Those board settings are out of range.")]
    BadSettings,
    #[msg("New matches are paused.")]
    Paused,
    #[msg("This match isn't finished yet.")]
    MatchNotOver,
    #[msg("You're not a player in this match.")]
    NotAPlayer,
    #[msg("The game's short name (slug) must be 1 to 32 bytes long.")]
    BadSlug,
    #[msg("Turn and reveal timers must be 15 to 3,600 seconds.")]
    BadTimer,
    #[msg("Only the game's owner can change its settings.")]
    NotAuthority,
    #[msg("Only the player who created this match can cancel it.")]
    NotCreator,
    #[msg("This match isn't being played right now.")]
    MatchNotActive,
    #[msg("This match isn't waiting for secrets.")]
    NotRevealing,
    #[msg("The time to reveal your secret ran out.")]
    RevealExpired,
}

impl From<RuleError> for GameError {
    fn from(error: RuleError) -> Self {
        match error {
            RuleError::BadSettings => GameError::BadSettings,
            RuleError::OffBoard => GameError::OffBoard,
            RuleError::CellTaken => GameError::CellTaken,
            RuleError::GameOver => GameError::MatchNotActive,
        }
    }
}

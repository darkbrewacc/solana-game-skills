use {
    crate::{
        constants::*,
        error::GameError,
        state::{Match, MatchStatus},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct CancelMatch<'info> {
    #[account(mut)]
    pub player_x: Signer<'info>,
    // Closing sends the rent back to player_x.
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        has_one = player_x @ GameError::NotCreator,
        constraint = match_account.status == MatchStatus::WaitingForOpponent @ GameError::NotWaiting,
        close = player_x,
    )]
    pub match_account: Account<'info, Match>,
}

/// Only the creator, and only before anyone joins.
pub fn handle_cancel_match(_ctx: Context<CancelMatch>) -> Result<()> {
    Ok(())
}

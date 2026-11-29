use {
    crate::{constants::*, error::GameError, state::Match},
    anchor_lang::prelude::*,
};

/// Anyone may close a finished match; the rent always goes back to the creator.
#[derive(Accounts)]
pub struct CloseMatch<'info> {
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        has_one = player_x,
        constraint = match_account.status.is_final() @ GameError::MatchNotOver,
        close = player_x,
    )]
    pub match_account: Account<'info, Match>,
    /// The match creator, who paid the rent and gets it back.
    /// CHECK: Only receives lamports. `has_one = player_x` on match_account ties it to the stored creator.
    #[account(mut)]
    pub player_x: UncheckedAccount<'info>,
}

pub fn handle_close_match(_ctx: Context<CloseMatch>) -> Result<()> {
    Ok(())
}

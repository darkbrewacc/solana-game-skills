use {
    crate::{constants::*, error::GameError, state::GameConfig},
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct SetPaused<'info> {
    pub authority: Signer<'info>,
    #[account(
        mut,
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,
        has_one = authority @ GameError::NotAuthority,
    )]
    pub config: Account<'info, GameConfig>,
}

/// While paused, `create_match` fails. Matches that already exist carry on.
pub fn handle_set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
    ctx.accounts.config.paused = paused;
    Ok(())
}

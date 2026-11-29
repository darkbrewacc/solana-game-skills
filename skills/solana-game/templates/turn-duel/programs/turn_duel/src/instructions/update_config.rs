use {
    crate::{
        constants::*,
        error::GameError,
        state::{ConfigParams, GameConfig},
    },
    anchor_lang::prelude::*,
};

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

/// New settings apply to matches created after this; running matches keep their own copy.
pub fn handle_update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
    params.validate()?;
    ctx.accounts.config.apply(&params);
    Ok(())
}

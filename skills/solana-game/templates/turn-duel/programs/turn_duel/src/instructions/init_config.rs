// Anchor's derive for `#[instruction(slug: String)]` generates code that takes `&String`.
#![allow(clippy::ptr_arg)]

use {
    crate::{
        constants::*,
        error::GameError,
        state::{ConfigParams, GameConfig},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
#[instruction(slug: String)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    // A slug longer than 32 bytes cannot be a seed, so the address derivation itself fails
    // before the handler runs; clients should check the length first.
    #[account(
        init,
        payer = authority,
        space = 8 + GameConfig::INIT_SPACE,
        seeds = [CONFIG_SEED, authority.key().as_ref(), slug.as_bytes()],
        bump
    )]
    pub config: Account<'info, GameConfig>,
    pub system_program: Program<'info, System>,
}

pub fn handle_init_config(ctx: Context<InitConfig>, slug: String, params: ConfigParams) -> Result<()> {
    require!(!slug.is_empty() && slug.len() <= usize::from(MAX_SLUG_LEN), GameError::BadSlug);
    params.validate()?;

    let config = &mut ctx.accounts.config;
    config.authority = ctx.accounts.authority.key();
    config.slug = slug;
    config.apply(&params);
    config.paused = false;
    config.bump = ctx.bumps.config;
    Ok(())
}

use {
    crate::{
        constants::*,
        state::{GameConfig, PlayerStats},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct RegisterPlayer<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,
    )]
    pub config: Account<'info, GameConfig>,
    // Plain `init`: registering twice fails because the account already exists, so stats can
    // never be reset. The program uses no `init_if_needed` anywhere.
    #[account(
        init,
        payer = player,
        space = 8 + PlayerStats::INIT_SPACE,
        seeds = [PLAYER_SEED, config.key().as_ref(), player.key().as_ref()],
        bump
    )]
    pub stats: Account<'info, PlayerStats>,
    pub system_program: Program<'info, System>,
}

pub fn handle_register_player(ctx: Context<RegisterPlayer>) -> Result<()> {
    let stats = &mut ctx.accounts.stats;
    stats.config = ctx.accounts.config.key();
    stats.player = ctx.accounts.player.key();
    stats.wins = 0;
    stats.losses = 0;
    stats.draws = 0;
    stats.bump = ctx.bumps.stats;
    Ok(())
}

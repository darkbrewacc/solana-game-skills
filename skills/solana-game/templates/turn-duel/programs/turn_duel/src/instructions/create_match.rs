use {
    crate::{
        constants::*,
        error::GameError,
        rules,
        state::{checked_commitment, GameConfig, Match, MatchStatus, PlayerStats},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
#[instruction(match_id: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub player_x: Signer<'info>,
    #[account(
        seeds = [CONFIG_SEED, config.authority.as_ref(), config.slug.as_bytes()],
        bump = config.bump,
        constraint = !config.paused @ GameError::Paused,
    )]
    pub config: Account<'info, GameConfig>,
    /// X must have registered in this game first.
    #[account(
        seeds = [PLAYER_SEED, config.key().as_ref(), player_x.key().as_ref()],
        bump = stats_x.bump,
    )]
    pub stats_x: Account<'info, PlayerStats>,
    #[account(
        init,
        payer = player_x,
        space = 8 + Match::INIT_SPACE,
        seeds = [MATCH_SEED, config.key().as_ref(), player_x.key().as_ref(), &match_id.to_le_bytes()],
        bump
    )]
    pub match_account: Account<'info, Match>,
    pub system_program: Program<'info, System>,
}

/// `commitment` is required when the config uses the coin flip, and must be left out otherwise.
pub fn handle_create_match(ctx: Context<CreateMatch>, match_id: u64, commitment: Option<[u8; 32]>) -> Result<()> {
    let config = &ctx.accounts.config;
    let commit_x = checked_commitment(config.coin_flip, commitment)?;
    let now = Clock::get()?.unix_timestamp;

    let m = &mut ctx.accounts.match_account;
    m.config = config.key();
    m.match_id = match_id;
    m.player_x = ctx.accounts.player_x.key();
    m.player_o = Pubkey::default();
    m.board = [rules::EMPTY; 64];
    m.board_w = config.board_w;
    m.board_h = config.board_h;
    m.win_len = config.win_len;
    m.turn_seconds = config.turn_seconds;
    m.reveal_seconds = config.reveal_seconds;
    m.status = MatchStatus::WaitingForOpponent;
    m.turn = NO_TURN;
    m.move_count = 0;
    m.deadline = 0;
    m.last_move = [NO_MOVE, NO_MOVE];
    m.commit_x = commit_x;
    m.commit_o = [0u8; 32];
    m.secret_x = None;
    m.secret_o = None;
    m.created_at = now;
    m.bump = ctx.bumps.match_account;
    Ok(())
}

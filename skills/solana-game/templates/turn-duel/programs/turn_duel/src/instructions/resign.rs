use {
    crate::{
        constants::*,
        error::GameError,
        rules,
        state::{Match, MatchStatus, PlayerStats},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct Resign<'info> {
    pub player: Signer<'info>,
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        constraint = matches!(match_account.status, MatchStatus::Active | MatchStatus::Revealing) @ GameError::MatchNotActive,
    )]
    pub match_account: Account<'info, Match>,
    #[account(
        mut,
        seeds = [PLAYER_SEED, match_account.config.as_ref(), match_account.player_x.as_ref()],
        bump = stats_x.bump,
    )]
    pub stats_x: Account<'info, PlayerStats>,
    #[account(
        mut,
        seeds = [PLAYER_SEED, match_account.config.as_ref(), match_account.player_o.as_ref()],
        bump = stats_o.bump,
    )]
    pub stats_o: Account<'info, PlayerStats>,
}

/// Either player gives up; the other player wins.
pub fn handle_resign(ctx: Context<Resign>) -> Result<()> {
    let player = ctx.accounts.player.key();
    let Resign { match_account, stats_x, stats_o, .. } = ctx.accounts;
    let m = &mut **match_account;

    let piece = m.piece_of(&player).ok_or(GameError::NotAPlayer)?;
    let result = if piece == rules::X { MatchStatus::OWon } else { MatchStatus::XWon };
    m.finish(result, stats_x, stats_o);
    Ok(())
}

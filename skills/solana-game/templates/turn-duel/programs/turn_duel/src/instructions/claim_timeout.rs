use {
    crate::{
        constants::*,
        error::GameError,
        rules,
        state::{Match, MatchStatus, PlayerStats},
    },
    anchor_lang::prelude::*,
};

/// Anyone may send this (no signer is needed beyond the fee payer).
#[derive(Accounts)]
pub struct ClaimTimeout<'info> {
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

/// After the deadline: in `Active` the player who was not on the clock wins. In `Revealing`
/// the only player who revealed wins; if nobody revealed, the match is cancelled.
pub fn handle_claim_timeout(ctx: Context<ClaimTimeout>) -> Result<()> {
    let ClaimTimeout { match_account, stats_x, stats_o } = ctx.accounts;
    let m = &mut **match_account;

    let now = Clock::get()?.unix_timestamp;
    require!(now > m.deadline, GameError::DeadlineNotReached);

    let result = match m.status {
        MatchStatus::Active if m.turn == rules::X => MatchStatus::OWon,
        MatchStatus::Active => MatchStatus::XWon,
        MatchStatus::Revealing => match (m.secret_x.is_some(), m.secret_o.is_some()) {
            (true, false) => MatchStatus::XWon,
            (false, true) => MatchStatus::OWon,
            // Nobody revealed. (Both revealed would already be Active.)
            _ => MatchStatus::Cancelled,
        },
        _ => return err!(GameError::MatchNotActive),
    };
    m.finish(result, stats_x, stats_o);
    Ok(())
}

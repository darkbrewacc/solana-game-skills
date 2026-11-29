use {
    crate::{
        constants::*,
        error::GameError,
        rules,
        state::{checked_commitment, deadline_after, Match, MatchStatus, PlayerStats},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    pub player_o: Signer<'info>,
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        constraint = match_account.status == MatchStatus::WaitingForOpponent @ GameError::NotWaiting,
        constraint = match_account.player_x != player_o.key() @ GameError::OwnMatch,
    )]
    pub match_account: Account<'info, Match>,
    /// O must have registered in the same game.
    #[account(
        seeds = [PLAYER_SEED, match_account.config.as_ref(), player_o.key().as_ref()],
        bump = stats_o.bump,
    )]
    pub stats_o: Account<'info, PlayerStats>,
}

/// Coin-flip matches (X sent a commitment) need O's commitment too and go to `Revealing`;
/// other matches start at once with X to move.
pub fn handle_join_match(ctx: Context<JoinMatch>, commitment: Option<[u8; 32]>) -> Result<()> {
    let player_o = ctx.accounts.player_o.key();
    let m = &mut ctx.accounts.match_account;
    let coin_flip = m.uses_coin_flip();
    let commit_o = checked_commitment(coin_flip, commitment)?;
    let now = Clock::get()?.unix_timestamp;

    m.player_o = player_o;
    if coin_flip {
        m.commit_o = commit_o;
        m.status = MatchStatus::Revealing;
        m.deadline = deadline_after(now, m.reveal_seconds);
    } else {
        m.status = MatchStatus::Active;
        m.turn = rules::X;
        m.deadline = deadline_after(now, m.turn_seconds);
    }
    Ok(())
}

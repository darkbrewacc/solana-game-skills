use {
    crate::{
        commitment::commitment,
        constants::*,
        error::GameError,
        rules,
        state::{deadline_after, Match, MatchStatus},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct Reveal<'info> {
    pub player: Signer<'info>,
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        constraint = match_account.status == MatchStatus::Revealing @ GameError::NotRevealing,
    )]
    pub match_account: Account<'info, Match>,
}

/// Each player reveals once, before the reveal deadline. When both secrets are in, they pick
/// who moves first and the match starts.
pub fn handle_reveal(ctx: Context<Reveal>, secret: [u8; 32]) -> Result<()> {
    let player = ctx.accounts.player.key();
    let match_address = ctx.accounts.match_account.key();
    let m = &mut ctx.accounts.match_account;

    let piece = m.piece_of(&player).ok_or(GameError::NotAPlayer)?;
    let (already, expected) = if piece == rules::X {
        (m.secret_x.is_some(), m.commit_x)
    } else {
        (m.secret_o.is_some(), m.commit_o)
    };
    require!(!already, GameError::AlreadyRevealed);
    let now = Clock::get()?.unix_timestamp;
    // After the deadline only claim_timeout can settle the match, so the result can't race.
    require!(now <= m.deadline, GameError::RevealExpired);
    require!(
        commitment(&secret, &match_address.to_bytes(), &player.to_bytes()) == expected,
        GameError::BadReveal
    );

    if piece == rules::X {
        m.secret_x = Some(secret);
    } else {
        m.secret_o = Some(secret);
    }
    if let (Some(secret_x), Some(secret_o)) = (m.secret_x, m.secret_o) {
        m.turn = rules::first_mover(&secret_x, &secret_o);
        m.status = MatchStatus::Active;
        m.deadline = deadline_after(now, m.turn_seconds);
    }
    Ok(())
}

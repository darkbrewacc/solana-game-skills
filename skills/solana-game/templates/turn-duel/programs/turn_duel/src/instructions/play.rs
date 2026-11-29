use {
    crate::{
        constants::*,
        error::GameError,
        rules::{self, Outcome},
        state::{deadline_after, Match, MatchStatus, PlayerStats},
    },
    anchor_lang::prelude::*,
};

#[derive(Accounts)]
pub struct Play<'info> {
    pub player: Signer<'info>,
    #[account(
        mut,
        seeds = [MATCH_SEED, match_account.config.as_ref(), match_account.player_x.as_ref(), &match_account.match_id.to_le_bytes()],
        bump = match_account.bump,
        constraint = match_account.status == MatchStatus::Active @ GameError::MatchNotActive,
    )]
    pub match_account: Account<'info, Match>,
    /// Both players' stats are passed and checked by seeds on every move.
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

pub fn handle_play(ctx: Context<Play>, x: u8, y: u8) -> Result<()> {
    let player = ctx.accounts.player.key();
    let Play { match_account, stats_x, stats_o, .. } = ctx.accounts;
    let m = &mut **match_account;

    let piece = m.piece_of(&player).ok_or(GameError::NotAPlayer)?;
    require!(piece == m.turn, GameError::NotYourTurn);
    let now = Clock::get()?.unix_timestamp;
    require!(now <= m.deadline, GameError::TurnExpired);

    let outcome = rules::place(&mut m.board, m.board_w, m.board_h, m.win_len, piece, x, y).map_err(GameError::from)?;
    m.move_count = m.move_count.saturating_add(1);
    m.last_move = [x, y];

    match outcome {
        Outcome::Continue => {
            m.turn = rules::other(piece);
            m.deadline = deadline_after(now, m.turn_seconds);
        }
        Outcome::Win => {
            let result = if piece == rules::X { MatchStatus::XWon } else { MatchStatus::OWon };
            m.finish(result, stats_x, stats_o);
        }
        Outcome::Draw => m.finish(MatchStatus::Draw, stats_x, stats_o),
    }
    Ok(())
}

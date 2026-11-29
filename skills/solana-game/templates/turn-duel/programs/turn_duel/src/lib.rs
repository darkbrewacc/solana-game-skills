//! turn-duel: two players take turns placing pieces on a grid; the first to line up `win_len`
//! in a row wins and a full board is a draw. Everything is on-chain. No SOL moves except fees
//! and refundable rent, and the only program it calls is the System program (to create
//! accounts).
//!
//! The rules live in `rules.rs` as plain functions; this crate wires them to accounts.

pub mod commitment;
pub mod constants;
pub mod error;
pub mod instructions;
pub mod rules;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

// The fixed template address. No private key exists for it; see Anchor.toml.
declare_id!("9SoYmbzpSht2Rv4AM93kQD2KjvuYHL1wNHPKkUy2wNdt");

#[program]
pub mod turn_duel {
    use super::*;

    /// Creates a game's settings account. The signer becomes its authority.
    pub fn init_config(ctx: Context<InitConfig>, slug: String, params: ConfigParams) -> Result<()> {
        crate::instructions::init_config::handle_init_config(ctx, slug, params)
    }

    /// Changes the settings for new matches (authority only).
    pub fn update_config(ctx: Context<UpdateConfig>, params: ConfigParams) -> Result<()> {
        crate::instructions::update_config::handle_update_config(ctx, params)
    }

    /// Pauses or resumes new matches (authority only).
    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        crate::instructions::set_paused::handle_set_paused(ctx, paused)
    }

    /// Creates the signer's stats account for this game. Needed before creating or joining.
    pub fn register_player(ctx: Context<RegisterPlayer>) -> Result<()> {
        crate::instructions::register_player::handle_register_player(ctx)
    }

    /// Player X opens a match and waits for an opponent.
    pub fn create_match(ctx: Context<CreateMatch>, match_id: u64, commitment: Option<[u8; 32]>) -> Result<()> {
        crate::instructions::create_match::handle_create_match(ctx, match_id, commitment)
    }

    /// The creator cancels a match nobody has joined; the rent comes back.
    pub fn cancel_match(ctx: Context<CancelMatch>) -> Result<()> {
        crate::instructions::cancel_match::handle_cancel_match(ctx)
    }

    /// Player O joins an open match.
    pub fn join_match(ctx: Context<JoinMatch>, commitment: Option<[u8; 32]>) -> Result<()> {
        crate::instructions::join_match::handle_join_match(ctx, commitment)
    }

    /// Coin flip: a player reveals the secret behind their commitment.
    pub fn reveal(ctx: Context<Reveal>, secret: [u8; 32]) -> Result<()> {
        crate::instructions::reveal::handle_reveal(ctx, secret)
    }

    /// The player whose turn it is places a piece on (x, y).
    pub fn play(ctx: Context<Play>, x: u8, y: u8) -> Result<()> {
        crate::instructions::play::handle_play(ctx, x, y)
    }

    /// After a deadline passes, anyone can settle the match.
    pub fn claim_timeout(ctx: Context<ClaimTimeout>) -> Result<()> {
        crate::instructions::claim_timeout::handle_claim_timeout(ctx)
    }

    /// A player gives up; the other player wins.
    pub fn resign(ctx: Context<Resign>) -> Result<()> {
        crate::instructions::resign::handle_resign(ctx)
    }

    /// Anyone closes a finished match; the rent goes back to the creator.
    pub fn close_match(ctx: Context<CloseMatch>) -> Result<()> {
        crate::instructions::close_match::handle_close_match(ctx)
    }
}

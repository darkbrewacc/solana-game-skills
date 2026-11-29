//! Attack tests. Each one tries something a cheating player, a buggy client or a stranger might
//! do, and checks the program refuses it with the exact error and changes nothing.
//!
//! tests/security/MANIFEST.json lists these test names and the baseline count. You may add
//! tests here; never delete, skip or loosen one to get a green result. Fix the program instead.

mod common;

use {
    anchor_lang::error::ErrorCode,
    common::*,
    solana_signer::Signer,
    turn_duel::{
        error::GameError,
        rules::{EMPTY, X},
        state::{ConfigParams, MatchStatus},
    },
};

// ------------------------------------------------------------------ signers and turns

#[test]
fn play_without_the_players_signature_is_rejected() {
    let mut w = World::new();
    let (x, o, attacker) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    let (sx, so) = (w.stats_x(&m), w.stats_o(&m));
    // The attacker names X as the player but cannot produce X's signature.
    let forged = ix::unsigned(ix::play(&x.pubkey(), &m, &sx, &so, 0, 0), &x.pubkey());
    expect_anchor_error(w.send(&[forged], &attacker, &[]), ErrorCode::AccountNotSigner);
    assert_eq!(w.match_state(&m).move_count, 0);
}

#[test]
fn admin_changes_without_the_authority_signature_are_rejected() {
    let mut w = World::new();
    let attacker = w.stranger();
    let (authority, config) = (w.authority.pubkey(), w.config);
    let pause = ix::unsigned(ix::set_paused(&authority, &config, true), &authority);
    expect_anchor_error(w.send(&[pause], &attacker, &[]), ErrorCode::AccountNotSigner);
    let tiny = ConfigParams { board_w: 5, board_h: 5, win_len: 3, ..default_params() };
    let update = ix::unsigned(ix::update_config(&authority, &config, tiny), &authority);
    expect_anchor_error(w.send(&[update], &attacker, &[]), ErrorCode::AccountNotSigner);
    let stored = w.game_config();
    assert!(!stored.paused);
    assert_eq!(stored.board_w, 6);
}

#[test]
fn playing_out_of_turn_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    expect_game_error(w.play(&m, &o, 0, 0), GameError::NotYourTurn);
    ok(w.play(&m, &x, 0, 0), "x moves");
    expect_game_error(w.play(&m, &x, 1, 1), GameError::NotYourTurn);
    let state = w.match_state(&m);
    assert_eq!(state.move_count, 1);
    assert_eq!(state.board[7], EMPTY);
}

#[test]
fn a_third_party_cannot_play() {
    let mut w = World::new();
    let (x, o, outsider) = (w.player(), w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    expect_game_error(w.play(&m, &outsider, 0, 0), GameError::NotAPlayer);
    assert_eq!(w.match_state(&m).move_count, 0);
}

#[test]
fn playing_after_the_deadline_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    let deadline = w.match_state(&m).deadline;
    w.set_time(deadline);
    ok(w.play(&m, &x, 0, 0), "a move exactly at the deadline still counts");
    let deadline = w.match_state(&m).deadline;
    w.set_time(deadline + 1);
    expect_game_error(w.play(&m, &o, 1, 1), GameError::TurnExpired);
    let state = w.match_state(&m);
    assert_eq!(state.move_count, 1);
    assert_eq!(state.board[7], EMPTY);
}

#[test]
fn claiming_a_timeout_early_is_rejected() {
    let mut w = World::new();
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    expect_game_error(w.claim_timeout(&m, &anyone), GameError::DeadlineNotReached);
    let deadline = w.match_state(&m).deadline;
    w.set_time(deadline);
    expect_game_error(w.claim_timeout(&m, &o), GameError::DeadlineNotReached);
    assert_eq!(w.match_state(&m).status, MatchStatus::Active);
}

// ------------------------------------------------------------------ joining

#[test]
fn joining_twice_is_rejected() {
    let mut w = World::new();
    let (x, o, late) = (w.player(), w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    let config = w.config;
    expect_game_error(w.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], &o, &[]), GameError::NotWaiting);
    expect_game_error(w.send(&[ix::join_match(&late.pubkey(), &config, &m, None)], &late, &[]), GameError::NotWaiting);
    assert_eq!(w.match_state(&m).player_o, o.pubkey());
}

#[test]
fn joining_your_own_match_is_rejected() {
    let mut w = World::new();
    let x = w.player();
    let m = w.create_match(&x, 1);
    let config = w.config;
    expect_game_error(w.send(&[ix::join_match(&x.pubkey(), &config, &m, None)], &x, &[]), GameError::OwnMatch);
    assert_eq!(w.match_state(&m).status, MatchStatus::WaitingForOpponent);
}

// ------------------------------------------------------------------ coin flip

#[test]
fn reveal_with_the_wrong_secret_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let m = w.start_coin_flip(&x, &o, 1, secret(0, 1), secret(0, 2));
    expect_game_error(w.reveal(&m, &x, secret(0, 9)), GameError::BadReveal);
    expect_game_error(w.reveal(&m, &o, secret(1, 2)), GameError::BadReveal);
    let state = w.match_state(&m);
    assert_eq!((state.secret_x, state.secret_o), (None, None));
}

#[test]
fn reusing_a_reveal_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let sx = secret(0, 1);
    let m = w.start_coin_flip(&x, &o, 1, sx, secret(0, 2));
    ok(w.reveal(&m, &x, sx), "first reveal");
    expect_game_error(w.reveal(&m, &x, sx), GameError::AlreadyRevealed);
    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::Revealing);
    assert_eq!(state.secret_x, Some(sx));
}

#[test]
fn copying_the_opponents_commitment_and_reveal_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let config = w.config;
    let sx = secret(0, 1);
    let m = match_pda(&config, &x.pubkey(), 1);
    let commit_x = commitment_for(&sx, &m, &x.pubkey());
    ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some(commit_x))], &x, &[]), "create");
    // O copies X's commitment, waits for X's reveal, and tries to reveal the same secret.
    ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, Some(commit_x))], &o, &[]), "join with a copy");
    ok(w.reveal(&m, &x, sx), "x reveals");
    expect_game_error(w.reveal(&m, &o, sx), GameError::BadReveal);
    w.advance(121);
    ok(w.claim_timeout(&m, &x), "claim");
    assert_eq!(w.match_state(&m).status, MatchStatus::XWon);
}

#[test]
fn replaying_another_matchs_reveal_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let config = w.config;
    let s = secret(0, 5);
    let first = match_pda(&config, &x.pubkey(), 1);
    let second = match_pda(&config, &x.pubkey(), 2);
    let commit_first = commitment_for(&s, &first, &x.pubkey());
    for (id, m) in [(1u64, first), (2u64, second)] {
        // The second match reuses the first match's commitment bytes.
        ok(w.send(&[ix::create_match(&x.pubkey(), &config, id, Some(commit_first))], &x, &[]), "create");
        let co = commitment_for(&secret(1, 6), &m, &o.pubkey());
        ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, Some(co))], &o, &[]), "join");
    }
    ok(w.reveal(&first, &x, s), "valid in the match it was made for");
    expect_game_error(w.reveal(&second, &x, s), GameError::BadReveal);
    assert_eq!(w.match_state(&second).secret_x, None);
}

#[test]
fn revealing_before_both_players_commit_is_rejected() {
    // If X could reveal before O commits, O could pick a secret that wins the coin flip.
    let mut w = World::with_params(coin_flip_params());
    let x = w.player();
    let config = w.config;
    let sx = secret(0, 1);
    let m = match_pda(&config, &x.pubkey(), 1);
    let commit_x = commitment_for(&sx, &m, &x.pubkey());
    ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some(commit_x))], &x, &[]), "create");
    expect_game_error(w.reveal(&m, &x, sx), GameError::NotRevealing);
    assert_eq!(w.match_state(&m).secret_x, None);
}

#[test]
fn revealing_after_the_deadline_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let sx = secret(0, 1);
    let m = w.start_coin_flip(&x, &o, 1, sx, secret(0, 2));
    let deadline = w.match_state(&m).deadline;
    w.set_time(deadline + 1);
    expect_game_error(w.reveal(&m, &x, sx), GameError::RevealExpired);
    assert_eq!(w.match_state(&m).secret_x, None);
}

#[test]
fn coin_flip_commitments_are_required_exactly_when_the_game_uses_them() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let config = w.config;
    expect_game_error(w.send(&[ix::create_match(&x.pubkey(), &config, 1, None)], &x, &[]), GameError::CommitmentRequired);
    expect_game_error(
        w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some([0u8; 32]))], &x, &[]),
        GameError::CommitmentRequired,
    );
    let m = match_pda(&config, &x.pubkey(), 1);
    let commit_x = commitment_for(&secret(0, 1), &m, &x.pubkey());
    ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some(commit_x))], &x, &[]), "create");
    expect_game_error(w.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], &o, &[]), GameError::CommitmentRequired);
    expect_game_error(
        w.send(&[ix::join_match(&o.pubkey(), &config, &m, Some([0u8; 32]))], &o, &[]),
        GameError::CommitmentRequired,
    );

    let plain = w.add_config("plain", default_params());
    for p in [&x, &o] {
        ok(w.send(&[ix::register_player(&p.pubkey(), &plain)], p, &[]), "register");
    }
    expect_game_error(
        w.send(&[ix::create_match(&x.pubkey(), &plain, 1, Some([7u8; 32]))], &x, &[]),
        GameError::CommitmentNotAllowed,
    );
    ok(w.send(&[ix::create_match(&x.pubkey(), &plain, 1, None)], &x, &[]), "create without");
    let pm = match_pda(&plain, &x.pubkey(), 1);
    expect_game_error(
        w.send(&[ix::join_match(&o.pubkey(), &plain, &pm, Some([7u8; 32]))], &o, &[]),
        GameError::CommitmentNotAllowed,
    );
}

// ------------------------------------------------------------------ closing

#[test]
fn closing_an_active_match_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let config = w.config;
    let waiting = match_pda(&config, &x.pubkey(), 1);
    let commit = commitment_for(&secret(0, 1), &waiting, &x.pubkey());
    ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some(commit))], &x, &[]), "create");
    expect_game_error(w.close_match(&waiting, &anyone), GameError::MatchNotOver);

    let (sx, so) = (secret(0, 3), secret(0, 4));
    let revealing = w.start_coin_flip(&x, &o, 2, sx, so);
    expect_game_error(w.close_match(&revealing, &anyone), GameError::MatchNotOver);

    ok(w.reveal(&revealing, &x, sx), "reveal");
    ok(w.reveal(&revealing, &o, so), "reveal");
    assert_eq!(w.match_state(&revealing).status, MatchStatus::Active);
    expect_game_error(w.close_match(&revealing, &x), GameError::MatchNotOver);
    assert!(!is_gone(&w.svm, &revealing));
}

#[test]
fn closing_twice_is_rejected() {
    let mut w = World::new();
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    ok(w.resign(&m, &x), "resign");
    ok(w.close_match(&m, &anyone), "first close");
    let before = w.balance(&x.pubkey());
    expect_anchor_error(w.send(&[ix::close_match(&m, &x.pubkey())], &anyone, &[]), ErrorCode::AccountNotInitialized);
    assert_eq!(w.balance(&x.pubkey()), before);
}

#[test]
fn a_closed_match_cannot_be_revived() {
    let mut w = World::new();
    let (x, o, attacker) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    ok(w.play(&m, &x, 0, 0), "move");
    ok(w.resign(&m, &o), "resign");
    let (sx, so) = (w.stats_x(&m), w.stats_o(&m));

    // Close it and send lamports back to the address in the same transaction.
    let revive = [ix::close_match(&m, &x.pubkey()), ix::transfer(&attacker.pubkey(), &m, w.match_rent())];
    ok(w.send(&revive, &attacker, &[]), "close and refund");
    let account = w.svm.get_account(&m).expect("the refunded address exists");
    assert_eq!(account.owner, anchor_lang::solana_program::system_program::ID, "it is no longer a program account");
    assert!(account.data.is_empty(), "its data is gone");

    expect_anchor_error(
        w.send(&[ix::play(&x.pubkey(), &m, &sx, &so, 1, 1)], &x, &[]),
        ErrorCode::AccountOwnedByWrongProgram,
    );
    expect_anchor_error(w.send(&[ix::close_match(&m, &x.pubkey())], &attacker, &[]), ErrorCode::AccountOwnedByWrongProgram);
    // Only X can create a match at that address again, and it starts from scratch.
    let again = w.create_match(&x, 1);
    let fresh = w.match_state(&again);
    assert_eq!(fresh.status, MatchStatus::WaitingForOpponent);
    assert_eq!(fresh.move_count, 0);
    assert!(fresh.board.iter().all(|&c| c == EMPTY));
}

#[test]
fn a_match_cannot_be_closed_into_someone_elses_wallet() {
    let mut w = World::new();
    let (x, o, attacker) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    ok(w.resign(&m, &o), "resign");
    expect_anchor_error(w.send(&[ix::close_match(&m, &attacker.pubkey())], &attacker, &[]), ErrorCode::ConstraintHasOne);
    assert!(!is_gone(&w.svm, &m));
}

// ------------------------------------------------------------------ config authority and ranges

#[test]
fn update_config_by_a_non_authority_is_rejected() {
    let mut w = World::new();
    let attacker = w.stranger();
    let config = w.config;
    let tiny = ConfigParams { board_w: 5, board_h: 5, win_len: 3, turn_seconds: 15, reveal_seconds: 15, coin_flip: true };
    expect_game_error(
        w.send(&[ix::update_config(&attacker.pubkey(), &config, tiny)], &attacker, &[]),
        GameError::NotAuthority,
    );
    assert_eq!(w.game_config().board_w, 6);
}

#[test]
fn set_paused_by_a_non_authority_is_rejected() {
    let mut w = World::new();
    let attacker = w.player();
    let config = w.config;
    expect_game_error(w.send(&[ix::set_paused(&attacker.pubkey(), &config, true)], &attacker, &[]), GameError::NotAuthority);
    assert!(!w.game_config().paused);
}

#[test]
fn settings_out_of_range_are_rejected() {
    let mut w = World::new();
    let (authority, config) = (w.authority.insecure_clone(), w.config);
    let base = default_params();
    let bad_board = [
        ConfigParams { board_w: 4, ..base },
        ConfigParams { board_w: 9, ..base },
        ConfigParams { board_h: 4, ..base },
        ConfigParams { board_h: 9, ..base },
        ConfigParams { win_len: 2, ..base },
        ConfigParams { win_len: 7, ..base },
        ConfigParams { board_w: 5, board_h: 5, win_len: 6, ..base },
        ConfigParams { board_w: 0, board_h: 0, ..base },
    ];
    let bad_timer = [
        ConfigParams { turn_seconds: 14, ..base },
        ConfigParams { turn_seconds: 3_601, ..base },
        ConfigParams { turn_seconds: 0, ..base },
        ConfigParams { reveal_seconds: 14, ..base },
        ConfigParams { reveal_seconds: 3_601, ..base },
        ConfigParams { reveal_seconds: u32::MAX, ..base },
    ];
    for (i, params) in bad_board.iter().chain(bad_timer.iter()).enumerate() {
        let expected = if i < bad_board.len() { GameError::BadSettings } else { GameError::BadTimer };
        let slug = format!("bad-{i}");
        expect_game_error(w.send(&[ix::init_config(&authority.pubkey(), &slug, *params)], &authority, &[]), expected);
        assert!(is_gone(&w.svm, &config_pda(&authority.pubkey(), &slug)));
        expect_game_error(w.send(&[ix::update_config(&authority.pubkey(), &config, *params)], &authority, &[]), expected);
    }
    let stored = w.game_config();
    assert_eq!((stored.board_w, stored.board_h, stored.win_len, stored.turn_seconds), (6, 6, 4, 120));
}

// ------------------------------------------------------------------ player stats accounts

#[test]
fn the_same_player_stats_for_both_players_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    let sx = w.stats_x(&m);
    expect_anchor_error(
        w.send(&[ix::play(&x.pubkey(), &m, &sx, &sx, 0, 0)], &x, &[]),
        ErrorCode::ConstraintDuplicateMutableAccount,
    );
    expect_anchor_error(w.send(&[ix::resign(&o.pubkey(), &m, &sx, &sx)], &o, &[]), ErrorCode::ConstraintDuplicateMutableAccount);
    w.advance(121);
    expect_anchor_error(w.send(&[ix::claim_timeout(&m, &sx, &sx)], &o, &[]), ErrorCode::ConstraintDuplicateMutableAccount);
    assert_eq!(w.match_state(&m).status, MatchStatus::Active);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 0);
}

#[test]
fn someone_elses_player_stats_are_rejected() {
    let mut w = World::new();
    let (x, o, other) = (w.player(), w.player(), w.player());
    let config = w.config;
    let m = w.start_match(&x, &o, 1);
    let (sx, so, s_other) = (w.stats_x(&m), w.stats_o(&m), stats_pda(&config, &other.pubkey()));
    // A finishing move with a stranger's stats in O's place, and with the two swapped.
    w.play_all(&m, &[(&x, 0, 0), (&o, 0, 1), (&x, 1, 0), (&o, 1, 1), (&x, 2, 0), (&o, 2, 1)]);
    expect_anchor_error(w.send(&[ix::play(&x.pubkey(), &m, &sx, &s_other, 3, 0)], &x, &[]), ErrorCode::ConstraintSeeds);
    expect_anchor_error(w.send(&[ix::play(&x.pubkey(), &m, &so, &sx, 3, 0)], &x, &[]), ErrorCode::ConstraintSeeds);
    assert_eq!(w.stats_of(&other.pubkey()).losses, 0);

    // Joining with someone else's stats.
    let waiting = w.create_match(&x, 2);
    expect_anchor_error(
        w.send(&[ix::join_match_with_stats(&other.pubkey(), &waiting, &sx, None)], &other, &[]),
        ErrorCode::ConstraintSeeds,
    );
    assert_eq!(w.match_state(&waiting).status, MatchStatus::WaitingForOpponent);
}

#[test]
fn stats_from_another_game_are_rejected() {
    let mut w = World::new();
    let x = w.player();
    let elsewhere = w.add_config("other-game", default_params());
    let newcomer = w.stranger();
    ok(w.send(&[ix::register_player(&newcomer.pubkey(), &elsewhere)], &newcomer, &[]), "register elsewhere");
    let m = w.create_match(&x, 1);
    let foreign = stats_pda(&elsewhere, &newcomer.pubkey());
    expect_anchor_error(
        w.send(&[ix::join_match_with_stats(&newcomer.pubkey(), &m, &foreign, None)], &newcomer, &[]),
        ErrorCode::ConstraintSeeds,
    );
    // Without stats in this game, the address the program expects holds nothing.
    let config = w.config;
    expect_anchor_error(
        w.send(&[ix::join_match(&newcomer.pubkey(), &config, &m, None)], &newcomer, &[]),
        ErrorCode::AccountNotInitialized,
    );
}

#[test]
fn registering_twice_cannot_reset_stats() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    ok(w.resign(&m, &o), "o resigns");
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
    let config = w.config;
    expect_account_already_exists(w.send(&[ix::register_player(&x.pubkey(), &config)], &x, &[]));
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
}

// ------------------------------------------------------------------ re-creating accounts

#[test]
fn init_config_twice_cannot_reset_a_game() {
    let mut w = World::new();
    let (authority, config) = (w.authority.insecure_clone(), w.config);
    ok(w.send(&[ix::set_paused(&authority.pubkey(), &config, true)], &authority, &[]), "pause");
    expect_account_already_exists(w.send(&[ix::init_config(&authority.pubkey(), "duel", default_params())], &authority, &[]));
    assert!(w.game_config().paused);
}

#[test]
fn creating_a_match_twice_with_the_same_id_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    ok(w.play(&m, &x, 2, 2), "move");
    let config = w.config;
    expect_account_already_exists(w.send(&[ix::create_match(&x.pubkey(), &config, 1, None)], &x, &[]));
    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::Active);
    assert_eq!(state.board[2 * 6 + 2], X);
}

// ------------------------------------------------------------------ cancelling

#[test]
fn cancel_by_a_non_creator_is_rejected() {
    let mut w = World::new();
    let (x, stranger) = (w.player(), w.player());
    let m = w.create_match(&x, 1);
    expect_game_error(w.send(&[ix::cancel_match(&stranger.pubkey(), &m)], &stranger, &[]), GameError::NotCreator);
    assert!(!is_gone(&w.svm, &m));
}

#[test]
fn cancel_after_join_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    expect_game_error(w.send(&[ix::cancel_match(&x.pubkey(), &m)], &x, &[]), GameError::NotWaiting);
    expect_game_error(w.send(&[ix::cancel_match(&o.pubkey(), &m)], &o, &[]), GameError::NotCreator);
    assert_eq!(w.match_state(&m).status, MatchStatus::Active);
}

// ------------------------------------------------------------------ match state machine

#[test]
fn a_finished_match_cannot_be_played_resigned_claimed_or_revealed() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    ok(w.resign(&m, &x), "x resigns");
    expect_game_error(w.play(&m, &o, 0, 0), GameError::MatchNotActive);
    expect_game_error(w.resign(&m, &o), GameError::MatchNotActive);
    w.advance(10_000);
    expect_game_error(w.claim_timeout(&m, &x), GameError::MatchNotActive);
    expect_game_error(w.reveal(&m, &x, secret(0, 0)), GameError::NotRevealing);
    assert_eq!(w.match_state(&m).status, MatchStatus::OWon);
    assert_eq!(w.stats_of(&o.pubkey()).wins, 1);
}

#[test]
fn playing_before_the_match_starts_is_rejected() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let m = w.start_coin_flip(&x, &o, 1, secret(0, 1), secret(0, 2));
    expect_game_error(w.play(&m, &x, 0, 0), GameError::MatchNotActive);
    expect_game_error(w.play(&m, &o, 0, 0), GameError::MatchNotActive);
    assert_eq!(w.match_state(&m).move_count, 0);
}

#[test]
fn a_waiting_match_cannot_be_won_by_timeout_or_resignation() {
    let mut w = World::new();
    let (x, anyone) = (w.player(), w.stranger());
    let m = w.create_match(&x, 1);
    w.advance(10_000);
    // Nobody has joined, so O's stats address (from the empty player_o) holds nothing.
    expect_anchor_error(w.claim_timeout(&m, &anyone), ErrorCode::AccountNotInitialized);
    expect_anchor_error(w.resign(&m, &x), ErrorCode::AccountNotInitialized);
    assert_eq!(w.match_state(&m).status, MatchStatus::WaitingForOpponent);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 0);
}

#[test]
fn a_third_party_cannot_reveal_or_resign() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o, outsider) = (w.player(), w.player(), w.player());
    let m = w.start_coin_flip(&x, &o, 1, secret(0, 1), secret(0, 2));
    expect_game_error(w.reveal(&m, &outsider, secret(0, 1)), GameError::NotAPlayer);
    expect_game_error(w.resign(&m, &outsider), GameError::NotAPlayer);
    assert_eq!(w.match_state(&m).status, MatchStatus::Revealing);
}

#[test]
fn an_account_of_the_wrong_type_is_rejected() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    let (sx, so, config) = (w.stats_x(&m), w.stats_o(&m), w.config);
    // The game config passed where the match should be.
    expect_anchor_error(
        w.send(&[ix::play(&x.pubkey(), &config, &sx, &so, 0, 0)], &x, &[]),
        ErrorCode::AccountDiscriminatorMismatch,
    );
    // A match passed where X's stats should be.
    expect_anchor_error(
        w.send(&[ix::play(&x.pubkey(), &m, &m, &so, 0, 0)], &x, &[]),
        ErrorCode::AccountDiscriminatorMismatch,
    );
    assert_eq!(w.match_state(&m).move_count, 0);
}

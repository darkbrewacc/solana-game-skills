//! Whole-match flows on LiteSVM: wins, draws, timeouts, resigning, the coin-flip start,
//! cancelling, closing, config validation and pausing.

mod common;

use {
    common::*,
    serde_json::Value,
    solana_signer::Signer,
    turn_duel::{
        constants::{
            MATCH_CONFIG_OFFSET, MATCH_PLAYER_O_OFFSET, MATCH_PLAYER_X_OFFSET, MATCH_STATUS_OFFSET, NO_MOVE, NO_TURN,
        },
        error::GameError,
        rules::{EMPTY, O, X},
        state::{ConfigParams, MatchStatus},
    },
};

#[test]
fn x_wins_and_both_stats_update() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    w.play_all(&m, &[(&x, 0, 0), (&o, 0, 1), (&x, 1, 0), (&o, 1, 1), (&x, 2, 0), (&o, 2, 1), (&x, 3, 0)]);

    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::XWon);
    assert_eq!(state.move_count, 7);
    assert_eq!(state.last_move, [3, 0]);
    assert_eq!(state.board[0..4], [X, X, X, X]);
    assert_eq!(state.board[6..9], [O, O, O]);
    let (sx, so) = (w.stats_of(&x.pubkey()), w.stats_of(&o.pubkey()));
    assert_eq!((sx.wins, sx.losses, sx.draws), (1, 0, 0));
    assert_eq!((so.wins, so.losses, so.draws), (0, 1, 0));
}

#[test]
fn o_wins_and_both_stats_update() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    w.play_all(&m, &[(&x, 0, 0), (&o, 5, 0), (&x, 1, 2), (&o, 5, 1), (&x, 0, 4), (&o, 5, 2), (&x, 2, 5), (&o, 5, 3)]);

    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::OWon);
    let (sx, so) = (w.stats_of(&x.pubkey()), w.stats_of(&o.pubkey()));
    assert_eq!((sx.wins, sx.losses, sx.draws), (0, 1, 0));
    assert_eq!((so.wins, so.losses, so.draws), (1, 0, 0));
}

/// The 6 x 6 draw from the shared vectors, played on-chain.
#[test]
fn a_full_board_is_a_draw() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    let scenario = vector("6x6, win 4: a full board is a draw, and later moves are refused");
    let moves: Vec<(u8, u8)> = scenario["moves"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|mv| mv["ok"] == true)
        .map(|mv| (mv["x"].as_u64().unwrap() as u8, mv["y"].as_u64().unwrap() as u8))
        .collect();
    assert_eq!(moves.len(), 36);
    for (i, (cx, cy)) in moves.iter().enumerate() {
        let who = if i % 2 == 0 { &x } else { &o };
        ok(w.play(&m, who, *cx, *cy), "draw move");
    }
    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::Draw);
    assert!(state.board[..36].iter().all(|&c| c != EMPTY));
    assert_eq!(w.stats_of(&x.pubkey()).draws, 1);
    assert_eq!(w.stats_of(&o.pubkey()).draws, 1);
    expect_game_error(w.play(&m, &x, 0, 0), GameError::MatchNotActive);
}

fn vectors() -> Value {
    serde_json::from_str(include_str!("../../../tests/vectors/rules.json")).expect("rules.json")
}

fn vector(name: &str) -> Value {
    vectors()["scenarios"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["name"] == name)
        .unwrap_or_else(|| panic!("no rules vector named {name:?}"))
        .clone()
}

/// Every scenario in tests/vectors/rules.json, played move by move through the deployed program,
/// must give the same result as the rules (the TypeScript copy runs the same file).
#[test]
fn every_rules_vector_plays_the_same_on_chain() {
    let doc = vectors();
    let mut w = World::new();
    let mut played = 0;
    for (n, s) in doc["scenarios"].as_array().unwrap().iter().enumerate() {
        let name = s["name"].as_str().unwrap();
        let first_o = s.get("first").and_then(Value::as_str) == Some("O");
        let params = ConfigParams {
            board_w: s["board_w"].as_u64().unwrap() as u8,
            board_h: s["board_h"].as_u64().unwrap() as u8,
            win_len: s["win_len"].as_u64().unwrap() as u8,
            coin_flip: first_o,
            ..default_params()
        };
        let slug = format!("vector-{n}");
        let authority = w.authority.insecure_clone();
        let init = w.send(&[ix::init_config(&authority.pubkey(), &slug, params)], &authority, &[]);
        if s.get("settingsError").is_some() {
            expect_game_error(init, GameError::BadSettings);
            continue;
        }
        ok(init, name);
        let config = config_pda(&authority.pubkey(), &slug);

        let (x, o) = (w.stranger(), w.stranger());
        for p in [&x, &o] {
            ok(w.send(&[ix::register_player(&p.pubkey(), &config)], p, &[]), "register");
        }
        let m = match_pda(&config, &x.pubkey(), 1);
        if first_o {
            // Secrets whose first bytes differ in the lowest bit: O moves first.
            let (sx, so) = (secret(0, 1), secret(1, 2));
            let cx = commitment_for(&sx, &m, &x.pubkey());
            ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, Some(cx))], &x, &[]), "create");
            let co = commitment_for(&so, &m, &o.pubkey());
            ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, Some(co))], &o, &[]), "join");
            ok(w.reveal(&m, &x, sx), "reveal x");
            ok(w.reveal(&m, &o, so), "reveal o");
        } else {
            ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, None)], &x, &[]), "create");
            ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], &o, &[]), "join");
        }

        for (i, mv) in s["moves"].as_array().unwrap().iter().enumerate() {
            let (cx, cy) = (mv["x"].as_u64().unwrap() as u8, mv["y"].as_u64().unwrap() as u8);
            let who = if w.match_state(&m).turn == O { &o } else { &x };
            let result = w.play(&m, who, cx, cy);
            match mv.get("error").and_then(Value::as_str) {
                None => {
                    ok(result, &format!("{name}, move {i} ({cx},{cy})"));
                }
                Some(error) => {
                    let expected = match error {
                        "OffBoard" => GameError::OffBoard,
                        "CellTaken" => GameError::CellTaken,
                        "GameOver" => GameError::MatchNotActive,
                        other => panic!("{name}: unknown error {other}"),
                    };
                    expect_game_error(result, expected);
                }
            }
            let status = match w.match_state(&m).status {
                MatchStatus::Active => "Active",
                MatchStatus::XWon => "XWon",
                MatchStatus::OWon => "OWon",
                MatchStatus::Draw => "Draw",
                other => panic!("{name}, move {i}: unexpected status {other:?}"),
            };
            assert_eq!(status, mv["status"].as_str().unwrap(), "{name}, move {i} ({cx},{cy})");
        }
        played += 1;
    }
    assert!(played >= 25, "only {played} vectors were played");
}

#[test]
fn each_move_passes_the_turn_and_resets_the_deadline() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.create_match(&x, 1);

    let waiting = w.match_state(&m);
    assert_eq!(waiting.status, MatchStatus::WaitingForOpponent);
    assert_eq!(waiting.turn, NO_TURN);
    assert_eq!(waiting.last_move, [NO_MOVE, NO_MOVE]);
    assert_eq!(waiting.player_o, Default::default());
    assert_eq!((waiting.board_w, waiting.board_h, waiting.win_len), (6, 6, 4));
    assert_eq!(waiting.created_at, START);

    // The byte offsets published in the IDL match the real account layout.
    let raw = w.svm.get_account(&m).unwrap().data;
    let at = |offset: u32, len: usize| raw[offset as usize..offset as usize + len].to_vec();
    assert_eq!(at(MATCH_CONFIG_OFFSET, 32), w.config.to_bytes().to_vec());
    assert_eq!(at(MATCH_PLAYER_X_OFFSET, 32), x.pubkey().to_bytes().to_vec());
    assert_eq!(at(MATCH_STATUS_OFFSET, 1), vec![MatchStatus::WaitingForOpponent as u8]);
    assert_eq!(raw.len(), 8 + <turn_duel::state::Match as anchor_lang::Space>::INIT_SPACE);

    let config = w.config;
    ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], &o, &[]), "join");
    let raw = w.svm.get_account(&m).unwrap().data;
    assert_eq!(raw[MATCH_PLAYER_O_OFFSET as usize..MATCH_PLAYER_O_OFFSET as usize + 32], o.pubkey().to_bytes());
    assert_eq!(raw[MATCH_STATUS_OFFSET as usize], MatchStatus::Active as u8);
    let joined = w.match_state(&m);
    assert_eq!(joined.status, MatchStatus::Active);
    assert_eq!(joined.turn, X);
    assert_eq!(joined.deadline, START + 120);

    w.advance(100);
    ok(w.play(&m, &x, 2, 2), "x moves");
    let after = w.match_state(&m);
    assert_eq!(after.turn, O);
    assert_eq!(after.deadline, START + 100 + 120);
    assert_eq!(after.move_count, 1);
    assert_eq!(after.last_move, [2, 2]);
    assert_eq!(after.board[2 * 6 + 2], X);
}

#[test]
fn timeout_gives_the_win_to_the_player_not_on_the_clock() {
    let mut w = World::new();
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    ok(w.play(&m, &x, 0, 0), "x moves");
    let deadline = w.match_state(&m).deadline;

    w.set_time(deadline + 1);
    ok(w.claim_timeout(&m, &anyone), "a stranger claims the timeout");
    assert_eq!(w.match_state(&m).status, MatchStatus::XWon);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
    assert_eq!(w.stats_of(&o.pubkey()).losses, 1);
}

#[test]
fn timeout_while_revealing_gives_the_win_to_the_only_revealer() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let (sx, so) = (secret(0, 3), secret(0, 4));
    let m = w.start_coin_flip(&x, &o, 1, sx, so);
    assert_eq!(w.match_state(&m).status, MatchStatus::Revealing);
    ok(w.reveal(&m, &o, so), "o reveals");

    let deadline = w.match_state(&m).deadline;
    assert_eq!(deadline, START + 120);
    w.set_time(deadline + 1);
    ok(w.claim_timeout(&m, &o), "o claims");
    assert_eq!(w.match_state(&m).status, MatchStatus::OWon);
    assert_eq!(w.stats_of(&o.pubkey()).wins, 1);
    assert_eq!(w.stats_of(&x.pubkey()).losses, 1);
}

#[test]
fn timeout_while_revealing_with_no_secrets_cancels_the_match() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let m = w.start_coin_flip(&x, &o, 1, secret(0, 3), secret(0, 4));
    w.advance(121);
    ok(w.claim_timeout(&m, &anyone), "claim");
    assert_eq!(w.match_state(&m).status, MatchStatus::Cancelled);
    for p in [&x, &o] {
        let s = w.stats_of(&p.pubkey());
        assert_eq!((s.wins, s.losses, s.draws), (0, 0, 0), "a cancelled match changes no stats");
    }
    let before = w.balance(&x.pubkey());
    ok(w.close_match(&m, &anyone), "a cancelled match can be closed");
    assert!(is_gone(&w.svm, &m));
    assert_eq!(w.balance(&x.pubkey()), before + w.match_rent());
}

#[test]
fn resign_gives_the_win_to_the_other_player() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.start_match(&x, &o, 1);
    ok(w.play(&m, &x, 3, 3), "x moves");
    // Resigning works even when it isn't your turn.
    ok(w.resign(&m, &x), "x resigns");
    assert_eq!(w.match_state(&m).status, MatchStatus::OWon);
    assert_eq!(w.stats_of(&o.pubkey()).wins, 1);
    assert_eq!(w.stats_of(&x.pubkey()).losses, 1);
}

#[test]
fn resign_during_the_coin_flip() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let m = w.start_coin_flip(&x, &o, 1, secret(0, 3), secret(0, 4));
    ok(w.resign(&m, &o), "o resigns before revealing");
    assert_eq!(w.match_state(&m).status, MatchStatus::XWon);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
    assert_eq!(w.stats_of(&o.pubkey()).losses, 1);
}

#[test]
fn coin_flip_start_can_give_x_the_first_move() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let (sx, so) = (secret(6, 9), secret(2, 8)); // 6 ^ 2 = 4: lowest bit 0, X first
    let m = w.start_coin_flip(&x, &o, 1, sx, so);
    ok(w.reveal(&m, &x, sx), "x reveals");
    assert_eq!(w.match_state(&m).status, MatchStatus::Revealing);
    w.advance(30);
    ok(w.reveal(&m, &o, so), "o reveals");

    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::Active);
    assert_eq!(state.turn, X);
    assert_eq!(state.secret_x, Some(sx));
    assert_eq!(state.secret_o, Some(so));
    assert_eq!(state.deadline, START + 30 + 120);
    expect_game_error(w.play(&m, &o, 0, 0), GameError::NotYourTurn);
    ok(w.play(&m, &x, 0, 0), "x moves first");
}

#[test]
fn coin_flip_start_can_give_o_the_first_move() {
    let mut w = World::with_params(coin_flip_params());
    let (x, o) = (w.player(), w.player());
    let (sx, so) = (secret(7, 9), secret(2, 8)); // 7 ^ 2 = 5: lowest bit 1, O first
    let m = w.start_coin_flip(&x, &o, 1, sx, so);
    ok(w.reveal(&m, &o, so), "o reveals first this time");
    ok(w.reveal(&m, &x, sx), "x reveals");

    let state = w.match_state(&m);
    assert_eq!(state.status, MatchStatus::Active);
    assert_eq!(state.turn, O);
    expect_game_error(w.play(&m, &x, 0, 0), GameError::NotYourTurn);
    ok(w.play(&m, &o, 0, 0), "o moves first");
    // O moved first, so a timeout now is on X's clock.
    w.advance(121);
    ok(w.claim_timeout(&m, &o), "claim");
    assert_eq!(w.match_state(&m).status, MatchStatus::OWon);
}

#[test]
fn cancel_returns_the_rent_to_the_creator() {
    let mut w = World::new();
    let x = w.player();
    let config = w.config;
    let before = w.balance(&x.pubkey());
    let create_fee = ok(w.send(&[ix::create_match(&x.pubkey(), &config, 1, None)], &x, &[]), "create").fee;
    let m = match_pda(&config, &x.pubkey(), 1);
    let rent = w.match_rent();
    assert_eq!(w.balance(&m), rent);
    assert_eq!(w.balance(&x.pubkey()), before - create_fee - rent);

    let cancel_fee = ok(w.send(&[ix::cancel_match(&x.pubkey(), &m)], &x, &[]), "cancel").fee;
    assert!(is_gone(&w.svm, &m));
    // Only the two transaction fees are gone; the rent came back.
    assert_eq!(w.balance(&x.pubkey()), before - create_fee - cancel_fee);
    // The same match id can be used again.
    let again = w.create_match(&x, 1);
    assert_eq!(again, m);
    assert_eq!(w.match_state(&again).status, MatchStatus::WaitingForOpponent);
}

#[test]
fn close_returns_the_rent_to_the_creator() {
    let mut w = World::new();
    let (x, o, anyone) = (w.player(), w.player(), w.stranger());
    let m = w.start_match(&x, &o, 1);
    ok(w.resign(&m, &o), "o resigns");
    let before = w.balance(&x.pubkey());
    let rent = w.balance(&m);
    assert_eq!(rent, w.match_rent());

    ok(w.close_match(&m, &anyone), "anyone can close a finished match");
    assert!(is_gone(&w.svm, &m));
    assert_eq!(w.balance(&x.pubkey()), before + rent);
}

#[test]
fn init_config_accepts_every_edge_setting() {
    let mut w = World::new();
    let config = w.game_config();
    assert_eq!(config.authority, w.authority.pubkey());
    assert_eq!(config.slug, "duel");
    assert_eq!((config.board_w, config.board_h, config.win_len), (6, 6, 4));
    assert_eq!((config.turn_seconds, config.reveal_seconds, config.coin_flip, config.paused), (120, 120, false, false));

    let edges = [
        ConfigParams { board_w: 5, board_h: 5, win_len: 3, turn_seconds: 15, reveal_seconds: 15, coin_flip: false },
        ConfigParams { board_w: 8, board_h: 8, win_len: 6, turn_seconds: 3_600, reveal_seconds: 3_600, coin_flip: true },
        ConfigParams { board_w: 5, board_h: 6, win_len: 6, turn_seconds: 60, reveal_seconds: 30, coin_flip: false },
        ConfigParams { board_w: 8, board_h: 5, win_len: 5, turn_seconds: 15, reveal_seconds: 3_600, coin_flip: true },
    ];
    for (i, params) in edges.into_iter().enumerate() {
        let slug = if i == 0 { "a".to_string() } else { format!("edge-{i}-{}", "x".repeat(20)) };
        let key = w.add_config(&slug, params);
        let stored: turn_duel::state::GameConfig = read(&w.svm, &key);
        assert_eq!(stored.board_w, params.board_w);
        assert_eq!(stored.turn_seconds, params.turn_seconds);
        assert_eq!(stored.coin_flip, params.coin_flip);
    }
    // A slug of exactly 32 bytes is allowed.
    w.add_config(&"s".repeat(32), default_params());
}

#[test]
fn init_config_rejects_bad_slugs() {
    let mut w = World::new();
    let authority = w.authority.insecure_clone();
    expect_game_error(
        w.send(&[ix::init_config(&authority.pubkey(), "", default_params())], &authority, &[]),
        GameError::BadSlug,
    );
    // 33 bytes cannot be a seed, so no client can even derive the address. Send the instruction
    // with a stand-in address: the program's own address derivation refuses it.
    let long = "s".repeat(33);
    let mut instruction = ix::init_config(&authority.pubkey(), "stand-in", default_params());
    instruction.data = anchor_lang::InstructionData::data(&turn_duel::instruction::InitConfig {
        slug: long,
        params: default_params(),
    });
    let result = w.send(&[instruction], &authority, &[]);
    let failed = result.expect_err("a 33-byte slug must fail");
    assert!(
        failed.meta.logs.iter().any(|line| line.contains("seed") || line.contains("Seed")),
        "expected a seed-length failure, got {:?}\nlogs:\n{}",
        failed.err,
        failed.meta.pretty_logs()
    );
    assert!(is_gone(&w.svm, &config_pda(&authority.pubkey(), "stand-in")));
}

#[test]
fn update_config_changes_new_matches_only() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let running = w.start_match(&x, &o, 1);

    let bigger = ConfigParams { board_w: 8, board_h: 7, win_len: 5, turn_seconds: 300, reveal_seconds: 60, coin_flip: false };
    let (authority, config) = (w.authority.insecure_clone(), w.config);
    ok(w.send(&[ix::update_config(&authority.pubkey(), &config, bigger)], &authority, &[]), "update");
    let stored = w.game_config();
    assert_eq!((stored.board_w, stored.board_h, stored.win_len, stored.turn_seconds), (8, 7, 5, 300));

    let old = w.match_state(&running);
    assert_eq!((old.board_w, old.board_h, old.win_len, old.turn_seconds), (6, 6, 4, 120));
    // The running match still plays by its own 6 x 6 rules.
    expect_game_error(w.play(&running, &x, 6, 0), GameError::OffBoard);
    ok(w.play(&running, &x, 5, 5), "old match");

    let fresh = w.start_match(&x, &o, 2);
    let new = w.match_state(&fresh);
    assert_eq!((new.board_w, new.board_h, new.win_len, new.turn_seconds), (8, 7, 5, 300));
    ok(w.play(&fresh, &x, 7, 6), "new match uses 8 x 7");
}

#[test]
fn turning_the_coin_flip_on_later_does_not_change_a_waiting_match() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let m = w.create_match(&x, 1);
    let (authority, config) = (w.authority.insecure_clone(), w.config);
    ok(w.send(&[ix::update_config(&authority.pubkey(), &config, coin_flip_params())], &authority, &[]), "update");
    // The match was created without a coin flip, so O still joins without a commitment.
    ok(w.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], &o, &[]), "join");
    assert_eq!(w.match_state(&m).status, MatchStatus::Active);
}

#[test]
fn pause_blocks_new_matches_and_running_matches_continue() {
    let mut w = World::new();
    let (x, o) = (w.player(), w.player());
    let running = w.start_match(&x, &o, 1);
    let waiting = w.create_match(&x, 2);
    let (authority, config) = (w.authority.insecure_clone(), w.config);

    ok(w.send(&[ix::set_paused(&authority.pubkey(), &config, true)], &authority, &[]), "pause");
    assert!(w.game_config().paused);
    expect_game_error(w.send(&[ix::create_match(&x.pubkey(), &config, 3, None)], &x, &[]), GameError::Paused);
    ok(w.play(&running, &x, 0, 0), "a running match carries on");
    ok(w.send(&[ix::join_match(&o.pubkey(), &config, &waiting, None)], &o, &[]), "a waiting match can still be joined");
    let newcomer = w.player();
    assert_eq!(w.stats_of(&newcomer.pubkey()).wins, 0, "registering still works");

    ok(w.send(&[ix::set_paused(&authority.pubkey(), &config, false)], &authority, &[]), "resume");
    w.create_match(&x, 3);
}

#[test]
fn register_player_stores_a_fresh_record() {
    let mut w = World::new();
    let p = w.player();
    let stats = w.stats_of(&p.pubkey());
    assert_eq!(stats.config, w.config);
    assert_eq!(stats.player, p.pubkey());
    assert_eq!((stats.wins, stats.losses, stats.draws), (0, 0, 0));
}

#[test]
fn one_player_can_run_several_matches_at_once() {
    let mut w = World::new();
    let (x, o, p) = (w.player(), w.player(), w.player());
    let first = w.start_match(&x, &o, 1);
    let second = w.start_match(&x, &p, 2);
    assert_ne!(first, second);
    ok(w.play(&first, &x, 0, 0), "first");
    ok(w.play(&second, &x, 1, 1), "second");
    ok(w.resign(&second, &p), "p resigns");
    assert_eq!(w.match_state(&first).status, MatchStatus::Active);
    assert_eq!(w.stats_of(&x.pubkey()).wins, 1);
}

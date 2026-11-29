//! Shared helpers for the LiteSVM tests (an in-process Solana chain; no validator, no network).
//! Every key here is a throwaway created in memory for one test.
#![allow(dead_code)]
// LiteSVM's failure type carries the logs, so results are large; fine in tests.
#![allow(clippy::result_large_err)]

use {
    anchor_lang::{
        error::ErrorCode,
        prelude::{AccountMeta, Clock, Pubkey},
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    litesvm::{
        types::{FailedTransactionMetadata, TransactionMetadata},
        LiteSVM,
    },
    serde_json::Value,
    solana_keypair::Keypair,
    solana_message::{v0, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::{versioned::VersionedTransaction, InstructionError, TransactionError},
    std::{
        path::{Path, PathBuf},
        sync::OnceLock,
        time::SystemTime,
    },
    turn_duel::{
        commitment::commitment,
        constants::{CONFIG_SEED, MATCH_SEED, PLAYER_SEED},
        error::GameError,
        state::{ConfigParams, GameConfig, Match, PlayerStats},
    },
};

/// Every test chain starts its clock here (Unix seconds).
pub const START: i64 = 1_800_000_000;
/// Fake SOL for every test wallet.
pub const FUNDS: u64 = 10_000_000_000;

pub type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

/// The default game: 6 x 6, four in a row, two-minute turns, no coin flip.
pub fn default_params() -> ConfigParams {
    ConfigParams { board_w: 6, board_h: 6, win_len: 4, turn_seconds: 120, reveal_seconds: 120, coin_flip: false }
}

pub fn coin_flip_params() -> ConfigParams {
    ConfigParams { coin_flip: true, ..default_params() }
}

// ------------------------------------------------------------------ program binary

/// The template folder (holds Anchor.toml, prebuilt/ and tests/).
pub fn template_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().expect("template folder")
}

fn rust_sources(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).expect("read programs/turn_duel/src") {
        let path = entry.expect("dir entry").path();
        if path.is_dir() {
            rust_sources(&path, out);
        } else if path.extension().is_some_and(|ext| ext == "rs") {
            out.push(path);
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// SHA-256 of the program source, computed the same way as `sourceSha256` in
/// prebuilt/BUILD-INFO.json: from the template folder,
/// `find programs/turn_duel/src -type f -name '*.rs' | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256`.
pub fn source_sha256() -> String {
    let root = template_root();
    let mut files = Vec::new();
    rust_sources(&root.join("programs/turn_duel/src"), &mut files);
    let mut relative: Vec<String> = files
        .iter()
        .map(|p| p.strip_prefix(&root).expect("inside the template").to_string_lossy().replace('\\', "/"))
        .collect();
    relative.sort();
    let mut manifest = String::new();
    for path in &relative {
        let bytes = std::fs::read(root.join(path)).expect("read source file");
        manifest.push_str(&format!("{}  {}\n", hex(&solana_sha256_hasher::hash(&bytes).to_bytes()), path));
    }
    hex(&solana_sha256_hasher::hash(manifest.as_bytes()).to_bytes())
}

fn modified(path: &Path) -> SystemTime {
    std::fs::metadata(path).and_then(|m| m.modified()).expect("file time")
}

/// Loads the program binary the tests run against, refusing a binary that doesn't match the
/// source:
/// - `target/deploy/turn_duel.so` when it exists (a local `anchor build`), unless a source file
///   changed after it was built;
/// - otherwise (or with `TURN_DUEL_PREBUILT=1`) `prebuilt/turn_duel.so`, but only when the
///   source still matches `sourceSha256` in prebuilt/BUILD-INFO.json.
pub fn program_bytes() -> &'static [u8] {
    static BYTES: OnceLock<Vec<u8>> = OnceLock::new();
    BYTES.get_or_init(|| {
        let root = template_root();
        let built = Path::new(env!("CARGO_TARGET_TMPDIR")).join("../deploy/turn_duel.so");
        let force_prebuilt = std::env::var("TURN_DUEL_PREBUILT").is_ok_and(|v| v == "1");
        if built.exists() && !force_prebuilt {
            let built_at = modified(&built);
            let mut files = Vec::new();
            rust_sources(&root.join("programs/turn_duel/src"), &mut files);
            if let Some(newer) = files.iter().find(|f| modified(f) > built_at) {
                panic!(
                    "{} changed after target/deploy/turn_duel.so was built, so these tests would run the old \
                     program. Rebuild it (anchor build) and run the tests again.",
                    newer.display()
                );
            }
            return std::fs::read(&built).expect("read target/deploy/turn_duel.so");
        }
        let info_path = root.join("prebuilt/BUILD-INFO.json");
        let info: Value = serde_json::from_str(
            &std::fs::read_to_string(&info_path).expect("No program binary found: run anchor build first."),
        )
        .expect("prebuilt/BUILD-INFO.json is not valid JSON");
        let expected = info["sourceSha256"].as_str().expect("BUILD-INFO.json has no sourceSha256");
        assert_eq!(
            source_sha256(),
            expected,
            "The program source changed since prebuilt/turn_duel.so was built. Build it (anchor build) and run \
             the tests again."
        );
        std::fs::read(root.join("prebuilt/turn_duel.so")).expect("read prebuilt/turn_duel.so")
    })
}

// ------------------------------------------------------------------ chain helpers

pub fn new_svm() -> LiteSVM {
    let mut svm = LiteSVM::new();
    svm.add_program(turn_duel::id(), program_bytes()).expect("load the program");
    set_time(&mut svm, START);
    svm
}

pub fn now(svm: &LiteSVM) -> i64 {
    svm.get_sysvar::<Clock>().unix_timestamp
}

pub fn set_time(svm: &mut LiteSVM, unix_timestamp: i64) {
    let mut clock = svm.get_sysvar::<Clock>();
    clock.unix_timestamp = unix_timestamp;
    svm.set_sysvar::<Clock>(&clock);
}

pub fn funded(svm: &mut LiteSVM) -> Keypair {
    let key = Keypair::new();
    svm.airdrop(&key.pubkey(), FUNDS).expect("airdrop");
    key
}

/// Signs with `payer` plus `signers` (duplicates are fine) and sends one v0 transaction. A
/// fresh blockhash each time keeps identical retries from being dropped as duplicates.
pub fn send(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> TxResult {
    svm.expire_blockhash();
    let message = v0::Message::try_compile(&payer.pubkey(), ixs, &[], svm.latest_blockhash()).expect("compile");
    let mut keys: Vec<&Keypair> = vec![payer];
    for signer in signers {
        if !keys.iter().any(|k| k.pubkey() == signer.pubkey()) {
            keys.push(signer);
        }
    }
    let tx = VersionedTransaction::try_new(VersionedMessage::V0(message), &keys).expect("sign");
    svm.send_transaction(tx)
}

pub fn read<T: AccountDeserialize>(svm: &LiteSVM, key: &Pubkey) -> T {
    let account = svm.get_account(key).unwrap_or_else(|| panic!("account {key} does not exist"));
    T::try_deserialize(&mut account.data.as_slice()).expect("decode account")
}

/// True when the address holds no program account (never created, or closed).
pub fn is_gone(svm: &LiteSVM, key: &Pubkey) -> bool {
    match svm.get_account(key) {
        None => true,
        Some(account) => account.lamports == 0 || (account.owner == system_program::ID && account.data.is_empty()),
    }
}

// ------------------------------------------------------------------ errors

/// The custom error code a failed transaction returned (program errors, Anchor errors, or
/// System program errors).
pub fn error_code(result: &TxResult) -> u32 {
    match result {
        Ok(meta) => panic!("expected the transaction to fail, but it succeeded.\nlogs:\n{}", meta.pretty_logs()),
        Err(failed) => match &failed.err {
            TransactionError::InstructionError(_, InstructionError::Custom(code)) => *code,
            other => panic!("expected a program error code, got {other:?}\nlogs:\n{}", failed.meta.pretty_logs()),
        },
    }
}

pub fn expect_game_error(result: TxResult, expected: GameError) {
    let code = error_code(&result);
    let want = u32::from(expected);
    assert_eq!(code, want, "expected {want} ({expected:?}), got {code}.\nlogs:\n{}", logs(&result));
}

pub fn expect_anchor_error(result: TxResult, expected: ErrorCode) {
    let code = error_code(&result);
    let want = u32::from(expected);
    assert_eq!(code, want, "expected Anchor error {want}, got {code}.\nlogs:\n{}", logs(&result));
}

/// The System program refuses to create an account that already exists (custom error 0).
pub fn expect_account_already_exists(result: TxResult) {
    let code = error_code(&result);
    assert_eq!(code, 0, "expected the System program's 'account already in use' error, got {code}");
    assert!(logs(&result).contains("already in use"), "logs:\n{}", logs(&result));
}

pub fn logs(result: &TxResult) -> String {
    match result {
        Ok(meta) => meta.pretty_logs(),
        Err(failed) => failed.meta.pretty_logs(),
    }
}

pub fn ok(result: TxResult, what: &str) -> TransactionMetadata {
    match result {
        Ok(meta) => meta,
        Err(failed) => panic!("{what} failed: {:?}\nlogs:\n{}", failed.err, failed.meta.pretty_logs()),
    }
}

// ------------------------------------------------------------------ addresses

pub fn config_pda(authority: &Pubkey, slug: &str) -> Pubkey {
    Pubkey::find_program_address(&[CONFIG_SEED, authority.as_ref(), slug.as_bytes()], &turn_duel::ID).0
}

pub fn stats_pda(config: &Pubkey, player: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[PLAYER_SEED, config.as_ref(), player.as_ref()], &turn_duel::ID).0
}

pub fn match_pda(config: &Pubkey, player_x: &Pubkey, match_id: u64) -> Pubkey {
    Pubkey::find_program_address(&[MATCH_SEED, config.as_ref(), player_x.as_ref(), &match_id.to_le_bytes()], &turn_duel::ID)
        .0
}

pub fn commitment_for(secret: &[u8; 32], match_key: &Pubkey, player: &Pubkey) -> [u8; 32] {
    commitment(secret, &match_key.to_bytes(), &player.to_bytes())
}

// ------------------------------------------------------------------ instructions

pub mod ix {
    use super::*;

    pub fn init_config(authority: &Pubkey, slug: &str, params: ConfigParams) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::InitConfig { slug: slug.to_string(), params }.data(),
            turn_duel::accounts::InitConfig {
                authority: *authority,
                config: config_pda(authority, slug),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn update_config(authority: &Pubkey, config: &Pubkey, params: ConfigParams) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::UpdateConfig { params }.data(),
            turn_duel::accounts::UpdateConfig { authority: *authority, config: *config }.to_account_metas(None),
        )
    }

    pub fn set_paused(authority: &Pubkey, config: &Pubkey, paused: bool) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::SetPaused { paused }.data(),
            turn_duel::accounts::SetPaused { authority: *authority, config: *config }.to_account_metas(None),
        )
    }

    pub fn register_player(player: &Pubkey, config: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::RegisterPlayer {}.data(),
            turn_duel::accounts::RegisterPlayer {
                player: *player,
                config: *config,
                stats: stats_pda(config, player),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn create_match(player_x: &Pubkey, config: &Pubkey, match_id: u64, commitment: Option<[u8; 32]>) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::CreateMatch { match_id, commitment }.data(),
            turn_duel::accounts::CreateMatch {
                player_x: *player_x,
                config: *config,
                stats_x: stats_pda(config, player_x),
                match_account: match_pda(config, player_x, match_id),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        )
    }

    pub fn cancel_match(player_x: &Pubkey, match_account: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::CancelMatch {}.data(),
            turn_duel::accounts::CancelMatch { player_x: *player_x, match_account: *match_account }
                .to_account_metas(None),
        )
    }

    pub fn join_match(player_o: &Pubkey, config: &Pubkey, match_account: &Pubkey, commitment: Option<[u8; 32]>) -> Instruction {
        join_match_with_stats(player_o, match_account, &stats_pda(config, player_o), commitment)
    }

    pub fn join_match_with_stats(
        player_o: &Pubkey,
        match_account: &Pubkey,
        stats_o: &Pubkey,
        commitment: Option<[u8; 32]>,
    ) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::JoinMatch { commitment }.data(),
            turn_duel::accounts::JoinMatch { player_o: *player_o, match_account: *match_account, stats_o: *stats_o }
                .to_account_metas(None),
        )
    }

    pub fn reveal(player: &Pubkey, match_account: &Pubkey, secret: [u8; 32]) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::Reveal { secret }.data(),
            turn_duel::accounts::Reveal { player: *player, match_account: *match_account }.to_account_metas(None),
        )
    }

    pub fn play(player: &Pubkey, match_account: &Pubkey, stats_x: &Pubkey, stats_o: &Pubkey, x: u8, y: u8) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::Play { x, y }.data(),
            turn_duel::accounts::Play {
                player: *player,
                match_account: *match_account,
                stats_x: *stats_x,
                stats_o: *stats_o,
            }
            .to_account_metas(None),
        )
    }

    pub fn claim_timeout(match_account: &Pubkey, stats_x: &Pubkey, stats_o: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::ClaimTimeout {}.data(),
            turn_duel::accounts::ClaimTimeout { match_account: *match_account, stats_x: *stats_x, stats_o: *stats_o }
                .to_account_metas(None),
        )
    }

    pub fn resign(player: &Pubkey, match_account: &Pubkey, stats_x: &Pubkey, stats_o: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::Resign {}.data(),
            turn_duel::accounts::Resign {
                player: *player,
                match_account: *match_account,
                stats_x: *stats_x,
                stats_o: *stats_o,
            }
            .to_account_metas(None),
        )
    }

    pub fn close_match(match_account: &Pubkey, player_x: &Pubkey) -> Instruction {
        Instruction::new_with_bytes(
            turn_duel::ID,
            &turn_duel::instruction::CloseMatch {}.data(),
            turn_duel::accounts::CloseMatch { match_account: *match_account, player_x: *player_x }
                .to_account_metas(None),
        )
    }

    /// A System program transfer, built by hand (instruction 2, then the amount).
    pub fn transfer(from: &Pubkey, to: &Pubkey, lamports: u64) -> Instruction {
        let mut data = vec![2, 0, 0, 0];
        data.extend_from_slice(&lamports.to_le_bytes());
        Instruction {
            program_id: system_program::ID,
            accounts: vec![AccountMeta::new(*from, true), AccountMeta::new(*to, false)],
            data,
        }
    }

    /// The same instruction with `key` no longer marked as a signer (for "wrong signer" tests).
    pub fn unsigned(mut instruction: Instruction, key: &Pubkey) -> Instruction {
        for meta in instruction.accounts.iter_mut() {
            if meta.pubkey == *key {
                *meta = AccountMeta { pubkey: meta.pubkey, is_signer: false, is_writable: meta.is_writable };
            }
        }
        instruction
    }
}

// ------------------------------------------------------------------ a game on a test chain

/// A test chain with the program loaded and one game config created.
pub struct World {
    pub svm: LiteSVM,
    pub authority: Keypair,
    pub slug: String,
    pub config: Pubkey,
}

impl World {
    pub fn new() -> Self {
        Self::with_params(default_params())
    }

    pub fn with_params(params: ConfigParams) -> Self {
        let mut svm = new_svm();
        let authority = funded(&mut svm);
        let slug = "duel".to_string();
        ok(send(&mut svm, &[ix::init_config(&authority.pubkey(), &slug, params)], &authority, &[]), "init_config");
        let config = config_pda(&authority.pubkey(), &slug);
        World { svm, authority, slug, config }
    }

    /// Another game config on the same chain, owned by the same authority.
    pub fn add_config(&mut self, slug: &str, params: ConfigParams) -> Pubkey {
        let authority = self.authority.insecure_clone();
        ok(self.send(&[ix::init_config(&authority.pubkey(), slug, params)], &authority, &[]), "init_config");
        config_pda(&authority.pubkey(), slug)
    }

    pub fn send(&mut self, ixs: &[Instruction], payer: &Keypair, signers: &[&Keypair]) -> TxResult {
        send(&mut self.svm, ixs, payer, signers)
    }

    /// A funded wallet that has not registered.
    pub fn stranger(&mut self) -> Keypair {
        funded(&mut self.svm)
    }

    /// A funded wallet registered in this game.
    pub fn player(&mut self) -> Keypair {
        let player = self.stranger();
        let config = self.config;
        ok(self.send(&[ix::register_player(&player.pubkey(), &config)], &player, &[]), "register_player");
        player
    }

    pub fn now(&self) -> i64 {
        now(&self.svm)
    }

    pub fn set_time(&mut self, unix_timestamp: i64) {
        set_time(&mut self.svm, unix_timestamp);
    }

    pub fn advance(&mut self, seconds: i64) {
        let t = self.now() + seconds;
        self.set_time(t);
    }

    pub fn game_config(&self) -> GameConfig {
        read(&self.svm, &self.config)
    }

    pub fn match_state(&self, match_account: &Pubkey) -> Match {
        read(&self.svm, match_account)
    }

    pub fn stats_of(&self, player: &Pubkey) -> PlayerStats {
        read(&self.svm, &stats_pda(&self.config, player))
    }

    pub fn balance(&self, key: &Pubkey) -> u64 {
        self.svm.get_balance(key).unwrap_or(0)
    }

    pub fn stats_x(&self, match_account: &Pubkey) -> Pubkey {
        let m = self.match_state(match_account);
        stats_pda(&m.config, &m.player_x)
    }

    pub fn stats_o(&self, match_account: &Pubkey) -> Pubkey {
        let m = self.match_state(match_account);
        stats_pda(&m.config, &m.player_o)
    }

    pub fn create_match(&mut self, x: &Keypair, match_id: u64) -> Pubkey {
        let config = self.config;
        ok(self.send(&[ix::create_match(&x.pubkey(), &config, match_id, None)], x, &[]), "create_match");
        match_pda(&config, &x.pubkey(), match_id)
    }

    /// Creates a match (no coin flip) and joins it: X is to move.
    pub fn start_match(&mut self, x: &Keypair, o: &Keypair, match_id: u64) -> Pubkey {
        let m = self.create_match(x, match_id);
        let config = self.config;
        ok(self.send(&[ix::join_match(&o.pubkey(), &config, &m, None)], o, &[]), "join_match");
        m
    }

    /// Creates and joins a coin-flip match. Nobody has revealed yet.
    pub fn start_coin_flip(&mut self, x: &Keypair, o: &Keypair, match_id: u64, secret_x: [u8; 32], secret_o: [u8; 32]) -> Pubkey {
        let config = self.config;
        let m = match_pda(&config, &x.pubkey(), match_id);
        let commit_x = commitment_for(&secret_x, &m, &x.pubkey());
        ok(self.send(&[ix::create_match(&x.pubkey(), &config, match_id, Some(commit_x))], x, &[]), "create_match");
        let commit_o = commitment_for(&secret_o, &m, &o.pubkey());
        ok(self.send(&[ix::join_match(&o.pubkey(), &config, &m, Some(commit_o))], o, &[]), "join_match");
        m
    }

    pub fn play(&mut self, match_account: &Pubkey, who: &Keypair, x: u8, y: u8) -> TxResult {
        let (sx, so) = (self.stats_x(match_account), self.stats_o(match_account));
        self.send(&[ix::play(&who.pubkey(), match_account, &sx, &so, x, y)], who, &[])
    }

    /// Plays each move in order and expects every one to succeed.
    pub fn play_all(&mut self, match_account: &Pubkey, moves: &[(&Keypair, u8, u8)]) {
        for (who, x, y) in moves {
            let result = self.play(match_account, who, *x, *y);
            ok(result, &format!("play ({x},{y})"));
        }
    }

    pub fn claim_timeout(&mut self, match_account: &Pubkey, payer: &Keypair) -> TxResult {
        let (sx, so) = (self.stats_x(match_account), self.stats_o(match_account));
        self.send(&[ix::claim_timeout(match_account, &sx, &so)], payer, &[])
    }

    pub fn resign(&mut self, match_account: &Pubkey, who: &Keypair) -> TxResult {
        let (sx, so) = (self.stats_x(match_account), self.stats_o(match_account));
        self.send(&[ix::resign(&who.pubkey(), match_account, &sx, &so)], who, &[])
    }

    pub fn reveal(&mut self, match_account: &Pubkey, who: &Keypair, secret: [u8; 32]) -> TxResult {
        self.send(&[ix::reveal(&who.pubkey(), match_account, secret)], who, &[])
    }

    pub fn close_match(&mut self, match_account: &Pubkey, payer: &Keypair) -> TxResult {
        let player_x = self.match_state(match_account).player_x;
        self.send(&[ix::close_match(match_account, &player_x)], payer, &[])
    }

    /// Rent held by a match account.
    pub fn match_rent(&self) -> u64 {
        self.svm.minimum_balance_for_rent_exemption(8 + <Match as anchor_lang::Space>::INIT_SPACE)
    }
}

/// A secret whose first byte is `first` (the coin flip only looks at the lowest bit of it).
pub fn secret(first: u8, fill: u8) -> [u8; 32] {
    let mut s = [fill; 32];
    s[0] = first;
    s
}

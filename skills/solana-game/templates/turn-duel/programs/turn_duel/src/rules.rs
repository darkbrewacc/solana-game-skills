//! The game rules as plain functions. Nothing in this file uses Anchor or Solana types, so
//! `cargo test --lib` checks the rules (and every scenario in `tests/vectors/rules.json`)
//! without building for Solana.
//!
//! Practice mode runs a TypeScript copy of these rules (`src/rules/`). Both must give the same
//! answer for every vector. When you change a rule, change this file, `src/rules/` and
//! `tests/vectors/rules.json` together.
//!
//! The board is a flat array: the square at column `x`, row `y` is `board[y * board_w + x]`.
//! Row 0 is the top row.

/// An empty square.
pub const EMPTY: u8 = 0;
/// A square taken by player X (the match creator).
pub const X: u8 = 1;
/// A square taken by player O (the player who joined).
pub const O: u8 = 2;

/// Smallest allowed board width or height.
pub const MIN_SIDE: u8 = 5;
/// Largest allowed board width or height.
pub const MAX_SIDE: u8 = 8;
/// Shortest allowed winning line.
pub const MIN_WIN_LEN: u8 = 3;
/// Longest allowed winning line (never more than the larger board side).
pub const MAX_WIN_LEN: u8 = 6;
/// Shortest allowed turn or reveal timer, in seconds.
pub const MIN_SECONDS: u32 = 15;
/// Longest allowed turn or reveal timer, in seconds.
pub const MAX_SECONDS: u32 = 3_600;
/// The board array always has room for the largest board (8 x 8).
pub const BOARD_CELLS: usize = 64;

/// Why a move or a setting was refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RuleError {
    /// Board size or win length is out of range.
    BadSettings,
    /// The square is outside the board.
    OffBoard,
    /// The square already has a piece on it.
    CellTaken,
    /// The game already ended.
    GameOver,
}

/// What a legal move led to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Nobody has won and empty squares are left.
    Continue,
    /// The piece just placed completed a line of `win_len` or more.
    Win,
    /// The board is full and nobody won.
    Draw,
}

/// True when the board size and win length are allowed: each side 5 to 8, win length 3 to 6,
/// and the win length never longer than the larger side.
pub fn settings_ok(board_w: u8, board_h: u8, win_len: u8) -> bool {
    (MIN_SIDE..=MAX_SIDE).contains(&board_w)
        && (MIN_SIDE..=MAX_SIDE).contains(&board_h)
        && (MIN_WIN_LEN..=MAX_WIN_LEN).contains(&win_len)
        && win_len <= board_w.max(board_h)
}

/// True when a turn or reveal timer is allowed (15 to 3,600 seconds).
pub fn seconds_ok(seconds: u32) -> bool {
    (MIN_SECONDS..=MAX_SECONDS).contains(&seconds)
}

/// The array index of square (x, y), or `None` when it is off the board.
pub fn cell_index(board_w: u8, board_h: u8, x: u8, y: u8) -> Option<usize> {
    if x < board_w && y < board_h {
        Some(usize::from(y) * usize::from(board_w) + usize::from(x))
    } else {
        None
    }
}

/// The other player's piece.
pub fn other(piece: u8) -> u8 {
    if piece == X {
        O
    } else {
        X
    }
}

/// The four line directions: across, down, down-right and up-right.
const DIRECTIONS: [(i16, i16); 4] = [(1, 0), (0, 1), (1, 1), (1, -1)];

/// The longest unbroken line of the piece on (x, y) in direction (dx, dy), counting both ways
/// from (x, y). Lines never wrap around the edge of the board.
pub fn line_length(board: &[u8; BOARD_CELLS], board_w: u8, board_h: u8, x: u8, y: u8, dx: i16, dy: i16) -> u8 {
    let Some(start) = cell_index(board_w, board_h, x, y) else {
        return 0;
    };
    let piece = board[start];
    if piece == EMPTY {
        return 0;
    }
    let (w, h) = (i16::from(board_w), i16::from(board_h));
    let mut length: u8 = 1;
    for sign in [1i16, -1] {
        let (mut cx, mut cy) = (i16::from(x) + dx * sign, i16::from(y) + dy * sign);
        while cx >= 0 && cy >= 0 && cx < w && cy < h && board[(cy * w + cx) as usize] == piece {
            length += 1;
            cx += dx * sign;
            cy += dy * sign;
        }
    }
    length
}

/// True when the piece on (x, y) is part of a line of `win_len` or more in any direction.
/// A line longer than `win_len` also wins.
pub fn wins_through(board: &[u8; BOARD_CELLS], board_w: u8, board_h: u8, win_len: u8, x: u8, y: u8) -> bool {
    DIRECTIONS
        .iter()
        .any(|&(dx, dy)| line_length(board, board_w, board_h, x, y, dx, dy) >= win_len)
}

/// True when every square on the board has a piece.
pub fn board_full(board: &[u8; BOARD_CELLS], board_w: u8, board_h: u8) -> bool {
    let cells = usize::from(board_w) * usize::from(board_h);
    board[..cells.min(BOARD_CELLS)].iter().all(|&cell| cell != EMPTY)
}

/// Places `piece` on (x, y), then checks for a win through the new piece, then for a draw.
/// On an error the board is unchanged.
pub fn place(
    board: &mut [u8; BOARD_CELLS],
    board_w: u8,
    board_h: u8,
    win_len: u8,
    piece: u8,
    x: u8,
    y: u8,
) -> Result<Outcome, RuleError> {
    // A bad size could index past the array, and only X and O are real pieces.
    if !settings_ok(board_w, board_h, win_len) || (piece != X && piece != O) {
        return Err(RuleError::BadSettings);
    }
    let index = cell_index(board_w, board_h, x, y).ok_or(RuleError::OffBoard)?;
    if board[index] != EMPTY {
        return Err(RuleError::CellTaken);
    }
    board[index] = piece;
    if wins_through(board, board_w, board_h, win_len, x, y) {
        Ok(Outcome::Win)
    } else if board_full(board, board_w, board_h) {
        Ok(Outcome::Draw)
    } else {
        Ok(Outcome::Continue)
    }
}

/// Coin-flip start: X moves first when the lowest bits of the first bytes of both revealed
/// secrets are equal, otherwise O moves first. Neither player alone can choose the result.
pub fn first_mover(secret_x: &[u8; 32], secret_o: &[u8; 32]) -> u8 {
    if (secret_x[0] ^ secret_o[0]) & 1 == 0 {
        X
    } else {
        O
    }
}

/// Where a game stands, as far as the rules are concerned.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GameStatus {
    Active,
    XWon,
    OWon,
    Draw,
}

/// A whole game in memory. The program keeps the same fields in its `Match` account; tests,
/// bots and the rules vectors use this.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Game {
    pub board: [u8; BOARD_CELLS],
    pub board_w: u8,
    pub board_h: u8,
    pub win_len: u8,
    /// Whose move it is: `X` or `O`.
    pub turn: u8,
    pub move_count: u16,
    pub status: GameStatus,
}

impl Game {
    /// A new game. `first` is `X` normally, or the result of `first_mover` after a coin flip.
    pub fn new(board_w: u8, board_h: u8, win_len: u8, first: u8) -> Result<Self, RuleError> {
        if !settings_ok(board_w, board_h, win_len) || (first != X && first != O) {
            return Err(RuleError::BadSettings);
        }
        Ok(Self {
            board: [EMPTY; BOARD_CELLS],
            board_w,
            board_h,
            win_len,
            turn: first,
            move_count: 0,
            status: GameStatus::Active,
        })
    }

    /// The player whose turn it is places a piece on (x, y). On an error nothing changes and
    /// the same player is still to move.
    pub fn play(&mut self, x: u8, y: u8) -> Result<GameStatus, RuleError> {
        if self.status != GameStatus::Active {
            return Err(RuleError::GameOver);
        }
        let outcome = place(&mut self.board, self.board_w, self.board_h, self.win_len, self.turn, x, y)?;
        self.move_count = self.move_count.saturating_add(1);
        self.status = match outcome {
            Outcome::Continue => {
                self.turn = other(self.turn);
                GameStatus::Active
            }
            Outcome::Win if self.turn == X => GameStatus::XWon,
            Outcome::Win => GameStatus::OWon,
            Outcome::Draw => GameStatus::Draw,
        };
        Ok(self.status)
    }
}

#[cfg(test)]
mod tests {
    use {super::*, serde_json::Value, std::collections::BTreeSet};

    /// The shared scenarios. The TypeScript rules run the same file.
    const VECTORS: &str = include_str!("../../../tests/vectors/rules.json");

    fn status_name(status: GameStatus) -> &'static str {
        match status {
            GameStatus::Active => "Active",
            GameStatus::XWon => "XWon",
            GameStatus::OWon => "OWon",
            GameStatus::Draw => "Draw",
        }
    }

    fn error_name(error: RuleError) -> &'static str {
        match error {
            RuleError::BadSettings => "BadSettings",
            RuleError::OffBoard => "OffBoard",
            RuleError::CellTaken => "CellTaken",
            RuleError::GameOver => "GameOver",
        }
    }

    fn small(value: &Value, what: &str, scenario: &str) -> u8 {
        let n = value
            .as_u64()
            .unwrap_or_else(|| panic!("{scenario}: {what} must be a whole number"));
        u8::try_from(n).unwrap_or_else(|_| panic!("{scenario}: {what} must be 0 to 255"))
    }

    fn scenarios() -> Vec<Value> {
        let doc: Value = serde_json::from_str(VECTORS).expect("tests/vectors/rules.json is not valid JSON");
        assert_eq!(doc["version"], 1, "unknown rules.json version");
        doc["scenarios"].as_array().expect("rules.json needs a scenarios list").clone()
    }

    /// Facts about one scenario, collected while running it, for the coverage check.
    #[derive(Default)]
    struct Seen {
        sizes: BTreeSet<(u8, u8)>,
        winning_lengths: BTreeSet<u8>,
        directions: BTreeSet<&'static str>,
        errors: BTreeSet<&'static str>,
        draws: usize,
        last_square_wins: usize,
        coin_flip_o_first: usize,
    }

    fn run_scenario(s: &Value, seen: &mut Seen) {
        let name = s["name"].as_str().expect("every scenario needs a name");
        let w = small(&s["board_w"], "board_w", name);
        let h = small(&s["board_h"], "board_h", name);
        let win_len = small(&s["win_len"], "win_len", name);
        let first = match s.get("first").and_then(Value::as_str).unwrap_or("X") {
            "X" => X,
            "O" => O,
            other => panic!("{name}: first must be \"X\" or \"O\", not {other:?}"),
        };
        let moves = s["moves"].as_array().unwrap_or_else(|| panic!("{name}: moves must be a list"));

        let game = Game::new(w, h, win_len, first);
        if let Some(expected) = s.get("settingsError").and_then(Value::as_str) {
            match game {
                Err(error) => assert_eq!(error_name(error), expected, "{name}: wrong settings error"),
                Ok(_) => panic!("{name}: expected the settings to be refused with {expected}"),
            }
            seen.errors.insert("BadSettings");
            assert!(moves.is_empty(), "{name}: a scenario with bad settings has no moves");
            return;
        }
        let mut game = game.unwrap_or_else(|e| panic!("{name}: settings refused with {e:?}"));
        seen.sizes.insert((w, h));
        if first == O {
            seen.coin_flip_o_first += 1;
        }

        for (i, m) in moves.iter().enumerate() {
            let x = small(&m["x"], "x", name);
            let y = small(&m["y"], "y", name);
            let expected_status = m["status"].as_str().unwrap_or_else(|| panic!("{name} move {i}: missing status"));
            let before = game.clone();
            match (game.play(x, y), m.get("error").and_then(Value::as_str)) {
                (Ok(status), None) => {
                    assert_eq!(m["ok"], true, "{name} move {i} ({x},{y}): expected ok: true");
                    assert_eq!(status_name(status), expected_status, "{name} move {i} ({x},{y}): wrong status");
                    if matches!(status, GameStatus::XWon | GameStatus::OWon) {
                        seen.winning_lengths.insert(win_len);
                        for (label, (dx, dy)) in ["across", "down", "down-right", "up-right"].iter().zip(DIRECTIONS) {
                            if line_length(&game.board, w, h, x, y, dx, dy) >= win_len {
                                seen.directions.insert(*label);
                            }
                        }
                        if usize::from(game.move_count) == usize::from(w) * usize::from(h) {
                            seen.last_square_wins += 1;
                        }
                    }
                    if status == GameStatus::Draw {
                        seen.draws += 1;
                    }
                }
                (Err(error), Some(expected)) => {
                    assert_eq!(error_name(error), expected, "{name} move {i} ({x},{y}): wrong error");
                    assert_eq!(status_name(game.status), expected_status, "{name} move {i}: wrong status after error");
                    assert_eq!(game, before, "{name} move {i}: a refused move must change nothing");
                    seen.errors.insert(error_name(error));
                }
                (Ok(status), Some(expected)) => {
                    panic!("{name} move {i} ({x},{y}): expected {expected}, but the move was allowed ({status:?})")
                }
                (Err(error), None) => panic!("{name} move {i} ({x},{y}): expected ok, got {error:?}"),
            }
        }
    }

    #[test]
    fn every_rules_vector_passes() {
        let scenarios = scenarios();
        let mut seen = Seen::default();
        for s in &scenarios {
            run_scenario(s, &mut seen);
        }
        assert!(scenarios.len() >= 25, "rules.json must keep at least 25 scenarios");
    }

    /// Guards against the vectors shrinking: they must keep covering every edge the spec names.
    #[test]
    fn rules_vectors_cover_every_edge() {
        let mut seen = Seen::default();
        for s in &scenarios() {
            run_scenario(s, &mut seen);
        }
        for size in [(5, 5), (8, 8)] {
            assert!(seen.sizes.contains(&size), "no scenario plays on a {size:?} board");
        }
        assert!(seen.sizes.iter().any(|(w, h)| w != h), "no scenario plays on a non-square board");
        for len in 3..=6 {
            assert!(seen.winning_lengths.contains(&len), "no scenario wins with win_len {len}");
        }
        for direction in ["across", "down", "down-right", "up-right"] {
            assert!(seen.directions.contains(direction), "no scenario wins {direction}");
        }
        for error in ["BadSettings", "OffBoard", "CellTaken", "GameOver"] {
            assert!(seen.errors.contains(error), "no scenario expects {error}");
        }
        assert!(seen.draws >= 2, "the vectors need at least two draws");
        assert!(seen.last_square_wins >= 2, "the vectors need wins on the last empty square");
        assert!(seen.coin_flip_o_first >= 1, "the vectors need a game where O moves first");
    }

    #[test]
    fn settings_edges() {
        assert!(settings_ok(5, 5, 3));
        assert!(settings_ok(8, 8, 6));
        assert!(settings_ok(5, 6, 6), "6 fits the taller side");
        assert!(!settings_ok(5, 5, 6), "6 is longer than both sides");
        assert!(!settings_ok(4, 6, 3));
        assert!(!settings_ok(6, 9, 3));
        assert!(!settings_ok(6, 6, 2));
        assert!(!settings_ok(8, 8, 7));
        assert!(seconds_ok(15) && seconds_ok(3_600));
        assert!(!seconds_ok(14) && !seconds_ok(3_601) && !seconds_ok(0));
    }

    #[test]
    fn lines_never_wrap_around_the_edge() {
        // (5,0) and (0,1) sit next to each other in the array but not on the board.
        let mut board = [EMPTY; BOARD_CELLS];
        for (x, y) in [(3, 0), (4, 0), (5, 0), (0, 1)] {
            board[cell_index(6, 6, x, y).unwrap()] = X;
        }
        assert!(!wins_through(&board, 6, 6, 4, 0, 1));
        assert!(!wins_through(&board, 6, 6, 4, 5, 0));
        assert_eq!(line_length(&board, 6, 6, 5, 0, 1, 0), 3);
    }

    #[test]
    fn a_refused_move_changes_nothing() {
        let mut board = [EMPTY; BOARD_CELLS];
        assert_eq!(place(&mut board, 6, 6, 4, X, 2, 2), Ok(Outcome::Continue));
        let snapshot = board;
        assert_eq!(place(&mut board, 6, 6, 4, O, 2, 2), Err(RuleError::CellTaken));
        assert_eq!(place(&mut board, 6, 6, 4, O, 6, 0), Err(RuleError::OffBoard));
        assert_eq!(place(&mut board, 6, 6, 4, O, 0, 255), Err(RuleError::OffBoard));
        assert_eq!(place(&mut board, 9, 6, 4, O, 0, 0), Err(RuleError::BadSettings));
        assert_eq!(place(&mut board, 6, 6, 4, EMPTY, 0, 0), Err(RuleError::BadSettings));
        assert_eq!(board, snapshot);
    }

    #[test]
    fn first_mover_uses_both_secrets() {
        let mut a = [0u8; 32];
        let mut b = [0u8; 32];
        assert_eq!(first_mover(&a, &b), X);
        b[0] = 1;
        assert_eq!(first_mover(&a, &b), O);
        a[0] = 3;
        assert_eq!(first_mover(&a, &b), X);
        a[0] = 0xfe;
        assert_eq!(first_mover(&a, &b), O);
        // Only the first byte counts.
        a[1] = 0xff;
        assert_eq!(first_mover(&a, &b), O);
    }
}

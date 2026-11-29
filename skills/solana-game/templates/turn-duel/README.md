# {{name}}

Two players take turns placing pieces on a grid. Line up enough in a row to win. You can play it in
the browser right away, then save every move on a test blockchain that runs only on your computer,
then share it on devnet so friends can play.

Made from the turn-duel starter in solana-game-skills (a community project, not affiliated with the
Solana Foundation, Anza or Anthropic).

## Play

| You want to | Run |
|---|---|
| Play now, no blockchain | `npm run dev`, or `npm run play` |
| Turn on the local test chain (fake money, only on this computer) | `npm run chain`, then `npm run play -- --mode local` |
| Play both sides | open the two links `npm run play` prints, one per browser tab |
| Play the computer on chain | open one link and choose "Play the bot on chain" |
| Stop everything | `npm run play -- stop` |

## Change the game

- **Names, colours, board size, timers:** edit `game.config.json`. On the local chain, run
  `npm run chain -- --restart` to pick up new board settings.
- **Rules that need new logic:** the rulebook (the program) lives in `programs/turn_duel/src/`, and
  the same rules for practice mode live in `src/rules/`. Change both, then update
  `tests/vectors/rules.json` so the two keep agreeing. Rebuild with `npm run build:program` (it needs
  the Rust, Solana and Anchor tools; `npm run doctor -- --full` lists the exact install commands; in Claude Code, `/solana-games:doctor full` offers to run them after asking).
- **Look and feel:** `src/game/` (the board, drawn in code) and `src/ui/` and `src/styles.css`.

After any change, run `npm run check`. Before sharing, run `npm run check -- --full`.

## All the scripts

| Script | What it does |
|---|---|
| `npm run dev` | Practice mode in the browser |
| `npm run play` | Starts the furthest mode that works and prints the links |
| `npm run chain` / `chain:stop` | Starts or stops the local test chain |
| `npm run bots` | Bots play full matches (on an in-process test chain, or `-- --rpc <local url>`) |
| `npm run check` | Is the game OK and safe? (`-- --full` before sharing, `-- --readiness` for a launch to-do list) |
| `npm run build:program` | Rebuilds the program and its TypeScript client |
| `npm run codegen` | Regenerates the TypeScript client from the program's IDL |
| `npm run keys` | `new`, `check` or `address` for local and devnet keys (never prints a secret) |
| `npm run scan` | Looks for keys and keyed RPC URLs (`-- --staged`, `-- --dist`, `-- --history`) |
| `npm run checkpoint` | `save "<label>"`, `list`, `restore <id>` (restoring never deletes anything) |
| `npm run fund:devnet` | Gets a little devnet test SOL (never automates the web faucet) |
| `npm run cost -- --cluster devnet` | What putting the game on a network would cost, read live |
| `npm run share` | Puts the game on devnet (`-- --dry-run` first) |
| `npm run explain` | Explains an error in plain words (pipe the error into it) |
| `node scripts/secret-set.mjs NAME` | For you, in your own terminal: stores a secret without showing it |

## Where things live

| Path | What |
|---|---|
| `GAME.md` | The game's idea, milestone and decisions |
| `AUTHORITY.md` | What lives on the chain, who decides each thing, and who can change it |
| `ASSETS.md` | Where every picture or sound came from, and its licence |
| `programs/turn_duel/` | The rulebook on the chain (Rust, Anchor) and its tests |
| `src/kernel/` | The only code that talks to Solana |
| `src/rules/`, `src/game/`, `src/ui/`, `src/modes/` | Practice rules, the board, the screens, the game modes |
| `prebuilt/` | The shipped program, so you can play on the local chain without installing Rust |
| `.keys/` | Local and devnet keys. Ignored by git. Never share or paste these. |

## Safety

- Keys stay in `.keys/` and are only ever passed by path. Never paste a key or seed phrase anywhere.
- There is no mainnet in this version. Mainnet will be a script only you run, in your own terminal.
- The commit hook (`.githooks/pre-commit`) blocks commits that contain keys or keyed RPC URLs.

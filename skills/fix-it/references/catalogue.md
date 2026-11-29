# The error catalogue: errors.json, fixtures and tests

Read this before you add or edit an entry, a pattern or a fixture in `errors.json`, and before you
change `explain-error.mjs`.

## What ships where

- `errors.json` and `explain-error.mjs` live in this skill's folder. new-game copies both into every new
  game's `scripts/` folder, so a game keeps working without the plugin. Games keep the copy they were
  made with; a change here reaches new games only.
- `fixtures/` and `test/` stay in the package. They prove every entry against a real output.
- The explainer is plain Node with no dependencies (the Node minimum is in stack.json). It reads
  `errors.json` from its own folder, never prints the text it was given, exits 0 on a match, 3 when
  nothing matched and 2 when there was nothing to read.

## The format

`errors.json` is `{ "about": "...", "entries": [ ... ] }`. Each entry:

| Field | What it holds |
|---|---|
| `id` | kebab-case name, the same as its fixture file name |
| `match` | JavaScript regular expressions as strings, tested case-insensitively and per line (`im` flags) |
| `sentence` | one plain sentence a beginner understands, in game terms |
| `cause` | why it happens, in two or three short sentences |
| `fixId` | the action, kebab-case; reuse an existing one when the action is the same |
| `autoFix` | `true` when the first step is safe, local and reversible (the auto-fix policy) |
| `steps` | one to eight plain steps; commands in backticks; consent steps start with "Ask first:" |
| `provenance` | `captured` (a real output you produced) or `upstream-source` (exact text from source code) |
| `source` | the command you ran, or the URL of the source line at a tag or commit |

`--json` prints the matched entry with three more keys: `matched`, `alsoMatched` (other entries that
matched, in order) and `details` (an error name, number and message found in the log or the IDL).

## Order is priority

Entries are tried top to bottom and the first one with any matching pattern wins. Keep this order:
guards first (their messages quote the words they block), then problems that cause other errors (a
full disk, the file-watcher limit), wallets and networks, chain errors with exact codes, the local
servers and chain, the build toolchain, the computer and npm, and the generic
`anchor-custom-error` last. Put a root cause above what it causes: a missing Surfpool sits above
"connection refused", because one leads to the other.

## Writing patterns

- Anchor each pattern on text the tool really prints, copied exactly. Escape regular expression
  characters, and use `.` for a backtick.
- Cover each form the same error takes: the human text (`Blockhash not found`), the RPC JSON name
  (`BlockhashNotFound`), kit's code name and its production form (`Solana error #<number>;`), Anchor's
  log line (`Error Number: <n>`) and the hex custom code (`custom program error: 0x<hex>\b`).
- Keep gaps bounded (`[^\n]{0,120}`), never `.*` across lines, and never nested repeats such as
  `(a+)+`: a long log must not make the explainer hang.
- A pattern must never match empty text or a normal success message; the tests check both.
- Be specific: `command not found: git(?![\w-])` and not `git`, so `cargo-build-sbf` doesn't count as
  `cargo`.

## Writing the words

- **sentence:** one sentence, at most 220 characters, ending with a full stop. Say "rulebook" for a
  program, "save slot" for an account, "saved move" for a transaction, "player key" or "wallet app" for
  a wallet. Jargon (lamports, PDA, CPI, IDL, RPC, blockhash, keypair, devnet, mainnet, PATH, CLI and
  the rest of the test's list) needs a plain gloss in brackets right after it, or should be left out.
- **cause:** plain, and dated when it can change ("since 15 Sep 2026, per solana.com's upgrade notes").
  No hardcoded network numbers: name the live call instead (`lastValidBlockHeight` from
  `getLatestBlockhash`, `getMinimumBalanceForRentExemption` through `npm run cost`).
- **steps:** what to do, in order. No version numbers: point at stack.json (`toolchain.anchor.pinned`).
  The first step of an `autoFix: true` entry must be safe without a yes. Any install, sign-in, spend or
  settings change starts with "Ask first:". Never recommend a shortcut that weakens safety (`sudo npm`,
  `--force`, `--legacy-peer-deps`, `init_if_needed`, editing guards or tests) except to say not to.
- A new `fixId` gets a row in `references/auto-fix-policy.md`; the tests check that every fix id is
  documented there.

## Fixtures

Every entry has `fixtures/<id>.txt`, and the tests check that the entry matches it and wins it.

**Captured** fixtures are real output from a command that fails harmlessly:
- run it in a scratch folder outside the repo, offline where possible (`npm --offline`, `cargo --offline`);
- never against mainnet, never with real keys, never reading `~/.config/solana` or `.keys/`, never
  requesting airdrops or deploying; read-only devnet calls such as `simulateTransaction` with
  `sigVerify: false` are fine;
- no installs and no downloads of tools; set `NO_DNA=1` for the Anchor CLI;
- when you strip PATH to show a missing tool, start the shell without its startup files
  (`zsh -f`, `bash --noprofile --norc`) and call the old tool by its full path. A startup file can put a
  version manager back on PATH, and some version managers install things by themselves (that is how the
  `anchor-toolchain-404` fixture was caught);
- replace local paths before saving: the home folder with `~`, scratch folders with `/tmp/fixture`;
- put the exact command and the date in `source`.

**Upstream-source** fixtures are the exact message text from the source line in `source`: a URL pinned
to a tag or commit, with line numbers. Values the program fills in at run time (addresses, amounts,
paths) use clearly made-up samples.

## Tests

Run `node --test skills/fix-it/test/*.test.mjs` after every change. The tests check:
- the shape of every entry, 25 to 35 entries, unique ids, and that every pattern compiles;
- that every entry has a fixture, matches it and wins it, and that fixtures hold no local paths;
- a list of mixed logs where several entries could match, so the right one wins;
- the command line: stdin, `--file`, `--text`, `--json`, `--list`, exit codes 0, 2 and 3, and that the
  input is never printed back;
- that it works from a game's `scripts/` folder and reads the game's IDL;
- plain words: one sentence, game terms, glossed jargon, no versions, no unsafe shortcuts, and
  "Ask first:" on every install, sign-in or spend.

Then run `node tools/lint-skills.mjs` for the Markdown rules.

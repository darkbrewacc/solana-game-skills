# Launch readiness: what the check means

Read this when someone asks whether the game is ready for mainnet, or before you run
`npm run check -- --readiness`. Mainnet is Solana's real network, where SOL is real money.

## What the check is

- Read-only. It reads the repo, `.solana-game/lock.json`, `.solana-game/last-check.json` and the build
  output, and may make read-only RPC calls. It never deploys, never signs and needs no keys.
- It reports each item as ready or missing, and writes `.solana-game/last-check.json` with mode
  `readiness`.
- In v0.1 there is no mainnet path at all, so the result is a to-do list for later, never a go-ahead.
  Even when every item is ready, Claude doesn't deploy: v0.2 plans to have the human run a script in their own
  terminal (`custody.md`).

## The eight items (template `SPEC.md` §8)

| Item | In game terms | Why it matters | What to do in v0.1 |
|---|---|---|---|
| Own program id | The game's rulebook lives at its own address, not the template's | Nobody holds a key for the template's address, and players' clients trust whatever sits at the game's address, so the game needs one whose upgrade authority the human controls | `npm run share` made a devnet id. Mainnet gets a separate one that the human creates in their own terminal; only its public key enters the repo |
| Verifiable build plan | Anyone can rebuild the program from the source and get the same fingerprint (hash) | Players and reviewers can check the program on chain is the code that was reviewed | Note the plan in `GAME.md`. The verifiable-build script is planned for v0.2; no vendor skill covers it as of 2026-11-30, so read the verifier's own docs |
| Upgrade authority plan | Who can replace the rulebook after launch | Whoever holds that key can change every rule, or take the program over | Write it down: a hardware wallet or the human's own wallet first, then a multisig (`custody.md`). Record it in `AUTHORITY.md` |
| Audit | An independent review of the program | Bugs on mainnet can lock or lose real value | The v0.1 security check (`game-security` lite) is not an audit. The read-only auditor and `AUDIT.md` are planned for v0.2; programs that will hold value need a professional audit. Never write "audited" without a link to the audit |
| RPC proxy | A keyed RPC lives on a server, never in the browser | A key in the bundle is public, and a leaked key can be abused or rotated out from under every server using it | Keep the public devnet RPC for now. The proxy function is planned for v0.2 (`game-client`, kernel reference) |
| No keys in the repo | No key file, seed phrase or keyed URL anywhere in git history | A key in history is a leaked key, even if it was deleted later | `npm run scan -- --history` before any repo goes public. Anything found: `/solana-games:incident` |
| Burner left out of production builds | A mainnet build contains no guest-burner code | Burners keep keys in browser storage, which is only acceptable for test money | `npm run scan -- --dist` checks the build |
| Devnet soak | The game has run on devnet with real people and no stuck matches | Real players find what bots miss | Keep the devnet link up, play with friends, and record finished matches and any stuck ones in `GAME.md` |

The check reports how long the game has run on devnet. How long is long enough is a decision for the
human and their reviewer; don't invent a number.

## What else a mainnet launch will need (planned for v0.2 and later)

- `security.txt` with a real contact. The template ships a marked slot ("Contact to confirm"), never a
  made-up address.
- A risk page for players, generated from `AUTHORITY.md` and a live fee and rent estimate. It says
  honestly what players can lose (at least fees, and rent deposits until their matches close), never
  "nothing".
- The wallet domain-review checklist and a custom domain (`hosting.md`).
- Store and platform rules for any store build (`game-architect`).
- Monitoring that alerts when the upgrade authority changes (authority-watch, planned for v0.2).
- An incident plan the human has rehearsed on devnet (`/solana-games:incident`).
- Launch copy with no invented proof: no made-up stats, testimonials, user counts, guarantees or prices.
- Until sponsored fees and embedded wallets arrive in later releases, every mainnet player needs their
  own wallet and a little SOL for fees and refundable rent. Say so plainly in the launch copy.
- `GAME.md` keeps `money: none`. A game that moves value waits for the modules that fence it
  (`game-economy`).

## Explaining a result

For each missing item, one sentence each: what it is, why it matters, and which release brings the
tool for it. For example: "Upgrade authority plan: missing. It decides who can change your rules after
launch; write down that a hardware wallet holds it first and a multisig later. The deploy script that
moves it is planned for v0.2."

Close with what the human can do today: keep the devnet link running, play with friends, and fix the
items that need no new tooling (keys, scan, plans in `GAME.md` and `AUTHORITY.md`).

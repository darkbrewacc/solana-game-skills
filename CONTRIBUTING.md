# Contributing

Thanks for helping. solana-game-skills is a community project for people with a game idea and no
blockchain experience. It is not affiliated with the Solana Foundation, Anza or Anthropic.

Every change is judged by one question: does it make the path from an idea to a safe, working game
shorter or safer for a beginner?

## Start here

1. **[docs/architecture.md](docs/architecture.md)** is the contract between the skills, commands,
   guards, scripts, template and evals: names, folder layout, script contracts, shared file formats
   and the house rules block. If your change alters any of it, update architecture.md in the same pull
   request.
2. **[docs/contributing-skills.md](docs/contributing-skills.md)** before you write or edit a skill.
3. **[SPEC.md](skills/solana-game/templates/turn-duel/SPEC.md)** before you touch the starter game.
4. **[AGENTS.md](AGENTS.md)** if an AI agent is doing the work.

## The lesson-test rule

Every lesson becomes a check: a test, a guard rule, an `errors.json` entry or an eval case. A lesson
that lives only in prose gets forgotten the next time a model or a toolchain changes.

| The lesson is about | Encode it as |
|---|---|
| An error a beginner hits | An entry in `skills/fix-it/errors.json`, tested against a captured real output |
| A broken machine setup | A `traps` entry in `skills/solana-game/stack.json` that doctor detects, with a fixture |
| Something Claude must never do | A guard rule with allow and deny cases in the guard tests, or a must-refuse eval case |
| A game or program rule | A test in the template; security tests go in `programs/turn_duel/tests/security.rs` and `tests/security/MANIFEST.json` |
| A design decision Claude should make | An eval case in `evals/` |

To add one:

1. Open a **New lesson** issue: what happened, when, what fixed it.
2. Pick the check from the table and write it in the same pull request as any fix.
3. Say in the pull request which check encodes the lesson.
4. If the lesson belongs to a module that hasn't shipped (economy, real-time, assets, mainnet), the
   skills fence that feature until it does: they say so, explain why in one sentence and offer the safe
   option.
5. Describe lessons from private projects generically, for example "a creature-collector whose save
   endpoint trusted the client". Never name the project or the people.

## The template contract

The starter game, `skills/solana-game/templates/turn-duel/`, follows SPEC.md and sections 4, 5 and 7a
of architecture.md. The acceptance list at the end of SPEC.md must keep passing.

- The rules live in three places that always change together: `programs/turn_duel/src/rules.rs`,
  `src/rules/` and `tests/vectors/rules.json`.
- Security tests can be added, never deleted, skipped or loosened. `check` fails when their count
  drops below the baseline in `tests/security/MANIFEST.json`.
- Only `src/kernel/` imports `@solana/*` or `src/generated/`.
- The client dependency tree has no `@solana/web3.js` 1.x and no `@anchor-lang/core`.
- Nothing of value moves: transaction fees and refundable account deposits only.
- Art is drawn in code. Any asset added later needs an `ASSETS.md` entry with its source, license and
  author or tool.
- The template's exact pins match stack.json; CI checks that they agree.
- Prebuilt binaries are rebuilt with the pinned toolchain, and `prebuilt/SHA256SUMS` and
  `prebuilt/BUILD-INFO.json` are updated with them.

## Skill rules

The full rules are in [docs/contributing-skills.md](docs/contributing-skills.md);
`node tools/lint-skills.mjs` checks the ones a script can check. In short:

- The frontmatter `name` matches the folder name. The `description` is at most 300 characters, in the
  words a user would say.
- The house rules block from architecture.md section 8 sits, word for word, within the first 40 lines.
- `SKILL.md` stays under 250 lines. Detail goes in `references/`, with an exact "read this when"
  pointer for each file.
- No version numbers (`x.y.z`) anywhere in `skills/**/*.md`, code samples included. Write "the pinned
  version in stack.json".
- No hardcoded network facts (slot time, finality, blockhash lifetime, fees, rent). Point to
  [docs/network-facts.md](docs/network-facts.md) and the live RPC call.
- Defer to vendor skills for general APIs and name them: the Solana Foundation's solana-dev-skill, and
  the MagicBlock, Metaplex and Solana Mobile skills. Never copy their docs. Every skill still works
  without them, using the fallback cards in `skills/solana-game/cards/`.
- Date anything that can change: "as of 2026-11-29, per <source>".
- Value-moving features stay fenced until their module ships.
- Agents running the Anchor CLI set `NO_DNA=1`.

## How stacks change

`skills/solana-game/stack.json` is the only place versions live. Skills point to it, templates pin
exact versions that match it, and [docs/versions.md](docs/versions.md) is generated from it.

**The 14-day rule.** A release joins the stack only when it is at least 14 days old and CI is green on
it. Security fixes are the only exception. Any other exception goes in `policy.exceptions` with its
reason and when to remove it (the first stack has one, for Surfpool).

To change the stack:

1. Edit stack.json: the versions, the `checked` date and any notes. Update `avoid`,
   `knownCompromised` and `traps` when they change too.
2. Update the template's exact pins to match (`package.json` and its lockfile, `Cargo.toml`,
   `Anchor.toml`, `rust-toolchain.toml`).
3. Rebuild the prebuilt program if the Anchor, Solana or platform-tools version changed.
4. Regenerate the versions page with `npm run gen:versions` (it runs `node tools/gen-versions.mjs`).
   Never edit `docs/versions.md` by hand.
5. Add a line to [CHANGELOG.md](CHANGELOG.md).

When sources disagree, trust them in this order: the game's `.solana-game/lock.json`, then stack.json,
then vendor skills, then model memory. Games never upgrade by themselves; they keep the stack they were
created with.

Facts that change with time each have one home, with a source and a date:

- **Network facts** (slot time, fees, rent): `docs/network-facts.md` and the `timeFacts` list in
  stack.json.
- **Store rules:** `skills/game-architect/references/store-rules.md`. Each entry is dated, and
  `skills/game-architect/scripts/check-store-rules.mjs` flags any entry past its re-check date.
- **Vendor facts:** the vendor's `profiles` entry in stack.json and the owning skill's reference, for
  example `skills/realtime/references/magicblock-facts.md`.

## Run the checks locally

You need Node 22.20 or later and git. No global installs.

```sh
npm test                         # script and guard tests (node --test, no network calls)
node tools/lint-skills.mjs       # the skill rules
node tools/gen-versions.mjs && git diff --exit-code docs/versions.md   # versions page is current
claude plugin validate .         # plugin and marketplace manifests (Claude Code CLI)
```

If you changed the starter game, check it the way users get it, in a fresh game made by `new-game`
(it runs `npm ci` for you):

```sh
node skills/solana-game/scripts/new-game.mjs --name check-duel --dir "$(mktemp -d)/check-duel"
cd <the folder it printed>
npm run check -- --full
```

The full check runs the Rust tests only when the toolchain is installed; without it, the report says
they were skipped. Evals (`evals/`, run with `claude plugin eval`) spend model credits, so maintainers
run them within a set budget. You don't need to run them for a pull request.

## Safety rules for contributors

- Never commit keys, seed phrases, `.env` files or RPC URLs with API keys. A test that needs a key
  generates a throwaway one at run time, in a temporary folder.
- Never run anything against mainnet. Use LiteSVM, the local test chain or devnet.
- Never automate faucet.solana.com.
- Guards make no network calls and have no dependencies. They answer "deny", never "ask", for anything
  that must hold, and the wrapper keeps failing closed for sensitive input when node can't run.
- Never weaken a guard, or delete, skip or loosen a security test, to get a green result. Fix the code.
- Every change to hook or guard code gets a line in CHANGELOG.md, so people can review what runs on
  their machine before they update.

## Not affiliated, original, honest

- **Not affiliated.** The README and plugin description carry the line "Community project, not
  affiliated with the Solana Foundation, Anza or Anthropic." No "official" wording, and no Solana
  Foundation, Anza, Anthropic or vendor logos, gradients or brand fonts.
- **Original IP.** Templates and examples are genre archetypes with original names and art. A request
  to copy a named game becomes an original take. Never use another company's names, logos or art in a
  template or example.
- **Every asset has a license entry** in the game's `ASSETS.md`: source, license, author or tool.
- **No invented proof.** No stats, testimonials, user counts, guarantees or prices that nobody
  supplied. Leave a visible marked slot such as "Price to confirm". Public numbers come from eval or CI
  output with date, model and version, or the README says "not yet measured".
- **Dated facts.** Anything that can change carries a date and a source. Facts in
  [docs/famous-games.md](docs/famous-games.md) come from a fact-check and keep their dates and sources.
  Each source is linked; one the fact-check named without a link is marked "(link to confirm)" until
  someone adds the link. Cite public sources by name, never by an id from research notes that aren't
  in this repository.
- **Privacy.** No personal names or email addresses in files. The copyright holder is "solana-game-skills
  contributors".

## Pull requests and issues

- Keep each pull request to one topic, and fill in the checklist in the pull request template.
- Use the **Bug report** or **New lesson** issue forms. Security problems go through a private advisory,
  as [SECURITY.md](SECURITY.md) explains.
- Be kind. Many people here are building their first game.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).

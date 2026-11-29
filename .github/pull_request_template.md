## What this changes

<!-- One or two sentences. Link the issue if there is one. -->

## Lesson → check

Every lesson becomes a check. If this pull request encodes a lesson, which kind of check is it?

- [ ] A test
- [ ] A guard rule, with allow and deny cases
- [ ] An `errors.json` entry, tested against a captured real output
- [ ] An eval case
- [ ] A doctor trap, with a fixture
- [ ] No lesson in this change

The lesson and its check: <!-- e.g. "anchor build fetched an installer that returned 404" -> trap `anchor-toolchain-404` + fixture -->

## Checklist

- [ ] I read `docs/architecture.md`, and updated it here if I changed a name, path, script contract,
      guard or shared file format.
- [ ] No version numbers (`x.y.z`) in `skills/**/*.md`. Versions live only in
      `skills/solana-game/stack.json`, and `docs/versions.md` is regenerated, never edited by hand.
- [ ] No hardcoded network facts (slot time, finality, blockhash lifetime, fees, rent) in skills or
      templates; they point to `docs/network-facts.md` and the live RPC call.
- [ ] Skills follow `docs/contributing-skills.md`: `name` matches the folder, description at most
      300 characters, house rules block word for word in the first 40 lines, `SKILL.md` under 250 lines.
- [ ] No guard weakened, and no security test deleted, skipped or loosened.
- [ ] If hook or guard code changed, `CHANGELOG.md` has a line for it.
- [ ] No keys, seed phrases, `.env` files or keyed RPC URLs. Nothing was run against mainnet, and
      faucet.solana.com was not automated.
- [ ] No invented proof, original names and art only, no vendor logos or "official" wording, and no
      personal names or email addresses.

## Tests run

<!-- Paste the commands and what passed. Say what you couldn't run, and why. -->

- [ ] `npm test` (the script and guard tests, run with `node --test`)
- [ ] `node tools/lint-skills.mjs`
- [ ] `node tools/gen-versions.mjs` leaves `docs/versions.md` unchanged (or the regenerated file is
      part of a stack change in this pull request)
- [ ] `claude plugin validate .`
- [ ] If the starter game changed: a fresh game made by `new-game.mjs` passes `npm run check -- --full`

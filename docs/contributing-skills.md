# Writing a skill for this package

Every skill follows these rules. `node tools/lint-skills.mjs` checks the ones a script can check.

## Shape

```markdown
---
name: game-programs
description: <one or two sentences, at most 300 characters: what it does and when to use it, in the words a user would say>
---

# <Title>

<One paragraph: what this skill is for, in plain words.>

## House rules (always on)
<the block from docs/architecture.md §8, verbatim>

## When to use / when not to
## <The steps or rules, in the order you'd apply them>
## Hand-offs (which skill or vendor skill takes over, and when)
```

- `name` matches the folder name. Model-invocable skills only: commands live in `commands/`.
- The house rules block sits within the first 40 lines.
- Keep `SKILL.md` under 250 lines. Put detail in `references/<topic>.md` and say exactly when to read
  each file ("Read `references/commit-reveal.md` before writing hidden-move code").
- Descriptions are always loaded, so they cost tokens in every session. Keep each to one or two
  sentences, and the whole package's always-on listing under 900 tokens (`claude plugin details`).

## Content rules

1. **Plain language.** The reader may never have written code. Explain each concept in game terms the
   first time it appears (wallet = player key, transaction = a saved move, program = the rulebook on the
   chain, account = a save slot), then use the normal word.
2. **No version numbers in prose or code samples.** Say "the pinned version in `stack.json`". Scripts
   read `stack.json`. The lint rejects `x.y.z` patterns in `skills/**/*.md`.
3. **No hardcoded network facts.** Slot time, finality, blockhash lifetime, fees and rent change. Point to
   `docs/network-facts.md` for context and to the live RPC call for the value.
4. **Defer to vendor skills.** Our skills own the game layer. For general Anchor, kit, Codama, LiteSVM,
   Surfpool, Pinocchio, Kora and security checklists, defer to the Solana Foundation's solana-dev-skill;
   for rollups to MagicBlock's; for NFTs to Metaplex's; for mobile to Solana Mobile's. Name the vendor
   skill and what to ask it. Never copy their API docs. Every skill still works when they are absent,
   using the fallback cards in `skills/solana-game/cards/`.
5. **Date anything that can change** (store rules, vendor status, validator versions): "as of
   2026-11-29, per <source>". Facts from `research/` that the fact-check marked corrected use the
   corrected wording.
6. **No invented proof.** No stats, testimonials, user counts, guarantees, prices or trial terms that
   were not supplied. Leave a visible marked slot such as "Price to confirm".
7. **Original IP.** Templates and examples are genre archetypes with new names. Never use another
   company's logo, name or art.
8. **Value-moving features are fenced.** A skill whose module has not shipped says so, explains why in
   one sentence, and offers the safe option. It never improvises code that moves value.
9. **Every lesson becomes a check where possible**: a test, a guard rule, an errors.json entry or an
   eval case. Say which in the pull request.
10. **Agents running the Anchor CLI set `NO_DNA=1`.**

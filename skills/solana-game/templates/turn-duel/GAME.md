# {{name}}

- **Idea:** {{idea}}
- **Template:** turn-duel (architecture A: every move is saved on the chain, no server)
- **money:** none
- **Milestone:** practice

`money: none` means the game moves no real value: no tokens, no SOL prizes, no paid entry, no paid
random items. `npm run check -- --full` fails if code that moves value appears while this says none.
Changing it is a big decision: ask the game-economy skill first.

## Milestones

1. **practice**: playable in the browser with no blockchain.
2. **local-chain**: moves saved on the local test chain (fake money).
3. **your-rules**: you changed a real rule, and the checks pass.
4. **devnet-share**: friends can play from a devnet link (test money).
5. **launch-readiness**: the read-only launch list (`npm run check -- --readiness`).

## Decisions

| Date | Decision | Why |
|---|---|---|
| | | |

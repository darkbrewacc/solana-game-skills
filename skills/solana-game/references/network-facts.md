# Solana network facts for game builders

Read this before you mention a slot time, finality, a blockhash lifetime, a fee, a compute limit, a
transaction size or rent, and before you write code or copy that depends on one. Every skill in this
package points here; from another skill's folder the path is `../solana-game/references/network-facts.md`.
The same dated values, each with its source and live call, are in `stack.json` `timeFacts`, and every
game carries a copy in `.solana-game/stack.json`.

Checked on 2026-11-29 against Solana Foundation docs, SIMDs, Agave source and live mainnet reads.

**The rule:** never hardcode these numbers in a game, and never promise them to players. Several
changed during 2026 and more changes are planned. Each row says how to read the value live.

| Fact | Value on 2026-11-29 | Read it live |
|---|---|---|
| Slot time | Target **200 ms** since 9 Oct 2026. It stepped down from 400 ms in four 50 ms steps (21 Aug, 28 Aug, 18 Sep and 9 Oct 2026; SIMD-0525). Real slots run a little over target: about **213 ms** on average over 28–29 Nov 2026. | `getRecentPerformanceSamples` |
| Finality | Alpenglow consensus has been live since **21 Oct 2026** (from slot 459,653,000). About 150 ms is the *design target*, not a measurement: an independent 24-hour sample after launch measured a **median of about 404 ms** (p90 579 ms, p99 765 ms). "Confirmed" and "finalized" are now the same state. | Measure it in your own game; never promise players a number |
| Blockhash lifetime | **150 blocks** (`lastValidBlockHeight` is the blockhash's height plus 150; skipped slots don't count). That is about 30 s at the 200 ms target and about 32 s at the measured average, down from about 60 s at 400 ms slots. | `lastValidBlockHeight` from `getLatestBlockhash` |
| Base fee | **5,000 lamports per signature**: half is burned, half goes to the block producer | `getFeeForMessage` |
| Priority fee | Legacy and version 0 transactions: a compute-unit price in micro-lamports times the **requested** compute-unit limit (not the units used), rounded up. Version 1 transactions: a **flat lamport total** set in the message config. | `getRecentPrioritizationFees`, or the RPC provider's fee estimate |
| Failed transactions | A transaction that lands and then fails while loading accounts or running **still pays** its fee. One rejected before fees are taken (an expired blockhash, a fee payer that can't cover the fee) pays nothing. | — |
| Compute | At most **1,400,000 compute units** per transaction. A legacy or version 0 transaction with no limit set gets 200,000 per top-level instruction that isn't a builtin plus 3,000 per builtin, capped at the maximum. **Version 1 transactions ignore ComputeBudget instructions: their limit lives in the message config and defaults to 0 if unset**, so always set it. | `simulateTransaction` → `unitsConsumed` |
| Transaction size | Legacy and version 0: 1,232 bytes. Version 1: up to **4,096 bytes**. The larger size is defined in SIMD-0296 and delivered through the version 1 format (SIMD-0385), live on mainnet since 15 Sep 2026. | — |
| Rent | **(128 + data bytes) × 5,080 lamports** since 11 Sep 2026; an empty account costs 650,240 lamports (0.00065024 SOL). SIMD-0194 changed the formula on 19 Mar 2026, SIMD-0437 cut the price on 3 Sep and 11 Sep 2026, and further cuts are planned but not yet active. Closing an account returns its rent. | `getMinimumBalanceForRentExemption`, or the Rent sysvar on chain |

## What this means for a game

- **Turn-based games on the base layer are comfortable.** Plan the screen around the confirmation time
  you measure in your own game, not the 150 ms design target; the independent sample above had a
  median of about 404 ms.
- **Real-time games still need a rollup or an off-chain loop.** Even with 200 ms slots, a fee on every
  move and fully public state make many updates a second impractical on the base layer.
- **Always set a compute-unit limit**, sized from a simulation plus a margin, and on version 1
  transactions set it in the message config. The game's kernel does this (`game-client`).
- **Cost estimates read rent live.** Rent per byte fell about 27% in September 2026 and more cuts are
  planned, so `npm run cost` reads it every time.
- **Blockhashes expire in about half a minute at current slot times.** Fetch a fresh one right before
  the wallet opens, and fetch again if the player takes a long time to approve.
- **Deadlines use the on-chain clock's unix time, never a count of slots**, because slot time changed
  during 2026 and may change again (`game-programs`' `references/timeouts.md`).

## Sources

- Slot times: [Solana upgrades: reduced slot times](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/reduced-slot-times.mdx), [SIMD-0525](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0525-reduce-slot-times.md)
- Alpenglow: [Solana upgrades: Alpenglow](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/alpenglow.mdx), [SIMD-0384](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0384-alpenglow-migration.md), [crypto.news on measured finality](https://crypto.news/solanas-faster-finality-is-live-what-changes-for-users/)
- Fees: [fee structure](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/fees/fee-structure.mdx), [transaction pipeline](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/transactions/transaction-pipeline.mdx), [SIMD-0191](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0191-enable-transaction-loading-failure-fees.md)
- Compute and version 1 transactions: [compute budget](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/fees/compute-budget.mdx), [SIMD-0385](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md)
- Transaction size: [Solana upgrades: larger transaction sizes](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/larger-transaction-sizes.mdx), [SIMD-0296](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0296-larger-transactions.md)
- Rent: [Solana upgrades: reduced rent](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/reduced-rent.mdx), [SIMD-0437](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0437-incremental-rent-reduction.md), [SIMD-0194](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0194-deprecate-rent-exemption-threshold.md)

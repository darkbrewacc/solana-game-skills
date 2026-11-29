# Solana network facts for game builders

Checked on 2026-11-29 against Solana Foundation docs, SIMDs, Agave source and live mainnet reads.

**The rule:** never hardcode these numbers in a game. Several changed during 2026, and more changes are
planned. Each row says how to read the value live. Skills and templates in this repo follow that rule.

| Fact | Value on 2026-11-29 | Read it live |
|---|---|---|
| Slot time | Target **200 ms** since 9 Oct 2026. It stepped down from 400 ms in four 50 ms steps (21 Aug, 28 Aug, 18 Sep, 9 Oct; SIMD-0525). Measured average was about **213 ms** on 28–29 Nov. | `getRecentPerformanceSamples` |
| Finality | Alpenglow consensus has been live since **21 Oct 2026** (from slot 459,653,000). About 150 ms is the *design target*. An independent 24-hour sample after launch measured a **median of about 404 ms** (p90 579 ms, p99 765 ms). "Confirmed" and "finalized" are now the same state. | Measure it in your own game; don't promise a number to players |
| Blockhash lifetime | **150 blocks**, about 30–32 seconds at current slot times (it was about 60 s at 400 ms slots) | `lastValidBlockHeight` from `getLatestBlockhash` |
| Base fee | **5,000 lamports per signature** (half burned, half to the block producer) | `getFeeForMessage` |
| Priority fee | Legacy and v0 transactions: a compute-unit price (micro-lamports) × the **requested** CU limit. v1 transactions: a **flat lamport total** set in the message config. | `getRecentPrioritizationFees`, or your RPC provider's fee estimate |
| Failed transactions | A transaction that lands and then fails while loading or executing **still pays** the fee. One rejected before fees are taken (expired blockhash, payer can't cover the fee) pays nothing. | — |
| Compute | Max **1.4M CU** per transaction. Legacy/v0 default: 200,000 CU per top-level non-builtin instruction plus 3,000 per builtin. **v1 transactions ignore ComputeBudget instructions; their CU limit lives in the message config and defaults to 0 if unset**, so always set it. | `simulateTransaction` → `unitsConsumed` |
| Transaction size | Legacy/v0: 1,232 bytes. v1: up to **4,096 bytes**. The limit comes from SIMD-0296 and arrives through SIMD-0385's v1 format, live since 15 Sep 2026. | — |
| Rent | **(128 + data bytes) × 5,080 lamports** since 11 Sep 2026. An empty account costs 650,240 lamports (0.00065024 SOL). SIMD-0194 changed the formula on 19 Mar 2026; SIMD-0437 cut the price on 3 Sep and 11 Sep, and more cuts are planned. | `getMinimumBalanceForRentExemption`, or the Rent sysvar on-chain |

## What this means for a game

- **Turn-based games on the base layer are comfortable.** A move lands in a fraction of a second, but plan
  your UI around the *measured* confirmation time (often 0.4–0.8 s), not the 150 ms headline.
- **Real-time games still need a rollup or an off-chain loop.** Even at 200 ms slots, a fee per move and
  public state make 30–60 updates a second impractical on the base layer.
- **Always set a compute-unit limit**, and on v1 transactions set it in the message config.
- **Cost estimates must read rent live.** Account rent fell about 27% in September 2026, and further
  cuts are planned but not yet activated (SIMD-0437 steps 3–5).
- **Blockhashes expire in about 30 seconds.** Fetch a fresh one right before asking the wallet to sign, and
  re-fetch if the player takes a long time to approve.

## Sources

- Slot times: [Solana upgrades: reduced slot times](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/reduced-slot-times.mdx), [SIMD-0525](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0525-reduce-slot-times.md)
- Alpenglow: [Solana upgrades: Alpenglow](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/alpenglow.mdx), [SIMD-0384](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0384-alpenglow-migration.md), [crypto.news on measured finality](https://crypto.news/solanas-faster-finality-is-live-what-changes-for-users/)
- Fees: [fee structure](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/fees/fee-structure.mdx), [transaction pipeline](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/transactions/transaction-pipeline.mdx), [SIMD-0191](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0191-enable-transaction-loading-failure-fees.md)
- Compute and v1 transactions: [compute budget](https://github.com/solana-foundation/solana-com/blob/main/apps/docs/content/docs/en/core/fees/compute-budget.mdx), [SIMD-0385](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md)
- Transaction size: [Solana upgrades: larger transaction sizes](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/larger-transaction-sizes.mdx) (it credits the 4,096-byte limit to SIMD-0296, carried by the v1 format), [SIMD-0296](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0296-larger-transactions.md), [SIMD-0385](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0385-transaction-v1.md)
- Rent: [Solana upgrades: reduced rent](https://github.com/solana-foundation/solana-com/blob/main/apps/media/content/upgrades/reduced-rent.mdx), [SIMD-0437](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0437-incremental-rent-reduction.md), [SIMD-0194](https://github.com/solana-foundation/solana-improvement-documents/blob/main/proposals/0194-deprecate-rent-exemption-threshold.md)

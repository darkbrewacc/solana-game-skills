# Kit client (fallback card)

Fallback card · stack 2026.11 · checked 2026-11-29 · written to match the turn-duel kernel (template
`SPEC.md` §5)

Use this card only when the Solana Foundation's solana-dev-skill isn't installed; it covers far more,
and its team keeps it current. Versions are the pinned ones in `stack.json` (`npm` section), never from
memory. In a game, all of this lives in `src/kernel/`, and the game's own kernel code and tests win
over this card. If the installed package's types disagree with a name here, trust the types and say so.

## Packages

- `@solana/kit`, plus the five plugins pinned by name in `stack.json`: `@solana/kit-plugin-rpc`,
  `-signer`, `-wallet`, `-litesvm` and `-instruction-plan`.
- Never: `@solana/web3.js` 1.x, `@anchor-lang/core` 1.x, `@coral-xyz/anchor`, the deprecated
  `@solana/kit-plugin-payer`, `@solana/kit-plugin-airdrop` and `@solana/kit-plugins`, framework-kit or
  gill (`avoid` in `stack.json` says why).

## RPC and the network check

Kit 8 has a plugin client: `createClient()` from `@solana/kit`, extended with `.use(...)` and the RPC
plugin from `@solana/kit-plugin-rpc` (its README, at the pinned version, lists the options). The plain
functions underneath still work and are enough for a fallback:

```ts
import { createSolanaRpc } from '@solana/kit';

const rpc = createSolanaRpc(rpcUrl); // never a keyed URL in the browser
const genesis = await rpc.getGenesisHash().send();
const { value: latest } = await rpc.getLatestBlockhash().send(); // { blockhash, lastValidBlockHeight }
```

Compare `genesis` with `clusters` in `stack.json`, and use the RPC host as a second signal: mainnet's
hash or a mainnet host means burners refuse and nothing sends. A local host with a hash that isn't
public is the local chain (Surfpool `--offline` makes a new one on every start).

## Signers

- Tests and bots: `await generateKeyPairSigner()` gives a throwaway signer for LiteSVM or the local
  chain.
- Burners: the kernel's burner module makes one per origin, keeps it in `localStorage`, funds it on the
  local chain, and refuses to load on mainnet. Change it only inside the kernel, with its tests.
- Wallets: the wallet plugin turns the Wallet Standard account the player picked into a signer the
  functions below accept. Check that the account's chains include the detected cluster
  (`solana:devnet`, for example) before sending.
- Local chain only, unlimited fake SOL:
  `await rpc.requestAirdrop(signer.address, lamports(2_000_000_000n)).send()` (the RPC plugin's
  `rpcAirdrop` does the same).

## A transaction message, version 0 written out

```ts
import {
  appendTransactionMessageInstructions,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
} from '@solana/kit';

const message = pipe(
  createTransactionMessage({ version: 0 }), // always explicit; v1 waits until tested wallets sign it
  (m) => setTransactionMessageFeePayerSigner(player, m),
  (m) => setTransactionMessageLifetimeUsingBlockhash(latest, m), // fetched right before signing
  (m) => appendTransactionMessageInstructions([placeIx], m),
);
```

## Simulate before send

```ts
import { compileTransaction, getBase64EncodedWireTransaction } from '@solana/kit';

const wire = getBase64EncodedWireTransaction(compileTransaction(message));
const { value: sim } = await rpc
  .simulateTransaction(wire, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true })
  .send();
// sim.err set: show the program's plain-English #[msg] and don't open the wallet.
// sim.unitsConsumed: the compute the move used.
```

Every transaction then gets a compute-unit limit sized from `unitsConsumed` plus a margin (this
skill's `references/network-facts.md` says why). The pinned `@solana/kit` has a helper for it,
`setTransactionMessageComputeUnitLimit(limit, message)` (checked against the pinned kit's types on
2026-11-30): on a version 0 message it adds the ComputeBudget instruction; version 1 messages ignore
those, so there it writes the limit into the message config, where an unset limit defaults to 0. Use
what the game's kernel already uses, and never install another package for it.

## Sign, send and confirm by polling

```ts
import {
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  signTransactionMessageWithSigners,
} from '@solana/kit';

// `message` now also carries its compute-unit limit (see above).
// Burner or test key: sign, then send through our own RPC.
const signed = await signTransactionMessageWithSigners(message);
const signature = getSignatureFromTransaction(signed);
await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64' }).send();

// Poll until confirmed, or until the blockhash can no longer land.
for (;;) {
  const { value: [status] } = await rpc.getSignatureStatuses([signature]).send();
  if (status?.err) throw new Error('The move failed on chain.');
  if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') break;
  if ((await rpc.getBlockHeight().send()) > latest.lastValidBlockHeight) {
    throw new Error('Expired. Rebuild with a fresh blockhash and try again.');
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
```

- A wallet that signs and sends by itself goes through `signAndSendTransactionMessageWithSigners`
  instead, which returns the signature bytes; the wallet plugin's README shows the details.
- TypeScript may ask for kit's transaction size assertion before sending; the kit README names it.
- Resending the same signed transaction is harmless. Building a new one for the same move is safe only
  after `lastValidBlockHeight` has passed.

## Readers

Every reader passes `maxSupportedTransactionVersion: 1` (from `stack.json` `transactions.read`):

```ts
const tx = await rpc
  .getTransaction(signature, { encoding: 'json', maxSupportedTransactionVersion: 1 })
  .send();
```

## The Codama client

- `npm run codegen` writes `src/generated/` from the program's IDL. Never hand-edit it. The renderer's
  config keeps `syncPackageJson: false` (`npmNotes` in `stack.json`), so codegen never rewrites the
  pinned `package.json`.
- Typical names (read `src/generated/` for the real ones): `TURN_DUEL_PROGRAM_ADDRESS`; instruction
  builders such as `getPlayInstruction(...)` and `getPlayInstructionAsync(...)` (the async one can work
  out PDA addresses from their seeds); account helpers such as `fetchMatch(rpc, address)`,
  `fetchMaybeMatch(...)` and `getMatchDecoder()`; error helpers such as `isTurnDuelError(...)` and
  constants such as `TURN_DUEL_ERROR__NOT_YOUR_TURN`.
- Some renderer versions keep error message text only in development builds. Keep a small
  player-facing map in the kernel, keyed by the generated error constants.
- Lobby lists use `getProgramAccounts` with `memcmp` filters on the account discriminator and the
  config address. Take offsets from the generated layout, never from hand-counted bytes.

## Always

- Version 0 written out; a fresh blockhash right before signing; simulate first; a compute-unit limit;
  confirm by polling; readers accept version 1.
- No keyed RPC URL in client code; no web3.js v1 outside a library's own adapter; no key or seed phrase
  ever logged or shown.

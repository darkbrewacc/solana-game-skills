// Get a little devnet SOL (test money) for your devnet game-master key, or for a public address.
//
//   npm run fund:devnet                        one airdrop request to devnet, then the other options
//   npm run fund:devnet -- --to <address>      the same, for a public address instead (for example
//                                              your own browser wallet, so you can fund friends)
//   npm run fund:devnet -- --dry-run           only show what it would do
//
// It never opens or automates faucet.solana.com: that page asks AI agents not to use it. The
// allowed routes are one devnet RPC airdrop (with a retry), devnet-pow (a proof-of-work faucet you
// install with cargo, asked first), or you opening the web faucet in your own browser.

import fs from 'node:fs';
import path from 'node:path';

import { ROOT, base58Decode, createKeypairFile, loadStack, parseFlags, publicKeyOfFile, rpcCall } from './lib/game.mjs';

const KEY = path.join(ROOT, '.keys', 'devnet', 'game-master.json');

async function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { sol: 'string', 'dry-run': 'boolean', rpc: 'string', to: 'string', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (flags.help) {
    console.log('Usage: npm run fund:devnet -- [--to <public address>] [--sol 1] [--dry-run]');
    return 0;
  }
  const stack = loadStack();
  const rpc = flags.rpc || stack?.clusters?.devnet?.publicRpc || 'https://api.devnet.solana.com';
  const devnetHash = stack?.clusters?.devnet?.genesisHash;
  const sol = Math.min(Number(flags.sol || 1), 2);

  const genesis = await rpcCall(rpc, 'getGenesisHash').catch(() => null);
  if (!genesis || genesis !== devnetHash) {
    console.log(`${new URL(rpc).host} is not devnet (its network id did not match), so nothing was requested.`);
    return 1;
  }
  let address;
  if (flags.to) {
    // A public address only: never a key file, never a secret.
    let bytes = null;
    try { bytes = base58Decode(flags.to); } catch { bytes = null; }
    if (!bytes || bytes.length !== 32) {
      console.log('--to needs a public address (32 bytes in base58), such as the one your browser wallet or the game shows.');
      return 2;
    }
    address = flags.to;
  } else if (fs.existsSync(KEY)) address = publicKeyOfFile(KEY);
  else if (flags['dry-run']) address = '(a new devnet game-master key would be made in .keys/devnet/)';
  else {
    address = createKeypairFile(KEY);
    console.log(`Made the devnet game-master key ${address} in .keys/devnet/ (never printed, never committed).`);
  }

  const plan = [
    `1. Ask devnet for ${sol} test SOL once (with one retry) for ${address}.`,
    '2. If devnet says no (it rate-limits), install and run devnet-pow, a proof-of-work faucet (needs Rust; I ask before installing).',
    `3. Or open https://faucet.solana.com in your own browser and paste ${address}. I never open it for you.`,
  ];
  if (flags['dry-run']) {
    console.log('Dry run. This is what npm run fund:devnet does:');
    for (const line of plan) console.log(`  ${line}`);
    return 0;
  }

  const before = BigInt((await rpcCall(rpc, 'getBalance', [address])).value);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const sig = await rpcCall(rpc, 'requestAirdrop', [address, Math.round(sol * 1e9)]);
      for (let i = 0; i < 40; i += 1) {
        await new Promise((r) => setTimeout(r, 1000));
        const now = BigInt((await rpcCall(rpc, 'getBalance', [address])).value);
        if (now > before) {
          console.log(`Got ${(Number(now - before) / 1e9).toFixed(2)} devnet SOL (test money). Balance: ${(Number(now) / 1e9).toFixed(2)}. Signature: ${sig}`);
          return 0;
        }
      }
    } catch (err) {
      if (attempt === 2) console.log(`Devnet said no: ${err.message}`);
      else await new Promise((r) => setTimeout(r, 4000));
    }
  }
  console.log('The devnet airdrop did not arrive. Two other ways:');
  for (const line of plan.slice(1)) console.log(`  ${line}`);
  console.log('Run npm run fund:devnet again later to check the balance.');
  return 1;
}

process.exitCode = await main();

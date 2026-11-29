// What it would cost to put this game on a network, read live. Read-only: it never sends anything.
//
//   npm run cost -- --cluster devnet        (local | devnet | mainnet)
//   add --json for machine output
//
// It reads rent from the network right now (rent changed twice in 2026 and may change again) for
// the program, the temporary deploy buffer and the game's accounts, plus transaction fees with a
// margin. On mainnet, rent is a refundable deposit, but you need the SOL up front.

import fs from 'node:fs';

import { findProgramBinary } from './lib/program-binary.mjs';
import { ROOT, loadStack, parseFlags, readRun, rpcCall } from './lib/game.mjs';

const LAMPORTS = 1_000_000_000;
// Fixed account sizes from programs/turn_duel/src/state.rs (8-byte discriminator included).
const ACCOUNT_SIZES = {
  settings: 8 + 32 + (4 + 32) + 1 + 1 + 1 + 4 + 4 + 1 + 1 + 1, // 90 bytes
  playerStats: 8 + 32 + 32 + 4 + 4 + 4 + 1, // 85 bytes
  match: 8 + 32 + 8 + 32 + 32 + 64 + 1 + 1 + 1 + 4 + 4 + 1 + 1 + 2 + 8 + 2 + 32 + 32 + 33 + 33 + 8 + 1, // 340 bytes
};

async function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { cluster: 'string', rpc: 'string', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (flags.help) {
    console.log('Usage: npm run cost -- --cluster local|devnet|mainnet [--rpc <url>] [--json]');
    return 0;
  }
  const stack = loadStack();
  const cluster = flags.cluster || 'devnet';
  let rpc = flags.rpc;
  if (!rpc) {
    if (cluster === 'local') rpc = readRun().chain?.rpcUrl;
    else rpc = stack?.clusters?.[cluster]?.publicRpc;
  }
  if (!rpc) {
    console.log(cluster === 'local' ? 'The local chain is not running. Start it with npm run chain.' : `Unknown cluster "${cluster}". Use local, devnet or mainnet.`);
    return 2;
  }
  const binary = findProgramBinary(ROOT);
  const soBytes = fs.statSync(binary.path).size;

  const rent = async (bytes) => BigInt(await rpcCall(rpc, 'getMinimumBalanceForRentExemption', [bytes]));
  try {
    const programData = await rent(45 + soBytes);
    const programAccount = await rent(36);
    const buffer = await rent(37 + soBytes);
    const settings = await rent(ACCOUNT_SIZES.settings);
    const stats = await rent(ACCOUNT_SIZES.playerStats);
    const match = await rent(ACCOUNT_SIZES.match);
    // Deploying writes the program in chunks of about 1,000 bytes, one signature each, 5,000
    // lamports per signature as of 2026-11-29 (docs/network-facts.md); priority fees are extra.
    const writes = Math.ceil(soBytes / 1000) + 10;
    const fees = BigInt(writes * 5000);
    const deployTotal = programData + programAccount + buffer + fees + settings;
    const margin = deployTotal / 5n;
    const sol = (l) => (Number(l) / LAMPORTS).toFixed(4);
    const out = {
      cluster,
      rpc: new URL(rpc).host,
      programBytes: soBytes,
      lamports: { programData, programAccount, deployBuffer: buffer, deployFees: fees, settingsAccount: settings, perPlayer: stats, perMatch: match, margin, totalToDeploy: deployTotal + margin },
      notes: [
        'The deploy buffer is refunded when the deploy finishes.',
        'Each player pays a small one-time deposit for their stats, and the match creator pays one per match; closing a finished match returns it.',
        'Rent is a refundable deposit, read live; fees are not refundable.',
      ],
    };
    if (flags.json) console.log(JSON.stringify(out, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
    else {
      console.log(`Cost on ${cluster} (${out.rpc}), read live just now:`);
      console.log(`  Program (${soBytes.toLocaleString()} bytes) deposit: ${sol(programData + programAccount)} SOL`);
      console.log(`  Temporary deploy buffer (refunded after): ${sol(buffer)} SOL`);
      console.log(`  Deploy transaction fees (about ${writes} signatures): ${sol(fees)} SOL`);
      console.log(`  Game settings account: ${sol(settings)} SOL`);
      console.log(`  Have this much before deploying, with a 20% margin: ${sol(deployTotal + margin)} SOL`);
      console.log(`  Each player, once: ${sol(stats)} SOL deposit. Each match: ${sol(match)} SOL deposit, returned when it is closed.`);
      if (cluster === 'mainnet') console.log('  This is an estimate only. v0.1 never deploys to mainnet.');
      if (cluster === 'devnet') console.log('  Devnet SOL is test money: get it with npm run fund:devnet.');
    }
    return 0;
  } catch (err) {
    console.log(`Could not read live prices from ${new URL(rpc).host}: ${err.message}. Try again in a minute.`);
    return 1;
  }
}

process.exitCode = await main();

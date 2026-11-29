// Sets up the game on a running local chain and tells the browser where it is.
//
//   npx tsx scripts/init-local-config.ts --rpc http://127.0.0.1:8899 [--key .keys/local/game-master.json]
//                                        [--out public/chain.local.json] [--config game.config.json] [--json]
//
// 1. Refuses any RPC that is not on this computer, before any network call.
// 2. Checks the chain is a local test chain (by its genesis hash) and that the program is loaded.
// 3. Loads the game-master key from --key, or makes it there (never printed; passed by path only).
// 4. Funds that key from the local chain when it runs low (fake SOL).
// 5. Creates the game's settings account from game.config.json, or updates it when it changed.
// 6. Writes public/chain.local.json: { rpcUrl, programId, configAddress, authority, slug }, public
//    values only. Local mode in the browser reads it.
//
// npm run chain (scripts/local-stack.mjs) starts the chain and then does the same steps.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readGameConfig } from '../src/config/game-config';
import { assertProgramLoaded } from '../src/kernel/chain';
import { explainFailure } from '../src/kernel/errors';
import { fetchBalance } from '../src/kernel/funding';
import { assertGameKeyPath, loadOrCreateKeypairFile } from '../src/kernel/keyfile';
import { isLocalHost, rpcHost } from '../src/kernel/network';
import { ChainPlayer } from '../src/kernel/player';
import { DEFAULT_SETTINGS, fetchConfig, findConfigAddress, type GameSettings } from '../src/kernel/program';
import { connectRpcChain } from '../src/kernel/rpc';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOW = 1_000_000_000n;
const TOP_UP = 5_000_000_000n;

class UsageError extends Error {}

interface Options {
  rpc: string;
  key: string;
  out: string;
  config: string;
  json: boolean;
  devnet: boolean;
}

const HELP = `Usage: npx tsx scripts/init-local-config.ts --rpc <local url> [--key <path>] [--out <path>] [--config <path>] [--json]

  --rpc <url>      the local chain (127.0.0.1, localhost, [::1] or 0.0.0.0 only)
  --key <path>     the game-master key file (made there if missing; default .keys/local/game-master.json)
  --out <path>     where to write the browser's chain file (default public/chain.local.json)
  --config <path>  the game's settings (default game.config.json)
  --devnet         set up on devnet instead (used by npm run share): the RPC must prove it is devnet,
                   the key defaults to .keys/devnet/game-master.json, the file to public/chain.devnet.json,
                   and nothing is airdropped
  --json           print the result as JSON`;

function parseArgs(argv: string[]): Options | 'help' {
  const options: Options = {
    rpc: '',
    key: path.join(ROOT, '.keys', 'local', 'game-master.json'),
    out: path.join(ROOT, 'public', 'chain.local.json'),
    config: path.join(ROOT, 'game.config.json'),
    json: false,
    devnet: false,
  };
  let keySet = false;
  let outSet = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} needs a value.`);
      i += 1;
      return next;
    };
    switch (arg) {
      case '--help':
      case '-h':
        return 'help';
      case '--rpc':
        options.rpc = value();
        break;
      case '--key':
        options.key = path.resolve(value());
        keySet = true;
        break;
      case '--out':
        options.out = path.resolve(value());
        outSet = true;
        break;
      case '--devnet':
        options.devnet = true;
        break;
      case '--config':
        options.config = path.resolve(value());
        break;
      case '--json':
        options.json = true;
        break;
      default:
        throw new UsageError(`Unknown option ${arg}. Run with --help for the options.`);
    }
  }
  if (options.devnet) {
    if (!keySet) options.key = path.join(ROOT, '.keys', 'devnet', 'game-master.json');
    if (!outSet) options.out = path.join(ROOT, 'public', 'chain.devnet.json');
    if (!options.rpc) options.rpc = 'https://api.devnet.solana.com';
  }
  if (!options.rpc) throw new UsageError('Pass the local chain address with --rpc, for example --rpc http://127.0.0.1:8899.');
  return options;
}

function settingsFrom(configFile: string): { settings: GameSettings; slug: string; problems: readonly string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch {
    throw new UsageError(`${path.relative(ROOT, configFile) || configFile} is missing or is not valid JSON.`);
  }
  const { config, problems } = readGameConfig(raw);
  return {
    settings: {
      ...DEFAULT_SETTINGS,
      boardW: config.board.width,
      boardH: config.board.height,
      winLen: config.board.winLength,
      turnSeconds: config.turnSeconds,
    },
    slug: config.slug,
    problems,
  };
}

function sameSettings(a: GameSettings, b: { boardW: number; boardH: number; winLen: number; turnSeconds: number; revealSeconds: number; coinFlip: boolean }): boolean {
  return a.boardW === b.boardW && a.boardH === b.boardH && a.winLen === b.winLen && a.turnSeconds === b.turnSeconds && a.revealSeconds === b.revealSeconds && a.coinFlip === b.coinFlip;
}

async function main(): Promise<number> {
  let options: Options | 'help';
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (options === 'help') {
    console.log(HELP);
    return 0;
  }
  const say = (line: string) => (options.json ? console.error(line) : console.log(line));

  // 1. Local addresses only (or devnet with --devnet), checked before anything touches the network.
  if (!options.devnet && !isLocalHost(options.rpc)) {
    console.error(`This only sets up a chain on this computer, and ${rpcHost(options.rpc)} is not. Use an address like http://127.0.0.1:8899.`);
    return 2;
  }

  try {
    assertGameKeyPath(options.key);
    const { settings, slug, problems } = settingsFrom(options.config);
    for (const problem of problems) say(`game.config.json: ${problem}`);

    // 2. A local test chain (by genesis hash) with the program loaded.
    const chain = await connectRpcChain({ rpcUrl: options.rpc, allow: [options.devnet ? 'devnet' : 'local'] });
    await assertProgramLoaded(chain);
    say(`${options.devnet ? 'Devnet' : 'Local chain'} at ${chain.cluster.host}. ${chain.cluster.reason}`);

    // 3. The game-master key, by path only.
    const { signer, created } = await loadOrCreateKeypairFile(options.key);
    say(`${created ? 'Made' : 'Using'} the game-master key ${signer.address} (${path.relative(ROOT, options.key) || options.key}).`);

    // 4. Fake SOL for it.
    const balance = await fetchBalance(chain.rpc, signer.address);
    if (options.devnet) {
      if (balance < 10_000_000n) throw new UsageError(`The devnet game-master key ${signer.address} needs a little devnet SOL first. Run npm run fund:devnet.`);
    } else if (balance < LOW) {
      await chain.airdrop(signer.address, TOP_UP);
      say('Funded the game-master key from the local chain (fake SOL).');
    }

    // 5. The settings account.
    const master = new ChainPlayer(chain, signer, { label: 'The game master' });
    const configAddress = await findConfigAddress(signer.address, slug, chain.programAddress);
    const existing = await fetchConfig(chain.rpc, configAddress);
    let action: 'created' | 'updated' | 'unchanged';
    if (!existing) {
      await master.initConfig(slug, settings);
      action = 'created';
    } else if (!sameSettings(settings, existing)) {
      await master.updateConfig(configAddress, settings);
      action = 'updated';
    } else {
      action = 'unchanged';
    }
    say(
      `Settings account ${configAddress} ${action}: ${settings.boardW} x ${settings.boardH} board, ${settings.winLen} in a row, ${settings.turnSeconds} s turns.`,
    );

    // 6. The browser's chain file (public values only).
    const file = { rpcUrl: options.rpc, programId: chain.programAddress, configAddress, authority: signer.address, slug };
    fs.mkdirSync(path.dirname(options.out), { recursive: true });
    fs.writeFileSync(options.out, `${JSON.stringify(file, null, 2)}\n`);
    say(`Wrote ${path.relative(ROOT, options.out) || options.out}. ${options.devnet ? 'Devnet' : 'Local'} mode can now find the chain.`);
    if (options.json) console.log(JSON.stringify({ ok: true, action, ...file }, null, 2));
    return 0;
  } catch (err) {
    console.error(err instanceof UsageError ? err.message : `Could not set up the local chain: ${explainFailure(err).message}`);
    return err instanceof UsageError ? 2 : 1;
  }
}

process.exitCode = await main();

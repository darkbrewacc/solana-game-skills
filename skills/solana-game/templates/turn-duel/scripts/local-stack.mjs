// The local test chain: a blockchain that runs only on this computer, with fake money.
//
//   npm run chain                 start it (or say it is already running)
//   npm run chain -- --restart    stop and start fresh (picks up a rebuilt program or new settings)
//   npm run chain:stop            stop it
//   node scripts/local-stack.mjs status [--json]
//
// It starts Surfpool with --offline (plain `surfpool start` copies mainnet and reports mainnet's
// network id), or solana-test-validator when Surfpool is missing. It loads the game's program at
// its address (target/deploy/turn_duel.so when you rebuilt it, else the checked prebuilt one),
// makes the game-master key in .keys/local/ if needed, sets up the settings account from
// game.config.json and writes public/chain.local.json for the browser. It only ever binds
// 127.0.0.1 and never reads ~/.config/solana.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { findProgramBinary, sha256File } from './lib/program-binary.mjs';
import {
  ROOT,
  createKeypairFile,
  findFreePorts,
  isAlive,
  parseFlags,
  processCommand,
  readJson,
  readRun,
  rel,
  rpcCall,
  updateRun,
  updateState,
  which,
} from './lib/game.mjs';

const GM_KEY = path.join(ROOT, '.keys', 'local', 'game-master.json');
const CHAIN_FILE = path.join(ROOT, 'public', 'chain.local.json');
const LOG_DIR = path.join(ROOT, '.solana-game', 'logs');

function findSurfpool() {
  return which('surfpool') || [path.join(os.homedir(), '.local', 'bin', 'surfpool')].find((p) => fs.existsSync(p)) || null;
}

function programIdFor(binary) {
  const idl = binary.source === 'target' ? path.join(ROOT, 'target', 'idl', 'turn_duel.json') : path.join(ROOT, 'prebuilt', 'turn_duel.json');
  const address = readJson(idl)?.address;
  if (!address) throw new Error(`Could not read the program address from ${rel(idl)}. Run npm run build:program, or restore prebuilt/.`);
  return address;
}

async function healthy(url) {
  try {
    await rpcCall(url, 'getVersion', [], 3000);
    return true;
  } catch {
    return false;
  }
}

async function waitHealthy(url, pid, seconds = 45) {
  for (let i = 0; i < seconds * 4; i += 1) {
    if (pid && !isAlive(pid)) return false;
    if (await healthy(url)) {
      await new Promise((r) => setTimeout(r, 500));
      return !pid || isAlive(pid); // make sure it is our chain answering, not another one
    }
    if (pid && !isAlive(pid)) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function spawnDetached(cmd, args, logFile, cwd) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = fs.openSync(logFile, 'a');
  const child = spawn(cmd, args, { cwd, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, NO_DNA: '1' } });
  child.unref();
  fs.closeSync(fd);
  return child.pid;
}

async function loadWithCheatcode(url, programId, soPath) {
  const hex = fs.readFileSync(soPath).toString('hex');
  await rpcCall(url, 'surfnet_writeProgram', [programId, hex, 0], 60000);
  const info = await rpcCall(url, 'getAccountInfo', [programId, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]);
  if (!info?.value?.executable) throw new Error('Surfpool started, but the program did not load.');
}

function stopChain(quiet = false) {
  const { chain } = readRun();
  if (chain?.pid && isAlive(chain.pid)) {
    const cmd = processCommand(chain.pid);
    if (/surfpool|solana-test-validator/.test(cmd)) {
      try {
        process.kill(chain.pid, 'SIGTERM');
      } catch {
        // already gone
      }
      const until = Date.now() + 5000;
      while (isAlive(chain.pid) && Date.now() < until) spawnSync('sleep', ['0.2']);
      if (isAlive(chain.pid)) process.kill(chain.pid, 'SIGKILL');
      if (!quiet) console.log('Stopped the local test chain.');
    } else if (!quiet) {
      console.log('The recorded chain process is no longer the chain; nothing was stopped.');
    }
  } else if (!quiet) {
    console.log('The local test chain was not running.');
  }
  updateRun({ chain: null });
  fs.rmSync(CHAIN_FILE, { force: true });
}

async function start(flags) {
  const run = readRun();
  if (run.chain?.pid && isAlive(run.chain.pid) && (await healthy(run.chain.rpcUrl))) {
    if (!flags.restart) {
      console.log(`The local test chain is already running at ${run.chain.rpcUrl} (fake money). Use --restart to start fresh.`);
      return 0;
    }
    stopChain(true);
  }

  const binary = findProgramBinary(ROOT);
  for (const note of binary.notes) console.log(note);
  const programId = programIdFor(binary);

  if (!fs.existsSync(GM_KEY)) {
    const address = createKeypairFile(GM_KEY);
    console.log(`Made the local game-master key ${address} in ${rel(GM_KEY)} (never printed, never committed).`);
  }

  const surfpool = flags.validator === 'test-validator' ? null : findSurfpool();
  const testValidator = which('solana-test-validator');
  if (!surfpool && !testValidator) {
    console.log('No local chain tool is installed (Surfpool or solana-test-validator). Practice mode still works: npm run dev.');
    console.log('To install the pinned Surfpool, run the doctor: npm run doctor -- --full (or /solana-games:doctor full in Claude Code). It prints the exact commands and installs nothing itself.');
    return 1;
  }

  const base = await findFreePorts(Number(flags.port || 8899), [0, 1, 2, 3], 10);
  const rpcUrl = `http://127.0.0.1:${base}`;
  const logFile = path.join(LOG_DIR, 'chain.log');
  let pid;
  let kind;
  if (surfpool) {
    kind = 'surfpool';
    const studio = await findFreePorts(18488, [0], 1);
    const workDir = path.join(ROOT, '.surfpool');
    fs.mkdirSync(workDir, { recursive: true });
    pid = spawnDetached(
      surfpool,
      [
        'start', '--offline', '--no-tui', '--no-studio', '--studio-port', String(studio),
        '--port', String(base), '--ws-port', String(base + 1), '--tpu-quic-port', '0', '--host', '127.0.0.1',
        '--airdrop-keypair-path', GM_KEY, '--airdrop-amount', '10000000000',
        '--log-path', path.join(workDir, 'logs'), '--yes', '--no-deploy',
      ],
      logFile,
      workDir,
    );
  } else {
    kind = 'solana-test-validator';
    pid = spawnDetached(
      testValidator,
      [
        '--reset', '--quiet', '--ledger', path.join(ROOT, '.solana-game', 'test-ledger'), '--bind-address', '127.0.0.1',
        '--rpc-port', String(base), '--faucet-port', String(base + 2), '--gossip-port', String(base + 3),
        '--dynamic-port-range', `${base + 4}-${base + 30}`, '--bpf-program', programId, binary.path,
      ],
      logFile,
      ROOT,
    );
  }

  console.log(`Starting the local test chain (${kind}) on ${rpcUrl}...`);
  if (!(await waitHealthy(rpcUrl, pid))) {
    console.log(`The local chain did not start. The last lines of ${rel(logFile)} say why; run npm run explain < ${rel(logFile)} for a plain answer.`);
    if (isAlive(pid)) process.kill(pid, 'SIGTERM');
    return 1;
  }
  if (kind === 'surfpool') {
    try {
      await loadWithCheatcode(rpcUrl, programId, binary.path);
    } catch (err) {
      console.log(`Could not load the program into Surfpool: ${err.message}. Try again with --validator test-validator.`);
      process.kill(pid, 'SIGTERM');
      return 1;
    }
  }
  updateRun({
    chain: {
      kind, pid, rpcUrl, wsUrl: `ws://127.0.0.1:${base + 1}`, programId, programSource: binary.source,
      programSha256: sha256File(binary.path), startedAt: new Date().toISOString(), log: rel(logFile),
    },
  });
  console.log(`Loaded the program ${programId} (${binary.source === 'target' ? 'your build' : 'the prebuilt one'}).`);

  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  if (!fs.existsSync(tsx)) {
    console.log('The chain is up, but the game packages are not installed yet. Run npm ci, then npm run chain -- --restart.');
    return 1;
  }
  const setup = spawnSync(tsx, ['scripts/init-local-config.ts', '--rpc', rpcUrl, '--key', GM_KEY], { cwd: ROOT, stdio: 'inherit' });
  if (setup.status !== 0) {
    console.log('The chain is up, but the game settings could not be set up (see above).');
    return 1;
  }
  updateState({ mode: 'local', network: 'local' });
  console.log(`Local test chain ready at ${rpcUrl}: fake money, only on this computer. Stop it with npm run chain:stop.`);
  return 0;
}

async function status(flags) {
  const { chain } = readRun();
  const up = Boolean(chain?.pid && isAlive(chain.pid) && (await healthy(chain.rpcUrl)));
  if (flags.json) console.log(JSON.stringify({ running: up, ...(chain || {}) }, null, 2));
  else if (up) console.log(`Running: ${chain.kind} at ${chain.rpcUrl}, program ${chain.programId} (${chain.programSource}), since ${chain.startedAt}.`);
  else console.log('The local test chain is not running. Start it with npm run chain.');
  return up ? 0 : 3;
}

async function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { restart: 'boolean', port: 'string', validator: 'string', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const command = flags._[0] || 'start';
  if (flags.help) {
    console.log('Usage: node scripts/local-stack.mjs start|stop|status [--restart] [--port 8899] [--validator surfpool|test-validator] [--json]');
    return 0;
  }
  if (command === 'start') return start(flags);
  if (command === 'stop') {
    stopChain();
    updateState({ mode: 'practice', network: 'none' });
    return 0;
  }
  if (command === 'status') return status(flags);
  console.error(`Unknown command "${command}". Use start, stop or status.`);
  return 2;
}

process.exitCode = await main();

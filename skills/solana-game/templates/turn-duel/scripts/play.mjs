// Start the game in the furthest mode that works and print where to open it.
//
//   npm run play                       local chain if it is running, otherwise practice mode
//   npm run play -- --mode local       start the local chain first if needed
//   npm run play -- --mode practice    no blockchain at all
//   npm run play -- stop               stop the game server and the local chain
//   npm run play -- status
//
// The game server runs in the background (log: .solana-game/logs/dev.log) and only listens on
// 127.0.0.1, never on your network. On the local chain, open the two links in two browser tabs:
// each address keeps its own test wallet, so you can play both sides.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, findFreePorts, isAlive, parseFlags, processCommand, readRun, rel, rpcCall, updateRun, updateState } from './lib/game.mjs';

const LOG = path.join(ROOT, '.solana-game', 'logs', 'dev.log');

async function chainUp() {
  const { chain } = readRun();
  if (!chain?.pid || !isAlive(chain.pid)) return false;
  try {
    await rpcCall(chain.rpcUrl, 'getVersion', [], 3000);
    return fs.existsSync(path.join(ROOT, 'public', 'chain.local.json'));
  } catch {
    return false;
  }
}

async function serverUp(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

function stopServer(quiet = false) {
  const { dev } = readRun();
  if (dev?.pid && isAlive(dev.pid) && /vite/.test(processCommand(dev.pid))) {
    try {
      process.kill(-dev.pid, 'SIGTERM');
    } catch {
      try {
        process.kill(dev.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
    if (!quiet) console.log('Stopped the game server.');
  } else if (!quiet) console.log('The game server was not running.');
  updateRun({ dev: null });
}

async function startServer(flags) {
  const { dev } = readRun();
  if (dev?.pid && isAlive(dev.pid) && (await serverUp(dev.port))) return dev.port;
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) throw new Error('The game packages are not installed yet. Run npm ci first.');
  const port = await findFreePorts(Number(flags.port || 5173), [0], 1);
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  const fd = fs.openSync(LOG, 'a');
  const child = spawn(process.execPath, [vite, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  child.unref();
  fs.closeSync(fd);
  for (let i = 0; i < 120; i += 1) {
    if (await serverUp(port)) {
      updateRun({ dev: { pid: child.pid, port, startedAt: new Date().toISOString(), log: rel(LOG) } });
      return port;
    }
    if (!isAlive(child.pid)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`The game server did not start. See ${rel(LOG)}, or run npm run explain < ${rel(LOG)}.`);
}

async function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { mode: 'string', port: 'string', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const command = flags._[0] || 'start';
  if (flags.help) {
    console.log('Usage: npm run play -- [--mode practice|local] [--port 5173] | stop | status');
    return 0;
  }
  if (command === 'stop') {
    stopServer();
    spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'local-stack.mjs'), 'stop'], { cwd: ROOT, stdio: 'inherit' });
    return 0;
  }
  if (command === 'status') {
    const { dev, chain } = readRun();
    const devUp = Boolean(dev?.port && (await serverUp(dev.port)));
    const up = await chainUp();
    if (flags.json) console.log(JSON.stringify({ server: devUp ? dev : null, chain: up ? chain : null }, null, 2));
    else {
      console.log(devUp ? `Game server: http://127.0.0.1:${dev.port}/` : 'Game server: not running (npm run play).');
      console.log(up ? `Local chain: ${chain.rpcUrl}` : 'Local chain: not running (npm run chain).');
    }
    return 0;
  }
  if (command !== 'start') {
    console.error(`Unknown command "${command}". Use start, stop or status.`);
    return 2;
  }

  let mode = flags.mode || ((await chainUp()) ? 'local' : 'practice');
  if (!['practice', 'local'].includes(mode)) {
    console.error('Mode must be practice or local. Devnet games are shared with npm run share.');
    return 2;
  }
  if (mode === 'local' && !(await chainUp())) {
    const started = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'local-stack.mjs'), 'start'], { cwd: ROOT, stdio: 'inherit' });
    if (started.status !== 0 || !(await chainUp())) {
      console.log('The local chain could not start, so the game opens in practice mode instead (no blockchain).');
      mode = 'practice';
    }
  }

  let port;
  try {
    port = await startServer(flags);
  } catch (err) {
    console.log(err.message);
    return 1;
  }
  updateState({ mode, network: mode === 'local' ? 'local' : 'none' });
  const a = `http://localhost:${port}/?mode=${mode}`;
  const b = `http://127.0.0.1:${port}/?mode=${mode}`;
  if (flags.json) console.log(JSON.stringify({ mode, port, urls: mode === 'local' ? [a, b] : [b] }));
  else if (mode === 'local') {
    console.log('Local test chain mode: every move is saved on a chain that runs only on this computer (fake money).');
    console.log(`Player 1: ${a}`);
    console.log(`Player 2: ${b}`);
    console.log('Or open one link and choose "Play the bot on chain". Stop everything with npm run play -- stop.');
  } else {
    console.log(`Practice mode (no blockchain): ${b}`);
    console.log('Stop the game server with npm run play -- stop.');
  }
  return 0;
}

process.exitCode = await main();

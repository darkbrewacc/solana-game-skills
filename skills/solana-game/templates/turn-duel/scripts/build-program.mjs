// Rebuild the on-chain rulebook (the program) after you change its Rust code, then refresh the
// TypeScript client that talks to it.
//
//   npm run build:program
//
// It uses the Anchor CLI from ANCHOR_BIN, else the pinned ~/.avm/bin/anchor-<version>, else `anchor`
// on PATH, and stops with a plain sentence if that is not the version this game pins. It puts the
// pinned Solana release's bin folder first on PATH when it is installed, and refuses to run when
// `solana` is still missing, because Anchor's version manager then downloads and runs a Solana
// installer by itself. It sets NO_DNA=1.
// After building, npm run chain -- --restart loads your build into the local chain.

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ROOT, loadStack, which } from './lib/game.mjs';

function versionOf(cmd) {
  try {
    return execFileSync(cmd, ['--version'], { encoding: 'utf8', env: { ...process.env, NO_DNA: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function main() {
  const stack = loadStack();
  const pinned = stack?.toolchain?.anchor?.pinned;
  const solanaPinned = stack?.toolchain?.solana?.pinned;
  const home = os.homedir();
  const solanaBin = solanaPinned ? path.join(home, '.local', 'share', 'solana', 'install', 'releases', solanaPinned, 'solana-release', 'bin') : null;
  if (solanaBin && fs.existsSync(path.join(solanaBin, 'solana'))) process.env.PATH = `${solanaBin}${path.delimiter}${process.env.PATH || ''}`;
  const avmPinned = pinned ? path.join(home, '.avm', 'bin', `anchor-${pinned}`) : null;
  const anchor = process.env.ANCHOR_BIN || (avmPinned && fs.existsSync(avmPinned) ? avmPinned : which('anchor'));
  if (!anchor) {
    console.log('The Anchor CLI is not installed. Run the doctor (npm run doctor -- --full, or /solana-games:doctor full in Claude Code); it lists what to install.');
    return 1;
  }
  if (!which('solana') || !which('cargo-build-sbf')) {
    console.log('The Solana tools (solana and cargo-build-sbf) are not on PATH. Without them, Anchor may try to download an installer by itself.');
    console.log('Run the doctor (npm run doctor -- --full, or /solana-games:doctor full in Claude Code) to see the exact fix.');
    return 1;
  }
  const version = versionOf(anchor);
  if (pinned && !version.includes(pinned)) {
    console.log(`This game pins Anchor ${pinned}, but ${anchor} is "${version || 'unknown'}".`);
    console.log(`Point ANCHOR_BIN at the pinned CLI (for example ~/.avm/bin/anchor-${pinned}) or run: avm use ${pinned}`);
    return 1;
  }
  console.log(`Building the program with ${version}...`);
  const build = spawnSync(anchor, ['build'], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NO_DNA: '1' } });
  if (build.status !== 0) {
    console.log('The build failed. For a plain explanation: npm run explain (or /solana-games:fix in Claude Code).');
    return 1;
  }
  const codegen = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'codegen.mjs')], { cwd: ROOT, stdio: 'inherit' });
  if (codegen.status !== 0) return 1;
  console.log('Built. Next: npm run check, then npm run chain -- --restart to play your new rules on the local chain.');
  return 0;
}

process.exitCode = main();

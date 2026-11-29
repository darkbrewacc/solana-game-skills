// Rebuild the on-chain rulebook (the program) after you change its Rust code, then refresh the
// TypeScript client that talks to it.
//
//   npm run build:program
//
// It uses the Anchor CLI from ANCHOR_BIN, else `anchor` on PATH, and stops with a plain sentence if
// that is not the version this game pins. It refuses to run when `solana` is not on PATH, because
// Anchor's version manager then downloads and runs a Solana installer by itself. It sets NO_DNA=1.
// After building, npm run chain -- --restart loads your build into the local chain.

import { execFileSync, spawnSync } from 'node:child_process';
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
  const anchor = process.env.ANCHOR_BIN || which('anchor');
  if (!anchor) {
    console.log('The Anchor CLI is not installed. Run /solana-games:doctor full; it lists what to install and asks first.');
    return 1;
  }
  if (!which('solana') || !which('cargo-build-sbf')) {
    console.log('The Solana tools (solana and cargo-build-sbf) are not on PATH. Without them, Anchor may try to download an installer by itself.');
    console.log('Run /solana-games:doctor full to see the exact fix.');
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
    console.log('The build failed. For a plain explanation: /solana-games:fix');
    return 1;
  }
  const codegen = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'codegen.mjs')], { cwd: ROOT, stdio: 'inherit' });
  if (codegen.status !== 0) return 1;
  console.log('Built. Next: npm run check, then npm run chain -- --restart to play your new rules on the local chain.');
  return 0;
}

process.exitCode = main();

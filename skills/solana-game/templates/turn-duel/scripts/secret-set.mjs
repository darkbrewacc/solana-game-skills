// For you, the human, in your own terminal: store an RPC URL or other secret without it ever
// passing through a chat. It refuses to run when an AI agent is driving the terminal.
//
//   node scripts/secret-set.mjs RPC_URL
//
// The value is typed hidden and written to .env.local (ignored by git). Names starting with
// VITE_, NEXT_PUBLIC_, EXPO_PUBLIC_ or PUBLIC_ are refused: those end up inside the game players
// download. Keep keyed RPC URLs on a server (an RPC proxy) instead.

import fs from 'node:fs';
import path from 'node:path';

import { ROOT, loadStack } from './lib/game.mjs';

function refuse(message) {
  console.error(message);
  process.exit(2);
}

const name = process.argv[2];
const markers = loadStack()?.agentMarkers || ['CLAUDECODE', 'AI_AGENT'];
const agent = markers.find((m) => process.env[m]);
if (agent) refuse(`This is for a human in their own terminal, and ${agent} is set, so an AI agent is driving this one. Run it yourself.`);
if (!process.stdin.isTTY || !process.stdout.isTTY) refuse('Run this in a real terminal so the value can be typed hidden.');
if (!name || !/^[A-Z][A-Z0-9_]*$/.test(name)) refuse('Usage: node scripts/secret-set.mjs NAME   (capital letters, digits and _ only)');
if (/^(VITE_|NEXT_PUBLIC_|EXPO_PUBLIC_|PUBLIC_)/.test(name)) refuse(`${name} would be built into the game players download. Use a server-side name (no public prefix) behind an RPC proxy.`);

process.stdout.write(`Type the value for ${name} (hidden), then press Enter: `);
process.stdin.setRawMode(true);
process.stdin.resume();
let value = '';
process.stdin.on('data', (chunk) => {
  for (const ch of chunk.toString('utf8')) {
    if (ch === '\r' || ch === '\n') {
      process.stdin.setRawMode(false);
      process.stdout.write('\n');
      const file = path.join(ROOT, '.env.local');
      const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l && !l.startsWith(`${name}=`)) : [];
      lines.push(`${name}=${value}`);
      fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
      console.log(`Saved ${name} to .env.local (ignored by git). It was not shown anywhere.`);
      process.exit(0);
    } else if (ch === '\u0003') {
      process.stdin.setRawMode(false);
      process.stdout.write('\nCancelled. Nothing was saved.\n');
      process.exit(1);
    } else if (ch === '\u007f') value = value.slice(0, -1);
    else value += ch;
  }
});

// Local and devnet keys for this game. Keys live in .keys/<cluster>/ (gitignored) and are only ever
// passed by path. This script never prints a secret: `address` prints public keys only.
//
//   npm run keys -- new [--cluster local|devnet] [--name game-master]
//   npm run keys -- check
//   npm run keys -- address [--cluster local|devnet]
//
// There are no mainnet keys here, ever. A mainnet key belongs on a hardware wallet or in your own
// wallet app, never in a folder an AI assistant can read.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, createKeypairFile, parseFlags, publicKeyOfFile, rel, syncedFolderReason } from './lib/game.mjs';

const CLUSTERS = ['local', 'devnet'];
const KEYS = path.join(ROOT, '.keys');

function usage() {
  console.log('Usage: npm run keys -- new|check|address [--cluster local|devnet] [--name <name>] [--json]');
}

function keyFiles() {
  const out = [];
  for (const cluster of CLUSTERS) {
    const dir = path.join(KEYS, cluster);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) if (name.endsWith('.json')) out.push({ cluster, file: path.join(dir, name) });
  }
  return out;
}

function gitIgnores(relPath) {
  try {
    execFileSync('git', ['check-ignore', '-q', relPath], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch (err) {
    if (err.status === 1) return false;
    // Not a git repo yet: fall back to reading .gitignore.
    const text = fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
    return /^\/?\.keys\/?\s*$/m.test(text);
  }
}

function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { cluster: 'string', name: 'string', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const command = flags._[0];
  if (flags.help || !command) {
    usage();
    return command ? 0 : 2;
  }
  const cluster = flags.cluster || 'local';
  if (!CLUSTERS.includes(cluster)) {
    console.error(`Keys here are for the local chain or devnet only, not "${cluster}". Mainnet keys never live in this folder.`);
    return 2;
  }

  if (command === 'new') {
    const name = (flags.name || 'game-master').replace(/[^a-z0-9-]/gi, '');
    const file = path.join(KEYS, cluster, `${name}.json`);
    if (!gitIgnores('.keys/x.json')) {
      console.error('.gitignore does not cover .keys/, so a key could be committed by accident. Add a line ".keys/" to .gitignore first.');
      return 1;
    }
    try {
      const address = createKeypairFile(file);
      if (flags.json) console.log(JSON.stringify({ ok: true, cluster, name, address, path: rel(file) }));
      else console.log(`Made a ${cluster} key "${name}" at ${rel(file)}. Its public address is ${address}. The secret stays in that file and is never printed.`);
      return 0;
    } catch (err) {
      if (flags.json) console.log(JSON.stringify({ ok: false, error: err.message }));
      else console.log(err.message);
      return fs.existsSync(file) ? 0 : 1;
    }
  }

  if (command === 'address') {
    const rows = keyFiles().filter((k) => !flags.cluster || k.cluster === cluster);
    const out = [];
    for (const { cluster: c, file } of rows) {
      try {
        out.push({ cluster: c, name: path.basename(file, '.json'), address: publicKeyOfFile(file) });
      } catch (err) {
        out.push({ cluster: c, name: path.basename(file, '.json'), error: err.message });
      }
    }
    if (flags.json) console.log(JSON.stringify(out, null, 2));
    else if (!out.length) console.log('No keys yet. npm run chain makes the local game-master key; npm run share makes the devnet ones.');
    else for (const k of out) console.log(`${k.cluster.padEnd(7)} ${k.name.padEnd(16)} ${k.address || k.error}`);
    return 0;
  }

  if (command === 'check') {
    const problems = [];
    const notes = [];
    if (!gitIgnores('.keys/x.json')) problems.push('.gitignore does not cover .keys/. Add a line ".keys/".');
    const synced = syncedFolderReason(ROOT);
    if (synced) problems.push(`This game is inside ${synced}, which copies files to the cloud. Move it to a normal folder such as ~/Games.`);
    for (const { cluster: c, file } of keyFiles()) {
      const mode = fs.statSync(file).mode & 0o777;
      if (mode & 0o077) {
        fs.chmodSync(file, 0o600);
        notes.push(`Tightened ${rel(file)} so only you can read it.`);
      }
      try {
        publicKeyOfFile(file);
      } catch {
        problems.push(`${rel(file)} is not a keypair file.`);
      }
      if (!rel(file).startsWith(`.keys/${c}/`)) problems.push(`${rel(file)} is outside its cluster folder.`);
    }
    for (const stray of fs.readdirSync(ROOT)) {
      if (/keypair.*\.json$|^id\.json$/i.test(stray)) problems.push(`${stray} looks like a key file outside .keys/. Move it into .keys/local/ or delete it.`);
    }
    const ok = problems.length === 0;
    if (flags.json) console.log(JSON.stringify({ ok, problems, notes }, null, 2));
    else {
      for (const n of notes) console.log(n);
      if (ok) console.log(`Keys look safe: ${keyFiles().length} key file(s), all in .keys/ and ignored by git.`);
      else for (const p of problems) console.log(`Problem: ${p}`);
    }
    return ok ? 0 : 1;
  }

  usage();
  return 2;
}

process.exitCode = main();

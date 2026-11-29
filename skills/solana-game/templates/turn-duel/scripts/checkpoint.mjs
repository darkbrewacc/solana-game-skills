// Save points for your game, using git. Restoring never deletes anything.
//
//   npm run checkpoint -- save "board is 7x7 now"
//   npm run checkpoint -- list
//   npm run checkpoint -- restore <id>     opens a new branch at that save point; your current work stays on its branch

import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

import { ROOT, STATE_FILE, parseFlags, readJson, updateState } from './lib/game.mjs';

function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}

function ensureRepo() {
  try {
    git(['rev-parse', '--is-inside-work-tree']);
  } catch {
    git(['init', '-q']);
  }
}

function hasIdentity() {
  try {
    return Boolean(git(['config', 'user.email']));
  } catch {
    return false;
  }
}

function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  const [command, ...rest] = flags._;
  if (flags.help || !command) {
    console.log('Usage: npm run checkpoint -- save "<label>" | list | restore <id>');
    return command ? 0 : 2;
  }
  ensureRepo();

  if (command === 'save') {
    const label = rest.join(' ').trim() || 'checkpoint';
    git(['add', '-A']);
    const scan = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'scan.mjs'), '--staged'], { cwd: ROOT, stdio: 'inherit' });
    if (scan.status !== 0) {
      git(['reset', '-q']);
      console.log('Nothing was saved, because the scan found something that looks secret (see above).');
      return 1;
    }
    let status = '';
    try {
      status = git(['diff', '--cached', '--name-only']);
    } catch {
      status = '';
    }
    const identity = hasIdentity() ? [] : ['-c', 'user.name=Game Maker', '-c', 'user.email=game@example.invalid'];
    if (status) git([...identity, 'commit', '-q', '-m', `checkpoint: ${label}`]);
    else git([...identity, 'commit', '-q', '--allow-empty', '-m', `checkpoint: ${label}`]);
    const id = git(['rev-parse', '--short', 'HEAD']);
    const state = readJson(STATE_FILE, null);
    if (state) updateState({ checkpoints: [...(state.checkpoints || []), { id, label, at: new Date().toISOString() }] });
    console.log(`Saved checkpoint ${id}: ${label}${identity.length ? ' (no git name was set, so it used "Game Maker")' : ''}.`);
    return 0;
  }

  if (command === 'list') {
    let log = '';
    try {
      log = git(['log', '--format=%h|%ad|%s', '--date=short', '--grep=^checkpoint: \\|^first playable\\|^new game from the starter', '-n', '50']);
    } catch {
      log = '';
    }
    if (!log) {
      console.log('No checkpoints yet. Save one with: npm run checkpoint -- save "what works now"');
      return 0;
    }
    for (const line of log.split('\n')) {
      const [id, date, subject] = line.split('|');
      console.log(`${id}  ${date}  ${subject.replace(/^checkpoint: /, '')}`);
    }
    return 0;
  }

  if (command === 'restore') {
    const id = rest[0];
    if (!id) {
      console.log('Say which checkpoint: npm run checkpoint -- restore <id> (see npm run checkpoint -- list).');
      return 2;
    }
    if (git(['status', '--porcelain'])) {
      console.log('You have unsaved changes. Save them first (npm run checkpoint -- save "before restoring"), then restore.');
      return 1;
    }
    let sha;
    try {
      sha = git(['rev-parse', '--verify', `${id}^{commit}`]);
    } catch {
      console.log(`There is no checkpoint called ${id}. See npm run checkpoint -- list.`);
      return 1;
    }
    const branch = `restore-${sha.slice(0, 7)}-${Date.now().toString(36)}`;
    const previous = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    git(['switch', '-q', '-c', branch, sha]);
    console.log(`Now on branch ${branch}, at checkpoint ${sha.slice(0, 7)}. Your previous work is safe on ${previous}.`);
    return 0;
  }

  console.error(`Unknown command "${command}". Use save, list or restore.`);
  return 2;
}

process.exitCode = main();

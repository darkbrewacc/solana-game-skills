import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { guardsHash, kernelHash, watchedHash } from '../lib/hash.mjs';
import { chooseTarget, ensureSecretIgnores, skipEntry, UserError } from '../new-game.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(HERE, '..');
const SKILL = path.resolve(SCRIPTS, '..');
const REAL_STACK = path.join(SKILL, 'stack.json');
const REAL_TEMPLATE = path.join(SKILL, 'templates', 'turn-duel');
const POSIX = process.platform !== 'win32';

const tmpRoots = [];
function tmp(prefix = 'sgs-new-game-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return fs.realpathSync(dir);
}
after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true });
});

function write(root, rel, text, mode) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode !== undefined) fs.chmodSync(file, mode);
}

/** A throwaway copy of the package with a small stub template. Returns the path to its new-game.mjs. */
function stubPackage({ guards = true, settings = true, fixIt = true } = {}) {
  const root = tmp('sgs-pkg-');
  const skill = path.join(root, 'skills', 'solana-game');
  fs.mkdirSync(path.join(skill, 'scripts'), { recursive: true });
  fs.copyFileSync(path.join(SCRIPTS, 'new-game.mjs'), path.join(skill, 'scripts', 'new-game.mjs'));
  fs.cpSync(path.join(SCRIPTS, 'lib'), path.join(skill, 'scripts', 'lib'), { recursive: true });
  fs.copyFileSync(REAL_STACK, path.join(skill, 'stack.json'));

  const t = path.join(skill, 'templates', 'stub-duel');
  write(t, 'package.json', `${JSON.stringify({ name: 'stub-duel', version: '0.3.1', private: true }, null, 2)}\n`);
  write(t, 'package-lock.json', `${JSON.stringify({ name: 'stub-duel', version: '0.3.1', lockfileVersion: 3, requires: true, packages: { '': { name: 'stub-duel', version: '0.3.1' } } }, null, 2)}\n`);
  write(t, 'GAME.md', '# {{name}}\n\nIdea: {{idea}}\nSlug: {{slug}}\nmoney: none\n');
  write(t, 'README.md', '# {{name}}\n\n{{idea}}\n');
  write(t, 'AUTHORITY.md', '# Authority map: {{name}}\n');
  write(t, 'ASSETS.md', '# Assets and licences\n');
  write(t, 'AGENTS.md', '# Instructions for AI agents working on {{name}}\n');
  write(t, 'CLAUDE.md', '@AGENTS.md\n');
  write(t, 'index.html', '<title>{{name}}</title>\n');
  write(t, 'game.config.json', `${JSON.stringify({ name: '{{name}}', title: 'Welcome to {{name}}', board: { width: 6, height: 6 } }, null, 2)}\n`);
  write(t, 'src/kernel/rpc.ts', 'export const rpc = 1;\n');
  write(t, 'src/main.ts', 'console.log("play");\n');
  write(t, 'programs/turn_duel/src/lib.rs', '// rules\n');
  write(t, '.gitignore', 'node_modules/\n');
  write(t, '.githooks/pre-commit', '#!/bin/sh\nexit 0\n', 0o644);
  write(t, '.env.example', 'VITE_GAME_MODE=practice\n');
  write(t, '.env', 'NOT_FOR_GAMES=1\n');
  write(t, 'node_modules/left-over/index.js', 'x\n');
  write(t, 'target/deploy/turn_duel.so', 'x\n');
  write(t, 'dist/index.html', 'x\n');
  write(t, '.keys/local/placeholder.txt', 'not a key\n');
  write(t, '.solana-game/run.json', '{}\n');
  write(t, 'cache.tsbuildinfo', '{}\n');

  if (guards) {
    write(skill, 'guards/run.sh', '#!/bin/sh\nexit 0\n', 0o755);
    write(skill, 'guards/key-guard.mjs', 'export {};\n');
    write(skill, 'guards/test/corpus.json', '[]\n');
  }
  if (settings) write(skill, 'guards/project-settings.json', '{\n  "permissions": { "deny": ["Read(./.keys/**)"] }\n}\n');
  if (fixIt) {
    write(root, 'skills/fix-it/explain-error.mjs', 'export {};\n');
    write(root, 'skills/fix-it/errors.json', '[]\n');
  }
  return { root, script: path.join(skill, 'scripts', 'new-game.mjs'), skill };
}

function isolatedEnv(home, extra = {}) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'), ...extra };
  for (const key of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
  return env;
}

function run(script, args, { cwd, home }) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, env: isolatedEnv(home), encoding: 'utf8', timeout: 120000 });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { ...r, json };
}

function gitOut(cwd, home, ...args) {
  const r = spawnSync('git', args, { cwd, env: isolatedEnv(home), encoding: 'utf8' });
  return (r.stdout || '').trim();
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));
const executable = (file) => (fs.statSync(file).mode & 0o111) !== 0;

describe('new-game: helpers', () => {
  it('skips build output, keys, local chain state and secrets', () => {
    for (const name of ['node_modules', 'target', '.keys', 'dist', '.git', '.solana-game', 'test-ledger', '.env', '.env.local', 'app.tsbuildinfo']) assert.ok(skipEntry(name), name);
    for (const name of ['src', '.env.example', '.githooks', 'prebuilt', 'GAME.md', '.gitignore']) assert.ok(!skipEntry(name), name);
  });

  it('adds only the missing secret lines to .gitignore', () => {
    const r = ensureSecretIgnores('node_modules/\n.keys/\n');
    assert.deepEqual(r.added, ['.env', '.env.*', '!.env.example', '.envrc', '.npmrc', '.claude/settings.local.json']);
    assert.match(r.text, /# Added by new-game/);
    const full = ensureSecretIgnores(r.text);
    assert.deepEqual(full.added, []);
    assert.equal(full.text, r.text);
    assert.deepEqual(ensureSecretIgnores('').added.length, 8);
  });

  it('picks this folder when it holds only dotfiles, else ~/Games/<slug>', () => {
    const home = tmp('sgs-home-');
    const empty = path.join(home, 'empty');
    fs.mkdirSync(path.join(empty, '.claude'), { recursive: true });
    const skillRoot = path.join(home, 'pkg');
    assert.equal(chooseTarget({ cwd: empty, home, slug: 'duel', skillRoot }).target, empty);
    fs.writeFileSync(path.join(empty, 'notes.txt'), 'x');
    const t = chooseTarget({ cwd: empty, home, slug: 'duel', skillRoot });
    assert.equal(t.target, path.join(home, 'Games', 'duel'));
    assert.equal(t.reason, 'games');
  });

  it('refuses a synced --dir and a --dir inside the package', () => {
    const home = tmp('sgs-home-');
    const skillRoot = path.join(home, 'pkg', 'skills', 'solana-game');
    assert.throws(() => chooseTarget({ dir: path.join(home, 'Dropbox', 'duel'), cwd: home, home, slug: 'duel', skillRoot }), (err) => err instanceof UserError && /Dropbox/.test(err.message));
    assert.throws(() => chooseTarget({ dir: path.join(skillRoot, 'templates', 'x'), cwd: home, home, slug: 'duel', skillRoot }), /inside the solana-game package/);
  });
});

describe('new-game: making a game from a stub template', () => {
  it('builds the full game project contract', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'Projects', 'space-duel');
    const r = run(pkg.script, ['--name', 'Space Duel', '--idea', 'Line up four rings before the timer runs out.', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const res = r.json;
    assert.equal(res.ok, true);
    assert.equal(res.path, dir);
    assert.equal(res.slug, 'space-duel');
    assert.equal(res.template, 'stub-duel');
    assert.equal(res.templateVersion, '0.3.1');
    assert.equal(res.installed, 'skipped');
    assert.equal(res.placement, 'dir');

    // Template copied without build output, keys, local state or secrets.
    for (const rel of ['src/kernel/rpc.ts', 'src/main.ts', '.env.example', 'package-lock.json']) assert.ok(exists(dir, rel), rel);
    for (const rel of ['.env', 'node_modules', 'target', 'dist', '.keys', '.solana-game/run.json', 'cache.tsbuildinfo']) assert.ok(!exists(dir, rel), rel);

    // Placeholders filled.
    assert.equal(fs.readFileSync(path.join(dir, 'GAME.md'), 'utf8'), '# Space Duel\n\nIdea: Line up four rings before the timer runs out.\nSlug: space-duel\nmoney: none\n');
    assert.equal(fs.readFileSync(path.join(dir, 'README.md'), 'utf8'), '# Space Duel\n\nLine up four rings before the timer runs out.\n');
    assert.deepEqual(readJson(path.join(dir, 'game.config.json')), { name: 'Space Duel', title: 'Welcome to Space Duel', board: { width: 6, height: 6 }, slug: 'space-duel' });

    // Guards, explainer and settings.
    assert.ok(exists(dir, 'scripts/guard/run.sh'));
    assert.ok(exists(dir, 'scripts/guard/key-guard.mjs'));
    assert.ok(!exists(dir, 'scripts/guard/test'), 'guards/test is not copied');
    assert.ok(exists(dir, 'scripts/explain-error.mjs'));
    assert.ok(exists(dir, 'scripts/errors.json'));
    assert.equal(fs.readFileSync(path.join(dir, '.claude', 'settings.json'), 'utf8'), fs.readFileSync(path.join(pkg.skill, 'guards', 'project-settings.json'), 'utf8'));
    if (POSIX) {
      assert.ok(executable(path.join(dir, 'scripts', 'guard', 'run.sh')));
      assert.ok(executable(path.join(dir, '.githooks', 'pre-commit')));
    }
    const ignore = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
    for (const line of ['.keys/', '.env', '.env.*', '!.env.example']) assert.ok(ignore.split('\n').includes(line), line);

    // .solana-game marker folder.
    assert.deepEqual(fs.readFileSync(path.join(dir, '.solana-game', 'stack.json')), fs.readFileSync(REAL_STACK));
    const lock = readJson(path.join(dir, '.solana-game', 'lock.json'));
    assert.deepEqual(Object.keys(lock), ['stack', 'template', 'templateVersion', 'kernelHash', 'startHash', 'guardsHash']);
    assert.equal(lock.stack, readJson(REAL_STACK).id);
    assert.equal(lock.template, 'stub-duel');
    assert.equal(lock.templateVersion, '0.3.1');
    assert.equal(lock.kernelHash, kernelHash(dir));
    assert.equal(lock.startHash, watchedHash(dir));
    assert.equal(lock.guardsHash, guardsHash(dir));
    assert.equal(res.guardsHash, lock.guardsHash);

    // git: hooks path, placeholder identity, first checkpoint, clean tree.
    assert.equal(gitOut(dir, home, 'config', 'core.hooksPath'), '.githooks');
    assert.equal(gitOut(dir, home, 'config', '--local', 'user.email'), 'game@example.invalid');
    assert.equal(res.git.identity, 'placeholder');
    assert.ok(res.warnings.some((w) => w.includes('Game Maker <game@example.invalid>')));
    const first = gitOut(dir, home, 'rev-list', '--max-parents=0', 'HEAD');
    assert.equal(res.git.firstCommit, first);
    assert.deepEqual(gitOut(dir, home, 'log', '--format=%s').split('\n'), ['Record checkpoint: new game from the starter', 'new game from the starter']);
    assert.equal(gitOut(dir, home, 'status', '--porcelain'), '');
    assert.equal(gitOut(dir, home, 'ls-files', '.env'), '');
    const state = readJson(path.join(dir, '.solana-game', 'state.json'));
    assert.equal(state.milestone, 'practice');
    assert.equal(state.mode, 'practice');
    assert.equal(state.network, 'none');
    assert.equal(state.lastCheck, null);
    assert.equal(state.checkpoints.length, 1);
    assert.equal(state.checkpoints[0].id, first);
    assert.equal(state.checkpoints[0].label, 'new game from the starter');
    assert.ok(!Number.isNaN(Date.parse(state.checkpoints[0].at)));
  });

  it("keeps the person's own git identity when one is set up", () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    fs.writeFileSync(path.join(home, '.gitconfig'), '[user]\n\tname = Test Player\n\temail = player@example.com\n');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.json.git.identity, 'existing');
    assert.equal(gitOut(dir, home, 'config', '--local', '--get', 'user.email'), '');
    assert.equal(gitOut(dir, home, 'log', '-1', '--format=%ae'), 'player@example.com');
  });

  it('fills a missing idea with a visible marked slot', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(fs.readFileSync(path.join(dir, 'GAME.md'), 'utf8'), /Idea: One-line idea to confirm/);
    assert.equal(r.json.idea, null);
  });

  it('warns and carries on when the guards or settings are missing', () => {
    const pkg = stubPackage({ guards: false, settings: false });
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const w = r.json.warnings.join('\n');
    assert.match(w, /guards folder .* is missing/);
    assert.match(w, /project-settings\.json is missing/);
    assert.ok(!exists(dir, 'scripts/guard'));
    assert.equal(readJson(path.join(dir, '.solana-game', 'lock.json')).guardsHash, guardsHash(dir));
  });

  it('refuses, writing nothing, when the fix-it files are missing', () => {
    const pkg = stubPackage({ fixIt: false });
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.match(r.json.error, /explain-error\.mjs and errors\.json are missing/);
    assert.ok(!fs.existsSync(dir));
  });

  it('refuses a template that lacks a file every game needs', () => {
    const pkg = stubPackage();
    fs.rmSync(path.join(pkg.skill, 'templates', 'stub-duel', 'AUTHORITY.md'));
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.match(r.json.error, /missing AUTHORITY\.md/);
    assert.ok(!fs.existsSync(dir));
  });

  it('fills the name into every top-level doc and index.html', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Moon Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    for (const f of ['AUTHORITY.md', 'AGENTS.md', 'index.html']) assert.match(fs.readFileSync(path.join(dir, f), 'utf8'), /Moon Duel/, f);
    assert.ok(!r.json.warnings.some((w) => w.includes('{{name}}')), r.json.warnings.join('\n'));
  });

  it('never commits dotfiles that were already in the folder', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const here = path.join(home, 'session');
    write(here, '.npmrc', '//registry.example.invalid/:_authToken=not-a-real-token\n');
    write(here, '.envrc', 'export X=1\n');
    write(here, '.claude/settings.local.json', '{}\n');
    write(here, '.agents/skills/solana-game/SKILL.md', '# copy\n');
    const r = run(pkg.script, ['--name', 'Here Duel', '--template', 'stub-duel', '--no-install', '--json'], { cwd: here, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const tracked = gitOut(here, home, 'ls-files').split('\n');
    for (const f of ['.npmrc', '.envrc', '.claude/settings.local.json', '.agents/skills/solana-game/SKILL.md']) {
      assert.ok(!tracked.includes(f), `${f} must not be committed`);
      assert.ok(exists(here, f), `${f} stays on disk`);
    }
    assert.ok(tracked.includes('.claude/settings.json'));
    assert.equal(gitOut(here, home, 'status', '--porcelain'), '');
    assert.ok(r.json.warnings.some((w) => w.includes('Left out of git')));
  });

  it('refuses a folder that is already a git repository', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'repo');
    fs.mkdirSync(dir, { recursive: true });
    spawnSync('git', ['init', '-q'], { cwd: dir });
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.match(r.json.error, /already a git repository/);
    assert.deepEqual(fs.readdirSync(dir), ['.git']);
    const viaCwd = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--no-install', '--json'], { cwd: dir, home });
    assert.equal(viaCwd.status, 0, viaCwd.stderr || viaCwd.stdout);
    assert.equal(viaCwd.json.path, path.join(home, 'Games', 'duel'));
  });

  it('uses this folder when it holds only dotfiles', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const here = path.join(home, 'session');
    fs.mkdirSync(path.join(here, '.vscode'), { recursive: true });
    const r = run(pkg.script, ['--name', 'Here Duel', '--template', 'stub-duel', '--no-install', '--json'], { cwd: here, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.json.path, here);
    assert.equal(r.json.placement, 'cwd');
    assert.ok(exists(here, '.vscode'));
  });

  it('goes to ~/Games/<slug> from a busy folder, and never reuses a busy game folder', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const busy = path.join(home, 'busy');
    write(busy, 'notes.txt', 'mine\n');
    const first = run(pkg.script, ['--name', 'Space Duel', '--template', 'stub-duel', '--no-install', '--json'], { cwd: busy, home });
    assert.equal(first.status, 0, first.stderr || first.stdout);
    assert.equal(first.json.path, path.join(home, 'Games', 'space-duel'));
    const second = run(pkg.script, ['--name', 'Space Duel', '--template', 'stub-duel', '--no-install', '--json'], { cwd: busy, home });
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.equal(second.json.path, path.join(home, 'Games', 'space-duel-2'));
    assert.equal(second.json.slug, 'space-duel-2');
    assert.equal(readJson(path.join(home, 'Games', 'space-duel-2', 'game.config.json')).slug, 'space-duel-2');
    assert.equal(fs.readFileSync(path.join(busy, 'notes.txt'), 'utf8'), 'mine\n');
  });

  it('refuses a folder that already has files, and leaves it alone', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'taken');
    write(dir, 'keep.txt', 'keep\n');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.equal(r.json.ok, false);
    assert.match(r.json.error, /already has files/);
    assert.deepEqual(fs.readdirSync(dir), ['keep.txt']);
  });

  it('refuses to write over an existing dotfile', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'dots');
    write(dir, '.gitignore', 'mine\n');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.match(r.json.error, /\.gitignore/);
    assert.equal(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), 'mine\n');
  });

  it('refuses synced folders without creating anything', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'Dropbox', 'space-duel');
    const r = run(pkg.script, ['--name', 'Space Duel', '--template', 'stub-duel', '--dir', dir, '--no-install'], { cwd: home, home });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /synced by Dropbox/);
    assert.ok(!fs.existsSync(dir));
  });

  it('rejects bad names, bad templates and unknown options', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const noName = run(pkg.script, ['--template', 'stub-duel', '--json'], { cwd: home, home });
    assert.equal(noName.status, 1);
    assert.match(noName.json.error, /Give the game a name/);
    const sneaky = run(pkg.script, ['--name', 'Duel', '--template', '../../x', '--json'], { cwd: home, home });
    assert.equal(sneaky.status, 1);
    assert.match(sneaky.json.error, /not a template name/);
    const unknown = run(pkg.script, ['--name', 'Duel', '--template', 'no-such', '--json'], { cwd: home, home });
    assert.equal(unknown.status, 1);
    assert.match(unknown.json.error, /Templates: stub-duel/);
    const flag = run(pkg.script, ['--name', 'Duel', '--force'], { cwd: home, home });
    assert.equal(flag.status, 2);
    assert.match(flag.stderr, /Usage: node new-game\.mjs/);
  });

  it('prints plain-English next steps without --json', () => {
    const pkg = stubPackage();
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'duel');
    const r = run(pkg.script, ['--name', 'Duel', '--template', 'stub-duel', '--dir', dir, '--no-install'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Your game "Duel" is ready in ~\/duel/);
    assert.match(r.stdout, /They only block, never allow/);
    assert.match(r.stdout, new RegExp(`Next: cd "${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}" && npm ci && npm run play`));
  });
});

describe('new-game: the real turn-duel template', () => {
  const ready = fs.existsSync(path.join(REAL_TEMPLATE, 'package.json'));
  it('makes a game from templates/turn-duel with --no-install', { skip: ready ? false : 'templates/turn-duel/package.json is not there yet' }, () => {
    const home = tmp('sgs-home-');
    const dir = path.join(home, 'real-duel');
    const r = run(path.join(SCRIPTS, 'new-game.mjs'), ['--name', 'Real Duel', '--idea', 'A smoke test.', '--dir', dir, '--no-install', '--json'], { cwd: home, home });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.json.template, 'turn-duel');
    const pkg = readJson(path.join(REAL_TEMPLATE, 'package.json'));
    const lock = readJson(path.join(dir, '.solana-game', 'lock.json'));
    assert.equal(lock.templateVersion, String(pkg.version));
    assert.equal(lock.kernelHash, kernelHash(dir));
    assert.equal(lock.guardsHash, guardsHash(dir));
    assert.deepEqual(fs.readFileSync(path.join(dir, '.solana-game', 'stack.json')), fs.readFileSync(REAL_STACK));
    for (const rel of ['node_modules', 'target', '.keys', 'dist']) assert.ok(!exists(dir, rel), rel);
    for (const f of ['GAME.md', 'README.md', 'game.config.json']) {
      if (exists(dir, f)) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /\{\{(name|idea)\}\}/, f);
    }
    if (exists(dir, 'game.config.json')) assert.equal(readJson(path.join(dir, 'game.config.json')).name, 'Real Duel');
    if (fs.existsSync(path.join(SKILL, 'guards', 'run.sh'))) assert.ok(exists(dir, 'scripts/guard/run.sh'));
    assert.equal(gitOut(dir, home, 'status', '--porcelain'), '');
  });
});

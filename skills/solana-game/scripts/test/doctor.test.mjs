import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  checkAnchor,
  checkDisk,
  checkFolder,
  checkNode,
  checkSurfpool,
  hasFlag,
  parseAnchorToml,
  parseFlags,
  parseAnchorVersion,
  parseCargoBuildSbfVersion,
  parseGitVersion,
  parseRustupToolchains,
  parseSolanaVersion,
  parseSurfpoolVersion,
  renderText,
  runDoctor,
  targetNameFor,
  TRAP_DETECTORS,
} from '../doctor.mjs';
import { loadStack } from '../lib/stack.mjs';
import { fakeSystem, OUT, pinnedMachineCommands, pinnedMachineWhich } from './helpers/fake-system.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DOCTOR = path.join(HERE, '..', 'doctor.mjs');
const HOME = '/Users/player';

/** The real stack file with the pins these fakes were captured against, so the tests survive stack bumps. */
function testStack(overrides = {}) {
  const stack = structuredClone(loadStack());
  stack.toolchain.node.min = '22.20.0';
  stack.toolchain.git.min = '2.30.0';
  stack.toolchain.rust.channel = '1.89.0';
  stack.toolchain.solana.pinned = '4.2.2';
  stack.toolchain.solana.knownGood = ['4.1.2', '4.2.2'];
  stack.toolchain.solana.never = ['4.5.0-rc.1'];
  stack.toolchain.platformTools.expected = 'v1.57';
  stack.toolchain.platformTools.targetName = 'sbpf';
  stack.toolchain.anchor.pinned = '1.2.2';
  stack.toolchain.anchor.repo = 'https://github.com/otter-sec/anchor';
  stack.toolchain.surfpool.pinned = '1.8.0';
  stack.toolchain.surfpool.repo = 'https://github.com/solana-foundation/surfpool';
  stack.toolchain.surfpool.requiredFlags = ['--offline', '--no-tui', '--port', '--ws-port'];
  return Object.assign(stack, overrides);
}

function pinnedMachine(extra = {}) {
  return fakeSystem({
    home: HOME,
    commands: { ...pinnedMachineCommands(HOME), ...(extra.commands || {}) },
    which: { ...pinnedMachineWhich(HOME), ...(extra.which || {}) },
    files: { [`${HOME}/.cache/solana/v1.57/platform-tools/rust/bin/rustc`]: '', ...(extra.files || {}) },
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => !['commands', 'which', 'files'].includes(k))),
  });
}

const byId = (report, id) => report.checks.find((c) => c.id === id);
const trap = (report, id) => report.traps.find((t) => t.id === id);

describe('doctor: parsing tool output', () => {
  it('reads versions from real output lines', () => {
    assert.equal(parseGitVersion(OUT.git), '2.54.0');
    assert.equal(parseGitVersion(OUT.gitWindows), '2.47.1');
    assert.deepEqual(parseSolanaVersion(OUT.solana210), { version: '2.1.0', client: 'Agave' });
    assert.equal(parseSolanaVersion(OUT.solana422).version, '4.2.2');
    assert.equal(parseAnchorVersion(OUT.anchor0311), '0.31.1');
    assert.equal(parseAnchorVersion('anchor-cli 2.0.0-rc.4\n'), '2.0.0-rc.4');
    assert.equal(parseSurfpoolVersion(OUT.surfpool180), '1.8.0');
    assert.equal(parseGitVersion('not git'), null);
  });

  it('reads both cargo-build-sbf output styles', () => {
    assert.deepEqual(parseCargoBuildSbfVersion(OUT.sbf210), { version: '2.1.0', platformTools: 'v1.43', rustc: '1.79.0' });
    assert.deepEqual(parseCargoBuildSbfVersion(OUT.sbf422), { version: '4.1.0', platformTools: 'v1.54', rustc: '1.89.0' });
    assert.equal(parseCargoBuildSbfVersion(''), null);
  });

  it('lists rustup toolchains without notes', () => {
    assert.deepEqual(parseRustupToolchains(OUT.rustupList), ['stable-aarch64-apple-darwin', '1.89.0-aarch64-apple-darwin']);
  });

  it('finds flags in help text as whole words', () => {
    assert.ok(hasFlag(OUT.surfpoolHelp, '--offline'));
    assert.ok(hasFlag(OUT.surfpoolHelp, '--port'));
    assert.ok(hasFlag(OUT.surfpoolHelp, '--ws-port'));
    assert.ok(!hasFlag(OUT.surfpoolOldHelp, '--offline'));
    assert.ok(!hasFlag('  --portable', '--port'));
  });

  it('reads the [toolchain] section of Anchor.toml', () => {
    const toml = '[toolchain]\nsolana_version = "2.1.0" # pinned\nanchor_version = "0.31.1"\n\n[programs.localnet]\nturn_duel = "abc"\n';
    assert.deepEqual(parseAnchorToml(toml).toolchain, { solana_version: '2.1.0', anchor_version: '0.31.1' });
    assert.deepEqual(parseAnchorToml('[toolchain]\n\n[features]\nresolution = true\n').toolchain, {});
    assert.equal(parseAnchorToml('').hasToolchain, false);
  });

  it('names the build target from the platform-tools version', () => {
    const stack = testStack();
    assert.equal(targetNameFor('v1.43', stack), 'sbf');
    assert.equal(targetNameFor('v1.54', stack), 'sbf');
    assert.equal(targetNameFor('v1.57', stack), 'sbpf');
    assert.equal(targetNameFor('v1.60', stack), 'sbpf');
  });
});

describe('doctor: quick checks', () => {
  it('passes a machine that matches the stack', () => {
    const sys = pinnedMachine();
    const report = runDoctor({ sys, stack: testStack() });
    assert.equal(report.ok, true);
    assert.equal(report.mode, 'quick');
    assert.deepEqual(report.checks.map((c) => c.id), ['node', 'git', 'disk', 'folder', 'surfpool']);
    assert.ok(report.checks.every((c) => c.status === 'ok'), JSON.stringify(report.checks, null, 2));
    assert.equal(report.traps.length, 0);
  });

  it('fails an old Node and does not save its path', () => {
    const sys = pinnedMachine({ nodeVersion: '20.11.0' });
    const report = runDoctor({ sys, stack: testStack() });
    assert.equal(byId(report, 'node').status, 'fail');
    assert.match(byId(report, 'node').fix.source, /nodejs\.org/);
    assert.equal(report.nodePath.written, false);
    assert.deepEqual(sys.written, {});
  });

  it('saves the node path for the guard wrapper and says it holds no secrets', () => {
    const sys = pinnedMachine({ execPath: '/opt/node/bin/node' });
    const report = runDoctor({ sys, stack: testStack() });
    assert.equal(sys.written[`${HOME}/.config/solana-games/node-path`], '/opt/node/bin/node\n');
    assert.equal(report.nodePath.written, true);
    assert.equal(report.nodePath.file, '~/.config/solana-games/node-path');
    assert.match(renderText(report), /holds no secrets/);
  });

  it('grades free disk space', () => {
    const stack = testStack();
    assert.equal(checkDisk(pinnedMachine({ freeGB: 1 }), stack).status, 'fail');
    assert.equal(checkDisk(pinnedMachine({ freeGB: 5 }), stack).status, 'warn');
    assert.equal(checkDisk(pinnedMachine({ freeGB: 50 }), stack).status, 'ok');
    assert.equal(checkDisk(pinnedMachine({ freeGB: null }), stack).status, 'info');
  });

  it('warns about iCloud Desktop & Documents, and fails a game inside it', () => {
    const icloud = `${HOME}/Library/Mobile Documents/com~apple~CloudDocs/Desktop`;
    const plain = pinnedMachine({ cwd: `${HOME}/Documents/ideas`, dirs: [icloud] });
    const warn = checkFolder(plain, null);
    assert.equal(warn.status, 'warn');
    assert.equal(warn.found, 'iCloud Desktop & Documents');
    assert.match(warn.detail, /~\/Games/);

    const inGame = pinnedMachine({ cwd: `${HOME}/Documents/space-duel`, dirs: [icloud, `${HOME}/Documents/space-duel/.solana-game`] });
    const fail = checkFolder(inGame, `${HOME}/Documents/space-duel`);
    assert.equal(fail.status, 'fail');
    assert.ok(fail.fix.commands[0].includes('cp -R'));
  });

  it('does not flag ~/Documents when iCloud Desktop & Documents is off', () => {
    const sys = pinnedMachine({ cwd: `${HOME}/Documents/ideas` });
    assert.equal(checkFolder(sys, null).status, 'ok');
  });

  it('flags Dropbox, OneDrive and Google Drive folders', () => {
    for (const [cwd, provider] of [
      [`${HOME}/Dropbox/games`, 'Dropbox'],
      [`${HOME}/Library/CloudStorage/OneDrive-Personal/games`, 'OneDrive'],
      [`${HOME}/Library/CloudStorage/GoogleDrive-someone/My Drive/games`, 'Google Drive'],
    ]) {
      const check = checkFolder(pinnedMachine({ cwd }), null);
      assert.equal(check.status, 'warn', cwd);
      assert.equal(check.found, provider, cwd);
    }
  });

  it('warns when Surfpool is missing, but practice mode still passes', () => {
    const commands = pinnedMachineCommands(HOME);
    delete commands['surfpool --version'];
    delete commands['surfpool start --help'];
    const sys = fakeSystem({ home: HOME, commands, which: pinnedMachineWhich(HOME) });
    const report = runDoctor({ sys, stack: testStack() });
    assert.equal(byId(report, 'surfpool').status, 'warn');
    assert.equal(report.ok, true);
    assert.match(byId(report, 'surfpool').fix.source, /surfpool\/releases\/tag\/v1\.8\.0$/);
  });

  it('fails a Surfpool without --offline', () => {
    const sys = pinnedMachine({ commands: { 'surfpool --version': 'surfpool 0.9.0\n', 'surfpool start --help': OUT.surfpoolOldHelp } });
    const check = checkSurfpool(sys, testStack());
    assert.equal(check.status, 'fail');
    assert.match(check.detail, /--offline/);
  });

  it('warns when Surfpool differs from the pin', () => {
    const sys = pinnedMachine({ commands: { 'surfpool --version': 'surfpool 1.9.0\n' } });
    const check = checkSurfpool(sys, testStack());
    assert.equal(check.status, 'warn');
    assert.match(check.detail, /pins 1\.8\.0/);
  });

  it('checks Node against the stack minimum', () => {
    assert.equal(checkNode(pinnedMachine({ nodeVersion: '22.20.0' }), testStack()).status, 'ok');
    assert.equal(checkNode(pinnedMachine({ nodeVersion: '22.19.9' }), testStack()).status, 'fail');
  });
});

describe('doctor: full checks and traps', () => {
  it('passes a machine that matches the stack, with no traps', () => {
    const report = runDoctor({ full: true, sys: pinnedMachine(), stack: testStack() });
    assert.equal(report.ok, true, renderText(report));
    for (const id of ['rust', 'solana', 'cargo-build-sbf', 'platform-tools', 'anchor']) assert.equal(byId(report, id).status, 'ok', id);
    assert.equal(byId(report, 'anchor-toml').status, 'skip');
    assert.ok(report.traps.length >= 4);
    for (const t of report.traps) assert.notEqual(t.status, 'fail', `${t.id}: ${t.evidence}`);
  });

  it('diagnoses the maintainer machine: old Solana, Anchor 0.31.1 on PATH, Anchor 1.2.2 in avm', () => {
    const sys = pinnedMachine({
      commands: { 'solana --version': OUT.solana210, 'cargo-build-sbf --version': OUT.sbf210, 'anchor --version': OUT.anchor0311 },
      files: { [`${HOME}/.avm/bin/anchor-1.2.2`]: '' },
      dirs: [`${HOME}/.local/share/solana/install/releases/4.2.2`],
    });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    assert.equal(report.ok, false);

    const solana = byId(report, 'solana');
    assert.equal(solana.status, 'fail');
    assert.ok(solana.fix.commands.includes('agave-install init 4.2.2'));
    assert.ok(solana.fix.commands.includes('sh -c "$(curl -sSfL https://release.anza.xyz/v4.2.2/install)"'));
    assert.equal(solana.fix.source, 'https://docs.anza.xyz/cli/install');

    const anchor = byId(report, 'anchor');
    assert.equal(anchor.status, 'fail');
    assert.equal(anchor.found, '0.31.1');
    assert.equal(anchor.via, 'PATH');
    assert.deepEqual(anchor.fix.commands, ['avm use 1.2.2', 'export ANCHOR_BIN="$HOME/.avm/bin/anchor-1.2.2"']);
    assert.equal(anchor.fix.source, 'https://www.anchor-lang.com/docs/installation');

    assert.equal(trap(report, 'stable-rust-1-79').status, 'fail');
    assert.match(trap(report, 'stable-rust-1-79').evidence, /Rust 1\.79\.0/);
    assert.equal(trap(report, 'sbf-sbpf-rename').status, 'fail');
    assert.match(trap(report, 'sbf-sbpf-rename').evidence, /"sbf"/);
    assert.equal(trap(report, 'brew-solana').status, 'ok');
    assert.equal(trap(report, 'anchor-toolchain-404').status, 'ok');

    const text = renderText(report);
    assert.match(text, /\$ avm use 1\.2\.2/);
    assert.match(text, /Source: https:\/\/www\.anchor-lang\.com\/docs\/installation/);
    assert.match(text, /doctor installed nothing/);
  });

  it('prefers ANCHOR_BIN over PATH', () => {
    const bin = `${HOME}/.avm/bin/anchor-1.2.2`;
    const sys = pinnedMachine({ env: { ANCHOR_BIN: bin }, commands: { 'anchor --version': OUT.anchor0311, [`${bin} --version`]: OUT.anchor122 } });
    const check = checkAnchor(sys, testStack());
    assert.equal(check.status, 'ok');
    assert.equal(check.via, 'ANCHOR_BIN');
    assert.match(check.detail, /ANCHOR_BIN/);
  });

  it('expands ~ in ANCHOR_BIN and fails clearly when it does not run', () => {
    const ok = pinnedMachine({ env: { ANCHOR_BIN: '~/.avm/bin/anchor-1.2.2' }, commands: { [`${HOME}/.avm/bin/anchor-1.2.2 --version`]: OUT.anchor122 } });
    assert.equal(checkAnchor(ok, testStack()).status, 'ok');
    const broken = pinnedMachine({ env: { ANCHOR_BIN: '/nowhere/anchor' } });
    const check = checkAnchor(broken, testStack());
    assert.equal(check.status, 'fail');
    assert.match(check.detail, /ANCHOR_BIN is set to \/nowhere\/anchor/);
  });

  it('suggests installing avm when neither avm nor the pinned Anchor is present', () => {
    const sys = pinnedMachine({ which: { avm: null }, commands: { 'anchor --version': OUT.anchor0311 } });
    const check = checkAnchor(sys, testStack());
    assert.equal(check.status, 'fail');
    assert.equal(check.fix.commands[0], 'cargo install --git https://github.com/otter-sec/anchor avm --locked --force');
    assert.deepEqual(check.fix.commands.slice(1), ['avm install 1.2.2', 'avm use 1.2.2']);
  });

  it('detects Homebrew solana without cargo-build-sbf', () => {
    const commands = { ...pinnedMachineCommands(HOME), 'solana --version': OUT.solana210 };
    delete commands['cargo-build-sbf --version'];
    const sys = fakeSystem({
      home: HOME,
      commands,
      which: { ...pinnedMachineWhich(HOME), solana: '/opt/homebrew/bin/solana', 'cargo-build-sbf': null, 'agave-install': null },
      realpaths: { '/opt/homebrew/bin/solana': '/opt/homebrew/Cellar/solana/2.1.0/bin/solana' },
    });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    assert.equal(trap(report, 'brew-solana').status, 'fail');
    assert.match(trap(report, 'brew-solana').evidence, /Homebrew/);
    assert.equal(byId(report, 'cargo-build-sbf').status, 'fail');
    assert.equal(trap(report, 'sbf-sbpf-rename').status, 'info', 'cannot check target names without cargo-build-sbf');
  });

  it('leaves an old default Rust alone when rustup has the pinned channel (rust-toolchain.toml picks it)', () => {
    const sys = pinnedMachine({ commands: { 'rustc --version': 'rustc 1.79.0 (129f3b996 2024-06-10)\n', 'cargo --version': 'cargo 1.79.0 (ffa9cf99a 2024-06-03)\n' } });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    assert.notEqual(trap(report, 'stable-rust-1-79').status, 'fail');
    assert.notEqual(byId(report, 'rust').status, 'fail');
  });

  it('fails a system Rust without rustup that is older than the pinned channel', () => {
    const sys = pinnedMachine({
      commands: { 'rustc --version': 'rustc 1.80.1 (3f5fd8dd4 2024-08-06)\n', 'cargo --version': 'cargo 1.80.1 (376290515 2024-07-16)\n' },
      which: { rustup: null },
    });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    const rust = byId(report, 'rust');
    assert.equal(rust.status, 'fail');
    assert.match(rust.fix.steps[0], /rustup/);
    assert.notEqual(trap(report, 'stable-rust-1-79').status, 'fail', 'installing Solana cannot fix the host Rust');
  });

  it('flags avm without the Solana CLI on PATH (avm would install Solana by itself)', () => {
    const commands = pinnedMachineCommands(HOME);
    delete commands['solana --version'];
    const sys = fakeSystem({ home: HOME, commands, which: { ...pinnedMachineWhich(HOME), solana: null } });
    const report = runDoctor({ full: true, sys, stack: testStack({ traps: [{ id: 'avm-auto-solana', detect: 'x', fix: 'y' }] }) });
    assert.equal(trap(report, 'avm-auto-solana').status, 'fail');
    const ok = runDoctor({ full: true, sys: pinnedMachine(), stack: testStack({ traps: [{ id: 'avm-auto-solana', detect: 'x', fix: 'y' }] }) });
    assert.equal(trap(ok, 'avm-auto-solana').status, 'ok');
  });

  it('says plainly that the pinned tools have no Linux ARM64 builds', () => {
    const sys = fakeSystem({ home: HOME, platform: 'linux', arch: 'arm64', commands: { 'git --version': OUT.git }, which: { git: '/usr/bin/git' } });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    for (const id of ['surfpool', 'solana', 'anchor']) {
      const c = byId(report, id);
      assert.ok(c && c.fix, id);
      assert.match(c.fix.steps.join(' '), /no ready-made Linux ARM64 build/, id);
      assert.deepEqual(c.fix.commands, [], id);
    }
  });

  it('parses flags without node:util parseArgs, and its files avoid syntax old Node cannot parse', () => {
    assert.deepEqual(parseFlags(['--full', '--json']), { full: true, json: true, help: false });
    assert.throws(() => parseFlags(['--nope']), /Unknown option/);
    const dir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
    for (const f of ['doctor.mjs', 'lib/folders.mjs', 'lib/stack.mjs', 'lib/system.mjs']) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(text, /parseArgs|\?\.[\w([]|\?\?|\.at\(|replaceAll/, f);
    }
  });

  it("checks the game's Anchor.toml and uses the game's own stack file", () => {
    const game = `${HOME}/Games/space-duel`;
    const gameStack = testStack({ id: '2026.10-test' });
    const sys = pinnedMachine({
      cwd: `${game}/src`,
      files: {
        [`${game}/.solana-game/stack.json`]: JSON.stringify(gameStack),
        [`${game}/Anchor.toml`]: '[toolchain]\nsolana_version = "2.1.0"\n',
      },
    });
    const report = runDoctor({ full: true, sys });
    assert.equal(report.stack.id, '2026.10-test');
    assert.equal(report.stack.source, 'game');
    assert.equal(report.gameRoot, '~/Games/space-duel');
    assert.equal(byId(report, 'anchor-toml').status, 'fail');
    assert.equal(trap(report, 'anchor-toolchain-404').status, 'fail');
    assert.match(renderText(report), /from this game's \.solana-game\/stack\.json/);
  });

  it('accepts an empty [toolchain] and warns about a different anchor_version', () => {
    const game = `${HOME}/Games/space-duel`;
    const files = (toml) => ({ [`${game}/.solana-game/stack.json`]: JSON.stringify(testStack()), [`${game}/Anchor.toml`]: toml });
    const empty = runDoctor({ full: true, sys: pinnedMachine({ cwd: game, files: files('[toolchain]\n\n[features]\nresolution = true\n') }) });
    assert.equal(byId(empty, 'anchor-toml').status, 'ok');
    const other = runDoctor({ full: true, sys: pinnedMachine({ cwd: game, files: files('[toolchain]\nanchor_version = "0.31.1"\n') }) });
    assert.equal(byId(other, 'anchor-toml').status, 'warn');
  });

  it('grades Solana versions: known good, untested newer, never', () => {
    const run = (out) => byId(runDoctor({ full: true, sys: pinnedMachine({ commands: { 'solana --version': out } }), stack: testStack() }), 'solana');
    assert.equal(run('solana-cli 4.1.2 (src:x; feat:y, client:Agave)\n').status, 'ok');
    assert.equal(run(OUT.solana442).status, 'warn');
    assert.equal(run('solana-cli 4.5.0-rc.1 (src:x; feat:y, client:Agave)\n').status, 'fail');
  });

  it('notes platform-tools that are not downloaded yet, and fails ones without the target', () => {
    const missing = pinnedMachine();
    missing.exists = () => false;
    const report = runDoctor({ full: true, sys: missing, stack: testStack() });
    assert.equal(byId(report, 'platform-tools').status, 'info');

    const noTarget = pinnedMachine({ commands: { [`${HOME}/.cache/solana/v1.57/platform-tools/rust/bin/rustc --print target-list`]: OUT.targets143 } });
    const bad = runDoctor({ full: true, sys: noTarget, stack: testStack() });
    assert.equal(byId(bad, 'platform-tools').status, 'fail');
    assert.match(byId(bad, 'platform-tools').fix.commands[0], /--force-tools-install --tools-version v1\.57/);
  });

  it('lists a trap that has no detector as not checked', () => {
    const stack = testStack();
    stack.traps = [...stack.traps, { id: 'brand-new-trap', detect: 'something odd', fix: 'do the thing' }];
    const report = runDoctor({ full: true, sys: pinnedMachine(), stack });
    const t = trap(report, 'brand-new-trap');
    assert.equal(t.status, 'info');
    assert.match(t.evidence, /no automatic check/);
  });

  it('has a detector for every trap in the real stack.json', () => {
    const stack = loadStack();
    for (const t of stack.traps) assert.ok(TRAP_DETECTORS[t.id], `stack.json trap "${t.id}" needs a detector in doctor.mjs`);
  });

  it('points Windows users to WSL for program builds', () => {
    const sys = fakeSystem({ platform: 'win32', arch: 'x64', home: 'C:\\Users\\player', cwd: 'C:\\Users\\player\\work', commands: { 'git --version': OUT.gitWindows } });
    const report = runDoctor({ full: true, sys, stack: testStack() });
    assert.match(byId(report, 'solana').fix.source, /wsl/);
    assert.equal(byId(report, 'platform-tools').status, 'skip');
  });

  it('on Windows, fails the guard shell check without sh and passes it with Git Bash', () => {
    const base = { platform: 'win32', arch: 'x64', home: 'C:\\Users\\player', cwd: 'C:\\Users\\player\\work', commands: { 'git --version': OUT.gitWindows } };
    assert.equal(byId(runDoctor({ sys: fakeSystem(base), stack: testStack() }), 'guards-shell').status, 'fail');
    assert.equal(byId(runDoctor({ sys: fakeSystem({ ...base, which: { sh: 'C:\\Program Files\\Git\\usr\\bin\\sh.exe' } }), stack: testStack() }), 'guards-shell').status, 'ok');
    assert.equal(byId(runDoctor({ sys: pinnedMachine(), stack: testStack() }), 'guards-shell'), undefined);
  });

  it('reports a broken stack file as one failed check instead of crashing', () => {
    const report = runDoctor({ sys: pinnedMachine(), stackFile: path.join(os.tmpdir(), 'no-such-stack.json') });
    assert.equal(report.ok, false);
    assert.equal(report.checks[0].id, 'stack');
  });
});

describe('doctor: command line', () => {
  it('prints JSON and records the node path in the home folder', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sgs-doctor-home-'));
    try {
      const r = spawnSync(process.execPath, [DOCTOR, '--json'], {
        cwd: home,
        env: { ...process.env, HOME: home, USERPROFILE: home },
        encoding: 'utf8',
        timeout: 60000,
      });
      assert.ok(r.status === 0 || r.status === 1, r.stderr);
      const report = JSON.parse(r.stdout);
      assert.equal(report.mode, 'quick');
      assert.ok(Array.isArray(report.checks));
      assert.equal(typeof report.ok, 'boolean');
      const saved = fs.readFileSync(path.join(home, '.config', 'solana-games', 'node-path'), 'utf8');
      assert.equal(saved, `${process.execPath}\n`);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it('rejects unknown options with usage help', () => {
    const r = spawnSync(process.execPath, [DOCTOR, '--fix'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Usage: node doctor\.mjs/);
  });
});

it('checkAnchor never runs anchor when solana is missing (avm would auto-install Solana)', async () => {
  const { checkAnchor } = await import('../doctor.mjs');
  let ran = false;
  const sys = {
    env: {},
    home: '/home/u',
    platform: 'darwin',
    exists: (p) => p.endsWith('/.avm/bin/anchor-1.2.2'),
    run: () => {
      ran = true;
      return { ok: true, stdout: 'anchor-cli 1.2.2' };
    },
    which: () => null,
    readFile: () => null,
  };
  const stack = { toolchain: { anchor: { pinned: '1.2.2' }, solana: { pinned: '4.2.2', knownGood: ['4.2.2'] } } };
  const check = checkAnchor(sys, stack, { found: false });
  assert.equal(ran, false);
  assert.equal(check.status, 'warn');
});

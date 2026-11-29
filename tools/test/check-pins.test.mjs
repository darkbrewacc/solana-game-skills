import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';

import { cargoReqAgrees, checkPins, lockSatisfies, parseCargoDeps, parseCargoLock, tomlValue } from '../check-pins.mjs';
import { fixtureRepo, REPO, realStack, write } from './helpers.mjs';

const T = 'skills/solana-game/templates/duel';

/** A template that agrees with the real stack.json. */
function goodTemplate(root, stack = realStack()) {
  const npm = stack.npm;
  const pick = ['@solana/kit', '@solana/kit-plugin-rpc', 'phaser', 'vite', 'typescript'];
  const dependencies = Object.fromEntries(pick.slice(0, 3).map((n) => [n, npm[n]]));
  const devDependencies = Object.fromEntries(pick.slice(3).map((n) => [n, npm[n]]));
  write(root, `${T}/package.json`, { name: 'duel', version: '0.1.0', private: true, engines: { node: `>=${stack.toolchain.node.min}` }, dependencies, devDependencies });
  const packages = { '': { name: 'duel', version: '0.1.0', dependencies, devDependencies } };
  for (const n of pick) packages[`node_modules/${n}`] = { version: npm[n] };
  write(root, `${T}/package-lock.json`, { name: 'duel', version: '0.1.0', lockfileVersion: 3, requires: true, packages });
  write(root, `${T}/Cargo.toml`, `[workspace]\nmembers = ["programs/*"]\nresolver = "2"\n\n[workspace.package]\nrust-version = "${stack.toolchain.rust.channel}"\n`);
  const crates = stack.crates;
  write(
    root,
    `${T}/programs/turn_duel/Cargo.toml`,
    `[package]\nname = "turn_duel"\nversion = "0.1.0"\nrust-version.workspace = true\n\n[features]\nidl-build = ["anchor-lang/idl-build"]\n\n[dependencies]\nanchor-lang = "${crates['anchor-lang']}" # pinned\n\n[dev-dependencies]\nlitesvm = { version = "${crates.litesvm}" }\nsolana-message = "${crates['solana-message']}"\nsolana-transaction = "${crates['solana-transaction']}"\nsolana-signer = "${crates['solana-signer']}"\nsolana-keypair = "${crates['solana-keypair']}"\n`,
  );
  write(root, `${T}/Cargo.lock`, `version = 4\n\n[[package]]\nname = "anchor-lang"\nversion = "${crates['anchor-lang']}"\n\n[[package]]\nname = "litesvm"\nversion = "${crates.litesvm}"\n\n[[package]]\nname = "solana-message"\nversion = "${crates['solana-message']}.1.0"\n`);
  write(root, `${T}/rust-toolchain.toml`, `[toolchain]\nchannel = "${stack.toolchain.rust.channel}"\nprofile = "minimal"\n`);
  write(root, `${T}/Anchor.toml`, '# keep [toolchain] empty\n[toolchain]\n\n[programs.localnet]\nturn_duel = "abc"\n');
  write(root, `${T}/prebuilt/BUILD-INFO.json`, { anchor: stack.toolchain.anchor.pinned, solana: stack.toolchain.solana.pinned, platformTools: stack.toolchain.platformTools.expected, builtAt: '2026-11-29T00:00:00Z', sourceSha256: 'ab'.repeat(32) });
}

const errorsOf = (root) => checkPins(root).templates[0].errors;

describe('check-pins: parsers', () => {
  it('reads Cargo.toml dependencies in every form', () => {
    const deps = parseCargoDeps('[dependencies]\nanchor-lang = "1.2.2"\nfoo = { version = "=2.0.0", features = ["x"] }\nbar.workspace = true\n\n[dev-dependencies.litesvm]\nversion = "0.15.0"\n\n[workspace.dependencies]\nbaz = "3"\n[target.\'cfg(unix)\'.dependencies]\nqux = "4"\n');
    assert.deepEqual(deps.map((d) => [d.section, d.name, d.version, d.workspace]), [
      ['dependencies', 'anchor-lang', '1.2.2', false],
      ['dependencies', 'foo', '=2.0.0', false],
      ['dependencies', 'bar', null, true],
      ['dev-dependencies', 'litesvm', '0.15.0', false],
      ['workspace.dependencies', 'baz', '3', false],
      ['dependencies', 'qux', '4', false],
    ]);
  });

  it('reads TOML values, Cargo.lock entries and compares requirements', () => {
    assert.equal(tomlValue('[toolchain]\nchannel = "1.89.0" # pinned\n', 'toolchain', 'channel'), '1.89.0');
    assert.equal(tomlValue('[toolchain]\n\n[features]\nsolana_version = "x"\n', 'toolchain', 'solana_version'), null);
    assert.deepEqual(parseCargoLock('[[package]]\nname = "a"\nversion = "1.0.0"\nsource = "x"\n\n[metadata]\n'), [{ name: 'a', version: '1.0.0' }]);
    assert.ok(cargoReqAgrees('1.2.2', '1.2.2'));
    assert.ok(cargoReqAgrees('=1.2.2', '1.2.2'));
    assert.ok(cargoReqAgrees('4.0', '4'));
    assert.ok(!cargoReqAgrees('1.2.1', '1.2.2'));
    assert.ok(lockSatisfies('4.3.1', '4'));
    assert.ok(!lockSatisfies('5.0.0', '4'));
    assert.ok(lockSatisfies('1.2.2', '1.2.2'));
    assert.ok(!lockSatisfies('1.2.3', '1.2.2'));
  });
});

describe('check-pins: templates', () => {
  it('passes a template that agrees with stack.json', () => {
    const root = fixtureRepo();
    goodTemplate(root);
    assert.deepEqual(errorsOf(root), []);
    const r = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-pins.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Pins agree with stack\.json/);
  });

  it('skips, with a notice, a template that is not there yet', () => {
    const root = fixtureRepo();
    write(root, `${T}/SPEC.md`, '# Spec\n');
    const result = checkPins(root);
    assert.equal(result.templates[0].checked, false);
    assert.match(result.templates[0].notes[0], /not there yet/);
    const r = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-pins.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0);
  });

  it('catches loose npm pins, avoided and compromised packages and lockfile drift', () => {
    const root = fixtureRepo();
    goodTemplate(root);
    const stack = realStack();
    write(root, `${T}/package.json`, {
      name: 'duel',
      dependencies: { '@solana/kit': `^${stack.npm['@solana/kit']}`, '@coral-xyz/anchor': '0.30.1', '@solana/web3.js': '1.95.6' },
      devDependencies: { vite: stack.npm.vite },
    });
    write(root, `${T}/package-lock.json`, { lockfileVersion: 3, packages: { '': {}, 'node_modules/vite': { version: '0.0.1' } } });
    const errors = errorsOf(root).join('\n');
    assert.match(errors, /no "version"/);
    assert.match(errors, /@solana\/kit is "\^/);
    assert.match(errors, /@coral-xyz\/anchor is on the stack\.json avoid list/);
    assert.match(errors, /@solana\/web3\.js is on the stack\.json avoid list/);
    assert.match(errors, /known-compromised/);
    assert.match(errors, /locks vite at 0\.0\.1/);
    assert.match(errors, /no entry for @solana\/kit/);
  });

  it('catches Rust, Anchor and prebuilt drift', () => {
    const root = fixtureRepo();
    goodTemplate(root);
    write(root, `${T}/rust-toolchain.toml`, '[toolchain]\nchannel = "stable"\n');
    write(root, `${T}/Anchor.toml`, '[toolchain]\nsolana_version = "2.1.0"\nanchor_version = "0.31.1"\n');
    write(root, `${T}/Cargo.lock`, '[[package]]\nname = "anchor-lang"\nversion = "0.31.1"\n');
    write(root, `${T}/prebuilt/BUILD-INFO.json`, { anchor: '0.31.1', solana: '2.1.0', platformTools: 'v1.43' });
    const errors = errorsOf(root).join('\n');
    assert.match(errors, /rust-toolchain\.toml channel is "stable"/);
    assert.match(errors, /solana_version/);
    assert.match(errors, /anchor_version is 0\.31\.1/);
    assert.match(errors, /Cargo\.lock locks anchor-lang at 0\.31\.1/);
    assert.match(errors, /BUILD-INFO\.json anchor is 0\.31\.1/);
    assert.match(errors, /BUILD-INFO\.json solana is 2\.1\.0/);
    assert.match(errors, /BUILD-INFO\.json platformTools is v1\.43/);
  });

  it('flags a wrong crate pin and warns about crates stack.json does not list', () => {
    const root = fixtureRepo();
    goodTemplate(root);
    write(root, `${T}/programs/turn_duel/Cargo.toml`, '[dependencies]\nanchor-lang = "1.0.0"\nserde_json = "1"\n');
    const report = checkPins(root).templates[0];
    assert.match(report.errors.join('\n'), /anchor-lang is "1\.0\.0"/);
    assert.match(report.warnings.join('\n'), /serde_json "1" is not in stack\.json/);
  });

  it('requires rust-toolchain.toml and Anchor.toml once a template has Rust', () => {
    const root = fixtureRepo();
    write(root, `${T}/Cargo.toml`, '[workspace]\nmembers = []\n');
    const errors = errorsOf(root).join('\n');
    assert.match(errors, /rust-toolchain\.toml is missing/);
    assert.match(errors, /Anchor\.toml is missing/);
  });
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';

import { checkClientDeps, findBadPackages, installedPackages, lockPackages } from '../check-client-deps.mjs';
import { fixtureRepo, REPO, realStack, tmpRoot, write } from './helpers.mjs';

function game(lockPackagesMap, extraFiles = {}) {
  const dir = tmpRoot('sgs-deps-');
  write(dir, 'package.json', { name: 'g', version: '0.1.0' });
  write(dir, 'package-lock.json', { name: 'g', version: '0.1.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'g', version: '0.1.0', dependencies: { tool: '1.0.0' } }, ...lockPackagesMap } });
  for (const [rel, content] of Object.entries(extraFiles)) write(dir, rel, content);
  return dir;
}

describe('check-client-deps', () => {
  it('reads v3 and v1 lockfiles', () => {
    assert.deepEqual(lockPackages({ packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/a/node_modules/@s/b': { version: '2.0.0' }, 'packages/ws': { version: '0.0.1' } } }), [
      { path: 'node_modules/a', name: 'a', version: '1.0.0' },
      { path: 'node_modules/a/node_modules/@s/b', name: '@s/b', version: '2.0.0' },
    ]);
    assert.deepEqual(lockPackages({ dependencies: { a: { version: '1.0.0', dependencies: { b: { version: '2.0.0' } } } } }).map((p) => p.path), ['node_modules/a', 'node_modules/a/node_modules/b']);
  });

  it('flags web3.js 1.x, any @anchor-lang/core, avoided and compromised packages', () => {
    const stack = realStack();
    const bad = findBadPackages(
      [
        { path: 'node_modules/@solana/web3.js', name: '@solana/web3.js', version: '1.98.4' },
        { path: 'node_modules/@anchor-lang/core', name: '@anchor-lang/core', version: '2.0.0-rc.4' },
        { path: 'node_modules/solana-bankrun', name: 'solana-bankrun', version: '0.4.0' },
        { path: 'node_modules/x/node_modules/@solana/web3.js', name: '@solana/web3.js', version: '1.95.6' },
        { path: 'node_modules/@solana/kit', name: '@solana/kit', version: '8.6.0' },
        { path: 'node_modules/web3-v3', name: '@solana/web3.js', version: '3.2.1' },
      ],
      stack,
    );
    assert.deepEqual(bad.map((b) => b.path), ['node_modules/@solana/web3.js', 'node_modules/@anchor-lang/core', 'node_modules/solana-bankrun', 'node_modules/x/node_modules/@solana/web3.js']);
    assert.ok(bad[3].reasons.some((r) => /known-compromised/.test(r)));
  });

  it('passes a clean tree and names who pulls in a bad package', () => {
    const clean = game({ 'node_modules/tool': { version: '1.0.0', dependencies: { '@solana/kit': '8.6.0' } }, 'node_modules/@solana/kit': { version: '8.6.0' } });
    assert.deepEqual(checkClientDeps(clean, realStack()).problems, []);

    const dirty = game({ 'node_modules/tool': { version: '1.0.0', dependencies: { '@solana/web3.js': '^1.98.0' } }, 'node_modules/@solana/web3.js': { version: '1.98.4' } });
    const result = checkClientDeps(dirty, realStack());
    assert.equal(result.problems.length, 1);
    assert.deepEqual(result.problems[0].requiredBy, ['tool']);
  });

  it('also checks what is installed in node_modules', () => {
    const dir = game({}, { 'node_modules/@anchor-lang/core/package.json': { name: '@anchor-lang/core', version: '1.2.2' }, 'node_modules/ok/package.json': { name: 'ok', version: '1.0.0' }, 'node_modules/ok/node_modules/@solana/web3.js/package.json': { name: '@solana/web3.js', version: '1.99.0' } });
    assert.deepEqual(installedPackages(dir).map((p) => p.path).sort(), ['node_modules/@anchor-lang/core', 'node_modules/ok', 'node_modules/ok/node_modules/@solana/web3.js']);
    const result = checkClientDeps(dir, realStack());
    assert.deepEqual(result.problems.map((p) => p.source), ['node_modules', 'node_modules']);
  });

  it('exits 1 on problems, and requires a lockfile when asked', () => {
    const root = fixtureRepo();
    const dirty = game({ 'node_modules/@anchor-lang/core': { version: '1.2.2' } });
    const r = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-client-deps.mjs'), dirty, '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /@anchor-lang\/core@1\.2\.2/);

    const noLock = tmpRoot('sgs-deps-');
    write(noLock, 'package.json', { name: 'g' });
    const strict = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-client-deps.mjs'), noLock, '--require-lock', '--root', root], { encoding: 'utf8' });
    assert.equal(strict.status, 1);
    assert.match(strict.stdout, /package-lock\.json is missing/);
    const relaxed = spawnSync(process.execPath, [path.join(REPO, 'tools', 'check-client-deps.mjs'), noLock, '--root', root], { encoding: 'utf8' });
    assert.equal(relaxed.status, 0);
  });
});

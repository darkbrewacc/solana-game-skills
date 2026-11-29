import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { avoidTargets, mdCell, specMajor, splitPackageSpec } from '../lib/common.mjs';
import { findTestFiles } from '../run-tests.mjs';
import { realStack, tmpRoot, write } from './helpers.mjs';

describe('run-tests: finding test files', () => {
  it('takes *.test.mjs files, skipping helpers, fixtures and node_modules', () => {
    const root = tmpRoot();
    for (const rel of ['test/a.test.mjs', 'test/helpers/fake.mjs', 'test/fixtures/x.test.mjs', 'b-test.js', 'node_modules/c.test.mjs', 'run-tests.mjs', 'test/test-d.mjs']) write(root, rel, '');
    assert.deepEqual(findTestFiles(root).map((f) => path.relative(root, f).split(path.sep).join('/')), ['b-test.js', 'test/a.test.mjs', 'test/test-d.mjs']);
  });

  it('takes every script in a test folder when asked, as node --test does', () => {
    const root = tmpRoot();
    for (const rel of ['explain.mjs', 'cases.json', 'helpers/h.mjs']) write(root, rel, '');
    assert.deepEqual(findTestFiles(root, { anyScript: true }).map((f) => path.basename(f)), ['explain.mjs']);
  });
});

describe('tools/lib/common', () => {
  it('reads majors and package specs', () => {
    assert.equal(specMajor('^1.69.0'), 1);
    assert.equal(specMajor('1.x'), 1);
    assert.equal(specMajor('~1.95'), 1);
    assert.equal(specMajor('>=2.0.0'), 2);
    assert.equal(specMajor('latest'), null);
    assert.equal(specMajor(null), null);
    assert.deepEqual(splitPackageSpec('@solana/web3.js@1.95.6'), { name: '@solana/web3.js', spec: '1.95.6' });
    assert.deepEqual(splitPackageSpec('@solana/kit'), { name: '@solana/kit', spec: null });
    assert.deepEqual(splitPackageSpec('gill@0.14.0'), { name: 'gill', spec: '0.14.0' });
    assert.equal(mdCell('a|b\nc'), 'a\\|b c');
  });

  it('turns every avoid entry in stack.json into install targets', () => {
    const targets = avoidTargets(realStack());
    const names = targets.map((t) => t.name);
    for (const n of ['@solana/web3.js', '@anchor-lang/core', '@coral-xyz/anchor', 'solana-bankrun', '@solana/kit-plugins', '@solana/client', '@solana/react-hooks', 'bolt-lang', 'bolt-cli', '@magicblock-labs/bolt-sdk', 'create-solana-dapp', 'gill', 'solana']) {
      assert.ok(names.includes(n), n);
    }
    assert.equal(targets.find((t) => t.name === '@solana/web3.js').major, 1);
    assert.deepEqual(targets.find((t) => t.name === 'solana').installers, ['brew']);
    assert.deepEqual(targets.find((t) => t.name === '@magicblock-labs/ephemeral-rollups-sdk').installers, ['npm']);
    assert.ok(!names.includes('npm'));
  });
});

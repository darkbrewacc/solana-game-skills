#!/usr/bin/env node
// run-tests.mjs: runs every test suite in the repo and skips, with a notice, the ones that are not
// there yet. `npm test` calls it.
//
//   skills/solana-game/scripts   doctor, new-game and lib (node --test)
//   tools                        the maintainer tools (node --test)
//   skills/fix-it/test           the error explainer (node --test), when present
//   skills/solana-game/guards    node skills/solana-game/guards/test/run.mjs, when present

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT, toPosix } from './lib/common.mjs';

const TEST_NAME = /(^|[.\-_])test\.(mjs|cjs|js)$|^test[-_].*\.(mjs|cjs|js)$|^test\.(mjs|cjs|js)$/;
const SKIP_DIRS = new Set(['node_modules', 'fixtures', 'helpers', 'target', 'dist']);

/**
 * Test files under `dir`. In "test" folders every script counts (as node --test does);
 * elsewhere only files named like *.test.mjs.
 */
export function findTestFiles(dir, { anyScript = false } = {}) {
  const out = [];
  const visit = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && (TEST_NAME.test(entry.name) || (anyScript && /\.(mjs|cjs|js)$/.test(entry.name)))) out.push(full);
    }
  };
  visit(dir);
  return out.sort();
}

export function suites(root = REPO_ROOT) {
  return [
    { name: 'package scripts (doctor, new-game, lib)', kind: 'node-test', dir: path.join(root, 'skills', 'solana-game', 'scripts'), required: true },
    { name: 'maintainer tools', kind: 'node-test', dir: path.join(root, 'tools'), required: true },
    { name: 'fix-it', kind: 'node-test', dir: path.join(root, 'skills', 'fix-it', 'test'), anyScript: true, required: false },
    { name: 'guards', kind: 'script', file: path.join(root, 'skills', 'solana-game', 'guards', 'test', 'run.mjs'), required: false },
    { name: 'game-architect checkers', kind: 'node-test', dir: path.join(root, 'skills', 'game-architect', 'scripts'), required: false },
    { name: 'ship link checker', kind: 'node-test', dir: path.join(root, 'skills', 'ship', 'scripts'), required: false },
    { name: 'playtest probes', kind: 'node-test', dir: path.join(root, 'skills', 'playtest', 'probes'), required: false },
    { name: 'eval lint', kind: 'node-test', dir: path.join(root, 'evals'), required: false },
  ];
}

export function main(root = REPO_ROOT) {
  const results = [];
  for (const suite of suites(root)) {
    let args;
    if (suite.kind === 'script') {
      if (!fs.existsSync(suite.file)) {
        results.push({ suite, status: 'not there yet' });
        continue;
      }
      args = [suite.file];
    } else {
      const files = fs.existsSync(suite.dir) ? findTestFiles(suite.dir, { anyScript: suite.anyScript }) : [];
      if (!files.length) {
        results.push({ suite, status: suite.required ? 'no tests found' : 'not there yet' });
        continue;
      }
      args = ['--test', ...files];
    }
    process.stdout.write(`\n=== ${suite.name}: node ${args.map((a) => (a.startsWith('--') ? a : toPosix(path.relative(root, a)))).join(' ')}\n`);
    const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
    results.push({ suite, status: r.status === 0 ? 'passed' : `failed (exit ${r.status === null ? r.signal : r.status})` });
  }
  process.stdout.write('\nTest summary:\n');
  for (const { suite, status } of results) process.stdout.write(`  ${suite.name}: ${status}\n`);
  const failed = results.filter((r) => r.status.startsWith('failed') || r.status === 'no tests found');
  return failed.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exitCode = main();

// Tests for check-store-rules.mjs. Run with: node --test 'skills/game-architect/scripts/test/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_FILE, RECHECK_DAYS, addDays, evaluate, parseStoreRules } from '../check-store-rules.mjs';

const SCRIPT = fileURLToPath(new URL('../check-store-rules.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('addDays counts calendar days in UTC, leap years included', () => {
  assert.equal(addDays('2026-11-29', 90), '2027-02-27');
  assert.equal(addDays('2027-12-01', 90), '2028-02-29');
});

test('the shipped store-rules.md parses cleanly and covers every target the skill names', () => {
  const { entries, problems } = parseStoreRules(readFileSync(DEFAULT_FILE, 'utf8'));
  assert.deepEqual(problems, []);
  assert.deepEqual(
    entries.map((e) => e.id),
    ['steam', 'apple', 'google-play', 'dapp-store', 'web'],
  );
  for (const e of entries) {
    assert.equal(e.recheck, addDays(e.checked, RECHECK_DAYS), `${e.id}: re-check date must be ${RECHECK_DAYS} days after checked`);
    assert.ok(e.source, `${e.id}: needs a source`);
  }
  const statuses = Object.fromEntries(entries.map((e) => [e.id, e.status]));
  assert.equal(statuses.steam, 'verified');
  assert.equal(statuses.apple, 'verified');
  assert.equal(statuses['google-play'], 'verified');
  assert.equal(statuses['dapp-store'], 'read', 'the dApp Store entry was not part of the fact-check round');
  assert.equal(statuses.web, 'guidance');
});

test('entries are current through their re-check day and stale the day after', () => {
  const { entries } = parseStoreRules(readFileSync(DEFAULT_FILE, 'utf8'));
  const steam = entries.find((e) => e.id === 'steam');
  assert.equal(evaluate([steam], steam.recheck)[0].stale, false);
  assert.equal(evaluate([steam], addDays(steam.recheck, 1))[0].stale, true);
});

test('command line: current, stale, one platform, unknown platform, bad date', () => {
  const current = run('--today', '2026-11-29');
  assert.equal(current.status, 0, current.stdout + current.stderr);
  assert.match(current.stdout, /All 5 entries are current\./);

  const stale = run('--today', '2027-03-01');
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /Re-check needed: "Steam"/);

  const one = run('--platform', 'steam', '--today', '2026-12-01');
  assert.equal(one.status, 0);
  assert.match(one.stdout, /steam/);
  assert.doesNotMatch(one.stdout, /apple/);

  assert.equal(run('--platform', 'nope').status, 2);
  assert.equal(run('--today', '2026-13-01').status, 2);
  assert.equal(run('--wat').status, 2);
});

test('command line: --json lists entries with their stale flag', () => {
  const r = run('--today', '2027-03-01', '--json');
  assert.equal(r.status, 1);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.recheckDays, RECHECK_DAYS);
  assert.ok(parsed.entries.every((e) => e.stale === true));
});

test('a malformed file is reported as a format problem with exit code 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-rules-'));
  try {
    const file = join(dir, 'rules.md');
    writeFileSync(
      file,
      [
        '# Store rules',
        '',
        '## Example store',
        '',
        'Id: `example` · Checked: 2026-11-29 · Re-check by: 2027-03-30 · Status: maybe',
        'Source: https://example.com/policy',
        '',
      ].join('\n'),
    );
    const r = run('--file', file, '--today', '2026-11-29');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /should be 90 days after "Checked", which is 2027-02-27/);
    assert.match(r.stderr, /"Status:" must start with one of/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

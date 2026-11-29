// Tests for check-authority.mjs. Run with: node --test 'skills/game-architect/scripts/test/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkAuthorityText, findGameRoot, parseTables, splitRow } from '../check-authority.mjs';

const SCRIPT = fileURLToPath(new URL('../check-authority.mjs', import.meta.url));
const DOC = fileURLToPath(new URL('../../references/authority-map.md', import.meta.url));

const POWERS = [
  '| Power | Held by | Notes |',
  '|---|---|---|',
  '| Upgrade authority | Local chain: you | Can replace the rulebook. |',
  '| Pause switch | The config authority | |',
  '| Server admin | Nobody: there is no server. | |',
  '| Rollup operator | Nobody: there is no rollup. | |',
].join('\n');

const THINGS_HEADER = [
  '| Thing | Lives in | Decided by | Held by | Can override | If the operator disappears | Enforced by |',
  '|---|---|---|---|---|---|---|',
].join('\n');

const CHAIN_ROW =
  '| Moves | chain: `Match` account | the program | the program | upgrade authority | matches can still finish | security test: playing out of turn |';
const DEVICE_ROW =
  "| Animations | device: the browser | the client | the player's device | the player | keeps working | nothing (cosmetic only) |";

function makeMap({ arch = 'A', powers = POWERS, rows = [CHAIN_ROW, DEVICE_ROW], reviewed = 'Reviewed: 2026-11-29' } = {}) {
  return [
    '# Authority map: Test',
    '',
    'Game: Test',
    `Architecture: ${arch}`,
    reviewed,
    '',
    '## Who can change the rules',
    '',
    powers,
    '',
    '## What lives where',
    '',
    THINGS_HEADER,
    ...rows,
    '',
  ].join('\n');
}

const text = (list) => list.map((e) => `${e.where}: ${e.message}`).join('\n');

function exampleBlocks() {
  const doc = readFileSync(DOC, 'utf8');
  return [...doc.matchAll(/```markdown\n(# Authority map[\s\S]*?)\n```/g)].map((m) => m[1]);
}

test('a complete map passes with no problems and no warnings', () => {
  const r = checkAuthorityText(makeMap());
  assert.equal(r.ok, true, text(r.errors));
  assert.deepEqual(r.warnings, []);
  assert.equal(r.architecture, 'A');
  assert.equal(r.things, 2);
  assert.equal(r.powers, 4);
});

test('both worked examples in authority-map.md pass with no problems and no warnings', () => {
  const blocks = exampleBlocks();
  assert.equal(blocks.length, 2, 'expected the turn-duel and creature-collector examples');
  for (const block of blocks) {
    const r = checkAuthorityText(block);
    assert.equal(r.ok, true, text(r.errors));
    assert.deepEqual(r.warnings, [], text(r.warnings));
  }
  assert.equal(checkAuthorityText(blocks[0]).architecture, 'A');
  assert.equal(checkAuthorityText(blocks[1]).architecture, 'C');
});

test('a missing or wrong Architecture line is a problem', () => {
  const r = checkAuthorityText(makeMap({ arch: 'Arcade' }));
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /Architecture:/);
});

test('every required power needs a row', () => {
  const powers = POWERS.split('\n').filter((l) => !l.includes('Pause switch')).join('\n');
  const r = checkAuthorityText(makeMap({ powers }));
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /no "pause switch" row/);
});

test('"Lives in" must start with a known place, and the message suggests one', () => {
  const r = checkAuthorityText(
    makeMap({ rows: ["| Animations | client: the browser | the client | the device | the player | fine | nothing (cosmetic only) |"] }),
  );
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /did you mean "device"/);
});

test('empty cells are problems, except in fenced rows', () => {
  const bad = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | - | the program | upgrade authority | fine | security test: x |'] }),
  );
  assert.equal(bad.ok, false);
  assert.match(text(bad.errors), /"Decided by" is empty/);

  const fenced = checkAuthorityText(
    makeMap({ rows: [CHAIN_ROW, '| SOL prizes | fenced: waits for the economy module | - | - | - | - | - |'] }),
  );
  assert.equal(fenced.ok, true, text(fenced.errors));
});

test('chain, rollup and server rows must name the test that enforces them', () => {
  const r = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | the program | the program | upgrade authority | fine | none yet |'] }),
  );
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /"Enforced by" says "none yet"/);
});

test('"Can override" may only name powers from the powers table, nobody, or the player', () => {
  const r = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | the program | the program | admin key | fine | security test: x |'] }),
  );
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /names "admin key", which is not in the powers table/);

  const ok = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | the program | the program | Upgrade authority (new matches only), pause switch | fine | security test: x |'] }),
  );
  assert.equal(ok.ok, true, text(ok.errors));
});

test('a thing on a server needs a named server admin', () => {
  const r = checkAuthorityText(
    makeMap({
      arch: 'C',
      rows: ['| Battle result | server: referee | the referee re-runs the fight | the server | server admin | no new results | test: tampered log rejected |'],
    }),
  );
  assert.equal(r.ok, false);
  assert.match(text(r.errors), /server admin is "Nobody"/);
});

test('an unescaped pipe makes too many cells; an escaped one is fine', () => {
  const bad = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | a | b | upgrade authority | c | test x | extra |'] }),
  );
  assert.equal(bad.ok, false);
  assert.match(text(bad.errors), /has 8 cells but the header has 7/);

  const ok = checkAuthorityText(
    makeMap({ rows: ['| Moves \\| turns | chain: `Match` | a | b | upgrade authority | c | test x |'] }),
  );
  assert.equal(ok.ok, true, text(ok.errors));
});

test('warns when something valuable lives only on the device', () => {
  const r = checkAuthorityText(
    makeMap({ rows: [CHAIN_ROW, "| Gold coins | device: localStorage | the client | the player's device | the player | lost | nothing |"] }),
  );
  assert.equal(r.ok, true, text(r.errors));
  assert.match(text(r.warnings), /lives only on the device/);
});

test('warns when something hidden sits on chain without a commitment', () => {
  const hidden = checkAuthorityText(
    makeMap({ rows: ['| Card hand | chain: `Hand` account | the program | the program | upgrade authority | readable | security test: x |'] }),
  );
  assert.match(text(hidden.warnings), /all on-chain state is public/);

  const committed = checkAuthorityText(
    makeMap({ rows: ['| Card hand | chain: a hash commitment, revealed at the end | the program | the program | upgrade authority | readable | security test: x |'] }),
  );
  assert.doesNotMatch(text(committed.warnings), /all on-chain state is public/);
});

test('warns when a chain row claims nobody can override it but an upgrade authority exists', () => {
  const r = checkAuthorityText(
    makeMap({ rows: ['| Moves | chain: `Match` | the program | the program | nobody | fine | security test: x |'] }),
  );
  assert.equal(r.ok, true, text(r.errors));
  assert.match(text(r.warnings), /upgrade authority, which can replace the rules/);

  const immutable = POWERS.replace('| Upgrade authority | Local chain: you |', '| Upgrade authority | Immutable: nobody can upgrade it |');
  const r2 = checkAuthorityText(
    makeMap({ powers: immutable, rows: ['| Moves | chain: `Match` | the program | the program | nobody | fine | security test: x |'] }),
  );
  assert.doesNotMatch(text(r2.warnings), /upgrade authority/);
});

test('warns when architecture A has things on a server', () => {
  const powers = POWERS.replace('| Server admin | Nobody: there is no server. |', '| Server admin | The owner |');
  const r = checkAuthorityText(
    makeMap({
      powers,
      rows: [CHAIN_ROW, '| Leaderboard | server: database | the server | the server | server admin | lost | test: x |'],
    }),
  );
  assert.equal(r.ok, true, text(r.errors));
  assert.match(text(r.warnings), /Is the game really A\?/);
});

test('warns when the Reviewed date is missing', () => {
  const r = checkAuthorityText(makeMap({ reviewed: '' }));
  assert.equal(r.ok, true, text(r.errors));
  assert.match(text(r.warnings), /Reviewed: YYYY-MM-DD/);
});

test('splitRow and parseTables follow GitHub table rules', () => {
  assert.deepEqual(splitRow('| a | b \\| c | `d` |'), ['a', 'b | c', '`d`']);
  const tables = parseTables('text\n\n| A | B |\n|:--|--:|\n| 1 | 2 |\n\n```\n| X | Y |\n|---|---|\n```\n');
  assert.equal(tables.length, 1, 'tables inside code fences are skipped');
  assert.deepEqual(tables[0].header, ['a', 'b']);
  assert.equal(tables[0].rows.length, 1);
});

test('command line: exit codes, --json and finding the game root', () => {
  const dir = mkdtempSync(join(tmpdir(), 'authority-check-'));
  try {
    const good = join(dir, 'good.md');
    const bad = join(dir, 'bad.md');
    writeFileSync(good, makeMap());
    writeFileSync(bad, makeMap({ arch: '' }));

    const ok = spawnSync(process.execPath, [SCRIPT, good], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Result: all good\./);

    const fail = spawnSync(process.execPath, [SCRIPT, bad], { encoding: 'utf8' });
    assert.equal(fail.status, 1);
    assert.match(fail.stdout, /^Problem: /m);

    const json = spawnSync(process.execPath, [SCRIPT, bad, '--json'], { encoding: 'utf8' });
    assert.equal(json.status, 1);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(Array.isArray(parsed.errors) && parsed.errors.length > 0);

    const missing = spawnSync(process.execPath, [SCRIPT, join(dir, 'nope.md')], { encoding: 'utf8' });
    assert.equal(missing.status, 2);

    const badFlag = spawnSync(process.execPath, [SCRIPT, '--nope'], { encoding: 'utf8' });
    assert.equal(badFlag.status, 2);

    // With no path, the script walks up to the folder holding .solana-game/.
    const game = join(dir, 'my-game');
    mkdirSync(join(game, '.solana-game'), { recursive: true });
    mkdirSync(join(game, 'src', 'deep'), { recursive: true });
    writeFileSync(join(game, 'AUTHORITY.md'), makeMap());
    assert.equal(findGameRoot(join(game, 'src', 'deep')), game);
    const walk = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: join(game, 'src', 'deep') });
    assert.equal(walk.status, 0, walk.stdout + walk.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

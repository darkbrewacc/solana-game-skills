import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { renderVersions } from '../gen-versions.mjs';
import { fixtureRepo, REPO, realStack, write } from './helpers.mjs';

const TOOL = path.join(REPO, 'tools', 'gen-versions.mjs');
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });

describe('gen-versions', () => {
  it('renders every section the stack file has, with sources and dates', () => {
    const stack = realStack();
    const md = renderVersions(stack);
    for (const heading of ['## Toolchain', '## Rust crates', '## npm packages', '## Transactions', '## Vendor skills', '## Profiles', '## Avoid', '## Known compromised versions', '## Toolchain traps', '## Facts that change']) {
      assert.ok(md.includes(heading), heading);
    }
    assert.ok(md.includes(`Stack **${stack.id}**`));
    assert.ok(md.includes(stack.toolchain.anchor.pinned));
    for (const name of Object.keys(stack.npm)) assert.ok(md.includes(`\`${name}\``), name);
    for (const trap of stack.traps) assert.ok(md.includes(`\`${trap.id}\``), trap.id);
    for (const fact of stack.timeFacts) assert.ok(md.includes(fact.source) && md.includes(fact.checked), fact.fact);
    assert.equal(renderVersions(stack), md, 'output is deterministic');
  });

  it('escapes table pipes and keeps unknown fields visible', () => {
    const stack = realStack();
    stack.avoid = [{ name: 'a|b', why: 'pipes | inside' }];
    stack.brandNewField = { hello: 'world' };
    const md = renderVersions(stack);
    assert.ok(md.includes('| a\\|b | pipes \\| inside |'));
    assert.ok(md.includes('## Other fields'));
    assert.ok(md.includes('"hello": "world"'));
  });

  it('writes docs/versions.md, then --check passes until stack.json changes', () => {
    const root = fixtureRepo();
    assert.equal(run('--check', '--root', root).status, 1, 'missing file fails the check');
    assert.equal(run('--root', root).status, 0);
    const check = run('--check', '--root', root);
    assert.equal(check.status, 0, check.stderr);
    const stack = realStack();
    stack.toolchain.anchor.pinned = '9.9.9';
    write(root, 'skills/solana-game/stack.json', stack);
    const stale = run('--check', '--root', root);
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /out of date/);
  });

  it('matches the committed docs/versions.md', () => {
    const committed = path.join(REPO, 'docs', 'versions.md');
    assert.ok(fs.existsSync(committed), 'docs/versions.md exists');
    assert.equal(fs.readFileSync(committed, 'utf8'), renderVersions(realStack()), 'run npm run gen:versions');
  });
});

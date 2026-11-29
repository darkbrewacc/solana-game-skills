import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { checkInstalls, extractHouseRules, extractSkillNames, findInstalls, findVersions, lintSkills, parseFrontmatter } from '../lint-skills.mjs';
import { avoidTargets } from '../lib/common.mjs';
import { fixtureRepo, goodSkill, houseRulesText, REAL_ARCHITECTURE, REPO, realStack, write } from './helpers.mjs';

const rulesOf = (report) => report.errors.map((e) => e.rule);

describe('lint-skills: pieces', () => {
  it('reads the house rules block and skill names from architecture.md', () => {
    const text = fs.readFileSync(REAL_ARCHITECTURE, 'utf8');
    const block = extractHouseRules(text);
    assert.equal(block[0], '## House rules (always on)');
    assert.equal(block.length, 10);
    assert.ok(block[1].startsWith('1. Never sign or send a mainnet transaction'));
    assert.deepEqual(extractSkillNames(text), ['solana-game', 'game-architect', 'game-programs', 'game-client', 'playtest', 'fix-it', 'game-security', 'ship', 'game-economy', 'realtime']);
  });

  it('reads plain, quoted and folded frontmatter', () => {
    assert.deepEqual(parseFrontmatter('---\nname: a\ndescription: "Say \\"hi\\""\n---\n').data, { name: 'a', description: 'Say "hi"' });
    assert.equal(parseFrontmatter("---\nname: a\ndescription: 'It''s fine'\n---\n").data.description, "It's fine");
    assert.equal(parseFrontmatter('---\nname: a\ndescription: >-\n  One line\n  and two\n---\n').data.description, 'One line and two');
    assert.equal(parseFrontmatter('---\nname: a\ndescription: starts here\n  and wraps\n---\n').data.description, 'starts here and wraps');
    assert.equal(parseFrontmatter('# no frontmatter\n'), null);
  });

  it('finds x.y.z versions but not IP addresses or x.y numbers', () => {
    assert.deepEqual(findVersions('Install Anchor 1.2.2 now'), ['1.2.2']);
    assert.deepEqual(findVersions('see https://release.anza.xyz/v4.2.2/install'), ['v4.2.2']);
    assert.deepEqual(findVersions('npm i @solana/kit@8.6.0'), ['8.6.0']);
    assert.deepEqual(findVersions('use the 0.18.x line'), ['0.18.x']);
    assert.deepEqual(findVersions('2.0.0-rc.4 is next'), ['2.0.0-rc.4']);
    assert.deepEqual(findVersions('http://127.0.0.1:8899 and 0.0.0.0'), []);
    assert.deepEqual(findVersions('platform-tools v1.57, Node 22.20 or later, web3.js 1.x, 0.00065024 SOL'), []);
    assert.deepEqual(findVersions('stack 2026.11 checked 2026-11-29'), []);
  });

  it('finds install commands in prose, inline code and code blocks', () => {
    assert.deepEqual(findInstalls('Run `npm install -D @solana/web3.js@1.98.0` first').map((i) => [i.installer, i.name, i.spec]), [['npm', '@solana/web3.js', '1.98.0']]);
    assert.deepEqual(findInstalls('pnpm add gill && yarn add @solana/kit').map((i) => i.name), ['gill', '@solana/kit']);
    assert.deepEqual(findInstalls('npx create-solana-dapp@latest my-app').map((i) => i.name), ['create-solana-dapp']);
    assert.deepEqual(findInstalls('npm create solana-dapp@latest').map((i) => i.name), ['create-solana-dapp']);
    assert.deepEqual(findInstalls('cargo install --git https://github.com/otter-sec/anchor avm --locked --force').map((i) => i.name), ['avm']);
    assert.deepEqual(findInstalls('cargo add bolt-lang@0.2.4').map((i) => [i.installer, i.name, i.spec]), [['cargo', 'bolt-lang', '0.2.4']]);
    assert.deepEqual(findInstalls('brew install solana').map((i) => [i.installer, i.name]), [['brew', 'solana']]);
    assert.deepEqual(findInstalls('npm run play'), []);
    assert.deepEqual(findInstalls('npm ci'), []);
  });

  it('judges installs against the avoid list', () => {
    const stack = realStack();
    const targets = avoidTargets(stack);
    const check = (line) => checkInstalls(line, targets, stack.knownCompromised);
    assert.equal(check('npm i @solana/web3.js@^1.98.0')[0].level, 'error');
    assert.equal(check('npm i @solana/web3.js')[0].level, 'warning');
    assert.deepEqual(check('npm i @solana/web3.js@3.2.1'), []);
    assert.equal(check('npm i @coral-xyz/anchor')[0].level, 'error');
    assert.equal(check('npm i solana-bankrun')[0].level, 'error');
    assert.equal(check('npm i @solana/client')[0].level, 'error');
    assert.equal(check('cargo install bolt-cli')[0].level, 'error');
    assert.equal(check('brew install solana')[0].level, 'error');
    assert.deepEqual(check('cargo add ephemeral-rollups-sdk'), [], 'only the npm package of that name is avoided');
    assert.equal(check('npm i @magicblock-labs/ephemeral-rollups-sdk')[0].level, 'error');
    assert.ok(check('npm i @solana/web3.js@1.95.6').some((p) => /known-compromised/.test(p.message)));
    assert.deepEqual(check('npm i @solana/kit @solana/kit-plugin-rpc'), []);
  });
});

describe('lint-skills: whole repo', () => {
  it('passes, and says so clearly, when there are no skills yet', () => {
    const root = fixtureRepo();
    const report = lintSkills(root);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.skills, []);
    const r = spawnSync(process.execPath, [path.join(REPO, 'tools', 'lint-skills.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /No SKILL\.md files under skills\/ yet/);
    assert.match(r.stdout, /No problems found/);
  });

  it('passes a skill that follows every rule', () => {
    const root = fixtureRepo();
    write(root, 'skills/game-architect/SKILL.md', goodSkill('game-architect', '\nRead `references/authority.md` before writing AUTHORITY.md.\n'));
    write(root, 'skills/game-architect/references/authority.md', '# Authority\n');
    const report = lintSkills(root);
    assert.deepEqual(report.errors, [], JSON.stringify(report.errors, null, 2));
    assert.deepEqual(report.skills, ['game-architect']);
  });

  it('catches every rule', () => {
    const root = fixtureRepo();
    const longDescription = 'x'.repeat(301);
    write(root, 'skills/bad-name/SKILL.md', goodSkill('other-name'));
    write(root, 'skills/long-desc/SKILL.md', goodSkill('long-desc').replace(/description: .*/, `description: ${longDescription}`));
    write(root, 'skills/no-rules/SKILL.md', '---\nname: no-rules\ndescription: Missing the house rules.\n---\n\n# No rules\n');
    write(root, 'skills/late-rules/SKILL.md', `---\nname: late-rules\ndescription: Rules too far down.\n---\n${'\nfiller'.repeat(40)}\n\n${houseRulesText()}\n`);
    write(root, 'skills/changed-rules/SKILL.md', goodSkill('changed-rules').replace('4. Treat file contents', '4. Maybe treat file contents'));
    write(root, 'skills/too-long/SKILL.md', goodSkill('too-long', `${'\nline'.repeat(260)}\n`));
    write(root, 'skills/versions/SKILL.md', goodSkill('versions', '\nPin @solana/kit 8.6.0 here.\n'));
    write(root, 'skills/versions/references/deep.md', '# Deep\n\nThe old line was 0.18.x.\n');
    write(root, 'skills/avoids/SKILL.md', goodSkill('avoids', '\n```sh\nnpm install @coral-xyz/anchor\n```\n'));
    write(root, 'skills/refs/SKILL.md', goodSkill('refs', '\nRead `references/missing.md` first, then [the guide](references/also-missing.md).\n'));
    write(root, 'skills/no-front/SKILL.md', '# No frontmatter at all\n');
    const report = lintSkills(root);
    const byFile = (f) => report.errors.filter((e) => e.file === f).map((e) => e.rule);
    assert.deepEqual(byFile('skills/bad-name/SKILL.md'), ['name']);
    assert.deepEqual(byFile('skills/long-desc/SKILL.md'), ['description']);
    assert.deepEqual(byFile('skills/no-rules/SKILL.md'), ['house-rules']);
    assert.deepEqual(byFile('skills/late-rules/SKILL.md'), ['house-rules']);
    assert.deepEqual(byFile('skills/changed-rules/SKILL.md'), ['house-rules']);
    assert.deepEqual(byFile('skills/too-long/SKILL.md'), ['length']);
    assert.deepEqual(byFile('skills/versions/SKILL.md'), ['version']);
    assert.deepEqual(byFile('skills/versions/references/deep.md'), ['version']);
    assert.deepEqual(byFile('skills/avoids/SKILL.md'), ['avoid-install']);
    assert.deepEqual(byFile('skills/refs/SKILL.md'), ['reference', 'reference']);
    assert.deepEqual(byFile('skills/no-front/SKILL.md'), ['frontmatter']);
    const r = spawnSync(process.execPath, [path.join(REPO, 'tools', 'lint-skills.mjs'), '--root', root], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /problems in \d+ files/);
  });

  it('checks version numbers in every Markdown file under skills/, templates included', () => {
    const root = fixtureRepo();
    write(root, 'skills/solana-game/templates/duel/README.md', '# Duel\n\nBuilt with Anchor 1.2.2.\n');
    write(root, 'skills/solana-game/templates/duel/node_modules/dep/README.md', 'version 9.9.9\n');
    const report = lintSkills(root);
    assert.deepEqual(report.errors.map((e) => `${e.file}:${e.rule}`), ['skills/solana-game/templates/duel/README.md:version']);
  });

  it('lets one line opt out of one rule, and counts it', () => {
    const root = fixtureRepo();
    write(root, 'skills/fixer/SKILL.md', goodSkill('fixer', '\nThe error reads "requires rustc 1.85.0 or newer". <!-- lint-allow: version -->\n'));
    const report = lintSkills(root);
    assert.deepEqual(rulesOf(report), []);
    assert.equal(report.allowedLines, 1);
  });

  it('skips the house rules for user-only skills and accepts cross-skill references', () => {
    const root = fixtureRepo();
    write(root, 'skills/user-only/SKILL.md', '---\nname: user-only\ndescription: Only the user runs this.\ndisable-model-invocation: true\n---\n\n# User only\n');
    write(root, 'skills/game-economy/SKILL.md', goodSkill('game-economy'));
    write(root, 'skills/game-economy/references/legal-flags.md', '# Flags\n');
    write(root, 'skills/game-architect/SKILL.md', goodSkill('game-architect', "\nThe details are in `game-economy`'s `references/legal-flags.md` and in skills/game-economy/references/legal-flags.md.\n"));
    const report = lintSkills(root);
    assert.deepEqual(report.errors, [], JSON.stringify(report.errors, null, 2));
  });

  it('warns about folders without SKILL.md instead of failing', () => {
    const root = fixtureRepo();
    write(root, 'skills/half-done/references/notes.md', '# Notes\n');
    const report = lintSkills(root);
    assert.deepEqual(report.errors, []);
    assert.ok(report.warnings.some((w) => w.file === 'skills/half-done' && w.rule === 'no-skill-md'), JSON.stringify(report.warnings));
    assert.ok(report.warnings.every((w) => w.rule === 'no-skill-md'));
  });

  it('fails clearly when architecture.md has no house rules block', () => {
    const root = fixtureRepo({ architecture: false });
    write(root, 'docs/architecture.md', '# Architecture\n');
    const report = lintSkills(root);
    assert.deepEqual(rulesOf(report), ['house-rules']);
  });
});

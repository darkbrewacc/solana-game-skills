import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ACCEPTED, evaluate } from '../validate-plugin.mjs';

describe('validate-plugin', () => {
  it('accepts only the listed warnings and reports everything else', () => {
    const report = {
      success: false,
      manifest: { file: '/repo/.claude-plugin/plugin.json', type: 'plugin', errors: [], warnings: [] },
      contents: [
        { file: '/repo/CLAUDE.md', errors: [], warnings: [{ path: 'root', message: `${ACCEPTED[0].match}. To ship context, use a skill.` }] },
        { file: '/repo/skills/x/SKILL.md', errors: [{ path: 'name', message: 'bad name' }], warnings: [{ path: 'frontmatter', message: 'No frontmatter block found.' }] },
      ],
    };
    const { problems, accepted } = evaluate(report, '/repo');
    assert.equal(accepted.length, 1);
    assert.equal(accepted[0].file, 'CLAUDE.md');
    assert.deepEqual(problems.map((p) => [p.level, p.file, p.path]), [
      ['error', 'skills/x/SKILL.md', 'name'],
      ['warning', 'skills/x/SKILL.md', 'frontmatter'],
    ]);
  });

  it('passes a clean report', () => {
    const { problems } = evaluate({ manifest: { file: '/repo/.claude-plugin/plugin.json', errors: [], warnings: [] }, contents: [] }, '/repo');
    assert.deepEqual(problems, []);
  });
});

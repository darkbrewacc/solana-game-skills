// Fixture helpers for the tool tests: a throwaway repo root with just the files a tool reads.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REAL_STACK_FILE = path.join(REPO, 'skills', 'solana-game', 'stack.json');
export const REAL_ARCHITECTURE = path.join(REPO, 'docs', 'architecture.md');

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

export function tmpRoot(prefix = 'sgs-tools-') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  roots.push(dir);
  return dir;
}

export function write(root, rel, text) {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`);
  return file;
}

export function realStack() {
  return JSON.parse(fs.readFileSync(REAL_STACK_FILE, 'utf8'));
}

/** A fixture repo with the real stack.json and architecture.md. */
export function fixtureRepo({ stack = realStack(), architecture = true } = {}) {
  const root = tmpRoot();
  write(root, 'skills/solana-game/stack.json', stack);
  if (architecture) {
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.copyFileSync(REAL_ARCHITECTURE, path.join(root, 'docs', 'architecture.md'));
  }
  return root;
}

/** The house rules block lines from the real architecture.md. */
export function houseRulesText() {
  const text = fs.readFileSync(REAL_ARCHITECTURE, 'utf8');
  const start = text.indexOf('```markdown', text.indexOf('## 8. House rules block'));
  const body = text.slice(start + '```markdown'.length + 1);
  return body.slice(0, body.indexOf('```')).replace(/\n$/, '');
}

/** A SKILL.md that passes every rule. */
export function goodSkill(name, extra = '') {
  return `---
name: ${name}
description: A test skill that helps with one small thing. Use it when a test needs a skill.
---

# ${name}

A short paragraph about what this skill is for.

${houseRulesText()}

## When to use / when not to

Use it in tests.
${extra}`;
}

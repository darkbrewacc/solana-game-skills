// The kernel rule (SPEC.md section 5): src/kernel/ is the only folder that imports @solana/*,
// litesvm or src/generated/. Everything else talks to the chain through the kernel. The
// browser-facing kernel also stays free of Node-only modules (litesvm.ts, bot-runner.ts and
// keyfile.ts are the Node-only exceptions, and only scripts and tests import them).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2] ?? '');
}

const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

describe('kernel boundary', () => {
  it('only src/kernel/ imports @solana/*, litesvm or src/generated/', () => {
    const offenders: string[] = [];
    const files = [...sourceFiles(path.join(ROOT, 'src')), ...sourceFiles(path.join(ROOT, 'scripts'))];
    for (const file of files) {
      const where = rel(file);
      if (where.startsWith('src/kernel/') || where.startsWith('src/generated/')) continue;
      for (const spec of importsOf(file)) {
        if (spec.startsWith('@solana/') || spec === 'litesvm' || /(^|\/)generated(\/|$)/.test(spec)) offenders.push(`${where} imports ${spec}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps Node-only modules out of the browser kernel', () => {
    const nodeOnly = new Set(['src/kernel/litesvm.ts', 'src/kernel/bot-runner.ts', 'src/kernel/keyfile.ts']);
    const offenders: string[] = [];
    for (const file of sourceFiles(path.join(ROOT, 'src', 'kernel'))) {
      const where = rel(file);
      if (nodeOnly.has(where) || where.endsWith('.test.ts')) continue;
      for (const spec of importsOf(file)) {
        if (spec.startsWith('node:') || spec === 'litesvm' || spec === '@solana/kit-plugin-litesvm' || /\/(litesvm|bot-runner|keyfile)$/.test(spec)) {
          offenders.push(`${where} imports ${spec}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

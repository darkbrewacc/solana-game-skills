// scripts/check-imports.mjs: the kernel import rule holds on this template, and a file that
// breaks it is named with its line and a plain reason.
//
// The fixture sources below are assembled from pieces, so this file does not itself look like it
// imports a Solana library (both this check and src/kernel/boundary.test.ts read raw text).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { checkImports, importsOf } from './check-imports.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOLANA = ['@solana', 'kit'].join('/');
const IMPORT = 'im' + 'port';

/** `import { what } from 'spec';` */
const staticImport = (what: string, spec: string) => `${IMPORT} { ${what} } fr${'om'} '${spec}';\n`;
/** `await import('spec')` */
const dynamicImport = (spec: string) => `const m = await ${IMPORT}('${spec}');\n`;

function fixture(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-duel-imports-'));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

describe('kernel import rule', () => {
  it('passes on this template', () => {
    const result = checkImports(ROOT);
    expect(result.problems).toEqual([]);
    expect(result.filesChecked).toBeGreaterThan(50);
  });

  it('finds static, type-only, side-effect and dynamic imports', () => {
    const source = [
      staticImport('a', SOLANA),
      `${IMPORT} type { B } fr${'om'} '../generated';\n`,
      `${IMPORT} '${SOLANA}-x';\n`,
      dynamicImport('litesvm'),
      `export * fr${'om'} './y';\n`,
    ].join('');
    const specs = importsOf(source).map((i) => i.spec);
    expect(specs.sort()).toEqual(['../generated', './y', SOLANA, `${SOLANA}-x`, 'litesvm'].sort());
  });

  it('names each file outside src/kernel/ that reaches Solana libraries or the generated client', () => {
    const dir = fixture({
      'src/ui/bad.ts': staticImport('address', SOLANA),
      'src/game/worse.ts': `\n${staticImport('getPlayInstruction', '../generated/instructions')}`,
      'scripts/tool.ts': dynamicImport('litesvm'),
      'src/kernel/ok.ts': staticImport('address', SOLANA) + staticImport('x', '../generated'),
      'src/kernel/leaky.ts': staticImport('readFileSync', 'node:fs'),
      'src/kernel/keyfile.ts': staticImport('readFileSync', 'node:fs'),
      'src/modes/fine.ts': staticImport('connectRpcChain', '../kernel') + staticImport('CLUSTERS', '../kernel/clusters.generated'),
    });
    try {
      const result = checkImports(dir);
      expect(result.ok).toBe(false);
      expect(result.problems.map((p) => p.split(' ')[0])).toEqual(expect.arrayContaining(['src/ui/bad.ts:1', 'src/game/worse.ts:2', 'scripts/tool.ts:1', 'src/kernel/leaky.ts:1']));
      expect(result.problems).toHaveLength(4);
      expect(result.problems.find((p) => p.startsWith('src/game/worse.ts'))).toMatch(/generated client/);
      expect(result.problems.find((p) => p.startsWith('src/kernel/leaky.ts'))).toMatch(/only works in Node/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

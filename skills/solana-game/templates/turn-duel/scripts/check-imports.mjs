#!/usr/bin/env node
// The kernel import rule (SPEC.md section 5): only src/kernel/ may import @solana/* packages,
// litesvm or the generated client in src/generated/. Scenes, the page, the modes and the scripts
// reach the chain through the kernel, so a Solana library update touches one folder.
//
//   npm run check:imports           check, exit 1 on a problem
//   npm run check:imports -- --json machine-readable result
//
// It also keeps the browser kernel free of the Node-only kernel files (litesvm.ts, bot-runner.ts,
// keyfile.ts) and of node:* modules. Never add an exception here to make a check pass.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCAN = ['src', 'scripts'];
const SOURCE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const NODE_ONLY_KERNEL = new Set(['src/kernel/litesvm.ts', 'src/kernel/bot-runner.ts', 'src/kernel/keyfile.ts']);

const relTo = (root, file) => path.relative(root, file).split(path.sep).join('/');

function sourceFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

/** Every module specifier a file imports or re-exports, static or dynamic, with its line number. */
export function importsOf(text) {
  const found = [];
  const patterns = [
    /(?:^|[^\w$.])(?:import|export)\s+(?:type\s+)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /(?:^|[^\w$.])import\s*['"]([^'"]+)['"]/g,
    /(?:^|[^\w$.])import\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /(?:^|[^\w$.])require\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      // The match may start one character early (the boundary before the keyword).
      const at = (match.index ?? 0) + Math.max(0, match[0].search(/import|export|require/));
      const line = text.slice(0, at).split('\n').length;
      found.push({ spec: match[1], line });
    }
  }
  return found;
}

/** Where a relative specifier points, as a project-relative path (no extension guessing needed). */
function target(root, file, spec) {
  if (!spec.startsWith('.')) return null;
  return relTo(root, path.resolve(path.dirname(file), spec));
}

function isGenerated(root, file, spec) {
  const to = target(root, file, spec);
  return to !== null && (to === 'src/generated' || to.startsWith('src/generated/'));
}

export function checkImports(root = ROOT) {
  const problems = [];
  const files = SCAN.flatMap((dir) => sourceFiles(path.join(root, dir)));
  for (const file of files) {
    const where = relTo(root, file);
    const inKernel = where.startsWith('src/kernel/');
    const inGenerated = where.startsWith('src/generated/');
    const text = fs.readFileSync(file, 'utf8');
    for (const { spec, line } of importsOf(text)) {
      if (!inKernel && !inGenerated) {
        if (spec.startsWith('@solana/') || spec === 'litesvm' || spec.startsWith('litesvm/')) {
          problems.push(`${where}:${line} imports ${spec}. Only src/kernel/ may import Solana libraries; add a kernel function and call that instead.`);
        } else if (isGenerated(root, file, spec)) {
          problems.push(`${where}:${line} imports the generated client (${spec}). Only src/kernel/ may use src/generated/; add a kernel function and call that instead.`);
        }
      }
      if (inKernel && !NODE_ONLY_KERNEL.has(where) && !where.endsWith('.test.ts')) {
        const to = target(root, file, spec);
        const nodeOnlyTarget = to !== null && [...NODE_ONLY_KERNEL].some((f) => f.replace(/\.ts$/, '') === to || f === to);
        if (spec.startsWith('node:') || spec === 'litesvm' || spec === '@solana/kit-plugin-litesvm' || nodeOnlyTarget) {
          problems.push(`${where}:${line} imports ${spec}, which only works in Node. Browser kernel files must not; keep it in a Node-only file (${[...NODE_ONLY_KERNEL].join(', ')}).`);
        }
      }
    }
  }
  return { ok: problems.length === 0, filesChecked: files.length, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = checkImports();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`Kernel import rule: OK (${result.filesChecked} files checked; only src/kernel/ talks to Solana libraries).`);
  } else {
    console.error(`Kernel import rule: ${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}.`);
    for (const problem of result.problems) console.error(`- ${problem}`);
  }
  process.exitCode = result.ok ? 0 : 1;
}

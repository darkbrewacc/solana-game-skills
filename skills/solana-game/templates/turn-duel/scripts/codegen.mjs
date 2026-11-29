#!/usr/bin/env node
// Generates the typed TypeScript client for the turn_duel program (the rulebook on the chain)
// from its IDL, the program's machine-readable description, using Codama.
//
//   npm run codegen             write src/generated/ from the newest IDL
//   npm run codegen -- --check  only check that src/generated/ matches the IDL (writes nothing)
//
// Which IDL: target/idl/turn_duel.json when it exists and is newer than the shipped one (you
// rebuilt the program), otherwise prebuilt/turn_duel.json.
//
// Only src/kernel/ may import src/generated/. Never edit src/generated/ by hand: change the
// program, rebuild it, and run this script again.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { rootNodeFromAnchor } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';
import { createFromRoot } from 'codama';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GENERATED = 'src/generated';
const TARGET_IDL = 'target/idl/turn_duel.json';
const PREBUILT_IDL = 'prebuilt/turn_duel.json';

/** The same options every time, so `--check` compares like with like. */
const RENDER_OPTIONS = Object.freeze({
  generatedFolder: GENERATED,
  // Import only from the pinned @solana/kit package (and its subpath exports).
  kitImportStrategy: 'rootOnly',
  // Never rewrite package.json: versions are pinned to stack.json by hand.
  syncPackageJson: false,
  // Plain const objects instead of TypeScript enums.
  erasableSyntax: true,
  deleteFolderBeforeRendering: true,
  formatCode: true,
});

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Picks the IDL: a rebuilt one when it is newer than the shipped one. */
export function pickIdl(root = ROOT) {
  const target = path.join(root, TARGET_IDL);
  const prebuilt = path.join(root, PREBUILT_IDL);
  const targetTime = fs.existsSync(target) ? fs.statSync(target).mtimeMs : null;
  const prebuiltTime = fs.existsSync(prebuilt) ? fs.statSync(prebuilt).mtimeMs : null;
  if (targetTime !== null && (prebuiltTime === null || targetTime > prebuiltTime)) {
    return { file: TARGET_IDL, why: 'it is newer than the shipped one, so it comes from your own build' };
  }
  if (prebuiltTime !== null) return { file: PREBUILT_IDL, why: 'the program was not rebuilt since it shipped' };
  return null;
}

function readIdl(root, file) {
  let idl;
  try {
    idl = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  } catch (err) {
    fail(`${file} is not valid JSON (${err.message}). Rebuild the program (npm run build:program) or restore the file.`);
  }
  if (idl?.metadata?.name !== 'turn_duel' || typeof idl.address !== 'string') {
    fail(`${file} is not the turn_duel IDL (its metadata.name is ${JSON.stringify(idl?.metadata?.name)}).`);
  }
  return idl;
}

/**
 * The program's error messages as a plain table. Codama's own error file hides its messages
 * when NODE_ENV is "production", but players must always see the plain-English reason.
 */
export function renderErrorMessages(idl) {
  const errors = Array.isArray(idl.errors) ? [...idl.errors].sort((a, b) => a.code - b.code) : [];
  const lines = errors.map((e) => `  ${e.code}: { name: ${JSON.stringify(e.name)}, message: ${JSON.stringify(e.msg ?? e.name)} },`);
  return [
    '// Written by scripts/codegen.mjs from the program IDL. Do not edit by hand: change the',
    "// program's #[msg] texts, rebuild it, and run `npm run codegen`.",
    '//',
    "// Codama's errors file hides its messages in production builds; this table is always there,",
    '// so players always get the plain-English reason a move was refused.',
    '',
    'export const TURN_DUEL_ERROR_MESSAGES: Readonly<Record<number, { readonly name: string; readonly message: string }>> = {',
    ...lines,
    '};',
    '',
  ].join('\n');
}

async function render(idl, packageFolder) {
  const codama = createFromRoot(rootNodeFromAnchor(idl));
  await codama.accept(renderVisitor(packageFolder, RENDER_OPTIONS));
  fs.writeFileSync(path.join(packageFolder, GENERATED, 'errorMessages.ts'), renderErrorMessages(idl));
}

function listFiles(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

/** Lists what differs between two generated folders (empty when they match). */
function compareFolders(expectedDir, actualDir) {
  const expected = listFiles(expectedDir);
  const actual = listFiles(actualDir);
  const problems = [];
  for (const file of expected) {
    if (!actual.includes(file)) problems.push(`missing ${file}`);
    else if (!fs.readFileSync(path.join(expectedDir, file)).equals(fs.readFileSync(path.join(actualDir, file)))) {
      problems.push(`out of date ${file}`);
    }
  }
  for (const file of actual) if (!expected.includes(file)) problems.push(`extra ${file}`);
  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: npm run codegen [-- --check]\n  Writes src/generated/ from the program IDL. --check only compares and writes nothing.');
    return;
  }
  const unknown = args.filter((a) => a !== '--check');
  if (unknown.length) fail(`Unknown option ${unknown[0]}. Use --check or nothing.`);
  const check = args.includes('--check');

  const picked = pickIdl();
  if (!picked) fail(`There is no IDL to read: neither ${TARGET_IDL} nor ${PREBUILT_IDL} exists. Restore prebuilt/ from the template or rebuild the program.`);
  const idl = readIdl(ROOT, picked.file);

  if (!check) {
    await render(idl, ROOT);
    const count = listFiles(path.join(ROOT, GENERATED)).length;
    console.log(`Generated the program client in ${GENERATED}/ (${count} files) from ${picked.file}, because ${picked.why}.`);
    return;
  }

  // Render into a throwaway folder and compare; the folder is removed before any exit.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-duel-codegen-'));
  let problems;
  try {
    await render(idl, temp);
    problems = compareFolders(path.join(temp, GENERATED), path.join(ROOT, GENERATED));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  if (problems.length) {
    const shown = problems.slice(0, 8).join(', ');
    fail(`${GENERATED}/ does not match ${picked.file} (${shown}${problems.length > 8 ? ', ...' : ''}). Run npm run codegen to regenerate it.`);
  }
  console.log(`${GENERATED}/ matches ${picked.file}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => fail(`Code generation failed: ${err?.message ?? err}`));
}

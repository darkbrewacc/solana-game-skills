#!/usr/bin/env node
// validate-plugin.mjs: strict validation of the plugin manifest and metadata.
//
//   node tools/validate-plugin.mjs [--root <dir>]
//
// `claude plugin validate --strict .` at the repo root only checks the marketplace manifest,
// because the root holds .claude-plugin/marketplace.json. This runs
// `claude plugin validate --strict --json .claude-plugin/plugin.json` and fails on any error or
// warning except the ones in ACCEPTED below. It does NOT check skill or command frontmatter: with
// Claude Code 2.1.283 that command passes a SKILL.md or command file with broken YAML. Skill
// frontmatter is checked by tools/lint-skills.mjs and command frontmatter by evals/lint.mjs.
// It needs the Claude Code CLI; it makes no model calls.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { takeRoot } from './lib/common.mjs';

/** Warnings we accept on purpose, each with its reason. Keep this list short. */
export const ACCEPTED = Object.freeze([
  {
    match: 'CLAUDE.md at the plugin root is not loaded as project context',
    reason: 'The root CLAUDE.md (one line: @AGENTS.md) is for agents changing this repository. Plugin users never load it; every game gets its own CLAUDE.md from new-game.',
  },
]);

/** Sort a `--json` validation report into problems and accepted warnings. */
export function evaluate(report, root = '') {
  const problems = [];
  const accepted = [];
  const sections = [report.manifest, ...(report.contents || [])].filter(Boolean);
  for (const section of sections) {
    const raw = String(section.file || '');
    const file = raw && root && !raw.includes('…') ? path.relative(root, raw) || raw : raw;
    for (const e of section.errors || []) problems.push({ level: 'error', file, path: e.path, message: e.message });
    for (const w of section.warnings || []) {
      const ok = ACCEPTED.find((a) => String(w.message || '').includes(a.match));
      if (ok) accepted.push({ file, message: w.message, reason: ok.reason });
      else problems.push({ level: 'warning', file, path: w.path, message: w.message });
    }
  }
  return { problems, accepted };
}

export function main(argv = process.argv.slice(2)) {
  const { root, rest } = takeRoot(argv);
  if (rest.length) {
    process.stderr.write(`Unknown option ${rest[0]}.\nUsage: node tools/validate-plugin.mjs [--root <dir>]\n`);
    return 2;
  }
  const manifest = path.join(root, '.claude-plugin', 'plugin.json');
  if (!fs.existsSync(manifest)) {
    process.stderr.write(`${manifest} is missing.\n`);
    return 1;
  }
  const r = spawnSync('claude', ['plugin', 'validate', '--strict', '--json', manifest], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 120000 });
  if (r.error) {
    process.stderr.write(`Could not run the Claude Code CLI (${r.error.code || r.error.message}). Install it first; CI installs it with npm.\n`);
    return 1;
  }
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    process.stderr.write(`claude plugin validate did not print JSON:\n${r.stdout}${r.stderr}\n`);
    return 1;
  }
  const { problems, accepted } = evaluate(report, root);
  const lines = ['Plugin validation: .claude-plugin/plugin.json, its skills and commands (strict)'];
  for (const a of accepted) lines.push(`  accepted  ${a.file}: ${a.message}`, `            Why: ${a.reason}`);
  for (const p of problems) lines.push(`  ${p.level === 'error' ? 'FAIL' : 'warn'}      ${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`);
  lines.push(problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}.` : 'Plugin validation passed.');
  process.stdout.write(`${lines.join('\n')}\n`);
  return problems.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exitCode = main();

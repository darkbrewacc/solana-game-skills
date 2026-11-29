#!/usr/bin/env node
// lint-skills.mjs: checks the rules in docs/contributing-skills.md that a script can check.
//
//   node tools/lint-skills.mjs [--root <dir>]
//
// Errors (exit 1):
//   frontmatter    SKILL.md starts with --- frontmatter holding name and description
//   name           frontmatter name equals the folder name
//   description    description is at most 300 characters
//   house-rules    model-invocable SKILL.md files carry the house rules block from
//                  docs/architecture.md section 8, verbatim, within their first 40 lines
//   length         SKILL.md is at most 250 lines
//   version        no x.y.z version strings in skills/**/*.md (code samples included)
//   avoid-install  no install commands for packages on the stack.json avoid list, and no
//                  known-compromised versions
//   reference      every references/... file and relative link in SKILL.md exists
// Warnings (exit 0): folders without SKILL.md, unversioned installs of a package whose avoided
// form is version-specific, and an always-on description budget over ~900 tokens.
//
// A line can opt out of one rule with an HTML comment, for example a quoted error message:
//   <!-- lint-allow: version -->   or   <!-- lint-allow: avoid-install -->
// Opt-outs are counted in the summary so reviewers can see them.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { annotation, avoidTargets, inGitHubActions, readJson, specMajor, splitPackageSpec, stackPath, takeRoot, toPosix, walkFiles } from './lib/common.mjs';

export const MAX_DESCRIPTION = 300;
export const MAX_SKILL_LINES = 250;
export const HOUSE_RULES_WITHIN = 40;
export const DESCRIPTION_BUDGET_CHARS = 3600; // about 900 tokens at ~4 characters per token

// ---------------------------------------------------------------------------------------------
// Reading the contract

/** The house rules block (lines) from docs/architecture.md section 8. */
export function extractHouseRules(architectureText) {
  const lines = architectureText.split(/\r?\n/);
  const heading = lines.findIndex((l) => /^##\s+8\.?\s+House rules block/i.test(l));
  if (heading < 0) return null;
  const open = lines.findIndex((l, i) => i > heading && /^```(markdown|md)?\s*$/.test(l.trim()));
  if (open < 0) return null;
  const close = lines.findIndex((l, i) => i > open && l.trim() === '```');
  if (close < 0) return null;
  const block = lines.slice(open + 1, close).map((l) => l.replace(/\s+$/, ''));
  return block.length ? block : null;
}

/** Model-invocable skill names listed in docs/architecture.md section 3. */
export function extractSkillNames(architectureText) {
  const m = /Model-invocable skills:([\s\S]*?)(?:\n\s*-\s|\n\s*\n)/.exec(architectureText);
  if (!m) return [];
  return [...m[1].matchAll(/`([a-z0-9-]+)`/g)].map((x) => x[1]);
}

// ---------------------------------------------------------------------------------------------
// Frontmatter

function unquote(value) {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/**
 * Minimal YAML frontmatter reader: `key: value`, quoted values, folded (>) and literal (|)
 * blocks, and plain values that wrap onto indented lines.
 * @returns {{data: Record<string,string>, endLine: number} | null}
 */
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if ((lines[0] || '').trim() !== '---') return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end < 0) return null;
  const data = {};
  let i = 1;
  while (i < end) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!m) {
      i += 1;
      continue;
    }
    const key = m[1];
    let value = m[2];
    i += 1;
    if (/^[|>][+-]?\s*$/.test(value.trim())) {
      const folded = value.trim().startsWith('>');
      const block = [];
      while (i < end && (/^\s+/.test(lines[i]) || lines[i].trim() === '')) {
        block.push(lines[i].trim());
        i += 1;
      }
      data[key] = folded ? block.join(' ').replace(/\s+/g, ' ').trim() : block.join('\n').trim();
      continue;
    }
    while (i < end && /^\s+\S/.test(lines[i])) {
      value += ` ${lines[i].trim()}`;
      i += 1;
    }
    data[key] = unquote(value);
  }
  return { data, endLine: end + 1 };
}

// ---------------------------------------------------------------------------------------------
// Line rules

const ALLOW = /<!--\s*lint-allow:\s*([a-z-]+(?:\s*,\s*[a-z-]+)*)\s*-->/;

function allowed(line, rule) {
  const m = ALLOW.exec(line);
  return !!m && m[1].split(',').map((s) => s.trim()).includes(rule);
}

/** x.y.z version strings in a line (IPv4 addresses and x.y numbers are fine). */
export function findVersions(line) {
  const out = [];
  const re = /(?<![\d.])v?(\d+(?:\.(?:\d+|[xX*]))+)(-[0-9A-Za-z][0-9A-Za-z.-]*)?/g;
  let m;
  while ((m = re.exec(line))) {
    const parts = m[1].split('.');
    if (parts.length !== 3) continue;
    if (!/^\d+$/.test(parts[0])) continue;
    out.push(m[0]);
  }
  return out;
}

const NPM_FAMILY = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const NPM_VALUE_FLAGS = new Set(['--registry', '--prefix', '-w', '--workspace', '--tag', '--cache', '-C']);
const CARGO_VALUE_FLAGS = new Set(['--git', '--branch', '--tag', '--rev', '--version', '--vers', '--features', '-F', '--path', '--registry', '--root', '--rename', '--target', '--profile', '-p', '--package']);

function cleanToken(token) {
  return token.replace(/^['"(]+|['",;)]+$/g, '');
}

function createPackageFor(arg) {
  if (arg.startsWith('@')) {
    const [scope, rest] = arg.split('/');
    return rest ? `${scope}/create-${rest}` : `${scope}/create`;
  }
  return `create-${arg}`;
}

/**
 * Install commands in one line of text.
 * @returns {{installer: 'npm'|'cargo'|'brew', name: string, spec: string|null, text: string}[]}
 */
export function findInstalls(line) {
  const found = [];
  for (const segment of line.split(/`|&&|\|\||;|\|/)) {
    const tokens = segment.trim().split(/\s+/).map(cleanToken).filter(Boolean);
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i].toLowerCase();
      const next = (tokens[i + 1] || '').toLowerCase();
      let installer = null;
      let args = [];
      let createMode = false;
      if (NPM_FAMILY.has(t) && ['i', 'install', 'add'].includes(next)) {
        installer = 'npm';
        args = tokens.slice(i + 2);
      } else if (NPM_FAMILY.has(t) && ['create', 'init'].includes(next)) {
        installer = 'npm';
        args = tokens.slice(i + 2, i + 3);
        createMode = true;
      } else if (t === 'npx' || t === 'bunx' || ((t === 'pnpm' || t === 'yarn') && next === 'dlx')) {
        installer = 'npm';
        const start = t === 'npx' || t === 'bunx' ? i + 1 : i + 2;
        const firstPkg = tokens.slice(start).find((a) => !a.startsWith('-'));
        args = firstPkg ? [firstPkg] : [];
      } else if (t === 'cargo' && (next === 'add' || next === 'install')) {
        installer = 'cargo';
        args = tokens.slice(i + 2);
      } else if (t === 'brew' && next === 'install') {
        installer = 'brew';
        args = tokens.slice(i + 2);
      }
      if (!installer) continue;
      const valueFlags = installer === 'cargo' ? CARGO_VALUE_FLAGS : NPM_VALUE_FLAGS;
      for (let j = 0; j < args.length; j += 1) {
        const arg = args[j];
        if (arg.startsWith('-')) {
          if (valueFlags.has(arg)) j += 1;
          continue;
        }
        if (/^[a-z]+:\/\//i.test(arg) || arg.startsWith('.') || arg.startsWith('/')) continue;
        const base = splitPackageSpec(arg);
        const spec = createMode ? { name: createPackageFor(base.name), spec: base.spec } : base;
        if (!/^@?[a-z0-9][\w.-]*(\/[\w.-]+)?$/i.test(spec.name)) continue;
        found.push({ installer, name: spec.name.toLowerCase(), spec: spec.spec, text: segment.trim() });
      }
      break;
    }
  }
  return found;
}

/** Problems for the install commands in one line. */
export function checkInstalls(line, targets, compromised) {
  const out = [];
  for (const inst of findInstalls(line)) {
    for (const target of targets) {
      if (target.name !== inst.name) continue;
      if (target.installers && !target.installers.includes(inst.installer)) continue;
      if (target.major !== null && target.major !== undefined) {
        const major = specMajor(inst.spec);
        if (major === target.major) out.push({ level: 'error', message: `Installs ${inst.name}@${inst.spec}, which the stack.json avoid list rules out ("${target.entry.name}": ${target.entry.why})` });
        else if (major === null) out.push({ level: 'warning', message: `Installs ${inst.name} without a version; it could resolve to the avoided "${target.entry.name}". Name a version that is not avoided, or use the alternative in stack.json.` });
      } else {
        out.push({ level: 'error', message: `Installs ${inst.name}, which is on the stack.json avoid list ("${target.entry.name}": ${target.entry.why})` });
      }
    }
    for (const bad of compromised) {
      if (bad.package.toLowerCase() === inst.name && inst.spec && bad.versions.includes(inst.spec.replace(/^[=v]/, ''))) {
        out.push({ level: 'error', message: `Installs ${inst.name}@${inst.spec}, a known-compromised version (${bad.why})` });
      }
    }
  }
  return out;
}

/**
 * references/... paths and relative Markdown links named in a SKILL.md, with the line they are on.
 * A path that starts with skills/<name>/ is relative to the repo root; the rest are relative to
 * the SKILL.md folder.
 */
export function findReferences(text) {
  const refs = [];
  const seen = new Set();
  const add = (ref, idx, line) => {
    const key = `${ref}\u0000${idx}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ ref, line: idx + 1, text: line });
  };
  text.split(/\r?\n/).forEach((line, idx) => {
    for (const m of line.matchAll(/((?:skills\/[\w-]+\/|\.\.\/[\w-]+\/|\.\/)?references\/[\w./-]*?[\w-]\.md)/g)) add(m[1], idx, line);
    for (const m of line.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = m[1].split('#')[0].split('?')[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) continue;
      add(target, idx, line);
    }
  });
  return refs;
}

/**
 * Does a reference resolve? A bare references/x.md may also live in another skill that the same
 * line names, as in "`game-economy`'s `references/legal-flags.md`".
 */
export function resolveReference({ ref, text }, { root, skillDir, skillNames }) {
  if (ref.startsWith('skills/')) return fs.existsSync(path.join(root, ...ref.split('/')));
  if (fs.existsSync(path.resolve(skillDir, ref))) return true;
  if (!ref.startsWith('references/')) return false;
  const named = skillNames.filter((name) => new RegExp(`(^|[^\\w-])${name.replace(/[-]/g, '\\-')}($|[^\\w-])`).test(text));
  return named.some((name) => fs.existsSync(path.join(root, 'skills', name, ...ref.split('/'))));
}

// ---------------------------------------------------------------------------------------------
// The run

/**
 * Lint every skill under `root`/skills.
 * @returns {{errors: object[], warnings: object[], notes: string[], skills: string[], files: number, allowedLines: number}}
 */
export function lintSkills(root) {
  const errors = [];
  const warnings = [];
  const notes = [];
  const skills = [];
  let allowedLines = 0;
  const rel = (file) => toPosix(path.relative(root, file));
  const err = (file, line, rule, message) => errors.push({ file: rel(file), line, rule, message });
  const warn = (file, line, rule, message) => warnings.push({ file: rel(file), line, rule, message });

  const archFile = path.join(root, 'docs', 'architecture.md');
  const archText = fs.existsSync(archFile) ? fs.readFileSync(archFile, 'utf8') : null;
  const houseRules = archText ? extractHouseRules(archText) : null;
  if (!houseRules) err(archFile, null, 'house-rules', 'Could not find the house rules block (a ```markdown fence under "## 8. House rules block") in docs/architecture.md, so SKILL.md files cannot be checked against it.');
  const expectedSkills = archText ? extractSkillNames(archText) : [];

  let stack = null;
  try {
    stack = readJson(stackPath(root));
  } catch {
    notes.push('skills/solana-game/stack.json is missing or broken, so the avoid-list check was skipped.');
  }
  const targets = stack ? avoidTargets(stack) : [];
  const compromised = (stack && stack.knownCompromised) || [];

  const skillsDir = path.join(root, 'skills');
  const folders = fs.existsSync(skillsDir)
    ? fs.readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort()
    : [];

  let descriptionChars = 0;
  for (const folder of folders) {
    const file = path.join(skillsDir, folder, 'SKILL.md');
    if (!fs.existsSync(file)) {
      warn(path.join(skillsDir, folder), null, 'no-skill-md', `skills/${folder}/ has no SKILL.md yet, so it was not checked as a skill.`);
      continue;
    }
    skills.push(folder);
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split(/\r?\n/);
    const lineCount = text.endsWith('\n') ? lines.length - 1 : lines.length;

    const fm = parseFrontmatter(text);
    if (!fm) {
      err(file, 1, 'frontmatter', 'SKILL.md must start with --- frontmatter that holds name and description.');
    } else {
      const { name, description } = fm.data;
      if (!name) err(file, 2, 'name', 'The frontmatter has no name.');
      else if (name !== folder) err(file, 2, 'name', `The frontmatter name "${name}" must equal the folder name "${folder}".`);
      if (!description) {
        err(file, 3, 'description', 'The frontmatter has no description.');
      } else {
        const length = [...description].length;
        descriptionChars += length;
        if (length > MAX_DESCRIPTION) err(file, 3, 'description', `The description is ${length} characters; the limit is ${MAX_DESCRIPTION}.`);
      }
      const userOnly = String(fm.data['disable-model-invocation'] || '').trim() === 'true';
      if (houseRules && !userOnly) {
        const normalized = lines.map((l) => l.replace(/\s+$/, ''));
        let at = -1;
        for (let i = 0; i + houseRules.length <= normalized.length; i += 1) {
          if (houseRules.every((rule, k) => normalized[i + k] === rule)) {
            at = i;
            break;
          }
        }
        if (at < 0) {
          const near = normalized.findIndex((l) => l === houseRules[0]);
          err(file, near >= 0 ? near + 1 : null, 'house-rules', `The house rules block from docs/architecture.md section 8 is missing or not word for word${near >= 0 ? ' (the heading is there, but the rules differ)' : ''}.`);
        } else if (at + houseRules.length > HOUSE_RULES_WITHIN) {
          err(file, at + 1, 'house-rules', `The house rules block must end within the first ${HOUSE_RULES_WITHIN} lines; it ends on line ${at + houseRules.length}.`);
        }
      }
    }
    if (lineCount > MAX_SKILL_LINES) err(file, MAX_SKILL_LINES + 1, 'length', `SKILL.md has ${lineCount} lines; keep it at ${MAX_SKILL_LINES} or fewer and move detail into references/.`);

    for (const found of findReferences(text)) {
      if (!resolveReference(found, { root, skillDir: path.dirname(file), skillNames: folders })) {
        err(file, found.line, 'reference', `SKILL.md points to ${found.ref}, which does not exist.`);
      }
    }
  }

  const mdFiles = fs.existsSync(skillsDir) ? walkFiles(skillsDir, { match: (f) => f.toLowerCase().endsWith('.md') }) : [];
  for (const file of mdFiles) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      const versions = findVersions(line);
      if (versions.length) {
        if (allowed(line, 'version')) allowedLines += 1;
        else err(file, idx + 1, 'version', `"${versions[0]}" looks like a version number. Say "the pinned version in stack.json" instead.`);
      }
      for (const problem of checkInstalls(line, targets, compromised)) {
        if (allowed(line, 'avoid-install')) {
          allowedLines += 1;
          continue;
        }
        if (problem.level === 'error') err(file, idx + 1, 'avoid-install', problem.message);
        else warn(file, idx + 1, 'avoid-install', problem.message);
      }
    });
  }

  if (descriptionChars > DESCRIPTION_BUDGET_CHARS) {
    warnings.push({ file: 'skills', line: null, rule: 'budget', message: `All descriptions together are ${descriptionChars} characters (about ${Math.round(descriptionChars / 4)} tokens). Keep the always-on listing under about 900 tokens; check with claude plugin details.` });
  }
  const missing = expectedSkills.filter((s) => !skills.includes(s));
  if (missing.length) notes.push(`Named in docs/architecture.md but not written yet: ${missing.join(', ')}.`);

  return { errors, warnings, notes, skills, files: mdFiles.length, allowedLines };
}

function where(p) {
  return p.line ? `${p.file}:${p.line}` : p.file;
}

export function renderReport(report) {
  const lines = ['Skill lint (rules from docs/contributing-skills.md)', ''];
  if (!report.skills.length) lines.push('No SKILL.md files under skills/ yet, so there were no skills to check.');
  else lines.push(`Checked ${report.skills.length} skill${report.skills.length === 1 ? '' : 's'}: ${report.skills.join(', ')}`);
  lines.push(`Scanned ${report.files} Markdown file${report.files === 1 ? '' : 's'} under skills/ for version numbers and avoided installs.`);
  for (const note of report.notes) lines.push(note);
  if (report.allowedLines) lines.push(`${report.allowedLines} line${report.allowedLines === 1 ? '' : 's'} opted out with <!-- lint-allow: ... -->.`);
  if (report.warnings.length) {
    lines.push('', 'Warnings:');
    for (const w of report.warnings) lines.push(`  ${where(w)}  ${w.rule}  ${w.message}`);
  }
  if (report.errors.length) {
    lines.push('', 'Problems:');
    for (const e of report.errors) lines.push(`  ${where(e)}  ${e.rule}  ${e.message}`);
    const files = new Set(report.errors.map((e) => e.file)).size;
    lines.push('', `${report.errors.length} problem${report.errors.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}.`);
  } else {
    lines.push('', 'No problems found.');
  }
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  const { root, rest } = takeRoot(argv);
  if (rest.length) {
    process.stderr.write(`Unknown option ${rest[0]}.\nUsage: node tools/lint-skills.mjs [--root <dir>]\n`);
    return 2;
  }
  const report = lintSkills(root);
  process.stdout.write(renderReport(report));
  if (inGitHubActions()) {
    for (const e of report.errors) process.stdout.write(`${annotation('error', e.file, e.line, `${e.rule}: ${e.message}`)}\n`);
    for (const w of report.warnings) process.stdout.write(`${annotation('warning', w.file, w.line, `${w.rule}: ${w.message}`)}\n`);
  }
  return report.errors.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exitCode = main();

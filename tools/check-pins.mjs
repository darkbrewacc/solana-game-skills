#!/usr/bin/env node
// check-pins.mjs: every template pins the exact versions in skills/solana-game/stack.json.
//
//   node tools/check-pins.mjs [--root <dir>]
//
// For each folder in skills/solana-game/templates/:
//   package.json        npm packages that stack.json pins use exactly that version; nothing from
//                       the avoid list; no known-compromised version; a "version" for lock.json
//   package-lock.json   the installed versions of pinned packages match, and the client tree has
//                       no @solana/web3.js 1.x or @anchor-lang/core (tools/check-client-deps.mjs)
//   Cargo.toml          crates that stack.json pins use that version (in any Cargo.toml)
//   Cargo.lock          the locked versions of pinned crates match
//   rust-toolchain.toml channel equals stack.json toolchain.rust.channel
//   Anchor.toml         no [toolchain] solana_version; anchor_version, if set, equals the pin
//   prebuilt/BUILD-INFO.json  the recorded Anchor, Solana and platform-tools versions match
// A template that is still being built (no pin files yet) is skipped with a notice.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkClientDeps } from './check-client-deps.mjs';
import { avoidTargets, readJson, specMajor, stackPath, takeRoot, toPosix, walkFiles } from './lib/common.mjs';

const DEP_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

// ---------------------------------------------------------------------------------------------
// TOML, just enough for Cargo.toml, Cargo.lock, rust-toolchain.toml and Anchor.toml

function stripComment(line) {
  let inString = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"' && line[i - 1] !== '\\') inString = !inString;
    if (c === '#' && !inString) return line.slice(0, i);
  }
  return line;
}

/** Dependencies declared in a Cargo.toml: [{ section, name, version, workspace, line }]. */
export function parseCargoDeps(text) {
  const deps = [];
  let section = '';
  let tableDep = null;
  text.split(/\r?\n/).forEach((raw, idx) => {
    const line = stripComment(raw).trim();
    if (!line) return;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      section = header[1].trim();
      tableDep = null;
      const m = /(?:^|\.)(dependencies|dev-dependencies|build-dependencies)\.([A-Za-z0-9_-]+)$/.exec(section);
      if (m) {
        tableDep = { section: section.startsWith('workspace.') ? 'workspace.dependencies' : m[1], name: m[2], version: null, workspace: false, line: idx + 1 };
        deps.push(tableDep);
      }
      return;
    }
    if (tableDep) {
      const v = /^version\s*=\s*"([^"]*)"/.exec(line);
      if (v) tableDep.version = v[1];
      if (/^workspace\s*=\s*true/.test(line)) tableDep.workspace = true;
      return;
    }
    const sec = /(?:^|\.)(dependencies|dev-dependencies|build-dependencies)$/.exec(section);
    if (!sec) return;
    const kv = /^([A-Za-z0-9_-]+)(\.workspace)?\s*=\s*(.+)$/.exec(line);
    if (!kv) return;
    const value = kv[3].trim();
    let version = null;
    let workspace = !!kv[2];
    if (value.startsWith('"')) {
      const v = /^"([^"]*)"/.exec(value);
      version = v ? v[1] : null;
    } else if (value.startsWith('{')) {
      const v = /version\s*=\s*"([^"]*)"/.exec(value);
      version = v ? v[1] : null;
      if (/workspace\s*=\s*true/.test(value)) workspace = true;
    }
    deps.push({ section: section === 'workspace.dependencies' ? 'workspace.dependencies' : sec[1], name: kv[1], version, workspace, line: idx + 1 });
  });
  return deps;
}

/** A plain `key = "value"` from a [section] of a TOML file, or null. */
export function tomlValue(text, sectionName, key) {
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim();
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      section = header[1].trim();
      continue;
    }
    if (section !== sectionName) continue;
    const m = new RegExp(`^${key.replace(/[-]/g, '\\-')}\\s*=\\s*"([^"]*)"`).exec(line);
    if (m) return m[1];
  }
  return null;
}

/** [[package]] entries of a Cargo.lock: [{ name, version }]. */
export function parseCargoLock(text) {
  const out = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '[[package]]') {
      current = {};
      out.push(current);
      continue;
    }
    if (line.startsWith('[')) {
      current = null;
      continue;
    }
    if (!current) continue;
    const m = /^(name|version)\s*=\s*"([^"]*)"/.exec(line);
    if (m) current[m[1]] = m[2];
  }
  return out.filter((p) => p.name && p.version);
}

/** Does a Cargo requirement written in a Cargo.toml say the same as the stack pin? */
export function cargoReqAgrees(req, pin) {
  if (!req) return false;
  const norm = (s) => String(s).trim().replace(/^[=^]\s*/, '').replace(/(\.0)+$/, '');
  return String(req).trim().replace(/^[=^]\s*/, '') === String(pin) || norm(req) === norm(pin);
}

/** Does a locked version satisfy a stack pin ("1.2.2" exact, "4" any 4.x, "4.1" any 4.1.x)? */
export function lockSatisfies(version, pin) {
  const v = String(version).split('+')[0];
  const parts = String(pin).split('.');
  if (parts.length >= 3) return v === pin;
  const vp = v.split('-')[0].split('.');
  return parts.every((p, i) => vp[i] === p);
}

// ---------------------------------------------------------------------------------------------
// One template

function checkPackageJson(dir, stack, report) {
  const file = path.join(dir, 'package.json');
  if (!fs.existsSync(file)) {
    report.notes.push('package.json is not there yet.');
    return null;
  }
  let pkg;
  try {
    pkg = readJson(file);
  } catch (err) {
    report.errors.push(`package.json is not valid JSON (${err.message}).`);
    return null;
  }
  if (!pkg.version) report.errors.push('package.json has no "version"; new-game records it in lock.json as templateVersion.');
  const pins = stack.npm || {};
  const targets = avoidTargets(stack).filter((t) => !t.installers || t.installers.includes('npm'));
  for (const section of DEP_SECTIONS) {
    for (const [name, spec] of Object.entries(pkg[section] || {})) {
      if (name in pins) {
        const exact = String(spec).replace(/^=/, '');
        if (exact !== pins[name]) report.errors.push(`package.json ${section}: ${name} is "${spec}"; stack.json pins exactly ${pins[name]}.`);
      } else if (!/^(file|link|workspace):/.test(String(spec))) {
        report.warnings.push(`package.json ${section}: ${name} "${spec}" is not in stack.json. Add it to stack.json "npm" so its version has one home.`);
      }
      for (const t of targets) {
        if (t.name !== name.toLowerCase()) continue;
        const major = specMajor(spec);
        if (t.major === null || t.major === undefined || t.major === major || major === null) report.errors.push(`package.json ${section}: ${name} is on the stack.json avoid list ("${t.entry.name}": ${t.entry.why}).`);
      }
      for (const bad of stack.knownCompromised || []) {
        if (bad.package === name && (bad.versions || []).includes(String(spec).replace(/^[=^~]/, ''))) report.errors.push(`package.json ${section}: ${name}@${spec} is a known-compromised version (${bad.why}).`);
      }
    }
  }
  const nodeMin = stack.toolchain && stack.toolchain.node && stack.toolchain.node.min;
  if (pkg.engines && pkg.engines.node && nodeMin && !String(pkg.engines.node).includes(nodeMin)) {
    report.warnings.push(`package.json engines.node is "${pkg.engines.node}"; stack.json asks for ${nodeMin} or later.`);
  }
  return pkg;
}

function checkPackageLock(dir, stack, pkg, report) {
  const file = path.join(dir, 'package-lock.json');
  if (!fs.existsSync(file)) {
    if (pkg) report.notes.push('package-lock.json is not there yet.');
    return;
  }
  let lock;
  try {
    lock = readJson(file);
  } catch (err) {
    report.errors.push(`package-lock.json is not valid JSON (${err.message}).`);
    return;
  }
  const pins = stack.npm || {};
  const direct = new Set(DEP_SECTIONS.flatMap((s) => Object.keys((pkg && pkg[s]) || {})));
  for (const name of direct) {
    if (!(name in pins)) continue;
    const entry = lock.packages && lock.packages[`node_modules/${name}`];
    const version = entry ? entry.version : lock.dependencies && lock.dependencies[name] && lock.dependencies[name].version;
    if (!version) report.errors.push(`package-lock.json has no entry for ${name}; run npm install in the template.`);
    else if (version !== pins[name]) report.errors.push(`package-lock.json locks ${name} at ${version}; stack.json pins ${pins[name]}.`);
  }
  const deps = checkClientDeps(dir, stack);
  for (const p of deps.problems) report.errors.push(`Client dependency tree: ${p.name}@${p.version} (${p.path}) is ${p.reasons.join('; ')}${p.requiredBy.length ? `, required by ${p.requiredBy.join(', ')}` : ''}.`);
}

function checkCargo(dir, stack, report) {
  const crates = stack.crates || {};
  const files = walkFiles(dir, { match: (f) => path.basename(f) === 'Cargo.toml' });
  if (!files.length) return false;
  const workspaceVersions = {};
  const declared = [];
  const rustChannel = stack.toolchain && stack.toolchain.rust && stack.toolchain.rust.channel;
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = toPosix(path.relative(dir, file));
    for (const dep of parseCargoDeps(text)) {
      declared.push(dep.name);
      if (dep.section === 'workspace.dependencies') workspaceVersions[dep.name] = dep.version;
      if (dep.workspace) continue;
      if (dep.name in crates) {
        if (!cargoReqAgrees(dep.version, crates[dep.name])) report.errors.push(`${rel}:${dep.line} ${dep.name} is "${dep.version}"; stack.json pins ${crates[dep.name]}.`);
      } else {
        report.warnings.push(`${rel}:${dep.line} ${dep.name} "${dep.version || '?'}" is not in stack.json. Add it to stack.json "crates" so its version has one home.`);
      }
    }
    for (const section of ['package', 'workspace.package']) {
      const rv = tomlValue(text, section, 'rust-version');
      if (rv && rustChannel && rv !== rustChannel) report.warnings.push(`${rel} [${section}] rust-version is ${rv}; stack.json toolchain.rust.channel is ${rustChannel}.`);
    }
  }
  for (const [name, pin] of Object.entries(crates)) {
    if (!declared.includes(name)) report.warnings.push(`stack.json pins the crate ${name}, but no Cargo.toml in the template uses it.`);
  }
  const lockFile = path.join(dir, 'Cargo.lock');
  if (fs.existsSync(lockFile)) {
    const locked = parseCargoLock(fs.readFileSync(lockFile, 'utf8'));
    for (const [name, pin] of Object.entries(crates)) {
      const versions = locked.filter((p) => p.name === name).map((p) => p.version);
      if (!versions.length) continue;
      if (!versions.some((v) => lockSatisfies(v, pin))) report.errors.push(`Cargo.lock locks ${name} at ${versions.join(', ')}; stack.json pins ${pin}.`);
    }
  } else {
    report.notes.push('Cargo.lock is not there yet.');
  }
  return true;
}

function checkRustToolchain(dir, stack, report) {
  const channel = stack.toolchain && stack.toolchain.rust && stack.toolchain.rust.channel;
  const file = ['rust-toolchain.toml', 'rust-toolchain'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  if (!file) {
    report.errors.push('rust-toolchain.toml is missing; the template must pin the host Rust from stack.json.');
    return;
  }
  const text = fs.readFileSync(file, 'utf8');
  const found = tomlValue(text, 'toolchain', 'channel') || (path.basename(file) === 'rust-toolchain' ? text.trim() : null);
  if (found !== channel) report.errors.push(`${path.basename(file)} channel is "${found}"; stack.json toolchain.rust.channel is ${channel}.`);
}

function checkAnchorToml(dir, stack, report) {
  const file = path.join(dir, 'Anchor.toml');
  if (!fs.existsSync(file)) {
    report.errors.push('Anchor.toml is missing.');
    return;
  }
  const text = fs.readFileSync(file, 'utf8');
  const solana = tomlValue(text, 'toolchain', 'solana_version');
  if (solana) report.errors.push(`Anchor.toml [toolchain] sets solana_version = "${solana}"; remove it (stack.json trap anchor-toolchain-404).`);
  const anchor = tomlValue(text, 'toolchain', 'anchor_version');
  const pin = stack.toolchain && stack.toolchain.anchor && stack.toolchain.anchor.pinned;
  if (anchor && anchor !== pin) report.errors.push(`Anchor.toml [toolchain] anchor_version is ${anchor}; stack.json pins ${pin}.`);
}

function checkBuildInfo(dir, stack, report) {
  const file = path.join(dir, 'prebuilt', 'BUILD-INFO.json');
  if (!fs.existsSync(file)) return;
  let info;
  try {
    info = readJson(file);
  } catch (err) {
    report.errors.push(`prebuilt/BUILD-INFO.json is not valid JSON (${err.message}).`);
    return;
  }
  const tc = stack.toolchain || {};
  const flat = {};
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj || {})) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, key);
      else flat[key] = v;
    }
  };
  walk(info, '');
  for (const [key, value] of Object.entries(flat)) {
    if (typeof value !== 'string') continue;
    const k = key.toLowerCase();
    if (/(hash|sha|date|time|source|commit)/.test(k)) continue;
    const version = (/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(value) || [])[1];
    if (/anchor/.test(k) && version && tc.anchor && version !== tc.anchor.pinned) report.errors.push(`prebuilt/BUILD-INFO.json ${key} is ${value}; stack.json pins Anchor ${tc.anchor.pinned}. Rebuild the prebuilt program.`);
    else if (/(solana|agave)/.test(k) && !/platform/.test(k) && version && tc.solana && !(tc.solana.knownGood || []).includes(version)) report.errors.push(`prebuilt/BUILD-INFO.json ${key} is ${value}; stack.json knows only Solana ${(tc.solana.knownGood || []).join(', ')} as good. Rebuild the prebuilt program.`);
    else if (/platform/.test(k) && tc.platformTools && /^v?\d+\.\d+$/.test(value.trim()) && value.trim().replace(/^v/, '') !== String(tc.platformTools.expected).replace(/^v/, '')) report.errors.push(`prebuilt/BUILD-INFO.json ${key} is ${value}; stack.json expects platform-tools ${tc.platformTools.expected}.`);
  }
}

/** Check one template folder. */
export function checkTemplate(dir, stack) {
  const report = { name: path.basename(dir), errors: [], warnings: [], notes: [], checked: false };
  const pinFiles = ['package.json', 'Cargo.toml', 'rust-toolchain.toml', 'Anchor.toml'];
  if (!pinFiles.some((f) => fs.existsSync(path.join(dir, f)))) {
    report.notes.push('This template is not there yet (no package.json, Cargo.toml, rust-toolchain.toml or Anchor.toml). Skipped.');
    return report;
  }
  report.checked = true;
  const pkg = checkPackageJson(dir, stack, report);
  checkPackageLock(dir, stack, pkg, report);
  const hasRust = checkCargo(dir, stack, report) || fs.existsSync(path.join(dir, 'programs'));
  if (hasRust) {
    checkRustToolchain(dir, stack, report);
    checkAnchorToml(dir, stack, report);
  }
  checkBuildInfo(dir, stack, report);
  return report;
}

export function checkPins(root) {
  const stack = readJson(stackPath(root));
  const templatesDir = path.join(root, 'skills', 'solana-game', 'templates');
  const dirs = fs.existsSync(templatesDir)
    ? fs.readdirSync(templatesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(templatesDir, e.name)).sort()
    : [];
  return { stackId: stack.id, templates: dirs.map((d) => checkTemplate(d, stack)) };
}

export function renderReport(result) {
  const lines = [`Pin check: templates against stack.json (stack ${result.stackId})`];
  if (!result.templates.length) lines.push('No templates yet. Nothing to check.');
  for (const t of result.templates) {
    lines.push('', `${t.name}:`);
    for (const n of t.notes) lines.push(`  note  ${n}`);
    for (const w of t.warnings) lines.push(`  warn  ${w}`);
    for (const e of t.errors) lines.push(`  FAIL  ${e}`);
    if (t.checked && !t.errors.length) lines.push(`  ok    Pins agree with stack.json${t.notes.some((n) => n.includes('not there yet')) ? ' in the files that exist so far' : ''}.`);
  }
  const errors = result.templates.reduce((n, t) => n + t.errors.length, 0);
  lines.push('', errors ? `${errors} pin problem${errors === 1 ? '' : 's'}.` : 'No pin problems.');
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  const { root, rest } = takeRoot(argv);
  if (rest.length) {
    process.stderr.write(`Unknown option ${rest[0]}.\nUsage: node tools/check-pins.mjs [--root <dir>]\n`);
    return 2;
  }
  let result;
  try {
    result = checkPins(root);
  } catch (err) {
    process.stderr.write(`Pin check could not run: ${err.message}\n`);
    return 1;
  }
  process.stdout.write(renderReport(result));
  return result.templates.some((t) => t.errors.length) ? 1 : 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exitCode = main();

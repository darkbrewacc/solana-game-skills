#!/usr/bin/env node
// check-client-deps.mjs: the client dependency tree of a template or game has no
// @solana/web3.js 1.x, no @anchor-lang/core, nothing from the stack.json avoid list and no
// known-compromised version (SPEC.md section 9, item 5).
//
//   node tools/check-client-deps.mjs [<template or game folder>] [--require-lock] [--root <repo>]
//
// It reads package-lock.json and, when present, every installed package.json under
// node_modules. The default folder is skills/solana-game/templates/turn-duel.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { avoidTargets, readJson, specMajor, stackPath, takeRoot, toPosix } from './lib/common.mjs';

function nameFromPath(key) {
  const i = key.lastIndexOf('node_modules/');
  return i >= 0 ? key.slice(i + 'node_modules/'.length) : key;
}

/** Every package in a lockfile (v1, v2 or v3) as { path, name, version }. */
export function lockPackages(lock) {
  if (lock && lock.packages) {
    return Object.entries(lock.packages)
      .filter(([key, value]) => key.includes('node_modules/') && value && !value.link)
      .map(([key, value]) => ({ path: key, name: value.name || nameFromPath(key), version: value.version || null }));
  }
  const out = [];
  const walk = (deps, prefix) => {
    for (const [name, value] of Object.entries(deps || {})) {
      const p = `${prefix}node_modules/${name}`;
      out.push({ path: p, name, version: (value && value.version) || null });
      walk(value && value.dependencies, `${p}/`);
    }
  };
  walk(lock && lock.dependencies, '');
  return out;
}

/** Every installed package under node_modules as { path, name, version }. */
export function installedPackages(dir) {
  const out = [];
  const visitPackage = (pkgDir) => {
    let pj = null;
    try {
      pj = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
    } catch {
      pj = null;
    }
    if (pj && pj.name) out.push({ path: toPosix(path.relative(dir, pkgDir)), name: pj.name, version: pj.version || null });
    const nested = path.join(pkgDir, 'node_modules');
    if (fs.existsSync(nested)) visitModules(nested);
  };
  const visitModules = (nm) => {
    let entries;
    try {
      entries = fs.readdirSync(nm, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || !entry.isDirectory()) continue;
      if (entry.name.startsWith('@')) {
        let scoped = [];
        try {
          scoped = fs.readdirSync(path.join(nm, entry.name), { withFileTypes: true });
        } catch {
          scoped = [];
        }
        for (const sub of scoped) if (sub.isDirectory()) visitPackage(path.join(nm, entry.name, sub.name));
      } else {
        visitPackage(path.join(nm, entry.name));
      }
    }
  };
  visitModules(path.join(dir, 'node_modules'));
  return out;
}

/** Problems for one package list. */
export function findBadPackages(packages, stack) {
  const problems = [];
  const targets = avoidTargets(stack).filter((t) => !t.installers || t.installers.includes('npm'));
  const compromised = stack.knownCompromised || [];
  for (const pkg of packages) {
    const name = String(pkg.name).toLowerCase();
    const major = specMajor(pkg.version);
    const reasons = [];
    if (name === '@solana/web3.js' && major === 1) reasons.push('@solana/web3.js 1.x is not allowed in client code (stack.json clientRule)');
    if (name === '@anchor-lang/core') reasons.push('@anchor-lang/core is not allowed in client code; use the Codama kit client (SPEC.md section 9)');
    for (const t of targets) {
      if (t.name !== name || name === '@solana/web3.js' || name === '@anchor-lang/core') continue; // covered above
      if (t.major !== null && t.major !== undefined && t.major !== major) continue;
      reasons.push(`on the stack.json avoid list ("${t.entry.name}": ${t.entry.why})`);
    }
    for (const bad of compromised) {
      if (bad.package.toLowerCase() === name && (bad.versions || []).includes(pkg.version)) reasons.push(`a known-compromised version (${bad.why})`);
    }
    if (reasons.length) problems.push({ ...pkg, reasons });
  }
  return problems;
}

/** Which lockfile entries depend on `name`. */
function requiredBy(lock, name) {
  if (!lock || !lock.packages) return [];
  const out = [];
  for (const [key, value] of Object.entries(lock.packages)) {
    if (!value) continue;
    const sections = [value.dependencies, value.optionalDependencies, value.peerDependencies, value.devDependencies];
    if (sections.some((s) => s && Object.prototype.hasOwnProperty.call(s, name))) out.push(key === '' ? 'the project itself' : nameFromPath(key));
  }
  return [...new Set(out)].sort();
}

/**
 * Check a folder. Returns { checkedLock, checkedInstalled, problems, notes }.
 */
export function checkClientDeps(dir, stack, { requireLock = false } = {}) {
  const notes = [];
  const problems = [];
  const lockFile = path.join(dir, 'package-lock.json');
  let lock = null;
  let lockCount = 0;
  if (fs.existsSync(lockFile)) {
    lock = readJson(lockFile);
    const pkgs = lockPackages(lock);
    lockCount = pkgs.length;
    for (const p of findBadPackages(pkgs, stack)) problems.push({ ...p, source: 'package-lock.json', requiredBy: requiredBy(lock, p.name) });
  } else if (requireLock) {
    problems.push({ path: 'package-lock.json', name: 'package-lock.json', version: null, source: 'folder', reasons: ['package-lock.json is missing, so the dependency tree cannot be checked'], requiredBy: [] });
  } else {
    notes.push('No package-lock.json here yet.');
  }
  let installedCount = 0;
  if (fs.existsSync(path.join(dir, 'node_modules'))) {
    const pkgs = installedPackages(dir);
    installedCount = pkgs.length;
    for (const p of findBadPackages(pkgs, stack)) {
      if (!problems.some((q) => q.source === 'package-lock.json' && q.path === p.path)) problems.push({ ...p, source: 'node_modules', requiredBy: requiredBy(lock, p.name) });
    }
  }
  return { checkedLock: lockCount, checkedInstalled: installedCount, hasLock: !!lock, problems, notes };
}

export function renderReport(dir, result) {
  const lines = [`Client dependency check: ${dir}`];
  const parts = [];
  if (result.hasLock) parts.push(`${result.checkedLock} packages in package-lock.json`);
  if (result.checkedInstalled) parts.push(`${result.checkedInstalled} installed packages in node_modules`);
  lines.push(parts.length ? `Checked ${parts.join(' and ')}.` : 'There was nothing to check.');
  for (const note of result.notes) lines.push(note);
  if (!result.problems.length) {
    if (parts.length) lines.push('No @solana/web3.js 1.x, no @anchor-lang/core, nothing on the avoid list and no known-compromised versions.');
    return `${lines.join('\n')}\n`;
  }
  lines.push('', 'Problems:');
  for (const p of result.problems) {
    lines.push(`  ${p.name}${p.version ? `@${p.version}` : ''} at ${p.path} (${p.source})`);
    for (const r of p.reasons) lines.push(`    - ${r}`);
    if (p.requiredBy && p.requiredBy.length) lines.push(`    - required by: ${p.requiredBy.join(', ')}`);
  }
  lines.push('', `${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}.`);
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2)) {
  const { root, rest } = takeRoot(argv);
  const requireLock = rest.includes('--require-lock');
  const positional = rest.filter((a) => !a.startsWith('--'));
  const unknown = rest.filter((a) => a.startsWith('--') && a !== '--require-lock');
  if (unknown.length || positional.length > 1) {
    process.stderr.write('Usage: node tools/check-client-deps.mjs [<folder>] [--require-lock] [--root <repo>]\n');
    return 2;
  }
  const dir = path.resolve(positional[0] || path.join(root, 'skills', 'solana-game', 'templates', 'turn-duel'));
  if (!fs.existsSync(path.join(dir, 'package.json'))) {
    if (requireLock) {
      process.stderr.write(`${dir} has no package.json.\n`);
      return 1;
    }
    process.stdout.write(`Client dependency check: ${dir} has no package.json yet. Skipping.\n`);
    return 0;
  }
  let stack;
  try {
    stack = readJson(stackPath(root));
  } catch (err) {
    process.stderr.write(`Could not read skills/solana-game/stack.json: ${err.message}\n`);
    return 1;
  }
  const result = checkClientDeps(dir, stack, { requireLock });
  process.stdout.write(renderReport(dir, result));
  return result.problems.length ? 1 : 0;
}

const invokedDirectly = process.argv[1] && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
if (invokedDirectly) process.exitCode = main();

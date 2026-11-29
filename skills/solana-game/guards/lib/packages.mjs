// Matching install commands against guards/data/packages.json.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { positionals, flagValues } from './chain.mjs';
import { NPM_INSTALL } from './analyze.mjs';
import { readJsonFile, readTextFile, isFile } from './fsutil.mjs';

let RULES = null;
export function packageRules() {
  if (!RULES) RULES = JSON.parse(readFileSync(new URL('../data/packages.json', import.meta.url), 'utf8'));
  return RULES;
}

// 'name@1.2.3', '@scope/name@^1', 'alias@npm:real@1' -> { name, version }
export function parseNpmSpec(spec) {
  let s = String(spec || '').trim();
  if (!s || s.includes('\u0001')) return null;
  const alias = s.match(/^(@?[^@]+)@npm:(.+)$/);
  if (alias) s = alias[2];
  if (s.startsWith('npm:')) s = s.slice(4);
  // a registry tarball URL names the package and version too
  const tgz = s.match(/^https?:\/\/registry\.(?:npmjs\.org|yarnpkg\.com|npmmirror\.com)\/(@[^/]+\/[^/]+|[^/@]+)\/-\/[^/]*?-(\d[^/]*?)\.tgz$/i);
  if (tgz) return { name: tgz[1].toLowerCase(), version: tgz[2] };
  if (/^(git\+|git:|github:|gitlab:|bitbucket:|https?:|file:|link:|workspace:|portal:|patch:|\.|\/|~)/i.test(s)) return null;
  let name = s;
  let version = null;
  const at = s.startsWith('@') ? s.indexOf('@', 1) : s.indexOf('@');
  if (at > 0) { name = s.slice(0, at); version = s.slice(at + 1) || null; }
  if (!name.startsWith('@') && name.includes('/')) return null; // github shorthand
  return { name: name.toLowerCase(), version };
}

export function parseCrateSpec(spec, versionFlag) {
  const s = String(spec || '').trim();
  if (!s || s.startsWith('-') || s.includes('\u0001')) return null;
  const at = s.indexOf('@');
  return at > 0 ? { name: s.slice(0, at).toLowerCase(), version: s.slice(at + 1) } : { name: s.toLowerCase(), version: versionFlag || null };
}

function cleanVersion(v) {
  return String(v || '').trim().replace(/^[=v]+/, '');
}

function mayBeMajor(version, major) {
  return String(version).split('||').some((alt) => {
    const m = alt.trim().match(/^[\^~=v<>\s]*(\d+)/);
    return m ? Number(m[1]) === major : false;
  });
}

export function matchRule(rule, spec) {
  if (!spec || rule.name !== spec.name) return false;
  if (rule.versions) return !!spec.version && rule.versions.includes(cleanVersion(spec.version));
  if (!rule.range || rule.range === '*') return true;
  const m = String(rule.range).match(/^(\d+)\.x$/);
  if (!m) return true;
  const v = spec.version;
  if (!v || v === 'latest' || v === '*' || v === 'x') return rule.unversioned === 'deny';
  return mayBeMajor(v, Number(m[1]));
}

export function findNpmRule(spec) {
  const rules = packageRules().npm;
  return rules.find((r) => r.kind === 'compromised' && matchRule(r, spec)) || rules.find((r) => matchRule(r, spec)) || null;
}

export function findCrateRule(spec) {
  return packageRules().crates.find((r) => matchRule(r, spec)) || null;
}

export function findBrewRule(name) {
  const n = String(name || '').toLowerCase().replace(/^homebrew\/core\//, '').replace(/@.*$/, '');
  return packageRules().brew.find((r) => r.name === n) || null;
}

const NPM_VALUE_OPTS = ['--prefix', '-w', '--workspace', '--registry', '--cache', '--userconfig', '--loglevel', '--tag', '--omit', '--include', '--install-strategy', '--save-prefix', '--otp'];

function initializerPackage(arg) {
  // npm init foo -> create-foo; npm init @scope -> @scope/create; npm init @scope/foo -> @scope/create-foo
  const spec = parseNpmSpec(arg);
  if (!spec) return null;
  let name;
  if (spec.name.startsWith('@')) {
    const [scope, rest] = spec.name.split('/');
    name = rest ? `${scope}/create-${rest}` : `${scope}/create`;
  } else name = spec.name.startsWith('create-') ? spec.name : `create-${spec.name}`;
  return { name, version: spec.version };
}

// Everything an analysed command would install or fetch:
// [{ ecosystem: 'npm'|'crate'|'brew', spec, raw }]
export function installsOf(rec) {
  const out = [];
  const argv = rec.argv || [];
  const name = rec.name;
  const npmSpecs = (list) => { for (const a of list) { const s = parseNpmSpec(a); if (s) out.push({ ecosystem: 'npm', spec: s, raw: a }); } };
  if (rec.runner) {
    if (rec.runnerSpec) npmSpecs([rec.runnerSpec]);
    npmSpecs(rec.runnerPackages || []);
  }
  if (!argv.length) return out;
  const pos = positionals(argv, NPM_VALUE_OPTS);
  const sub = pos[0];
  if (name === 'npm') {
    if (NPM_INSTALL.has(sub)) npmSpecs(pos.slice(1));
    if (sub === 'init' || sub === 'create' || sub === 'innit') { const p = pos[1] && initializerPackage(pos[1]); if (p) out.push({ ecosystem: 'npm', spec: p, raw: pos[1] }); }
  } else if (name === 'pnpm') {
    if (['add', 'install', 'i', 'update', 'up', 'upgrade'].includes(sub)) npmSpecs(pos.slice(1));
    if (sub === 'create') { const p = pos[1] && initializerPackage(pos[1]); if (p) out.push({ ecosystem: 'npm', spec: p, raw: pos[1] }); }
  } else if (name === 'yarn') {
    if (sub === 'add') npmSpecs(pos.slice(1));
    if (sub === 'global' && pos[1] === 'add') npmSpecs(pos.slice(2));
    if (sub === 'create') { const p = pos[1] && initializerPackage(pos[1]); if (p) out.push({ ecosystem: 'npm', spec: p, raw: pos[1] }); }
  } else if (name === 'bun') {
    if (['add', 'a', 'install', 'i', 'update'].includes(sub)) npmSpecs(pos.slice(1));
    if (sub === 'create' || sub === 'c') { const p = pos[1] && initializerPackage(pos[1]); if (p) out.push({ ecosystem: 'npm', spec: p, raw: pos[1] }); }
  } else if (name === 'deno') {
    if (['add', 'install', 'i'].includes(sub)) npmSpecs(pos.slice(1).filter((a) => a.startsWith('npm:')));
  } else if (name === 'cargo') {
    if (['add', 'install', 'binstall'].includes(sub)) {
      const ver = flagValues(argv, ['--version', '--vers'])[0];
      for (const a of positionals(argv, ['--version', '--vers', '--git', '--branch', '--tag', '--rev', '--path', '--root', '--registry', '--index', '--features', '-F', '--target', '-p', '--package', '--rename', '--manifest-path', '-j', '--jobs', '--profile', '--target-dir']).slice(1)) {
        const s = parseCrateSpec(a, ver);
        if (s) out.push({ ecosystem: 'crate', spec: s, raw: a });
      }
    }
  } else if (name === 'brew') {
    if (['install', 'reinstall', 'upgrade'].includes(sub)) for (const a of pos.slice(1)) out.push({ ecosystem: 'brew', spec: { name: a.toLowerCase() }, raw: a });
  }
  return out;
}

// For a bare `npm install` / `npm ci`: what package.json and the lockfile would bring in.
export function manifestInstalls(dir) {
  const out = [];
  const pkg = readJsonFile(path.join(dir, 'package.json'), 2 * 1024 * 1024);
  if (pkg) {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [n, v] of Object.entries(pkg[field] || {})) {
        const s = parseNpmSpec(typeof v === 'string' && v.startsWith('npm:') ? v.slice(4) : `${n}@${v}`);
        if (s) out.push({ ecosystem: 'npm', spec: s, raw: `${n} ${v} (package.json ${field})` });
      }
    }
  }
  const compromised = packageRules().npm.filter((r) => r.kind === 'compromised');
  const lockfiles = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'];
  for (const lf of lockfiles) {
    const p = path.join(dir, lf);
    if (!isFile(p)) continue;
    const text = readTextFile(p, 32 * 1024 * 1024);
    if (!text) continue;
    for (const rule of compromised) {
      for (const v of rule.versions) {
        const esc = rule.name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
        const vv = v.replace(/\./g, '\\.');
        const re = lf.endsWith('.json')
          ? new RegExp(`"node_modules/(?:[^"]*/node_modules/)?${esc}"\\s*:\\s*\\{[^}]*?"version"\\s*:\\s*"${vv}"`)
          : new RegExp(`${esc}[@/:'" ]+(?:npm:)?${vv}(?![0-9])`);
        if (re.test(text)) out.push({ ecosystem: 'npm', spec: { name: rule.name, version: v }, raw: `${rule.name}@${v} (${lf})` });
      }
    }
  }
  return out;
}

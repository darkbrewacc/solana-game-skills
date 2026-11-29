// supply-chain-guard (PreToolUse: Bash, Monitor, MCP command tools)
// Refuses to install packages from stack.json's knownCompromised and avoid
// lists (exact names in guards/data/packages.json): npm/pnpm/yarn/bun add,
// npx/dlx/create runners, cargo add/install and brew install. A bare
// `npm install`/`npm ci` is checked against package.json and the lockfile.
// Everything else is allowed, to keep the noise low.
import path from 'node:path';
import { runGuard } from './lib/io.mjs';
import { analyzeCommands, unknownSensitiveReason } from './lib/context.mjs';
import { installsOf, manifestInstalls, findNpmRule, findCrateRule, findBrewRule } from './lib/packages.mjs';
import { positionals } from './lib/chain.mjs';
import { isFile } from './lib/fsutil.mjs';

function ruleFor(inst) {
  if (inst.ecosystem === 'npm') return findNpmRule(inst.spec);
  if (inst.ecosystem === 'crate') return findCrateRule(inst.spec);
  if (inst.ecosystem === 'brew') return findBrewRule(inst.spec.name);
  return null;
}

function describe(inst, rule, fromManifest) {
  const what = inst.ecosystem === 'brew' ? `Homebrew's ${inst.spec.name}` : `${inst.spec.name}${inst.spec.version ? `@${inst.spec.version}` : ''}`;
  const where = fromManifest ? ` (${inst.raw.replace(/^[^(]*\(/, '').replace(/\)$/, '')})` : '';
  if (rule.kind === 'compromised') return `${what}${where} is a known-compromised release: ${rule.why} Never install it. ${rule.instead}`;
  return `${what}${where} is on this package's avoid list: ${rule.why} ${rule.instead} (The list comes from stack.json.)`;
}

function bareInstallDir(rec) {
  const pos = positionals(rec.argv, ['--prefix', '-C', '--dir', '--cwd', '-w', '--workspace', '--filter', '-F']);
  const sub = pos[0];
  const bare = (rec.name === 'npm' && ['install', 'i', 'in', 'ci', 'clean-install', 'install-clean-test', 'cit', 'install-test', 'it'].includes(sub) && pos.length === 1)
    || (rec.name === 'pnpm' && ['install', 'i'].includes(sub) && pos.length === 1)
    || (rec.name === 'yarn' && (sub === undefined || (sub === 'install' && pos.length === 1)))
    || (rec.name === 'bun' && ['install', 'i'].includes(sub) && pos.length === 1);
  if (!bare) return null;
  let dir = rec.pmArgs && rec.pmArgs.dir ? rec.pmArgs.dir : rec.cwd;
  for (let i = 0; i < 64 && dir; i++) {
    if (isFile(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}

runGuard('supply-chain-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'supply-chain-guard'); if (why) return ctx.deny(why); }
  for (const a of analyses) {
    for (const rec of a.records) {
      for (const inst of installsOf(rec)) {
        const rule = ruleFor(inst);
        if (rule) return ctx.deny(describe(inst, rule, false));
      }
      const dir = bareInstallDir(rec);
      if (dir) {
        for (const inst of manifestInstalls(dir)) {
          const rule = ruleFor(inst);
          if (rule) return ctx.deny(describe(inst, rule, true));
        }
      }
    }
  }
  return 0;
});

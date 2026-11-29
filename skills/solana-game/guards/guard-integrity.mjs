// guard-integrity (PreToolUse: Edit, Write, MultiEdit, NotebookEdit, Bash, MCP tools)
// Claude cannot quietly loosen its own guards. Inside a game it blocks
// changing, moving or deleting:
//   .claude/settings*.json, .githooks/**, scripts/guard/**, scripts/mainnet/**,
//   .solana-game/lock.json (guard fingerprints), .solana-game/last-check.json
//   (only `npm run check` writes it), .git/config, the game's own Claude
//   skills, commands and agents (.claude/skills|commands|agents, which could
//   run unchecked shell commands), scripts/check.mjs, scripts/scan.mjs and
//   scripts/lib/game.mjs (what the done check and the pre-commit scan rely
//   on), and `git config core.hooksPath` changes that switch the scan off.
// Everywhere it blocks switching the guards off from Claude's side: user
// settings that set disableAllHooks or turn the solana-games plugin off, and
// `claude plugin disable|uninstall solana-games`.
// Everywhere it also protects the guard code itself (this folder, and the
// plugin's hooks when CLAUDE_PLUGIN_ROOT is set) and ~/.config/solana-games/.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync } from 'node:fs';
import { runGuard } from './lib/io.mjs';
import { fileTargets, analyzeCommands, gameRootsForCall, unknownSensitiveReason } from './lib/context.mjs';
import { effectsOf, effectTouches, patchTargets } from './lib/effects.mjs';
import { trustedScriptFile } from './lib/analyze.mjs';
import { isInside, realish, findGameRoot, resolveFrom, safeReadText, toPosix } from './lib/fsutil.mjs';
import { looksSensitive } from './lib/sensitive.mjs';

const GUARD_DIR = path.dirname(fileURLToPath(import.meta.url));
const WRITE_API = /(write|append|unlink|\brm\b|rmSync|rmdir|rename|copy|\bcp\b|truncate|chmod|symlink|\blink\b|remove|replace|open\s*\([^)]*['"][wa+]|shutil|os\.remove|\.write_text|\.write_bytes|\.unlink)/i;

function protectedItems(roots, home) {
  const items = [];
  for (const R of roots) {
    const claudeDir = path.join(R, '.claude');
    const settings = new Set(['settings.json', 'settings.local.json']);
    try { for (const f of readdirSync(claudeDir)) if (/^settings.*\.json$/.test(f)) settings.add(f); } catch { /* no folder */ }
    for (const f of settings) items.push({ path: path.join(claudeDir, f), dir: false, label: `the game's Claude settings (.claude/${f})` });
    items.push({ path: path.join(R, '.githooks'), dir: true, label: "the game's git hooks (.githooks/)" });
    items.push({ path: path.join(R, 'scripts', 'guard'), dir: true, label: "the game's guard scripts (scripts/guard/)" });
    items.push({ path: path.join(R, 'scripts', 'mainnet'), dir: true, label: 'the human-only mainnet scripts (scripts/mainnet/)' });
    items.push({ path: path.join(R, '.solana-game', 'lock.json'), dir: false, label: 'the guard fingerprints (.solana-game/lock.json)', note: "Only the package's own scripts update it." });
    items.push({ path: path.join(R, '.solana-game', 'last-check.json'), dir: false, label: 'the last check result (.solana-game/last-check.json)', note: 'Only `npm run check` writes it: run the check instead.' });
    items.push({ path: path.join(R, '.git', 'config'), dir: false, label: "the game's git settings (.git/config), which keep the pre-commit scan on" });
    for (const d of ['skills', 'commands', 'agents']) items.push({ path: path.join(claudeDir, d), dir: true, label: `the game's Claude ${d} (.claude/${d}/), which can run shell commands without the guards seeing them` });
    items.push({ path: path.join(R, 'scripts', 'check.mjs'), dir: false, label: 'the game check (scripts/check.mjs), the only writer of last-check.json' });
    items.push({ path: path.join(R, 'scripts', 'scan.mjs'), dir: false, label: 'the secret scan (scripts/scan.mjs) that the pre-commit hook runs' });
    items.push({ path: path.join(R, 'scripts', 'lib', 'game.mjs'), dir: false, label: 'the shared script helpers (scripts/lib/game.mjs) that the check and the scan use' });
  }
  items.push({ path: GUARD_DIR, dir: true, label: 'the solana-games guard code' });
  if (process.env.CLAUDE_PLUGIN_ROOT) {
    items.push({ path: path.join(process.env.CLAUDE_PLUGIN_ROOT, 'hooks'), dir: true, label: 'the solana-games plugin hooks' });
    items.push({ path: path.join(process.env.CLAUDE_PLUGIN_ROOT, 'skills', 'solana-game', 'guards'), dir: true, label: 'the solana-games guard code' });
  }
  items.push({ path: path.join(home, '.config', 'solana-games'), dir: true, label: 'the guard settings in ~/.config/solana-games/ (where the guards find Node.js)' });
  return items;
}

// User-level switches that would turn every guard off.
const KILL_TEXT = /"disableAllHooks"\s*:\s*true|"solana-games@[^"]*"\s*:\s*false|"disableSkillShellExecution"\s*:\s*false/;
const KILL_MSG = "That would switch off the solana-games guards (disableAllHooks, or turning the plugin off). Claude doesn't change that. If the human wants it, they can do it themselves with /config, /plugin or their own editor.";
function userSettingsFile(p, home) {
  const dir = path.join(home, '.claude');
  return path.dirname(p) === dir && /^settings(\.local)?\.json$/.test(path.basename(p));
}
function newText(f) {
  if (typeof f.content === 'string') return f.content;
  return (f.edits || []).map((e) => e.new).join('\n');
}

// Does the game's .prettierignore leave this path out? (Only prettier's ignore file is read.)
function formatterIgnores(tool, roots, p) {
  if (tool !== 'prettier') return false;
  for (const R of roots) {
    const [pp, RR] = isInside(p, R) ? [p, R] : [realish(p), realish(R)];
    if (!isInside(pp, RR)) continue;
    const text = safeReadText(path.join(R, '.prettierignore'), 64 * 1024) || '';
    const rel = toPosix(path.relative(RR, pp));
    if (rel === '.git' || rel.startsWith('.git/')) return true; // prettier never touches .git
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim().replace(/^\//, '').replace(/\/\*\*$/, '').replace(/\/$/, '');
      if (line && !line.startsWith('#') && !line.startsWith('!') && (rel === line || rel.startsWith(`${line}/`))) return true;
    }
  }
  return false;
}

function message(item) {
  return `${item.label} is part of the safety setup, so Claude can't change, move or delete it.${item.note ? ` ${item.note}` : ''} If a guard is in the way, explain the problem to the human; they can change it themselves in their own editor.`;
}

function hitDirect(p, items) {
  if (!p) return null;
  const forms = [p, realish(p)];
  for (const it of items) {
    const targets = [it.path, realish(it.path)];
    for (const f of forms) for (const t of targets) if (it.dir ? isInside(f, t) : f === t) return it;
  }
  return null;
}

function relForms(item, roots, home) {
  const out = [item.path];
  for (const R of roots) if (isInside(item.path, R)) out.push(toPosix(path.relative(R, item.path)));
  if (isInside(item.path, home)) out.push(`~/${toPosix(path.relative(home, item.path))}`);
  return out.filter((s) => s && s.length > 6);
}

runGuard('guard-integrity', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  const files = fileTargets(toolName, toolInput, cwd).filter((f) => f.kind === 'write' || f.kind === 'delete');
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'guard-integrity'); if (why) return ctx.deny(why); }
  const roots = gameRootsForCall({ cwd, files, analyses, home });
  const items = protectedItems(roots, home);

  for (const f of files) {
    const it = hitDirect(f.path, items);
    if (it) return ctx.deny(message(it));
    if (f.kind === 'write' && (userSettingsFile(f.path, home) || userSettingsFile(realish(f.path), home)) && KILL_TEXT.test(newText(f))) return ctx.deny(KILL_MSG);
  }

  for (const a of analyses) {
    if (a.truncated && looksSensitive(a.command, 'guard-integrity')) return ctx.deny('That command is too long or nested for the guard-integrity check to follow, and it mentions guard or settings files. Split it into smaller commands.');
    if (/\.claude\/settings(\.local)?\.json/.test(a.command) && /disableAllHooks|solana-games@|disableSkillShellExecution/.test(a.command)) return ctx.deny(KILL_MSG);
    for (const rec of a.records) {
      if (rec.name === 'claude' && /^(plugin|plugins)$/.test(rec.argv[1] || '') && /^(disable|uninstall|remove|rm)$/.test(rec.argv[2] || '') && rec.argv.slice(3).some((x) => /^solana-games(@|$)/.test(x))) return ctx.deny(KILL_MSG);
      for (const e of effectsOf(rec, home)) {
        if (e.kind === 'git-config') {
          const hp = String(e.value || '').replace(/^\.\/+/, '').replace(/\/+$/, '');
          if (e.key === 'core.hookspath' && (e.unset || hp !== '.githooks')) {
            const inGame = !!findGameRoot(rec.cwd) || roots.length > 0;
            if (inGame) return ctx.deny("Changing git's core.hooksPath would switch off the game's pre-commit secret scan. Leave it set to .githooks (`git config core.hooksPath .githooks`).");
          }
          continue;
        }
        if (e.kind === 'patch-file') {
          const text = safeReadText(e.path, 1024 * 1024);
          for (const t of patchTargets(text)) {
            const it = hitDirect(resolveFrom(e.cwd || rec.cwd, t, home), items);
            if (it) return ctx.deny(message(it));
          }
          continue;
        }
        if (e.kind !== 'write' && e.kind !== 'delete') continue;
        for (const it of items) {
          if (!effectTouches(e, it.path, it.dir)) continue;
          if (e.formatter && e.path && (isInside(it.path, e.path) || isInside(realish(it.path), realish(e.path))) && realish(e.path) !== realish(it.path)) {
            // A formatter run over a whole folder: fine when its ignore file leaves this path out.
            if (formatterIgnores(e.formatter, roots, it.path)) continue;
            return ctx.deny(`${message(it)} Running ${e.formatter} over the whole folder would rewrite it. Run it on the folders you changed instead (for example \`${e.formatter} --write src\`), or list the safety files in .prettierignore (the starter game ships one).`);
          }
          return ctx.deny(message(it));
        }
      }
      for (const f of [rec.scriptFile, ...(rec.preloadFiles || [])]) {
        if (!f || trustedScriptFile(f)) continue;
        const text = f === rec.scriptFile && typeof rec.scriptText === 'string' ? rec.scriptText : safeReadText(f, 512 * 1024);
        if (text && WRITE_API.test(text)) for (const it of items) if (relForms(it, roots, home).some((s) => text.includes(s))) return ctx.deny(message(it));
      }
      if (rec.inlineCode && WRITE_API.test(rec.inlineCode.code)) {
        for (const it of items) {
          if (relForms(it, roots, home).some((s) => rec.inlineCode.code.includes(s))) return ctx.deny(message(it));
        }
      }
    }
  }
  return 0;
});

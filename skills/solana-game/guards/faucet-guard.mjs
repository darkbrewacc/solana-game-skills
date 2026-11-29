// faucet-guard (PreToolUse: WebFetch, Bash, Monitor, MCP tools)
// faucet.solana.com says AI agents should not use it (checked 2026-11-29, per
// stack.json), so no tool call may fetch, open or script it. Writing the
// address into notes or docs is fine; opening it is the human's job.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGuard } from './lib/io.mjs';
import { analyzeCommands, stringLeaves, isMcp, unknownSensitiveReason } from './lib/context.mjs';
import { safeReadText, findGameRoot, isInside } from './lib/fsutil.mjs';

const GUARD_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.join(GUARD_DIR, '..', '..');

// The package's own scripts and the game's scripts/ mention the faucet only to refuse it or to
// print it for the human, so running them is not faucet use (key-guard trusts the same files).
function trustedScript(file) {
  if (!file) return false;
  const root = findGameRoot(file);
  if (root && isInside(file, path.join(root, 'scripts'))) return true;
  const bases = [process.env.CLAUDE_PLUGIN_ROOT ? path.join(process.env.CLAUDE_PLUGIN_ROOT, 'skills') : null, findGameRoot(GUARD_DIR) ? null : SKILLS_DIR].filter(Boolean);
  return bases.some((base) => {
    const rel = path.relative(base, file).split(path.sep);
    return rel.length >= 3 && rel[0] !== '..' && rel[1] === 'scripts';
  });
}

// In other script files, a mention counts only outside comments, and not on a line that just
// prints, throws or compares the address (a refusal check).
const REFUSAL_LINE = /console\.\w+\(|\bprint\(|\becho\b|\bthrow\b|Error\(|[!=]==|endsWith\(|startsWith\(|includes\(|\.test\(/;
function scriptUsesFaucet(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1').replace(/^\s*#.*$/gm, '');
  return code.split('\n').some((line) => FAUCET.test(line) && !REFUSAL_LINE.test(line));
}

const FAUCET = /(^|[^a-z0-9-])faucet\.solana\.com/i;
const TEXT_ONLY = new Set(['echo', 'printf', 'cat', 'tee', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'tr', 'column', 'fold', 'fmt', 'nl', 'less', 'more', 'diff', 'true', ':', 'test', '[', 'jq', 'yq', 'git', 'printenv', 'comm', 'paste']);
const MSG = 'faucet.solana.com asks AI agents not to use it, so Claude never opens, fetches or scripts it. Other ways to get test SOL: the local test chain (unlimited fake SOL), one devnet airdrop with `npm run fund:devnet`, devnet-pow after asking the human, or the human opens the faucet in their own browser.';

// awk only prints, unless its program calls system() or pipes to or from a command.
const AWK = new Set(['awk', 'gawk', 'mawk', 'nawk']);
function awkRuns(rec) {
  return rec.argv.slice(1).some((a) => /system\s*\(|\|\s*getline|print[^;]*\|\s*"/.test(a));
}

function mentions(rec) {
  if (rec.argv.some((a) => FAUCET.test(a))) return true;
  if ((rec.redirects || []).some((r) => r.target && FAUCET.test(r.target))) return true;
  if (rec.inlineCode && FAUCET.test(rec.inlineCode.code)) return true;
  if (rec.scriptFile && !trustedScript(rec.scriptFile)) {
    const text = typeof rec.scriptText === 'string' ? rec.scriptText : safeReadText(rec.scriptFile, 512 * 1024);
    if (text && scriptUsesFaucet(text)) return true;
  }
  return false;
}

runGuard('faucet-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  if (toolName === 'WebFetch') {
    const url = typeof toolInput.url === 'string' ? toolInput.url : '';
    if (FAUCET.test(url)) return ctx.deny(MSG);
    return 0;
  }
  if (toolInput && toolInput.ws && typeof toolInput.ws.url === 'string' && FAUCET.test(toolInput.ws.url)) return ctx.deny(MSG);
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'faucet-guard'); if (why) return ctx.deny(why); }
  for (const a of analyses) {
    const groups = new Map();
    for (const rec of a.records) {
      const key = rec.pipe ? rec.pipe.id : Symbol('single');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(rec);
    }
    for (const group of groups.values()) {
      const named = group.some(mentions);
      if (!named) continue;
      if (group.some((r) => r.name && !TEXT_ONLY.has(r.name) && !(AWK.has(r.name) && !awkRuns(r)))) return ctx.deny(MSG);
    }
  }
  if (isMcp(toolName)) {
    const commandKeys = new Set(analyses.map((x) => x.key).filter(Boolean));
    for (const leaf of stringLeaves(toolInput)) {
      if (commandKeys.has(leaf.key) || /^(_feedback\w*|_model)$/.test(leaf.key)) continue;
      if (FAUCET.test(leaf.value)) return ctx.deny(MSG);
    }
  }
  return 0;
});

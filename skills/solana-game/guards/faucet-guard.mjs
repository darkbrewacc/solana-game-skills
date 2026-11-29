// faucet-guard (PreToolUse: WebFetch, Bash, Monitor, MCP tools)
// faucet.solana.com says AI agents should not use it (checked 2026-11-29, per
// stack.json), so no tool call may fetch, open or script it. Writing the
// address into notes or docs is fine; opening it is the human's job.
import { runGuard } from './lib/io.mjs';
import { analyzeCommands, stringLeaves, isMcp, unknownSensitiveReason } from './lib/context.mjs';
import { safeReadText } from './lib/fsutil.mjs';

const FAUCET = /(^|[^a-z0-9-])faucet\.solana\.com/i;
const TEXT_ONLY = new Set(['echo', 'printf', 'cat', 'tee', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'sed', 'awk', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'tr', 'column', 'fold', 'fmt', 'nl', 'less', 'more', 'diff', 'true', ':', 'test', '[', 'jq', 'yq', 'git', 'printenv', 'comm', 'paste']);
const MSG = 'faucet.solana.com asks AI agents not to use it, so Claude never opens, fetches or scripts it. Other ways to get test SOL: the local test chain (unlimited fake SOL), one devnet airdrop with `npm run fund:devnet`, devnet-pow after asking the human, or the human opens the faucet in their own browser.';

function mentions(rec) {
  if (rec.argv.some((a) => FAUCET.test(a))) return true;
  if ((rec.redirects || []).some((r) => r.target && FAUCET.test(r.target))) return true;
  if (rec.inlineCode && FAUCET.test(rec.inlineCode.code)) return true;
  if (rec.scriptFile) {
    const text = typeof rec.scriptText === 'string' ? rec.scriptText : safeReadText(rec.scriptFile, 512 * 1024);
    if (text && FAUCET.test(text)) return true;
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
      if (group.some((r) => r.name && !TEXT_ONLY.has(r.name))) return ctx.deny(MSG);
    }
  }
  if (isMcp(toolName)) {
    const commandKeys = new Set(analyses.map((x) => x.key).filter(Boolean));
    for (const leaf of stringLeaves(toolInput)) {
      if (commandKeys.has(leaf.key) || /^(_feedback\w*|_model|description|title)$/.test(leaf.key)) continue;
      if (FAUCET.test(leaf.value)) return ctx.deny(MSG);
    }
  }
  return 0;
});

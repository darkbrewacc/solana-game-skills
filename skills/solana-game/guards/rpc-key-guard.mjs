// rpc-key-guard (PreToolUse: Write, Edit, MultiEdit, NotebookEdit, Bash, MCP tools)
// An RPC URL with an API key in it must never reach the browser, where every
// player can read it:
//  - anywhere: no keyed RPC URL in a public variable (VITE_, NEXT_PUBLIC_,
//    EXPO_PUBLIC_, PUBLIC_, REACT_APP_, NUXT_PUBLIC_, VUE_APP_, GATSBY_);
//  - inside a game: no keyed RPC URL in client files (src/, public/,
//    index.html, front-end config). Server folders and non-public .env
//    variables are fine: that is where the key belongs, behind an RPC proxy.
import path from 'node:path';
import { runGuard } from './lib/io.mjs';
import { fileTargets, analyzeCommands, stringLeaves, isMcp, unknownSensitiveReason } from './lib/context.mjs';
import { findKeyedRpcUrls, findPublicEnvKeyedUrls, findPublicEnvSecrets, findClientKeySplits, isPublicEnvName } from './lib/rpc.mjs';
import { findGameRoot, toPosix, readTextFile } from './lib/fsutil.mjs';
import { effectsOf } from './lib/effects.mjs';

const FIX = 'Keep the key on a server: the human can store it with `node scripts/secret-set.mjs` (a hidden prompt) in a non-public variable, and the game calls it through an RPC proxy. The local test chain and the public devnet RPC need no key.';
const SERVER_DIRS = /^(server|api|functions|netlify\/functions|supabase\/functions|scripts|programs|tests|\.github|backend|worker|workers)\//;
const CLIENT_DIRS = /^(src|public|static|app|pages|components|dist|www|assets)\//;
const CLIENT_CONFIG = /^(index\.html?|vite\.config\.[cm]?[jt]s|next\.config\.[cm]?[jt]s|astro\.config\.[cm]?[jt]s|nuxt\.config\.[cm]?[jt]s|svelte\.config\.[cm]?js|webpack\.config\.[cm]?js)$/;
const CLIENT_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|astro|html?|json|jsonc|webmanifest|txt|md)$/i;

function isEnvFile(p) {
  return /^\.env(\..+)?$/.test(path.basename(p));
}

function isClientFile(p) {
  const root = findGameRoot(p);
  if (!root) return false;
  const rel = toPosix(path.relative(root, p));
  if (isEnvFile(p) || SERVER_DIRS.test(rel)) return false;
  if (CLIENT_CONFIG.test(rel)) return true;
  if (/^(public|static|dist|www)\//.test(rel)) return true;
  return CLIENT_DIRS.test(rel) && CLIENT_EXT.test(rel);
}

function newText(f) {
  if (typeof f.content === 'string') return f.content;
  if (Array.isArray(f.edits)) return f.edits.map((e) => e.new).join('\n');
  return null;
}

function checkText(p, text) {
  if (!text) return null;
  const pub = findPublicEnvKeyedUrls(text);
  if (pub.length) return `That puts an RPC URL with its API key (${pub[0].host}) into the public variable ${pub[0].name}, which ships to every player's browser. ${FIX}`;
  const bare = findPublicEnvSecrets(text);
  if (bare.length) return `That puts what looks like an API key into the public variable ${bare[0].name}, which ships to every player's browser. ${FIX}`;
  if (p && isClientFile(p)) {
    const keyed = findKeyedRpcUrls(text);
    if (keyed.length) return `That puts an RPC URL with its API key (${keyed[0].host}) into client code (${path.basename(p)}), where every player can read it. ${FIX}`;
    const split = findClientKeySplits(text);
    if (split.length) return `That puts an API key into client code (${path.basename(p)}: ${split[0].why}, ${split[0].name}), where every player can read it. ${FIX}`;
  }
  return null;
}

function mcpEnvPair(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8) return null;
  const name = ['key', 'name', 'envName', 'env_name', 'variable'].map((k) => value[k]).find((v) => typeof v === 'string');
  const val = ['value', 'val', 'content'].map((k) => value[k]).find((v) => typeof v === 'string');
  if (name && val && isPublicEnvName(name)) {
    const keyed = findKeyedRpcUrls(val);
    if (keyed.length) return { name, host: keyed[0].host };
  }
  for (const child of Object.values(value)) {
    const hit = mcpEnvPair(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

runGuard('rpc-key-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  for (const f of fileTargets(toolName, toolInput, cwd)) {
    if (f.kind !== 'write') continue;
    const v = checkText(f.path, newText(f));
    if (v) return ctx.deny(v);
  }
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'rpc-key-guard'); if (why) return ctx.deny(why); }
  for (const a of analyses) {
    for (const rec of a.records) {
      for (const e of effectsOf(rec, home)) {
        if (e.kind !== 'write' || typeof e.content !== 'string') continue;
        const v = checkText(e.path, e.content);
        if (v) return ctx.deny(v);
      }
      if (/^(sed|gsed|perl|awk|gawk)$/.test(rec.name) && rec.argv.some((x) => /^-[a-zA-Z]*i/.test(x) || x === 'inplace')) {
        // in-place edits: their new text isn't known, so look at the command itself
        const targets = effectsOf(rec, home).filter((e) => e.kind === 'write').map((e) => e.path);
        const inClient = targets.some((t) => isClientFile(t)) || rec.argv.slice(1).some((x) => !x.startsWith('-') && isClientFile(path.resolve(rec.cwd || cwd, x)));
        if (inClient && (findKeyedRpcUrls(a.command).length || findClientKeySplits(a.command).length)) return ctx.deny(`That edits client code to hold an RPC URL with its API key, where every player can read it. ${FIX}`);
        if (findPublicEnvSecrets(a.command.replace(/\\n/g, '\n')).length) return ctx.deny(`That puts what looks like an API key into a public variable, which ships to every player's browser. ${FIX}`);
      }
      if (rec.name === 'cp' || rec.name === 'mv') {
        // copying a file that already holds a keyed URL into client folders
        const effs = effectsOf(rec, home);
        const srcs = effs.filter((e) => e.kind === 'read' || e.kind === 'delete').map((e) => e.path);
        const dests = effs.filter((e) => e.kind === 'write').map((e) => e.path);
        for (const s of srcs) {
          const text = readTextFile(s, 512 * 1024);
          if (!text || !findKeyedRpcUrls(text).length) continue;
          if (dests.some((d) => isClientFile(d))) return ctx.deny(`That copies a file holding an RPC URL with its API key into client code. ${FIX}`);
        }
      }
    }
  }
  if (isMcp(toolName)) {
    const pair = mcpEnvPair(toolInput);
    if (pair) return ctx.deny(`That sets the public variable ${pair.name} to an RPC URL with its API key (${pair.host}); public variables ship to every player's browser. ${FIX}`);
    for (const leaf of stringLeaves(toolInput)) {
      const pub = findPublicEnvKeyedUrls(leaf.value);
      if (pub.length) return ctx.deny(`That puts an RPC URL with its API key (${pub[0].host}) into the public variable ${pub[0].name}. ${FIX}`);
      const bare = findPublicEnvSecrets(leaf.value);
      if (bare.length) return ctx.deny(`That puts what looks like an API key into the public variable ${bare[0].name}. ${FIX}`);
    }
  }
  return 0;
});

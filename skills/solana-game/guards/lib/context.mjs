import { looksSensitive } from './sensitive.mjs';
// Pulling commands, file paths and text out of a hook's tool_input, for
// built-in tools and for MCP tools (whose inputs vary by server).
import path from 'node:path';
import { resolveFrom, gameRootsFor, isDir } from './fsutil.mjs';
import { analyzeShell, shellQuote } from './analyze.mjs';

const SHELL_TOOLS = new Set(['Bash', 'Monitor', 'PowerShell']);
const COMMAND_KEYS = /^(command|cmd|command_?line|commandLine|shell_?command|shellCommand|script|bash|sh)$/i;
const CWD_KEYS = /^(cwd|working_?dir(ectory)?|workdir|directory)$/i;
const PATH_KEYS = /^(path|file_?path|filePath|file|filename|fileName|target|destination|dest|notebook_path|old_path|new_path|oldPath|newPath|from|to|uri|output|outputPath|output_path)$/i;
const CONTENT_KEYS = /^(content|contents|text|data|body|new_string|newText|new_text|new_source|value|patch|diff|code)$/i;

export function isMcp(toolName) {
  return typeof toolName === 'string' && toolName.startsWith('mcp__');
}

function mcpCwd(toolInput, cwd) {
  for (const [k, v] of Object.entries(toolInput || {})) if (typeof v === 'string' && CWD_KEYS.test(k)) return resolveFrom(cwd, v);
  return cwd;
}

// Shell command strings in a tool call: Bash/Monitor/PowerShell, or any MCP
// tool with a command-like field (terminal panels, remote sandboxes ...).
export function commandInputs(toolName, toolInput, cwd) {
  const out = [];
  if (!toolInput || typeof toolInput !== 'object') return out;
  if (SHELL_TOOLS.has(toolName)) {
    if (typeof toolInput.command === 'string') out.push({ command: toolInput.command, cwd: mcpCwd(toolInput, cwd) });
    return out;
  }
  if (!isMcp(toolName)) return out;
  // MCP inputs vary by server: walk nested objects for command-named fields, and read a string
  // array under a command-named key (or "commands") as an argv or a list of scripts.
  const walk = (obj, prefix, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 6 || out.length > 32) return;
    const c = mcpCwd(obj, cwd);
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (typeof v === 'string' && COMMAND_KEYS.test(k)) {
        let cmd = v;
        if (Array.isArray(obj.args)) cmd += ` ${obj.args.map((a) => shellQuote(String(a))).join(' ')}`;
        out.push({ command: cmd, cwd: c, key });
      } else if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string') && (COMMAND_KEYS.test(k) || /^commands$/i.test(k))) {
        if (/^commands$/i.test(k)) for (const x of v) out.push({ command: x, cwd: c, key });
        else out.push({ command: v.map((a) => shellQuote(a)).join(' '), cwd: c, key });
      } else if (v && typeof v === 'object') walk(v, key, depth + 1);
    }
  };
  walk(toolInput, '', 0);
  return out;
}

/**
 * PowerShell is not sh: its backtick escapes and call operators would hide commands from the sh
 * parser. Turn the common forms into plain commands first; report what can't be resolved.
 */
export function normalizePowerShell(src) {
  let unresolved = false;
  const decodeEncoded = (b64) => {
    try { return Buffer.from(b64, 'base64').toString('utf16le'); } catch { unresolved = true; return ''; }
  };
  // backtick escapes outside single quotes: `n is a newline, `x is just x
  let out = '';
  let q = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q === "'") { out += ch; if (ch === "'") q = null; continue; }
    if (ch === "'" && !q) { q = "'"; out += ch; continue; }
    if (ch === '"') { q = q === '"' ? null : '"'; out += ch; continue; }
    if (ch === '`' && i + 1 < src.length) { const n = src[++i]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n; continue; }
    out += ch;
  }
  let t = out;
  const unq = (x) => x.replace(/^\s*(['"])([\s\S]*)\1\s*$/, '$2');
  const joinParts = (x) => x.split(/\s*\+\s*/).map((part) => unq(part)).join('');
  // -EncodedCommand / -enc / -e <base64 UTF-16LE>
  t = t.replace(/(?:^|\s)-(?:EncodedCommand|enc|ec|e)\s+([A-Za-z0-9+/=]{8,})/gi, (m, b) => `\n${decodeEncoded(b)}\n`);
  // iex "..." / Invoke-Expression '...' (literal or concatenated strings)
  t = t.replace(/\b(?:iex|Invoke-Expression)\s+(\(?\s*(?:'[^']*'|"[^"]*")(?:\s*\+\s*(?:'[^']*'|"[^"]*"))*\s*\)?)/gi, (m, arg) => `\n${joinParts(arg.replace(/^\(|\)$/g, ''))}\n`);
  // cmd /c "..." and cmd.exe /k ...
  t = t.replace(/\bcmd(?:\.exe)?\s+\/[ck]\s+("[^"]*"|'[^']*'|[^\n;]+)/gi, (m, arg) => `\n${unq(arg)}\n`);
  // Start-Process -FilePath x -ArgumentList "..."
  t = t.replace(/\b(?:Start-Process|saps|start)\s+(?:-FilePath\s+)?('[^']*'|"[^"]*"|[^\s;]+)(?:\s+-ArgumentList\s+('[^']*'|"[^"]*"|[^\n;]+))?/gi, (m, f, a) => `\n${unq(f)} ${a ? unq(a).replace(/'\s*,\s*'|"\s*,\s*"/g, ' ') : ''}\n`);
  // & "solana" args, . 'x.ps1', & ('sol' + 'ana') args
  t = t.replace(/(^|[\n;|{(]\s*)[&.]\s*(\(\s*(?:'[^']*'|"[^"]*")(?:\s*\+\s*(?:'[^']*'|"[^"]*"))*\s*\)|'[^']*'|"[^"]*")/g, (m, pre, target) => `${pre}${joinParts(target.replace(/^\(\s*|\s*\)$/g, ''))}`);
  // & $var / iex $var / Invoke-Expression (Get-Content ...): can't be resolved statically
  if (/(^|[\n;|{(]\s*)&\s*[$(]|\b(?:iex|Invoke-Expression)\s+[$(]|\[scriptblock\]::Create/i.test(t)) unresolved = true;
  return { text: t, unresolved };
}

export function analyzeCommands(toolName, toolInput, cwd, home) {
  const results = [];
  for (const ci0 of commandInputs(toolName, toolInput, cwd)) {
    let ci = ci0;
    let psUnresolved = false;
    if (toolName === 'PowerShell' || /\.ps1$/i.test(ci0.key || '')) {
      const n = normalizePowerShell(ci0.command);
      ci = { ...ci0, command: n.text, original: ci0.command };
      psUnresolved = n.unresolved;
    }
    const a = analyzeShell(ci.command, { cwd: ci.cwd, home, env: process.env });
    const unknown = psUnresolved || a.records.some((r) => r.unknownScript || r.extraArgsUnknown);
    results.push({ ...ci, records: a.records, truncated: a.truncated, unknown });
  }
  return results;
}

/**
 * Fail closed on what the analyzer could not see into: a script read from somewhere it cannot
 * follow, or arguments it cannot work out. When such a command also mentions anything sensitive
 * (Solana tools, keys, mainnet, guard files, packages, keyed URLs), return a deny reason.
 */
export function unknownSensitiveReason(analyses, guard) {
  for (const a of analyses) {
    if ((a.unknown || a.truncated) && looksSensitive(a.command, guard)) {
      return 'This command runs a script or arguments the safety check cannot read (for example from standard input, a computed name or a wrapper it does not know), and it mentions Solana tools, keys, mainnet or the game\'s safety files. Run the steps directly, one plain command at a time, so they can be checked.';
    }
  }
  return null;
}

function looksLikePath(v) {
  if (typeof v !== 'string' || !v || v.length > 4096 || /[\n\r]/.test(v)) return false;
  return /^(\/|~\/|~$|\.\.?\/|file:\/\/)/.test(v) || (/^[\w.@-]+(\/[\w.@ -]+)+\/?$/.test(v));
}

function mcpKind(toolName) {
  const t = toolName.split('__').slice(2).join('__');
  if (/(delete|remove|^rm|unlink|trash)/i.test(t)) return 'delete';
  if (/(write|edit|create|update|save|put|upload|append|replace|patch|insert|move|rename|copy|mkdir|set)/i.test(t)) return 'write';
  if (/(read|get|view|cat|open|download|fetch|list|search|find|stat|info|show|tree)/i.test(t)) return 'read';
  return 'write';
}

// File paths a tool call reads or writes, with the new text when known.
// kind: 'read' | 'write' | 'delete' | 'search' | 'list'
export function fileTargets(toolName, toolInput, cwd) {
  const ti = toolInput || {};
  const abs = (p) => resolveFrom(cwd, p);
  switch (toolName) {
    case 'Read':
      return ti.file_path ? [{ path: abs(ti.file_path), kind: 'read' }] : [];
    case 'Write':
      return ti.file_path ? [{ path: abs(ti.file_path), kind: 'write', content: typeof ti.content === 'string' ? ti.content : '' }] : [];
    case 'Edit':
      return ti.file_path ? [{ path: abs(ti.file_path), kind: 'write', edits: [{ old: String(ti.old_string ?? ''), new: String(ti.new_string ?? ''), replaceAll: !!ti.replace_all }] }] : [];
    case 'MultiEdit':
      return ti.file_path ? [{ path: abs(ti.file_path), kind: 'write', edits: (Array.isArray(ti.edits) ? ti.edits : []).map((e) => ({ old: String(e.old_string ?? ''), new: String(e.new_string ?? ''), replaceAll: !!e.replace_all })) }] : [];
    case 'NotebookEdit':
      return ti.notebook_path ? [{ path: abs(ti.notebook_path), kind: 'write', content: String(ti.new_source ?? ''), notebook: true }] : [];
    case 'Grep':
      return [{ path: abs(ti.path || cwd), kind: 'search', glob: ti.glob || null, pattern: ti.pattern || null }];
    case 'Glob':
      return [{ path: abs(ti.path || cwd), kind: 'list', pattern: ti.pattern || null }];
    default:
  }
  if (/^ReadMcpResource/.test(toolName) && typeof ti.uri === 'string' && /^file:\/\//.test(ti.uri)) {
    return [{ path: abs(decodeURIComponent(ti.uri.replace(/^file:\/\//, ''))), kind: 'read', mcpKey: 'uri' }];
  }
  if (!isMcp(toolName)) return [];
  const kind = mcpKind(toolName);
  let content = null;
  for (const [k, v] of Object.entries(ti)) if (typeof v === 'string' && CONTENT_KEYS.test(k)) { content = v; break; }
  const out = [];
  const push = (k, v) => {
    if (!looksLikePath(v)) return;
    const p = abs(v.replace(/^file:\/\//, ''));
    const thisKind = /^(from|old_?path|oldPath)$/i.test(k) && kind === 'write' ? 'delete' : kind;
    out.push({ path: p, kind: thisKind, content: thisKind === 'write' ? content : null, mcpKey: k });
  };
  // Nested leaves too: path-named strings, arrays of paths (paths, files, file_paths), and
  // url/uri leaves that are file:// URLs.
  const walk = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 6 || out.length > 64) return;
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string') {
        if (PATH_KEYS.test(k) || (/^(url|uri|href)$/i.test(k) && /^file:\/\//.test(v))) push(k, v);
      } else if (Array.isArray(v) && /^(paths|files|file_?paths|filePaths|sources|targets)$/i.test(k)) {
        for (const x of v) if (typeof x === 'string') push(k.replace(/s$/i, ''), x);
      } else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(ti, 0);
  return out;
}

// Every string value in a tool input (for secret scanning), with key names.
export function stringLeaves(value, prefix = '', out = [], depth = 0) {
  if (depth > 12 || out.length > 5000) return out;
  if (typeof value === 'string') out.push({ key: prefix, value });
  else if (Array.isArray(value)) value.forEach((v, i) => stringLeaves(v, `${prefix}[${i}]`, out, depth + 1));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) stringLeaves(v, prefix ? `${prefix}.${k}` : k, out, depth + 1);
  return out;
}

// Path-looking arguments of analysed commands, resolved.
export function pathArgs(rec, home, limit = 64) {
  const out = [];
  for (const a of (rec.argv || []).slice(1)) {
    if (out.length >= limit) break;
    if (typeof a !== 'string' || !a || a.includes('\u0001')) continue;
    let v = a;
    const eq = v.indexOf('=');
    if (v.startsWith('-') && eq !== -1) v = v.slice(eq + 1);
    else if (v.startsWith('-')) continue;
    if (v.startsWith('@')) v = v.slice(1);
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) continue;
    if (/[/.~]/.test(v)) out.push(resolveFrom(rec.cwd, v, home));
  }
  for (const r of rec.redirects || []) if (r.target && !r.target.includes('\u0001') && !/^\d+$/.test(r.target)) out.push(resolveFrom(rec.cwd, r.target, home));
  return out;
}

// Game roots a tool call touches: from its file paths, its working folder,
// every folder its commands run in and their path arguments.
export function gameRootsForCall({ cwd, files = [], analyses = [], home, extraPaths = [] }) {
  const paths = [cwd, ...extraPaths, ...files.map((f) => f.path)];
  for (const a of analyses) {
    paths.push(a.cwd);
    for (const rec of a.records) { paths.push(rec.cwd); paths.push(...pathArgs(rec, home, 16)); }
  }
  if (process.env.CLAUDE_PROJECT_DIR) paths.push(process.env.CLAUDE_PROJECT_DIR);
  return gameRootsFor(paths.filter(Boolean).map((p) => (isDir(p) ? p : path.dirname(p))).concat(paths.filter(Boolean)));
}

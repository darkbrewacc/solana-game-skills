// Working out which Solana cluster a command points at, without the network:
// monikers (m/d/t/l), RPC URLs matched against stack.json's host patterns,
// Anchor.toml [provider] cluster, and the Solana CLI config's json_rpc_url.
// The CLI config is read for that one line only; keypair files are never read.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonFile, readTextFile, isFile, homeDir, looksLikeKeyPath } from './fsutil.mjs';

const GUARD_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Used only if no stack.json can be found next to the guards or in the game.
const FALLBACK_CLUSTERS = {
  mainnet: { publicRpc: 'https://api.mainnet-beta.solana.com', knownRpcHostPatterns: ['mainnet', 'api.mainnet-beta.solana.com'] },
  devnet: { publicRpc: 'https://api.devnet.solana.com', knownRpcHostPatterns: ['devnet', 'api.devnet.solana.com'] },
  testnet: { publicRpc: 'https://api.testnet.solana.com', knownRpcHostPatterns: ['testnet', 'api.testnet.solana.com'] },
  local: { publicRpc: 'http://127.0.0.1:8899', knownRpcHostPatterns: ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0'] },
};

const stackCache = new Map();

export function stackCandidates(gameRoot) {
  const list = [];
  if (gameRoot) list.push(path.join(gameRoot, '.solana-game', 'stack.json'));
  list.push(path.join(GUARD_DIR, '..', 'stack.json'));
  list.push(path.join(GUARD_DIR, '..', '..', '.solana-game', 'stack.json'));
  return list;
}

export function loadStack(gameRoot) {
  for (const p of stackCandidates(gameRoot)) {
    if (stackCache.has(p)) { const v = stackCache.get(p); if (v) return v; continue; }
    const json = isFile(p) ? readJsonFile(p) : null;
    const ok = json && typeof json === 'object' && json.clusters ? json : null;
    stackCache.set(p, ok);
    if (ok) return ok;
  }
  return { id: null, clusters: FALLBACK_CLUSTERS };
}

export function clusters(gameRoot) {
  const c = loadStack(gameRoot).clusters || {};
  const out = {};
  for (const name of ['mainnet', 'devnet', 'testnet', 'local']) out[name] = c[name] || FALLBACK_CLUSTERS[name];
  return out;
}

const MONIKERS = {
  m: 'mainnet', mainnet: 'mainnet', 'mainnet-beta': 'mainnet',
  d: 'devnet', devnet: 'devnet',
  t: 'testnet', testnet: 'testnet',
  l: 'local', localhost: 'local', localnet: 'local', debug: 'local', g: 'local',
};

export const CLUSTER_WORDS = { mainnet: 'mainnet', devnet: 'devnet', testnet: 'testnet', local: 'the local test chain', unknown: 'a network it cannot identify' };

// 'mainnet' | 'devnet' | 'testnet' | 'local' | 'unknown'
export function classifyCluster(value, gameRoot) {
  if (value === undefined || value === null) return 'unknown';
  const v = String(value).trim().replace(/^["']+|["']+$/g, '');
  if (!v || v.includes('\u0001') || v.includes('\u0002')) return 'unknown';
  const low = v.toLowerCase();
  if (MONIKERS[low]) return MONIKERS[low];
  let host;
  let pth;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`);
    host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    pth = decodeURIComponent(u.pathname || '').toLowerCase();
  } catch {
    return 'unknown';
  }
  if (!host) return 'unknown';
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return 'local';
  const c = clusters(gameRoot);
  const pats = (name) => (c[name].knownRpcHostPatterns || []).map((x) => String(x).toLowerCase().replace(/^\[|\]$/g, ''));
  const hostPath = host + pth;
  const hit = (p) => (p.includes('/') ? hostPath.includes(p) : host.includes(p));
  const mainnet = pats('mainnet');
  // An explicit "mainnet" in the host always wins, then devnet, testnet, then
  // provider domains that are mainnet unless the URL names another cluster.
  if (mainnet.some((p) => p.includes('mainnet') && hit(p))) return 'mainnet';
  if (pats('local').some((p) => host === p)) return 'local';
  if (pats('devnet').some(hit)) return 'devnet';
  if (pats('testnet').some(hit)) return 'testnet';
  if (mainnet.some(hit)) {
    // A provider domain (rpc.ankr.com/solana, quiknode.pro) is mainnet unless
    // the URL itself names devnet or testnet (rpc.ankr.com/solana_devnet).
    const words = (name) => pats(name).filter((p) => !/[./]/.test(p));
    if (words('devnet').some((w) => hostPath.includes(w))) return 'devnet';
    if (words('testnet').some((w) => hostPath.includes(w))) return 'testnet';
    return 'mainnet';
  }
  return 'unknown';
}

export function isSafeTarget(cluster) {
  return cluster === 'local' || cluster === 'devnet';
}

// Worst first: used when several signals disagree.
const RANK = { mainnet: 4, unknown: 3, testnet: 2, devnet: 1, local: 0 };
export function worstCluster(list) {
  let worst = null;
  for (const c of list) if (c && (worst === null || RANK[c] > RANK[worst])) worst = c;
  return worst;
}

// ---- Solana CLI config ---------------------------------------------------------

export function solanaCliConfigPath(home = homeDir()) {
  return path.join(home, '.config', 'solana', 'cli', 'config.yml');
}

// Returns { url, source }. With no config file the CLI uses mainnet.
export function readSolanaCliRpc(home = homeDir(), configPath = null, gameRoot = null) {
  const defaultUrl = clusters(gameRoot).mainnet.publicRpc;
  if (configPath) {
    if (!/\.ya?ml$/i.test(configPath) || looksLikeKeyPath(configPath, home)) return { url: null, source: `the config file ${path.basename(configPath)}` };
  }
  const p = configPath || solanaCliConfigPath(home);
  const text = readTextFile(p, 64 * 1024);
  if (text === null) {
    return configPath ? { url: null, source: `the config file ${path.basename(configPath)}, which it cannot read` } : { url: defaultUrl, source: 'the Solana CLI default, which is mainnet when there is no CLI config file' };
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^json_rpc_url:\s*(.*?)\s*$/);
    if (m) return { url: m[1].replace(/^["']|["']$/g, ''), source: 'the Solana CLI config, see `solana config get`' };
  }
  return { url: defaultUrl, source: 'the Solana CLI default, which is mainnet when the config has no json_rpc_url' };
}

// ---- Anchor.toml ------------------------------------------------------------------

function stripTomlComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '\\' && q === '"') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (c === '#') return line.slice(0, i);
  }
  return line;
}

function parseTomlValue(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) {
    const m = v.match(/^"((?:[^"\\]|\\.)*)"/);
    return m ? m[1].replace(/\\(.)/g, (_, e) => ({ n: '\n', t: '\t', '"': '"', '\\': '\\' }[e] ?? e)) : v;
  }
  if (v.startsWith("'")) { const m = v.match(/^'([^']*)'/); return m ? m[1] : v; }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^[+-]?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith('[')) {
    const items = [];
    for (const m of v.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)) items.push(m[1] ?? m[2]);
    return items;
  }
  return v;
}

export function parseTomlSubset(text) {
  const out = {};
  let cur = out;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = stripTomlComment(rawLine).trim();
    if (!line) continue;
    let m = line.match(/^\[\[?\s*([^\]]+?)\s*\]\]?$/);
    if (m) {
      cur = out;
      for (const key of m[1].split('.').map((s) => s.trim().replace(/^["']|["']$/g, ''))) {
        if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
        cur = cur[key];
      }
      continue;
    }
    m = line.match(/^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
    if (m) cur[m[1].replace(/^["']|["']$/g, '')] = parseTomlValue(m[2]);
  }
  return out;
}

// Anchor looks for Anchor.toml in the current folder and its parents.
export function findAnchorConfig(startDir) {
  let cur = startDir ? path.resolve(startDir) : null;
  for (let i = 0; cur && i < 64; i++) {
    const p = path.join(cur, 'Anchor.toml');
    if (isFile(p)) {
      const text = readTextFile(p, 256 * 1024);
      return { path: p, dir: cur, toml: parseTomlSubset(text) };
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

export function anchorProviderUrl(cluster, gameRoot = null) {
  if (cluster === undefined || cluster === null || cluster === '') return null;
  const c = clusters(gameRoot);
  const kind = MONIKERS[String(cluster).toLowerCase()];
  if (kind === 'local') return c.local.publicRpc;
  if (kind) return c[kind].publicRpc;
  return String(cluster);
}

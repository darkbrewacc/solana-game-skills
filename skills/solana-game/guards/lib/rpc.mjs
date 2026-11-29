import { base58Decode } from './keys.mjs';

// Keyed RPC URLs: an RPC address that carries an API key, in a query
// parameter (api-key=...) or as a token in the path of a known RPC provider.
// Messages name the host only, never the key.

const KEY_PARAMS = /^(api[-_]?key|apikey|key|token|access[-_]?token|auth[-_]?token|auth|x-api-key|dkey|secret|client[-_]?secret)$/i;
const PROVIDER_HOSTS = ['helius-rpc.com', 'helius.xyz', 'quiknode.pro', 'rpcpool.com', 'alchemy.com', 'alchemyapi.io', 'ankr.com', 'getblock.io', 'chainstack.com', 'syndica.io', 'drpc.org', 'infura.io', 'shyft.to', 'blockdaemon.com', 'nodereal.io', 'extrnode.com', 'triton.one'];
const PLACEHOLDER = /^(\$\{?|<|\{|%|\[|your|xxx|\*{3}|replace|example|placeholder|dummy|changeme|redacted|todo|none|null|undefined|key[-_]?here|api[-_]?key|my[-_]?key|insert)/i;
const URL_RE = /\b(?:https?|wss?):\/\/[^\s'"`<>)\]}]+/gi;

export const PUBLIC_PREFIXES = ['VITE_', 'NEXT_PUBLIC_', 'EXPO_PUBLIC_', 'PUBLIC_', 'REACT_APP_', 'NUXT_PUBLIC_', 'VUE_APP_', 'GATSBY_'];
const PUBLIC_ASSIGN_RE = new RegExp(`(?:^|[^A-Za-z0-9_])((?:${PUBLIC_PREFIXES.join('|')})[A-Za-z0-9_]*)["']?\\s*[:=]\\s*(.*)$`);

function looksLikeSecretValue(v) {
  return !!v && v.length >= 8 && !PLACEHOLDER.test(v) && !v.includes('${') && !v.includes('{{') && !/process\.env|import\.meta/.test(v);
}

export function findKeyedRpcUrls(text) {
  const found = [];
  for (const m of String(text || '').matchAll(URL_RE)) {
    const raw = m[0].replace(/[.,;:]+$/, '');
    let u;
    try { u = new URL(raw); } catch { continue; }
    const host = u.hostname.toLowerCase();
    let keyed = false;
    for (const [k, v] of u.searchParams) {
      if (KEY_PARAMS.test(k) && looksLikeSecretValue(v)) { keyed = true; break; }
    }
    if (!keyed && PROVIDER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      keyed = u.pathname.split('/').filter(Boolean).some((s) => /^[A-Za-z0-9_-]{16,}$/.test(s) && /\d/.test(s) && /[A-Za-z]/.test(s) && looksLikeSecretValue(s));
    }
    if (keyed) found.push({ host });
  }
  return found;
}

// Lines that put a keyed URL into a public (browser-visible) variable.
export function findPublicEnvKeyedUrls(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(PUBLIC_ASSIGN_RE);
    if (!m) continue;
    const urls = findKeyedRpcUrls(m[2]);
    if (urls.length) out.push({ name: m[1], host: urls[0].host });
  }
  return out;
}

// The split form: a bare API key in a public variable, or a key kept apart from the URL that
// uses it. Names that look secret, values that look like a real key (16+ characters).
const SECRET_NAME = /(API_?KEY|APIKEY|SECRET|TOKEN|RPC_?KEY|PRIVATE|HELIUS|QUICKNODE|QUIKNODE|ALCHEMY|TRITON|SYNDICA|CHAINSTACK)/i;
function looksLikeKey(v) {
  const s = String(v || '').trim().replace(/^['"`]|['"`;,]+$/g, '').replace(/['"`]$/, '');
  if (s.length < 16 || /\s/.test(s) || /^(https?|wss?):\/\//i.test(s)) return false;
  // Solana addresses (token mints, program ids) are public, not keys.
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) { const b = base58Decode(s); if (b && b.length === 32) return false; }
  return looksLikeSecretValue(s) && /[0-9]/.test(s) && /[A-Za-z]/.test(s);
}

/** Public variables whose name looks secret and whose value looks like a real key. */
export function findPublicEnvSecrets(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(PUBLIC_ASSIGN_RE);
    if (m && SECRET_NAME.test(m[1]) && looksLikeKey(m[2])) out.push({ name: m[1] });
  }
  return out;
}

/**
 * In client code: a key literal kept in a secret-looking variable, or a provider URL whose key
 * comes from a public env variable or from a literal in the same file.
 */
export function findClientKeySplits(text) {
  const s = String(text || '');
  const out = [];
  const literals = new Map();
  for (const m of s.matchAll(/\b(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*[:=]\s*(['"`])([^'"`\n]{16,200})\2/g)) {
    if (looksLikeKey(m[3])) literals.set(m[1], m[3]);
    if (SECRET_NAME.test(m[1]) && looksLikeKey(m[3])) out.push({ name: m[1], why: 'a key in a variable' });
  }
  for (const m of s.matchAll(/[?&](?:api[-_]?key|apikey|key|token)=\$\{\s*([^}]+?)\s*\}/gi)) {
    const expr = m[1];
    if (/(import\.meta\.env|process\.env)\.([A-Z0-9_]+)/.test(expr) && isPublicEnvName(expr.replace(/^.*\.env\./, ''))) out.push({ name: expr, why: 'a public variable in the URL' });
    else if (literals.has(expr)) out.push({ name: expr, why: 'a key literal in the URL' });
  }
  return out;
}

export function isPublicEnvName(name) {
  return PUBLIC_PREFIXES.some((p) => String(name).startsWith(p));
}

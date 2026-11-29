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

export function isPublicEnvName(name) {
  return PUBLIC_PREFIXES.some((p) => String(name).startsWith(p));
}

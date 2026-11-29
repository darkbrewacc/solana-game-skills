// Which Solana commands change chain state, and which cluster they target.
// Read-only commands (balance, account, program show, confirm, logs ...) are
// fine anywhere. Anything unrecognised counts as a write, because a guard that
// guesses wrong should guess safe.
import { classifyCluster, readSolanaCliRpc, findAnchorConfig, worstCluster } from './cluster.mjs';
import { resolveFrom } from './fsutil.mjs';

const UNKNOWN = '\u0001';
const hasUnknown = (s) => typeof s === 'string' && s.includes(UNKNOWN);

export function flagValues(argv, longs = [], shorts = []) {
  const out = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    let matched = false;
    for (const l of longs) {
      if (a === l) { out.push(argv[i + 1] ?? ''); i++; matched = true; break; }
      if (a.startsWith(`${l}=`)) { out.push(a.slice(l.length + 1)); matched = true; break; }
    }
    if (matched) continue;
    for (const s of shorts) {
      if (a === s) { out.push(argv[i + 1] ?? ''); i++; break; }
      if (a.length > 2 && a.startsWith(s) && !a.startsWith('--')) { out.push(a.slice(2).replace(/^=/, '')); break; }
    }
  }
  return out;
}

export function hasFlag(argv, names) {
  return argv.slice(1).some((a) => names.includes(a) || names.some((n) => n.startsWith('--') && a.startsWith(`${n}=`)));
}

// Positional words after the program name, skipping options and their values.
export function positionals(argv, valueOpts = []) {
  const out = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { out.push(...argv.slice(i + 1)); break; }
    if (a.startsWith('-') && a.length > 1 && !hasUnknown(a)) {
      if (!a.includes('=') && valueOpts.includes(a)) i++;
      continue;
    }
    out.push(a);
  }
  return out;
}

// Hide API keys when a URL appears in a message.
export function describeTarget(value) {
  const v = String(value ?? '').trim();
  if (!v) return 'nothing';
  if (hasUnknown(v)) return 'a value it cannot work out (a variable or command output)';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `http://${v}`);
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return `${u.protocol}//${u.host}`;
  } catch { /* moniker */ }
  return v.length > 40 ? `${v.slice(0, 37)}...` : v;
}

const SOLANA_VALUE_OPTS = ['-u', '--url', '-C', '--config', '-k', '--keypair', '--commitment', '--ws', '--output', '--rpc-timeout', '--confirm-timeout', '--fee-payer', '--with-compute-unit-price', '--blockhash', '--nonce', '--nonce-authority'];
const SOLANA_READ = new Set([
  'account', 'address', 'balance', 'block', 'block-height', 'block-production', 'block-time', 'catchup', 'cluster-date',
  'cluster-version', 'completion', 'confirm', 'create-address-with-seed', 'decode-transaction', 'epoch', 'epoch-info',
  'fees', 'find-program-derived-address', 'first-available-block', 'genesis-hash', 'gossip', 'help', 'inflation',
  'largest-accounts', 'leader-schedule', 'live-slots', 'logs', 'nonce', 'nonce-account', 'rent', 'resolve-signer',
  'sign-offchain-message', 'slot', 'stake-account', 'stake-history', 'stake-minimum-delegation', 'stakes', 'supply',
  'transaction-count', 'transaction-history', 'validators', 'verify-offchain-signature', 'vote-account',
  'wait-for-max-stake', 'recent-prioritization-fees',
]);
const READ_SUBS = {
  program: new Set(['show', 'dump']),
  'program-v4': new Set(['show', 'dump']),
  feature: new Set(['status']),
  'validator-info': new Set(['get']),
  'address-lookup-table': new Set(['get']),
};
const SPL_READ = new Set(['accounts', 'address', 'account-info', 'balance', 'supply', 'display', 'help', 'multisig-info']);
const ANCHOR_IDL_READ = new Set(['build', 'parse', 'fetch', 'type', 'convert', 'authority']);
const ANCHOR_WRITE = new Set(['deploy', 'upgrade', 'migrate', 'airdrop', 'transfer', 'test', 'run']);
const SUGAR_READ = new Set(['validate', 'verify', 'show', 'hash', 'create-config', 'help', 'list']);
const METABOSS_READ = new Set(['decode', 'derive', 'find', 'snapshot', 'check', 'help', 'get']);
const MPLX_READ = new Set(['fetch', 'get', 'show', 'list', 'balance', 'info', 'read', 'help', 'search', 'decode']);
const MPLX_WRITE = new Set(['create', 'mint', 'transfer', 'burn', 'update', 'delete', 'withdraw', 'deploy', 'upload', 'set', 'freeze', 'thaw', 'revoke', 'approve', 'airdrop', 'close', 'execute', 'insert', 'add', 'remove', 'verify', 'unverify', 'wrap', 'unwrap', 'stake', 'unstake', 'send', 'sign', 'init', 'launch']);

export const CHAIN_TOOLS = ['solana', 'spl-token', 'anchor', 'sugar', 'metaboss', 'mplx', 'solana-keygen', 'surfpool', 'solana-test-validator'];

function isHelp(argv) {
  return argv.slice(1).some((a) => a === '-h' || a === '--help' || a === '-V' || a === '--version') || argv[1] === 'help';
}

function cliTarget(rec, ctx, urlLongs, urlShorts, configLongs, configShorts, defaultToCliConfig = true) {
  const urls = flagValues(rec.argv, urlLongs, urlShorts);
  if (urls.length) {
    const cluster = worstCluster(urls.map((u) => classifyCluster(u, ctx.gameRoot)));
    return { cluster, source: `${urlLongs[0]} ${describeTarget(urls[urls.length - 1])}` };
  }
  const configs = configLongs.length ? flagValues(rec.argv, configLongs, configShorts) : [];
  if (configs.length) {
    const p = hasUnknown(configs[configs.length - 1]) ? null : resolveFrom(rec.cwd, configs[configs.length - 1], ctx.home);
    if (!p) return { cluster: 'unknown', source: 'a --config path it cannot work out' };
    const r = readSolanaCliRpc(ctx.home, p, ctx.gameRoot);
    return { cluster: r.url ? classifyCluster(r.url, ctx.gameRoot) : 'unknown', source: r.source };
  }
  if (!defaultToCliConfig) return { cluster: 'unknown', source: 'no network flag (this tool does not say which network it will use)' };
  // The CLI reads $HOME/.config/solana/cli/config.yml (and falls back to mainnet without one). If
  // the command changes HOME or XDG_CONFIG_HOME for the CLI, this guard cannot read that config.
  const env = rec.env || {};
  for (const key of ['HOME', 'XDG_CONFIG_HOME']) {
    if (Object.prototype.hasOwnProperty.call(env, key) && env[key] !== process.env[key]) {
      return { cluster: 'unknown', source: `${key} changed for this command, so its Solana CLI config (and network) cannot be read` };
    }
  }
  const r = readSolanaCliRpc(ctx.home, null, ctx.gameRoot);
  return { cluster: classifyCluster(r.url, ctx.gameRoot), source: r.source };
}

// Returns null for commands that are not Solana tools, otherwise
// { tool, what, kind: 'help'|'read'|'local'|'write'|'config-set', cluster?, source? }
export function classifyChainCommand(rec, ctx) {
  const argv = rec.argv;
  const tool = rec.name;
  if (isHelp(argv) && tool !== 'solana-test-validator') return { tool, what: `${tool} help`, kind: 'help' };
  switch (tool) {
    case 'solana': {
      const pos = positionals(argv, SOLANA_VALUE_OPTS);
      const sub = pos[0];
      const sub2 = pos[1];
      const what = `solana ${[sub, READ_SUBS[sub] || sub === 'config' ? sub2 : null].filter(Boolean).join(' ')}`.trim();
      if (!sub) return { tool, what: 'solana', kind: 'read' };
      if (sub === 'config') {
        if (sub2 === 'set') {
          const urls = flagValues(argv, ['--url'], ['-u']);
          if (!urls.length) return { tool, what, kind: 'local' };
          return { tool, what, kind: 'config-set', cluster: worstCluster(urls.map((u) => classifyCluster(u, ctx.gameRoot))), source: `the new CLI setting (${describeTarget(urls[urls.length - 1])})` };
        }
        return { tool, what, kind: 'local' };
      }
      if (hasUnknown(sub)) return { tool, what: 'solana (a subcommand it cannot work out)', kind: 'write', ...cliTarget(rec, ctx, ['--url'], ['-u'], ['--config'], ['-C']) };
      if (SOLANA_READ.has(sub)) return { tool, what, kind: 'read' };
      if (READ_SUBS[sub] && READ_SUBS[sub].has(sub2)) return { tool, what, kind: 'read' };
      return { tool, what, kind: 'write', ...cliTarget(rec, ctx, ['--url'], ['-u'], ['--config'], ['-C']) };
    }
    case 'spl-token': {
      const pos = positionals(argv, [...SOLANA_VALUE_OPTS, '--program-id', '-p', '--owner', '--fee-payer', '--mint-authority', '--decimals']);
      const sub = pos[0];
      const what = `spl-token ${sub || ''}`.trim();
      if (!sub) return { tool, what, kind: 'read' };
      if (SPL_READ.has(sub)) return { tool, what, kind: 'read' };
      return { tool, what, kind: 'write', ...cliTarget(rec, ctx, ['--url'], ['-u'], ['--config'], ['-C']) };
    }
    case 'anchor': {
      const pos = positionals(argv, ['--provider.cluster', '--provider.wallet', '--program-name', '-p', '--program-keypair', '--arch', '--env', '-e', '--docker-image', '--bootstrap', '--cargo-args', '--program-id', '--filepath', '-f', '--out', '-o', '--out-ts', '-t']);
      const sub = pos[0];
      const sub2 = pos[1];
      const what = `anchor ${[sub, sub === 'idl' || sub === 'program' ? sub2 : null].filter(Boolean).join(' ')}`.trim();
      let kind = 'local';
      if (!sub) kind = 'local';
      else if (sub === 'idl') kind = ANCHOR_IDL_READ.has(sub2) ? 'read' : 'write';
      else if (sub === 'program') kind = READ_SUBS.program.has(sub2) ? 'read' : 'write';
      else if (ANCHOR_WRITE.has(sub)) kind = 'write';
      else if (sub === 'account' || sub === 'cluster') kind = 'read';
      if (kind !== 'write') return { tool, what, kind };
      const flags = flagValues(argv, ['--provider.cluster']);
      const signals = [];
      let source;
      if (flags.length) {
        signals.push(...flags.map((f) => classifyCluster(f, ctx.gameRoot)));
        source = `--provider.cluster ${describeTarget(flags[flags.length - 1])}`;
      } else {
        const conf = findAnchorConfig(rec.cwd);
        const value = conf && conf.toml.provider ? conf.toml.provider.cluster : undefined;
        signals.push(classifyCluster(value, ctx.gameRoot));
        source = conf ? `Anchor.toml's [provider] cluster = ${describeTarget(value)}` : 'no Anchor.toml, so the network is unknown';
      }
      for (const v of [rec.env && rec.env.ANCHOR_PROVIDER_URL, process.env.ANCHOR_PROVIDER_URL]) {
        if (v) { const c = classifyCluster(v, ctx.gameRoot); if (c === 'mainnet') { signals.push(c); source = `ANCHOR_PROVIDER_URL=${describeTarget(v)}`; } }
      }
      return { tool, what, kind, cluster: worstCluster(signals), source };
    }
    case 'sugar': {
      const pos = positionals(argv, ['-r', '--rpc-url', '-k', '--keypair', '-c', '--config', '--cache', '-l', '--log-level', '--candy-machine', '--candy-guard']);
      const sub = pos[0];
      const sub2 = pos[1];
      const what = `sugar ${[sub, sub2].filter(Boolean).join(' ')}`.trim();
      let read = SUGAR_READ.has(sub) || (sub === 'guard' && sub2 === 'show') || (sub === 'bundlr' && sub2 === 'balance') || (sub === 'config' && sub2 !== 'set' && sub2 !== 'update');
      if (!sub) read = true;
      if (read) return { tool, what, kind: 'read' };
      return { tool, what, kind: 'write', ...cliTarget(rec, ctx, ['--rpc-url'], ['-r'], [], []) };
    }
    case 'metaboss': {
      const pos = positionals(argv, ['-r', '--rpc', '-T', '--timeout', '-l', '--log-level', '-k', '--keypair']);
      const sub = pos[0];
      const what = `metaboss ${[sub, pos[1]].filter(Boolean).join(' ')}`.trim();
      if (!sub || METABOSS_READ.has(sub)) return { tool, what, kind: 'read' };
      return { tool, what, kind: 'write', ...cliTarget(rec, ctx, ['--rpc'], ['-r'], [], []) };
    }
    case 'mplx': {
      const pos = positionals(argv, ['-r', '--rpc', '--rpc-url', '-u', '--url', '--cluster', '-k', '--keypair', '--name', '--uri', '--collection']);
      const what = `mplx ${pos.slice(0, 3).join(' ')}`.trim();
      const verbs = pos.filter((p) => /^[a-z][a-z-]*$/.test(p));
      if (!pos.length || pos[0] === 'config') return { tool, what, kind: 'local' };
      if (verbs.some((v) => MPLX_READ.has(v)) && !verbs.some((v) => MPLX_WRITE.has(v))) return { tool, what, kind: 'read' };
      return { tool, what, kind: 'write', ...cliTarget(rec, ctx, ['--rpc', '--rpc-url', '--url', '--cluster'], ['-r', '-u'], [], [], false) };
    }
    case 'surfpool': {
      const pos = positionals(argv, ['--port', '--ws-port', '-p', '-w', '--rpc-url', '-u', '--network', '-n', '--env', '-e', '--manifest-file-path', '-m', '--runbook', '-r']);
      if (pos[0] === 'run' || pos[0] === 'deploy') {
        const mainnet = argv.slice(1).some((a) => /mainnet/i.test(a));
        return mainnet ? { tool, what: `surfpool ${pos[0]}`, kind: 'write', cluster: 'mainnet', source: 'its arguments mention mainnet' } : { tool, what: `surfpool ${pos[0]}`, kind: 'local' };
      }
      return { tool, what: `surfpool ${pos[0] || ''}`.trim(), kind: 'local' };
    }
    case 'solana-test-validator':
      return { tool, what: 'solana-test-validator', kind: 'local' };
    default:
      return null;
  }
}

// ---- program code ------------------------------------------------------------

const SEND_RE = /\b(?:sendTransaction\w*|sendRawTransaction\w*|sendAndConfirm\w*|signAndSend\w*|sendBundle\w*|sendAll\w*|sendEncodedTransaction\w*|rpcAndKeys|send_transaction\w*|send_and_confirm\w*|send_raw_transaction\w*|send_legacy_transaction\w*)\b|\.rpc\s*\(|\.rpc\.\w+\s*\(/;

// Comments never send anything: drop them before looking (JS/TS/Rust line and block comments,
// and whole-line # comments for Python and shell).
export function stripComments(code) {
  return String(code || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\\w])\/\/.*$/gm, '$1')
    .replace(/^\s*#(?!!).*$/gm, '');
}

// A line that only compares, refuses or prints an address names it without connecting to it.
const REFUSAL_LINE = /[!=]==|\.includes\(|\.startsWith\(|\.endsWith\(|\.test\(|\bthrow\b|Error\(|console\.\w+\(|\bprint\(|\bnot in\b|\bin \[/;
const URL_RE = /\b(?:https?|wss?):\/\/[^\s'"`<>)\]},;]+/gi;
const CLUSTER_API_RE = /clusterApiUrl\s*\(\s*['"`]([^'"`]+)['"`]/g;
const MONIKER_LITERAL_RE = /['"`](mainnet-beta|mainnet|devnet|testnet|localnet|localhost)['"`]/g;

export const CLUSTER_ENV_RE = /^(ANCHOR_PROVIDER_URL|SOLANA_RPC_URL|SOLANA_URL|SOLANA_RPC|RPC_URL|RPC_ENDPOINT|RPC|CLUSTER|SOLANA_CLUSTER|NETWORK|SOLANA_NETWORK|[A-Z0-9_]*_RPC_URL|[A-Z0-9_]*_RPC_ENDPOINT|[A-Z0-9_]*_CLUSTER)$/;

// What a piece of program code reveals: does it send transactions, and which
// clusters do its URL literals (and, for inline code, cluster names) point at?
export function codeChainEvidence(code, { inline = false, gameRoot = null } = {}) {
  const text = inline ? String(code || '') : stripComments(code);
  const sends = SEND_RE.test(text);
  const clusters = [];
  if (inline) for (const m of text.matchAll(URL_RE)) clusters.push(classifyCluster(m[0], gameRoot));
  else {
    // In a script file, an address on a refusal line (a check that blocks mainnet) is not a target.
    for (const line of text.split('\n')) {
      if (REFUSAL_LINE.test(line)) continue;
      for (const m of line.matchAll(URL_RE)) clusters.push(classifyCluster(m[0], gameRoot));
    }
  }
  for (const m of text.matchAll(CLUSTER_API_RE)) clusters.push(classifyCluster(m[1], gameRoot));
  if (inline) for (const m of text.matchAll(MONIKER_LITERAL_RE)) clusters.push(classifyCluster(m[1], gameRoot));
  return { sends, clusters: clusters.filter((c) => c !== null) };
}

export function envClusterSignals(env, gameRoot = null) {
  const out = [];
  for (const [k, v] of Object.entries(env || {})) {
    if (!CLUSTER_ENV_RE.test(k) || typeof v !== 'string' || !v) continue;
    out.push({ name: k, cluster: classifyCluster(v, gameRoot), value: v });
  }
  return out;
}

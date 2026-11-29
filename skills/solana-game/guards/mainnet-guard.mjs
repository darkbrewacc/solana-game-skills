// mainnet-guard (PreToolUse: Bash, Monitor, MCP tools)
// Blocks commands that change chain state when they point at mainnet, or at
// a network this guard cannot prove is the local test chain or devnet:
//   solana transfer / program deploy, write-buffer, upgrade, authorities,
//   close, extend / stake, vote and nonce writes / create-*-account / airdrop;
//   solana config set --url <not local or devnet>;
//   spl-token writes (create-token, mint, transfer, burn, close, approve ...);
//   anchor deploy, upgrade, migrate, test, run, idl writes;
//   Metaplex CLI writes (sugar, mplx, metaboss);
//   anything under scripts/mainnet/ (those are for the human's own terminal);
//   curl/wget bodies with sendTransaction; program code that sends
//   transactions to mainnet; terminal-panel MCP commands; vendor MCP write
//   tools such as heliusWrite unless their input clearly targets devnet.
// Read-only commands (balance, account, program show, confirm, logs ...)
// are fine on any cluster, and solana-test-validator and surfpool are fine.
// The network is worked out without touching it: --url/-u flags and their
// m/d/t/l monikers, --provider.cluster, ANCHOR_PROVIDER_URL and similar
// variables, Anchor.toml, the Solana CLI config's json_rpc_url, and the host
// patterns in stack.json.
import { runGuard } from './lib/io.mjs';
import { analyzeCommands, stringLeaves, isMcp, gameRootsForCall, unknownSensitiveReason } from './lib/context.mjs';
import { classifyChainCommand, codeChainEvidence, envClusterSignals, flagValues, describeTarget, CHAIN_TOOLS } from './lib/chain.mjs';
import { classifyCluster, isSafeTarget, worstCluster } from './lib/cluster.mjs';
import { findGameRoot, safeReadText, toPosix, resolveFrom } from './lib/fsutil.mjs';
import { base58Decode } from './lib/keys.mjs';
import { looksSensitive } from './lib/sensitive.mjs';

const UNKNOWN = '\u0001';
const SEND_METHOD = /\b(sendTransaction|sendBundle|sendRawTransaction)\b/i;
const HUMAN = 'Claude never changes mainnet. If this really is meant for mainnet, the human runs it in their own terminal after the launch-readiness checklist.';

function denyText(what, cluster, source) {
  if (cluster === 'mainnet') return `\`${what}\` changes chain state and points at mainnet (going by ${source}). ${HUMAN}`;
  if (cluster === 'testnet') return `\`${what}\` changes chain state on testnet (going by ${source}). This package only uses the local test chain and devnet: add \`--url localhost\` or \`--url devnet\`.`;
  return `\`${what}\` changes chain state, and this guard can't prove it targets the local test chain or devnet (going by ${source}). Name the network: \`--url localhost\` or \`--url devnet\` for solana and spl-token, \`--provider.cluster localnet\` or \`devnet\` for anchor.`;
}

function globMatch(pattern, name) {
  if (!/[*?[]/.test(pattern)) return false;
  const re = new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[([^\]]*)\]/g, '[$1]')}$`, 'i');
  return re.test(name);
}

function argClusters(argv, gameRoot) {
  const out = [];
  const flagged = flagValues(argv, ['--url', '--rpc', '--rpc-url', '--cluster', '--network', '--provider.cluster', '--endpoint'], ['-u', '-r']);
  for (const v of flagged) out.push(classifyCluster(v, gameRoot));
  for (const a of argv.slice(1)) if (/^(https?|wss?):\/\//i.test(a)) out.push(classifyCluster(a, gameRoot));
  return out;
}

function inScriptsMainnet(p) {
  return !!p && /(^|\/)scripts\/mainnet(\/|$)/.test(toPosix(p));
}

function httpBody(rec, gameRoot) {
  // curl / wget / httpie: request bodies and target URLs
  const argv = rec.argv;
  const bodies = [];
  const urls = [];
  const readAt = (v) => {
    if (typeof v !== 'string') return;
    if (v.startsWith('@')) {
      const f = v.slice(1);
      if (f === '-') { if (rec.stdinText) bodies.push(rec.stdinText); return; }
      const t = safeReadText(resolveFrom(rec.cwd, f), 256 * 1024);
      if (t) bodies.push(t);
      return;
    }
    bodies.push(v);
  };
  if (rec.name === 'curl') {
    for (const v of flagValues(argv, ['--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode', '--json', '--form', '--form-string'], ['-d', '-F'])) readAt(v);
    for (const v of flagValues(argv, ['--url'], [])) urls.push(v);
  } else if (rec.name === 'wget') {
    for (const v of flagValues(argv, ['--post-data', '--body-data'], [])) bodies.push(v);
    for (const v of flagValues(argv, ['--post-file', '--body-file'], [])) readAt(`@${v}`);
  } else {
    for (const a of argv.slice(1)) if (/^[^-][^=:]*:?=/.test(a)) bodies.push(a);
    if (rec.stdinText) bodies.push(rec.stdinText);
  }
  // URLs with a scheme, or bare local addresses. A send to anything else
  // counts as an unknown network, which is denied anyway.
  for (const a of argv.slice(1)) if (/^(https?|wss?):\/\//i.test(a) || /^(localhost|127\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(a)) urls.push(a);
  return { body: bodies.join('\n'), clusters: urls.map((u) => classifyCluster(u, gameRoot)), urls };
}

function checkRecord(rec, c) {
  const gameRoot = findGameRoot(rec.cwd) || c.gameRoot;
  const ctx = { home: c.home, gameRoot };

  // 1. human-only scripts
  if (inScriptsMainnet(rec.scriptFile) || (rec.preloadFiles || []).some(inScriptsMainnet) || (rec.argv[0] && rec.argv[0].includes('/') && inScriptsMainnet(resolveFrom(rec.cwd, rec.argv[0], c.home)))) {
    return 'Scripts in scripts/mainnet/ are for the human to run in their own terminal. Claude never runs mainnet steps; it can explain what the script does and what to check first.';
  }

  // 2. command names hidden behind globs or unknown values
  let r = rec;
  if (/[*?[]/.test(rec.name)) {
    const hit = CHAIN_TOOLS.find((t) => globMatch(rec.name, t));
    if (hit) r = { ...rec, name: hit };
  }
  if (r.name.includes(UNKNOWN) || r.name === '') {
    if (r.name && argClusters(r.argv, gameRoot).includes('mainnet')) return `This runs a program whose name the guard can't work out, and it points at mainnet. ${HUMAN}`;
    return null;
  }

  // 3. Solana CLIs
  const cls = classifyChainCommand(r, ctx);
  if (cls && r.extraArgsUnknown && cls.kind !== 'write' && cls.kind !== 'help' && !r.argv.slice(1).some((a) => !a.startsWith('-'))) {
    return `\`${r.name}\` gets its arguments from xargs, so this guard can't see what it will do or which network it will use. Write the command out in full, with \`--url localhost\` or \`--url devnet\`.`;
  }
  if (cls) {
    if (cls.kind === 'config-set' && !isSafeTarget(cls.cluster)) {
      return cls.cluster === 'mainnet'
        ? `That would switch the Solana CLI to mainnet (${cls.source}). Then every later command would touch real money. Keep the CLI on localhost or devnet (\`solana config set --url localhost\`).`
        : `That would point the Solana CLI at ${cls.cluster === 'testnet' ? 'testnet' : 'a network this guard cannot identify'} (${cls.source}). Keep it on localhost or devnet (\`solana config set --url devnet\`).`;
    }
    if (cls.kind === 'write') {
      let cluster = cls.cluster;
      let source = cls.source;
      if (r.remote && !/flag/.test(source || '')) { cluster = cluster === 'mainnet' ? 'mainnet' : 'unknown'; source = 'a command run on another machine, with no network flag'; }
      if (!isSafeTarget(cluster)) return denyText(cls.what, cluster, source);
    }
    return null;
  }

  // 4. raw JSON-RPC sends
  if (['curl', 'wget', 'http', 'https', 'xh', 'xhs', 'httpie'].includes(r.name)) {
    const { body, clusters, urls } = httpBody(r, gameRoot);
    if (SEND_METHOD.test(body)) {
      const worst = worstCluster(clusters.length ? clusters : ['unknown']);
      if (!isSafeTarget(worst)) return denyText(`${r.name} … sendTransaction`, worst, urls.length ? `the URL ${describeTarget(urls[0])}` : 'a request with no URL it could read');
    }
    return null;
  }

  // 5. program code that sends transactions
  const envSignals = envClusterSignals(r.env, gameRoot);
  if (r.inlineCode) {
    const ev = codeChainEvidence(r.inlineCode.code, { inline: true, gameRoot });
    if (ev.sends) {
      const signals = [...ev.clusters, ...envSignals.map((s) => s.cluster), ...argClusters(r.argv, gameRoot)];
      const worst = worstCluster(signals.length ? signals : ['unknown']);
      if (!isSafeTarget(worst)) return denyText(`${r.name} code that sends transactions`, worst, signals.length ? 'the URLs and cluster names in the code and environment' : 'code that names no network');
    }
    return null;
  }
  if ((r.scriptFile || r.preloadText) && r.interpreterLang) {
    const text = `${r.scriptFile ? (typeof r.scriptText === 'string' ? r.scriptText : safeReadText(r.scriptFile, 512 * 1024)) || '' : ''}\n${r.preloadText || ''}`;
    if (text) {
      const ev = codeChainEvidence(text, { inline: false, gameRoot });
      if (ev.sends) {
        const signals = [...ev.clusters, ...envSignals.map((s) => s.cluster), ...argClusters(['x', ...(r.scriptArgs || [])], gameRoot)];
        if (signals.includes('mainnet')) {
          const envHit = envSignals.find((s) => s.cluster === 'mainnet');
          return denyText(`${r.name} ${(r.scriptFile || (r.preloadFiles || [])[0] || 'script').split('/').slice(-2).join('/')}`, 'mainnet', envHit ? `${envHit.name} (${describeTarget(envHit.value)})` : 'a mainnet RPC address in the script or its arguments');
        }
      }
    }
  }
  return null;
}

// ---- MCP tools -----------------------------------------------------------------

const WRITE_VERBS = new Set(['write', 'send', 'transfer', 'stake', 'unstake', 'swap', 'sign', 'deploy', 'mint', 'burn', 'airdrop', 'withdraw', 'delegate', 'undelegate', 'execute', 'submit', 'trade', 'buy', 'sell', 'bridge', 'pay',
  'launch', 'close', 'claim', 'lend', 'borrow', 'deposit', 'repay', 'place', 'vote', 'wrap', 'unwrap', 'bid', 'init', 'initialize', 'revoke', 'approve', 'freeze', 'thaw', 'compress', 'decompress', 'liquidate', 'redeem', 'list', 'delist', 'auction', 'harvest', 'lock', 'unlock', 'fund']);
// Generic verbs change chain state only when the tool or action also names a chain object
// (createTokenAccount yes, createWebhook no).
const GENERIC_VERBS = new Set(['create', 'update', 'set', 'add', 'remove', 'cancel', 'open', 'register', 'modify', 'edit', 'change', 'new']);
const CHAIN_OBJECTS = new Set(['token', 'tokens', 'mint', 'account', 'accounts', 'ata', 'nft', 'nfts', 'asset', 'assets', 'pool', 'position', 'order', 'orders', 'vault', 'escrow', 'program', 'transaction', 'tx', 'market', 'collection', 'metadata', 'authority', 'stake', 'validator', 'lookup', 'alt', 'multisig', 'proposal', 'loan', 'liquidity', 'lp', 'sol', 'lamports', 'wallet', 'keypair', 'delegation']);
// Read-only verbs that never sign: "list" is a write verb above (listing an NFT for sale), so
// listing things is read only when the next word is a plural or a known read object.
const READ_LIST_OBJECTS = /^list (\w+s|history|activity)$/;
const SOLANA_WORLD = /(solana|helius|phantom|jupiter|magicblock|metaplex|okx|dflow|svm|spl|anchor|triton|quicknode|solflare|backpack|raydium|orca|meteora|pump|jito|marinade|sanctum|kamino|drift|tensor|magiceden|squads)/i;
const NETWORK_KEYS = /(^|\.)(network|cluster|rpc|rpc_?url|rpcUrl|endpoint|env|environment|chain)$/i;

function words(s) {
  return String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

function hasSolanaAddress(input) {
  return stringLeaves(input).some((l) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(l.value) && (base58Decode(l.value) || []).length === 32);
}

function checkMcp(toolName, toolInput, c) {
  const parts = toolName.split('__');
  const server = parts[1] || '';
  const tool = parts.slice(2).join('__');
  const action = typeof toolInput.action === 'string' ? toolInput.action : '';
  const leaves = stringLeaves(toolInput).filter((l) => !/^(_feedback\w*|_model)$/.test(l.key));
  // Tool names count if any word is a write verb (heliusWrite); action names
  // only if they start with one (transferSol yes, getSendTransactionGuide no).
  const tw = words(tool);
  const aw = words(action);
  const isWrite = (ws, anyWord) => {
    const head = ws.slice(0, 2).join(' ');
    if (READ_LIST_OBJECTS.test(head)) return false;
    const verbs = anyWord ? ws : ws.slice(0, 1);
    if (verbs.some((w) => WRITE_VERBS.has(w))) return true;
    return verbs.some((w) => GENERIC_VERBS.has(w)) && ws.some((w) => CHAIN_OBJECTS.has(w));
  };
  const writey = isWrite(tw, true) || (aw.length > 0 && isWrite(aw, false));
  if (writey && (SOLANA_WORLD.test(server) || SOLANA_WORLD.test(tool) || hasSolanaAddress(toolInput))) {
    // A network named at the top level of the input, or a devnet or local RPC URL, counts as
    // the target; a "network" key buried in a free-form args object might be ignored by the server.
    const net = leaves.filter((l) => NETWORK_KEYS.test(l.key) && !/[.[]/.test(l.key)).map((l) => classifyCluster(l.value, c.gameRoot));
    const urls = leaves.filter((l) => /^(https?|wss?):\/\//i.test(l.value)).map((l) => classifyCluster(l.value, c.gameRoot));
    const signals = [...net, ...urls];
    if (!signals.length || !signals.every(isSafeTarget)) {
      return `\`${tool}${action ? ` ${action}` : ''}\` moves funds or changes chain state, and its input doesn't show that it targets devnet or the local test chain. Claude doesn't send transactions that could touch real money. Use the game's local or devnet scripts, or the human can do this in their own wallet.`;
    }
    return null;
  }
  const sendLeaf = leaves.find((l) => SEND_METHOD.test(l.value));
  if (sendLeaf) {
    const clusters = leaves.flatMap((l) => [...l.value.matchAll(/\b(?:https?|wss?):\/\/[^\s'"`<>)\]}]+/gi)].map((m) => classifyCluster(m[0], c.gameRoot)));
    const worst = worstCluster(clusters.length ? clusters : ['unknown']);
    if (!isSafeTarget(worst)) return denyText(`${tool} with sendTransaction`, worst, clusters.length ? 'the URLs in its input' : 'an input that names no network');
  }
  return null;
}

runGuard('mainnet-guard', (ctx) => {
  const { toolName, toolInput, cwd, home } = ctx;
  const analyses = analyzeCommands(toolName, toolInput, cwd, home);
  { const why = unknownSensitiveReason(analyses, 'mainnet-guard'); if (why) return ctx.deny(why); }
  const roots = gameRootsForCall({ cwd, analyses, home });
  const c = { home, gameRoot: roots[0] || null };
  for (const a of analyses) {
    if (a.truncated && looksSensitive(a.command, 'mainnet-guard')) return ctx.deny('That command is too long or nested for the mainnet check to follow, and it mentions Solana tools or mainnet. Split it into smaller commands.');
    for (const rec of a.records) {
      const v = checkRecord(rec, c);
      if (v) return ctx.deny(v);
    }
  }
  if (isMcp(toolName)) {
    const commandKeys = new Set(analyses.map((x) => x.key).filter(Boolean));
    const rest = Object.fromEntries(Object.entries(toolInput).filter(([k]) => !commandKeys.has(k)));
    const v = checkMcp(toolName, rest, c);
    if (v) return ctx.deny(v);
  }
  return 0;
});

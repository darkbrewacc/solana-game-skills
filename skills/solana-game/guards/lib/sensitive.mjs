// "Does this raw hook input touch Solana keys, wallets, mainnet or the game's
// safety files?" Used when a guard cannot do its full check (node too old,
// an internal error): sensitive input is blocked, everything else goes
// through. run.sh carries the same patterns in POSIX grep -E form; the test
// suite checks the two agree.

// Fields every hook input has that are only paths and ids; they are removed
// first so a folder named "solana-..." does not make everything look sensitive.
const NOISE = /"(transcript_path|cwd|session_id|permission_mode|hook_event_name|prompt_id|scratchpad_dir|agent_id|agent_type|effort|session_title|model|tool_use_id|source|stop_hook_active|_feedback|_feedbackTool|_model)"\s*:\s*("(?:[^"\\]|\\.)*"|true|false|null)/g;
// "description" and "title" are Claude's own labels only on the shell tools; on MCP tools they
// are real payload (an issue body can hold a key), so they are kept there.
const SHELL_TOOL = /"tool_name"\s*:\s*"(Bash|Monitor|PowerShell)"/;
const SHELL_NOISE = /"(title|description)"\s*:\s*("(?:[^"\\]|\\.)*"|true|false|null)/g;

const CLI = /(^|[^A-Za-z0-9_./@-])(solana|solana-keygen|spl-token|anchor|sugar|metaboss|mplx)([\s"';|&)]|\\[nrt]|$)/i;
const KEYS = /\.keys\/|id\.json|keypair|\.config\/solana|\.env\.production/i;
const CHAIN = /mainnet|sendtransaction|sendbundle|heliuswrite|faucet\.solana\.com/i;
const SECRETS = /private key|seed phrase|recovery phrase|secret key|mnemonic/i;
const KEYSHAPE = /\[(\s|\\[nrt])*[0-9]{1,3}((\s|\\[nrt])*,(\s|\\[nrt])*[0-9]{1,3}){31,}|[1-9A-HJ-NP-Za-km-z]{80,}|[0-9a-fA-F]{128}|([0-9]{1,3}(\s|\\[nrt])+){31,}[0-9]{1,3}|((0x)?[0-9a-fA-F]{2}[,: ]+){31,}(0x)?[0-9a-fA-F]{2}|(\\+x[0-9a-fA-F]{2}){32,}/;
const GUARDFILES = /\.claude\/settings|\.claude\/(skills|commands|agents)|\.githooks|scripts\/guard|scripts\/mainnet|scripts\/(check|scan)\.mjs|tests\/security|security\.rs|\.security\.(test|spec)\.|security\.(test|spec)\.|\.solana-game\/(lock|last-check)|solana-games\/node-path/i;
const SUPPLY = /@solana\/web3\.js|@coral-xyz\/anchor|@anchor-lang\/core|solana-bankrun|kit-plugin-(payer|airdrop)|@solana\/kit-plugins|@solana\/(client|react-hooks)|bolt-(lang|cli|sdk)|gum-react-sdk|ephemeral-rollups-sdk|create-solana-dapp|brew\s+install\s+solana/i;
const RPCKEY = /api[-_]?key=/i;
const TWELVE_WORDS = /([a-z]{3,8}[\s,]+){11,}[a-z]{3,8}/;

export function stripNoise(raw) {
  const s = String(raw || '');
  const out = s.replace(NOISE, '');
  return SHELL_TOOL.test(s) ? out.replace(SHELL_NOISE, '') : out;
}

export function looksSensitive(raw, guard) {
  const text = stripNoise(raw);
  if (guard === 'paste-guard') return KEYSHAPE.test(text) || SECRETS.test(text) || TWELVE_WORDS.test(text);
  return CLI.test(text) || KEYS.test(text) || CHAIN.test(text) || SECRETS.test(text) || KEYSHAPE.test(text) || GUARDFILES.test(text) || SUPPLY.test(text) || RPCKEY.test(text);
}

export const PROTECTIVE_GUARDS = ['paste-guard', 'key-guard', 'mainnet-guard', 'rpc-key-guard', 'commit-guard', 'faucet-guard', 'guard-integrity', 'test-tamper-guard', 'supply-chain-guard'];

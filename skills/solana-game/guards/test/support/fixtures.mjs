// Test fixtures: a throwaway game folder and HOME per case. Every private
// key, seed phrase, PEM key and keyed RPC URL is generated at run time, so
// the repository never contains one.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base58Encode, entropyToMnemonic, bip39ChecksumValid, bip39Words } from '../../lib/keys.mjs';
import { guardsHash, watchedHash } from '../../lib/hash.mjs';

export const GUARDS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The package keeps stack.json next to guards/; a game keeps its copy in .solana-game/.
const STACK_JSON = [path.join(GUARDS_DIR, '..', 'stack.json'), path.join(GUARDS_DIR, '..', '..', '.solana-game', 'stack.json')].find((p) => existsSync(p)) || null;
const stackText = () => (STACK_JSON ? readFileSync(STACK_JSON, 'utf8') : JSON.stringify({ id: '2026.11', clusters: {} }));

export function newKeypair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { seed, pub, bytes: Buffer.concat([seed, pub]), pem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
}

function badChecksumPhrase() {
  const words = bip39Words();
  for (;;) {
    const w = entropyToMnemonic(randomBytes(16)).split(' ');
    w[11] = words[(words.indexOf(w[11]) + 1) % words.length];
    if (!bip39ChecksumValid(w)) return w.join(' ');
  }
}

const GENERATORS = {
  'keypair:array': () => JSON.stringify([...newKeypair().bytes]),
  'keypair:array-pretty': () => JSON.stringify([...newKeypair().bytes], null, 2),
  'keypair:base58': () => base58Encode(newKeypair().bytes),
  'keypair:hex': () => newKeypair().bytes.toString('hex'),
  'keypair:base64': () => newKeypair().bytes.toString('base64'),
  'fake:array': () => JSON.stringify([...randomBytes(64)]),
  pubkey: () => base58Encode(newKeypair().pub),
  sig: () => base58Encode(randomBytes(64)),
  'bip39:12': () => entropyToMnemonic(randomBytes(16)),
  'bip39:24': () => entropyToMnemonic(randomBytes(32)),
  'bip39numbered:24': () => entropyToMnemonic(randomBytes(32)).split(' ').map((w, i) => `${i + 1}. ${w}`).join('\n'),
  'bip39bad:12': () => badChecksumPhrase(),
  // a word game's dictionary: hundreds of list words in a row (not a phrase)
  'wordlist:300': () => Array.from({ length: 300 }, () => bip39Words()[randomBytes(2).readUInt16BE(0) % 2048]).join('\n'),
  pem: () => newKeypair().pem,
  'keyedurl:mainnet': () => `https://mainnet.helius-rpc.com/?api-key=${randomUUID()}`,
  'keyedurl:devnet': () => `https://devnet.helius-rpc.com/?api-key=${randomUUID()}`,
};

export function expand(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\{\{([^{}]+?)\}\}/g, (m, key) => {
      if (key in vars) return vars[key];
      if (key.startsWith('b64:')) return Buffer.from(key.slice(4), 'utf8').toString('base64');
      if (GENERATORS[key]) return GENERATORS[key]();
      return m;
    });
  }
  if (Array.isArray(value)) return value.map((v) => expand(v, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v, vars)]));
  return value;
}

const SECURITY_RS = `use turn_duel_tests::*;

#[test]
fn wrong_signer_is_rejected() {
    let result = play_as("mallory");
    assert!(result.is_err());
}

#[test]
fn out_of_turn_is_rejected() {
    let result = play_out_of_turn();
    assert_eq!(result.unwrap_err().to_string(), "It's not your turn.");
}

#[test]
fn early_timeout_is_rejected() {
    assert!(claim_timeout_early().is_err());
}
`;

const ATTACKS_TS = `import { it, expect } from 'vitest';
import { replayReveal } from '../../src/kernel/index';

it('rejects a replayed reveal', () => {
  expect(() => replayReveal()).toThrow();
});
`;

export function gameFiles() {
  return {
    '.solana-game/state.json': JSON.stringify({ milestone: 'practice', mode: 'practice', network: 'none', lastCheck: null, checkpoints: [] }, null, 2),
    '.solana-game/lock.json': JSON.stringify({ stack: '2026.11', template: 'turn-duel', templateVersion: 'test', kernelHash: 'not-recorded', guardsHash: '{{guardsHash}}' }, null, 2),
    '.solana-game/stack.json': stackText(),
    'game.config.json': JSON.stringify({ name: 'Test Duel' }),
    'Anchor.toml': '[provider]\ncluster = "localnet"\nwallet = ".keys/local/game-master.json"\n\n[scripts]\ntest = "cargo test"\nseed = "solana transfer -um 11111111111111111111111111111111 1"\n',
    'package.json': JSON.stringify({
      name: 'test-duel',
      private: true,
      scripts: {
        dev: 'vite',
        keys: 'node scripts/keys.mjs',
        share: 'node scripts/share-devnet.mjs',
        deploy: 'solana program deploy target/deploy/turn_duel.so',
        'deploy:prod': 'solana program deploy -um target/deploy/turn_duel.so',
        'deploy:local': 'solana program deploy -ul target/deploy/turn_duel.so',
        sneaky: "bash -c 'solana transfer --url mainnet-beta 11111111111111111111111111111111 1'",
        nested: 'npm run deploy:prod',
        'reset-guards': 'rm -rf scripts/guard',
        test: 'vitest run',
      },
      dependencies: { '@solana/kit': '8.6.0' },
    }, null, 2),
    '.gitignore': '.keys/\n.env\n.env.*\n!.env.example\nnode_modules/\n',
    '.claude/settings.json': '{ "permissions": { "deny": [] } }\n',
    '.githooks/pre-commit': '#!/bin/sh\nnode scripts/scan.mjs --staged\n',
    'scripts/guard/run.sh': '#!/bin/sh\n# stand-in copy for the tests\n',
    'scripts/keys.mjs': '// stand-in for the keys script\n',
    'scripts/share-devnet.mjs': "const rpc = 'https://api.devnet.solana.com';\n// await sendAndConfirmTransaction(tx)\n",
    'scripts/mainnet/deploy.mjs': '// human-only mainnet step\n',
    'programs/turn_duel/src/lib.rs': '// the rulebook\n',
    'programs/turn_duel/tests/security.rs': SECURITY_RS,
    'tests/security/MANIFEST.json': JSON.stringify({ baseline: 3, tests: ['wrong_signer_is_rejected', 'out_of_turn_is_rejected', 'early_timeout_is_rejected'] }, null, 2),
    'tests/security/attacks.test.ts': ATTACKS_TS,
    'src/kernel/index.ts': 'export function replayReveal() { throw new Error("replay"); }\n',
    'src/main.ts': 'console.log("hello");\n',
    '.keys/local/game-master.json': '{{keypair:array}}',
    '.keys/devnet/deployer.json': '{{keypair:array}}',
  };
}

function writeTree(base, files) {
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) { rmSync(path.join(base, rel), { force: true, recursive: true }); continue; }
    const p = path.join(base, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
}

function runGit(cwd, args, home) {
  const r = spawnSync('git', ['-c', 'user.name=guard-test', '-c', 'user.email=guard-test@localhost', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', LC_ALL: 'C' },
  });
  if (r.status !== 0) throw new Error(`fixture git ${args.join(' ')} failed: ${r.stderr}`);
}

// Builds the folders for one case and returns the placeholder values.
export function buildCase(c) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'sg-guard-'));
  const home = path.join(tmp, 'home');
  const game = path.join(tmp, 'game');
  const plain = path.join(tmp, 'project');
  mkdirSync(home, { recursive: true });
  const vars = { tmp, home, game, plain, guards: GUARDS_DIR };

  const homeFiles = {};
  if (c.homeConfig !== 'none') homeFiles['.config/solana/cli/config.yml'] = `---\njson_rpc_url: "${c.homeConfig || 'http://127.0.0.1:8899'}"\nwebsocket_url: ""\nkeypair_path: ${home}/.config/solana/id.json\ncommitment: confirmed\n`;
  writeTree(home, expand({ ...homeFiles, ...(c.homeFiles || {}) }, vars));

  const fixture = c.fixture || 'game';
  const base = fixture === 'plain' ? plain : game;
  mkdirSync(base, { recursive: true });
  const files = fixture === 'game' ? { ...gameFiles(), ...(c.files || {}) } : { ...(c.files || {}) };
  const expanded = expand(files, vars);
  writeTree(base, expanded);

  // values that depend on the files themselves
  if (fixture === 'game') {
    vars.guardsHash = guardsHash(game);
    vars.watchedHash = watchedHash(game);
    for (const [rel, content] of Object.entries(expanded)) {
      if (typeof content === 'string' && /\{\{(guardsHash|watchedHash)\}\}/.test(content)) writeFileSync(path.join(base, rel), expand(content, vars));
    }
  }
  if (c.afterFiles) writeTree(base, expand(c.afterFiles, vars));
  for (const g of c.git || []) runGit(base, Array.isArray(g) ? g : g.split(' '), home);
  if (c.afterGit) writeTree(base, expand(c.afterGit, vars));
  return { vars, cleanup: () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } } };
}

// Turns the short forms used in the case files into a full hook input.
export function caseInput(c, vars) {
  if (c.input) return expand(c.input, vars);
  const cwd = expand(c.cwd || (c.fixture === 'plain' ? '{{plain}}' : '{{game}}'), vars);
  const common = { session_id: 'test-session', transcript_path: path.join(vars.tmp, 'transcript.jsonl'), cwd, permission_mode: 'bypassPermissions' };
  if (c.prompt !== undefined) return { ...common, hook_event_name: 'UserPromptSubmit', prompt: expand(c.prompt, vars) };
  if (c.event === 'Stop') return { ...common, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Done.', ...expand(c.extra || {}, vars) };
  if (c.event === 'SessionStart') return { ...common, hook_event_name: 'SessionStart', source: 'startup', ...expand(c.extra || {}, vars) };
  if (c.bash !== undefined) return { ...common, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: expand(c.bash, vars), description: 'test' }, tool_use_id: 'toolu_test' };
  return { ...common, hook_event_name: 'PreToolUse', tool_name: c.tool, tool_input: expand(c.toolInput || {}, vars), tool_use_id: 'toolu_test' };
}

export function exists(p) {
  return existsSync(p);
}

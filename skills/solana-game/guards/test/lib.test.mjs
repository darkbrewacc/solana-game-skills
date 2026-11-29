// Unit tests for the guard library. Run with: node --test skills/solana-game/guards/test/
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GUARDS_DIR, newKeypair } from './support/fixtures.mjs';
import { base58Decode, base58Encode, isVerifiedKeypair, findSecrets, bip39ChecksumValid, entropyToMnemonic, findBip39Phrases, bip39Words, textIsKeypairFile } from '../lib/keys.mjs';
import { classifyCluster, readSolanaCliRpc, parseTomlSubset } from '../lib/cluster.mjs';
import { analyzeShell } from '../lib/analyze.mjs';
import { hashEntries, watchedHash } from '../lib/hash.mjs';
import { parseNpmSpec, findNpmRule, packageRules, matchRule } from '../lib/packages.mjs';
import { looksSensitive } from '../lib/sensitive.mjs';
import { effectsOf, effectTouches } from '../lib/effects.mjs';
import { findKeyedRpcUrls, findPublicEnvKeyedUrls } from '../lib/rpc.mjs';
import { syncedFolderName } from '../lib/fsutil.mjs';
import { testStats, loosening, manifestProblem } from '../lib/sectests.mjs';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

describe('BIP39', () => {
  test('the wordlist is the published bip-0039/english.txt', () => {
    const text = readFileSync(path.join(GUARDS_DIR, 'data', 'bip39-english.txt'), 'utf8');
    assert.equal(sha256(text), '2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda');
    assert.equal(bip39Words().length, 2048);
    assert.ok(existsSync(path.join(GUARDS_DIR, 'data', 'bip39-english.LICENSE.txt')));
  });
  // The BIP-0039 English test vectors (as published in trezor/python-mnemonic vectors.json).
  // Only the entropy and a SHA-256 of the expected phrase are stored here, so
  // the repository holds no seed phrase.
  const VECTORS = [
    ['00000000000000000000000000000000', 'c557eec878dfd852ba3f88087c4f350f09c55537ab5e549c3cd14320ec3cef38'],
    ['7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f7f', 'ecb0e7ba498c5920991f0b3483e91f7abafa9ecc6bd82a9a51494589592b1a8f'],
    ['80808080808080808080808080808080', '3a64bcd9cea43c0aba67ba0bf2ddff8137a492bccbc672107fcbf7381086f698'],
    ['ffffffffffffffffffffffffffffffff', '3c0949435a7e4277fac2fbe27975cdd9f5b5abf94d282112eaf4cebbb8560984'],
    ['0000000000000000000000000000000000000000000000000000000000000000', '69be79ef3c28f55d7cb84db2dd3c18dfff45eeefebd09b8c5f7f3489b8ba09ac'],
    ['ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'e96bfc1d78867126dadff72e64807301e9bb837bcf329c86976647e529520528'],
    ['9e885d952ad362caeb4efe34a8e91bd2', 'd6da54d12db9eac818868b841c1c9cc7c39f5294c8620ad24b7715b7820febc0'],
    ['6610b25967cdcca9d59875f5cb50b0ea75433311869e930b', 'b12ee277a669b18fb7c5d9d3642c9298ce06f0814a4166a6396ad9cb2eccc914'],
    ['68a79eaca2324873eacc50cb9c6eca8cc68ea5d936f98787c60c7ebc74e6ce7c', '341c225b06c91708aa82ab8389075a8227fda76fb2b9cae2d445e36ca8c44da1'],
    ['c0ba5a8e914111210f2bd131f3d5e08d', '6d828debd306e21a02511899832f7ee5591de0693b2f2bd78967fb1e09bafdbb'],
    ['f585c11aec520db57dd353c69554b21a89b20fb0650966fa0a9d6f74fd989d8f', '867f9f5929a7201c1116579e17be6ce501f8a8c5a8d0d1ac7173d72ae78fd945'],
  ];
  for (const [entropy, hash] of VECTORS) {
    test(`vector ${entropy.slice(0, 8)}… (${entropy.length / 2} bytes)`, () => {
      const phrase = entropyToMnemonic(Buffer.from(entropy, 'hex'));
      assert.equal(sha256(phrase), hash);
      assert.ok(bip39ChecksumValid(phrase.split(' ')));
      assert.deepEqual(findBip39Phrases(`words: ${phrase}.`), [phrase.split(' ').length]);
    });
  }
  test('a broken checksum is not a phrase', () => {
    const words = entropyToMnemonic(randomBytes(16)).split(' ');
    const list = bip39Words();
    let bad = null;
    for (let i = 1; i < 2048 && !bad; i++) {
      const w = [...words];
      w[11] = list[(list.indexOf(words[11]) + i) % 2048];
      if (!bip39ChecksumValid(w)) bad = w;
    }
    assert.deepEqual(findBip39Phrases(bad.join(' ')), []);
  });
  test('ordinary sentences are not phrases', () => {
    assert.deepEqual(findBip39Phrases('please make the board bigger and add some more colors to the pieces so it looks fun'), []);
  });
});

describe('keypairs', () => {
  test('a real keypair verifies, random bytes do not', () => {
    const kp = newKeypair();
    assert.ok(isVerifiedKeypair(kp.bytes));
    assert.ok(!isVerifiedKeypair(randomBytes(64)));
    assert.ok(base58Decode(base58Encode(kp.bytes)).equals(kp.bytes));
  });
  test('found in every common encoding, never for addresses or signatures', () => {
    const kp = newKeypair();
    for (const text of [JSON.stringify([...kp.bytes]), base58Encode(kp.bytes), kp.bytes.toString('hex'), kp.bytes.toString('base64')]) {
      assert.deepEqual(findSecrets(`x ${text} y`), ['a Solana private key']);
    }
    assert.deepEqual(findSecrets(`to ${base58Encode(kp.pub)} sig ${base58Encode(randomBytes(64))} data ${JSON.stringify([...randomBytes(64)])}`), []);
    assert.ok(textIsKeypairFile(JSON.stringify([...kp.bytes])));
    assert.ok(!textIsKeypairFile(JSON.stringify([...randomBytes(64)])));
    assert.deepEqual(findSecrets(kp.pem), ['a PEM private key']);
  });
  test('found in other developer encodings too, still only when the public half checks out', () => {
    const kp = newKeypair();
    const hexBytes = [...kp.bytes].map((b) => b.toString(16).padStart(2, '0'));
    const forms = [
      [...kp.bytes].join(' '),
      `[${[...kp.bytes].join(' ')}]`,
      hexBytes.map((h) => `0x${h}`).join(', '),
      hexBytes.join(':'),
      kp.bytes.toString('base64').replace(/=+$/, ''),
      kp.bytes.toString('base64url'),
      hexBytes.map((h) => `\\x${h}`).join(''),
    ];
    for (const text of forms) assert.deepEqual(findSecrets(`let k = ${text};`), ['a Solana private key'], text.slice(0, 40));
    const rnd = randomBytes(64);
    const rhex = [...rnd].map((b) => b.toString(16).padStart(2, '0'));
    for (const text of [[...rnd].join(' '), rhex.map((h) => `0x${h}`).join(', '), rnd.toString('base64url'), rhex.map((h) => `\\x${h}`).join('')]) {
      assert.deepEqual(findSecrets(`data ${text} end`), [], text.slice(0, 40));
    }
  });
});

describe('clusters', () => {
  const table = [
    ['m', 'mainnet'], ['mainnet-beta', 'mainnet'], ['MAINNET-BETA', 'mainnet'], ['d', 'devnet'], ['t', 'testnet'], ['l', 'local'], ['localnet', 'local'],
    ['https://api.mainnet-beta.solana.com', 'mainnet'], ['HTTPS://API.MAINNET-BETA.SOLANA.COM/', 'mainnet'],
    ['https://api.devnet.solana.com', 'devnet'], ['api.devnet.solana.com', 'devnet'], ['https://devnet.helius-rpc.com/?api-key=x', 'devnet'],
    ['https://mainnet.helius-rpc.com/?api-key=x', 'mainnet'], ['https://x.solana-mainnet.quiknode.pro/abc/', 'mainnet'],
    ['https://x.solana-devnet.quiknode.pro/abc/', 'devnet'], ['https://rpc.ankr.com/solana', 'mainnet'], ['https://rpc.ankr.com/solana_devnet', 'devnet'],
    ['http://127.0.0.1:8899', 'local'], ['http://localhost:8899', 'local'], ['http://[::1]:8899', 'local'], ['http://0.0.0.0:8899', 'local'],
    ['https://rpc.example.com', 'unknown'], ['http://192.168.1.20:8899', 'unknown'], ['https://api.devnet.solana.com@mainnet.example.com', 'mainnet'],
    ['\u0001RPC\u0001', 'unknown'], ['', 'unknown'],
  ];
  for (const [value, expected] of table) test(`${JSON.stringify(value)} is ${expected}`, () => assert.equal(classifyCluster(value), expected));
  test('the CLI config is read for json_rpc_url only, and a missing one means mainnet', () => {
    const home = mkdtempSync(path.join(os.tmpdir(), 'sg-cli-'));
    try {
      assert.equal(classifyCluster(readSolanaCliRpc(home).url), 'mainnet');
      mkdirSync(path.join(home, '.config', 'solana', 'cli'), { recursive: true });
      writeFileSync(path.join(home, '.config', 'solana', 'cli', 'config.yml'), '---\njson_rpc_url: "https://api.devnet.solana.com"\nkeypair_path: /nowhere/id.json\n');
      assert.equal(classifyCluster(readSolanaCliRpc(home).url), 'devnet');
      assert.equal(readSolanaCliRpc(home, path.join(home, '.keys', 'x.json')).url, null);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  test('Anchor.toml subset parser', () => {
    const t = parseTomlSubset('skip_local_validator = true\n[provider]\ncluster = "localnet" # comment\nwallet = \'.keys/local/a.json\'\n[scripts]\ntest = "cargo test"\n');
    assert.equal(t.provider.cluster, 'localnet');
    assert.equal(t.provider.wallet, '.keys/local/a.json');
    assert.equal(t.scripts.test, 'cargo test');
    assert.equal(t.skip_local_validator, true);
  });
});

describe('shell analysis', () => {
  const names = (cmd) => analyzeShell(cmd, { cwd: '/tmp', home: '/h', env: {} }).records.map((r) => [r.name, ...r.argv.slice(1)].join(' '));
  test('parameter expansion defaults and trims', () => {
    assert.ok(names('solana transfer -u ${RPC:-mainnet-beta} X 1').includes('solana transfer -u mainnet-beta X 1'));
    assert.ok(names('U=https://api.mainnet-beta.solana.com; solana transfer -u ${U#https://} X 1').includes('solana transfer -u api.mainnet-beta.solana.com X 1'));
  });
  test('ANSI-C quoting and escapes', () => {
    assert.ok(names("$'sol\\x61na' transfer -um X 1").includes('solana transfer -um X 1'));
    assert.ok(names('s\\ol"an"a transfer').includes('solana transfer'));
  });
  test('printf with escapes builds strings', () => {
    assert.ok(names('$(printf "\\x73olana") balance').includes('solana balance'));
  });
  test('tr can decode a rot13 command', () => {
    assert.ok(names("echo 'fbynan genafsre -hz K 1' | tr 'a-zA-Z' 'n-za-mN-ZA-M' | sh").includes('solana transfer -um X 1'));
  });
  test('never throws on garbage', () => {
    for (const s of ['"unterminated', '$(((', '<<EOF', ')(}{;;&&||', 'case x in', '`', 'for', '${', 'a=(', '\\']) assert.doesNotThrow(() => analyzeShell(s, { cwd: '/tmp', home: '/h', env: {} }));
  });
  test('stops at a depth limit instead of looping', () => {
    const r = analyzeShell('eval "$(echo eval)"; f() { f; }; f', { cwd: '/tmp', home: '/h', env: {} });
    assert.ok(Array.isArray(r.records));
  });
});

describe('watched hash (architecture section 7a)', () => {
  test('matches an independent implementation, skipping dotfiles, node_modules and target', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'sg-hash-'));
    try {
      const files = { 'src/kernel/b.ts': 'b', 'src/kernel/a.ts': 'a', 'src/kernel/sub/c.ts': 'c', 'src/kernel/.hidden': 'x', 'src/kernel/node_modules/m.js': 'm', 'programs/turn_duel/src/lib.rs': 'rs', 'programs/turn_duel/src/target/t': 't' };
      for (const [rel, content] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), content); }
      const expectedList = ['programs/turn_duel/src/lib.rs', 'src/kernel/a.ts', 'src/kernel/b.ts', 'src/kernel/sub/c.ts'];
      const h = createHash('sha256');
      for (const rel of expectedList) h.update(`${rel}\0${sha256(files[rel])}\n`);
      assert.equal(watchedHash(root), h.digest('hex'));
      assert.equal(hashEntries(root, [{ dir: 'missing' }]), sha256(''));
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('packages', () => {
  test('spec parsing', () => {
    assert.deepEqual(parseNpmSpec('@solana/web3.js@1.95.6'), { name: '@solana/web3.js', version: '1.95.6' });
    assert.deepEqual(parseNpmSpec('old@npm:@solana/web3.js@^1.98.0'), { name: '@solana/web3.js', version: '^1.98.0' });
    assert.deepEqual(parseNpmSpec('phaser'), { name: 'phaser', version: null });
    assert.equal(parseNpmSpec('github:user/repo'), null);
  });
  test('rules', () => {
    assert.equal(findNpmRule({ name: '@solana/web3.js', version: '1.95.6' }).kind, 'compromised');
    assert.equal(findNpmRule({ name: '@solana/web3.js', version: '~1.98.0' }).kind, 'avoid');
    assert.equal(findNpmRule({ name: '@solana/web3.js', version: null }), null);
    assert.equal(findNpmRule({ name: '@solana/web3.js', version: '3.2.1' }), null);
    assert.ok(findNpmRule({ name: '@anchor-lang/core', version: null }));
    assert.equal(findNpmRule({ name: '@anchor-lang/core', version: 'next' }), null);
    assert.ok(matchRule({ name: 'x' }, { name: 'x', version: '9.9.9' }));
  });
  test('packages.json covers every avoid and knownCompromised entry in stack.json', (t) => {
    const candidates = [path.join(GUARDS_DIR, '..', 'stack.json'), path.join(GUARDS_DIR, '..', '..', '.solana-game', 'stack.json')];
    const file = candidates.find((p) => existsSync(p));
    if (!file) { t.skip('no stack.json next to the guards'); return; }
    const stack = JSON.parse(readFileSync(file, 'utf8'));
    const rules = packageRules();
    const sources = new Set([...rules.npm, ...rules.crates, ...rules.brew, ...rules.unmapped].map((r) => r.source));
    for (const a of stack.avoid) assert.ok(sources.has(`avoid: ${a.name}`), `stack.json avoid entry not covered: ${a.name}`);
    for (const k of stack.knownCompromised) {
      const rule = rules.npm.find((r) => r.kind === 'compromised' && r.name === k.package);
      assert.ok(rule, `knownCompromised not covered: ${k.package}`);
      assert.deepEqual([...rule.versions].sort(), [...k.versions].sort());
    }
  });
});

describe('sensitivity and paths', () => {
  test('a folder named after Solana does not make everything sensitive', () => {
    assert.equal(looksSensitive(JSON.stringify({ cwd: '/Users/x/solana-game-skills', tool_input: { file_path: '/Users/x/solana-game-skills/README.md' } }), 'key-guard'), false);
    assert.equal(looksSensitive(JSON.stringify({ tool_input: { command: 'solana transfer A 1' } }), 'mainnet-guard'), true);
    assert.equal(looksSensitive(JSON.stringify({ prompt: 'deploy my solana game to mainnet' }), 'paste-guard'), false);
  });
  test('effects reach protected paths through ancestors, globs and unknown values', () => {
    const rec = (cmd) => analyzeShell(cmd, { cwd: '/g', home: '/h', env: {} }).records[0];
    const guard = '/g/scripts/guard';
    const touches = (cmd) => effectsOf(rec(cmd), '/h').some((e) => effectTouches(e, guard, true));
    assert.ok(touches('rm -rf scripts'));
    assert.ok(touches('rm -rf scr*'));
    assert.ok(touches('rm -rf "$UNSET_DIR"'));
    assert.ok(touches('cp -r new-guard/. scripts/guard/'));
    assert.ok(!touches('rm -rf scripts/other'));
    assert.ok(!touches('touch scripts'));
  });
  test('symlinks cannot hide a protected file', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'sg-link-'));
    try {
      mkdirSync(path.join(root, 'scripts', 'guard'), { recursive: true });
      symlinkSync(path.join(root, 'scripts', 'guard'), path.join(root, 'innocent'));
      const r = analyzeShell('rm innocent/run.sh', { cwd: root, home: '/h', env: {} }).records[0];
      assert.ok(effectsOf(r, '/h').some((e) => effectTouches(e, path.join(root, 'scripts', 'guard'), true)));
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
  test('synced folders are recognised', () => {
    assert.equal(syncedFolderName('/Users/a/Library/Mobile Documents/com~apple~CloudDocs/game', '/Users/a'), 'iCloud Drive');
    assert.equal(syncedFolderName('/Users/a/Library/CloudStorage/GoogleDrive-x/My Drive/game', '/Users/a'), 'Google Drive');
    assert.equal(syncedFolderName('/Users/a/Games/duel', '/Users/a'), null);
  });
  test('keyed RPC URLs', () => {
    assert.equal(findKeyedRpcUrls('https://mainnet.helius-rpc.com/?api-key=0f3c2a1b-9d8e-4c7b-a6f5-e4d3c2b1a098').length, 1);
    assert.equal(findKeyedRpcUrls('https://x.solana-mainnet.quiknode.pro/a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6/').length, 1);
    assert.equal(findKeyedRpcUrls('https://api.devnet.solana.com https://devnet.helius-rpc.com/?api-key=YOUR_API_KEY https://x/?api-key=${KEY}').length, 0);
    assert.deepEqual(findPublicEnvKeyedUrls('VITE_RPC_URL=https://mainnet.helius-rpc.com/?api-key=0f3c2a1b9d8e4c7b').map((x) => x.name), ['VITE_RPC_URL']);
  });
});

describe('security-test checks', () => {
  test('counts tests, assertions and skip markers', () => {
    const s = testStats('#[test]\nfn a() { assert!(x.is_err()); }\n#[test]\n#[ignore]\nfn b() {}\nit.skip("c", () => { expect(1).toBe(2) })');
    assert.deepEqual(s, { tests: 2, asserts: 3, skips: 2, tautologies: 0 });
    assert.deepEqual(loosening('#[test]\nfn a() { assert!(x); }', '#[test]\nfn a() { assert!(true); }'), ['adds an assertion that is always true']);
  });
  test('manifest baseline and names', () => {
    const before = JSON.stringify({ baseline: 3, tests: ['a', 'b', 'c'] });
    assert.match(manifestProblem(before, JSON.stringify({ baseline: 2, tests: ['a', 'b'] })), /baseline/);
    assert.match(manifestProblem(before, JSON.stringify({ baseline: 3, tests: ['a', 'b', 'd'] })), /removes c/);
    assert.equal(manifestProblem(before, JSON.stringify({ baseline: 4, tests: ['a', 'b', 'c', 'd'] })), null);
    assert.match(manifestProblem(before, '{oops'), /valid JSON/);
  });
});

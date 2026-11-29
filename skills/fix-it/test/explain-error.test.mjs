// Tests for the fix-it error catalogue and explain-error.mjs. Run: node --test skills/fix-it/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanText, compileCatalogue, errorRange, explain, extractDetails, loadCatalogue, parseArgs } from '../explain-error.mjs';

const SKILL = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(SKILL, 'explain-error.mjs');
const CATALOGUE = join(SKILL, 'errors.json');
const FIXTURES = join(SKILL, 'fixtures');

const entries = loadCatalogue(CATALOGUE);
const compiled = compileCatalogue(entries, (msg) => {
  throw new Error(msg);
});
const fixture = (id) => readFileSync(join(FIXTURES, `${id}.txt`), 'utf8');
const winner = (text) => explain(text, compiled).entry?.id ?? null;

function run(args, { input, cwd } = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { input: input ?? '', encoding: 'utf8', cwd: cwd ?? SKILL });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// ---------------------------------------------------------------------------------------------
// The catalogue's shape

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REQUIRED = ['id', 'match', 'sentence', 'cause', 'fixId', 'autoFix', 'steps', 'provenance', 'source'];

test('errors.json holds 25 to 35 entries with unique ids', () => {
  assert.ok(entries.length >= 25 && entries.length <= 35, `found ${entries.length} entries`);
  const ids = entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, 'ids must be unique');
});

test('every entry has every field, with the right type', () => {
  for (const e of entries) {
    for (const key of REQUIRED) assert.ok(key in e, `${e.id} is missing ${key}`);
    assert.match(e.id, KEBAB, `${e.id}: id must be kebab-case`);
    assert.match(e.fixId, KEBAB, `${e.id}: fixId must be kebab-case`);
    assert.equal(typeof e.autoFix, 'boolean', `${e.id}: autoFix must be true or false`);
    assert.ok(Array.isArray(e.match) && e.match.length > 0, `${e.id}: match needs at least one pattern`);
    assert.ok(e.match.every((m) => typeof m === 'string' && m.length > 0), `${e.id}: patterns are non-empty strings`);
    for (const key of ['sentence', 'cause', 'source']) assert.ok(typeof e[key] === 'string' && e[key].trim(), `${e.id}: ${key} must be text`);
    assert.ok(Array.isArray(e.steps) && e.steps.length >= 1 && e.steps.length <= 8, `${e.id}: 1 to 8 steps`);
    assert.ok(e.steps.every((s) => typeof s === 'string' && s.trim()), `${e.id}: steps are text`);
    assert.ok(['captured', 'upstream-source'].includes(e.provenance), `${e.id}: provenance is captured or upstream-source`);
    if (e.provenance === 'upstream-source') assert.match(e.source, /^https:\/\//, `${e.id}: an upstream source is a URL`);
    else assert.doesNotMatch(e.source, /^https?:\/\//, `${e.id}: a captured source names the command that was run`);
  }
});

test('every pattern compiles and none matches empty or harmless text', () => {
  const harmless = 'All checks passed. The match finished: X won. Saved on chain.\n';
  for (const e of entries) {
    for (const source of e.match) {
      const re = new RegExp(source, 'im');
      assert.equal(re.test(''), false, `${e.id}: /${source}/ matches empty text`);
      assert.equal(re.test(harmless), false, `${e.id}: /${source}/ matches harmless text`);
    }
  }
});

test('the generic Anchor custom error entry stays last', () => {
  assert.equal(entries.at(-1).id, 'anchor-custom-error');
});

test('every fix id is documented in references/auto-fix-policy.md', () => {
  const policy = readFileSync(join(SKILL, 'references', 'auto-fix-policy.md'), 'utf8');
  for (const fixId of new Set(entries.map((e) => e.fixId))) {
    assert.ok(policy.includes(`\`${fixId}\``), `${fixId} has no row in references/auto-fix-policy.md`);
  }
});

test('autoFix entries start with a step that needs no yes', () => {
  for (const e of entries.filter((x) => x.autoFix)) {
    assert.doesNotMatch(e.steps[0], /^Ask first/i, `${e.id}: autoFix is true, so its first step must be safe to run without asking`);
  }
});

// ---------------------------------------------------------------------------------------------
// Fixtures: every entry matches its own captured or upstream output, and wins it

test('every entry has a fixture and every fixture has an entry', () => {
  const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.txt')).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual(files, entries.map((e) => e.id).sort());
});

for (const e of entries) {
  test(`fixture ${e.id}: matches its own patterns and wins`, () => {
    const text = fixture(e.id);
    const own = compiled.find((c) => c.entry.id === e.id);
    assert.ok(own.patterns.some((re) => re.test(cleanText(text))), `none of ${e.id}'s patterns match fixtures/${e.id}.txt`);
    assert.equal(winner(text), e.id, `fixtures/${e.id}.txt should explain as ${e.id}`);
  });
}

test('fixtures never contain local user paths', () => {
  for (const file of readdirSync(FIXTURES)) {
    const text = readFileSync(join(FIXTURES, file), 'utf8');
    assert.doesNotMatch(text, /\/Users\/[^/\s]+\/|\/home\/(?!player\/)[^/\s]+\/|claude-\d+|scratch-workspaces/, `${file} has a local path`);
  }
});

// ---------------------------------------------------------------------------------------------
// The right entry wins when several could match

const CHOOSE = [
  // Anchor client logs: the System Program's line is more specific than the bare number.
  ['account-already-in-use', [
    'Program 11111111111111111111111111111111 invoke [2]',
    'Create Account: account Address { address: BGA5PSQ3jsfYqaxoozXpXHW9qkmsDko1SGp3NrRwcsrC, base: None } already in use',
    'Program 11111111111111111111111111111111 failed: custom program error: 0x0',
  ].join('\n')],
  ['insufficient-funds-rent', 'Transfer: insufficient lamports 1000, need 1500000\nProgram 11111111111111111111111111111111 failed: custom program error: 0x1'],
  ['anchor-account-not-initialized', 'Program log: AnchorError caused by account: player_stats. Error Code: AccountNotInitialized. Error Number: 3012. Error Message: The program expected this account to be already initialized.\nProgram CXCWPXo9ajogrUnnii6vjnEGXMzL4LK38JwfSgf9Tafv failed: custom program error: 0xbc4'],
  ['anchor-account-not-initialized', 'Error processing Instruction 0: custom program error: 0xbc4'],
  ['anchor-constraint-seeds', 'SolanaError: Custom program error: #2006'],
  ['anchor-account-did-not-deserialize', '{"err":{"InstructionError":[0,{"Custom":3003}]}}'],
  ['anchor-custom-error', 'Program log: AnchorError thrown in programs/turn_duel/src/lib.rs:88. Error Code: NotYourTurn. Error Number: 6000. Error Message: It\'s not your turn.'],
  // Kit's fetch of a missing save slot is not the same as an empty fee payer.
  ['anchor-account-not-initialized', 'SolanaError: Account not found at address: 8dbjNRnbcazrobquxt9bLsnqYshdBTaLTEdNw57S3ur5'],
  ['insufficient-funds-fee', '{"jsonrpc":"2.0","result":{"value":{"err":"AccountNotFound","logs":[]}}}'],
  ['insufficient-funds-fee', 'Transaction simulation failed: Attempt to debit an account but found no record of a prior credit.'],
  // Kit production builds print numbers instead of messages.
  ['blockhash-expired', 'Solana error #7050008; Decode this error by running `npx @solana/errors decode -- 7050008`'],
  ['blockhash-expired', 'Solana error #1; Decode this error by running `npx @solana/errors decode -- 1`'],
  // Disk: a watcher limit is not a full disk.
  ['linux-file-watchers', "Error: ENOSPC: System limit for number of file watchers reached, watch '/home/player/my-game/target'"],
  ['disk-full', 'error: could not write output: No space left on device (os error 28)'],
  // The root cause wins over what it causes.
  ['surfpool-not-found', 'zsh:1: command not found: surfpool\nError: connect ECONNREFUSED 127.0.0.1:8899'],
  ['port-in-use', 'Error: listen EADDRINUSE: address already in use 127.0.0.1:8899\nError: connect ECONNREFUSED 127.0.0.1:8899'],
  ['local-chain-down', 'Unable to get latest blockhash. Surfpool validator does not look started. Check .surfpool/logs/ directory for errors.'],
  ['local-chain-down', 'Error: error sending request for url (http://127.0.0.1:8899/): error trying to connect: tcp connect error: Connection refused (os error 61)'],
  ['port-in-use', 'Error: Port 5173 is already in use'],
  ['port-in-use', 'Error: Address already in use (os error 48)'],
  // Guards beat the words they quote. The "Blocked by solana-games (...)" and "Your message was not
  // sent" forms come from skills/solana-game/guards/lib/io.mjs; the reasons here are samples.
  ['rpc-key-guard-blocked', 'PreToolUse:Write hook error: rpc-key-guard: keyed RPC URL in VITE_RPC_URL'],
  ['rpc-key-guard-blocked', 'Blocked by solana-games (rpc-key-guard): this puts an RPC address with an API key into VITE_RPC_URL, which every player can read.'],
  ['guard-denied', 'PreToolUse:Bash hook error: mainnet-guard: blocked solana program deploy aimed at mainnet'],
  ['guard-denied', 'Blocked by solana-games (mainnet-guard): this deploy is aimed at mainnet, and the wallet cluster does not match.'],
  ['guard-denied', 'Your message was not sent (solana-games paste-guard). It contains what looks like a private key.'],
  ['guard-denied', 'UserPromptSubmit operation blocked by hook: paste-guard found a private key'],
  // Toolchain: the specific trap beats the generic missing tool.
  ['brew-solana', 'zsh:1: command not found: cargo-build-sbf'],
  ['macos-clt-missing', 'xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun\nzsh:1: command not found: git'],
  ['solana-tools-missing', 'bash: anchor: command not found'],
  ['anchor-version-mismatch', 'anchor-cli 0.31.1'],
  // Anchor CLI messages (otter-sec/anchor v1.2.2 cli/src/lib.rs and cli/src/checks.rs).
  ['anchor-toolchain-404', 'Command not installed: `agave-install`. See https://github.com/anza-xyz/agave/wiki/Agave-Transition, installing...'],
  ['anchor-toolchain-404', 'Failed to override `solana` version to 4.2.2, using 2.1.0 instead'],
  ['anchor-version-mismatch', 'WARNING: `anchor-lang` version(1.2.2) and the current CLI version(0.31.1) don\'t match.'],
  ['anchor-version-mismatch', 'Failed to install `anchor`: failed to install `anchor` 1.2.2 with avm, using 0.31.1 instead'],
  // Lines doctor.mjs prints.
  ['node-too-old', 'Node.js 20.11.0 is too old: this package needs 22.20.0 or later.'],
  ['brew-solana', 'cargo-build-sbf is missing. It comes with the official Solana release and builds the on-chain rules.'],
  ['anchor-toolchain-404', 'Anchor.toml sets [toolchain] solana_version = "4.2.2", so anchor build tries to download a Solana installer, which can fail with HTTP 404.'],
  ['anchor-version-mismatch', 'Anchor CLI 0.31.1 (found via anchor on your PATH); this stack pins 1.2.2.'],
  ['git-missing', 'git is not installed. Games save checkpoints with git.'],
  // Wallets and servers.
  ['wallet-user-rejected', 'WalletSignTransactionError: User rejected the request.'],
  ['wallet-user-rejected', '{ code: 4001, message: "User rejected the request." }'],
  ['wallet-wrong-network', 'Sending refused: the wallet cluster does not match this game (devnet)'],
  ['rpc-rate-limited', 'HTTP status client error (429 Too Many Requests) for url (https://api.devnet.solana.com/)'],
  ['tx-version-unsupported', 'Solana error #-32015; Decode this error by running `npx @solana/errors decode -- -32015`'],
  ['token-program-mismatch', 'Program log: AnchorError caused by account: mint. Error Code: ConstraintMintTokenProgram. Error Number: 2022. Error Message: A mint token program constraint was violated.'],
];

for (const [expected, text] of CHOOSE) {
  test(`picks ${expected} for: ${text.split('\n')[0].slice(0, 70)}`, () => {
    assert.equal(winner(text), expected);
  });
}

test('terminal colour codes do not hide a match', () => {
  assert.equal(winner('\u001b[31mError: listen \u001b[1mEADDRINUSE\u001b[0m: address already in use\r\n'), 'port-in-use');
});

// ---------------------------------------------------------------------------------------------
// Unknown text, bad input and the command line

test('unknown text exits 3 and says how to gather more detail', () => {
  const r = run(['--text', 'The dragon ate my homework and the castle is purple.']);
  assert.equal(r.code, 3);
  assert.match(r.out, /don't recognise this error yet/);
  assert.match(r.out, /> last-error\.txt 2>&1/);
  assert.match(r.out, /--file last-error\.txt/);
});

test('unknown text through stdin with --json exits 3 with a gather list', () => {
  const r = run(['--json'], { input: 'nothing to see here\n' });
  assert.equal(r.code, 3);
  const body = JSON.parse(r.out);
  assert.equal(body.matched, false);
  assert.equal(body.id, null);
  assert.ok(Array.isArray(body.gather) && body.gather.length >= 3);
});

test('a match through stdin exits 0 and prints the sentence, the cause and the steps', () => {
  const r = run([], { input: fixture('port-in-use') });
  assert.equal(r.code, 0);
  const e = entries.find((x) => x.id === 'port-in-use');
  assert.ok(r.out.includes(e.sentence));
  assert.ok(r.out.includes(e.cause));
  for (const step of e.steps) assert.ok(r.out.includes(step));
  assert.match(r.out, /Safe to fix automatically: yes/);
});

test('--file works and --json prints the entry', () => {
  const r = run(['--json', '--file', join(FIXTURES, 'npm-eresolve.txt')]);
  assert.equal(r.code, 0);
  const body = JSON.parse(r.out);
  const e = entries.find((x) => x.id === 'npm-eresolve');
  for (const key of REQUIRED) assert.deepEqual(body[key], e[key], key);
  assert.equal(body.matched, true);
  assert.ok(Array.isArray(body.alsoMatched));
});

test('a single file name works without --file', () => {
  const r = run([join(FIXTURES, 'git-missing.txt')]);
  assert.equal(r.code, 0);
  assert.match(r.out, /Safe to fix automatically: no/);
});

test('empty input, a missing file and a bad option exit 2', () => {
  assert.equal(run([], { input: '' }).code, 2);
  assert.equal(run(['--text', '   ']).code, 2);
  const missing = run(['--file', join(FIXTURES, 'no-such-file.txt')]);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /no file there/);
  assert.equal(run(['--frobnicate']).code, 2);
  assert.equal(run(['--file']).code, 2);
});

test('--list names every entry and --help exits 0', () => {
  const r = run(['--list']);
  assert.equal(r.code, 0);
  for (const e of entries) assert.ok(r.out.includes(`${e.id}:`), e.id);
  assert.equal(run(['--help']).code, 0);
});

test('it never prints the text it was given', () => {
  const marker = 'PRIVATE-MARKER-7f3a';
  const r = run(['--text', `${marker} Error: listen EADDRINUSE: address already in use`]);
  assert.equal(r.code, 0);
  assert.ok(!r.out.includes(marker) && !r.err.includes(marker));
});

test('parseArgs reads --flag=value and refuses two inputs', () => {
  assert.equal(parseArgs(['--text=hello']).text, 'hello');
  assert.equal(parseArgs(['--file=a.txt', '--json']).json, true);
  assert.ok(parseArgs(['--file', 'a', '--text', 'b']).error);
  assert.ok(parseArgs(['a.txt', 'b.txt']).error);
});

// ---------------------------------------------------------------------------------------------
// Details: error names, numbers and the IDL

test('details come from an Anchor log line', () => {
  const d = extractDetails('Program log: AnchorError thrown in programs/turn_duel/src/lib.rs:88. Error Code: NotYourTurn. Error Number: 6000. Error Message: It\'s not your turn.');
  assert.equal(d.errorName, 'NotYourTurn');
  assert.equal(d.errorNumber, 6000);
  assert.equal(d.errorMessage, "It's not your turn");
  assert.equal(d.errorRange, 'game');
});

test('details turn hex, kit and RPC forms into one number', () => {
  const noIdl = { idl: join(FIXTURES, 'no-such-idl.json') };
  assert.equal(extractDetails('custom program error: 0x7d6', noIdl).errorNumber, 2006);
  assert.equal(extractDetails('Custom program error: #3012', noIdl).errorNumber, 3012);
  assert.equal(extractDetails('{"InstructionError":[0,{"Custom":0}]}', noIdl).errorNumber, 0);
  assert.equal(errorRange(0), 'small');
  assert.equal(errorRange(2006), 'anchor');
  assert.equal(errorRange(6001), 'game');
});

// ---------------------------------------------------------------------------------------------
// It works when new-game copies it into a game's scripts/ folder

test("works from a game's scripts/ folder and reads the game's IDL", (t) => {
  const root = mkdtempSync(join(tmpdir(), 'fix-it-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const game = join(root, 'my-game');
  for (const dir of ['.solana-game', 'scripts', 'prebuilt', 'src']) mkdirSync(join(game, dir), { recursive: true });
  copyFileSync(SCRIPT, join(game, 'scripts', 'explain-error.mjs'));
  copyFileSync(CATALOGUE, join(game, 'scripts', 'errors.json'));
  writeFileSync(join(game, 'prebuilt', 'BUILD-INFO.json'), '{"anchor":"pinned"}\n');
  writeFileSync(join(game, 'prebuilt', 'turn_duel.json'), `${JSON.stringify({ errors: [{ code: 6000, name: 'NotYourTurn', msg: "It's not your turn." }] })}\n`);

  // Run from a subfolder: errors.json is found next to the script, the IDL by walking up.
  const r = spawnSync(process.execPath, [join(game, 'scripts', 'explain-error.mjs'), '--text', 'Program failed: custom program error: 0x1770'], { encoding: 'utf8', cwd: join(game, 'src') });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /The rulebook's own words: "It's not your turn\." \(NotYourTurn, error 6000/);

  // And from outside the game entirely, still finding errors.json beside the script.
  const r2 = spawnSync(process.execPath, [join(game, 'scripts', 'explain-error.mjs'), '--json', '--text', 'Error: spawn surfpool ENOENT'], { encoding: 'utf8', cwd: root });
  assert.equal(r2.status, 0, r2.stderr);
  assert.equal(JSON.parse(r2.stdout).id, 'surfpool-not-found');
  assert.ok(existsSync(join(game, 'scripts', 'errors.json')));
});

// ---------------------------------------------------------------------------------------------
// Plain words: one sentence, no unexplained jargon, no versions, no unsafe shortcuts

// Jargon a beginner may not know. In a sentence each one needs a plain gloss in brackets right after
// it, or must itself sit inside brackets after the plain words.
const JARGON = [
  /\blamports?\b/i, /\bPDAs?\b/, /\bCPIs?\b/, /\bIDLs?\b/, /\bRPCs?\b/, /\bblockhash(?:es)?\b/i, /\bkeypairs?\b/i,
  /\bdiscriminators?\b/i, /\b(?:de)?seriali[sz]\w*/i, /\bsysvars?\b/i, /\b(?:SBF|SBPF|BPF)\b/i, /\btoolchains?\b/i,
  /\bE(?:RESOLVE|ACCES|NOSPC|ADDRINUSE|CONNREFUSED|BADENGINE|NOENT)\b/, /\bdevnet\b/i, /\bmainnet\b/i, /\blocalnet\b/i,
  /\bCLI\b/, /\bPATH\b/, /\bstd(?:out|err)\b/i, /\bedition ?2024\b/i, /\bcrates?\b/i, /\bsemver\b/i,
  /\bpeer dependenc/i, /\block ?file\b/i, /\binotify\b/i, /\bgenesis hash\b/i, /\bcompute units?\b/i, /\bnonce\b/i,
];
// Words that always need a gloss, even in a cause.
const HARD_JARGON = [/\blamports?\b/i, /\bPDAs?\b/, /\bCPIs?\b/, /\bIDLs?\b/];

function unglossed(text, patterns) {
  const problems = [];
  for (const re of patterns) {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of text.matchAll(global)) {
      const before = text.slice(0, m.index);
      const insideBrackets = (before.match(/\(/g) || []).length > (before.match(/\)/g) || []).length;
      const after = text.slice(m.index + m[0].length);
      const glossedAfter = /^\s*\([^)]{3,120}\)/.test(after);
      if (!insideBrackets && !glossedAfter) problems.push(m[0]);
    }
  }
  return problems;
}

test('no sentence uses jargon without a plain gloss', () => {
  for (const e of entries) {
    assert.deepEqual(unglossed(e.sentence, JARGON), [], `${e.id}: "${e.sentence}"`);
  }
});

test('no cause uses lamports, PDA, CPI or IDL without a plain gloss', () => {
  for (const e of entries) {
    assert.deepEqual(unglossed(e.cause, HARD_JARGON), [], `${e.id}: "${e.cause}"`);
  }
});

test('sentences speak in game terms: rulebook, save slot, saved move, player key', () => {
  for (const e of entries) {
    const s = e.sentence;
    if (/\bprograms?\b/i.test(s)) assert.match(s, /rulebook/i, `${e.id}: say "rulebook" for a program`);
    if (/\baccounts?\b/i.test(s)) assert.match(s, /save slots?/i, `${e.id}: say "save slot" for an account`);
    if (/\btransactions?\b/i.test(s)) assert.match(s, /saved moves?/i, `${e.id}: say "saved move" for a transaction`);
    if (/\bwallets?\b/i.test(s)) assert.match(s, /wallet app|player key/i, `${e.id}: say "wallet app" or "player key"`);
  }
});

test('every sentence is one plain sentence', () => {
  for (const e of entries) {
    const s = e.sentence.trim();
    assert.match(s, /[.!?]$/, `${e.id}: ends with a full stop`);
    assert.doesNotMatch(s.slice(0, -1), /[.!?]\s+[A-Z]/, `${e.id}: one sentence only`);
    assert.ok(s.length <= 220, `${e.id}: ${s.length} characters is too long`);
  }
});

// The same x.y.z test the skill lint uses for skills/**/*.md: versions live in stack.json.
function versions(text) {
  const out = [];
  for (const m of text.matchAll(/(?<![\d.])v?(\d+(?:\.(?:\d+|[xX*]))+)(-[0-9A-Za-z][0-9A-Za-z.-]*)?/g)) {
    if (m[1].split('.').length === 3) out.push(m[0]);
  }
  return out;
}

test('no version numbers in sentences, causes or steps', () => {
  for (const e of entries) {
    for (const text of [e.sentence, e.cause, ...e.steps]) assert.deepEqual(versions(text), [], `${e.id}: "${text}"`);
  }
});

test('steps never recommend an unsafe shortcut', () => {
  const risky = /--force\b|--legacy-peer-deps|\bsudo\b|faucet\.solana\.com|init_if_needed|rustup target add|cargo-features|chmod|--engine-strict=false/i;
  const guarded = /\b(?:never|not|don't|do not|ignore|avoid|instead)\b|the human/i;
  for (const e of entries) {
    for (const step of e.steps) {
      if (risky.test(step)) assert.match(step, guarded, `${e.id}: "${step}" mentions a risky shortcut without saying not to (or that only the human does it)`);
    }
  }
});

test('steps that install, sign in or spend ask first', () => {
  const needsYes = /\b(?:install (?:the|a|it|Node|Solana|Surfpool)|xcode-select --install|npm install\b|brew uninstall|fund:devnet|npm run share|avm use)\b/i;
  for (const e of entries) {
    for (const step of e.steps) {
      if (needsYes.test(step)) assert.match(step, /Ask first|ask first|the human|Do not|never/i, `${e.id}: "${step}" needs an "Ask first:"`);
    }
  }
});

test('every npm run command a step names exists in the starter game', () => {
  const pkg = JSON.parse(readFileSync(join(SKILL, '..', 'solana-game', 'templates', 'turn-duel', 'package.json'), 'utf8'));
  const scripts = new Set(Object.keys(pkg.scripts || {}));
  for (const e of entries) {
    for (const step of e.steps) {
      for (const m of step.matchAll(/npm run ([\w:-]+)/g)) assert.ok(scripts.has(m[1]), `${e.id}: npm run ${m[1]} is not a starter game script`);
    }
  }
});

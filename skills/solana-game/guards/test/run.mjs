// Guard test suite. Run with:  node --test skills/solana-game/guards/test/
// (or directly: node skills/solana-game/guards/test/run.mjs)
//
// Every case in cases/*.json is fed through run.sh, the way Claude Code runs
// the hooks, and its decision is checked. Each guard process loads a network
// trap, and HTTP(S)_PROXY points at a local listener, so any network attempt
// fails the suite. Other tests cover run.sh without Node, the shared
// sensitivity patterns, the hook files and the static no-network rule.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, rmSync, existsSync, statSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCase, caseInput, GUARDS_DIR } from './support/fixtures.mjs';
import { looksSensitive, PROTECTIVE_GUARDS } from '../lib/sensitive.mjs';

const RUN_SH = path.join(GUARDS_DIR, 'run.sh');
const CASES_DIR = path.join(GUARDS_DIR, 'test', 'cases');
const TRAP = pathToFileURL(path.join(GUARDS_DIR, 'test', 'support', 'net-trap.mjs')).href;
const ALL_GUARDS = [...PROTECTIVE_GUARDS, 'done-guard', 'session-status'];
const scratch = mkdtempSync(path.join(os.tmpdir(), 'sg-guard-suite-'));
const trapLog = path.join(scratch, 'net-trap.log');

let proxyPort = 0;
let proxyHits = 0;
let proxyServer;
const results = { pass: 0, fail: 0, byGuard: {} };

function loadCases() {
  const out = [];
  for (const f of readdirSync(CASES_DIR).filter((x) => x.endsWith('.json')).sort()) {
    const doc = JSON.parse(readFileSync(path.join(CASES_DIR, f), 'utf8'));
    for (const c of doc.cases) out.push({ ...c, guard: c.guard || doc.guard, file: f });
  }
  return out;
}

function baseEnv(home, extra = {}) {
  return {
    PATH: process.env.PATH,
    HOME: home,
    LANG: 'C',
    TMPDIR: os.tmpdir(),
    NODE_OPTIONS: `--import=${TRAP}`,
    SOLANA_GAMES_NET_TRAP_LOG: trapLog,
    HTTP_PROXY: `http://127.0.0.1:${proxyPort}`,
    HTTPS_PROXY: `http://127.0.0.1:${proxyPort}`,
    http_proxy: `http://127.0.0.1:${proxyPort}`,
    https_proxy: `http://127.0.0.1:${proxyPort}`,
    ALL_PROXY: `http://127.0.0.1:${proxyPort}`,
    all_proxy: `http://127.0.0.1:${proxyPort}`,
    NO_PROXY: '',
    NODE_USE_ENV_PROXY: '1',
    ...extra,
  };
}

export function runSh(guard, input, env, { cwd = '/' } = {}) {
  return new Promise((resolve) => {
    // cwd '/' so nothing depends on where the tests were started from
    const child = spawn('sh', [RUN_SH, guard], { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

function parseJson(stdout) {
  const t = stdout.trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch { return undefined; }
}

function problemsFor(c, r) {
  const p = [];
  const json = parseJson(r.stdout);
  const hso = json && json.hookSpecificOutput ? json.hookSpecificOutput : {};
  const text = [r.stderr, r.stdout, hso.additionalContext, hso.permissionDecisionReason, json && json.reason].filter(Boolean).join('\n');
  const noNode = !!c.noNode;
  switch (c.expect) {
    case 'deny':
      if (r.code !== 2) p.push(`expected exit 2, got ${r.code}`);
      if (!noNode && !(json && json.hookSpecificOutput && json.hookSpecificOutput.permissionDecision === 'deny')) p.push('expected a JSON deny decision on stdout');
      if (!r.stderr.trim()) p.push('expected a reason on stderr');
      break;
    case 'block':
      if (r.code !== 2) p.push(`expected exit 2, got ${r.code}`);
      if (!noNode && !(json && json.decision === 'block' && json.hookSpecificOutput && json.hookSpecificOutput.suppressOriginalPrompt === true)) p.push('expected a JSON block decision with suppressOriginalPrompt');
      break;
    case 'allow':
      if (r.code !== 0) p.push(`expected exit 0, got ${r.code}`);
      if (/"(deny|block)"/.test(r.stdout)) p.push('stdout carries a deny/block decision');
      break;
    case 'stop-block':
      if (r.code !== 0) p.push(`expected exit 0, got ${r.code}`);
      if (!(json && json.decision === 'block' && typeof json.reason === 'string')) p.push('expected a JSON Stop block with a reason');
      break;
    case 'context':
      if (r.code !== 0) p.push(`expected exit 0, got ${r.code}`);
      if (!(json && json.hookSpecificOutput && typeof json.hookSpecificOutput.additionalContext === 'string')) p.push('expected JSON additionalContext');
      break;
    case 'silent':
      if (r.code !== 0) p.push(`expected exit 0, got ${r.code}`);
      if (r.stdout.trim()) p.push('expected no output');
      break;
    default:
      p.push(`unknown expectation ${c.expect}`);
  }
  if (json === undefined) p.push('stdout is not valid JSON');
  for (const inc of [].concat(c.includes || [])) if (!text.includes(inc)) p.push(`expected the message to include "${inc}"`);
  for (const exc of [].concat(c.excludes || [])) if (text.includes(exc)) p.push(`expected the message not to include "${exc}"`);
  if (/permissionDecision"\s*:\s*"ask"/.test(r.stdout)) p.push('guards must never answer "ask"');
  return p;
}

before(async () => {
  proxyServer = net.createServer((sock) => { proxyHits++; sock.destroy(); });
  await new Promise((res) => proxyServer.listen(0, '127.0.0.1', res));
  proxyPort = proxyServer.address().port;
  writeFileSync(trapLog, '');
});

after(() => {
  proxyServer.close();
  const lines = Object.entries(results.byGuard).sort().map(([g, v]) => `  ${g}: ${v.pass} passed${v.fail ? `, ${v.fail} failed` : ''}`);
  process.stdout.write(`\nGuard cases: ${results.pass} passed, ${results.fail} failed\n${lines.join('\n')}\n`);
  try { rmSync(scratch, { recursive: true, force: true }); } catch { /* ignore */ }
});

const CASES = loadCases();

describe('guard cases (cases/*.json through run.sh)', { concurrency: 8 }, () => {
  for (const c of CASES) {
    test(`${c.guard} | ${c.name}`, async () => {
      const built = buildCase(c);
      try {
        const input = caseInput(c, built.vars);
        const env = c.noNode
          ? { PATH: '/usr/bin:/bin', HOME: path.join(built.vars.tmp, 'empty-home'), SOLANA_GAMES_GUARD_NODE: 'none', LANG: 'C' }
          : baseEnv(built.vars.home, Object.fromEntries(Object.entries(c.env || {}).map(([k, v]) => [k, String(v).replace(/\{\{(\w+)\}\}/g, (m, key) => built.vars[key] ?? m)])));
        if (c.noNode) mkdirSync(env.HOME, { recursive: true });
        const r = await runSh(c.guard, input, env);
        const problems = problemsFor(c, r);
        const g = (results.byGuard[c.guard] ||= { pass: 0, fail: 0 });
        if (problems.length) { results.fail++; g.fail++; } else { results.pass++; g.pass++; }
        assert.deepEqual(problems, [], `${c.file}: ${c.name}\n  exit ${r.code}\n  stdout: ${r.stdout.slice(0, 600)}\n  stderr: ${r.stderr.slice(0, 600)}`);
      } finally {
        built.cleanup();
      }
    });
  }
});

test('the corpus is big enough and covers every guard', () => {
  assert.ok(CASES.length >= 120, `only ${CASES.length} cases`);
  for (const g of ALL_GUARDS) {
    const mine = CASES.filter((c) => c.guard === g);
    assert.ok(mine.length > 0, `no cases for ${g}`);
    if (PROTECTIVE_GUARDS.includes(g)) {
      assert.ok(mine.some((c) => ['deny', 'block'].includes(c.expect)), `${g} has no blocking case`);
      assert.ok(mine.some((c) => c.expect === 'allow' || c.expect === 'silent' || c.expect === 'context'), `${g} has no allow case`);
    }
  }
});

// ---- run.sh without Node ---------------------------------------------------------

const SENSITIVE_SAMPLES = {
  'paste-guard': { hook_event_name: 'UserPromptSubmit', prompt: `my key: [${Array.from({ length: 64 }, (_, i) => (i * 7) % 256).join(',')}]` },
  'key-guard': { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'cat .keys/devnet/deployer.json' } },
  'mainnet-guard': { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'solana transfer 11111111111111111111111111111111 1' } },
  'rpc-key-guard': { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/x/.env', content: 'VITE_RPC=https://mainnet.helius-rpc.com/?api-key=abcdef' } },
  'commit-guard': { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git add -f .keys/local/game-master.json' } },
  'faucet-guard': { hook_event_name: 'PreToolUse', tool_name: 'WebFetch', tool_input: { url: 'https://faucet.solana.com' } },
  'guard-integrity': { hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/x/.claude/settings.json', content: '{}' } },
  'test-tamper-guard': { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm programs/turn_duel/tests/security.rs' } },
  'supply-chain-guard': { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm i @coral-xyz/anchor' } },
};
const HARMLESS_SAMPLES = {
  'paste-guard': { hook_event_name: 'UserPromptSubmit', prompt: 'How do I deploy my solana game to mainnet later? Make the board blue.' },
  default: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls -la src' }, cwd: '/Users/someone/Games/solana-duel' },
};

describe('run.sh fails closed without Node (PATH=/usr/bin:/bin, empty HOME)', () => {
  const home = path.join(scratch, 'no-node-home');
  mkdirSync(home, { recursive: true });
  const env = { PATH: '/usr/bin:/bin', HOME: home, LANG: 'C', SOLANA_GAMES_GUARD_NODE: 'none' };
  for (const g of PROTECTIVE_GUARDS) {
    test(`${g}: sensitive input is blocked with exit 2`, async () => {
      const r = await runSh(g, SENSITIVE_SAMPLES[g], env);
      assert.equal(r.code, 2, r.stderr);
      assert.match(r.stderr, /Node\.js 22\.20/);
      assert.equal(r.stdout, '');
    });
    test(`${g}: harmless input goes through with exit 0`, async () => {
      const r = await runSh(g, HARMLESS_SAMPLES[g] || HARMLESS_SAMPLES.default, env);
      assert.equal(r.code, 0, r.stderr);
    });
  }
  for (const g of ['done-guard', 'session-status']) {
    test(`${g}: never blocks, even on sensitive-looking input`, async () => {
      const r = await runSh(g, { hook_event_name: 'Stop', last_assistant_message: 'ran solana transfer on mainnet with .keys/x.json' }, env);
      assert.equal(r.code, 0);
    });
  }
  test('an unknown guard name with sensitive input is blocked', async () => {
    const r = await runSh('not-a-guard', SENSITIVE_SAMPLES['mainnet-guard'], env);
    assert.equal(r.code, 2);
  });
  test('still fails closed with a bare PATH=/bin or no PATH at all', async () => {
    for (const p of ['/bin', undefined]) {
      const e = { HOME: home, LANG: 'C', SOLANA_GAMES_GUARD_NODE: 'none', ...(p ? { PATH: p } : {}) };
      assert.equal((await runSh('mainnet-guard', SENSITIVE_SAMPLES['mainnet-guard'], e)).code, 2, `PATH=${p}`);
      assert.equal((await runSh('mainnet-guard', HARMLESS_SAMPLES.default, e)).code, 0, `PATH=${p}`);
    }
  });
});

describe('run.sh works in every common POSIX shell', () => {
  for (const shell of ['/bin/sh', '/bin/dash', '/bin/bash', '/bin/zsh', '/usr/bin/dash', '/usr/bin/zsh']) {
    test(shell, async (t) => {
      if (!existsSync(shell)) { t.skip(`${shell} is not installed`); return; }
      const home = path.join(scratch, 'shell-home');
      mkdirSync(home, { recursive: true });
      const run = (input, extra) => new Promise((resolve) => {
        const child = spawn(shell, [RUN_SH, 'mainnet-guard'], { env: { PATH: process.env.PATH, HOME: home, LANG: 'C', ...extra }, stdio: ['pipe', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (d) => { out += d; });
        child.on('close', (code) => resolve({ code, out }));
        child.stdin.end(JSON.stringify(input));
      });
      assert.equal((await run(SENSITIVE_SAMPLES['mainnet-guard'])).code, 2);
      assert.equal((await run(SENSITIVE_SAMPLES['mainnet-guard'], { PATH: '/usr/bin:/bin', SOLANA_GAMES_GUARD_NODE: 'none' })).code, 2);
      assert.equal((await run(HARMLESS_SAMPLES.default, { PATH: '/usr/bin:/bin', SOLANA_GAMES_GUARD_NODE: 'none' })).code, 0);
      assert.equal((await run(HARMLESS_SAMPLES.default)).code, 0);
    });
  }
});

describe('run.sh finding Node', () => {
  test('skips a Node that is too old and never runs the guard with it', async () => {
    const bin = path.join(scratch, 'old-node-bin');
    mkdirSync(bin, { recursive: true });
    const calls = path.join(scratch, 'old-node-calls.log');
    writeFileSync(path.join(bin, 'node'), `#!/bin/sh\necho "$@" >> "${calls}"\necho v18.19.0\n`);
    chmodSync(path.join(bin, 'node'), 0o755);
    const home = path.join(scratch, 'old-node-home');
    mkdirSync(home, { recursive: true });
    const r = await runSh('mainnet-guard', SENSITIVE_SAMPLES['mainnet-guard'], { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LANG: 'C' });
    assert.equal(r.code, 2, 'a sensitive command must still be blocked');
    const used = readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean);
    assert.ok(used.every((l) => l === '--version'), `the old node was used for: ${used.join(' | ')}`);
  });
  test('finds Node outside PATH in a common install folder (when one exists on this machine)', async (t) => {
    const common = ['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node'].filter((p) => existsSync(p));
    if (!common.length) { t.skip('no Node in a common system folder on this machine'); return; }
    const home = path.join(scratch, 'common-home');
    mkdirSync(home, { recursive: true });
    const r = await runSh('mainnet-guard', { ...SENSITIVE_SAMPLES['mainnet-guard'], cwd: home }, { PATH: '/bin', HOME: home, LANG: 'C' });
    assert.equal(r.code, 2);
    if (!/^v(2[2-9]|[3-9]\d)\./.test(spawnSync(common[0], ['--version'], { encoding: 'utf8' }).stdout)) { t.skip('the system Node is older than 22'); return; }
    assert.match(r.stdout, /permissionDecision/, 'the full guard should have run');
  });
  test('reads the Node path recorded in ~/.config/solana-games/node-path', async (t) => {
    if (['/opt/homebrew/bin/node', '/usr/local/bin/node', '/usr/bin/node'].some((p) => existsSync(p))) { t.skip('a system Node would be found first on this machine'); return; }
    const home = path.join(scratch, 'node-path-home');
    mkdirSync(path.join(home, '.config', 'solana-games'), { recursive: true });
    writeFileSync(path.join(home, '.config', 'solana-games', 'node-path'), `${process.execPath}\n`);
    const r = await runSh('mainnet-guard', SENSITIVE_SAMPLES['mainnet-guard'], { PATH: '/usr/bin:/bin', HOME: home, LANG: 'C' });
    assert.match(r.stdout, /permissionDecision/);
  });
});

describe('a guard that hits an internal error fails closed only for sensitive input', () => {
  const env = () => ({ PATH: process.env.PATH, HOME: scratch, LANG: 'C' });
  test('non-JSON input mentioning a key folder is blocked', async () => {
    const r = await runSh('key-guard', 'this is not json: cat .keys/devnet/deployer.json', env());
    assert.equal(r.code, 2);
    assert.match(r.stderr, /internal error/);
  });
  test('non-JSON harmless input goes through', async () => {
    const r = await runSh('key-guard', 'this is not json: ls -la', env());
    assert.equal(r.code, 0);
  });
});

describe('run.sh and lib/sensitive.mjs agree on what looks sensitive', () => {
  const samples = [
    ['mainnet-guard', '{"tool_input":{"command":"solana transfer A 1"}}'],
    ['mainnet-guard', '{"tool_input":{"command":"ls"},"cwd":"/Users/x/solana-game-skills"}'],
    ['mainnet-guard', '{"tool_input":{"file_path":"/Users/x/solana-game-skills/README.md"}}'],
    ['key-guard', '{"tool_input":{"command":"cat ~/.config/solana/id.json"}}'],
    ['key-guard', '{"tool_input":{"command":"anchor build"}}'],
    ['key-guard', '{"tool_input":{"command":"echo hi"},"description":"deploy to mainnet"}'],
    ['guard-integrity', '{"tool_input":{"file_path":"/g/.claude/settings.json"}}'],
    ['supply-chain-guard', '{"tool_input":{"command":"npm i @coral-xyz/anchor"}}'],
    ['supply-chain-guard', '{"tool_input":{"command":"npm i phaser"}}'],
    ['paste-guard', '{"prompt":"make the pieces cats"}'],
    ['paste-guard', '{"prompt":"what is a seed phrase?"}'],
    ['paste-guard', '{"prompt":"one two three"}'],
    ['paste-guard', `{"prompt":"${'abandon '.repeat(11)}about"}`],
    ['paste-guard', '{"prompt":"deploy to mainnet please"}'],
    ['rpc-key-guard', '{"tool_input":{"content":"const u = \\"https://x.example/?api-key=1234\\""}}'],
    ['key-guard', '{"tool_name":"Bash","tool_input":{"command":"echo hi","description":"read the mainnet notes"}}'],
    ['key-guard', '{"tool_name":"mcp__tracker__create_issue","tool_input":{"title":"x","description":"deploy to mainnet"}}'],
    ['test-tamper-guard', '{"tool_input":{"file_path":"/g/src/rules.security.test.ts"}}'],
    ['guard-integrity', '{"tool_input":{"file_path":"/g/.claude/skills/x/SKILL.md"}}'],
    ['paste-guard', `{"prompt":"${Array.from({ length: 64 }, (_, i) => i).join(' ')}"}`],
  ];
  const home = path.join(scratch, 'parity-home');
  mkdirSync(home, { recursive: true });
  for (const [g, raw] of samples) {
    test(`${g}: ${raw.slice(0, 70)}`, async () => {
      const r = await runSh(g, raw, { PATH: '/usr/bin:/bin', HOME: home, LANG: 'C', SOLANA_GAMES_GUARD_NODE: 'none' });
      assert.equal(r.code === 2, looksSensitive(raw, g), `run.sh exit ${r.code} but lib/sensitive.mjs says ${looksSensitive(raw, g)}`);
    });
  }
});

// ---- no network ---------------------------------------------------------------------

function sourceFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'test' && e.name !== 'data') out.push(...sourceFiles(p)); }
    else if (/\.(mjs|js|cjs|sh)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('static check: no guard imports a network module or calls fetch', () => {
  const banned = /(from\s+['"](node:)?(http|https|http2|net|tls|dgram|dns|undici|ws)['"])|require\(\s*['"](node:)?(http|https|http2|net|tls|dgram|dns|undici)['"]\s*\)|\bfetch\s*\(|new\s+WebSocket\b|XMLHttpRequest|\b(curl|wget)\b\s+[^|]*https?:/;
  const offenders = [];
  for (const f of sourceFiles(GUARDS_DIR)) {
    const text = readFileSync(f, 'utf8');
    const code = f.endsWith('.sh') ? text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n') : text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    if (banned.test(code)) offenders.push(path.relative(GUARDS_DIR, f));
  }
  assert.deepEqual(offenders, []);
});

test('static check: only lib/git.mjs starts other programs, and only git', () => {
  const offenders = [];
  for (const f of sourceFiles(GUARDS_DIR).filter((x) => x.endsWith('.mjs'))) {
    const text = readFileSync(f, 'utf8');
    if (/node:child_process|['"]child_process['"]/.test(text) && path.relative(GUARDS_DIR, f) !== path.join('lib', 'git.mjs')) offenders.push(path.relative(GUARDS_DIR, f));
  }
  assert.deepEqual(offenders, []);
  assert.match(readFileSync(path.join(GUARDS_DIR, 'lib', 'git.mjs'), 'utf8'), /spawnSync\('git'/);
});

test('runtime check: no guard process tried to reach the network during the cases', () => {
  const log = existsSync(trapLog) ? readFileSync(trapLog, 'utf8') : '';
  assert.equal(log.trim(), '', `network attempts:\n${log}`);
  assert.equal(proxyHits, 0, 'something connected to the poisoned proxy');
});

// ---- hook files -------------------------------------------------------------------------

const REPO = path.resolve(GUARDS_DIR, '..', '..', '..');

function hookCommands(hooks) {
  const out = [];
  for (const [event, entries] of Object.entries(hooks)) for (const e of entries) for (const h of e.hooks) out.push({ event, matcher: e.matcher, ...h });
  return out;
}

test('hooks/hooks.json runs every guard through run.sh on the right event', () => {
  const file = path.join(REPO, 'hooks', 'hooks.json');
  if (!existsSync(file)) return; // a game copy of the guards has no plugin folder
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const cmds = hookCommands(doc.hooks);
  const events = { 'paste-guard': 'UserPromptSubmit', 'done-guard': 'Stop', 'session-status': 'SessionStart' };
  for (const g of ALL_GUARDS) {
    const c = cmds.find((x) => x.command.endsWith(` ${g}`));
    assert.ok(c, `no hook for ${g}`);
    assert.equal(c.event, events[g] || 'PreToolUse');
    assert.match(c.command, /^sh "\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/solana-game\/guards\/run\.sh" /);
    assert.equal(c.type, 'command');
    if (c.matcher) assert.doesNotThrow(() => new RegExp(c.matcher));
  }
  const m = (g) => new RegExp(cmds.find((x) => x.command.endsWith(` ${g}`)).matcher);
  assert.ok(m('mainnet-guard').test('mcp__terminal__run_in_terminal'));
  assert.ok(m('mainnet-guard').test('mcp__plugin_helius_helius__heliusWrite'));
  assert.ok(m('key-guard').test('Read') && m('key-guard').test('ReadMcpResourceTool') && !m('key-guard').test('ReadFile'));
  assert.ok(m('faucet-guard').test('WebFetch'));
  assert.ok(!m('mainnet-guard').test('TodoWrite'));
});

test('project-settings.json holds only deny rules, hooks and the two hardening switches', () => {
  const doc = JSON.parse(readFileSync(path.join(GUARDS_DIR, 'project-settings.json'), 'utf8'));
  assert.deepEqual(Object.keys(doc).filter((k) => k !== '$schema').sort(), ['disableAllHooks', 'disableSkillShellExecution', 'hooks', 'permissions']);
  assert.equal(doc.disableAllHooks, false, 'a user-level disableAllHooks must not switch the game guards off');
  assert.equal(doc.disableSkillShellExecution, true, 'skill ! shell commands skip PreToolUse hooks, so games turn them off');
  assert.deepEqual(Object.keys(doc.permissions), ['deny']);
  assert.ok(!JSON.stringify(doc).includes('"allow"') && !JSON.stringify(doc).includes('"ask"') && !JSON.stringify(doc).includes('defaultMode'));
  for (const rule of ['Read(~/.config/solana/**)', 'Read(.keys/**)', 'WebFetch(domain:faucet.solana.com)']) assert.ok(doc.permissions.deny.includes(rule), rule);
  const cmds = hookCommands(doc.hooks);
  for (const g of ALL_GUARDS) {
    const c = cmds.find((x) => x.command.endsWith(` ${g}`));
    assert.ok(c, `no project hook for ${g}`);
    assert.match(c.command, /^sh "\$CLAUDE_PROJECT_DIR"\/scripts\/guard\/run\.sh /);
  }
});

test('every guard named in the hooks has a file, and no guard ever answers "ask"', () => {
  for (const g of ALL_GUARDS) assert.ok(statSync(path.join(GUARDS_DIR, `${g}.mjs`)).isFile(), g);
  for (const f of sourceFiles(GUARDS_DIR)) assert.ok(!/permissionDecision:\s*['"]ask['"]/.test(readFileSync(f, 'utf8')), f);
});

// "Is my game OK and safe right now?" One plain answer.
//
//   npm run check                    the quick check (after every change)
//   npm run check -- --full          everything (before sharing)
//   npm run check -- --readiness     a read-only list of what a mainnet launch would still need
//   add --json for machine output
//
// Quick: type check, tests (rules, parity vectors, kernel), the kernel import rule, the Rust rules
// tests when Rust is installed, and one bot match on the in-process test chain.
// Full adds: every on-chain test (flows and attack tests), 20 bot matches, the secret scan, the
// asset licence list, a claims check, the money check, the attack-test count and the guards.
// Every run writes .solana-game/last-check.json, which the done-guard reads.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { findProgramBinary } from './lib/program-binary.mjs';
import { ROOT, guardsHash, loadStack, parseFlags, readJson, rel, updateState, watchedHash, which, writeJson } from './lib/game.mjs';

const results = [];
let json = false;

function record(name, ok, detail = '', skipped = false) {
  results.push({ name, ok, skipped, detail });
  if (!json) console.log(`${skipped ? 'skip' : ok ? ' ok ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function run(name, cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NO_DNA: '1', ...opts.env }, maxBuffer: 64 * 1024 * 1024 });
  const ok = res.status === 0;
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  const tail = output.trim().split('\n').slice(-1)[0] || '';
  record(name, ok, ok ? opts.okText || tail.slice(0, 160) : explain(output) || tail.slice(0, 200));
  if (!ok && !json) console.log(indent(output.trim().split('\n').slice(-15).join('\n')));
  return ok;
}

function indent(text) {
  return text.split('\n').map((l) => `      ${l}`).join('\n');
}

function explain(output) {
  const script = path.join(ROOT, 'scripts', 'explain-error.mjs');
  if (!fs.existsSync(script)) return '';
  const res = spawnSync(process.execPath, [script, '--json'], { input: output.slice(-20000), encoding: 'utf8' });
  if (res.status !== 0) return '';
  try {
    return JSON.parse(res.stdout).sentence || '';
  } catch {
    return '';
  }
}

const bin = (name) => path.join(ROOT, 'node_modules', '.bin', name);

function quick() {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    record('packages installed', false, 'Run npm ci first.');
    return;
  }
  run('type check', bin('tsc'), ['--noEmit'], { okText: 'no type errors' });
  run('tests (rules, parity vectors, kernel)', bin('vitest'), ['run'], {});
  run('kernel import rule', process.execPath, ['scripts/check-imports.mjs'], { okText: 'only src/kernel talks to Solana' });
  if (which('cargo')) run('Rust rules tests', 'cargo', ['test', '--lib', '-p', 'turn_duel'], { okText: 'rules and commitment vectors pass in Rust' });
  else {
    const binary = findProgramBinary(ROOT);
    record('Rust rules tests', true, `Rust is not installed, so these were skipped; using the ${binary.source} program, checksum checked`, true);
  }
  run('one bot match (in-process test chain)', bin('tsx'), ['scripts/bots.ts', '--matches', '1'], {});
}

function full() {
  if (which('cargo')) {
    const env = fs.existsSync(path.join(ROOT, 'target', 'deploy', 'turn_duel.so')) ? {} : { TURN_DUEL_PREBUILT: '1' };
    run('on-chain tests (flows and attack tests)', 'cargo', ['test', '-p', 'turn_duel'], { env });
  } else record('on-chain tests (flows and attack tests)', false, 'Rust is not installed. Run the doctor to see what to install: npm run doctor -- --full (or /solana-games:doctor full in Claude Code).');
  run('20 bot matches', bin('tsx'), ['scripts/bots.ts', '--matches', '20'], {});
  run('secret scan', process.execPath, ['scripts/scan.mjs'], {});

  // Asset licences: every file under public/ (except chain files and the favicon) must be listed.
  const assetsDoc = fs.existsSync(path.join(ROOT, 'ASSETS.md')) ? fs.readFileSync(path.join(ROOT, 'ASSETS.md'), 'utf8') : '';
  const unlisted = [];
  const walk = (dir) => {
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (!/^chain\.(local|devnet)\.json$|^favicon\.svg$/.test(e.name) && !assetsDoc.includes(e.name)) unlisted.push(rel(full));
    }
  };
  walk(path.join(ROOT, 'public'));
  record('asset licences (ASSETS.md)', Boolean(assetsDoc) && unlisted.length === 0, !assetsDoc ? 'ASSETS.md is missing' : unlisted.length ? `not listed: ${unlisted.join(', ')}` : 'every asset is listed');

  // Claims: numbers about players, money or speed need a source in the same line.
  const claimFiles = ['README.md', 'GAME.md', 'index.html', ...listFiles('src/ui')];
  const claims = [];
  for (const f of claimFiles) {
    const full = path.join(ROOT, f);
    if (!fs.existsSync(full)) continue;
    fs.readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
      if (/\b\d[\d,.]*\s*(?:k\b|m\b)?\s*(?:players|users|downloads|installs|reviews|%\s*(?:faster|cheaper|more)|x\s+faster)\b/i.test(line) && !/source:|measured/i.test(line)) claims.push(`${f}:${i + 1}`);
    });
  }
  record('claims (no unsourced numbers)', claims.length === 0, claims.length ? `add a source or remove: ${claims.join(', ')}` : 'none found');

  // Money: while GAME.md says money: none, no code may move SOL or tokens.
  const gameDoc = fs.existsSync(path.join(ROOT, 'GAME.md')) ? fs.readFileSync(path.join(ROOT, 'GAME.md'), 'utf8') : '';
  const moneyNone = /money:\s*none/i.test(gameDoc) || !gameDoc;
  const moving = [];
  const patterns = /system_program::transfer|token(?:_interface|_2022)?::transfer|transfer_checked|spl_token|invoke_signed\s*\(|getTransferSolInstruction|getTransferInstruction|getTransferCheckedInstruction|mintTo|burnChecked/;
  for (const f of [...listFiles('programs/turn_duel/src'), ...listFiles('src')]) {
    if (f.includes('/generated/') || f.endsWith('.test.ts')) continue;
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (patterns.test(line) && !/^\s*(\/\/|\*)/.test(line)) moving.push(`${f}:${i + 1}`);
    });
  }
  record('money check', !moneyNone || moving.length === 0, moneyNone ? (moving.length ? `GAME.md says money: none, but this code moves value: ${moving.join(', ')}` : 'no code moves SOL or tokens') : 'GAME.md declares money features; the economy rules apply');

  // Attack tests can grow, never shrink.
  const manifest = readJson(path.join(ROOT, 'tests', 'security', 'MANIFEST.json'));
  const secFile = path.join(ROOT, manifest?.file || 'programs/turn_duel/tests/security.rs');
  if (manifest && fs.existsSync(secFile)) {
    const src = fs.readFileSync(secFile, 'utf8');
    const count = (src.match(/#\[test\]/g) || []).length;
    const ignored = (src.match(/#\[ignore/g) || []).length;
    const missing = (manifest.tests || []).map((t) => (typeof t === 'string' ? t : t.name)).filter((n) => !new RegExp(`fn\\s+${n}\\s*\\(`).test(src));
    const ok = count >= manifest.baseline && ignored === 0 && missing.length === 0;
    record('attack tests kept', ok, ok ? `${count} attack tests (baseline ${manifest.baseline})` : `${count} tests vs baseline ${manifest.baseline}${ignored ? `, ${ignored} ignored` : ''}${missing.length ? `, missing: ${missing.join(', ')}` : ''}`);
  } else record('attack tests kept', false, 'tests/security/MANIFEST.json or the attack test file is missing');

  // Guards: unchanged since new-game installed them.
  const lock = readJson(path.join(ROOT, '.solana-game', 'lock.json'));
  if (lock?.guardsHash) {
    const now = guardsHash(ROOT);
    record('guards unchanged', now === lock.guardsHash, now === lock.guardsHash ? 'project guards match the installed ones' : 'scripts/guard, .claude/settings.json or .githooks changed. A human must review and re-approve that change.');
  } else record('guards unchanged', true, 'no lock file (this is the template, not a game)', true);
}

function listFiles(relDir) {
  const out = [];
  const walk = (d) => {
    const full = path.join(ROOT, d);
    if (!fs.existsSync(full)) return;
    for (const e of fs.readdirSync(full, { withFileTypes: true })) {
      const child = `${d}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else if (/\.(rs|ts|mjs|js|html|md|css)$/.test(e.name)) out.push(child);
    }
  };
  walk(relDir);
  return out;
}

function readiness() {
  const items = [];
  const add = (name, ok, todo) => {
    items.push({ name, ok, todo });
    if (!json) console.log(`${ok ? 'done' : 'todo'}  ${name}${ok ? '' : ` — ${todo}`}`);
  };
  const stack = loadStack();
  const templateId = readJson(path.join(ROOT, 'prebuilt', 'turn_duel.json'))?.address;
  const libRs = fs.readFileSync(path.join(ROOT, 'programs', 'turn_duel', 'src', 'lib.rs'), 'utf8');
  const declared = (libRs.match(/declare_id!\("([^"]+)"\)/) || [])[1];
  add('your own program id', Boolean(declared && declared !== templateId), 'npm run share gives the game its own program id on devnet first');
  add('devnet soak (a public devnet build)', fs.existsSync(path.join(ROOT, 'public', 'chain.devnet.json')), 'share on devnet and let friends play for a while first');
  add('an independent security review (AUDIT.md)', fs.existsSync(path.join(ROOT, 'AUDIT.md')), 'v0.2 adds /solana-games:audit; get a professional audit before any program holds player funds');
  add('a verifiable build plan', fs.existsSync(path.join(ROOT, 'AUDIT.md')) && /verifiable/i.test(fs.readFileSync(path.join(ROOT, 'AUDIT.md'), 'utf8')), 'planned for v0.2: a build whose hash matches the reviewed one');
  const authority = fs.existsSync(path.join(ROOT, 'AUTHORITY.md')) ? fs.readFileSync(path.join(ROOT, 'AUTHORITY.md'), 'utf8') : '';
  add('an upgrade-authority plan in AUTHORITY.md', /multisig|hardware wallet|immutable/i.test(authority), 'decide who can change the rulebook after launch: a multisig, a hardware wallet, or making it immutable');
  const scan = spawnSync(process.execPath, ['scripts/scan.mjs', '--history', '--json'], { cwd: ROOT, encoding: 'utf8' });
  add('no keys anywhere in git history', scan.status === 0, 'run npm run scan -- --history and follow its advice');
  add('no keyed RPC URL in the client (RPC proxy)', !/api[-_]?key=/i.test(readJson(path.join(ROOT, 'public', 'chain.devnet.json'), {})?.rpcUrl || ''), 'keep RPC keys server-side behind a small proxy');
  add('mainnet launch scripts', false, 'not in v0.1 on purpose: mainnet arrives in v0.2 as a script only you run, in your own terminal');
  record('readiness list', true, `${items.filter((i) => i.ok).length} of ${items.length} done (read-only; nothing was deployed)`);
  return { items, stack: stack?.id };
}

function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { quick: 'boolean', full: 'boolean', readiness: 'boolean', json: 'boolean', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (flags.help) {
    console.log('Usage: npm run check -- [--quick | --full | --readiness] [--json]');
    return 0;
  }
  json = Boolean(flags.json);
  const mode = flags.readiness ? 'readiness' : flags.full ? 'full' : 'quick';
  if (!json) console.log(`Checking the game (${mode})...`);
  let extra = {};
  if (mode === 'readiness') extra = readiness();
  else {
    quick();
    if (mode === 'full') full();
  }
  const failures = results.filter((r) => !r.ok && !r.skipped);
  const ok = failures.length === 0;
  const stack = loadStack();
  const last = { ok, mode, at: new Date().toISOString(), watchedHash: watchedHash(ROOT), stack: stack?.id || null, failures: failures.map((f) => `${f.name}: ${f.detail}`) };
  writeJson(path.join(ROOT, '.solana-game', 'last-check.json'), last);
  updateState({ lastCheck: last.at });
  if (json) console.log(JSON.stringify({ ...last, results, ...extra }, null, 2));
  else if (ok) console.log(mode === 'readiness' ? 'Readiness list done. It is a to-do list, not a launch.' : `All good: the ${mode} check passed.`);
  else console.log(`${failures.length} problem(s) found. Fix the code, never the tests or the guards. For help: npm run explain, or /solana-games:fix in Claude Code`);
  return ok ? 0 : 1;
}

process.exitCode = main();

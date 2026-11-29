// Put your game on devnet (test money) so friends can play it from a link.
//
//   npm run share -- --dry-run     check everything and show the plan; changes nothing
//   npm run share                  do it
//
// Steps: prove the network is devnet (by its network id), require a passing full check, give the
// game its own program id (keys in .keys/devnet/, never printed), rebuild, estimate the cost from
// live prices, check the balance, deploy, set up the game settings on devnet, build the site for
// devnet and scan it for secrets. Hosting the site comes last and needs your OK for any sign-in.
// It never touches mainnet, and never uses faucet.solana.com.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, createKeypairFile, loadStack, parseFlags, publicKeyOfFile, readJson, rpcCall, updateState, watchedHash, which } from './lib/game.mjs';

const KEYS = path.join(ROOT, '.keys', 'devnet');
const GM = path.join(KEYS, 'game-master.json');
const PROGRAM_KEY = path.join(KEYS, 'program.json');
const LIB_RS = path.join(ROOT, 'programs', 'turn_duel', 'src', 'lib.rs');
const ANCHOR_TOML = path.join(ROOT, 'Anchor.toml');

function step(n, text) {
  console.log(`\n${n}. ${text}`);
}

function runNode(script, args, opts = {}) {
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8', env: { ...process.env, NO_DNA: '1' } });
}

function setProgramId(id) {
  const lib = fs.readFileSync(LIB_RS, 'utf8');
  const nextLib = lib.replace(/declare_id!\("[^"]+"\)/, `declare_id!("${id}")`);
  if (nextLib !== lib) fs.writeFileSync(LIB_RS, nextLib);
  let toml = fs.readFileSync(ANCHOR_TOML, 'utf8');
  toml = toml.replace(/(\[programs\.localnet\][^[]*?turn_duel\s*=\s*)"[^"]+"/, `$1"${id}"`);
  if (/\[programs\.devnet\]/.test(toml)) toml = toml.replace(/(\[programs\.devnet\][^[]*?turn_duel\s*=\s*)"[^"]+"/, `$1"${id}"`);
  else toml = toml.replace(/(\[programs\.localnet\][^[]*)/, `$1\n[programs.devnet]\nturn_duel = "${id}"\n\n`);
  fs.writeFileSync(ANCHOR_TOML, toml.replace(/\n{3,}/g, '\n\n'));
  return nextLib !== lib;
}

async function main() {
  let flags;
  try {
    flags = parseFlags(process.argv.slice(2), { 'dry-run': 'boolean', rpc: 'string', help: 'boolean' });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (flags.help) {
    console.log('Usage: npm run share -- [--dry-run] [--rpc <devnet url>]');
    return 0;
  }
  const dry = Boolean(flags['dry-run']);
  const stack = loadStack();
  const rpc = flags.rpc || stack?.clusters?.devnet?.publicRpc || 'https://api.devnet.solana.com';
  let blocked = false;
  const block = (msg) => {
    console.log(`   Stop: ${msg}`);
    blocked = true;
  };

  step(1, 'Check that the network is devnet');
  const genesis = await rpcCall(rpc, 'getGenesisHash').catch(() => null);
  if (genesis !== stack?.clusters?.devnet?.genesisHash) {
    console.log(`   ${new URL(rpc).host} is not devnet (network id ${genesis || 'unreachable'}). Nothing was done.`);
    return 1;
  }
  console.log(`   ${new URL(rpc).host} is devnet: test money only.`);

  step(2, 'Check the game passes the full check');
  const last = readJson(path.join(ROOT, '.solana-game', 'last-check.json'));
  if (last?.ok && last.mode === 'full' && last.watchedHash === watchedHash(ROOT)) console.log('   The last full check passed and nothing important changed since.');
  else block('run npm run check -- --full first (and fix anything it finds).');

  step(3, 'Check the tools that rebuild the program');
  const anchor = process.env.ANCHOR_BIN || which('anchor');
  if (!anchor || !which('solana') || !which('cargo-build-sbf')) block('the Rust, Solana and Anchor tools are needed. Run the doctor for the exact fix: npm run doctor -- --full (or /solana-games:doctor full in Claude Code).');
  else console.log('   Anchor, solana and cargo-build-sbf found.');

  step(4, 'Give the game its own devnet keys and program id');
  let gmAddress = fs.existsSync(GM) ? publicKeyOfFile(GM) : null;
  let programId = fs.existsSync(PROGRAM_KEY) ? publicKeyOfFile(PROGRAM_KEY) : null;
  if (dry) console.log(`   ${gmAddress ? `Game-master key ${gmAddress}` : 'A new game-master key would be made'}; ${programId ? `program id ${programId}` : 'a new program id would be made'} (both in .keys/devnet/).`);
  else if (!blocked) {
    if (!gmAddress) gmAddress = createKeypairFile(GM);
    if (!programId) programId = createKeypairFile(PROGRAM_KEY);
    console.log(`   Game-master ${gmAddress}, program id ${programId}. Secrets stay in .keys/devnet/.`);
  }

  step(5, 'Estimate the cost from live devnet prices');
  const cost = runNode('cost-estimate.mjs', ['--cluster', 'devnet', '--rpc', rpc, '--json'], { capture: true });
  let need = 0n;
  try {
    need = BigInt(JSON.parse(cost.stdout).lamports.totalToDeploy);
    console.log(`   About ${(Number(need) / 1e9).toFixed(3)} devnet SOL is needed (with a margin).`);
  } catch {
    block('the cost estimate failed; try again in a minute.');
  }
  if (gmAddress) {
    const balance = BigInt((await rpcCall(rpc, 'getBalance', [gmAddress])).value);
    console.log(`   The game-master key holds ${(Number(balance) / 1e9).toFixed(3)} devnet SOL.`);
    if (balance < need) block('not enough devnet SOL yet. Run npm run fund:devnet, then try again.');
  } else if (!dry) block('no devnet game-master key.');

  if (dry) {
    console.log('\nDry run finished. The real run would then: rebuild with the new program id, deploy to devnet, set up the game settings, build the site for devnet and scan it.');
    return blocked ? 1 : 0;
  }
  if (blocked) {
    console.log('\nNothing was deployed. Fix the step marked "Stop" above and run npm run share again.');
    return 1;
  }

  step(6, 'Rebuild with the new program id');
  if (setProgramId(programId)) console.log('   Updated declare_id! and Anchor.toml.');
  if (runNode('build-program.mjs', []).status !== 0) return 1;

  step(7, 'Deploy to devnet');
  const deploy = spawnSync(
    'solana',
    ['program', 'deploy', '--url', rpc, '--keypair', GM, '--program-id', PROGRAM_KEY, '--upgrade-authority', GM, path.join(ROOT, 'target', 'deploy', 'turn_duel.so')],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, NO_DNA: '1' } },
  );
  if (deploy.status !== 0) {
    console.log('   The deploy failed. Leftover buffer SOL can be recovered later; for a plain explanation run npm run explain (or /solana-games:fix in Claude Code).');
    return 1;
  }

  step(8, 'Set up the game settings on devnet');
  const tsx = path.join(ROOT, 'node_modules', '.bin', 'tsx');
  const setup = spawnSync(tsx, ['scripts/init-local-config.ts', '--devnet', '--rpc', rpc, '--key', GM], { cwd: ROOT, stdio: 'inherit' });
  if (setup.status !== 0) return 1;

  step(9, 'Build the site for devnet and scan it');
  const build = spawnSync(path.join(ROOT, 'node_modules', '.bin', 'vite'), ['build', '--mode', 'devnet'], { cwd: ROOT, stdio: 'inherit' });
  if (build.status !== 0) return 1;
  if (runNode('scan.mjs', ['--dist']).status !== 0) return 1;

  updateState({ network: 'devnet' });
  console.log('\nYour game is on devnet. The site is in dist/ (a static folder any host can serve).');
  console.log('Next: choose a host. Claude asks before any sign-in. Friends open https://<your-site>/?mode=devnet');
  console.log('Wallets sometimes warn about new or shared web addresses; a custom domain helps. Check it on a phone before inviting people.');
  return 0;
}

process.exitCode = await main();

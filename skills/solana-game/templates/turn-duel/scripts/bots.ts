// Bot-vs-bot matches on the real program, through the generated client.
//
//   npm run bots                          3 matches on the in-process test chain (LiteSVM)
//   npm run bots -- --matches 20          more matches
//   npm run bots -- --coin-flip           a commit-reveal coin flip decides who starts
//   npm run bots -- --rpc http://127.0.0.1:8899   play on your local chain instead (local only)
//   npm run bots -- --seed 7              replay the same games
//   npm run bots -- --verbose             print every saved move
//   npm run bots -- --json                machine-readable report
//
// It sets up a game, registers two bot players, plays full matches, checks every match reaches a
// final state with the chain agreeing with the TypeScript rules, and reports the results.
// Exit code 0 when every match finished, 1 otherwise.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runBotMatches, type BotRunReport } from '../src/kernel/bot-runner';
import { assertProgramLoaded, type GameChain } from '../src/kernel/chain';
import { explainFailure } from '../src/kernel/errors';
import { startLiteSvmChain } from '../src/kernel/litesvm';
import { isLocalHost, rpcHost } from '../src/kernel/network';
import { connectRpcChain } from '../src/kernel/rpc';
import { findProgramBinary } from './lib/program-binary.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface Options {
  matches: number;
  coinFlip: boolean;
  rpc: string | null;
  seed: number;
  verbose: boolean;
  json: boolean;
}

const HELP = `Usage: npm run bots -- [--matches N] [--coin-flip] [--rpc <local url>] [--seed N] [--verbose] [--json]

  --matches N    how many matches to play (1 to 500, default 3)
  --coin-flip    start each match with a commit-reveal coin flip
  --rpc <url>    play on a local chain (127.0.0.1, localhost, [::1] or 0.0.0.0) instead of in-process
  --seed N       a whole number from 0 to 4294967295; the same seed replays the same games
  --verbose      print every transaction as a plain-English line
  --json         print the report as JSON`;

class UsageError extends Error {}

function parseArgs(argv: string[]): Options | 'help' {
  const options: Options = { matches: 3, coinFlip: false, rpc: null, seed: Math.floor(Math.random() * 2 ** 32), verbose: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} needs a value.`);
      i += 1;
      return next;
    };
    switch (arg) {
      case '--help':
      case '-h':
        return 'help';
      case '--matches': {
        const n = Number(value());
        if (!Number.isInteger(n) || n < 1 || n > 500) throw new UsageError('--matches must be a whole number from 1 to 500.');
        options.matches = n;
        break;
      }
      case '--coin-flip':
        options.coinFlip = true;
        break;
      case '--rpc':
        options.rpc = value();
        break;
      case '--seed': {
        const n = Number(value());
        if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new UsageError('--seed must be a whole number from 0 to 4294967295.');
        options.seed = n;
        break;
      }
      case '--verbose':
        options.verbose = true;
        break;
      case '--json':
        options.json = true;
        break;
      default:
        throw new UsageError(`Unknown option ${arg}. Run npm run bots -- --help for the options.`);
    }
  }
  return options;
}

async function openChain(options: Options, say: (line: string) => void): Promise<GameChain> {
  if (options.rpc !== null) {
    // Refuse before any network call: bots only ever play on a chain on this computer.
    if (!isLocalHost(options.rpc)) {
      throw new UsageError(`Bots only play on a local chain, and ${rpcHost(options.rpc)} is not on this computer. Use an address like http://127.0.0.1:8899.`);
    }
    const chain = await connectRpcChain({ rpcUrl: options.rpc, allow: ['local'] });
    await assertProgramLoaded(chain);
    say(`Bot matches on the local chain at ${chain.cluster.host}. ${chain.cluster.reason}`);
    return chain;
  }
  const binary = findProgramBinary(ROOT);
  for (const note of binary.notes) say(`Note: ${note}`);
  const chain = startLiteSvmChain({ programPath: binary.path });
  say(`Bot matches on the in-process test chain (LiteSVM), program from ${path.relative(ROOT, binary.path)}.`);
  return chain;
}

function printReport(report: BotRunReport, say: (line: string) => void): void {
  const { counts } = report;
  say(`Results: X won ${counts.XWon}, O won ${counts.OWon}, draws ${counts.Draw}, stuck ${counts.stuck}.`);
  if (report.statsProblems.length === 0) say("The players' win, loss and draw counts on chain agree with the results.");
  for (const problem of report.statsProblems) say(`Stats problem: ${problem}`);
  const finished = report.matches.length - counts.stuck;
  say(
    report.ok
      ? `All ${report.matches.length} matches reached a final state.`
      : `${finished} of ${report.matches.length} matches reached a final state. See the STUCK lines above.`,
  );
}

async function main(): Promise<number> {
  let options: Options | 'help';
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    return 2;
  }
  if (options === 'help') {
    console.log(HELP);
    return 0;
  }
  const json = options.json;
  const say = (line: string) => (json ? console.error(line) : console.log(line));

  try {
    const chain = await openChain(options, say);
    say(`Seed ${options.seed} (run again with --seed ${options.seed} to replay these games).`);
    const report = await runBotMatches(chain, {
      matches: options.matches,
      coinFlip: options.coinFlip,
      seed: options.seed,
      onLine: say,
      ...(options.verbose ? { onLog: (entry) => say(`  ${entry.text}`) } : {}),
    });
    printReport(report, say);
    if (json) console.log(JSON.stringify(report, (_key, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
    return report.ok ? 0 : 1;
  } catch (err) {
    console.error(err instanceof UsageError ? err.message : `The bots could not run: ${explainFailure(err).message}`);
    return err instanceof UsageError ? 2 : 1;
  }
}

// Piping into something that stops reading early (like `head`) is not an error.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') process.exit(process.exitCode ?? 0);
    throw err;
  });
}

process.exitCode = await main();

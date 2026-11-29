import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { GetGenesisHashApi, Rpc } from '@solana/kit';
import { describe, expect, it } from 'vitest';

import { CLUSTERS, STACK_ID } from './clusters.generated';
import { ChainUnreachableError, explainFailure } from './errors';
import {
  bannerText,
  classifyCluster,
  detectCluster,
  inProcessCluster,
  isLocalHost,
  isMainnet,
  matchesMainnetHost,
  rpcHost,
  type ClusterName,
} from './network';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAINNET = CLUSTERS.mainnet.genesisHash;
const DEVNET = CLUSTERS.devnet.genesisHash;
const TESTNET = CLUSTERS.testnet.genesisHash;
const RANDOM = 'FAKEgenesisHash1111111111111111111111111111';

describe('cluster detection from genesis hash and RPC host', () => {
  const cases: Array<[string, string | null, string, ClusterName]> = [
    ['mainnet hash on a local host (Surfpool without --offline)', MAINNET, 'http://127.0.0.1:8899', 'mainnet'],
    ['mainnet hash on a devnet-looking host', MAINNET, 'https://api.devnet.solana.com', 'mainnet'],
    ['public mainnet RPC with an unknown hash', RANDOM, 'https://api.mainnet-beta.solana.com', 'mainnet'],
    ['keyed mainnet provider', RANDOM, 'https://solana-mainnet.g.alchemy.com/v2/SECRET', 'mainnet'],
    ['mainnet pattern in the path', RANDOM, 'https://rpc.ankr.com/solana', 'mainnet'],
    ['devnet', DEVNET, 'https://api.devnet.solana.com', 'devnet'],
    ['a local fork of devnet', DEVNET, 'http://127.0.0.1:8899', 'devnet'],
    ['devnet hash but a mainnet host', DEVNET, 'https://mainnet.helius-rpc.com/?api-key=SECRET', 'mainnet'],
    ['testnet', TESTNET, 'https://api.testnet.solana.com', 'testnet'],
    ['Surfpool --offline (random hash on 127.0.0.1)', RANDOM, 'http://127.0.0.1:8899', 'local'],
    ['localhost', RANDOM, 'http://localhost:8899', 'local'],
    ['IPv6 loopback', RANDOM, 'http://[::1]:8899', 'local'],
    ['0.0.0.0', RANDOM, 'http://0.0.0.0:8899', 'local'],
    ['a look-alike host is not local', RANDOM, 'http://localhost.example.com:8899', 'unknown'],
    ['an unknown remote chain', RANDOM, 'https://rpc.example.com', 'unknown'],
    ['no hash from a local host', null, 'http://127.0.0.1:8899', 'unknown'],
    ['not a URL', RANDOM, 'not a url', 'unknown'],
  ];
  for (const [label, genesisHash, rpcUrl, expected] of cases) {
    it(label, () => {
      const info = classifyCluster({ genesisHash, rpcUrl });
      expect(info.name).toBe(expected);
      expect(Object.isFrozen(info)).toBe(true);
    });
  }

  it('never shows the path, query or key of an RPC address', () => {
    const info = classifyCluster({ genesisHash: RANDOM, rpcUrl: 'https://solana-mainnet.g.alchemy.com/v2/SECRET?api-key=SECRET2' });
    expect(info.host).toBe('solana-mainnet.g.alchemy.com');
    expect(info.reason).not.toMatch(/SECRET/);
    expect(rpcHost('https://user:pass@example.com:8443/x?y=z')).toBe('example.com:8443');
  });

  it('treats the in-process LiteSVM chain as local', () => {
    expect(inProcessCluster().name).toBe('local');
  });

  it('flags mainnet by either signal', () => {
    expect(isMainnet({ genesisHash: MAINNET, rpcUrl: 'http://127.0.0.1:8899' })).toBe(true);
    expect(isMainnet({ genesisHash: RANDOM, rpcUrl: 'https://api.mainnet-beta.solana.com' })).toBe(true);
    expect(isMainnet({ genesisHash: DEVNET, rpcUrl: 'https://api.devnet.solana.com' })).toBe(false);
    expect(matchesMainnetHost('https://QUIKNODE.PRO/abc')).toBe(true);
    expect(isLocalHost('ws://127.0.0.1:8900')).toBe(false);
  });

  it('asks the chain for its genesis hash', async () => {
    let asked = 0;
    const rpc = { getGenesisHash: () => ({ send: async () => (asked++, RANDOM) }) } as unknown as Rpc<GetGenesisHashApi>;
    const info = await detectCluster(rpc, 'http://127.0.0.1:8899');
    expect(asked).toBe(1);
    expect(info.name).toBe('local');
  });

  it('explains an unreachable local chain', async () => {
    const rpc = {
      getGenesisHash: () => ({
        send: async () => {
          throw new TypeError('fetch failed');
        },
      }),
    } as unknown as Rpc<GetGenesisHashApi>;
    const error = await detectCluster(rpc, 'http://127.0.0.1:8899').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ChainUnreachableError);
    // The explainer keeps this specific message (with the host) instead of a generic one.
    expect(explainFailure(error).message).toBe(
      "Couldn't reach the chain at 127.0.0.1:8899 to check which network it is. Is the local chain running? Start it with npm run chain.",
    );
  });

  it('shows the money in the banner', () => {
    expect(bannerText('practice')).toBe('Practice — no blockchain');
    expect(bannerText(classifyCluster({ genesisHash: RANDOM, rpcUrl: 'http://127.0.0.1:8899' }))).toBe('Local test chain — fake money');
    expect(bannerText(classifyCluster({ genesisHash: DEVNET, rpcUrl: 'https://api.devnet.solana.com' }))).toBe('Devnet — test money');
  });
});

describe('clusters.generated.ts', () => {
  it('matches the clusters block of stack.json', () => {
    const stackFile = [path.join(ROOT, '.solana-game', 'stack.json'), path.resolve(ROOT, '..', '..', 'stack.json')].find((f) => fs.existsSync(f));
    expect(stackFile, 'stack.json (.solana-game/stack.json in a game, ../../stack.json in the package)').toBeDefined();
    const stack = JSON.parse(fs.readFileSync(stackFile as string, 'utf8')) as {
      id: string;
      clusters: Record<string, { genesisHash: string | null; publicRpc: string; knownRpcHostPatterns: string[] }>;
    };
    expect(STACK_ID).toBe(stack.id);
    for (const name of ['mainnet', 'devnet', 'testnet', 'local'] as const) {
      expect(CLUSTERS[name].genesisHash).toBe(stack.clusters[name]?.genesisHash);
      expect(CLUSTERS[name].publicRpc).toBe(stack.clusters[name]?.publicRpc);
      expect([...CLUSTERS[name].knownRpcHostPatterns]).toEqual(stack.clusters[name]?.knownRpcHostPatterns.map((p) => p.toLowerCase()));
    }
  });
});
